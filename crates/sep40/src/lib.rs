#![no_std]

use soroban_sdk::{contractclient, contracterror, contracttype, Address, Env, Symbol, Vec};

/// SEP-40 Asset enum matching Reflector Testnet & Mainnet XDR layout.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

/// SEP-40 PriceData struct matching Reflector Testnet & Mainnet XDR layout.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

/// Standard SEP-40 Oracle read interface used by `oracle-guard` to query both
/// Reflector Testnet and OrbitGuard's `secondary-oracle` identically.
#[contractclient(name = "Sep40Client")]
pub trait Sep40Oracle {
    fn decimals(env: Env) -> u32;
    fn resolution(env: Env) -> u32;
    fn assets(env: Env) -> Vec<Asset>;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData>;
}

/// Typed circuit-breaker errors returned by `oracle-guard`.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum GuardError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidConfig = 3,
    InsufficientFreshFeeds = 4,
    OracleDeviationExceeded = 5,
    PriceJumpExceeded = 6,
    InvalidTargetTimestamp = 7,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeedReading {
    pub feed: Address,
    pub raw_price: i128,
    pub normalized_price: i128,
    pub decimals: u32,
    pub timestamp: u64,
    pub age_secs: u64,
    pub is_fresh: bool,
    pub is_valid: bool,
    pub is_outlier: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardSnapshot {
    pub asset: Symbol,
    pub median_price: i128,
    pub min_price: i128,
    pub max_price: i128,
    pub spread_bps: u32,
    pub fresh_count: u32,
    pub total_feeds: u32,
    pub pruned_count: u32,
    pub healthy: bool,
    pub error_code: u32,
    pub ledger_timestamp: u64,
    pub readings: Vec<FeedReading>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardedPrice {
    pub asset: Symbol,
    pub price: i128,
    pub spread_bps: u32,
    pub fresh_count: u32,
    pub timestamp: u64,
}

/// Cross-contract client interface for `oracle-guard`, consumed by `prediction-market`.
#[contractclient(name = "OracleGuardClient")]
pub trait OracleGuardInterface {
    fn inspect_feeds(env: Env, asset: Symbol) -> Result<GuardSnapshot, GuardError>;
    fn get_guarded_price(env: Env, asset: Symbol) -> Result<GuardedPrice, GuardError>;
    fn inspect_feeds_at(
        env: Env,
        asset: Symbol,
        target_timestamp: u64,
    ) -> Result<GuardSnapshot, GuardError>;
    fn get_guarded_price_at(
        env: Env,
        asset: Symbol,
        target_timestamp: u64,
    ) -> Result<GuardedPrice, GuardError>;
}
