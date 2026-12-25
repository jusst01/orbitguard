//! BM-2612-001 Slice B — deterministic proptest suite for `prediction-market`
//! (V2 code at basis 23f9e1d). Pure properties call the real production
//! arithmetic via `PredictionMarketContract::compute_payout` (extracted
//! verbatim from `claim`, behavior unchanged); lifecycle properties run the
//! real contract through the Soroban harness in `crate::test` (mock guard +
//! Stellar Asset Contract collateral).
//!
//! NOT covered here (awaiting V3 Slice A): historical-expiry settlement via
//! `get_guarded_price_at` and emergency refund via `inspect_feeds_at` — the
//! V2 contract settles at spot price at call time.
//!
//! Every property uses a fixed RNG seed so runs are deterministic.

#![cfg(test)]

extern crate std;

use super::*;
use proptest::prelude::*;
use proptest::test_runner::RngSeed;
use soroban_sdk::{testutils::Ledger, Symbol};

fn cfg(cases: u32, seed: u64) -> ProptestConfig {
    ProptestConfig {
        cases,
        rng_seed: RngSeed::Fixed(seed),
        failure_persistence: None,
        max_shrink_iters: 200,
        ..ProptestConfig::default()
    }
}

fn payout(status: MarketStatus, yes_pool: i128, no_pool: i128, yes: i128, no: i128) -> i128 {
    PredictionMarketContract::compute_payout(status, yes_pool, no_pool, yes, no)
        .expect("payout within generated bounds must not overflow")
}

proptest! {
    #![proptest_config(cfg(1200, 0xB311_1001))]

    /// Escrow conservation + zero-dust bound: for any set of bettors staking
    /// on either/both sides, sum of payouts never exceeds the total pool.
    /// Refunded markets return the pool exactly (zero dust); settled markets
    /// leave dust strictly below the number of winning bettors (each floor
    /// division loses < 1 stroop), and losers receive exactly 0.
    #[test]
    fn escrow_conservation_and_dust_bound(
        stakes in prop::collection::vec((0i128..=1_000_000_000_000, 0i128..=1_000_000_000_000), 1..=8),
        status_idx in 0usize..3,
    ) {
        let yes_pool: i128 = stakes.iter().map(|s| s.0).sum();
        let no_pool: i128 = stakes.iter().map(|s| s.1).sum();
        prop_assume!(yes_pool > 0 && no_pool > 0);
        let total = yes_pool + no_pool;
        let status = [MarketStatus::SettledYes, MarketStatus::SettledNo, MarketStatus::Refunded][status_idx];

        let mut paid: i128 = 0;
        let mut winners: i128 = 0;
        for (yes, no) in &stakes {
            let p = payout(status, yes_pool, no_pool, *yes, *no);
            prop_assert!(p >= 0 && p <= total);
            match status {
                MarketStatus::SettledYes => {
                    if *yes == 0 { prop_assert_eq!(p, 0); } else { winners += 1; }
                }
                MarketStatus::SettledNo => {
                    if *no == 0 { prop_assert_eq!(p, 0); } else { winners += 1; }
                }
                _ => prop_assert_eq!(p, yes + no),
            }
            paid += p;
        }
        prop_assert!(paid <= total, "overpay: paid {paid} > pool {total}");
        let dust = total - paid;
        if status == MarketStatus::Refunded {
            prop_assert_eq!(dust, 0, "refund must drain escrow exactly");
        } else {
            prop_assert!(dust < winners, "dust {dust} >= winners {winners}");
        }
    }

    /// Rounding floor never overpays: a winner's payout is the exact floor
    /// of stake * total / winning_pool, is at least their stake (pool >=
    /// winning pool), and never exceeds the total pool.
    #[test]
    fn rounding_floor_never_overpays(
        stake in 1i128..=1_000_000_000_000_000,
        other_winners in 0i128..=1_000_000_000_000_000,
        losing_pool in 0i128..=1_000_000_000_000_000,
        yes_wins in any::<bool>(),
    ) {
        let win_pool = stake + other_winners;
        let total = win_pool + losing_pool;
        let (status, yes_pool, no_pool, yes_stake, no_stake) = if yes_wins {
            (MarketStatus::SettledYes, win_pool, losing_pool, stake, 0)
        } else {
            (MarketStatus::SettledNo, losing_pool, win_pool, 0, stake)
        };
        let p = payout(status, yes_pool, no_pool, yes_stake, no_stake);
        // Exact floor characterization (products bounded: <= ~4e30 < i128::MAX).
        prop_assert!(p * win_pool <= stake * total);
        prop_assert!((p + 1) * win_pool > stake * total);
        prop_assert!(p >= stake);
        prop_assert!(p <= total);
    }
}

proptest! {
    #![proptest_config(cfg(600, 0xB311_1002))]

    /// One-sided / refunded markets pay back 100% of principal on both
    /// sides combined, exactly, for any stakes (including zero).
    #[test]
    fn refund_pays_back_100_percent_principal(
        yes_pool in 0i128..=1_000_000_000_000_000,
        no_pool in 0i128..=1_000_000_000_000_000,
        yes_stake in 0i128..=1_000_000_000_000_000,
        no_stake in 0i128..=1_000_000_000_000_000,
    ) {
        let p = payout(MarketStatus::Refunded, yes_pool, no_pool, yes_stake, no_stake);
        prop_assert_eq!(p, yes_stake + no_stake);
    }

    /// Overflow safety at extremes: huge pools/stakes near i128::MAX return
    /// `InvalidAmount` (or an exact in-range payout) — never panic or wrap.
    /// `Open` markets are always rejected as not finalized.
    #[test]
    fn payout_overflow_extremes_and_open_rejected(
        yes_pool in prop_oneof![0i128..=i128::MAX, Just(i128::MAX), Just(i128::MAX / 2)],
        no_pool in prop_oneof![0i128..=i128::MAX, Just(i128::MAX), Just(i128::MAX / 2)],
        yes_stake in prop_oneof![0i128..=i128::MAX, Just(i128::MAX)],
        no_stake in prop_oneof![0i128..=i128::MAX, Just(i128::MAX)],
        status_idx in 0usize..4,
    ) {
        let status = [
            MarketStatus::Open,
            MarketStatus::SettledYes,
            MarketStatus::SettledNo,
            MarketStatus::Refunded,
        ][status_idx];
        let res = PredictionMarketContract::compute_payout(
            status, yes_pool, no_pool, yes_stake, no_stake,
        );
        // Total-pool overflow is checked first for every status.
        if yes_pool.checked_add(no_pool).is_none() {
            prop_assert_eq!(res, Err(MarketError::InvalidAmount));
        } else if status == MarketStatus::Open {
            prop_assert_eq!(res, Err(MarketError::MarketNotFinalized));
        } else if let Ok(p) = res {
            prop_assert!(p >= 0);
        } else {
            prop_assert_eq!(res, Err(MarketError::InvalidAmount));
        }
    }
}

// ---------------------------------------------------------------------------
// Harness properties: real contract + mock guard + SAC collateral.
// ---------------------------------------------------------------------------

const NOW: u64 = 1_797_494_200;

proptest! {
    #![proptest_config(cfg(150, 0xB311_1003))]

    /// Full lifecycle conservation + anti-double-claim: winner claims the
    /// exact floor payout once (second claim = AlreadyClaimed), loser gets
    /// NothingToClaim, and token balances reconcile to the stroop
    /// (contract retains only floor dust < 1 stroop for a single winner,
    /// i.e. exactly total - payout).
    #[test]
    fn lifecycle_claim_conservation_and_anti_double_claim(
        yes_bet in 1_000_000i128..=500_000_000, // >= MIN_BET_STROOPS, within mint
        no_bet in 1_000_000i128..=500_000_000,
        yes_wins in any::<bool>(),
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let (pm, guard, token, _mint, alice, bob) = crate::test::setup_market_env(&env, NOW);
        let xlm = Symbol::new(&env, "XLM");
        guard.set_state(&xlm, &11_800_000, &true, &0);
        let id = pm.create_market(&alice, &xlm, &12_000_000, &(NOW + 60), &(NOW + 120), &true);
        pm.place_bet(&alice, &id, &Side::Yes, &yes_bet);
        pm.place_bet(&bob, &id, &Side::No, &no_bet);

        env.ledger().with_mut(|li| li.timestamp = NOW + 120);
        let settle_price = if yes_wins { 12_500_000 } else { 11_500_000 };
        guard.set_state(&xlm, &settle_price, &true, &0);
        let settled = pm.settle(&id);
        prop_assert_eq!(
            settled.status,
            if yes_wins { MarketStatus::SettledYes } else { MarketStatus::SettledNo }
        );

        let total = yes_bet + no_bet;
        let (winner, loser, win_stake) = if yes_wins {
            (&alice, &bob, yes_bet)
        } else {
            (&bob, &alice, no_bet)
        };
        let expected = win_stake * total / win_stake; // sole winner on side
        prop_assert_eq!(expected, total);
        let contract_addr = pm.address.clone();
        prop_assert_eq!(token.balance(&contract_addr), total);

        let paid = pm.claim(winner, &id);
        prop_assert_eq!(paid, expected);
        prop_assert_eq!(token.balance(&contract_addr), total - paid);
        // Anti-double-claim and loser rejection.
        prop_assert_eq!(pm.try_claim(winner, &id), Err(Ok(MarketError::AlreadyClaimed)));
        prop_assert_eq!(pm.try_claim(loser, &id), Err(Ok(MarketError::NothingToClaim)));
        prop_assert!(pm.get_position(&id, winner).claimed);
    }

    /// One-sided pool through the real settle path: status becomes Refunded
    /// (no division by zero) and the sole bettor recovers 100% principal.
    #[test]
    fn one_sided_pool_settles_to_full_refund(
        bet in 1_000_000i128..=500_000_000,
        on_yes in any::<bool>(),
        settle_price in 1_000_000i128..=50_000_000,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let (pm, guard, token, _mint, alice, _bob) = crate::test::setup_market_env(&env, NOW);
        let xlm = Symbol::new(&env, "XLM");
        guard.set_state(&xlm, &11_800_000, &true, &0);
        let id = pm.create_market(&alice, &xlm, &12_000_000, &(NOW + 60), &(NOW + 120), &true);
        pm.place_bet(&alice, &id, &if on_yes { Side::Yes } else { Side::No }, &bet);
        let balance_after_bet = token.balance(&alice);

        env.ledger().with_mut(|li| li.timestamp = NOW + 120);
        guard.set_state(&xlm, &settle_price, &true, &0);
        let settled = pm.settle(&id);
        prop_assert_eq!(settled.status, MarketStatus::Refunded);
        prop_assert_eq!(pm.claim(&alice, &id), bet);
        prop_assert_eq!(token.balance(&alice), balance_after_bet + bet);
        prop_assert_eq!(pm.try_claim(&alice, &id), Err(Ok(MarketError::AlreadyClaimed)));
    }
}

proptest! {
    #![proptest_config(cfg(200, 0xB311_1004))]

    /// Lock / expiry / grace boundaries through the real contract:
    /// bet at lock-1 OK, bet at lock = BettingClosed; settle at expiry-1 =
    /// NotExpiredYet; emergency refund at expiry+grace-1 =
    /// GracePeriodNotElapsed; at expiry+grace it succeeds iff the oracle is
    /// unhealthy, else OracleHealthyCannotEmergencyRefund (#17).
    /// (Default grace period in the harness config is 900s.)
    #[test]
    fn lock_expiry_grace_boundaries(
        lock_delta in 10u64..=10_000,
        expiry_delta in 10u64..=10_000,
        oracle_healthy_at_grace in any::<bool>(),
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let (pm, guard, _token, _mint, alice, bob) = crate::test::setup_market_env(&env, NOW);
        let xlm = Symbol::new(&env, "XLM");
        guard.set_state(&xlm, &11_800_000, &true, &0);
        let lock = NOW + lock_delta;
        let expiry = lock + expiry_delta;
        let id = pm.create_market(&alice, &xlm, &12_000_000, &lock, &expiry, &true);

        // Bet one second before lock: OK. At lock: BettingClosed.
        env.ledger().with_mut(|li| li.timestamp = lock - 1);
        pm.place_bet(&alice, &id, &Side::Yes, &100_000_000);
        env.ledger().with_mut(|li| li.timestamp = lock);
        prop_assert_eq!(
            pm.try_place_bet(&bob, &id, &Side::No, &100_000_000),
            Err(Ok(MarketError::BettingClosed))
        );

        // Settle one second before expiry: NotExpiredYet.
        env.ledger().with_mut(|li| li.timestamp = expiry - 1);
        prop_assert_eq!(pm.try_settle(&id), Err(Ok(MarketError::NotExpiredYet)));

        // Emergency refund one second before expiry + grace (900s).
        guard.set_state(&xlm, &0, &false, &4);
        env.ledger().with_mut(|li| li.timestamp = expiry + 899);
        prop_assert_eq!(
            pm.try_trigger_emergency_refund(&id),
            Err(Ok(MarketError::GracePeriodNotElapsed))
        );

        // At expiry + grace exactly.
        env.ledger().with_mut(|li| li.timestamp = expiry + 900);
        if oracle_healthy_at_grace {
            guard.set_state(&xlm, &12_500_000, &true, &0);
            prop_assert_eq!(
                pm.try_trigger_emergency_refund(&id),
                Err(Ok(MarketError::OracleHealthyCannotEmergencyRefund))
            );
            prop_assert_eq!(pm.get_market(&id).status, MarketStatus::Open);
        } else {
            let refunded = pm.trigger_emergency_refund(&id);
            prop_assert_eq!(refunded.status, MarketStatus::Refunded);
            prop_assert_eq!(pm.claim(&alice, &id), 100_000_000);
        }
    }
}
