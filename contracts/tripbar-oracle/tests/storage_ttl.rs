use soroban_sdk::{
    contract, contractimpl,
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, Ledger as _,
    },
    Address, Env, Symbol, Vec,
};
use tripbar_oracle::types::{
    append_history_bounded, bump_all_asset_ttls, AssetPolicy, CircuitState, DataKey, FailMode,
    FeedSource, SafeCheckpoint, TripReason, INSTANCE_BUMP_AMOUNT, INSTANCE_BUMP_THRESHOLD,
    MAX_HISTORY_RECORDS, PERSISTENT_BUMP_AMOUNT, PERSISTENT_BUMP_THRESHOLD,
};
use tripbar_sep40::Asset;

#[contract]
pub struct StorageProbe;

#[contractimpl]
impl StorageProbe {
    pub fn noop(_env: Env) {}
}

#[test]
fn ttl_constants_and_history_cap_match_architecture() {
    assert_eq!(INSTANCE_BUMP_THRESHOLD, 17_280);
    assert_eq!(INSTANCE_BUMP_AMOUNT, 518_400);
    assert_eq!(PERSISTENT_BUMP_THRESHOLD, 17_280);
    assert_eq!(PERSISTENT_BUMP_AMOUNT, 518_400);
    assert_eq!(MAX_HISTORY_RECORDS, 32);
}

#[test]
fn bump_all_asset_ttls_extends_instance_and_all_existing_persistent_keys() {
    let env = Env::default();
    env.ledger().set_sequence_number(100);
    let contract_id = env.register(StorageProbe, ());
    let admin = Address::generate(&env);
    let guardian = Address::generate(&env);
    let feed_a = Address::generate(&env);
    let feed_b = Address::generate(&env);
    let asset = Asset::Other(Symbol::new(&env, "EURC"));

    env.as_contract(&contract_id, || {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Guardian, &guardian);
        env.storage()
            .instance()
            .set(&DataKey::BaseAsset, &Asset::Other(Symbol::new(&env, "USD")));
        let mut reg = Vec::new(&env);
        reg.push_back(asset.clone());
        env.storage()
            .instance()
            .set(&DataKey::RegisteredAssets, &reg);

        let mut feeds = Vec::new(&env);
        feeds.push_back(FeedSource {
            contract: feed_a.clone(),
            feed_asset: asset.clone(),
        });
        feeds.push_back(FeedSource {
            contract: feed_b.clone(),
            feed_asset: Asset::Stellar(Address::generate(&env)),
        });

        let policy = AssetPolicy {
            feeds,
            min_quorum: 2,
            max_staleness_secs: 900,
            max_clamp_age_secs: 3600,
            max_deviation_bps: 250,
            max_step_bps: 500,
            fail_mode: FailMode::HaltReturnNone,
            enabled: true,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Policy(asset.clone()), &policy);
        env.storage()
            .persistent()
            .set(&DataKey::Circuit(asset.clone()), &CircuitState::clean());
        env.storage().persistent().set(
            &DataKey::Checkpoint(asset.clone()),
            &SafeCheckpoint {
                price: 105_000_000_000_000,
                timestamp: 1_700_000_000,
                ledger: 100,
            },
        );
        append_history_bounded(
            &env,
            &asset,
            SafeCheckpoint {
                price: 105_000_000_000_000,
                timestamp: 1_700_000_000,
                ledger: 100,
            },
        );
        bump_all_asset_ttls(&env, &asset);

        assert!(env.storage().instance().get_ttl() >= 518_400);
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::Policy(asset.clone()))
                >= 518_400
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::Circuit(asset.clone()))
                >= 518_400
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::Checkpoint(asset.clone()))
                >= 518_400
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::History(asset.clone()))
                >= 518_400
        );
    });

    // Advance by 17_000 ledgers and bump again: every entry remains > 500_000 ledgers
    env.ledger().set_sequence_number(17_100);
    env.as_contract(&contract_id, || {
        bump_all_asset_ttls(&env, &asset);
        assert!(env.storage().instance().get_ttl() > 500_000);
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::Policy(asset.clone()))
                > 500_000
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::Circuit(asset.clone()))
                > 500_000
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::Checkpoint(asset.clone()))
                > 500_000
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::History(asset.clone()))
                > 500_000
        );
    });

    // Advance so remaining TTL drops below threshold (17_280), then bump back up to 518_400
    env.ledger().set_sequence_number(519_100);
    env.as_contract(&contract_id, || {
        bump_all_asset_ttls(&env, &asset);
        assert!(env.storage().instance().get_ttl() >= 518_400);
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::Policy(asset.clone()))
                >= 518_400
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::Circuit(asset.clone()))
                >= 518_400
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::Checkpoint(asset.clone()))
                >= 518_400
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::History(asset.clone()))
                >= 518_400
        );
    });
}

#[test]
fn bump_all_asset_ttls_skips_missing_checkpoint_and_history_without_panicking() {
    let env = Env::default();
    let contract_id = env.register(StorageProbe, ());
    let asset = Asset::Stellar(Address::generate(&env));

    env.as_contract(&contract_id, || {
        env.storage().persistent().set(
            &DataKey::Circuit(asset.clone()),
            &CircuitState {
                is_tripped: false,
                reason: TripReason::None,
                observed_spread_bps: 0,
                tripped_at_ledger: 0,
                tripped_at_ts: 0,
            },
        );
        bump_all_asset_ttls(&env, &asset);
        assert!(env
            .storage()
            .persistent()
            .has(&DataKey::Circuit(asset.clone())));
        assert!(!env
            .storage()
            .persistent()
            .has(&DataKey::Checkpoint(asset.clone())));
        assert!(!env
            .storage()
            .persistent()
            .has(&DataKey::History(asset.clone())));
    });
}

#[test]
fn history_ring_buffer_caps_at_32_newest_first() {
    let env = Env::default();
    let contract_id = env.register(StorageProbe, ());
    let asset = Asset::Other(Symbol::new(&env, "XLM"));

    env.as_contract(&contract_id, || {
        for i in 1u64..=40u64 {
            let cp = SafeCheckpoint {
                price: 10_000_000_000_000 + (i as i128),
                timestamp: 1_700_000_000 + i,
                ledger: 100 + (i as u32),
            };
            append_history_bounded(&env, &asset, cp);
        }

        let stored: Vec<SafeCheckpoint> = env
            .storage()
            .persistent()
            .get(&DataKey::History(asset.clone()))
            .expect("history must exist");
        assert_eq!(stored.len(), 32);
        // Newest-first: 40 at index 0, 9 at index 31
        assert_eq!(stored.get(0).unwrap().timestamp, 1_700_000_040);
        assert_eq!(stored.get(31).unwrap().timestamp, 1_700_000_009);
    });
}
