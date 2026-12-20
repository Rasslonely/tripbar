use soroban_sdk::{Env, U256};

use crate::types::{OracleError, CANONICAL_DECIMALS, MAX_FEEDS_PER_ASSET};

const BPS_SCALE_U128: u128 = 10_000;
const MAX_STACK_FEEDS: usize = MAX_FEEDS_PER_ASSET as usize;

fn pow10_i128(exp: u32) -> Result<i128, OracleError> {
    10_i128.checked_pow(exp).ok_or(OracleError::MathOverflow)
}

/// Normalizes a strictly positive fixed-point oracle reading from `decimals` to `10^14`.
pub fn normalize_to_14_decimals(raw: i128, decimals: u32) -> Result<i128, OracleError> {
    if decimals > 36 {
        return Err(OracleError::InvalidDecimals);
    }
    if raw <= 0 {
        return Err(OracleError::InvalidPrice);
    }
    let normalized = if decimals <= CANONICAL_DECIMALS {
        let factor = pow10_i128(CANONICAL_DECIMALS - decimals)?;
        raw.checked_mul(factor).ok_or(OracleError::MathOverflow)?
    } else {
        let divisor = pow10_i128(decimals - CANONICAL_DECIMALS)?;
        raw / divisor
    };
    if normalized <= 0 {
        return Err(OracleError::InvalidPrice);
    }
    Ok(normalized)
}

/// Computes the overflow-safe midpoint `(a + b) / 2` for two strictly positive `i128` prices.
pub fn safe_midpoint_i128(a: i128, b: i128) -> Result<i128, OracleError> {
    if a <= 0 || b <= 0 {
        return Err(OracleError::InvalidPrice);
    }
    let (lo, hi) = if a <= b { (a, b) } else { (b, a) };
    // (hi - lo) never overflows when both lo and hi are positive.
    Ok(lo + (hi - lo) / 2)
}

/// Computes overflow-safe `(a + b) / 2` for two `u64` timestamps.
pub fn safe_midpoint_u64(a: u64, b: u64) -> u64 {
    let (lo, hi) = if a <= b { (a, b) } else { (b, a) };
    lo + (hi - lo) / 2
}

/// Aggregates `N >= 2` positive `i128` readings using midpoint (`N == 2`) or trimmed median (`N >= 3`,
/// dropping lowest and highest readings), returning `(aggregate_price, min_price, max_price)`.
pub fn aggregate_prices(prices: &[i128]) -> Result<(i128, i128, i128), OracleError> {
    let n = prices.len();
    if !(2..=MAX_STACK_FEEDS).contains(&n) {
        return Err(if n == 0 {
            OracleError::EmptySlice
        } else {
            OracleError::InvalidPolicy
        });
    }
    let mut buf = [0_i128; MAX_STACK_FEEDS];
    for (idx, &p) in prices.iter().enumerate() {
        if p <= 0 {
            return Err(OracleError::InvalidPrice);
        }
        buf[idx] = p;
    }

    // Insertion sort over small bounded slice (<= 16 feeds).
    for i in 1..n {
        let key = buf[i];
        let mut j = i;
        while j > 0 && buf[j - 1] > key {
            buf[j] = buf[j - 1];
            j -= 1;
        }
        buf[j] = key;
    }

    let min_p = buf[0];
    let max_p = buf[n - 1];
    let aggregate = if n == 2 {
        safe_midpoint_i128(buf[0], buf[1])?
    } else {
        // Trimmed slice excludes lowest (`buf[0]`) and highest (`buf[n - 1]`).
        let inner = &buf[1..(n - 1)];
        let m = inner.len();
        if m % 2 == 1 {
            inner[m / 2]
        } else {
            safe_midpoint_i128(inner[m / 2 - 1], inner[m / 2])?
        }
    };

    Ok((aggregate, min_p, max_p))
}

/// Computes median `u64` timestamp over a non-empty bounded slice (`<= MAX_FEEDS_PER_ASSET`).
pub fn median_timestamp(timestamps: &[u64]) -> Result<u64, OracleError> {
    let n = timestamps.len();
    if n == 0 {
        return Err(OracleError::EmptySlice);
    }
    if n > MAX_STACK_FEEDS {
        return Err(OracleError::InvalidPolicy);
    }
    let mut buf = [0_u64; MAX_STACK_FEEDS];
    for (idx, &ts) in timestamps.iter().enumerate() {
        buf[idx] = ts;
    }
    for i in 1..n {
        let key = buf[i];
        let mut j = i;
        while j > 0 && buf[j - 1] > key {
            buf[j] = buf[j - 1];
            j -= 1;
        }
        buf[j] = key;
    }
    if n % 2 == 1 {
        Ok(buf[n / 2])
    } else {
        Ok(safe_midpoint_u64(buf[n / 2 - 1], buf[n / 2]))
    }
}

fn ceil_bps_u256(env: &Env, delta: u128, denom: u128) -> Result<u32, OracleError> {
    if denom == 0 {
        return Err(OracleError::InvalidPrice);
    }
    if delta == 0 {
        return Ok(0);
    }
    let delta_256 = U256::from_u128(env, delta);
    let scale_256 = U256::from_u128(env, BPS_SCALE_U128);
    let denom_256 = U256::from_u128(env, denom);
    let denom_minus_one = U256::from_u128(env, denom - 1);

    let scaled = delta_256
        .checked_mul(&scale_256)
        .ok_or(OracleError::MathOverflow)?;
    let numerator = scaled
        .checked_add(&denom_minus_one)
        .ok_or(OracleError::MathOverflow)?;
    let quot = numerator
        .checked_div(&denom_256)
        .ok_or(OracleError::MathOverflow)?;
    let quot_u128 = quot.to_u128().ok_or(OracleError::MathOverflow)?;
    u32::try_from(quot_u128).map_err(|_| OracleError::MathOverflow)
}

/// Computes ceiling-rounded cross-source spread in basis points using `U256` intermediate math:
/// `ceil((max_p - min_p) * 10_000 / median_p)`.
pub fn calc_spread_bps(
    env: &Env,
    min_p: i128,
    max_p: i128,
    median_p: i128,
) -> Result<u32, OracleError> {
    if min_p <= 0 || max_p <= 0 || median_p <= 0 || max_p < min_p {
        return Err(OracleError::InvalidPrice);
    }
    if max_p == min_p {
        return Ok(0);
    }
    let delta = (max_p - min_p) as u128;
    let denom = median_p as u128;
    ceil_bps_u256(env, delta, denom)
}

/// Computes ceiling-rounded stepwise velocity jump in basis points using `U256` intermediate math:
/// `ceil(|curr_p - prev_p| * 10_000 / prev_p)`.
pub fn calc_step_bps(env: &Env, prev_p: i128, curr_p: i128) -> Result<u32, OracleError> {
    if prev_p <= 0 || curr_p <= 0 {
        return Err(OracleError::InvalidPrice);
    }
    if curr_p == prev_p {
        return Ok(0);
    }
    let delta = curr_p.abs_diff(prev_p);
    ceil_bps_u256(env, delta, prev_p as u128)
}

/// Returns `true` iff `reported_ts` is not future-dated (`<= ledger_ts`) and within `max_staleness_secs`.
pub fn is_fresh_timestamp(reported_ts: u64, ledger_ts: u64, max_staleness_secs: u64) -> bool {
    if reported_ts > ledger_ts {
        return false;
    }
    ledger_ts - reported_ts <= max_staleness_secs
}

/// Guardian-hardened non-floored timestamp clamp guaranteeing `effective_ts <= ledger_ts`.
pub fn clamp_ts(reported_ts: u64, ledger_ts: u64) -> u64 {
    core::cmp::min(reported_ts, ledger_ts)
}
