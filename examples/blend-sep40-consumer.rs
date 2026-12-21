//! Reference Soroban Protocol 30 consumer snippet (Blend v2.1 / lending pool drop-in).
//!
//! TripbarOracle implements the standard SEP-40 `PriceFeedClient` interface, so a
//! lending pool swaps only the oracle contract address—no borrow math changes required.
//!
//! Live Stellar Testnet TripbarOracle:
//!   CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU
//! Pinned Testnet WASM hash:
//!   ee6c7dc2b74f96e87a3ebb090ccf2e51c02cfd3a7eb1cbaa41f0fd4b2bf7e177

#![no_std]

use soroban_sdk::{contracterror, symbol_short, Address, Env};
use tripbar_sep40::{Asset, PriceData, PriceFeedClient};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PoolError {
    /// Fail-closed halt: TripbarOracle returned `None` (tripped, stale, or insufficient quorum).
    OracleCircuitHalted = 1,
    /// Defensive guard against non-positive prices.
    InvalidOraclePrice = 2,
}

/// Drop-in SEP-40 collateral valuation read.
///
/// Replace `oracle_id` with your own deployed TripbarOracle instance (or the shared
/// Testnet instance above). When `HaltReturnNone` trips, `lastprice()` returns `None`
/// and the borrow transaction aborts before any funds leave the pool.
pub fn read_safe_collateral_price(
    env: &Env,
    tripbar_oracle_id: &Address,
    asset: &Asset,
) -> Result<PriceData, PoolError> {
    let client = PriceFeedClient::new(env, tripbar_oracle_id);
    let price_data = client
        .lastprice(asset)
        .ok_or(PoolError::OracleCircuitHalted)?;

    if price_data.price <= 0 {
        return Err(PoolError::InvalidOraclePrice);
    }

    Ok(price_data)
}

/// Example helper for querying the Testnet `EURC` pair guarded by TripbarOracle.
pub fn read_eurc_price(env: &Env, tripbar_oracle_id: &Address) -> Result<i128, PoolError> {
    let eurc = Asset::Other(symbol_short!("EURC"));
    Ok(read_safe_collateral_price(env, tripbar_oracle_id, &eurc)?.price)
}
