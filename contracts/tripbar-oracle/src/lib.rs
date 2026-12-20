#![no_std]

pub mod math;
pub mod types;

use soroban_sdk::{contract, contractimpl, Address, Env, Vec};
use tripbar_sep40::{Asset, PriceData, PriceFeedClient, PriceFeedTrait};

use crate::math::{
    aggregate_prices, calc_spread_bps, calc_step_bps, clamp_ts, is_fresh_timestamp,
    median_timestamp, normalize_to_14_decimals,
};
use crate::types::{
    append_history_bounded, bump_all_asset_ttls, bump_instance_ttl, AssetPolicy, CheckpointOutcome,
    CheckpointRecorded, CircuitReset, CircuitState, CircuitTripped, DataKey, FailMode,
    MaybeCheckpoint, OracleError, OracleStatus, SafeCheckpoint, TripReason, CANONICAL_DECIMALS,
    MAX_FEEDS_PER_ASSET, MAX_HISTORY_RECORDS, ORACLE_RESOLUTION_SECS,
};

const MAX_STACK_FEEDS: usize = MAX_FEEDS_PER_ASSET as usize;

enum EvalResult {
    Healthy {
        price: i128,
        timestamp: u64,
    },
    Breach {
        reason: TripReason,
        observed_spread_bps: u32,
    },
}

fn require_admin(env: &Env) -> Result<Address, OracleError> {
    let admin: Address = env
        .storage()
        .instance()
        .get(&DataKey::Admin)
        .ok_or(OracleError::NotInitialized)?;
    admin.require_auth();
    Ok(admin)
}

fn require_guardian(env: &Env) -> Result<Address, OracleError> {
    let guardian: Address = env
        .storage()
        .instance()
        .get(&DataKey::Guardian)
        .ok_or(OracleError::NotInitialized)?;
    guardian.require_auth();
    Ok(guardian)
}

fn validate_policy(env: &Env, policy: &AssetPolicy) -> Result<(), OracleError> {
    let feed_count = policy.feeds.len();
    if !(2..=MAX_FEEDS_PER_ASSET).contains(&feed_count) {
        return Err(OracleError::InvalidPolicy);
    }
    if policy.min_quorum < 2 || policy.min_quorum > feed_count {
        return Err(OracleError::InvalidPolicy);
    }
    if policy.max_staleness_secs == 0
        || policy.max_clamp_age_secs < policy.max_staleness_secs
        || policy.max_deviation_bps == 0
        || policy.max_step_bps == 0
    {
        return Err(OracleError::InvalidPolicy);
    }

    let self_addr = env.current_contract_address();
    for i in 0..feed_count {
        let Some(left) = policy.feeds.get(i) else {
            return Err(OracleError::InvalidPolicy);
        };
        if left.contract == self_addr {
            return Err(OracleError::InvalidPolicy);
        }
        for j in (i + 1)..feed_count {
            let Some(right) = policy.feeds.get(j) else {
                return Err(OracleError::InvalidPolicy);
            };
            if left == right {
                return Err(OracleError::InvalidPolicy);
            }
        }
    }
    Ok(())
}

fn evaluate_live(
    env: &Env,
    policy: &AssetPolicy,
    prior_checkpoint: Option<&SafeCheckpoint>,
    check_velocity: bool,
) -> EvalResult {
    let ledger_ts = env.ledger().timestamp();
    let mut prices = [0_i128; MAX_STACK_FEEDS];
    let mut timestamps = [0_u64; MAX_STACK_FEEDS];
    let mut valid_len: usize = 0;
    let mut stale_or_future_count: u32 = 0;

    for feed in policy.feeds.iter() {
        if valid_len >= MAX_STACK_FEEDS {
            break;
        }
        let client = PriceFeedClient::new(env, &feed.contract);
        let Ok(Ok(Some(reading))) = client.try_lastprice(&feed.feed_asset) else {
            continue;
        };
        let Ok(Ok(decimals)) = client.try_decimals() else {
            continue;
        };
        if !is_fresh_timestamp(reading.timestamp, ledger_ts, policy.max_staleness_secs) {
            stale_or_future_count = stale_or_future_count.saturating_add(1);
            continue;
        }
        let Ok(normalized) = normalize_to_14_decimals(reading.price, decimals) else {
            continue;
        };
        prices[valid_len] = normalized;
        timestamps[valid_len] = reading.timestamp;
        valid_len += 1;
    }

    if valid_len < policy.min_quorum as usize {
        let reason = if stale_or_future_count > 0 {
            TripReason::StaleOrFutureFeed
        } else {
            TripReason::InsufficientQuorum
        };
        return EvalResult::Breach {
            reason,
            observed_spread_bps: 0,
        };
    }

    let Ok((median_p, min_p, max_p)) = aggregate_prices(&prices[..valid_len]) else {
        return EvalResult::Breach {
            reason: TripReason::CrossSourceSpread,
            observed_spread_bps: u32::MAX,
        };
    };

    let Ok(median_ts) = median_timestamp(&timestamps[..valid_len]) else {
        return EvalResult::Breach {
            reason: TripReason::StaleOrFutureFeed,
            observed_spread_bps: 0,
        };
    };

    let Ok(spread_bps) = calc_spread_bps(env, min_p, max_p, median_p) else {
        return EvalResult::Breach {
            reason: TripReason::CrossSourceSpread,
            observed_spread_bps: u32::MAX,
        };
    };

    if spread_bps > policy.max_deviation_bps {
        return EvalResult::Breach {
            reason: TripReason::CrossSourceSpread,
            observed_spread_bps: spread_bps,
        };
    }

    if check_velocity {
        if let Some(cp) = prior_checkpoint {
            let step_ok = match calc_step_bps(env, cp.price, median_p) {
                Ok(step_bps) => step_bps <= policy.max_step_bps,
                Err(_) => false,
            };
            if !step_ok {
                return EvalResult::Breach {
                    reason: TripReason::VelocityJump,
                    observed_spread_bps: spread_bps,
                };
            }
        }
    }

    EvalResult::Healthy {
        price: median_p,
        timestamp: clamp_ts(median_ts, ledger_ts),
    }
}

fn fallback_price(
    policy: &AssetPolicy,
    prior_cp: Option<SafeCheckpoint>,
    ledger_ts: u64,
) -> Option<PriceData> {
    match policy.fail_mode {
        FailMode::HaltReturnNone => None,
        FailMode::ClampToLastSafeTWAP => {
            let cp = prior_cp?;
            if cp.price <= 0 || cp.timestamp > ledger_ts {
                return None;
            }
            if ledger_ts - cp.timestamp > policy.max_clamp_age_secs {
                return None;
            }
            Some(PriceData {
                price: cp.price,
                timestamp: clamp_ts(cp.timestamp, ledger_ts),
            })
        }
    }
}

#[contract]
pub struct TripbarOracle;

#[contractimpl]
impl TripbarOracle {
    /// One-time contract initializer binding admin, guardian, and quote base asset.
    pub fn init(
        env: Env,
        admin: Address,
        guardian: Address,
        base: Asset,
    ) -> Result<(), OracleError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(OracleError::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Guardian, &guardian);
        env.storage().instance().set(&DataKey::BaseAsset, &base);
        let empty: Vec<Asset> = Vec::new(&env);
        env.storage()
            .instance()
            .set(&DataKey::RegisteredAssets, &empty);
        bump_instance_ttl(&env);
        Ok(())
    }

    /// Registers or updates an asset aggregation policy (`admin.require_auth()`).
    pub fn register_asset(env: Env, asset: Asset, policy: AssetPolicy) -> Result<(), OracleError> {
        require_admin(&env)?;
        validate_policy(&env, &policy)?;

        let policy_key = DataKey::Policy(asset.clone());
        let circuit_key = DataKey::Circuit(asset.clone());
        env.storage().persistent().set(&policy_key, &policy);
        if !env.storage().persistent().has(&circuit_key) {
            env.storage()
                .persistent()
                .set(&circuit_key, &CircuitState::clean());
        }

        let mut registered: Vec<Asset> = env
            .storage()
            .instance()
            .get(&DataKey::RegisteredAssets)
            .unwrap_or_else(|| Vec::new(&env));
        if !registered.iter().any(|existing| existing == asset) {
            registered.push_back(asset.clone());
            env.storage()
                .instance()
                .set(&DataKey::RegisteredAssets, &registered);
        }

        bump_all_asset_ttls(&env, &asset);
        Ok(())
    }

    /// Updates per-asset circuit fail-mode (`HaltReturnNone` vs `ClampToLastSafeTWAP`).
    pub fn set_fail_mode(env: Env, asset: Asset, fail_mode: FailMode) -> Result<(), OracleError> {
        require_admin(&env)?;
        let policy_key = DataKey::Policy(asset.clone());
        let mut policy: AssetPolicy = env
            .storage()
            .persistent()
            .get(&policy_key)
            .ok_or(OracleError::AssetNotRegistered)?;
        policy.fail_mode = fail_mode;
        env.storage().persistent().set(&policy_key, &policy);
        bump_all_asset_ttls(&env, &asset);
        Ok(())
    }

    /// Permissionless, non-panicking checkpoint recorder. Commits `CircuitState::Tripped` atomically on breach.
    pub fn record_checkpoint(env: Env, asset: Asset) -> Result<CheckpointOutcome, OracleError> {
        let policy: AssetPolicy = env
            .storage()
            .persistent()
            .get(&DataKey::Policy(asset.clone()))
            .ok_or(OracleError::AssetNotRegistered)?;
        if !policy.enabled {
            return Err(OracleError::AssetDisabled);
        }

        let circuit_key = DataKey::Circuit(asset.clone());
        let checkpoint_key = DataKey::Checkpoint(asset.clone());
        let circuit: CircuitState = env
            .storage()
            .persistent()
            .get(&circuit_key)
            .unwrap_or_else(CircuitState::clean);
        let prior_cp: Option<SafeCheckpoint> = env.storage().persistent().get(&checkpoint_key);

        if circuit.is_tripped {
            bump_all_asset_ttls(&env, &asset);
            return Ok(CheckpointOutcome {
                checkpoint: MaybeCheckpoint::from_option(prior_cp),
                circuit,
            });
        }

        match evaluate_live(&env, &policy, prior_cp.as_ref(), true) {
            EvalResult::Healthy { price, timestamp } => {
                let ledger = env.ledger().sequence();
                let cp = SafeCheckpoint {
                    price,
                    timestamp,
                    ledger,
                };
                env.storage().persistent().set(&checkpoint_key, &cp);
                append_history_bounded(&env, &asset, cp.clone());
                bump_all_asset_ttls(&env, &asset);
                CheckpointRecorded {
                    asset,
                    price,
                    ledger,
                    timestamp,
                }
                .publish(&env);
                Ok(CheckpointOutcome {
                    checkpoint: MaybeCheckpoint::Some(cp),
                    circuit,
                })
            }
            EvalResult::Breach {
                reason,
                observed_spread_bps,
            } => {
                let ledger = env.ledger().sequence();
                let ts = env.ledger().timestamp();
                let tripped = CircuitState {
                    is_tripped: true,
                    reason,
                    observed_spread_bps,
                    tripped_at_ledger: ledger,
                    tripped_at_ts: ts,
                };
                env.storage().persistent().set(&circuit_key, &tripped);
                bump_all_asset_ttls(&env, &asset);
                CircuitTripped {
                    asset,
                    reason,
                    observed_spread_bps,
                    ledger,
                    timestamp: ts,
                }
                .publish(&env);
                Ok(CheckpointOutcome {
                    checkpoint: MaybeCheckpoint::from_option(prior_cp),
                    circuit: tripped,
                })
            }
        }
    }

    /// Permissionless circuit breaker evaluation. Latches `CircuitState::Tripped` if any safety check fails.
    pub fn check_and_trip(env: Env, asset: Asset) -> Result<CircuitState, OracleError> {
        let policy: AssetPolicy = env
            .storage()
            .persistent()
            .get(&DataKey::Policy(asset.clone()))
            .ok_or(OracleError::AssetNotRegistered)?;
        if !policy.enabled {
            return Err(OracleError::AssetDisabled);
        }

        let circuit_key = DataKey::Circuit(asset.clone());
        let circuit: CircuitState = env
            .storage()
            .persistent()
            .get(&circuit_key)
            .unwrap_or_else(CircuitState::clean);
        if circuit.is_tripped {
            bump_all_asset_ttls(&env, &asset);
            return Ok(circuit);
        }

        let prior_cp: Option<SafeCheckpoint> = env
            .storage()
            .persistent()
            .get(&DataKey::Checkpoint(asset.clone()));

        match evaluate_live(&env, &policy, prior_cp.as_ref(), true) {
            EvalResult::Healthy { .. } => {
                bump_all_asset_ttls(&env, &asset);
                Ok(circuit)
            }
            EvalResult::Breach {
                reason,
                observed_spread_bps,
            } => {
                let ledger = env.ledger().sequence();
                let ts = env.ledger().timestamp();
                let tripped = CircuitState {
                    is_tripped: true,
                    reason,
                    observed_spread_bps,
                    tripped_at_ledger: ledger,
                    tripped_at_ts: ts,
                };
                env.storage().persistent().set(&circuit_key, &tripped);
                bump_all_asset_ttls(&env, &asset);
                CircuitTripped {
                    asset,
                    reason,
                    observed_spread_bps,
                    ledger,
                    timestamp: ts,
                }
                .publish(&env);
                Ok(tripped)
            }
        }
    }

    /// Guardian emergency halt latching `TripReason::ManualGuardianHalt` (`guardian.require_auth()`).
    pub fn guardian_halt(env: Env, asset: Asset) -> Result<CircuitState, OracleError> {
        require_guardian(&env)?;
        if !env
            .storage()
            .persistent()
            .has(&DataKey::Policy(asset.clone()))
        {
            return Err(OracleError::AssetNotRegistered);
        }

        let ledger = env.ledger().sequence();
        let ts = env.ledger().timestamp();
        let tripped = CircuitState {
            is_tripped: true,
            reason: TripReason::ManualGuardianHalt,
            observed_spread_bps: 0,
            tripped_at_ledger: ledger,
            tripped_at_ts: ts,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Circuit(asset.clone()), &tripped);
        bump_all_asset_ttls(&env, &asset);
        CircuitTripped {
            asset,
            reason: TripReason::ManualGuardianHalt,
            observed_spread_bps: 0,
            ledger,
            timestamp: ts,
        }
        .publish(&env);
        Ok(tripped)
    }

    /// Guardian circuit reset. Re-evaluates live feeds and refuses reset while upstream feeds diverge.
    pub fn reset_circuit(env: Env, asset: Asset) -> Result<CircuitState, OracleError> {
        let guardian = require_guardian(&env)?;
        let policy: AssetPolicy = env
            .storage()
            .persistent()
            .get(&DataKey::Policy(asset.clone()))
            .ok_or(OracleError::AssetNotRegistered)?;
        if !policy.enabled {
            return Err(OracleError::AssetDisabled);
        }

        // Checks before Effects: refuse reset unless live feeds satisfy quorum, freshness, and spread.
        let (price, timestamp) = match evaluate_live(&env, &policy, None, false) {
            EvalResult::Healthy { price, timestamp } => (price, timestamp),
            EvalResult::Breach { .. } => return Err(OracleError::FeedsStillDiverging),
        };

        let ledger = env.ledger().sequence();
        let ledger_ts = env.ledger().timestamp();
        let clean = CircuitState::clean();
        let cp = SafeCheckpoint {
            price,
            timestamp,
            ledger,
        };

        env.storage()
            .persistent()
            .set(&DataKey::Circuit(asset.clone()), &clean);
        env.storage()
            .persistent()
            .set(&DataKey::Checkpoint(asset.clone()), &cp);
        append_history_bounded(&env, &asset, cp);
        bump_all_asset_ttls(&env, &asset);

        CircuitReset {
            asset,
            guardian,
            ledger,
            timestamp: ledger_ts,
        }
        .publish(&env);
        Ok(clean)
    }

    /// Read-only full asset status view.
    pub fn get_status(env: Env, asset: Asset) -> Result<OracleStatus, OracleError> {
        let policy: AssetPolicy = env
            .storage()
            .persistent()
            .get(&DataKey::Policy(asset.clone()))
            .ok_or(OracleError::AssetNotRegistered)?;
        let circuit: CircuitState = env
            .storage()
            .persistent()
            .get(&DataKey::Circuit(asset.clone()))
            .unwrap_or_else(CircuitState::clean);
        let last_checkpoint: Option<SafeCheckpoint> =
            env.storage().persistent().get(&DataKey::Checkpoint(asset));
        Ok(OracleStatus {
            policy,
            circuit,
            last_checkpoint: MaybeCheckpoint::from_option(last_checkpoint),
        })
    }
}

#[contractimpl]
impl PriceFeedTrait for TripbarOracle {
    fn base(env: Env) -> Asset {
        env.storage()
            .instance()
            .get(&DataKey::BaseAsset)
            .expect("oracle not initialized")
    }

    fn assets(env: Env) -> Vec<Asset> {
        env.storage()
            .instance()
            .get(&DataKey::RegisteredAssets)
            .unwrap_or_else(|| Vec::new(&env))
    }

    fn decimals(_env: Env) -> u32 {
        CANONICAL_DECIMALS
    }

    fn resolution(_env: Env) -> u32 {
        ORACLE_RESOLUTION_SECS
    }

    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let policy: AssetPolicy = env
            .storage()
            .persistent()
            .get(&DataKey::Policy(asset.clone()))?;
        if !policy.enabled {
            return None;
        }
        let circuit: CircuitState = env
            .storage()
            .persistent()
            .get(&DataKey::Circuit(asset.clone()))
            .unwrap_or_else(CircuitState::clean);
        if circuit.is_tripped && policy.fail_mode == FailMode::HaltReturnNone {
            return None;
        }

        let ledger_ts = env.ledger().timestamp();
        let history: Vec<SafeCheckpoint> =
            env.storage().persistent().get(&DataKey::History(asset))?;
        for entry in history.iter() {
            if entry.timestamp == timestamp {
                return Some(PriceData {
                    price: entry.price,
                    timestamp: clamp_ts(entry.timestamp, ledger_ts),
                });
            }
        }
        None
    }

    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        if records == 0 {
            return None;
        }
        let policy: AssetPolicy = env
            .storage()
            .persistent()
            .get(&DataKey::Policy(asset.clone()))?;
        if !policy.enabled {
            return None;
        }
        let circuit: CircuitState = env
            .storage()
            .persistent()
            .get(&DataKey::Circuit(asset.clone()))
            .unwrap_or_else(CircuitState::clean);
        if circuit.is_tripped && policy.fail_mode == FailMode::HaltReturnNone {
            return None;
        }

        let ledger_ts = env.ledger().timestamp();
        let history: Vec<SafeCheckpoint> =
            env.storage().persistent().get(&DataKey::History(asset))?;
        if history.is_empty() {
            return None;
        }
        let cap = core::cmp::min(records, MAX_HISTORY_RECORDS);
        let limit = core::cmp::min(cap, history.len());
        let mut out = Vec::new(&env);
        for idx in 0..limit {
            if let Some(entry) = history.get(idx) {
                out.push_back(PriceData {
                    price: entry.price,
                    timestamp: clamp_ts(entry.timestamp, ledger_ts),
                });
            }
        }
        Some(out)
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let policy: AssetPolicy = env
            .storage()
            .persistent()
            .get(&DataKey::Policy(asset.clone()))?;
        if !policy.enabled {
            return None;
        }

        let ledger_ts = env.ledger().timestamp();
        let circuit: CircuitState = env
            .storage()
            .persistent()
            .get(&DataKey::Circuit(asset.clone()))
            .unwrap_or_else(CircuitState::clean);
        let prior_cp: Option<SafeCheckpoint> =
            env.storage().persistent().get(&DataKey::Checkpoint(asset));

        if circuit.is_tripped {
            return fallback_price(&policy, prior_cp, ledger_ts);
        }

        match evaluate_live(&env, &policy, prior_cp.as_ref(), true) {
            EvalResult::Healthy { price, timestamp } => Some(PriceData { price, timestamp }),
            EvalResult::Breach { .. } => fallback_price(&policy, prior_cp, ledger_ts),
        }
    }
}
