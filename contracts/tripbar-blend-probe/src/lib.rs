#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, Address,
    Env, U256,
};
use tripbar_sep40::{Asset, PriceData, PriceFeedClient};

pub const DEFAULT_MAX_PRICE_AGE_SECS: u64 = 900;
pub const COLLATERAL_FACTOR_BPS: u128 = 7_500;
pub const BPS_SCALE: u128 = 10_000;
pub const MAX_ORACLE_DECIMALS: u32 = 36;
pub const CANONICAL_DECIMALS: u32 = 14;

/// Wire-exact mirror of `tripbar_oracle::types::TripReason` (avoids linking foreign `#[export_name]`s).
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum TripReason {
    None = 0,
    InsufficientQuorum = 1,
    StaleOrFutureFeed = 2,
    CrossSourceSpread = 3,
    VelocityJump = 4,
    ManualGuardianHalt = 5,
}

/// Wire-exact mirror of `tripbar_oracle::types::CircuitState`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CircuitState {
    pub is_tripped: bool,
    pub reason: TripReason,
    pub observed_spread_bps: u32,
    pub tripped_at_ledger: u32,
    pub tripped_at_ts: u64,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum BorrowRejectReason {
    None = 0,
    InvalidInput = 1,
    OracleCallFailed = 2,
    OracleReturnedNone = 3,
    NonPositivePrice = 4,
    StalePrice = 5,
    FutureTimestamp = 6,
    InsufficientCollateral = 7,
    MathOverflow = 8,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BorrowVerdict {
    pub approved: bool,
    pub reject_reason: BorrowRejectReason,
    pub oracle_price: i128,
    pub oracle_decimals: u32,
    pub price_timestamp: u64,
    pub collateral_usd_1e7: i128,
    pub max_borrow_usd_1e7: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ComparisonVerdict {
    pub unprotected: BorrowVerdict,
    pub tripbar: BorrowVerdict,
    pub spread_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReplayVerdict {
    pub unprotected: BorrowVerdict,
    pub tripbar: BorrowVerdict,
    pub circuit: CircuitState,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum ProbeError {
    UnauthorizedCaller = 1,
    ChaosFeedFailed = 2,
    OracleCallFailed = 3,
    ResetRejected = 4,
    InvalidInput = 5,
}

#[contractevent(topics = ["probe", "replay"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProbeCompared {
    #[topic]
    pub asset: Asset,
    pub unprotected_approved: bool,
    pub tripbar_approved: bool,
    pub spread_bps: u32,
}

#[contractclient(name = "ChaosFeedClient")]
pub trait ChaosFeedInterface {
    fn is_authorized(env: Env, caller: Address) -> bool;
    fn set_sandbox_price(
        env: Env,
        caller: Address,
        asset: Asset,
        price: i128,
        timestamp: u64,
    ) -> PriceData;
}

#[contractclient(name = "OracleBreakerClient")]
pub trait OracleBreakerInterface {
    fn check_and_trip(env: Env, asset: Asset) -> CircuitState;
    fn reset_circuit(env: Env, asset: Asset) -> CircuitState;
}

fn rejected_verdict(reason: BorrowRejectReason) -> BorrowVerdict {
    BorrowVerdict {
        approved: false,
        reject_reason: reason,
        oracle_price: 0,
        oracle_decimals: 0,
        price_timestamp: 0,
        collateral_usd_1e7: 0,
        max_borrow_usd_1e7: 0,
    }
}

fn pow10_u256(env: &Env, exp: u32) -> Option<U256> {
    if exp > MAX_ORACLE_DECIMALS {
        return None;
    }
    let ten = U256::from_u128(env, 10);
    let mut acc = U256::from_u128(env, 1);
    for _ in 0..exp {
        acc = acc.checked_mul(&ten)?;
    }
    Some(acc)
}

fn normalize_to_1e14_u256(env: &Env, raw: i128, decimals: u32) -> Option<U256> {
    if raw <= 0 || decimals > MAX_ORACLE_DECIMALS {
        return None;
    }
    let raw_256 = U256::from_u128(env, raw as u128);
    if decimals <= CANONICAL_DECIMALS {
        let factor = pow10_u256(env, CANONICAL_DECIMALS - decimals)?;
        raw_256.checked_mul(&factor)
    } else {
        let divisor = pow10_u256(env, decimals - CANONICAL_DECIMALS)?;
        raw_256.checked_div(&divisor)
    }
}

fn calc_spread_bps_from_verdicts(env: &Env, a: &BorrowVerdict, b: &BorrowVerdict) -> u32 {
    if a.oracle_price <= 0 || b.oracle_price <= 0 {
        return 0;
    }
    let Some(pa) = normalize_to_1e14_u256(env, a.oracle_price, a.oracle_decimals) else {
        return 0;
    };
    let Some(pb) = normalize_to_1e14_u256(env, b.oracle_price, b.oracle_decimals) else {
        return 0;
    };
    let (min_p, max_p) = if pa <= pb { (pa, pb) } else { (pb, pa) };
    if min_p == max_p {
        return 0;
    }
    let two = U256::from_u128(env, 2);
    let Some(sum) = min_p.checked_add(&max_p) else {
        return u32::MAX;
    };
    let Some(mid) = sum.checked_div(&two) else {
        return u32::MAX;
    };
    let Some(diff) = max_p.checked_sub(&min_p) else {
        return u32::MAX;
    };
    let scale = U256::from_u128(env, BPS_SCALE);
    let Some(scaled) = diff.checked_mul(&scale) else {
        return u32::MAX;
    };
    let Some(mid_minus_one) = mid.checked_sub(&U256::from_u128(env, 1)) else {
        return u32::MAX;
    };
    let Some(num) = scaled.checked_add(&mid_minus_one) else {
        return u32::MAX;
    };
    let Some(quot) = num.checked_div(&mid) else {
        return u32::MAX;
    };
    match quot.to_u128() {
        Some(v) => u32::try_from(v).unwrap_or(u32::MAX),
        None => u32::MAX,
    }
}

fn evaluate_borrow(
    env: &Env,
    oracle: &Address,
    asset: &Asset,
    collateral_amount: i128,
    borrow_usd_1e7: i128,
) -> BorrowVerdict {
    if collateral_amount <= 0 || borrow_usd_1e7 <= 0 {
        return rejected_verdict(BorrowRejectReason::InvalidInput);
    }

    let client = PriceFeedClient::new(env, oracle);
    let Ok(Ok(maybe_price)) = client.try_lastprice(asset) else {
        return rejected_verdict(BorrowRejectReason::OracleCallFailed);
    };
    let Some(pd) = maybe_price else {
        return rejected_verdict(BorrowRejectReason::OracleReturnedNone);
    };
    let Ok(Ok(decimals)) = client.try_decimals() else {
        return rejected_verdict(BorrowRejectReason::OracleCallFailed);
    };
    if decimals > MAX_ORACLE_DECIMALS {
        return rejected_verdict(BorrowRejectReason::MathOverflow);
    }
    if pd.price <= 0 {
        return BorrowVerdict {
            approved: false,
            reject_reason: BorrowRejectReason::NonPositivePrice,
            oracle_price: pd.price,
            oracle_decimals: decimals,
            price_timestamp: pd.timestamp,
            collateral_usd_1e7: 0,
            max_borrow_usd_1e7: 0,
        };
    }

    let ledger_ts = env.ledger().timestamp();
    if pd.timestamp > ledger_ts {
        return BorrowVerdict {
            approved: false,
            reject_reason: BorrowRejectReason::FutureTimestamp,
            oracle_price: pd.price,
            oracle_decimals: decimals,
            price_timestamp: pd.timestamp,
            collateral_usd_1e7: 0,
            max_borrow_usd_1e7: 0,
        };
    }
    if ledger_ts - pd.timestamp > DEFAULT_MAX_PRICE_AGE_SECS {
        return BorrowVerdict {
            approved: false,
            reject_reason: BorrowRejectReason::StalePrice,
            oracle_price: pd.price,
            oracle_decimals: decimals,
            price_timestamp: pd.timestamp,
            collateral_usd_1e7: 0,
            max_borrow_usd_1e7: 0,
        };
    }

    let Some(scale_denom) = pow10_u256(env, decimals) else {
        return rejected_verdict(BorrowRejectReason::MathOverflow);
    };
    let collateral_256 = U256::from_u128(env, collateral_amount as u128);
    let price_256 = U256::from_u128(env, pd.price as u128);
    // Protocol-favoring floor division: floor((collateral_amount * price) / 10^oracle.decimals())
    let Some(product) = collateral_256.checked_mul(&price_256) else {
        return rejected_verdict(BorrowRejectReason::MathOverflow);
    };
    let Some(collateral_usd_256) = product.checked_div(&scale_denom) else {
        return rejected_verdict(BorrowRejectReason::MathOverflow);
    };
    let Some(collateral_usd_u128) = collateral_usd_256.to_u128() else {
        return rejected_verdict(BorrowRejectReason::MathOverflow);
    };
    let Ok(collateral_usd_1e7) = i128::try_from(collateral_usd_u128) else {
        return rejected_verdict(BorrowRejectReason::MathOverflow);
    };

    let ltv_256 = U256::from_u128(env, COLLATERAL_FACTOR_BPS);
    let bps_256 = U256::from_u128(env, BPS_SCALE);
    let Some(ltv_num) = collateral_usd_256.checked_mul(&ltv_256) else {
        return rejected_verdict(BorrowRejectReason::MathOverflow);
    };
    let Some(max_borrow_256) = ltv_num.checked_div(&bps_256) else {
        return rejected_verdict(BorrowRejectReason::MathOverflow);
    };
    let Some(max_borrow_u128) = max_borrow_256.to_u128() else {
        return rejected_verdict(BorrowRejectReason::MathOverflow);
    };
    let Ok(max_borrow_usd_1e7) = i128::try_from(max_borrow_u128) else {
        return rejected_verdict(BorrowRejectReason::MathOverflow);
    };

    let approved = borrow_usd_1e7 <= max_borrow_usd_1e7;
    BorrowVerdict {
        approved,
        reject_reason: if approved {
            BorrowRejectReason::None
        } else {
            BorrowRejectReason::InsufficientCollateral
        },
        oracle_price: pd.price,
        oracle_decimals: decimals,
        price_timestamp: pd.timestamp,
        collateral_usd_1e7,
        max_borrow_usd_1e7,
    }
}

#[contract]
pub struct TripbarBlendProbe;

#[contractimpl]
impl TripbarBlendProbe {
    /// Evaluates a Blend-v2.1-style collateralized borrow using dynamic `oracle.decimals()` + floor math.
    pub fn simulate_borrow(
        env: Env,
        oracle: Address,
        asset: Asset,
        collateral_amount: i128,
        borrow_usd_1e7: i128,
    ) -> BorrowVerdict {
        evaluate_borrow(&env, &oracle, &asset, collateral_amount, borrow_usd_1e7)
    }

    /// Compares an unprotected oracle vs `TripbarOracle` side-by-side without panicking.
    pub fn probe_comparison(
        env: Env,
        unprotected_oracle: Address,
        tripbar_oracle: Address,
        asset: Asset,
        collateral_amount: i128,
        borrow_usd_1e7: i128,
    ) -> ComparisonVerdict {
        let unprotected = evaluate_borrow(
            &env,
            &unprotected_oracle,
            &asset,
            collateral_amount,
            borrow_usd_1e7,
        );
        let tripbar = evaluate_borrow(
            &env,
            &tripbar_oracle,
            &asset,
            collateral_amount,
            borrow_usd_1e7,
        );
        let spread_bps = calc_spread_bps_from_verdicts(&env, &unprotected, &tripbar);

        ProbeCompared {
            asset,
            unprotected_approved: unprotected.approved,
            tripbar_approved: tripbar.approved,
            spread_bps,
        }
        .publish(&env);

        ComparisonVerdict {
            unprotected,
            tripbar,
            spread_bps,
        }
    }

    /// Executes the full YieldBlox-pattern replay in 1 atomic Testnet transaction:
    /// (1) pushes sandbox spike into `chaos_feed`, (2) invokes `tripbar_oracle.check_and_trip`,
    /// (3) runs side-by-side borrow comparison.
    #[allow(clippy::too_many_arguments)]
    pub fn execute_sandbox_replay(
        env: Env,
        caller: Address,
        chaos_feed: Address,
        tripbar_oracle: Address,
        asset: Asset,
        spike_price_1e14: i128,
        spike_ts: u64,
        collateral_amount: i128,
        borrow_usd_1e7: i128,
    ) -> Result<ReplayVerdict, ProbeError> {
        caller.require_auth();
        if spike_price_1e14 <= 0 || collateral_amount <= 0 || borrow_usd_1e7 <= 0 {
            return Err(ProbeError::InvalidInput);
        }

        let chaos_client = ChaosFeedClient::new(&env, &chaos_feed);
        let Ok(Ok(true)) = chaos_client.try_is_authorized(&caller) else {
            return Err(ProbeError::UnauthorizedCaller);
        };

        let self_addr = env.current_contract_address();
        if chaos_client
            .try_set_sandbox_price(&self_addr, &asset, &spike_price_1e14, &spike_ts)
            .is_err()
        {
            return Err(ProbeError::ChaosFeedFailed);
        }

        let oracle_client = OracleBreakerClient::new(&env, &tripbar_oracle);
        let Ok(Ok(circuit)) = oracle_client.try_check_and_trip(&asset) else {
            return Err(ProbeError::OracleCallFailed);
        };

        let unprotected =
            evaluate_borrow(&env, &chaos_feed, &asset, collateral_amount, borrow_usd_1e7);
        let tripbar = evaluate_borrow(
            &env,
            &tripbar_oracle,
            &asset,
            collateral_amount,
            borrow_usd_1e7,
        );

        ProbeCompared {
            asset,
            unprotected_approved: unprotected.approved,
            tripbar_approved: tripbar.approved,
            spread_bps: circuit.observed_spread_bps,
        }
        .publish(&env);

        Ok(ReplayVerdict {
            unprotected,
            tripbar,
            circuit,
        })
    }

    /// Restores `chaos_feed` to a healed live price and resets `tripbar_oracle` atomically.
    /// Reverts all writes atomically if `guardian` is unauthorized on `chaos_feed` or `tripbar_oracle`
    /// refuses the reset (`FeedsStillDiverging`).
    pub fn execute_sandbox_reset(
        env: Env,
        guardian: Address,
        chaos_feed: Address,
        tripbar_oracle: Address,
        asset: Asset,
        heal_price_1e14: i128,
        heal_ts: u64,
    ) -> Result<CircuitState, ProbeError> {
        guardian.require_auth();
        if heal_price_1e14 <= 0 {
            return Err(ProbeError::InvalidInput);
        }

        let chaos_client = ChaosFeedClient::new(&env, &chaos_feed);
        let Ok(Ok(true)) = chaos_client.try_is_authorized(&guardian) else {
            return Err(ProbeError::UnauthorizedCaller);
        };

        let self_addr = env.current_contract_address();
        if chaos_client
            .try_set_sandbox_price(&self_addr, &asset, &heal_price_1e14, &heal_ts)
            .is_err()
        {
            return Err(ProbeError::ChaosFeedFailed);
        }

        let oracle_client = OracleBreakerClient::new(&env, &tripbar_oracle);
        let Ok(Ok(circuit)) = oracle_client.try_reset_circuit(&asset) else {
            return Err(ProbeError::ResetRejected);
        };

        Ok(circuit)
    }
}
