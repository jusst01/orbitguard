//! BM-2612-001 Slice B — deterministic proptest suite for `secondary-oracle`
//! (V2 code at basis 23f9e1d), run through the real contract harness in
//! `crate::test` with real Ed25519 signatures.
//!
//! HONEST V2 FINDINGS encoded below (awaiting V3 Slice A — these properties
//! assert CURRENT behavior and must be flipped when V3 lands):
//! * `disable_lab_mode` does NOT clear existing `LabOverride`s and
//!   `lastprice` does not gate on the lab-mode flag (mandate P0-3), so a
//!   pre-existing override keeps being served after disabling. New overrides
//!   are blocked.
//! * `price(asset, ts)` is an exact-key lookup, not a floor lookup: only the
//!   exact submission timestamp returns a value. The bounded ring-buffer
//!   floor lookup is V3 work.
//! * No ML-DSA-44 / `submit_pq_signed_price` exists yet (V3, CAP-87).
//!
//! Every property uses a fixed RNG seed so runs are deterministic.

#![cfg(test)]

extern crate std;

use super::*;
use crate::test::{setup_oracle, sign_payload};
use proptest::prelude::*;
use proptest::test_runner::RngSeed;
use soroban_sdk::{testutils::Address as _, Address, Env, Symbol};

fn cfg(cases: u32, seed: u64) -> ProptestConfig {
    ProptestConfig {
        cases,
        rng_seed: RngSeed::Fixed(seed),
        failure_persistence: None,
        max_shrink_iters: 200,
        ..ProptestConfig::default()
    }
}

const ASSETS: [&str; 3] = ["XLM", "BTC", "ETH"];

fn submit(
    env: &Env,
    client: &SecondaryOracleContractClient<'_>,
    key: &ed25519_dalek::SigningKey,
    asset: &Symbol,
    price: i128,
    ts: u64,
    nonce: u64,
) -> Result<(), OracleError> {
    let payload = client.get_signing_payload(asset, &price, &ts, &nonce);
    let sig = sign_payload(env, key, &payload);
    match client.try_submit_signed_price(asset, &price, &ts, &nonce, &sig) {
        Ok(Ok(())) => Ok(()),
        Err(Ok(e)) => Err(e),
        other => panic!("unexpected submit result: {other:?}"),
    }
}

proptest! {
    #![proptest_config(cfg(250, 0xB311_2001))]

    /// Monotonic nonce: after accepting nonce n1, any replay/lower nonce
    /// (including 0) is rejected with InvalidNonce and changes nothing;
    /// a higher nonce is accepted and becomes the stored nonce, with
    /// `lastprice` serving the latest accepted price. Nonces are per-asset:
    /// another asset still accepts nonce 1.
    #[test]
    fn monotonic_nonce_per_asset(
        asset_idx in 0usize..3,
        price1 in 1i128..=5_000_000_000_000,
        price2 in 1i128..=5_000_000_000_000,
        n1 in 1u64..=1_000_000,
        replay_delta in 0u64..=1_000_000,
        advance in 1u64..=1_000_000,
        ts in 1u64..=2_000_000_000,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _admin, key) = setup_oracle(&env, true);
        let sym = Symbol::new(&env, ASSETS[asset_idx]);

        prop_assert!(submit(&env, &client, &key, &sym, price1, ts, n1).is_ok());
        prop_assert_eq!(client.nonce(&sym), n1);

        // Replay / lower / zero nonce: rejected, state unchanged.
        let bad_nonce = n1.saturating_sub(replay_delta);
        prop_assert_eq!(
            submit(&env, &client, &key, &sym, price2, ts, bad_nonce),
            Err(OracleError::InvalidNonce)
        );
        prop_assert_eq!(client.nonce(&sym), n1);
        prop_assert_eq!(
            client.lastprice(&Asset::Other(sym.clone())),
            Some(PriceData { price: price1, timestamp: ts })
        );

        // Higher nonce accepted.
        let n2 = n1 + advance;
        prop_assert!(submit(&env, &client, &key, &sym, price2, ts, n2).is_ok());
        prop_assert_eq!(client.nonce(&sym), n2);
        prop_assert_eq!(
            client.lastprice(&Asset::Other(sym.clone())),
            Some(PriceData { price: price2, timestamp: ts })
        );

        // Per-asset isolation: a different asset starts from nonce 0.
        let other = Symbol::new(&env, ASSETS[(asset_idx + 1) % 3]);
        prop_assert_eq!(client.nonce(&other), 0);
        prop_assert!(submit(&env, &client, &key, &other, price1, ts, 1).is_ok());
        prop_assert_eq!(client.nonce(&other), 1);
        prop_assert_eq!(client.nonce(&sym), n2);
    }

    /// Exact-key historical lookup (CURRENT V2 behavior; floor lookup via
    /// ring buffer is awaiting V3): `price(asset, ts)` returns the snapshot
    /// only at the exact submission timestamp; ts ± delta (delta >= 1) and
    /// never-submitted assets return None.
    #[test]
    fn price_exact_key_lookup_current_v2(
        asset_idx in 0usize..3,
        price in 1i128..=5_000_000_000_000,
        ts in 100_000u64..=2_000_000_000,
        delta in 1u64..=100_000,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _admin, key) = setup_oracle(&env, true);
        let sym = Symbol::new(&env, ASSETS[asset_idx]);
        prop_assert!(submit(&env, &client, &key, &sym, price, ts, 1).is_ok());

        let asset = Asset::Other(sym.clone());
        prop_assert_eq!(
            client.price(&asset, &ts),
            Some(PriceData { price, timestamp: ts })
        );
        prop_assert_eq!(client.price(&asset, &(ts + delta)), None);
        prop_assert_eq!(client.price(&asset, &(ts - delta)), None);
        let other = Asset::Other(Symbol::new(&env, ASSETS[(asset_idx + 1) % 3]));
        prop_assert_eq!(client.price(&other, &ts), None);
    }
}

proptest! {
    #![proptest_config(cfg(200, 0xB311_2002))]

    /// Lab-override isolation: overriding one asset changes only that
    /// asset's `lastprice`; other assets keep serving their signed prices,
    /// and clearing the override restores the signed price exactly.
    #[test]
    fn lab_override_isolated_per_asset(
        asset_idx in 0usize..3,
        signed in prop::collection::vec(1i128..=5_000_000_000_000, 3),
        spoof in 1i128..=5_000_000_000_000,
        ts in 1u64..=2_000_000_000,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _admin, key) = setup_oracle(&env, true);
        let syms: std::vec::Vec<Symbol> =
            ASSETS.iter().map(|a| Symbol::new(&env, a)).collect();
        for (i, sym) in syms.iter().enumerate() {
            prop_assert!(submit(&env, &client, &key, sym, signed[i], ts, 1).is_ok());
        }

        let caller = Address::generate(&env);
        let target = &syms[asset_idx];
        client.set_lab_override(&caller, target, &spoof, &ts);
        for (i, sym) in syms.iter().enumerate() {
            let expected = if i == asset_idx { spoof } else { signed[i] };
            prop_assert_eq!(
                client.lastprice(&Asset::Other(sym.clone())),
                Some(PriceData { price: expected, timestamp: ts })
            );
            prop_assert_eq!(client.is_lab_overridden(sym), i == asset_idx);
        }

        client.clear_lab_override(&caller, target);
        prop_assert!(!client.is_lab_overridden(target));
        prop_assert_eq!(
            client.lastprice(&Asset::Other(target.clone())),
            Some(PriceData { price: signed[asset_idx], timestamp: ts })
        );
    }

    /// `disable_lab_mode` — CURRENT V2 behavior (atomic clearing + lastprice
    /// gating are awaiting V3, mandate P0-3): disabling blocks ALL new
    /// overrides with LabModeDisabled, but a pre-existing override is NOT
    /// cleared and keeps being served by `lastprice`. This property pins the
    /// known gap so the V3 fix visibly flips it; it must be updated to
    /// assert atomic clearing + signed-price isolation when Slice A lands.
    #[test]
    fn disable_lab_mode_blocks_new_but_v2_keeps_existing_override(
        asset_idx in 0usize..3,
        signed_price in 1i128..=5_000_000_000_000,
        spoof in 1i128..=5_000_000_000_000,
        ts in 1u64..=2_000_000_000,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _admin, key) = setup_oracle(&env, true);
        let sym = Symbol::new(&env, ASSETS[asset_idx]);
        prop_assert!(submit(&env, &client, &key, &sym, signed_price, ts, 1).is_ok());

        let caller = Address::generate(&env);
        client.set_lab_override(&caller, &sym, &spoof, &ts);
        prop_assert!(client.lab_mode());

        client.disable_lab_mode();
        prop_assert!(!client.lab_mode());

        // New overrides blocked on every registered asset.
        for name in ASSETS {
            let s = Symbol::new(&env, name);
            prop_assert_eq!(
                client.try_set_lab_override(&caller, &s, &spoof, &ts),
                Err(Ok(OracleError::LabModeDisabled))
            );
        }

        // KNOWN V2 GAP (P0-3, awaiting V3): existing override survives and
        // is still served by lastprice despite lab mode being disabled.
        prop_assert!(client.is_lab_overridden(&sym));
        prop_assert_eq!(
            client.lastprice(&Asset::Other(sym.clone())),
            Some(PriceData { price: spoof, timestamp: ts })
        );

        // Manual clear still restores the signed price (isolation intact).
        client.clear_lab_override(&caller, &sym);
        prop_assert_eq!(
            client.lastprice(&Asset::Other(sym)),
            Some(PriceData { price: signed_price, timestamp: ts })
        );
    }
}
