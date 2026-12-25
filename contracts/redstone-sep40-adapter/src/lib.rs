#![no_std]

use sep40::{Asset, PriceData};
use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, symbol_short, Address,
    Env, String, Vec, U256,
};

const INSTANCE_BUMP_THRESHOLD: u32 = 259_200;
const INSTANCE_BUMP_AMOUNT: u32 = 518_400;
pub const REDSTONE_DECIMALS: u32 = 8;
pub const REDSTONE_RESOLUTION_SECS: u32 = 3_600;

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

    fn feed_id(env: &Env, asset: &Asset) -> Option<String> {
        let sym = match asset {
            Asset::Other(s) => s,
            Asset::Stellar(_) => return None,
        };
        if *sym == symbol_short!("XLM") {
            Some(String::from_str(env, "XLM"))
        } else if *sym == symbol_short!("BTC") {
            Some(String::from_str(env, "BTC"))
        } else if *sym == symbol_short!("ETH") {
            Some(String::from_str(env, "ETH"))
        } else {
            None
        }
    }

    /// Newest *valid* record at or before `timestamp` (seconds). Conversion
    /// happens before selection (M1/LOW-1) so a zero/overflow record never
    /// shadows an older valid one in the historical floor lookup.
    fn newest_valid(env: &Env, history: &Vec<RedStonePriceData>, timestamp: u64) -> Option<PriceData> {
        let mut best: Option<PriceData> = None;
        for i in 0..history.len() {
            let record = history.get(i).unwrap();
            if record.package_timestamp / 1_000 > timestamp {
                continue;
            }
            if let Some(pd) = Self::convert(env, &record) {
                let replace = match &best {
                    None => true,
                    Some(current) => pd.timestamp >= current.timestamp,
                };
                if replace {
                    best = Some(pd);
                }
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
        let multi = Self::load_multi_feed(&env)?;
        let client = RedStoneMultiFeedClient::new(&env, &multi);
        if let Ok(Ok(record)) = client.try_read_price_data_for_feed(&feed) {
            if let Some(pd) = Self::convert(&env, &record) {
                return Some(pd);
            }
        }
        // M1/LOW-1: malformed newest record must not mask prior valid history.
        let history = match client.try_read_price_history(&feed, &10u32) {
            Ok(Ok(h)) => h,
            _ => return None,
        };
        Self::newest_valid(&env, &history, u64::MAX)
    }

    pub fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let feed = Self::feed_id(&env, &asset)?;
        let multi = Self::load_multi_feed(&env)?;
        let client = RedStoneMultiFeedClient::new(&env, &multi);
        let history = match client.try_read_price_history(&feed, &10u32) {
            Ok(Ok(h)) => h,
            _ => return None,
        };
        Self::newest_valid(&env, &history, timestamp)
    }
}

#[cfg(test)]
mod test;
