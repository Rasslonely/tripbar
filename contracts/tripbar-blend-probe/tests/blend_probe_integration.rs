use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Events as _, Ledger as _},
    Env, Event as _, Symbol, Vec,
};
use tripbar_blend_probe::{
    BorrowRejectReason, BorrowVerdict, ComparisonVerdict, ProbeCompared, TripbarBlendProbe,
    TripbarBlendProbeClient,
};
use tripbar_sep40::{Asset, PriceData, PriceFeedTrait};

#[contracttype]
#[derive(Clone)]
enum TestFeedKey {
    Decimals,
    Price(Asset),
}

#[contract]
pub struct DynamicDecimalsFeed;

#[contractimpl]
impl DynamicDecimalsFeed {
    pub fn init(env: Env, decimals: u32) {
        env.storage()
            .instance()
            .set(&TestFeedKey::Decimals, &decimals);
    }

    pub fn set_price(env: Env, asset: Asset, price: i128, timestamp: u64) {
        env.storage()
            .persistent()
            .set(&TestFeedKey::Price(asset), &PriceData { price, timestamp });
    }
}

#[contractimpl]
impl PriceFeedTrait for DynamicDecimalsFeed {
    fn base(env: Env) -> Asset {
        Asset::Other(Symbol::new(&env, "USD"))
    }

    fn assets(env: Env) -> Vec<Asset> {
        Vec::new(&env)
    }

    fn decimals(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&TestFeedKey::Decimals)
            .unwrap_or(14)
    }

    fn resolution(_env: Env) -> u32 {
        300
    }

    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let reading: PriceData = env.storage().persistent().get(&TestFeedKey::Price(asset))?;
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
        let reading: PriceData = env.storage().persistent().get(&TestFeedKey::Price(asset))?;
        let mut out = Vec::new(&env);
        out.push_back(reading);
        Some(out)
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().persistent().get(&TestFeedKey::Price(asset))
    }
}

#[contract]
pub struct HaltingFeed;

#[contractimpl]
impl PriceFeedTrait for HaltingFeed {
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

    fn price(_env: Env, _asset: Asset, _timestamp: u64) -> Option<PriceData> {
        None
    }

    fn prices(_env: Env, _asset: Asset, _records: u32) -> Option<Vec<PriceData>> {
        None
    }

    fn lastprice(_env: Env, _asset: Asset) -> Option<PriceData> {
        None
    }
}

#[contract]
pub struct TrappingProbeFeed;

#[contractimpl]
impl PriceFeedTrait for TrappingProbeFeed {
    fn base(env: Env) -> Asset {
        Asset::Other(Symbol::new(&env, "USD"))
    }

    fn assets(env: Env) -> Vec<Asset> {
        Vec::new(&env)
    }

    fn decimals(_env: Env) -> u32 {
        panic!("oracle halted")
    }

    fn resolution(_env: Env) -> u32 {
        300
    }

    fn price(_env: Env, _asset: Asset, _timestamp: u64) -> Option<PriceData> {
        panic!("oracle halted")
    }

    fn prices(_env: Env, _asset: Asset, _records: u32) -> Option<Vec<PriceData>> {
        panic!("oracle halted")
    }

    fn lastprice(_env: Env, _asset: Asset) -> Option<PriceData> {
        panic!("oracle halted")
    }
}

#[test]
fn simulate_borrow_normalizes_decimals_7_8_and_14_identically_with_floor_rounding() {
    let env = Env::default();
    env.ledger().set_timestamp(1_700_000_000);

    let probe_id = env.register(TripbarBlendProbe, ());
    let probe = TripbarBlendProbeClient::new(&env, &probe_id);
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));

    let f7_id = env.register(DynamicDecimalsFeed, ());
    let f8_id = env.register(DynamicDecimalsFeed, ());
    let f14_id = env.register(DynamicDecimalsFeed, ());
    DynamicDecimalsFeedClient::new(&env, &f7_id).init(&7);
    DynamicDecimalsFeedClient::new(&env, &f8_id).init(&8);
    DynamicDecimalsFeedClient::new(&env, &f14_id).init(&14);

    // All three represent $1.05 USD
    DynamicDecimalsFeedClient::new(&env, &f7_id).set_price(&eurc, &10_500_000, &1_700_000_000);
    DynamicDecimalsFeedClient::new(&env, &f8_id).set_price(&eurc, &105_000_000, &1_700_000_000);
    DynamicDecimalsFeedClient::new(&env, &f14_id).set_price(
        &eurc,
        &105_000_000_000_000,
        &1_700_000_000,
    );

    // 1_000 EURC collateral (10_000_000_000 in 7-decimal stroops) -> $1,050.00 USD -> $787.50 max borrow
    let collateral = 10_000_000_000_i128;
    let healthy_borrow = 7_875_000_000_i128; // exactly $787.50

    let v7: BorrowVerdict = probe.simulate_borrow(&f7_id, &eurc, &collateral, &healthy_borrow);
    let v8: BorrowVerdict = probe.simulate_borrow(&f8_id, &eurc, &collateral, &healthy_borrow);
    let v14: BorrowVerdict = probe.simulate_borrow(&f14_id, &eurc, &collateral, &healthy_borrow);

    assert!(v7.approved);
    assert!(v8.approved);
    assert!(v14.approved);
    assert_eq!(v7.oracle_decimals, 7);
    assert_eq!(v8.oracle_decimals, 8);
    assert_eq!(v14.oracle_decimals, 14);
    assert_eq!(v7.collateral_usd_1e7, v8.collateral_usd_1e7);
    assert_eq!(v8.collateral_usd_1e7, v14.collateral_usd_1e7);
    assert_eq!(v7.max_borrow_usd_1e7, v8.max_borrow_usd_1e7);
    assert_eq!(v8.max_borrow_usd_1e7, v14.max_borrow_usd_1e7);
    assert_eq!(v14.collateral_usd_1e7, 10_500_000_000);
    assert_eq!(v14.max_borrow_usd_1e7, 7_875_000_000);

    // Protocol-favoring floor rounding check: 1 stroop * 1.05e14 / 1e14 = 1 (not 2)
    let tiny = probe.simulate_borrow(&f14_id, &eurc, &1, &1);
    assert_eq!(tiny.collateral_usd_1e7, 1);
    assert_eq!(tiny.max_borrow_usd_1e7, 0);
    assert!(!tiny.approved);
    assert_eq!(
        tiny.reject_reason,
        BorrowRejectReason::InsufficientCollateral
    );
}

#[test]
fn simulate_borrow_rejects_none_trap_non_positive_stale_future_and_bad_inputs() {
    let env = Env::default();
    env.ledger().set_timestamp(1_700_000_000);

    let probe_id = env.register(TripbarBlendProbe, ());
    let probe = TripbarBlendProbeClient::new(&env, &probe_id);
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));

    let halting_id = env.register(HaltingFeed, ());
    let trapping_id = env.register(TrappingProbeFeed, ());
    let dyn_id = env.register(DynamicDecimalsFeed, ());
    let dyn_feed = DynamicDecimalsFeedClient::new(&env, &dyn_id);
    dyn_feed.init(&14);

    // None returned
    let v_none = probe.simulate_borrow(&halting_id, &eurc, &10_000_000_000, &1_000_000_000);
    assert!(!v_none.approved);
    assert_eq!(v_none.reject_reason, BorrowRejectReason::OracleReturnedNone);

    // Trapping oracle
    let v_trap = probe.simulate_borrow(&trapping_id, &eurc, &10_000_000_000, &1_000_000_000);
    assert!(!v_trap.approved);
    assert_eq!(v_trap.reject_reason, BorrowRejectReason::OracleCallFailed);

    // Non-positive price
    dyn_feed.set_price(&eurc, &0, &1_700_000_000);
    let v_zero = probe.simulate_borrow(&dyn_id, &eurc, &10_000_000_000, &1_000_000_000);
    assert!(!v_zero.approved);
    assert_eq!(v_zero.reject_reason, BorrowRejectReason::NonPositivePrice);

    // Stale timestamp (> 900s old)
    dyn_feed.set_price(&eurc, &105_000_000_000_000, &1_699_999_000);
    let v_stale = probe.simulate_borrow(&dyn_id, &eurc, &10_000_000_000, &1_000_000_000);
    assert!(!v_stale.approved);
    assert_eq!(v_stale.reject_reason, BorrowRejectReason::StalePrice);

    // Future-dated timestamp (> ledger_ts)
    dyn_feed.set_price(&eurc, &105_000_000_000_000, &1_700_000_001);
    let v_future = probe.simulate_borrow(&dyn_id, &eurc, &10_000_000_000, &1_000_000_000);
    assert!(!v_future.approved);
    assert_eq!(v_future.reject_reason, BorrowRejectReason::FutureTimestamp);

    // Invalid inputs (<= 0 collateral or borrow)
    let v_bad = probe.simulate_borrow(&dyn_id, &eurc, &0, &100);
    assert!(!v_bad.approved);
    assert_eq!(v_bad.reject_reason, BorrowRejectReason::InvalidInput);
}

#[test]
fn probe_comparison_emits_side_by_side_verdict_without_panicking() {
    let env = Env::default();
    env.ledger().set_timestamp(1_700_000_000);

    let probe_id = env.register(TripbarBlendProbe, ());
    let probe = TripbarBlendProbeClient::new(&env, &probe_id);
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));

    let spiked_id = env.register(DynamicDecimalsFeed, ());
    let spiked = DynamicDecimalsFeedClient::new(&env, &spiked_id);
    spiked.init(&14);
    spiked.set_price(&eurc, &10_000_000_000_000_000, &1_700_000_000); // $100.00

    let halted_id = env.register(HaltingFeed, ());

    // 1,000 EURC collateral borrowing $50,000 USD: spiked $100 oracle approves ($75k cap), halted refuses
    let cmp: ComparisonVerdict = probe.probe_comparison(
        &spiked_id,
        &halted_id,
        &eurc,
        &10_000_000_000,
        &500_000_000_000,
    );
    assert!(cmp.unprotected.approved);
    assert!(!cmp.tripbar.approved);
    assert_eq!(
        cmp.tripbar.reject_reason,
        BorrowRejectReason::OracleReturnedNone
    );

    let expected_event = ProbeCompared {
        asset: eurc,
        unprotected_approved: true,
        tripbar_approved: false,
        spread_bps: cmp.spread_bps,
    };
    assert_eq!(
        env.events().all(),
        std::vec![expected_event.to_xdr(&env, &probe_id)]
    );
}
