#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, Env, Vec,
};
use tripbar_sep40::{Asset, PriceData, PriceFeedTrait};

pub const INSTANCE_BUMP_THRESHOLD: u32 = 17_280;
pub const INSTANCE_BUMP_AMOUNT: u32 = 518_400;
pub const PERSISTENT_BUMP_THRESHOLD: u32 = 17_280;
pub const PERSISTENT_BUMP_AMOUNT: u32 = 518_400;
pub const CHAOS_DECIMALS: u32 = 14;
pub const CHAOS_RESOLUTION_SECS: u32 = 60;
pub const MAX_HISTORY_RECORDS: u32 = 32;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    BaseAsset,
    Assets,
    AuthorizedCaller(Address),
    LatestPrice(Asset),
    History(Asset),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum ChaosError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    UnauthorizedCaller = 3,
    InvalidPrice = 4,
}

#[contractevent(topics = ["chaos", "price"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SandboxPriceUpdated {
    #[topic]
    pub asset: Asset,
    pub caller: Address,
    pub price: i128,
    pub timestamp: u64,
}

#[contractevent(topics = ["chaos", "auth"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CallerAuthorized {
    #[topic]
    pub caller: Address,
}

fn require_admin(env: &Env) -> Result<Address, ChaosError> {
    let admin: Address = env
        .storage()
        .instance()
        .get(&DataKey::Admin)
        .ok_or(ChaosError::NotInitialized)?;
    admin.require_auth();
    Ok(admin)
}

fn bump_instance_ttl(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_BUMP_THRESHOLD, INSTANCE_BUMP_AMOUNT);
}

fn bump_sandbox_ttls(env: &Env, caller: &Address, asset: &Asset) {
    bump_instance_ttl(env);
    let persistent = env.storage().persistent();
    let caller_key = DataKey::AuthorizedCaller(caller.clone());
    if persistent.has(&caller_key) {
        persistent.extend_ttl(
            &caller_key,
            PERSISTENT_BUMP_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );
    }
    let latest_key = DataKey::LatestPrice(asset.clone());
    if persistent.has(&latest_key) {
        persistent.extend_ttl(
            &latest_key,
            PERSISTENT_BUMP_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );
    }
    let history_key = DataKey::History(asset.clone());
    if persistent.has(&history_key) {
        persistent.extend_ttl(
            &history_key,
            PERSISTENT_BUMP_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );
    }
}

#[contract]
pub struct TripbarChaosFeed;

#[contractimpl]
impl TripbarChaosFeed {
    /// One-time initializer binding sandbox admin (auto-authorized) and quote base asset.
    pub fn init(env: Env, admin: Address, base: Asset) -> Result<(), ChaosError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(ChaosError::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::BaseAsset, &base);
        let empty: Vec<Asset> = Vec::new(&env);
        env.storage().instance().set(&DataKey::Assets, &empty);
        let admin_key = DataKey::AuthorizedCaller(admin);
        env.storage().persistent().set(&admin_key, &true);
        env.storage().persistent().extend_ttl(
            &admin_key,
            PERSISTENT_BUMP_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );
        bump_instance_ttl(&env);
        Ok(())
    }

    /// Grants sandbox price-push permission to `caller` (e.g. `TripbarBlendProbe` or `CHAOS_ADMIN`).
    pub fn authorize_caller(env: Env, caller: Address) -> Result<(), ChaosError> {
        require_admin(&env)?;
        let caller_key = DataKey::AuthorizedCaller(caller.clone());
        env.storage().persistent().set(&caller_key, &true);
        env.storage().persistent().extend_ttl(
            &caller_key,
            PERSISTENT_BUMP_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );
        bump_instance_ttl(&env);
        CallerAuthorized { caller }.publish(&env);
        Ok(())
    }

    /// Revokes sandbox price-push permission for `caller`.
    pub fn revoke_caller(env: Env, caller: Address) -> Result<(), ChaosError> {
        require_admin(&env)?;
        let caller_key = DataKey::AuthorizedCaller(caller);
        env.storage().persistent().remove(&caller_key);
        bump_instance_ttl(&env);
        Ok(())
    }

    /// Read-only allowlist check used by composite proof contracts (`TripbarBlendProbe`).
    pub fn is_authorized(env: Env, caller: Address) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::AuthorizedCaller(caller))
            .unwrap_or(false)
    }

    /// Mutates the Testnet sandbox feed price for `asset` (`caller.require_auth()` + allowlist).
    pub fn set_sandbox_price(
        env: Env,
        caller: Address,
        asset: Asset,
        price: i128,
        timestamp: u64,
    ) -> Result<PriceData, ChaosError> {
        if !env.storage().instance().has(&DataKey::Admin) {
            return Err(ChaosError::NotInitialized);
        }
        caller.require_auth();
        let allowed: bool = env
            .storage()
            .persistent()
            .get(&DataKey::AuthorizedCaller(caller.clone()))
            .unwrap_or(false);
        if !allowed {
            return Err(ChaosError::UnauthorizedCaller);
        }
        if price <= 0 {
            return Err(ChaosError::InvalidPrice);
        }

        let reading = PriceData { price, timestamp };
        let latest_key = DataKey::LatestPrice(asset.clone());
        let history_key = DataKey::History(asset.clone());

        env.storage().persistent().set(&latest_key, &reading);
        let mut history: Vec<PriceData> = env
            .storage()
            .persistent()
            .get(&history_key)
            .unwrap_or_else(|| Vec::new(&env));
        history.push_front(reading.clone());
        while history.len() > MAX_HISTORY_RECORDS {
            history.pop_back();
        }
        env.storage().persistent().set(&history_key, &history);

        let mut assets: Vec<Asset> = env
            .storage()
            .instance()
            .get(&DataKey::Assets)
            .unwrap_or_else(|| Vec::new(&env));
        if !assets.iter().any(|existing| existing == asset) {
            assets.push_back(asset.clone());
            env.storage().instance().set(&DataKey::Assets, &assets);
        }

        bump_sandbox_ttls(&env, &caller, &asset);
        SandboxPriceUpdated {
            asset,
            caller,
            price,
            timestamp,
        }
        .publish(&env);

        Ok(reading)
    }
}

#[contractimpl]
impl PriceFeedTrait for TripbarChaosFeed {
    fn base(env: Env) -> Asset {
        env.storage()
            .instance()
            .get(&DataKey::BaseAsset)
            .expect("chaos feed not initialized")
    }

    fn assets(env: Env) -> Vec<Asset> {
        env.storage()
            .instance()
            .get(&DataKey::Assets)
            .unwrap_or_else(|| Vec::new(&env))
    }

    fn decimals(_env: Env) -> u32 {
        CHAOS_DECIMALS
    }

    fn resolution(_env: Env) -> u32 {
        CHAOS_RESOLUTION_SECS
    }

    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let history: Vec<PriceData> = env.storage().persistent().get(&DataKey::History(asset))?;
        history.iter().find(|entry| entry.timestamp == timestamp)
    }

    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        if records == 0 {
            return None;
        }
        let history: Vec<PriceData> = env.storage().persistent().get(&DataKey::History(asset))?;
        if history.is_empty() {
            return None;
        }
        let cap = core::cmp::min(records, MAX_HISTORY_RECORDS);
        let limit = core::cmp::min(cap, history.len());
        let mut out = Vec::new(&env);
        for idx in 0..limit {
            if let Some(entry) = history.get(idx) {
                out.push_back(entry);
            }
        }
        Some(out)
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().persistent().get(&DataKey::LatestPrice(asset))
    }
}
