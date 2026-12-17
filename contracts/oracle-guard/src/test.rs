#![cfg(test)]

use super::*;
use sep40::{Asset, PriceData};
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger},
    vec, Address, Env, Symbol, Vec,
};

/// Minimal mock Reflector-like 14-decimal SEP-40 contract.
#[contract]
pub struct MockReflector14;

#[contractimpl]
impl MockReflector14 {
    pub fn set(env: Env, asset: Symbol, price: i128, timestamp: u64) {
        env.storage()
            .instance()
            .set(&asset, &PriceData { price, timestamp });
    }
    pub fn decimals(_env: Env) -> u32 {
        14
    }
    pub fn resolution(_env: Env) -> u32 {
        300
    }
    pub fn assets(env: Env) -> Vec<Asset> {
        Vec::new(&env)
    }
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        match asset {
            Asset::Other(sym) => env.storage().instance().get(&sym),
            Asset::Stellar(_) => None,
        }
    }
    pub fn price(env: Env, asset: Asset, _timestamp: u64) -> Option<PriceData> {
        Self::lastprice(env, asset)
    }
}

/// Minimal mock 8-decimal secondary SEP-40 contract (supports override/clear like secondary-oracle).
#[contract]
pub struct MockSecondary8;

#[contractimpl]
impl MockSecondary8 {
    pub fn set(env: Env, asset: Symbol, price: i128, timestamp: u64) {
        env.storage()
            .instance()
            .set(&asset, &PriceData { price, timestamp });
    }
    pub fn set_override(env: Env, asset: Symbol, price: i128, timestamp: u64) {
        env.storage()
            .temporary()
            .set(&asset, &PriceData { price, timestamp });
    }
    pub fn clear_override(env: Env, asset: Symbol) {
        env.storage().temporary().remove(&asset);
    }
    pub fn decimals(_env: Env) -> u32 {
        8
    }
    pub fn resolution(_env: Env) -> u32 {
        60
    }
    pub fn assets(env: Env) -> Vec<Asset> {
        Vec::new(&env)
    }
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        match asset {
            Asset::Other(sym) => env
                .storage()
                .temporary()
                .get(&sym)
                .or_else(|| env.storage().instance().get(&sym)),
            Asset::Stellar(_) => None,
        }
    }
    pub fn price(env: Env, asset: Asset, _timestamp: u64) -> Option<PriceData> {
        Self::lastprice(env, asset)
    }
}

fn setup_two_feeds(
    env: &Env,
    ledger_ts: u64,
) -> (
    OracleGuardContractClient<'_>,
    MockReflector14Client<'_>,
    MockSecondary8Client<'_>,
) {
    env.ledger().with_mut(|li| {
        li.timestamp = ledger_ts;
    });

    let admin = Address::generate(env);
    let refl_id = env.register(MockReflector14, ());
    let refl = MockReflector14Client::new(env, &refl_id);

    let sec_id = env.register(MockSecondary8, ());
    let sec = MockSecondary8Client::new(env, &sec_id);

    let guard_id = env.register(OracleGuardContract, ());
    let guard = OracleGuardContractClient::new(env, &guard_id);
    guard.init(
        &admin,
        &vec![env, refl_id, sec_id],
        &2u32,    // min_quorum
        &900u64,  // max_staleness_secs (15 min)
        &200u32,  // max_deviation_bps (2.00%)
        &1000u32, // max_jump_bps (10.00%)
    );

    (guard, refl, sec)
}

#[test]
fn normalizes_14_and_8_decimal_feeds_and_computes_median() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (guard, refl, sec) = setup_two_feeds(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    // Reflector 14 decimals: $0.11842479754047 -> 8 decimals = 11_842_479
    refl.set(&xlm, &11_842_479_754_047i128, &(now - 95));
    // Secondary 8 decimals: $0.11860000 -> 11_860_000 (spread ~14.7 bps < 200 bps)
    sec.set(&xlm, &11_860_000, &(now - 10));

    let result = guard.get_guarded_price(&xlm);
    assert_eq!(result.asset, xlm);
    assert_eq!(result.price, (11_842_479 + 11_860_000) / 2);
    assert_eq!(result.fresh_count, 2);
    assert!(result.spread_bps < 200);
    assert_eq!(result.timestamp, now);

    let snap = guard.inspect_feeds(&xlm);
    assert!(snap.healthy);
    assert_eq!(snap.error_code, 0);
    assert_eq!(snap.readings.len(), 2);
}

#[test]
fn cap0088_same_second_timestamp_does_not_underflow() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (guard, refl, sec) = setup_two_feeds(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    // Exact same second as ledger timestamp + minor 5s clock skew on secondary
    refl.set(&xlm, &12_000_000_000_000i128, &now);
    sec.set(&xlm, &12_000_000, &(now + 5));

    let gp = guard.get_guarded_price(&xlm);
    assert_eq!(gp.price, 12_000_000);
    assert_eq!(gp.spread_bps, 0);
}

#[test]
fn trips_circuit_breaker_on_excessive_deviation_attack() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (guard, refl, sec) = setup_two_feeds(&env, now);

    let btc = Symbol::new(&env, "BTC");
    refl.set(&btc, &4_522_424_587_396_000_000i128, &(now - 60));
    sec.set(&btc, &4_522_424_587_396, &(now - 10));

    // Inject +15% flash-crash spoof via override
    let spoofed = 4_522_424_587_396 * 115 / 100;
    sec.set_override(&btc, &spoofed, &now);

    let res = guard.try_get_guarded_price(&btc);
    assert_eq!(res, Err(Ok(GuardError::OracleDeviationExceeded)));

    // Telemetry snapshot must NOT revert and must report tripped circuit with spread > 200 bps
    let snap = guard.inspect_feeds(&btc);
    assert!(!snap.healthy);
    assert_eq!(snap.error_code, GuardError::OracleDeviationExceeded as u32);
    assert!(snap.spread_bps > 1000);

    // Clearing override restores consensus immediately
    sec.clear_override(&btc);
    let recovered = guard.get_guarded_price(&btc);
    assert_eq!(recovered.price, 4_522_424_587_396);
    assert_eq!(recovered.spread_bps, 0);
}

#[test]
fn trips_circuit_breaker_when_feed_is_stale_and_quorum_lost() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (guard, refl, sec) = setup_two_feeds(&env, now);

    let eth = Symbol::new(&env, "ETH");
    refl.set(&eth, &140_673_582_367_000_000i128, &(now - 60));
    // Stale by 1000 seconds (> max_staleness_secs = 900)
    sec.set(&eth, &140_673_582_367, &(now - 1000));

    let res = guard.try_get_guarded_price(&eth);
    assert_eq!(res, Err(Ok(GuardError::InsufficientFreshFeeds)));

    let snap = guard.inspect_feeds(&eth);
    assert!(!snap.healthy);
    assert_eq!(snap.fresh_count, 1);
    assert_eq!(snap.error_code, GuardError::InsufficientFreshFeeds as u32);
}

#[test]
fn trips_circuit_breaker_on_uncorroborated_intra_window_jump() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (guard, refl, sec) = setup_two_feeds(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    refl.set(&xlm, &10_000_000_000_000i128, &now);
    sec.set(&xlm, &10_000_000, &now);
    let p1 = guard.get_guarded_price(&xlm);
    assert_eq!(p1.price, 10_000_000);

    // 30 seconds later, both feeds jump +25% (> max_jump_bps = 1000 = 10%)
    env.ledger().with_mut(|li| li.timestamp = now + 30);
    refl.set(&xlm, &12_500_000_000_000i128, &(now + 30));
    sec.set(&xlm, &12_500_000, &(now + 30));

    let res = guard.try_get_guarded_price(&xlm);
    assert_eq!(res, Err(Ok(GuardError::PriceJumpExceeded)));

    // After staleness window elapses (> 900s), organic market drift is allowed again
    env.ledger().with_mut(|li| li.timestamp = now + 1000);
    refl.set(&xlm, &12_500_000_000_000i128, &(now + 1000));
    sec.set(&xlm, &12_500_000, &(now + 1000));
    let p2 = guard.get_guarded_price(&xlm);
    assert_eq!(p2.price, 12_500_000);
}

#[test]
fn rejects_far_future_timestamp_spoof() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (guard, refl, sec) = setup_two_feeds(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    refl.set(&xlm, &10_000_000_000_000i128, &now);
    // Timestamp 600s in the future (> MAX_FUTURE_SKEW_SECS = 60) must be treated as invalid/stale
    sec.set(&xlm, &10_000_000, &(now + 600));

    let res = guard.try_get_guarded_price(&xlm);
    assert_eq!(res, Err(Ok(GuardError::InsufficientFreshFeeds)));
}
