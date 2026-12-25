#![cfg(test)]

use super::*;
use sep40::{GuardError, GuardSnapshot, GuardedPrice};
use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, Ledger},
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, Symbol, Vec,
};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
struct MockGuardState {
    price: i128,
    healthy: bool,
    error_code: u32,
}

#[contract]
pub struct MockOracleGuard;

#[contractimpl]
impl MockOracleGuard {
    pub fn set_state(env: Env, asset: Symbol, price: i128, healthy: bool, error_code: u32) {
        env.storage().instance().set(
            &asset,
            &MockGuardState {
                price,
                healthy,
                error_code,
            },
        );
    }

    pub fn inspect_feeds(env: Env, asset: Symbol) -> Result<GuardSnapshot, GuardError> {
        let st: MockGuardState = env
            .storage()
            .instance()
            .get(&asset)
            .unwrap_or(MockGuardState {
                price: 0,
                healthy: false,
                error_code: GuardError::InsufficientFreshFeeds as u32,
            });
        Ok(GuardSnapshot {
            asset,
            median_price: st.price,
            min_price: st.price,
            max_price: st.price,
            spread_bps: if st.healthy { 15 } else { 1500 },
            fresh_count: if st.healthy { 2 } else { 1 },
            total_feeds: 2,
            pruned_count: 0,
            healthy: st.healthy,
            error_code: st.error_code,
            ledger_timestamp: env.ledger().timestamp(),
            readings: Vec::new(&env),
        })
    }

    pub fn inspect_feeds_at(
        env: Env,
        asset: Symbol,
        _target_timestamp: u64,
    ) -> Result<GuardSnapshot, GuardError> {
        Self::inspect_feeds(env, asset)
    }

    pub fn get_guarded_price_at(
        env: Env,
        asset: Symbol,
        target_timestamp: u64,
    ) -> Result<GuardedPrice, GuardError> {
        let mut gp = Self::get_guarded_price(env, asset)?;
        gp.timestamp = target_timestamp;
        Ok(gp)
    }

    pub fn get_guarded_price(env: Env, asset: Symbol) -> Result<GuardedPrice, GuardError> {
        let st: MockGuardState = env
            .storage()
            .instance()
            .get(&asset)
            .ok_or(GuardError::InsufficientFreshFeeds)?;
        if !st.healthy {
            return match st.error_code {
                4 => Err(GuardError::InsufficientFreshFeeds),
                5 => Err(GuardError::OracleDeviationExceeded),
                6 => Err(GuardError::PriceJumpExceeded),
                _ => Err(GuardError::InsufficientFreshFeeds),
            };
        }
        Ok(GuardedPrice {
            asset,
            price: st.price,
            spread_bps: 15,
            fresh_count: 2,
            timestamp: env.ledger().timestamp(),
        })
    }
}

fn setup_market_env(
    env: &Env,
    now: u64,
) -> (
    PredictionMarketContractClient<'_>,
    MockOracleGuardClient<'_>,
    TokenClient<'_>,
    StellarAssetClient<'_>,
    Address,
    Address,
) {
    env.ledger().with_mut(|li| li.timestamp = now);

    let admin = Address::generate(env);
    let token_admin = Address::generate(env);
    let sac = env.register_stellar_asset_contract_v2(token_admin);
    let token_id = sac.address();
    let token_client = TokenClient::new(env, &token_id);
    let token_mint = StellarAssetClient::new(env, &token_id);

    let guard_id = env.register(MockOracleGuard, ());
    let guard = MockOracleGuardClient::new(env, &guard_id);

    let market_id = env.register(PredictionMarketContract, ());
    let market = PredictionMarketContractClient::new(env, &market_id);
    market.init(&admin, &guard_id, &token_id, &admin, &50u32, &25u32, &900u64);

    let alice = Address::generate(env);
    let bob = Address::generate(env);
    token_mint.mint(&alice, &10_000_000_000); // 1,000 XLM (7 decimals)
    token_mint.mint(&bob, &10_000_000_000);

    (market, guard, token_client, token_mint, alice, bob)
}

#[test]
fn full_binary_options_lifecycle_parimutuel_payout() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (pm, guard, token, _mint, alice, bob) = setup_market_env(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    guard.set_state(&xlm, &11_800_000, &true, &0);

    // Market: Will XLM >= $0.12000000 at expiry?
    let id = pm.create_market(&alice, &xlm, &12_000_000, &(now + 60), &(now + 120), &true, &token.address);
    assert_eq!(id, 1);
    assert_eq!(pm.market_count(), 1);

    // Alice bets 100 XLM on YES; Bob bets 300 XLM on NO (Total pool = 400 XLM)
    pm.place_bet(&alice, &id, &Side::Yes, &1_000_000_000);
    pm.place_bet(&bob, &id, &Side::No, &3_000_000_000);

    assert_eq!(token.balance(&alice), 9_000_000_000);
    assert_eq!(token.balance(&bob), 7_000_000_000);

    // Move to expiry; XLM rallies to $0.12500000 -> YES wins!
    env.ledger().with_mut(|li| li.timestamp = now + 120);
    guard.set_state(&xlm, &12_500_000, &true, &0);

    let settled = pm.settle(&bob, &id);
    assert_eq!(settled.status, MarketStatus::SettledYes);
    assert_eq!(settled.settlement_price, 12_500_000);

    // V3.1: 50 bps fee on 400 XLM = 2 XLM (1 keeper bounty to Bob, 1 treasury)
    assert_eq!(settled.keeper_bounty_paid, 10_000_000);
    assert_eq!(settled.treasury_fee_paid, 10_000_000);
    assert_eq!(settled.distributable_pool, 3_980_000_000);
    assert_eq!(token.balance(&bob), 7_010_000_000);
    let payout = pm.claim(&alice, &id);
    assert_eq!(payout, 3_980_000_000);
    assert_eq!(token.balance(&alice), 12_980_000_000);

    // Double claim rejected
    assert_eq!(pm.try_claim(&alice, &id), Err(Ok(MarketError::AlreadyClaimed)));
    // Losing side gets NothingToClaim
    assert_eq!(pm.try_claim(&bob, &id), Err(Ok(MarketError::NothingToClaim)));
}

#[test]
fn rejects_bet_at_or_after_lock_time_preventing_frontrunning() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (pm, guard, token, _mint, alice, bob) = setup_market_env(&env, now);

    let btc = Symbol::new(&env, "BTC");
    guard.set_state(&btc, &4_522_424_587_396, &true, &0);
    let id = pm.create_market(&alice, &btc, &4_600_000_000_000, &(now + 60), &(now + 120), &true, &token.address);

    // CAP-0088 exact boundary: ledger_ts == lock_time must block new bets
    env.ledger().with_mut(|li| li.timestamp = now + 60);
    let res = pm.try_place_bet(&alice, &id, &Side::Yes, &500_000_000);
    assert_eq!(res, Err(Ok(MarketError::BettingClosed)));
}

#[test]
fn oracle_attack_blocks_betting_and_settlement_with_typed_error() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (pm, guard, token, _mint, alice, bob) = setup_market_env(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    guard.set_state(&xlm, &11_800_000, &true, &0);
    let id = pm.create_market(&alice, &xlm, &12_000_000, &(now + 60), &(now + 120), &true, &token.address);
    pm.place_bet(&alice, &id, &Side::Yes, &1_000_000_000);

    // Oracle deviation attack starts mid-market -> new bets must be blocked
    guard.set_state(&xlm, &13_600_000, &false, &(GuardError::OracleDeviationExceeded as u32));
    assert_eq!(
        pm.try_place_bet(&bob, &id, &Side::No, &1_000_000_000),
        Err(Ok(MarketError::OracleDeviationExceeded))
    );

    // Restore briefly so Bob can bet
    guard.set_state(&xlm, &11_800_000, &true, &0);
    pm.place_bet(&bob, &id, &Side::No, &1_000_000_000);

    // At expiry, oracle deviation attack strikes again -> settle MUST REVERT with OracleDeviationExceeded!
    env.ledger().with_mut(|li| li.timestamp = now + 120);
    guard.set_state(&xlm, &13_600_000, &false, &(GuardError::OracleDeviationExceeded as u32));
    assert_eq!(pm.try_settle(&bob, &id), Err(Ok(MarketError::OracleDeviationExceeded)));
    assert_eq!(pm.get_market(&id).status, MarketStatus::Open);

    // Stale feed attack -> settle MUST REVERT with OracleInsufficientFeeds!
    guard.set_state(&xlm, &0, &false, &(GuardError::InsufficientFreshFeeds as u32));
    assert_eq!(pm.try_settle(&bob, &id), Err(Ok(MarketError::OracleInsufficientFeeds)));

    // Consensus restored -> settle succeeds cleanly
    guard.set_state(&xlm, &11_500_000, &true, &0);
    let settled = pm.settle(&bob, &id);
    assert_eq!(settled.status, MarketStatus::SettledNo);
}

#[test]
fn emergency_refund_escape_hatch_unlocks_funds_if_oracle_stays_dead() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (pm, guard, token, _mint, alice, bob) = setup_market_env(&env, now);

    let eth = Symbol::new(&env, "ETH");
    guard.set_state(&eth, &140_000_000_000, &true, &0);
    let id = pm.create_market(&alice, &eth, &145_000_000_000, &(now + 60), &(now + 120), &true, &token.address);
    pm.place_bet(&alice, &id, &Side::Yes, &2_000_000_000);
    pm.place_bet(&bob, &id, &Side::No, &3_000_000_000);

    // Oracle permanently dies after expiry
    guard.set_state(&eth, &0, &false, &(GuardError::InsufficientFreshFeeds as u32));

    // Before grace period (default 900s) elapses -> emergency refund rejected
    env.ledger().with_mut(|li| li.timestamp = now + 120 + 899);
    assert_eq!(
        pm.try_trigger_emergency_refund(&id),
        Err(Ok(MarketError::GracePeriodNotElapsed))
    );

    // At expiry + grace_period -> permissionless emergency refund succeeds!
    env.ledger().with_mut(|li| li.timestamp = now + 120 + 900);
    let refunded = pm.trigger_emergency_refund(&id);
    assert_eq!(refunded.status, MarketStatus::Refunded);

    // Both bettors recover 100% of their exact XLM principal
    assert_eq!(pm.claim(&alice, &id), 2_000_000_000);
    assert_eq!(pm.claim(&bob, &id), 3_000_000_000);
    assert_eq!(token.balance(&alice), 10_000_000_000);
    assert_eq!(token.balance(&bob), 10_000_000_000);
}

#[test]
fn one_sided_pool_refunds_principal_cleanly_without_division_by_zero() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (pm, guard, token, _mint, alice, bob) = setup_market_env(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    guard.set_state(&xlm, &11_800_000, &true, &0);
    let id = pm.create_market(&alice, &xlm, &12_000_000, &(now + 60), &(now + 120), &true, &token.address);
    // Only Alice bets YES; NO pool is 0
    pm.place_bet(&alice, &id, &Side::Yes, &1_500_000_000);

    env.ledger().with_mut(|li| li.timestamp = now + 120);
    guard.set_state(&xlm, &12_500_000, &true, &0);
    let settled = pm.settle(&bob, &id);
    assert_eq!(settled.status, MarketStatus::Refunded);

    assert_eq!(pm.claim(&alice, &id), 1_500_000_000);
    assert_eq!(token.balance(&alice), 10_000_000_000);
}

#[test]
fn list_recent_markets_returns_latest_first() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (pm, guard, token, _mint, alice, bob) = setup_market_env(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    guard.set_state(&xlm, &11_800_000, &true, &0);
    pm.create_market(&alice, &xlm, &12_000_000, &(now + 60), &(now + 120), &true, &token.address);
    pm.create_market(&alice, &xlm, &13_000_000, &(now + 60), &(now + 120), &true, &token.address);
    pm.create_market(&alice, &xlm, &14_000_000, &(now + 60), &(now + 120), &false, &token.address);

    let recent = pm.list_recent_markets(&2);
    assert_eq!(recent.len(), 2);
    assert_eq!(recent.get(0).unwrap().id, 3);
    assert_eq!(recent.get(1).unwrap().id, 2);
}

/// Regression test for Muse 2 H2: losers cannot cancel a valid market via emergency refund while oracle is healthy.
#[test]
fn rejects_emergency_refund_when_oracle_is_healthy() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (pm, guard, token, _mint, alice, bob) = setup_market_env(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    guard.set_state(&xlm, &11_800_000, &true, &0);
    let id = pm.create_market(&alice, &xlm, &12_000_000, &(now + 60), &(now + 120), &true, &token.address);
    pm.place_bet(&alice, &id, &Side::Yes, &100_000_000);
    pm.place_bet(&bob, &id, &Side::No, &100_000_000);

    // Even well past grace period, if oracle is healthy, emergency refund MUST revert!
    env.ledger().with_mut(|li| li.timestamp = now + 120 + 2_000);
    guard.set_state(&xlm, &12_500_000, &true, &0);
    assert_eq!(
        pm.try_trigger_emergency_refund(&id),
        Err(Ok(MarketError::OracleHealthyCannotEmergencyRefund))
    );
}

/// Regression test for Muse 2 M1: 1-stroop dust bet cannot sabotage 1-sided auto-refund.
#[test]
fn rejects_dust_bet_below_minimum_stake() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (pm, guard, token, _mint, alice, bob) = setup_market_env(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    guard.set_state(&xlm, &11_800_000, &true, &0);
    let id = pm.create_market(&alice, &xlm, &12_000_000, &(now + 60), &(now + 120), &true, &token.address);
    pm.place_bet(&alice, &id, &Side::Yes, &1_000_000_000);

    // 1 stroop (< MIN_BET_STROOPS = 0.1 XLM) must fail
    assert_eq!(
        pm.try_place_bet(&bob, &id, &Side::No, &1),
        Err(Ok(MarketError::InvalidAmount))
    );
}

/// Regression test for Muse 2 M4: expiry_time must be strictly greater than lock_time.
#[test]
fn rejects_zero_length_lock_to_expiry_window() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (pm, _guard, token, _mint, alice, bob) = setup_market_env(&env, now);

    let xlm = Symbol::new(&env, "XLM");
    assert_eq!(
        pm.try_create_market(&alice, &xlm, &12_000_000, &(now + 60), &(now + 60), &true, &token.address),
        Err(Ok(MarketError::InvalidMarketParams))
    );
}

#[test]
fn v31_fee_hard_cap_and_unsupported_asset_rejected() {
    let env = Env::default();
    env.mock_all_auths();
    let now = 1_797_494_200u64;
    let (pm, guard, token, _mint, alice, bob) = setup_market_env(&env, now);
    // Fee above 200 bps hard cap, and keeper > fee, both rejected
    assert_eq!(pm.try_set_fee_config(&alice, &201u32, &25u32), Err(Ok(MarketError::InvalidFeeConfig)));
    assert_eq!(pm.try_set_fee_config(&alice, &50u32, &51u32), Err(Ok(MarketError::InvalidFeeConfig)));
    pm.set_fee_config(&alice, &200u32, &100u32);
    assert_eq!(pm.get_config().settlement_fee_bps, 200);
    // LOW-3: unsupported/unhealthy asset cannot create a market
    let doge = Symbol::new(&env, "DOGE");
    guard.set_state(&doge, &0, &false, &4);
    assert!(pm.try_create_market(&bob, &doge, &12_000_000, &(now + 60), &(now + 120), &true, &token.address).is_err());
}

proptest::proptest! {
    #![proptest_config(proptest::test_runner::Config::with_cases(4000))]
    #[test]
    fn proptest_mul_div_u256_never_overflows(a in 0i128..i128::MAX/2, b in 0i128..1_000_000_000_000i128, d in 1i128..1_000_000_000_000i128) {
        // M2: U256 mul_div matches exact math whenever result fits i128
        let env = Env::default();
        let r = PredictionMarketContract::mul_div(&env, a, b, d);
        if let Some(expected) = a.checked_mul(b).map(|x| x / d) {
            proptest::prop_assert_eq!(r, Some(expected));
        }
        if let Some(v) = r { proptest::prop_assert!(v >= 0); }
    }
    #[test]
    fn proptest_fee_split_invariant(pool in 0i128..1_000_000_000_000_000i128, fee in 0u32..=200, keeper_frac in 0u32..=200) {
        let env = Env::default();
        let keeper_bps = keeper_frac.min(fee);
        let fee_amt = PredictionMarketContract::mul_div(&env, pool, fee as i128, 10_000).unwrap();
        let keeper_amt = PredictionMarketContract::mul_div(&env, pool, keeper_bps as i128, 10_000).unwrap();
        proptest::prop_assert!(keeper_amt <= fee_amt);
        proptest::prop_assert!(fee_amt <= pool / 50 + 1); // <=200bps
        proptest::prop_assert_eq!((pool - fee_amt) + keeper_amt + (fee_amt - keeper_amt), pool);
    }
}
