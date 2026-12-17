#![no_std]

pub use sep40::{Asset, FeedReading, GuardError, GuardSnapshot, GuardedPrice, Sep40Client};
use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, Address, Env, Symbol, Vec,
};

pub const TARGET_DECIMALS: u32 = 8;
pub const MAX_FUTURE_SKEW_SECS: u64 = 60;
const INSTANCE_BUMP_THRESHOLD: u32 = 17_280;
const INSTANCE_BUMP_AMOUNT: u32 = 518_400;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardConfig {
    pub admin: Address,
    pub feeds: Vec<Address>,
    pub min_quorum: u32,
    pub max_staleness_secs: u64,
    pub max_deviation_bps: u32,
    pub max_jump_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
struct LastAccepted {
    price: i128,
    timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
enum DataKey {
    Config,
    LastAccepted(Symbol),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardPassed {
    #[topic]
    pub asset: Symbol,
    pub price: i128,
    pub spread_bps: u32,
    pub fresh_count: u32,
    pub timestamp: u64,
}

#[contract]
pub struct OracleGuardContract;

impl OracleGuardContract {
    fn bump_instance(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(INSTANCE_BUMP_THRESHOLD, INSTANCE_BUMP_AMOUNT);
    }

    fn load_config(env: &Env) -> Result<GuardConfig, GuardError> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(GuardError::NotInitialized)
    }

    fn normalize_price(raw: i128, decimals: u32) -> Option<i128> {
        if raw <= 0 || decimals > 38 {
            return None;
        }
        let normalized = if decimals > TARGET_DECIMALS {
            let factor = 10_i128.checked_pow(decimals - TARGET_DECIMALS)?;
            raw.checked_div(factor)?
        } else if decimals < TARGET_DECIMALS {
            let factor = 10_i128.checked_pow(TARGET_DECIMALS - decimals)?;
            raw.checked_mul(factor)?
        } else {
            raw
        };
        if normalized > 0 {
            Some(normalized)
        } else {
            None
        }
    }

    fn sort_prices(prices: &mut Vec<i128>) {
        let len = prices.len();
        for i in 1..len {
            let key = prices.get(i).unwrap();
            let mut j = i;
            while j > 0 {
                let prev = prices.get(j - 1).unwrap();
                if prev > key {
                    prices.set(j, prev);
                    j -= 1;
                } else {
                    break;
                }
            }
            prices.set(j, key);
        }
    }

    fn evaluate(env: &Env, config: &GuardConfig, asset: &Symbol) -> GuardSnapshot {
        let ledger_ts = env.ledger().timestamp();
        let sep40_asset = Asset::Other(asset.clone());
        let mut readings: Vec<FeedReading> = Vec::new(env);
        let mut fresh_prices: Vec<i128> = Vec::new(env);

        for i in 0..config.feeds.len() {
            let feed_addr = config.feeds.get(i).unwrap();
            let client = Sep40Client::new(env, &feed_addr);
            let decimals = client.decimals();
            match client.lastprice(&sep40_asset) {
                Some(pd) => {
                    // CAP-0088 safe: allow same-second timestamp & small clock skew up to MAX_FUTURE_SKEW_SECS
                    let not_far_future = pd.timestamp <= ledger_ts.saturating_add(MAX_FUTURE_SKEW_SECS);
                    let age_secs = ledger_ts.saturating_sub(pd.timestamp);
                    let normalized_opt = Self::normalize_price(pd.price, decimals);
                    let is_valid = normalized_opt.is_some();
                    let is_fresh = is_valid && not_far_future && age_secs <= config.max_staleness_secs;
                    let normalized_price = normalized_opt.unwrap_or(0);

                    if is_fresh {
                        fresh_prices.push_back(normalized_price);
                    }
                    readings.push_back(FeedReading {
                        feed: feed_addr,
                        raw_price: pd.price,
                        normalized_price,
                        decimals,
                        timestamp: pd.timestamp,
                        age_secs,
                        is_fresh,
                        is_valid,
                    });
                }
                None => {
                    readings.push_back(FeedReading {
                        feed: feed_addr,
                        raw_price: 0,
                        normalized_price: 0,
                        decimals,
                        timestamp: 0,
                        age_secs: ledger_ts,
                        is_fresh: false,
                        is_valid: false,
                    });
                }
            }
        }

        let fresh_count = fresh_prices.len();
        let total_feeds = config.feeds.len();

        if fresh_count < config.min_quorum || fresh_count == 0 {
            return GuardSnapshot {
                asset: asset.clone(),
                median_price: 0,
                min_price: 0,
                max_price: 0,
                spread_bps: 0,
                fresh_count,
                total_feeds,
                healthy: false,
                error_code: GuardError::InsufficientFreshFeeds as u32,
                ledger_timestamp: ledger_ts,
                readings,
            };
        }

        Self::sort_prices(&mut fresh_prices);
        let min_price = fresh_prices.get(0).unwrap();
        let max_price = fresh_prices.get(fresh_count - 1).unwrap();
        let mid = fresh_count / 2;
        let median_price = if fresh_count % 2 == 1 {
            fresh_prices.get(mid).unwrap()
        } else {
            let a = fresh_prices.get(mid - 1).unwrap();
            let b = fresh_prices.get(mid).unwrap();
            (a + b) / 2
        };

        let spread_i128 = max_price
            .saturating_sub(min_price)
            .saturating_mul(10_000)
            .checked_div(median_price)
            .unwrap_or(u32::MAX as i128);
        let spread_bps = if spread_i128 > u32::MAX as i128 {
            u32::MAX
        } else {
            spread_i128 as u32
        };

        if spread_bps > config.max_deviation_bps {
            return GuardSnapshot {
                asset: asset.clone(),
                median_price,
                min_price,
                max_price,
                spread_bps,
                fresh_count,
                total_feeds,
                healthy: false,
                error_code: GuardError::OracleDeviationExceeded as u32,
                ledger_timestamp: ledger_ts,
                readings,
            };
        }

        // Intra-window jump cap against last accepted guarded price
        if config.max_jump_bps > 0 {
            if let Some(last) = env
                .storage()
                .persistent()
                .get::<DataKey, LastAccepted>(&DataKey::LastAccepted(asset.clone()))
            {
                let since_last = ledger_ts.saturating_sub(last.timestamp);
                if since_last <= config.max_staleness_secs && last.price > 0 {
                    let diff = if median_price >= last.price {
                        median_price - last.price
                    } else {
                        last.price - median_price
                    };
                    let jump_i128 = diff
                        .saturating_mul(10_000)
                        .checked_div(last.price)
                        .unwrap_or(u32::MAX as i128);
                    let jump_bps = if jump_i128 > u32::MAX as i128 {
                        u32::MAX
                    } else {
                        jump_i128 as u32
                    };
                    if jump_bps > config.max_jump_bps {
                        return GuardSnapshot {
                            asset: asset.clone(),
                            median_price,
                            min_price,
                            max_price,
                            spread_bps,
                            fresh_count,
                            total_feeds,
                            healthy: false,
                            error_code: GuardError::PriceJumpExceeded as u32,
                            ledger_timestamp: ledger_ts,
                            readings,
                        };
                    }
                }
            }
        }

        GuardSnapshot {
            asset: asset.clone(),
            median_price,
            min_price,
            max_price,
            spread_bps,
            fresh_count,
            total_feeds,
            healthy: true,
            error_code: 0,
            ledger_timestamp: ledger_ts,
            readings,
        }
    }
}

#[contractimpl]
impl OracleGuardContract {
    pub fn init(
        env: Env,
        admin: Address,
        feeds: Vec<Address>,
        min_quorum: u32,
        max_staleness_secs: u64,
        max_deviation_bps: u32,
        max_jump_bps: u32,
    ) -> Result<(), GuardError> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(GuardError::AlreadyInitialized);
        }
        admin.require_auth();
        if feeds.is_empty() || min_quorum == 0 || min_quorum > feeds.len() || max_staleness_secs == 0
        {
            return Err(GuardError::InvalidConfig);
        }
        let cfg = GuardConfig {
            admin,
            feeds,
            min_quorum,
            max_staleness_secs,
            max_deviation_bps,
            max_jump_bps,
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn get_config(env: Env) -> Result<GuardConfig, GuardError> {
        Self::load_config(&env)
    }

    pub fn update_feeds(env: Env, feeds: Vec<Address>, min_quorum: u32) -> Result<(), GuardError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.admin.require_auth();
        if feeds.is_empty() || min_quorum == 0 || min_quorum > feeds.len() {
            return Err(GuardError::InvalidConfig);
        }
        cfg.feeds = feeds;
        cfg.min_quorum = min_quorum;
        env.storage().instance().set(&DataKey::Config, &cfg);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn reset_last_accepted(env: Env, asset: Symbol) -> Result<(), GuardError> {
        let cfg = Self::load_config(&env)?;
        cfg.admin.require_auth();
        env.storage()
            .persistent()
            .remove(&DataKey::LastAccepted(asset));
        Self::bump_instance(&env);
        Ok(())
    }

    /// Non-reverting telemetry read for UI dashboards and pre-flight oracle health inspection.
    pub fn inspect_feeds(env: Env, asset: Symbol) -> Result<GuardSnapshot, GuardError> {
        let cfg = Self::load_config(&env)?;
        Ok(Self::evaluate(&env, &cfg, &asset))
    }

    /// Enforcing guarded price read called by `prediction-market` on bet/settlement.
    /// Reverts with a typed `GuardError` whenever the circuit breaker trips.
    pub fn get_guarded_price(env: Env, asset: Symbol) -> Result<GuardedPrice, GuardError> {
        let cfg = Self::load_config(&env)?;
        let snap = Self::evaluate(&env, &cfg, &asset);

        if !snap.healthy {
            return match snap.error_code {
                4 => Err(GuardError::InsufficientFreshFeeds),
                5 => Err(GuardError::OracleDeviationExceeded),
                6 => Err(GuardError::PriceJumpExceeded),
                _ => Err(GuardError::InsufficientFreshFeeds),
            };
        }

        env.storage().persistent().set(
            &DataKey::LastAccepted(asset.clone()),
            &LastAccepted {
                price: snap.median_price,
                timestamp: snap.ledger_timestamp,
            },
        );
        Self::bump_instance(&env);

        GuardPassed {
            asset: asset.clone(),
            price: snap.median_price,
            spread_bps: snap.spread_bps,
            fresh_count: snap.fresh_count,
            timestamp: snap.ledger_timestamp,
        }
        .publish(&env);

        Ok(GuardedPrice {
            asset,
            price: snap.median_price,
            spread_bps: snap.spread_bps,
            fresh_count: snap.fresh_count,
            timestamp: snap.ledger_timestamp,
        })
    }
}

#[cfg(test)]
mod test;
