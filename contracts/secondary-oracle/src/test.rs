#![cfg(test)]

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{testutils::{Address as _, Ledger as _}, Env, Symbol};

fn test_signing_key() -> SigningKey {
    SigningKey::from_bytes(&[7u8; 32])
}

fn sign_payload(env: &Env, key: &SigningKey, payload: &Bytes) -> BytesN<64> {
    let mut raw = [0u8; 512];
    let len = payload.len() as usize;
    payload.copy_into_slice(&mut raw[..len]);
    let sig = key.sign(&raw[..len]);
    BytesN::from_array(env, &sig.to_bytes())
}

fn setup_oracle(
    env: &Env,
    lab_mode: bool,
) -> (SecondaryOracleContractClient<'_>, Address, SigningKey) {
    let admin = Address::generate(env);
    let key = test_signing_key();
    let pubkey = BytesN::from_array(env, key.verifying_key().as_bytes());
    let contract_id = env.register(SecondaryOracleContract, ());
    let client = SecondaryOracleContractClient::new(env, &contract_id);
    client.init(&admin, &pubkey, &8u32, &60u32, &lab_mode);
    (client, admin, key)
}

#[test]
fn accepts_valid_ed25519_signed_price_and_serves_sep40() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, key) = setup_oracle(&env, true);

    let xlm = Symbol::new(&env, "XLM");
    let price = 11_842_479i128; // $0.11842479 (8 decimals)
    let ts = 1_797_494_100u64;
    let nonce = 1u64;

    let payload = client.get_signing_payload(&xlm, &price, &ts, &nonce);
    let sig = sign_payload(&env, &key, &payload);

    client.submit_signed_price(&xlm, &price, &ts, &nonce, &sig);

    assert_eq!(client.decimals(), 8);
    assert_eq!(client.resolution(), 60);
    assert_eq!(client.nonce(&xlm), 1);

    let sep40_asset = Asset::Other(xlm.clone());
    let data = client.lastprice(&sep40_asset).expect("price must exist");
    assert_eq!(
        data,
        PriceData {
            price,
            timestamp: ts
        }
    );
    assert_eq!(client.price(&sep40_asset, &ts), Some(data));
    assert!(client.assets().contains(&sep40_asset));
}

#[test]
fn rejects_tampered_ed25519_signature() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, key) = setup_oracle(&env, true);

    let btc = Symbol::new(&env, "BTC");
    let real_price = 4_522_424_587_396i128;
    let tampered_price = 9_999_999_999_999i128;
    let ts = 1_797_494_100u64;
    let nonce = 1u64;

    let payload = client.get_signing_payload(&btc, &real_price, &ts, &nonce);
    let sig = sign_payload(&env, &key, &payload);

    // Submitting tampered price with signature over real_price must fail crypto verification
    let res = client.try_submit_signed_price(&btc, &tampered_price, &ts, &nonce, &sig);
    assert!(res.is_err());
    assert_eq!(client.lastprice(&Asset::Other(btc)), None);
}

#[test]
fn rejects_replayed_or_non_increasing_nonce() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, key) = setup_oracle(&env, true);

    let xlm = Symbol::new(&env, "XLM");
    let ts = 1_797_494_100u64;
    let payload1 = client.get_signing_payload(&xlm, &11_800_000, &ts, &1);
    let sig1 = sign_payload(&env, &key, &payload1);
    client.submit_signed_price(&xlm, &11_800_000, &ts, &1, &sig1);

    // Replaying nonce 1 must fail with InvalidNonce
    let res = client.try_submit_signed_price(&xlm, &11_800_000, &ts, &1, &sig1);
    assert_eq!(res, Err(Ok(OracleError::InvalidNonce)));

    // Zero nonce must also fail
    let payload0 = client.get_signing_payload(&xlm, &11_800_000, &ts, &0);
    let sig0 = sign_payload(&env, &key, &payload0);
    let res0 = client.try_submit_signed_price(&xlm, &11_800_000, &ts, &0, &sig0);
    assert_eq!(res0, Err(Ok(OracleError::InvalidNonce)));
}

#[test]
fn rejects_non_positive_price() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, key) = setup_oracle(&env, true);

    let xlm = Symbol::new(&env, "XLM");
    let ts = 1_797_494_100u64;
    let payload = client.get_signing_payload(&xlm, &0, &ts, &1);
    let sig = sign_payload(&env, &key, &payload);

    let res = client.try_submit_signed_price(&xlm, &0, &ts, &1, &sig);
    assert_eq!(res, Err(Ok(OracleError::InvalidPrice)));
}

#[test]
fn lab_override_takes_precedence_and_clears_back_to_signed_price() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, key) = setup_oracle(&env, true);

    let xlm = Symbol::new(&env, "XLM");
    let signed_price = 11_840_000i128;
    let ts = 1_797_494_100u64;
    let payload = client.get_signing_payload(&xlm, &signed_price, &ts, &1);
    let sig = sign_payload(&env, &key, &payload);
    client.submit_signed_price(&xlm, &signed_price, &ts, &1, &sig);

    let judge = Address::generate(&env);
    let spoof_price = 13_616_000i128; // +15% flash crash/spike spoof
    client.set_lab_override(&judge, &xlm, &spoof_price, &ts);

    assert!(client.is_lab_overridden(&xlm));
    assert_eq!(
        client.lastprice(&Asset::Other(xlm.clone())),
        Some(PriceData {
            price: spoof_price,
            timestamp: ts
        })
    );

    // Clearing lab override cleanly restores legitimate signed price
    client.clear_lab_override(&judge, &xlm);
    assert!(!client.is_lab_overridden(&xlm));
    assert_eq!(
        client.lastprice(&Asset::Other(xlm)),
        Some(PriceData {
            price: signed_price,
            timestamp: ts
        })
    );
}

#[test]
fn disable_lab_mode_permanently_blocks_overrides() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, _key) = setup_oracle(&env, true);

    assert!(client.lab_mode());
    client.disable_lab_mode();
    assert!(!client.lab_mode());

    let judge = Address::generate(&env);
    let xlm = Symbol::new(&env, "XLM");
    let res = client.try_set_lab_override(&judge, &xlm, &99_000_000, &1_797_494_100);
    assert_eq!(res, Err(Ok(OracleError::LabModeDisabled)));
}

#[test]
fn rejects_unsupported_asset_in_set_lab_override_preventing_dos() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, _key) = setup_oracle(&env, true);

    let attacker = Address::generate(&env);
    let spam_sym = Symbol::new(&env, "SPAM999");
    let res = client.try_set_lab_override(&attacker, &spam_sym, &10_000_000, &1_797_494_100);
    assert_eq!(res, Err(Ok(OracleError::UnsupportedAsset)));
    // Only pre-registered XLM/BTC/ETH remain in instance storage
    assert_eq!(client.assets().len(), 3);
}

#[test]
fn admin_can_rotate_signer_key() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, old_key) = setup_oracle(&env, true);

    let new_key = SigningKey::from_bytes(&[42u8; 32]);
    let new_pub = BytesN::from_array(&env, new_key.verifying_key().as_bytes());
    client.rotate_signer(&new_pub);

    let xlm = Symbol::new(&env, "XLM");
    let ts = 1_797_494_200u64;
    let payload = client.get_signing_payload(&xlm, &12_000_000, &ts, &1);

    let old_sig = sign_payload(&env, &old_key, &payload);
    assert!(client
        .try_submit_signed_price(&xlm, &12_000_000, &ts, &1, &old_sig)
        .is_err());

    let new_sig = sign_payload(&env, &new_key, &payload);
    client.submit_signed_price(&xlm, &12_000_000, &ts, &1, &new_sig);
    assert_eq!(client.nonce(&xlm), 1);
}

fn pq_sign(env: &Env, payload: &Bytes, context: &[u8]) -> (BytesN<1312>, BytesN<2420>) {
    use ml_dsa::{MlDsa44, SigningKey, B32};
    let seed = [9u8; 32];
    let signing = SigningKey::<MlDsa44>::from_seed(&B32::from(seed));
    let expanded = signing.expanded_key();
    let pk = expanded.verifying_key().encode();
    let mut raw = [0u8; 512];
    let len = payload.len() as usize;
    payload.copy_into_slice(&mut raw[..len]);
    let sig = expanded
        .sign_deterministic(&raw[..len], context)
        .expect("ml-dsa sign");
    (
        BytesN::from_array(env, &pk.into()),
        BytesN::from_array(env, &sig.encode().into()),
    )
}

#[test]
fn accepts_valid_ml_dsa_44_pq_signed_price_and_rejects_bad_context_and_replay() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, _key) = setup_oracle(&env, true);
    let xlm = Symbol::new(&env, "XLM");
    let price = 12_000_000i128;
    let ts = 1_797_494_200u64;
    let payload = client.get_signing_payload(&xlm, &price, &ts, &1);
    let (pk, sig) = pq_sign(&env, &payload, b"bellmark-v3-oracle");
    client.set_pq_signer(&pk);
    client.submit_pq_signed_price(&xlm, &price, &ts, &1, &sig);
    assert_eq!(
        client.lastprice(&Asset::Other(xlm.clone())),
        Some(PriceData { price, timestamp: ts })
    );
    // Replay same nonce must fail before crypto.
    assert_eq!(
        client.try_submit_pq_signed_price(&xlm, &price, &ts, &1, &sig),
        Err(Ok(OracleError::InvalidNonce))
    );
    // Signature over wrong context must trap in host verification.
    let payload2 = client.get_signing_payload(&xlm, &price, &ts, &2);
    let (_pk2, bad_sig) = pq_sign(&env, &payload2, b"wrong-context");
    assert!(client
        .try_submit_pq_signed_price(&xlm, &price, &ts, &2, &bad_sig)
        .is_err());
    assert_eq!(client.nonce(&xlm), 1);
}

#[test]
fn historical_price_floor_lookup_and_ring_buffer() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, key) = setup_oracle(&env, true);
    let xlm = Symbol::new(&env, "XLM");
    for (nonce, price, ts) in [(1u64, 10_000_000i128, 1_000u64), (2, 11_000_000, 2_000), (3, 12_000_000, 3_000)] {
        let payload = client.get_signing_payload(&xlm, &price, &ts, &nonce);
        let sig = sign_payload(&env, &key, &payload);
        client.submit_signed_price(&xlm, &price, &ts, &nonce, &sig);
    }
    let asset = Asset::Other(xlm);
    assert_eq!(client.price(&asset, &2_500), Some(PriceData { price: 11_000_000, timestamp: 2_000 }));
    assert_eq!(client.price(&asset, &999), None);
    assert_eq!(client.price(&asset, &9_999), Some(PriceData { price: 12_000_000, timestamp: 3_000 }));
}

#[test]
fn disable_lab_mode_deletes_all_overrides_and_lastprice_gates_lab_mode() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, key) = setup_oracle(&env, true);
    let xlm = Symbol::new(&env, "XLM");
    let btc = Symbol::new(&env, "BTC");
    let ts = 1_797_494_200u64;
    let payload = client.get_signing_payload(&xlm, &12_000_000, &ts, &1);
    let sig = sign_payload(&env, &key, &payload);
    client.submit_signed_price(&xlm, &12_000_000, &ts, &1, &sig);
    let judge = Address::generate(&env);
    client.set_lab_override(&judge, &xlm, &99_000_000, &ts);
    client.set_lab_override(&judge, &btc, &99_000_000, &ts);
    assert!(client.is_lab_overridden(&xlm));
    client.disable_lab_mode();
    assert!(!client.lab_mode());
    assert!(!client.is_lab_overridden(&xlm));
    assert!(!client.is_lab_overridden(&btc));
    assert_eq!(
        client.lastprice(&Asset::Other(xlm)),
        Some(PriceData { price: 12_000_000, timestamp: ts })
    );
    assert_eq!(client.lastprice(&Asset::Other(btc)), None);
}

#[test]
fn rejects_non_monotonic_timestamp() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, key) = setup_oracle(&env, true);
    let xlm = Symbol::new(&env, "XLM");
    let payload = client.get_signing_payload(&xlm, &12_000_000, &2_000, &1);
    let sig = sign_payload(&env, &key, &payload);
    client.submit_signed_price(&xlm, &12_000_000, &2_000, &1, &sig);
    // Same timestamp and backdated timestamp both rejected, even with fresh nonce.
    for (ts, nonce) in [(2_000u64, 2u64), (1_999, 3)] {
        let p = client.get_signing_payload(&xlm, &13_000_000, &ts, &nonce);
        let s = sign_payload(&env, &key, &p);
        assert_eq!(
            client.try_submit_signed_price(&xlm, &13_000_000, &ts, &nonce, &s),
            Err(Ok(OracleError::NonMonotonicTimestamp))
        );
    }
    assert_eq!(client.nonce(&xlm), 1);
}

#[test]
fn rejects_far_future_timestamp_low2() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
    env.mock_all_auths();
    let (client, _admin, key) = setup_oracle(&env, true);
    let xlm = Symbol::new(&env, "XLM");
    let ts = 1_797_494_300u64 + 3_600; // 1h ahead, beyond 60s skew
    let payload = client.get_signing_payload(&xlm, &11_800_000, &ts, &1);
    let sig = sign_payload(&env, &key, &payload);
    assert_eq!(
        client.try_submit_signed_price(&xlm, &11_800_000, &ts, &1, &sig),
        Err(Ok(OracleError::InvalidPrice))
    );
}

proptest::proptest! {
    #![proptest_config(proptest::test_runner::Config::with_cases(2000))]
    #[test]
    fn proptest_future_timestamp_always_rejected(skew in 61u64..10_000_000u64, price in 1i128..1_000_000_000i128) {
        // LOW-2 invariant across arbitrary future skews
        let env = Env::default();
        env.ledger().with_mut(|li| li.timestamp = 1_797_494_300);
        env.mock_all_auths();
        let (client, _admin, key) = setup_oracle(&env, true);
        let xlm = Symbol::new(&env, "XLM");
        let ts = 1_797_494_300u64 + skew;
        let payload = client.get_signing_payload(&xlm, &price, &ts, &1);
        let sig = sign_payload(&env, &key, &payload);
        proptest::prop_assert_eq!(
            client.try_submit_signed_price(&xlm, &price, &ts, &1, &sig),
            Err(Ok(OracleError::InvalidPrice))
        );
    }
}
