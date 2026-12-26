#![no_std]

use sep40::{Asset, PriceData};
use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, symbol_short, Address,
    Env, String, Symbol, Vec, U256,
};

const INSTANCE_BUMP_THRESHOLD: u32 = 259_200;
const INSTANCE_BUMP_AMOUNT: u32 = 518_400;
const PERSISTENT_BUMP_THRESHOLD: u32 = 259_200;
const PERSISTENT_BUMP_AMOUNT: u32 = 518_400;
pub const REDSTONE_DECIMALS: u32 = 8;
pub const REDSTONE_RESOLUTION_SECS: u32 = 3_600;

/// BM-2612-005 / Astra M1: the RedStone MultiFeed source caps
/// `read_price_history` at 10 records regardless of the requested count
/// (probed live on Testnet 2026-12-26: counts 10/20/50/100/200/500/1000 all
/// returned exactly 10 records spanning ~5.4 h for XLM). Asking for more
/// therefore cannot close M1; it is requested anyway so a future source-side
/// cap increase is picked up without an adapter redeploy.
pub const SOURCE_HISTORY_REQUEST: u32 = 64;
/// Observed source-side history cap (records per feed).
pub const SOURCE_HISTORY_CAP: u32 = 10;
/// Adapter-side checkpoint retention per asset. At the observed RedStone
/// Testnet update rate (~2 distinct records/hour/feed) 512 checkpoints cover
/// ~10 days of expiry floors; at one record/hour they cover ~21 days.
pub const MAX_CHECKPOINTS_PER_ASSET: u32 = 512;
/// Settlement-window guarantee (M1): an expiry floor stays available from
/// this adapter provided (a) `checkpoint(asset)` is called at least once per
/// source history window (~5.4 h observed; hourly keeper cadence
/// recommended, well inside the window) so every distinct source record is
/// captured before the source evicts it, and (b) settlement happens before
/// 512 newer distinct records have been checkpointed for that asset.
/// `price`/`lastprice` never write storage, so read-only SEP-40 callers
/// (oracle-guard simulations and settlement) keep a read-only footprint
/// against this contract.
pub const RECOMMENDED_CHECKPOINT_INTERVAL_SECS: u64 = 3_600;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum AdapterError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidConfig = 3,
}

/// RedStone MultiFeed price record. Timestamps are milliseconds since epoch.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RedStonePriceData {
    pub price: U256,
    pub package_timestamp: u64,
    pub write_timestamp: u64,
}

#[contractclient(name = "RedStoneMultiFeedClient")]
pub trait RedStoneMultiFeed {
    fn read_price_data_for_feed(env: Env, feed_id: String) -> RedStonePriceData;
    fn read_price_history(env: Env, feed_id: String, count: u32) -> Vec<RedStonePriceData>;
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
enum DataKey {
    Admin,
    MultiFeed,
    /// Persistent, timestamp-ascending checkpoint ring per asset symbol.
    Checkpoints(Symbol),
}

#[contract]
pub struct RedStoneSep40AdapterContract;

impl RedStoneSep40AdapterContract {
    fn bump_instance(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(INSTANCE_BUMP_THRESHOLD, INSTANCE_BUMP_AMOUNT);
    }

    fn load_multi_feed(env: &Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::MultiFeed)
    }

    fn asset_symbol(asset: &Asset) -> Option<Symbol> {
        match asset {
            Asset::Other(s)
                if *s == symbol_short!("XLM")
                    || *s == symbol_short!("BTC")
                    || *s == symbol_short!("ETH") =>
            {
                Some(s.clone())
            }
            _ => None,
        }
    }

    fn feed_id(env: &Env, asset: &Asset) -> Option<String> {
        let sym = Self::asset_symbol(asset)?;
        if sym == symbol_short!("XLM") {
            Some(String::from_str(env, "XLM"))
        } else if sym == symbol_short!("BTC") {
            Some(String::from_str(env, "BTC"))
        } else {
            Some(String::from_str(env, "ETH"))
        }
    }

    fn consider(best: &mut Option<PriceData>, candidate: PriceData, timestamp: u64) {
        if candidate.timestamp > timestamp || candidate.price <= 0 {
            return;
        }
        let replace = match best {
            None => true,
            Some(current) => candidate.timestamp >= current.timestamp,
        };
        if replace {
            *best = Some(candidate);
        }
    }

    /// Newest *valid* record at or before `timestamp` (seconds). Conversion
    /// happens before selection (LOW-1) so a zero/overflow record never
    /// shadows an older valid one in the historical floor lookup.
    fn newest_valid(
        env: &Env,
        history: &Vec<RedStonePriceData>,
        timestamp: u64,
    ) -> Option<PriceData> {
        let mut best: Option<PriceData> = None;
        for i in 0..history.len() {
            let record = history.get(i).unwrap();
            if let Some(pd) = Self::convert(env, &record) {
                Self::consider(&mut best, pd, timestamp);
            }
        }
        best
    }

    fn convert(env: &Env, record: &RedStonePriceData) -> Option<PriceData> {
        // Overflow-safe U256 -> i128: reject anything that does not fit i128.
        let as_u128 = record.price.to_u128()?;
        if as_u128 == 0 || as_u128 > i128::MAX as u128 {
            return None;
        }
        let _ = env;
        Some(PriceData {
            price: as_u128 as i128,
            timestamp: record.package_timestamp / 1_000,
        })
    }

    fn load_checkpoints(env: &Env, sym: &Symbol) -> Vec<PriceData> {
        env.storage()
            .persistent()
            .get(&DataKey::Checkpoints(sym.clone()))
            .unwrap_or_else(|| Vec::new(env))
    }

    /// Append `pd` to a timestamp-ascending checkpoint ring, evicting the
    /// oldest entries beyond `cap`. Records at or before the newest stored
    /// timestamp are ignored (first-seen wins), so checkpointing is
    /// idempotent and cannot rewrite an already-captured expiry floor.
    /// Returns true when storage changed.
    fn append_checkpoint(ring: &mut Vec<PriceData>, pd: PriceData, cap: u32) -> bool {
        if pd.price <= 0 || cap == 0 {
            return false;
        }
        if let Some(last) = ring.last() {
            if pd.timestamp <= last.timestamp {
                return false;
            }
        }
        ring.push_back(pd);
        while ring.len() > cap {
            ring.remove(0);
        }
        true
    }

    fn source_history(
        env: &Env,
        asset: &Asset,
    ) -> Option<(Symbol, Vec<RedStonePriceData>)> {
        let sym = Self::asset_symbol(asset)?;
        let feed = Self::feed_id(env, asset)?;
        let multi = Self::load_multi_feed(env)?;
        let client = RedStoneMultiFeedClient::new(env, &multi);
        match client.try_read_price_history(&feed, &SOURCE_HISTORY_REQUEST) {
            Ok(Ok(h)) => Some((sym, h)),
            _ => None,
        }
    }

    /// Floor lookup merging the (10-record) source window with the
    /// adapter-side checkpoint ring. Either side alone may be unavailable:
    /// checkpoints still answer when the source call fails, and the source
    /// still answers before any checkpoint exists.
    fn floor_price(env: &Env, asset: &Asset, timestamp: u64) -> Option<PriceData> {
        let sym = Self::asset_symbol(asset)?;
        let mut best: Option<PriceData> = None;
        if let Some((_, history)) = Self::source_history(env, asset) {
            if let Some(pd) = Self::newest_valid(env, &history, timestamp) {
                Self::consider(&mut best, pd, timestamp);
            }
        }
        let ring = Self::load_checkpoints(env, &sym);
        for i in 0..ring.len() {
            Self::consider(&mut best, ring.get(i).unwrap(), timestamp);
        }
        best
    }
}

#[contractimpl]
impl RedStoneSep40AdapterContract {
    pub fn init(env: Env, admin: Address, multi_feed: Address) -> Result<(), AdapterError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(AdapterError::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::MultiFeed, &multi_feed);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn multi_feed(env: Env) -> Option<Address> {
        Self::load_multi_feed(&env)
    }

    /// Permissionless M1 checkpoint: capture the newest valid source record
    /// for `asset` into the persistent ring (see the settlement-window
    /// guarantee on `RECOMMENDED_CHECKPOINT_INTERVAL_SECS`). Idempotent for
    /// an already-captured timestamp. Returns the newest checkpoint after
    /// the call, or `None` for an unsupported asset / no valid record.
    pub fn checkpoint(env: Env, asset: Asset) -> Option<PriceData> {
        let sym = Self::asset_symbol(&asset)?;
        // Prefer the live head; fall back to the newest valid history record
        // so a malformed head record cannot block checkpointing (LOW-1).
        let mut candidate: Option<PriceData> = None;
        if let (Some(feed), Some(multi)) =
            (Self::feed_id(&env, &asset), Self::load_multi_feed(&env))
        {
            let client = RedStoneMultiFeedClient::new(&env, &multi);
            if let Ok(Ok(record)) = client.try_read_price_data_for_feed(&feed) {
                candidate = Self::convert(&env, &record);
            }
        }
        if candidate.is_none() {
            if let Some((_, history)) = Self::source_history(&env, &asset) {
                candidate = Self::newest_valid(&env, &history, u64::MAX);
            }
        }
        let mut ring = Self::load_checkpoints(&env, &sym);
        if let Some(pd) = candidate {
            if Self::append_checkpoint(&mut ring, pd, MAX_CHECKPOINTS_PER_ASSET) {
                let key = DataKey::Checkpoints(sym.clone());
                env.storage().persistent().set(&key, &ring);
                env.storage().persistent().extend_ttl(
                    &key,
                    PERSISTENT_BUMP_THRESHOLD,
                    PERSISTENT_BUMP_AMOUNT,
                );
            }
        }
        Self::bump_instance(&env);
        ring.last()
    }

    pub fn checkpoint_count(env: Env, asset: Asset) -> u32 {
        match Self::asset_symbol(&asset) {
            Some(sym) => Self::load_checkpoints(&env, &sym).len(),
            None => 0,
        }
    }

    pub fn latest_checkpoint(env: Env, asset: Asset) -> Option<PriceData> {
        let sym = Self::asset_symbol(&asset)?;
        Self::load_checkpoints(&env, &sym).last()
    }

    // --- SEP-40 interface ---
    pub fn decimals(_env: Env) -> u32 {
        REDSTONE_DECIMALS
    }

    pub fn resolution(_env: Env) -> u32 {
        REDSTONE_RESOLUTION_SECS
    }

    pub fn assets(env: Env) -> Vec<Asset> {
        let mut out: Vec<Asset> = Vec::new(&env);
        out.push_back(Asset::Other(symbol_short!("XLM")));
        out.push_back(Asset::Other(symbol_short!("BTC")));
        out.push_back(Asset::Other(symbol_short!("ETH")));
        out
    }

    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let feed = Self::feed_id(&env, &asset)?;
        if let Some(multi) = Self::load_multi_feed(&env) {
            let client = RedStoneMultiFeedClient::new(&env, &multi);
            if let Ok(Ok(record)) = client.try_read_price_data_for_feed(&feed) {
                if let Some(pd) = Self::convert(&env, &record) {
                    return Some(pd);
                }
            }
        }
        // Malformed/unavailable head must not mask prior valid history or
        // checkpoints; oracle-guard applies its staleness bound on top.
        Self::floor_price(&env, &asset, u64::MAX)
    }

    pub fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        Self::floor_price(&env, &asset, timestamp)
    }
}

#[cfg(test)]
mod test;
