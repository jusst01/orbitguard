#![no_std]

use sep40::{GuardError, OracleGuardClient};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token::Client as TokenClient,
    Address, Env, Symbol, Vec, U256,
};

pub const MIN_BET_STROOPS: i128 = 1_000_000;
pub const DEFAULT_SETTLEMENT_FEE_BPS: u32 = 50;
pub const DEFAULT_KEEPER_BOUNTY_BPS: u32 = 25;
pub const MAX_SETTLEMENT_FEE_BPS: u32 = 200; // 0.1 XLM minimum stake (prevents 1-stroop dust sabotage)
const INSTANCE_BUMP_THRESHOLD: u32 = 259_200; // ~15 days (above Testnet default ~7d)
const INSTANCE_BUMP_AMOUNT: u32 = 518_400; // ~30 days
const PERSISTENT_BUMP_THRESHOLD: u32 = 259_200;
const PERSISTENT_BUMP_AMOUNT: u32 = 518_400;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum MarketError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidMarketParams = 3,
    MarketNotFound = 4,
    BettingClosed = 5,
    InvalidAmount = 6,
    OracleCircuitTripped = 7,
    NotExpiredYet = 8,
    AlreadySettled = 9,
    GracePeriodNotElapsed = 10,
    MarketNotFinalized = 11,
    AlreadyClaimed = 12,
    NothingToClaim = 13,
    OracleInsufficientFeeds = 14,
    OracleDeviationExceeded = 15,
    OraclePriceJumpExceeded = 16,
    OracleHealthyCannotEmergencyRefund = 17,
    InvalidFeeConfig = 18,
    UnsupportedAsset = 19,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Side {
    Yes,
    No,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum MarketStatus {
    Open,
    SettledYes,
    SettledNo,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MarketConfig {
    pub admin: Address,
    pub oracle_guard: Address,
    pub collateral_token: Address,
    pub treasury: Address,
    pub settlement_fee_bps: u32,
    pub keeper_bounty_bps: u32,
    pub default_grace_period: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Market {
    pub id: u64,
    pub creator: Address,
    pub asset: Symbol,
    pub strike_price: i128,
    pub is_above: bool,
    pub lock_time: u64,
    pub expiry_time: u64,
    pub grace_period: u64,
    pub yes_pool: i128,
    pub no_pool: i128,
    pub status: MarketStatus,
    pub settlement_price: i128,
    pub settled_at: u64,
    pub collateral_token: Address,
    pub settlement_fee_bps: u32,
    pub keeper_bounty_bps: u32,
    pub distributable_pool: i128,
    pub keeper_bounty_paid: i128,
    pub treasury_fee_paid: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Position {
    pub yes_stake: i128,
    pub no_stake: i128,
    pub claimed: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
enum DataKey {
    Config,
    MarketCount,
    Market(u64),
    Position(u64, Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MarketCreated {
    #[topic]
    pub market_id: u64,
    #[topic]
    pub asset: Symbol,
    pub creator: Address,
    pub strike_price: i128,
    pub is_above: bool,
    pub lock_time: u64,
    pub expiry_time: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BetPlaced {
    #[topic]
    pub market_id: u64,
    #[topic]
    pub bettor: Address,
    pub side: Side,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MarketSettled {
    #[topic]
    pub market_id: u64,
    pub status: MarketStatus,
    pub settlement_price: i128,
    pub settled_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EmergencyRefundTriggered {
    #[topic]
    pub market_id: u64,
    pub triggered_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PayoutClaimed {
    #[topic]
    pub market_id: u64,
    #[topic]
    pub bettor: Address,
    pub payout: i128,
}

#[contract]
pub struct PredictionMarketContract;

impl PredictionMarketContract {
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

    fn load_config(env: &Env) -> Result<MarketConfig, MarketError> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(MarketError::NotInitialized)
    }

    fn load_market(env: &Env, market_id: u64) -> Result<Market, MarketError> {
        env.storage()
            .persistent()
            .get(&DataKey::Market(market_id))
            .ok_or(MarketError::MarketNotFound)
    }

    fn map_guard_error_code(code: u32) -> MarketError {
        match code {
            4 => MarketError::OracleInsufficientFeeds,
            5 => MarketError::OracleDeviationExceeded,
            6 => MarketError::OraclePriceJumpExceeded,
            _ => MarketError::OracleCircuitTripped,
        }
    }

    /// M2: overflow-safe (a * b) / denom via U256, result must fit i128.
    fn mul_div(env: &Env, a: i128, b: i128, denom: i128) -> Option<i128> {
        if a < 0 || b < 0 || denom <= 0 {
            return None;
        }
        let r = U256::from_u128(env, a as u128)
            .mul(&U256::from_u128(env, b as u128))
            .div(&U256::from_u128(env, denom as u128));
        let v = r.to_u128()?;
        if v > i128::MAX as u128 { None } else { Some(v as i128) }
    }

    fn validate_fees(fee_bps: u32, keeper_bps: u32) -> Result<(), MarketError> {
        if fee_bps > MAX_SETTLEMENT_FEE_BPS || keeper_bps > fee_bps {
            return Err(MarketError::InvalidFeeConfig);
        }
        Ok(())
    }

    fn map_guard_error(err: GuardError) -> MarketError {
        Self::map_guard_error_code(err as u32)
    }
}

#[contractimpl]
impl PredictionMarketContract {
    pub fn init(
        env: Env,
        admin: Address,
        oracle_guard: Address,
        collateral_token: Address,
        treasury: Address,
        settlement_fee_bps: u32,
        keeper_bounty_bps: u32,
        default_grace_period: u64,
    ) -> Result<(), MarketError> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(MarketError::AlreadyInitialized);
        }
        admin.require_auth();
        if default_grace_period == 0 {
            return Err(MarketError::InvalidMarketParams);
        }
        Self::validate_fees(settlement_fee_bps, keeper_bounty_bps)?;
        let cfg = MarketConfig {
            admin,
            oracle_guard,
            collateral_token,
            treasury,
            settlement_fee_bps,
            keeper_bounty_bps,
            default_grace_period,
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
        env.storage().instance().set(&DataKey::MarketCount, &0u64);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn update_oracle_guard(env: Env, new_oracle_guard: Address) -> Result<(), MarketError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.admin.require_auth();
        cfg.oracle_guard = new_oracle_guard;
        env.storage().instance().set(&DataKey::Config, &cfg);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn set_fee_config(
        env: Env,
        treasury: Address,
        settlement_fee_bps: u32,
        keeper_bounty_bps: u32,
    ) -> Result<(), MarketError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.admin.require_auth();
        Self::validate_fees(settlement_fee_bps, keeper_bounty_bps)?;
        cfg.treasury = treasury;
        cfg.settlement_fee_bps = settlement_fee_bps;
        cfg.keeper_bounty_bps = keeper_bounty_bps;
        env.storage().instance().set(&DataKey::Config, &cfg);
        Self::bump_instance(&env);
        Ok(())
    }

    pub fn get_config(env: Env) -> Result<MarketConfig, MarketError> {
        Self::load_config(&env)
    }

    pub fn create_market(
        env: Env,
        creator: Address,
        asset: Symbol,
        strike_price: i128,
        lock_time: u64,
        expiry_time: u64,
        is_above: bool,
        collateral_token: Address,
    ) -> Result<u64, MarketError> {
        let cfg = Self::load_config(&env)?;
        creator.require_auth();

        let now = env.ledger().timestamp();
        // CAP-0088 safe: require strict future lock_time and strictly positive lock-to-expiry window
        if strike_price <= 0 || lock_time <= now || expiry_time <= lock_time {
            return Err(MarketError::InvalidMarketParams);
        }
        // LOW-3: pre-validate asset against oracle-guard at creation.
        let guard = OracleGuardClient::new(&env, &cfg.oracle_guard);
        match guard.try_inspect_feeds(&asset) {
            Ok(Ok(snap)) if snap.healthy => {}
            Ok(Ok(snap)) => return Err(Self::map_guard_error_code(snap.error_code)),
            Err(Ok(ge)) => return Err(Self::map_guard_error(ge)),
            _ => return Err(MarketError::UnsupportedAsset),
        }

        let next_id: u64 = env
            .storage()
            .instance()
            .get::<DataKey, u64>(&DataKey::MarketCount)
            .unwrap_or(0)
            .checked_add(1)
            .ok_or(MarketError::InvalidMarketParams)?;

        let market = Market {
            id: next_id,
            creator: creator.clone(),
            asset: asset.clone(),
            strike_price,
            is_above,
            lock_time,
            expiry_time,
            grace_period: cfg.default_grace_period,
            yes_pool: 0,
            no_pool: 0,
            status: MarketStatus::Open,
            settlement_price: 0,
            settled_at: 0,
            collateral_token,
            settlement_fee_bps: cfg.settlement_fee_bps,
            keeper_bounty_bps: cfg.keeper_bounty_bps,
            distributable_pool: 0,
            keeper_bounty_paid: 0,
            treasury_fee_paid: 0,
        };

        let market_key = DataKey::Market(next_id);
        env.storage().instance().set(&DataKey::MarketCount, &next_id);
        env.storage().persistent().set(&market_key, &market);
        Self::bump_persistent(&env, &market_key);
        Self::bump_instance(&env);

        MarketCreated {
            market_id: next_id,
            asset,
            creator,
            strike_price,
            is_above,
            lock_time,
            expiry_time,
        }
        .publish(&env);

        Ok(next_id)
    }

    pub fn place_bet(
        env: Env,
        bettor: Address,
        market_id: u64,
        side: Side,
        amount: i128,
    ) -> Result<(), MarketError> {
        let cfg = Self::load_config(&env)?;
        bettor.require_auth();

        if amount < MIN_BET_STROOPS {
            return Err(MarketError::InvalidAmount);
        }

        let mut market = Self::load_market(&env, market_id)?;
        if market.status != MarketStatus::Open {
            return Err(MarketError::BettingClosed);
        }
        let now = env.ledger().timestamp();
        // CAP-0088 boundary: reject bets once ledger_ts >= lock_time to prevent front-running
        if now >= market.lock_time {
            return Err(MarketError::BettingClosed);
        }

        // Pre-bet oracle circuit check: block new stakes while oracle feeds are unhealthy
        let guard = OracleGuardClient::new(&env, &cfg.oracle_guard);
        let snap = match guard.try_inspect_feeds(&market.asset) {
            Ok(Ok(s)) => s,
            Err(Ok(ge)) => return Err(Self::map_guard_error(ge)),
            _ => return Err(MarketError::OracleCircuitTripped),
        };
        if !snap.healthy {
            return Err(Self::map_guard_error_code(snap.error_code));
        }

        let market_key = DataKey::Market(market_id);
        let pos_key = DataKey::Position(market_id, bettor.clone());
        let mut pos: Position = env.storage().persistent().get(&pos_key).unwrap_or(Position {
            yes_stake: 0,
            no_stake: 0,
            claimed: false,
        });

        match side {
            Side::Yes => {
                market.yes_pool = market
                    .yes_pool
                    .checked_add(amount)
                    .ok_or(MarketError::InvalidAmount)?;
                pos.yes_stake = pos
                    .yes_stake
                    .checked_add(amount)
                    .ok_or(MarketError::InvalidAmount)?;
            }
            Side::No => {
                market.no_pool = market
                    .no_pool
                    .checked_add(amount)
                    .ok_or(MarketError::InvalidAmount)?;
                pos.no_stake = pos
                    .no_stake
                    .checked_add(amount)
                    .ok_or(MarketError::InvalidAmount)?;
            }
        }

        // Checks-Effects-Interactions: persist updated pools & position before SAC transfer
        env.storage().persistent().set(&market_key, &market);
        Self::bump_persistent(&env, &market_key);
        env.storage().persistent().set(&pos_key, &pos);
        Self::bump_persistent(&env, &pos_key);
        Self::bump_instance(&env);

        // Pull real collateral (Testnet XLM SAC) into escrow
        let token = TokenClient::new(&env, &market.collateral_token);
        token.transfer(&bettor, &env.current_contract_address(), &amount);

        BetPlaced {
            market_id,
            bettor,
            side,
            amount,
        }
        .publish(&env);

        Ok(())
    }

    /// Permissionless settlement protected by `oracle-guard`.
    /// Reverts with exact oracle error if circuit breaker trips.
    pub fn settle(env: Env, keeper: Address, market_id: u64) -> Result<Market, MarketError> {
        keeper.require_auth();
        let cfg = Self::load_config(&env)?;
        let mut market = Self::load_market(&env, market_id)?;

        if market.status != MarketStatus::Open {
            return Err(MarketError::AlreadySettled);
        }
        let now = env.ledger().timestamp();
        if now < market.expiry_time {
            return Err(MarketError::NotExpiredYet);
        }

        // Enforce multi-oracle circuit breaker before finalizing any outcome
        let guard = OracleGuardClient::new(&env, &cfg.oracle_guard);
        let guarded = match guard.try_get_guarded_price_at(&market.asset, &market.expiry_time) {
            Ok(Ok(gp)) => gp,
            Err(Ok(ge)) => return Err(Self::map_guard_error(ge)),
            _ => return Err(MarketError::OracleCircuitTripped),
        };

        market.settlement_price = guarded.price;
        market.settled_at = now;

        // One-sided pool safety: refund 100% principal cleanly instead of dividing by zero
        if market.yes_pool == 0 || market.no_pool == 0 {
            market.status = MarketStatus::Refunded;
            market.distributable_pool = market
                .yes_pool
                .checked_add(market.no_pool)
                .ok_or(MarketError::InvalidAmount)?;
        } else {
            let yes_wins = if market.is_above {
                guarded.price >= market.strike_price
            } else {
                guarded.price < market.strike_price
            };
            market.status = if yes_wins {
                MarketStatus::SettledYes
            } else {
                MarketStatus::SettledNo
            };
        }

        // V3.1 settlement fee: keeper bounty + treasury, hard-capped at
        // MAX_SETTLEMENT_FEE_BPS at config time; snapshot bps on the market.
        let mut keeper_bounty: i128 = 0;
        let mut treasury_fee: i128 = 0;
        if market.status != MarketStatus::Refunded {
            let total_pool = market
                .yes_pool
                .checked_add(market.no_pool)
                .ok_or(MarketError::InvalidAmount)?;
            let fee = Self::mul_div(&env, total_pool, market.settlement_fee_bps as i128, 10_000)
                .ok_or(MarketError::InvalidAmount)?;
            keeper_bounty =
                Self::mul_div(&env, total_pool, market.keeper_bounty_bps as i128, 10_000)
                    .ok_or(MarketError::InvalidAmount)?;
            treasury_fee = fee - keeper_bounty;
            market.distributable_pool = total_pool - fee;
            market.keeper_bounty_paid = keeper_bounty;
            market.treasury_fee_paid = treasury_fee;
        }

        let market_key = DataKey::Market(market_id);
        env.storage().persistent().set(&market_key, &market);
        Self::bump_persistent(&env, &market_key);
        Self::bump_instance(&env);

        if keeper_bounty > 0 || treasury_fee > 0 {
            let token = TokenClient::new(&env, &market.collateral_token);
            if keeper_bounty > 0 {
                token.transfer(&env.current_contract_address(), &keeper, &keeper_bounty);
            }
            if treasury_fee > 0 {
                token.transfer(
                    &env.current_contract_address(),
                    &cfg.treasury,
                    &treasury_fee,
                );
            }
        }

        MarketSettled {
            market_id,
            status: market.status,
            settlement_price: market.settlement_price,
            settled_at: now,
        }
        .publish(&env);

        Ok(market)
    }

    /// Permissionless escape hatch guaranteeing user funds can never be trapped if
    /// oracle feeds stay tripped/offline past `expiry_time + grace_period`.
    /// Rejects refund attempts while oracle feeds are healthy (forcing clean settlement instead).
    pub fn trigger_emergency_refund(env: Env, market_id: u64) -> Result<Market, MarketError> {
        let cfg = Self::load_config(&env)?;
        let mut market = Self::load_market(&env, market_id)?;

        if market.status != MarketStatus::Open {
            return Err(MarketError::AlreadySettled);
        }
        let now = env.ledger().timestamp();
        let unlock_at = market.expiry_time.saturating_add(market.grace_period);
        if now < unlock_at {
            return Err(MarketError::GracePeriodNotElapsed);
        }

        // Verify oracle is genuinely unhealthy/unavailable so losers cannot cancel valid settled markets
        let guard = OracleGuardClient::new(&env, &cfg.oracle_guard);
        if let Ok(Ok(snap)) =
            guard.try_inspect_feeds_at(&market.asset, &market.expiry_time)
        {
            if snap.healthy {
                return Err(MarketError::OracleHealthyCannotEmergencyRefund);
            }
        }

        market.status = MarketStatus::Refunded;
        market.settled_at = now;

        let market_key = DataKey::Market(market_id);
        env.storage().persistent().set(&market_key, &market);
        Self::bump_persistent(&env, &market_key);
        Self::bump_instance(&env);

        EmergencyRefundTriggered {
            market_id,
            triggered_at: now,
        }
        .publish(&env);

        Ok(market)
    }

    pub fn claim(env: Env, bettor: Address, market_id: u64) -> Result<i128, MarketError> {
        let _cfg = Self::load_config(&env)?;
        bettor.require_auth();

        let market = Self::load_market(&env, market_id)?;
        if market.status == MarketStatus::Open {
            return Err(MarketError::MarketNotFinalized);
        }

        let pos_key = DataKey::Position(market_id, bettor.clone());
        let mut pos: Position = env.storage().persistent().get(&pos_key).unwrap_or(Position {
            yes_stake: 0,
            no_stake: 0,
            claimed: false,
        });

        if pos.claimed {
            return Err(MarketError::AlreadyClaimed);
        }

        // Winners split the distributable pool (total minus V3.1 fee).
        let total_pool = if market.distributable_pool > 0 {
            market.distributable_pool
        } else {
            market
                .yes_pool
                .checked_add(market.no_pool)
                .ok_or(MarketError::InvalidAmount)?
        };

        let payout: i128 = match market.status {
            MarketStatus::Refunded => pos
                .yes_stake
                .checked_add(pos.no_stake)
                .ok_or(MarketError::InvalidAmount)?,
            MarketStatus::SettledYes => {
                if pos.yes_stake > 0 && market.yes_pool > 0 {
                    Self::mul_div(&env, pos.yes_stake, total_pool, market.yes_pool)
                        .ok_or(MarketError::InvalidAmount)?
                } else {
                    0
                }
            }
            MarketStatus::SettledNo => {
                if pos.no_stake > 0 && market.no_pool > 0 {
                    Self::mul_div(&env, pos.no_stake, total_pool, market.no_pool)
                        .ok_or(MarketError::InvalidAmount)?
                } else {
                    0
                }
            }
            MarketStatus::Open => return Err(MarketError::MarketNotFinalized),
        };

        if payout <= 0 {
            return Err(MarketError::NothingToClaim);
        }

        // Checks-Effects-Interactions: mark claimed before external token transfer
        pos.claimed = true;
        env.storage().persistent().set(&pos_key, &pos);
        Self::bump_persistent(&env, &pos_key);
        Self::bump_instance(&env);

        let token = TokenClient::new(&env, &market.collateral_token);
        token.transfer(&env.current_contract_address(), &bettor, &payout);

        PayoutClaimed {
            market_id,
            bettor,
            payout,
        }
        .publish(&env);

        Ok(payout)
    }

    pub fn get_market(env: Env, market_id: u64) -> Result<Market, MarketError> {
        Self::load_market(&env, market_id)
    }

    pub fn get_position(env: Env, market_id: u64, bettor: Address) -> Position {
        env.storage()
            .persistent()
            .get(&DataKey::Position(market_id, bettor))
            .unwrap_or(Position {
                yes_stake: 0,
                no_stake: 0,
                claimed: false,
            })
    }

    pub fn market_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::MarketCount)
            .unwrap_or(0)
    }

    pub fn list_recent_markets(env: Env, limit: u32) -> Vec<Market> {
        let count = Self::market_count(env.clone());
        let mut out: Vec<Market> = Vec::new(&env);
        let mut id = count;
        while id > 0 && out.len() < limit {
            if let Some(m) = env
                .storage()
                .persistent()
                .get::<DataKey, Market>(&DataKey::Market(id))
            {
                out.push_back(m);
            }
            id -= 1;
        }
        out
    }
}

#[cfg(test)]
mod test;
