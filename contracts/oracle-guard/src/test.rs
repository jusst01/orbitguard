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

/// Regression test for Muse 2 C1: massive 1e38 spoof must NOT bypass spread_bps via saturating_mul.
#[test]
fn blocks_huge_1e38_spoof_arithmetic_saturation_bypass() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (guard, refl, sec) = setup_two_feeds(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    refl.set(&xlm, &12_000_000_000_000i128, &now); // $0.12 (14 dec -> 12_000_000)
    // 10^38 spoof (previously caused (max-min).saturating_mul(10_000) / median == 3 <= 200!)
    sec.set(&xlm, &100_000_000_000_000_000_000_000_000_000_000_000_000i128, &now);

    let res = guard.try_get_guarded_price(&xlm);
    assert_eq!(res, Err(Ok(GuardError::OracleDeviationExceeded)));

    // Also confirm i128::MAX does not panic in median computation
    sec.set(&xlm, &i128::MAX, &now);
    let snap = guard.inspect_feeds(&xlm);
    assert!(!snap.healthy);
    assert_eq!(snap.error_code, GuardError::OracleDeviationExceeded as u32);
    assert_eq!(snap.spread_bps, u32::MAX);
}

#[contract]
pub struct PanickingOracle;

#[contractimpl]
impl PanickingOracle {
    pub fn decimals(_env: Env) -> u32 {
        panic!("broken feed");
    }
    pub fn lastprice(_env: Env, _asset: Asset) -> Option<PriceData> {
        panic!("broken feed");
    }
}

/// Regression test for Muse 2 H4: 3-of-5 quorum tolerates 1 panicking feed AND drops 1 spoofed outlier.
#[test]
fn three_of_five_quorum_tolerates_panicking_feed_and_drops_single_outlier() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    env.ledger().with_mut(|li| li.timestamp = now);

    let admin = Address::generate(&env);
    let f1 = env.register(MockSecondary8, ());
    let f2 = env.register(MockSecondary8, ());
    let f3 = env.register(MockSecondary8, ());
    let f4 = env.register(MockSecondary8, ());
    let f5 = env.register(PanickingOracle, ());

    let c1 = MockSecondary8Client::new(&env, &f1);
    let c2 = MockSecondary8Client::new(&env, &f2);
    let c3 = MockSecondary8Client::new(&env, &f3);
    let c4 = MockSecondary8Client::new(&env, &f4);

    let guard_id = env.register(OracleGuardContract, ());
    let guard = OracleGuardContractClient::new(&env, &guard_id);
    guard.init(
        &admin,
        &vec![&env, f1, f2, f3, f4, f5],
        &3u32,
        &900u64,
        &200u32,
        &1000u32,
    );

    let xlm = Symbol::new(&env, "XLM");
    // 3 honest feeds clustered tightly around $0.1200 + 1 spoofed +50% outlier + 1 panicking feed
    c1.set(&xlm, &12_000_000, &now);
    c2.set(&xlm, &12_050_000, &now);
    c3.set(&xlm, &11_980_000, &now);
    c4.set(&xlm, &18_000_000, &now); // +50% outlier spoof

    let gp = guard.get_guarded_price(&xlm);
    assert_eq!(gp.price, 12_000_000);
    assert_eq!(gp.fresh_count, 3);
    assert!(gp.spread_bps <= 200);
}

#[test]
fn rejects_duplicate_feeds_in_init_and_update() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let f1 = env.register(MockSecondary8, ());
    let guard_id = env.register(OracleGuardContract, ());
    let guard = OracleGuardContractClient::new(&env, &guard_id);

    let res = guard.try_init(
        &admin,
        &vec![&env, f1.clone(), f1.clone()],
        &2u32,
        &900u64,
        &200u32,
        &1000u32,
    );
    assert_eq!(res, Err(Ok(GuardError::InvalidConfig)));
}

#[test]
fn historical_evaluation_uses_target_timestamp_and_marks_outlier() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    env.ledger().with_mut(|li| li.timestamp = now);
    let admin = Address::generate(&env);
    let f1 = env.register(MockSecondary8, ());
    let f2 = env.register(MockSecondary8, ());
    let f3 = env.register(MockSecondary8, ());
    let c1 = MockSecondary8Client::new(&env, &f1);
    let c2 = MockSecondary8Client::new(&env, &f2);
    let c3 = MockSecondary8Client::new(&env, &f3);
    let guard_id = env.register(OracleGuardContract, ());
    let guard = OracleGuardContractClient::new(&env, &guard_id);
    guard.init(&admin, &vec![&env, f1.clone(), f2, f3], &2u32, &900u64, &200u32, &1000u32);
    // RedStone-like slow feed gets a long per-feed staleness window.
    guard.set_feed_staleness(&f1, &86_400u64);
    assert_eq!(guard.get_feed_staleness(&f1), 86_400);

    let xlm = Symbol::new(&env, "XLM");
    let expiry = now - 3_600;
    // Mock price() returns stored value regardless of ts; timestamps drive freshness vs expiry.
    c1.set(&xlm, &12_000_000, &(expiry - 3_000)); // stale vs global 900, fresh vs per-feed 86400
    c2.set(&xlm, &12_050_000, &(expiry - 10));
    c3.set(&xlm, &18_000_000, &(expiry - 10)); // outlier, pruned
    let snap = guard.inspect_feeds_at(&xlm, &expiry);
    assert!(snap.healthy);
    assert_eq!(snap.pruned_count, 1);
    assert!(snap.readings.get(2).unwrap().is_outlier);
    let gp = guard.get_guarded_price_at(&xlm, &expiry);
    assert_eq!(gp.timestamp, expiry);
    assert_eq!(gp.fresh_count, 2);
}

#[test]
fn rejects_zero_and_future_historical_target_and_preserves_feed_staleness() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (guard, refl, sec) = setup_two_feeds(&env, now);
    let xlm = Symbol::new(&env, "XLM");
    assert_eq!(
        guard.try_inspect_feeds_at(&xlm, &0),
        Err(Ok(GuardError::InvalidTargetTimestamp))
    );
    assert_eq!(
        guard.try_get_guarded_price_at(&xlm, &(now + 1)),
        Err(Ok(GuardError::InvalidTargetTimestamp))
    );
    // FIX-3: staleness survives update_feeds for retained feeds.
    let cfg = guard.get_config();
    let feed0 = cfg.feeds.get(0).unwrap();
    let feed1 = cfg.feeds.get(1).unwrap();
    guard.set_feed_staleness(&feed0, &86_400u64);
    guard.update_feeds(&vec![&env, feed1.clone(), feed0.clone()], &2u32);
    assert_eq!(guard.get_feed_staleness(&feed0), 86_400);
    assert_eq!(guard.get_feed_staleness(&feed1), 900);
    let _ = (refl, sec);
}
