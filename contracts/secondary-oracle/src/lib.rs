#![no_std]

use sep40::{Asset, PriceData};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, symbol_short, xdr::ToXdr,
    Address, Bytes, BytesN, Env, Symbol, Vec,
};

const INSTANCE_BUMP_THRESHOLD: u32 = 259_200; // ~15 days (above Testnet default ~7d)
const INSTANCE_BUMP_AMOUNT: u32 = 518_400; // ~30 days
const PERSISTENT_BUMP_THRESHOLD: u32 = 259_200;
const PERSISTENT_BUMP_AMOUNT: u32 = 518_400;
const TEMP_BUMP_THRESHOLD: u32 = 17_280; // ~1 day
const TEMP_BUMP_AMOUNT: u32 = 17_280; // ~1 day
pub const MAX_HISTORY_SNAPSHOTS: u32 = 64;
pub const PQ_CONTEXT: &[u8] = b"bellmark-v3-oracle";

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum OracleError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidPrice = 3,
    InvalidNonce = 4,
    LabModeDisabled = 5,
    UnsupportedAsset = 6,
    PqSignerNotSet = 7,
    NonMonotonicTimestamp = 8,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SignedPricePayload {
    pub asset: Symbol,
    pub contract: Address,
    pub nonce: u64,
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
enum DataKey {
    Admin,
    Signer,
    Decimals,
    Resolution,
    LabMode,
    Assets,
    SignedPrice(Symbol),
    LabOverride(Symbol),
    Nonce(Symbol),
    HistoricalPrice(Symbol, u64),
    PqSigner,
    History(Symbol),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceUpdated {
    #[topic]
    pub asset: Symbol,
    pub price: i128,
    pub timestamp: u64,
    pub nonce: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PqPriceUpdated {
    #[topic]
    pub asset: Symbol,
    pub price: i128,
    pub timestamp: u64,
    pub nonce: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LabOverrideSet {
    #[topic]
    pub asset: Symbol,
    pub caller: Address,
    pub price: i128,
    pub timestamp: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LabOverrideCleared {
    #[topic]
    pub asset: Symbol,
    pub caller: Address,
}

#[contract]
pub struct SecondaryOracleContract;

impl SecondaryOracleContract {
    fn bump_instance(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(INSTANCE_BUMP_THRESHOLD, INSTANCE_BUMP_AMOUNT);
    }

    fn bump_persistent(env: &Env, key: &DataKey) {
        env.storage()
            .persistent()
            .extend_ttl(key, PERSISTENT_BUMP_THRESHOLD, PERSISTENT_BUMP_AMOUNT);
    }

    fn bump_temporary(env: &Env, key: &DataKey) {
        env.storage()
            .temporary()
            .extend_ttl(key, TEMP_BUMP_THRESHOLD, TEMP_BUMP_AMOUNT);
    }

    fn require_initialized(env: &Env) -> Result<(), OracleError> {
        if !env.storage().instance().has(&DataKey::Admin) {
            return Err(OracleError::NotInitialized);
        }
        Ok(())
    }

    fn is_supported_asset(env: &Env, asset: &Symbol) -> bool {
        let list: Vec<Asset> = env
            .storage()
            .instance()
            .get(&DataKey::Assets)
            .unwrap_or_else(|| Vec::new(env));
        list.contains(Asset::Other(asset.clone()))
    }

    fn register_asset(env: &Env, asset: &Symbol) {
        let mut list: Vec<Asset> = env
            .storage()
            .instance()
            .get(&DataKey::Assets)
            .unwrap_or_else(|| Vec::new(env));
        let entry = Asset::Other(asset.clone());
        if !list.contains(&entry) {
            list.push_back(entry);
            env.storage().instance().set(&DataKey::Assets, &list);
        }
    }

    fn store_price(env: &Env, asset: &Symbol, price: i128, timestamp: u64, nonce: u64) {
        let data = PriceData { price, timestamp };
        let signed_key = DataKey::SignedPrice(asset.clone());
        let nonce_key = DataKey::Nonce(asset.clone());
        let hist_key = DataKey::HistoricalPrice(asset.clone(), timestamp);
        env.storage().persistent().set(&signed_key, &data);
        Self::bump_persistent(env, &signed_key);
        env.storage().persistent().set(&nonce_key, &nonce);
        Self::bump_persistent(env, &nonce_key);
        env.storage().temporary().set(&hist_key, &data);
        Self::bump_temporary(env, &hist_key);
        // Bounded persistent ring buffer (latest 64 snapshots, sorted by timestamp)
        // for floor-aligned historical price(asset, ts) lookups.
        let history_key = DataKey::History(asset.clone());
        let mut history: Vec<PriceData> = env
            .storage()
            .persistent()
            .get(&history_key)
            .unwrap_or_else(|| Vec::new(env));
        let mut insert_at = history.len();
        for i in 0..history.len() {
            let existing = history.get(i).unwrap();
            if existing.timestamp == timestamp {
                history.set(i, data.clone());
                insert_at = u32::MAX;
                break;
            }
            if existing.timestamp > timestamp {
                insert_at = i;
                break;
            }
        }
        if insert_at != u32::MAX {
            history.insert(insert_at, data);
        }
        while history.len() > MAX_HISTORY_SNAPSHOTS {
            history.remove(0);
        }
        env.storage().persistent().set(&history_key, &history);
        Self::bump_persistent(env, &history_key);
        Self::register_asset(env, asset);
        Self::bump_instance(env);
    }

    fn check_price_and_nonce(
        env: &Env,
        asset: &Symbol,
        price: i128,
        timestamp: u64,
        nonce: u64,
    ) -> Result<(), OracleError> {
        Self::require_initialized(env)?;
        if price <= 0 || timestamp == 0 {
            return Err(OracleError::InvalidPrice);
        }
        // LOW-2: reject far-future timestamps so a compromised relayer key
        // cannot permanently block updates via monotonicity (FIX-1).
        if timestamp > env.ledger().timestamp().saturating_add(60) {
            return Err(OracleError::InvalidPrice);
        }
        let last_nonce: u64 = env
            .storage()
            .persistent()
            .get(&DataKey::Nonce(asset.clone()))
            .unwrap_or(0);
        if nonce <= last_nonce {
            return Err(OracleError::InvalidNonce);
        }
        // FIX-1: strictly monotonic timestamps per asset, so a signed price can
        // never rewrite or backdate the latest snapshot / historical ring buffer.
        if let Some(last) = env
            .storage()
            .persistent()
            .get::<DataKey, PriceData>(&DataKey::SignedPrice(asset.clone()))
        {
            if timestamp <= last.timestamp {
                return Err(OracleError::NonMonotonicTimestamp);
            }
        }
        Ok(())
    }
}

#[contractimpl]
impl SecondaryOracleContract {
    pub fn init(
        env: Env,
        admin: Address,
        signer_pubkey: BytesN<32>,
        decimals: u32,
        resolution: u32,
        lab_mode: bool,
    ) -> Result<(), OracleError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(OracleError::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::Signer, &signer_pubkey);
        env.storage().instance().set(&DataKey::Decimals, &decimals);
        env.storage()
            .instance()
            .set(&DataKey::Resolution, &resolution);
        env.storage().instance().set(&DataKey::LabMode, &lab_mode);

        // Pre-register canonical OrbitGuard assets to bound instance storage safely
        let mut default_assets: Vec<Asset> = Vec::new(&env);
        default_assets.push_back(Asset::Other(symbol_short!("XLM")));
        default_assets.push_back(Asset::Other(symbol_short!("BTC")));
        default_assets.push_back(Asset::Other(symbol_short!("ETH")));
        env.storage()
            .instance()
            .set(&DataKey::Assets, &default_assets);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn add_asset(env: Env, asset: Symbol) -> Result<(), OracleError> {
        Self::require_initialized(&env)?;
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        Self::register_asset(&env, &asset);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn rotate_signer(env: Env, new_signer_pubkey: BytesN<32>) -> Result<(), OracleError> {
        Self::require_initialized(&env)?;
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::Signer, &new_signer_pubkey);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn get_signing_payload(
        env: Env,
        asset: Symbol,
        price: i128,
        timestamp: u64,
        nonce: u64,
    ) -> Bytes {
        let payload = SignedPricePayload {
            asset,
            contract: env.current_contract_address(),
            nonce,
            price,
            timestamp,
        };
        payload.to_xdr(&env)
    }

    pub fn submit_signed_price(
        env: Env,
        asset: Symbol,
        price: i128,
        timestamp: u64,
        nonce: u64,
        signature: BytesN<64>,
    ) -> Result<(), OracleError> {
        Self::check_price_and_nonce(&env, &asset, price, timestamp, nonce)?;
        let signer: BytesN<32> = env.storage().instance().get(&DataKey::Signer).unwrap();
        let message = Self::get_signing_payload(env.clone(), asset.clone(), price, timestamp, nonce);
        env.crypto().ed25519_verify(&signer, &message, &signature);
        Self::store_price(&env, &asset, price, timestamp, nonce);
        PriceUpdated {
            asset,
            price,
            timestamp,
            nonce,
        }
        .publish(&env);
        Ok(())
    }

    pub fn set_pq_signer(env: Env, pq_pubkey: BytesN<1312>) -> Result<(), OracleError> {
        Self::require_initialized(&env)?;
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        env.storage().instance().set(&DataKey::PqSigner, &pq_pubkey);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn pq_signer(env: Env) -> Option<BytesN<1312>> {
        env.storage().instance().get(&DataKey::PqSigner)
    }

    pub fn submit_pq_signed_price(
        env: Env,
        asset: Symbol,
        price: i128,
        timestamp: u64,
        nonce: u64,
        signature: BytesN<2420>,
    ) -> Result<(), OracleError> {
        Self::check_price_and_nonce(&env, &asset, price, timestamp, nonce)?;
        let pq_pubkey: BytesN<1312> = env
            .storage()
            .instance()
            .get(&DataKey::PqSigner)
            .ok_or(OracleError::PqSignerNotSet)?;
        let message = Self::get_signing_payload(env.clone(), asset.clone(), price, timestamp, nonce);
        let context = Bytes::from_slice(&env, PQ_CONTEXT);
        // CAP-87 host function traps on malformed/invalid ML-DSA-44 signature.
        env.crypto()
            .ml_dsa_44_verify(&pq_pubkey, &message, &signature, &context);
        Self::store_price(&env, &asset, price, timestamp, nonce);
        PqPriceUpdated {
            asset,
            price,
            timestamp,
            nonce,
        }
        .publish(&env);
        Ok(())
    }

    /// Testnet Chaos-Lab helper allowing any authorized caller to inject a temporary spoofed
    /// or stale feed value for allowlisted assets when `lab_mode` is enabled so judges can prove
    /// the on-chain circuit breaker rejects manipulation & staleness. Permanently disabled by `disable_lab_mode`.
    pub fn set_lab_override(
        env: Env,
        caller: Address,
        asset: Symbol,
        price: i128,
        timestamp: u64,
    ) -> Result<(), OracleError> {
        Self::require_initialized(&env)?;
        caller.require_auth();
        let enabled: bool = env
            .storage()
            .instance()
            .get(&DataKey::LabMode)
            .unwrap_or(false);
        if !enabled {
            return Err(OracleError::LabModeDisabled);
        }
        if !Self::is_supported_asset(&env, &asset) {
            return Err(OracleError::UnsupportedAsset);
        }
        if price <= 0 {
            return Err(OracleError::InvalidPrice);
        }
        let data = PriceData { price, timestamp };
        let override_key = DataKey::LabOverride(asset.clone());
        env.storage().temporary().set(&override_key, &data);
        Self::bump_temporary(&env, &override_key);
        Self::bump_instance(&env);

        LabOverrideSet {
            asset,
            caller,
            price,
            timestamp,
        }
        .publish(&env);

        Ok(())
    }

    pub fn clear_lab_override(env: Env, caller: Address, asset: Symbol) -> Result<(), OracleError> {
        Self::require_initialized(&env)?;
        caller.require_auth();
        env.storage()
            .temporary()
            .remove(&DataKey::LabOverride(asset.clone()));
        Self::bump_instance(&env);

        LabOverrideCleared { asset, caller }.publish(&env);
        Ok(())
    }

    pub fn disable_lab_mode(env: Env) -> Result<(), OracleError> {
        Self::require_initialized(&env)?;
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        env.storage().instance().set(&DataKey::LabMode, &false);
        let assets = Self::assets(env.clone());
        for i in 0..assets.len() {
            if let Asset::Other(sym) = assets.get(i).unwrap() {
                env.storage().temporary().remove(&DataKey::LabOverride(sym));
            }
        }
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn is_lab_overridden(env: Env, asset: Symbol) -> bool {
        Self::lab_mode(env.clone())
            && env
                .storage()
                .temporary()
                .has(&DataKey::LabOverride(asset))
    }

    pub fn lab_mode(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::LabMode)
            .unwrap_or(false)
    }

    pub fn nonce(env: Env, asset: Symbol) -> u64 {
        env.storage()
            .persistent()
            .get(&DataKey::Nonce(asset))
            .unwrap_or(0)
    }

    // --- SEP-40 Standard Read Interface ---

    pub fn decimals(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::Decimals)
            .unwrap_or(8)
    }

    pub fn resolution(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::Resolution)
            .unwrap_or(60)
    }

    pub fn assets(env: Env) -> Vec<Asset> {
        env.storage()
            .instance()
            .get(&DataKey::Assets)
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let sym = match asset {
            Asset::Other(s) => s,
            Asset::Stellar(_) => return None,
        };
        if Self::lab_mode(env.clone()) {
            if let Some(override_data) = env
                .storage()
                .temporary()
                .get::<DataKey, PriceData>(&DataKey::LabOverride(sym.clone()))
            {
                return Some(override_data);
            }
        }
        env.storage().persistent().get(&DataKey::SignedPrice(sym))
    }

    pub fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let sym = match asset {
            Asset::Other(s) => s,
            Asset::Stellar(_) => return None,
        };
        let history: Vec<PriceData> = env
            .storage()
            .persistent()
            .get(&DataKey::History(sym.clone()))
            .unwrap_or_else(|| Vec::new(&env));
        let mut best: Option<PriceData> = None;
        for i in 0..history.len() {
            let snap = history.get(i).unwrap();
            if snap.timestamp <= timestamp {
                best = Some(snap);
            } else {
                break;
            }
        }
        if best.is_some() {
            return best;
        }
        env.storage()
            .temporary()
            .get(&DataKey::HistoricalPrice(sym, timestamp))
    }
}

#[cfg(test)]
mod test;
