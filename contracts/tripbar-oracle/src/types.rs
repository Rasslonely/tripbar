use soroban_sdk::{contracterror, contractevent, contracttype, Address, Env, Vec};
use tripbar_sep40::Asset;

pub const INSTANCE_BUMP_THRESHOLD: u32 = 17_280;
pub const INSTANCE_BUMP_AMOUNT: u32 = 518_400;
pub const PERSISTENT_BUMP_THRESHOLD: u32 = 17_280;
pub const PERSISTENT_BUMP_AMOUNT: u32 = 518_400;
pub const MAX_HISTORY_RECORDS: u32 = 32;
pub const MAX_FEEDS_PER_ASSET: u32 = 16;
pub const CANONICAL_DECIMALS: u32 = 14;
pub const ORACLE_RESOLUTION_SECS: u32 = 300;

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum FailMode {
    HaltReturnNone = 0,
    ClampToLastSafeTWAP = 1,
}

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

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeedSource {
    pub contract: Address,
    pub feed_asset: Asset,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CircuitState {
    pub is_tripped: bool,
    pub reason: TripReason,
    pub observed_spread_bps: u32,
    pub tripped_at_ledger: u32,
    pub tripped_at_ts: u64,
}

impl CircuitState {
    pub fn clean() -> Self {
        Self {
            is_tripped: false,
            reason: TripReason::None,
            observed_spread_bps: 0,
            tripped_at_ledger: 0,
            tripped_at_ts: 0,
        }
    }
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetPolicy {
    pub feeds: Vec<FeedSource>,
    pub min_quorum: u32,
    pub max_staleness_secs: u64,
    pub max_clamp_age_secs: u64,
    pub max_deviation_bps: u32,
    pub max_step_bps: u32,
    pub fail_mode: FailMode,
    pub enabled: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SafeCheckpoint {
    pub price: i128,
    pub timestamp: u64,
    pub ledger: u32,
}

/// Optional checkpoint wrapper used inside `#[contracttype]` structs.
/// In `soroban-sdk 30.0.0`, `stellar-xdr`'s `From<&Option<T>> for ScVal` requires `T: Into<ScVal>`,
/// whereas `#[contracttype]` derives `TryFrom<T> for ScVal`; a tagged enum avoids that bound.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum MaybeCheckpoint {
    None,
    Some(SafeCheckpoint),
}

impl MaybeCheckpoint {
    pub fn from_option(opt: Option<SafeCheckpoint>) -> Self {
        match opt {
            Option::Some(cp) => Self::Some(cp),
            Option::None => Self::None,
        }
    }

    pub fn into_option(self) -> Option<SafeCheckpoint> {
        match self {
            Self::Some(cp) => Option::Some(cp),
            Self::None => Option::None,
        }
    }

    pub fn is_some(&self) -> bool {
        matches!(self, Self::Some(_))
    }

    pub fn is_none(&self) -> bool {
        matches!(self, Self::None)
    }
}

impl From<Option<SafeCheckpoint>> for MaybeCheckpoint {
    fn from(value: Option<SafeCheckpoint>) -> Self {
        Self::from_option(value)
    }
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CheckpointOutcome {
    pub checkpoint: MaybeCheckpoint,
    pub circuit: CircuitState,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OracleStatus {
    pub policy: AssetPolicy,
    pub circuit: CircuitState,
    pub last_checkpoint: MaybeCheckpoint,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    Guardian,
    BaseAsset,
    RegisteredAssets,
    Policy(Asset),
    Circuit(Asset),
    Checkpoint(Asset),
    History(Asset),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum OracleError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    AssetNotRegistered = 3,
    InvalidPolicy = 4,
    FeedsStillDiverging = 5,
    MathOverflow = 6,
    InvalidPrice = 7,
    InvalidDecimals = 8,
    EmptySlice = 9,
    AssetDisabled = 10,
}

#[contractevent(topics = ["tripbar", "tripped"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CircuitTripped {
    #[topic]
    pub asset: Asset,
    pub reason: TripReason,
    pub observed_spread_bps: u32,
    pub ledger: u32,
    pub timestamp: u64,
}

#[contractevent(topics = ["tripbar", "reset"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CircuitReset {
    #[topic]
    pub asset: Asset,
    pub guardian: Address,
    pub ledger: u32,
    pub timestamp: u64,
}

#[contractevent(topics = ["tripbar", "chkpt"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CheckpointRecorded {
    #[topic]
    pub asset: Asset,
    pub price: i128,
    pub ledger: u32,
    pub timestamp: u64,
}

/// Extends instance storage TTL on mutating entrypoints.
pub fn bump_instance_ttl(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_BUMP_THRESHOLD, INSTANCE_BUMP_AMOUNT);
}

/// Extends instance storage TTL and all existing per-asset persistent entries without failing on absent keys.
pub fn bump_all_asset_ttls(env: &Env, asset: &Asset) {
    bump_instance_ttl(env);
    let keys = [
        DataKey::Policy(asset.clone()),
        DataKey::Circuit(asset.clone()),
        DataKey::Checkpoint(asset.clone()),
        DataKey::History(asset.clone()),
    ];
    let persistent = env.storage().persistent();
    for key in keys {
        if persistent.has(&key) {
            persistent.extend_ttl(&key, PERSISTENT_BUMP_THRESHOLD, PERSISTENT_BUMP_AMOUNT);
        }
    }
}

/// Appends a checkpoint to `History(asset)` (newest-first) and bounds the ring buffer at `MAX_HISTORY_RECORDS` (32).
pub fn append_history_bounded(
    env: &Env,
    asset: &Asset,
    checkpoint: SafeCheckpoint,
) -> Vec<SafeCheckpoint> {
    let key = DataKey::History(asset.clone());
    let mut history: Vec<SafeCheckpoint> = env
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| Vec::new(env));
    history.push_front(checkpoint);
    while history.len() > MAX_HISTORY_RECORDS {
        history.pop_back();
    }
    env.storage().persistent().set(&key, &history);
    history
}
