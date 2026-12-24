#![no_std]

pub use sep40::{Asset, FeedReading, GuardError, GuardSnapshot, GuardedPrice, Sep40Client};
use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, Address, Env, Symbol, Vec,
};

pub const TARGET_DECIMALS: u32 = 8;
pub const MAX_FUTURE_SKEW_SECS: u64 = 60;
pub const MAX_FEEDS: u32 = 16;
pub const MAX_DEVIATION_BPS_LIMIT: u32 = 5_000;
const INSTANCE_BUMP_THRESHOLD: u32 = 259_200; // ~15 days (above Testnet default ~7d)
const INSTANCE_BUMP_AMOUNT: u32 = 518_400; // ~30 days
const PERSISTENT_BUMP_THRESHOLD: u32 = 259_200;
const PERSISTENT_BUMP_AMOUNT: u32 = 518_400;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardConfig {
    pub admin: Address,
    pub feeds: Vec<Address>,
    pub feed_staleness_secs: Vec<u64>,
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

    fn has_duplicate_feeds(feeds: &Vec<Address>) -> bool {
        let len = feeds.len();
        for i in 0..len {
            let a = feeds.get(i).unwrap();
            for j in (i + 1)..len {
                if a == feeds.get(j).unwrap() {
                    return true;
                }
            }
        }
        false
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

    /// Overflow-safe basis-point calculation. On i128 multiplication overflow (e.g. 1e38 spoof),
    /// returns u32::MAX so the circuit breaker always trips instead of saturating/bypassing.
    fn calc_bps(diff: i128, base: i128) -> u32 {
        if diff <= 0 {
            return 0;
        }
        if base <= 0 {
            return u32::MAX;
        }
        match diff.checked_mul(10_000).and_then(|v| v.checked_div(base)) {
            Some(v) if v <= u32::MAX as i128 => v as u32,
            _ => u32::MAX,
        }
    }

    /// Overflow-safe median over a non-empty sorted vector.
    fn sorted_median(sorted: &Vec<i128>) -> i128 {
        let len = sorted.len();
        let mid = len / 2;
        if len % 2 == 1 {
            sorted.get(mid).unwrap()
        } else {
            let a = sorted.get(mid - 1).unwrap();
            let b = sorted.get(mid).unwrap();
            a + (b - a) / 2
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
        Self::evaluate_at(env, config, asset, env.ledger().timestamp(), false)
    }

    fn evaluate_at(
        env: &Env,
        config: &GuardConfig,
        asset: &Symbol,
        reference_ts: u64,
        historical: bool,
    ) -> GuardSnapshot {
        let ledger_ts = reference_ts;
        let sep40_asset = Asset::Other(asset.clone());
        let mut readings: Vec<FeedReading> = Vec::new(env);
        let mut fresh_prices: Vec<i128> = Vec::new(env);

        for i in 0..config.feeds.len() {
            let feed_addr = config.feeds.get(i).unwrap();
            let client = Sep40Client::new(env, &feed_addr);

            // Fault-tolerant SEP-40 reads: one panicking/archived feed never aborts quorum evaluation.
            let decimals = match client.try_decimals() {
                Ok(Ok(d)) => d,
                _ => {
                    readings.push_back(FeedReading {
                        feed: feed_addr,
                        raw_price: 0,
                        normalized_price: 0,
                        decimals: 0,
                        timestamp: 0,
                        age_secs: ledger_ts,
                        is_fresh: false,
                        is_valid: false,
                        is_outlier: false,
                    });
                    continue;
                }
            };

            let last_opt = if historical {
                match client.try_price(&sep40_asset, &reference_ts) {
                    Ok(Ok(opt)) => opt,
                    _ => None,
                }
            } else {
                match client.try_lastprice(&sep40_asset) {
                    Ok(Ok(opt)) => opt,
                    _ => None,
                }
            };
            let feed_staleness = config
                .feed_staleness_secs
                .get(i)
                .filter(|v| *v > 0)
                .unwrap_or(config.max_staleness_secs);

            match last_opt {
                Some(pd) => {
                    // CAP-0088 safe: allow same-second timestamp & small clock skew up to MAX_FUTURE_SKEW_SECS
                    let not_far_future = if historical {
                        pd.timestamp <= ledger_ts
                    } else {
                        pd.timestamp <= ledger_ts.saturating_add(MAX_FUTURE_SKEW_SECS)
                    };
                    let age_secs = ledger_ts.saturating_sub(pd.timestamp);
                    let normalized_opt = Self::normalize_price(pd.price, decimals);
                    let is_valid = normalized_opt.is_some();
                    let is_fresh =
                        is_valid && not_far_future && age_secs <= feed_staleness;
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
                        is_outlier: false,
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
                        is_outlier: false,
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
                pruned_count: 0,
                healthy: false,
                error_code: GuardError::InsufficientFreshFeeds as u32,
                ledger_timestamp: ledger_ts,
                readings,
            };
        }

        Self::sort_prices(&mut fresh_prices);
        let raw_min = fresh_prices.get(0).unwrap();
        let raw_max = fresh_prices.get(fresh_count - 1).unwrap();
        let raw_median = Self::sorted_median(&fresh_prices);

        // Outlier-tolerant quorum for 3+ feeds: drop single spoofed outlier if >= min_quorum inliers
        // agree within max_deviation_bps of the median. For 2 feeds, require strict full spread <= max_deviation_bps.
        let (median_price, min_price, max_price, spread_bps, effective_count) = if fresh_count >= 3
        {
            let mut inliers: Vec<i128> = Vec::new(env);
            for i in 0..fresh_count {
                let p = fresh_prices.get(i).unwrap();
                let dist = if p >= raw_median {
                    p - raw_median
                } else {
                    raw_median - p
                };
                if Self::calc_bps(dist, raw_median) <= config.max_deviation_bps {
                    inliers.push_back(p);
                }
            }
            // Mark fresh readings outside deviation band as outliers for telemetry.
            for idx in 0..readings.len() {
                let mut r = readings.get(idx).unwrap();
                if r.is_fresh {
                    let dist = if r.normalized_price >= raw_median {
                        r.normalized_price - raw_median
                    } else {
                        raw_median - r.normalized_price
                    };
                    r.is_outlier =
                        Self::calc_bps(dist, raw_median) > config.max_deviation_bps;
                    readings.set(idx, r);
                }
            }
            if inliers.len() >= config.min_quorum {
                let in_min = inliers.get(0).unwrap();
                let in_max = inliers.get(inliers.len() - 1).unwrap();
                let in_med = Self::sorted_median(&inliers);
                let in_spread = Self::calc_bps(in_max.saturating_sub(in_min), in_med);
                (in_med, in_min, in_max, in_spread, inliers.len())
            } else {
                let full_spread = Self::calc_bps(raw_max.saturating_sub(raw_min), raw_median);
                return GuardSnapshot {
                    asset: asset.clone(),
                    median_price: raw_median,
                    min_price: raw_min,
                    max_price: raw_max,
                    spread_bps: full_spread,
                    fresh_count,
                    total_feeds,
                    pruned_count: fresh_count.saturating_sub(inliers.len()),
                    healthy: false,
                    error_code: GuardError::OracleDeviationExceeded as u32,
                    ledger_timestamp: ledger_ts,
                    readings,
                };
            }
        } else {
            let full_spread = Self::calc_bps(raw_max.saturating_sub(raw_min), raw_median);
            (raw_median, raw_min, raw_max, full_spread, fresh_count)
        };

        if spread_bps > config.max_deviation_bps {
            return GuardSnapshot {
                asset: asset.clone(),
                median_price,
                min_price,
                max_price,
                spread_bps,
                fresh_count: effective_count,
                total_feeds,
                pruned_count: fresh_count.saturating_sub(effective_count),
                healthy: false,
                error_code: GuardError::OracleDeviationExceeded as u32,
                ledger_timestamp: ledger_ts,
                readings,
            };
        }

        // Intra-window jump cap against last accepted guarded price
        if !historical && config.max_jump_bps > 0 {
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
                    let jump_bps = Self::calc_bps(diff, last.price);
                    if jump_bps > config.max_jump_bps {
                        return GuardSnapshot {
                            asset: asset.clone(),
                            median_price,
                            min_price,
                            max_price,
                            spread_bps,
                            fresh_count: effective_count,
                            total_feeds,
                            pruned_count: fresh_count.saturating_sub(effective_count),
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
            fresh_count: effective_count,
            total_feeds,
            pruned_count: fresh_count.saturating_sub(effective_count),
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
        if feeds.is_empty()
            || feeds.len() > MAX_FEEDS
            || Self::has_duplicate_feeds(&feeds)
            || min_quorum == 0
            || min_quorum > feeds.len()
            || max_staleness_secs == 0
            || max_deviation_bps > MAX_DEVIATION_BPS_LIMIT
        {
            return Err(GuardError::InvalidConfig);
        }
        let mut feed_staleness_secs: Vec<u64> = Vec::new(&env);
        for _ in 0..feeds.len() {
            feed_staleness_secs.push_back(0);
        }
        let cfg = GuardConfig {
            admin,
            feeds,
            feed_staleness_secs,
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
        if feeds.is_empty()
            || feeds.len() > MAX_FEEDS
            || Self::has_duplicate_feeds(&feeds)
            || min_quorum == 0
            || min_quorum > feeds.len()
        {
            return Err(GuardError::InvalidConfig);
        }
        // FIX-3: preserve per-feed staleness for feeds that remain configured.
        let mut feed_staleness_secs: Vec<u64> = Vec::new(&env);
        for i in 0..feeds.len() {
            let feed = feeds.get(i).unwrap();
            let mut preserved = 0u64;
            for j in 0..cfg.feeds.len() {
                if cfg.feeds.get(j).unwrap() == feed {
                    preserved = cfg.feed_staleness_secs.get(j).unwrap_or(0);
                }
            }
            feed_staleness_secs.push_back(preserved);
        }
        cfg.feeds = feeds;
        cfg.feed_staleness_secs = feed_staleness_secs;
        cfg.min_quorum = min_quorum;
        env.storage().instance().set(&DataKey::Config, &cfg);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn set_feed_staleness(
        env: Env,
        feed: Address,
        max_staleness_secs: u64,
    ) -> Result<(), GuardError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.admin.require_auth();
        if max_staleness_secs == 0 {
            return Err(GuardError::InvalidConfig);
        }
        // Tolerate configs stored before V3 where the parallel vec may be short.
        while cfg.feed_staleness_secs.len() < cfg.feeds.len() {
            cfg.feed_staleness_secs.push_back(0);
        }
        let mut found = false;
        for i in 0..cfg.feeds.len() {
            if cfg.feeds.get(i).unwrap() == feed {
                cfg.feed_staleness_secs.set(i, max_staleness_secs);
                found = true;
            }
        }
        if !found {
            return Err(GuardError::InvalidConfig);
        }
        env.storage().instance().set(&DataKey::Config, &cfg);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn get_feed_staleness(env: Env, feed: Address) -> Result<u64, GuardError> {
        let cfg = Self::load_config(&env)?;
        for i in 0..cfg.feeds.len() {
            if cfg.feeds.get(i).unwrap() == feed {
                return Ok(cfg
                    .feed_staleness_secs
                    .get(i)
                    .filter(|v| *v > 0)
                    .unwrap_or(cfg.max_staleness_secs));
            }
        }
        Err(GuardError::InvalidConfig)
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

    pub fn inspect_feeds_at(
        env: Env,
        asset: Symbol,
        target_timestamp: u64,
    ) -> Result<GuardSnapshot, GuardError> {
        // FIX-2: historical target must be a real past instant.
        if target_timestamp == 0 || target_timestamp > env.ledger().timestamp() {
            return Err(GuardError::InvalidTargetTimestamp);
        }
        let cfg = Self::load_config(&env)?;
        Ok(Self::evaluate_at(&env, &cfg, &asset, target_timestamp, true))
    }

    pub fn get_guarded_price_at(
        env: Env,
        asset: Symbol,
        target_timestamp: u64,
    ) -> Result<GuardedPrice, GuardError> {
        if target_timestamp == 0 || target_timestamp > env.ledger().timestamp() {
            return Err(GuardError::InvalidTargetTimestamp);
        }
        let cfg = Self::load_config(&env)?;
        let snap = Self::evaluate_at(&env, &cfg, &asset, target_timestamp, true);
        if !snap.healthy {
            return match snap.error_code {
                4 => Err(GuardError::InsufficientFreshFeeds),
                5 => Err(GuardError::OracleDeviationExceeded),
                6 => Err(GuardError::PriceJumpExceeded),
                _ => Err(GuardError::InsufficientFreshFeeds),
            };
        }
        // Historical reads never overwrite LastAccepted and never trip jump guard.
        Ok(GuardedPrice {
            asset,
            price: snap.median_price,
            spread_bps: snap.spread_bps,
            fresh_count: snap.fresh_count,
            timestamp: target_timestamp,
        })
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

        let last_key = DataKey::LastAccepted(asset.clone());
        let existing_last: Option<LastAccepted> =
            env.storage().persistent().get(&last_key);
        if existing_last
            .as_ref()
            .map(|l| snap.ledger_timestamp >= l.timestamp)
            .unwrap_or(true)
        {
        env.storage().persistent().set(
            &last_key,
            &LastAccepted {
                price: snap.median_price,
                timestamp: snap.ledger_timestamp,
            },
        );
        env.storage().persistent().extend_ttl(
            &last_key,
            PERSISTENT_BUMP_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );
        }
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
