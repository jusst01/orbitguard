#![no_std]

use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol, Vec};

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
