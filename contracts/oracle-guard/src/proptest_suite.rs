//! BM-2612-001 Slice B — deterministic proptest suite for `oracle-guard` (V2 code
//! at basis 23f9e1d). Pure properties call the real private helpers
//! (`normalize_price`, `calc_bps`, `sort_prices`, `sorted_median`); quorum /
//! staleness / jump properties run the real contract through the Soroban test
//! harness with mock SEP-40 feeds from `crate::test`.
//!
//! NOT covered here (awaiting V3 Slice A, absent from this codebase):
//! `get_guarded_price_at` / `inspect_feeds_at`, per-feed `max_staleness_secs`,
//! `FeedReading.is_outlier` / `GuardSnapshot.pruned_count`.
//!
//! Every property uses a fixed RNG seed so runs are deterministic.

#![cfg(test)]

extern crate std;

use super::*;
use crate::test::MockSecondary8Client;
use proptest::prelude::*;
use proptest::test_runner::RngSeed;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, Env, Symbol,
};
use std::vec::Vec as StdVec;

fn cfg(cases: u32, seed: u64) -> ProptestConfig {
    ProptestConfig {
        cases,
        rng_seed: RngSeed::Fixed(seed),
        failure_persistence: None,
        max_shrink_iters: 200,
        ..ProptestConfig::default()
    }
}

/// Raw prices spanning dust, realistic 8/14-decimal magnitudes, and extremes.
fn raw_price() -> impl Strategy<Value = i128> {
    prop_oneof![
        3 => -1_000_000i128..=1_000_000,
        4 => 1i128..=10_000_000_000_000_000,
        2 => (i128::MAX / 1_000_000)..=i128::MAX,
        1 => Just(100_000_000_000_000_000_000_000_000_000_000_000_000i128), // 1e38
        1 => Just(i128::MAX),
        1 => Just(0i128),
    ]
}

proptest! {
    #![proptest_config(cfg(1500, 0xB311_0001))]

    /// Decimal normalization 0..=38 (plus >38 rejection): result is `Some(v)`
    /// iff raw > 0, decimals <= 38, no overflow, and truncation does not
    /// reach zero; `v` then equals the exact floor-scaled value at 8 decimals.
    #[test]
    fn normalize_decimals_0_to_38_exact_floor_scaling(
        raw in raw_price(),
        decimals in 0u32..=45,
    ) {
        let got = OracleGuardContract::normalize_price(raw, decimals);
        // Independent spec recomputation with checked arithmetic.
        let expected: Option<i128> = if raw <= 0 || decimals > 38 {
            None
        } else if decimals > TARGET_DECIMALS {
            let factor = 10_i128.checked_pow(decimals - TARGET_DECIMALS).unwrap();
            match raw / factor {
                0 => None,
                v => Some(v),
            }
        } else if decimals < TARGET_DECIMALS {
            let factor = 10_i128.checked_pow(TARGET_DECIMALS - decimals).unwrap();
            raw.checked_mul(factor)
        } else {
            Some(raw)
        };
        prop_assert_eq!(got, expected);
        if let Some(v) = got {
            prop_assert!(v > 0);
        }
    }

    /// Monotonicity: a larger raw price never normalizes to a smaller value
    /// (when both sides are representable).
    #[test]
    fn normalize_monotonic_in_raw(
        a in 1i128..=i128::MAX / 2,
        delta in 0i128..=i128::MAX / 2,
        decimals in 0u32..=38,
    ) {
        let b = a + delta;
        if let (Some(na), Some(nb)) = (
            OracleGuardContract::normalize_price(a, decimals),
            OracleGuardContract::normalize_price(b, decimals),
        ) {
            prop_assert!(na <= nb);
        }
    }
}

proptest! {
    #![proptest_config(cfg(800, 0xB311_0002))]

    /// Overflow extremes (i128::MAX, 1e38): up-scaling that would overflow
    /// returns `None` (never wraps/panics); down-scaling huge values stays
    /// positive and exact.
    #[test]
    fn normalize_overflow_extremes_never_wrap(
        raw in prop_oneof![
            Just(i128::MAX),
            Just(100_000_000_000_000_000_000_000_000_000_000_000_000i128), // 1e38
            (i128::MAX / 10)..=i128::MAX,
        ],
        decimals in 0u32..=38,
    ) {
        let got = OracleGuardContract::normalize_price(raw, decimals);
        if decimals < TARGET_DECIMALS {
            // raw >= 1e38 / 10 > i128::MAX / 10^(8-decimals) for every dec < 8
            // except possibly dec=7 with raw just above MAX/10; check exactly:
            let factor = 10_i128.pow(TARGET_DECIMALS - decimals);
            if raw > i128::MAX / factor {
                prop_assert_eq!(got, None);
            } else {
                prop_assert_eq!(got, Some(raw * factor));
            }
        } else {
            let v = got.expect("down-scaling a huge positive price must succeed");
            prop_assert!(v > 0);
            let factor = 10_i128.checked_pow(decimals - TARGET_DECIMALS).unwrap();
            prop_assert_eq!(v, raw / factor);
        }
    }
}

proptest! {
    #![proptest_config(cfg(1500, 0xB311_0003))]

    /// Spread bps: exact floor value when representable, `u32::MAX` on
    /// overflow (breaker always trips, never saturates to a small value),
    /// and monotone non-decreasing in `diff` for a fixed base.
    #[test]
    fn calc_bps_exact_overflow_trips_and_monotonic(
        base in prop_oneof![
            4 => 1i128..=10_000_000_000_000,
            1 => Just(1i128),
            1 => (i128::MAX / 2)..=i128::MAX,
        ],
        diff_a in prop_oneof![
            4 => 0i128..=10_000_000_000_000,
            1 => Just(100_000_000_000_000_000_000_000_000_000_000_000_000i128), // 1e38
            1 => Just(i128::MAX),
        ],
        extra in 0i128..=1_000_000_000_000,
    ) {
        let bps_a = OracleGuardContract::calc_bps(diff_a, base);
        // Exactness / overflow-trip semantics.
        match diff_a.checked_mul(10_000).map(|v| v / base) {
            Some(v) if v <= u32::MAX as i128 => prop_assert_eq!(bps_a as i128, v),
            _ => prop_assert_eq!(bps_a, u32::MAX),
        }
        if diff_a == 0 {
            prop_assert_eq!(bps_a, 0);
        }
        // Monotonicity in diff.
        if let Some(diff_b) = diff_a.checked_add(extra) {
            let bps_b = OracleGuardContract::calc_bps(diff_b, base);
            prop_assert!(bps_a <= bps_b, "bps not monotone: {bps_a} > {bps_b}");
        }
    }
}

proptest! {
    #![proptest_config(cfg(800, 0xB311_0004))]

    /// `sort_prices` sorts ascending (permutation preserved) and
    /// `sorted_median` matches the reference median and lies in [min, max],
    /// including near-i128::MAX values (overflow-safe midpoint).
    #[test]
    fn sort_and_median_match_reference(
        prices in prop::collection::vec(
            prop_oneof![
                4 => 1i128..=10_000_000_000_000,
                1 => (i128::MAX - 1_000_000)..=i128::MAX,
            ],
            1..=9,
        ),
    ) {
        let env = Env::default();
        let mut v: Vec<i128> = Vec::new(&env);
        for p in &prices {
            v.push_back(*p);
        }
        OracleGuardContract::sort_prices(&mut v);

        let mut reference: StdVec<i128> = prices.clone();
        reference.sort_unstable();
        for (i, expected) in reference.iter().enumerate() {
            prop_assert_eq!(v.get(i as u32).unwrap(), *expected);
        }

        let median = OracleGuardContract::sorted_median(&v);
        let n = reference.len();
        let expected_median = if n % 2 == 1 {
            reference[n / 2]
        } else {
            let a = reference[n / 2 - 1];
            let b = reference[n / 2];
            a + (b - a) / 2
        };
        prop_assert_eq!(median, expected_median);
        prop_assert!(median >= reference[0] && median <= reference[n - 1]);
    }
}

// ---------------------------------------------------------------------------
// Harness properties: real contract + mock SEP-40 feeds.
// ---------------------------------------------------------------------------

const NOW: u64 = 1_797_494_200;

fn setup_guard<'a>(
    env: &'a Env,
    n_feeds: u32,
    min_quorum: u32,
) -> (OracleGuardContractClient<'a>, StdVec<MockSecondary8Client<'a>>) {
    env.mock_all_auths();
    env.ledger().with_mut(|li| li.timestamp = NOW);
    let admin = Address::generate(env);
    let mut feed_ids: Vec<Address> = Vec::new(env);
    let mut clients = StdVec::new();
    for _ in 0..n_feeds {
        let id = env.register(crate::test::MockSecondary8, ());
        feed_ids.push_back(id.clone());
        clients.push(MockSecondary8Client::new(env, &id));
    }
    let guard_id = env.register(OracleGuardContract, ());
    let guard = OracleGuardContractClient::new(env, &guard_id);
    guard.init(
        &admin,
        &feed_ids,
        &min_quorum,
        &900u64,  // max_staleness_secs
        &200u32,  // max_deviation_bps
        &1000u32, // max_jump_bps
    );
    (guard, clients)
}

proptest! {
    #![proptest_config(cfg(300, 0xB311_0005))]

    /// Outlier pruning, 3-5 feeds: inliers agreeing within ±50 bps of base
    /// plus exactly one outlier displaced 500..=5000 bps (either direction)
    /// always yields a healthy guarded price from the inliers only
    /// (fresh_count == n-1, median inside the inlier band, spread <= 200).
    #[test]
    fn single_outlier_pruned_3_to_5_feeds(
        n in 3u32..=5,
        base in 1_000_000i128..=5_000_000_000_000,
        inlier_offsets in prop::collection::vec(-50i128..=50, 4),
        outlier_bps in 500i128..=5_000,
        outlier_up in any::<bool>(),
        outlier_idx in 0usize..5,
    ) {
        let env = Env::default();
        let (guard, feeds) = setup_guard(&env, n, 2);
        let xlm = Symbol::new(&env, "XLM");
        let out_pos = outlier_idx % n as usize;
        let mut inlier_prices = StdVec::new();
        let mut off_iter = inlier_offsets.iter();
        for (i, feed) in feeds.iter().enumerate() {
            let price = if i == out_pos {
                if outlier_up {
                    base * (10_000 + outlier_bps) / 10_000
                } else {
                    base * (10_000 - outlier_bps) / 10_000
                }
            } else {
                let off = off_iter.next().unwrap();
                let p = base * (10_000 + off) / 10_000;
                inlier_prices.push(p);
                p
            };
            feed.set(&xlm, &price, &NOW);
        }
        let snap = guard.inspect_feeds(&xlm);
        prop_assert!(snap.healthy, "expected healthy after pruning, got error {}", snap.error_code);
        prop_assert_eq!(snap.fresh_count, n - 1);
        prop_assert!(snap.spread_bps <= 200);
        let in_min = *inlier_prices.iter().min().unwrap();
        let in_max = *inlier_prices.iter().max().unwrap();
        prop_assert!(snap.median_price >= in_min && snap.median_price <= in_max);
        let gp = guard.get_guarded_price(&xlm);
        prop_assert_eq!(gp.price, snap.median_price);
        prop_assert_eq!(gp.fresh_count, n - 1);
    }

    /// Two outliers in opposite directions with quorum set above the inlier
    /// count (min_quorum = n-1, inliers = n-2): quorum is broken, so the
    /// breaker trips with OracleDeviationExceeded (#5) — never a price.
    #[test]
    fn two_opposite_outliers_broken_quorum_reverts(
        n in 3u32..=5,
        base in 1_000_000i128..=5_000_000_000_000,
        up_bps in 500i128..=5_000,
        down_bps in 500i128..=5_000,
    ) {
        let env = Env::default();
        let (guard, feeds) = setup_guard(&env, n, n - 1);
        let xlm = Symbol::new(&env, "XLM");
        for (i, feed) in feeds.iter().enumerate() {
            let price = match i {
                0 => base * (10_000 + up_bps) / 10_000,
                1 => base * (10_000 - down_bps) / 10_000,
                _ => base,
            };
            feed.set(&xlm, &price, &NOW);
        }
        let snap = guard.inspect_feeds(&xlm);
        prop_assert!(!snap.healthy);
        prop_assert_eq!(snap.error_code, GuardError::OracleDeviationExceeded as u32);
        prop_assert_eq!(
            guard.try_get_guarded_price(&xlm),
            Err(Ok(GuardError::OracleDeviationExceeded))
        );
    }
}

proptest! {
    #![proptest_config(cfg(300, 0xB311_0006))]

    /// Staleness / future-skew boundary (2-feed quorum): the second feed is
    /// fresh iff -60 <= age <= 900 seconds (age < 0 = future timestamp,
    /// MAX_FUTURE_SKEW_SECS = 60, max_staleness_secs = 900). Healthy exactly
    /// in that window; otherwise InsufficientFreshFeeds (#4), fresh_count 1.
    #[test]
    fn staleness_and_future_skew_boundary(
        age in prop_oneof![
            3 => -200i64..=2_000,
            2 => -65i64..=-55,   // around future-skew edge -60
            2 => 895i64..=905,   // around staleness edge 900
        ],
        base in 1_000_000i128..=5_000_000_000_000,
    ) {
        let env = Env::default();
        let (guard, feeds) = setup_guard(&env, 2, 2);
        let xlm = Symbol::new(&env, "XLM");
        feeds[0].set(&xlm, &base, &NOW);
        let ts2 = (NOW as i64 - age) as u64;
        feeds[1].set(&xlm, &base, &ts2);

        let snap = guard.inspect_feeds(&xlm);
        let expect_fresh = (-60..=900).contains(&age);
        prop_assert_eq!(snap.healthy, expect_fresh, "age={}", age);
        if expect_fresh {
            prop_assert_eq!(snap.fresh_count, 2);
            prop_assert_eq!(guard.get_guarded_price(&xlm).price, base);
        } else {
            prop_assert_eq!(snap.fresh_count, 1);
            prop_assert_eq!(snap.error_code, GuardError::InsufficientFreshFeeds as u32);
            prop_assert_eq!(
                guard.try_get_guarded_price(&xlm),
                Err(Ok(GuardError::InsufficientFreshFeeds))
            );
        }
    }

    /// Jump guard: after an accepted price, a move of >1000 bps within the
    /// 900s staleness window trips PriceJumpExceeded (#6); moves <=1000 bps,
    /// or any move after the window elapses, are accepted.
    #[test]
    fn jump_guard_boundary(
        base in 10_000_000i128..=5_000_000_000_000,
        jump_bps in prop_oneof![
            3 => -3_000i128..=3_000,
            2 => 990i128..=1_010,
            2 => -1_010i128..=-990,
        ],
        dt in prop_oneof![
            3 => 0u64..=2_000,
            2 => 895u64..=905,
        ],
    ) {
        let env = Env::default();
        let (guard, feeds) = setup_guard(&env, 2, 2);
        let xlm = Symbol::new(&env, "XLM");
        feeds[0].set(&xlm, &base, &NOW);
        feeds[1].set(&xlm, &base, &NOW);
        prop_assert_eq!(guard.get_guarded_price(&xlm).price, base);

        let new_price = base * (10_000 + jump_bps) / 10_000;
        let later = NOW + dt;
        env.ledger().with_mut(|li| li.timestamp = later);
        feeds[0].set(&xlm, &new_price, &later);
        feeds[1].set(&xlm, &new_price, &later);

        // Actual jump in bps from the realized (floored) prices.
        let diff = (new_price - base).abs();
        let actual_bps = diff * 10_000 / base;
        let expect_trip = dt <= 900 && actual_bps > 1000;
        let snap = guard.inspect_feeds(&xlm);
        prop_assert_eq!(snap.healthy, !expect_trip, "dt={} actual_bps={}", dt, actual_bps);
        if expect_trip {
            prop_assert_eq!(snap.error_code, GuardError::PriceJumpExceeded as u32);
            prop_assert_eq!(
                guard.try_get_guarded_price(&xlm),
                Err(Ok(GuardError::PriceJumpExceeded))
            );
        } else {
            prop_assert_eq!(guard.get_guarded_price(&xlm).price, new_price);
        }
    }
}
