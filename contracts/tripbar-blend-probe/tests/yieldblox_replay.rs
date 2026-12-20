use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, Events as _, Ledger as _},
    Address, Env, Event as _, Symbol, Vec,
};
use tripbar_blend_probe::{
    BorrowRejectReason, ProbeCompared, ProbeError, ReplayVerdict, TripReason, TripbarBlendProbe,
    TripbarBlendProbeClient,
};
use tripbar_chaos_feed::{SandboxPriceUpdated, TripbarChaosFeed, TripbarChaosFeedClient};
use tripbar_oracle::types::{
    AssetPolicy, CircuitTripped, FailMode, FeedSource, TripReason as OracleTripReason,
};
use tripbar_oracle::{TripbarOracle, TripbarOracleClient};
use tripbar_sep40::{Asset, PriceData, PriceFeedClient, PriceFeedTrait};

#[contracttype]
#[derive(Clone)]
enum BaselineKey {
    Price(Asset),
}

#[contract]
pub struct LiveBaselineFeed;

#[contractimpl]
impl LiveBaselineFeed {
    pub fn set_price(env: Env, asset: Asset, price: i128, timestamp: u64) {
        env.storage()
            .persistent()
            .set(&BaselineKey::Price(asset), &PriceData { price, timestamp });
    }
}

#[contractimpl]
impl PriceFeedTrait for LiveBaselineFeed {
    fn base(env: Env) -> Asset {
        Asset::Other(Symbol::new(&env, "USD"))
    }

    fn assets(env: Env) -> Vec<Asset> {
        Vec::new(&env)
    }

    fn decimals(_env: Env) -> u32 {
        14
    }

    fn resolution(_env: Env) -> u32 {
        300
    }

    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let reading: PriceData = env.storage().persistent().get(&BaselineKey::Price(asset))?;
        if reading.timestamp == timestamp {
            Some(reading)
        } else {
            None
        }
    }

    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        if records == 0 {
            return None;
        }
        let reading: PriceData = env.storage().persistent().get(&BaselineKey::Price(asset))?;
        let mut out = Vec::new(&env);
        out.push_back(reading);
        Some(out)
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().persistent().get(&BaselineKey::Price(asset))
    }
}

#[test]
fn yieldblox_atomic_replay_stops_100x_spike_and_resets_cleanly() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_sequence_number(1_000);
    env.ledger().set_timestamp(1_700_000_000);

    let admin = Address::generate(&env);
    let guardian = Address::generate(&env);
    let usd = Asset::Other(Symbol::new(&env, "USD"));
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));

    let baseline_id = env.register(LiveBaselineFeed, ());
    let chaos_id = env.register(TripbarChaosFeed, ());
    let oracle_id = env.register(TripbarOracle, ());
    let probe_id = env.register(TripbarBlendProbe, ());

    let baseline = LiveBaselineFeedClient::new(&env, &baseline_id);
    let chaos = TripbarChaosFeedClient::new(&env, &chaos_id);
    let oracle = TripbarOracleClient::new(&env, &oracle_id);
    let probe = TripbarBlendProbeClient::new(&env, &probe_id);

    chaos.init(&admin, &usd);
    chaos.authorize_caller(&probe_id);
    chaos.authorize_caller(&guardian);

    oracle.init(&admin, &guardian, &usd);

    // Pair untouched baseline feed ($1.05) + Testnet TripbarChaosFeed ($1.05)
    baseline.set_price(&eurc, &105_000_000_000_000, &1_700_000_000);
    chaos.set_sandbox_price(&admin, &eurc, &105_000_000_000_000, &1_700_000_000);

    let mut feeds = Vec::new(&env);
    feeds.push_back(FeedSource {
        contract: baseline_id.clone(),
        feed_asset: eurc.clone(),
    });
    feeds.push_back(FeedSource {
        contract: chaos_id.clone(),
        feed_asset: eurc.clone(),
    });

    oracle.register_asset(
        &eurc,
        &AssetPolicy {
            feeds,
            min_quorum: 2,
            max_staleness_secs: 900,
            max_clamp_age_secs: 3600,
            max_deviation_bps: 250,
            max_step_bps: 500,
            fail_mode: FailMode::HaltReturnNone,
            enabled: true,
        },
    );

    let initial_cp = oracle.record_checkpoint(&eurc);
    assert!(!initial_cp.circuit.is_tripped);

    // Healthy baseline: 1,000 EURC collateral -> $1,050 collateral -> $500 borrow approved on both
    let collateral = 10_000_000_000_i128;
    let healthy_borrow = 5_000_000_000_i128;
    let base_cmp =
        probe.probe_comparison(&chaos_id, &oracle_id, &eurc, &collateral, &healthy_borrow);
    assert!(base_cmp.unprotected.approved);
    assert!(base_cmp.tripbar.approved);

    // Oversized $50,000 borrow is rejected before manipulation
    let attack_borrow = 500_000_000_000_i128;
    let pre_attack =
        probe.probe_comparison(&chaos_id, &oracle_id, &eurc, &collateral, &attack_borrow);
    assert!(!pre_attack.unprotected.approved);
    assert!(!pre_attack.tripbar.approved);

    // 1) Atomic YieldBlox-pattern 100x spike ($1.05 -> $100.00) in 1 single transaction
    let replay: ReplayVerdict = probe.execute_sandbox_replay(
        &guardian,
        &chaos_id,
        &oracle_id,
        &eurc,
        &10_000_000_000_000_000,
        &1_700_000_000,
        &collateral,
        &attack_borrow,
    );
    assert!(replay.unprotected.approved);
    assert!(!replay.tripbar.approved);
    assert_eq!(
        replay.tripbar.reject_reason,
        BorrowRejectReason::OracleReturnedNone
    );
    assert!(replay.circuit.is_tripped);
    assert_eq!(replay.circuit.reason, TripReason::CrossSourceSpread);
    assert!(replay.circuit.observed_spread_bps > 250);

    let expected_chaos_event = SandboxPriceUpdated {
        asset: eurc.clone(),
        caller: probe_id.clone(),
        price: 10_000_000_000_000_000,
        timestamp: 1_700_000_000,
    };
    let expected_trip_event = CircuitTripped {
        asset: eurc.clone(),
        reason: OracleTripReason::CrossSourceSpread,
        observed_spread_bps: replay.circuit.observed_spread_bps,
        ledger: 1_000,
        timestamp: 1_700_000_000,
    };
    let expected_probe_event = ProbeCompared {
        asset: eurc.clone(),
        unprotected_approved: true,
        tripbar_approved: false,
        spread_bps: replay.circuit.observed_spread_bps,
    };
    assert_eq!(
        env.events().all(),
        std::vec![
            expected_chaos_event.to_xdr(&env, &chaos_id),
            expected_trip_event.to_xdr(&env, &oracle_id),
            expected_probe_event.to_xdr(&env, &probe_id),
        ]
    );

    let status_after_trip = oracle.get_status(&eurc);
    assert!(status_after_trip.circuit.is_tripped);

    // 2) Adversarial: unlisted attacker cannot trigger replay or overwrite chaos feed via FakeOracle reset
    let attacker = Address::generate(&env);
    assert_eq!(
        probe.try_execute_sandbox_replay(
            &attacker,
            &chaos_id,
            &oracle_id,
            &eurc,
            &20_000_000_000_000_000,
            &1_700_000_010,
            &collateral,
            &attack_borrow,
        ),
        Err(Ok(ProbeError::UnauthorizedCaller))
    );
    assert_eq!(
        probe.try_execute_sandbox_reset(
            &attacker,
            &chaos_id,
            &oracle_id,
            &eurc,
            &105_000_000_000_000,
            &1_700_000_010,
        ),
        Err(Ok(ProbeError::UnauthorizedCaller))
    );

    // 3) Adversarial: attempting atomic reset with still-divergent heal price ($50.00) fails cleanly
    //    and rolls back chaos_feed write atomically
    env.ledger().set_timestamp(1_700_000_020);
    baseline.set_price(&eurc, &105_000_000_000_000, &1_700_000_020);
    assert_eq!(
        probe.try_execute_sandbox_reset(
            &guardian,
            &chaos_id,
            &oracle_id,
            &eurc,
            &5_000_000_000_000_000,
            &1_700_000_020,
        ),
        Err(Ok(ProbeError::ResetRejected))
    );
    assert!(oracle.get_status(&eurc).circuit.is_tripped);
    let chaos_sep40 = PriceFeedClient::new(&env, &chaos_id);
    assert_eq!(
        chaos_sep40.lastprice(&eurc).unwrap().price,
        10_000_000_000_000_000
    );

    // 4) Clean atomic reset restoring EURC to $1.05 heals and unlocks TripbarOracle
    env.ledger().set_sequence_number(1_010);
    env.ledger().set_timestamp(1_700_000_050);
    baseline.set_price(&eurc, &105_000_000_000_000, &1_700_000_050);
    let healed = probe.execute_sandbox_reset(
        &guardian,
        &chaos_id,
        &oracle_id,
        &eurc,
        &105_000_000_000_000,
        &1_700_000_050,
    );
    assert!(!healed.is_tripped);
    assert_eq!(healed.reason, TripReason::None);

    let oracle_sep40 = PriceFeedClient::new(&env, &oracle_id);
    assert_eq!(
        oracle_sep40.lastprice(&eurc),
        Some(PriceData {
            price: 105_000_000_000_000,
            timestamp: 1_700_000_050,
        })
    );
}
