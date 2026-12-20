use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    Address, Env, Event as _, IntoVal, Symbol, Vec,
};
use tripbar_oracle::types::{
    AssetPolicy, CheckpointOutcome, CircuitReset, CircuitTripped, FailMode, FeedSource,
    MaybeCheckpoint, OracleError, TripReason,
};
use tripbar_oracle::{TripbarOracle, TripbarOracleClient};
use tripbar_sep40::{Asset, PriceData, PriceFeedClient, PriceFeedTrait};

#[contracttype]
#[derive(Clone)]
enum MockFeedKey {
    Base,
    Decimals,
    Price(Asset),
}

#[contract]
pub struct ConfigurableFeed;

#[contractimpl]
impl ConfigurableFeed {
    pub fn init(env: Env, base: Asset, decimals: u32) {
        env.storage().instance().set(&MockFeedKey::Base, &base);
        env.storage()
            .instance()
            .set(&MockFeedKey::Decimals, &decimals);
    }

    pub fn set_price(env: Env, asset: Asset, price: i128, timestamp: u64) {
        env.storage()
            .persistent()
            .set(&MockFeedKey::Price(asset), &PriceData { price, timestamp });
    }
}

#[contractimpl]
impl PriceFeedTrait for ConfigurableFeed {
    fn base(env: Env) -> Asset {
        env.storage()
            .instance()
            .get(&MockFeedKey::Base)
            .unwrap_or_else(|| Asset::Other(Symbol::new(&env, "USD")))
    }

    fn assets(env: Env) -> Vec<Asset> {
        Vec::new(&env)
    }

    fn decimals(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&MockFeedKey::Decimals)
            .unwrap_or(14)
    }

    fn resolution(_env: Env) -> u32 {
        300
    }

    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let p: PriceData = env.storage().persistent().get(&MockFeedKey::Price(asset))?;
        if p.timestamp == timestamp {
            Some(p)
        } else {
            None
        }
    }

    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        if records == 0 {
            return None;
        }
        let p: PriceData = env.storage().persistent().get(&MockFeedKey::Price(asset))?;
        let mut out = Vec::new(&env);
        out.push_back(p);
        Some(out)
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().persistent().get(&MockFeedKey::Price(asset))
    }
}

#[contract]
pub struct PanickingFeed;

#[contractimpl]
impl PriceFeedTrait for PanickingFeed {
    fn base(env: Env) -> Asset {
        Asset::Other(Symbol::new(&env, "USD"))
    }

    fn assets(env: Env) -> Vec<Asset> {
        Vec::new(&env)
    }

    fn decimals(_env: Env) -> u32 {
        panic!("feed offline")
    }

    fn resolution(_env: Env) -> u32 {
        300
    }

    fn price(_env: Env, _asset: Asset, _timestamp: u64) -> Option<PriceData> {
        panic!("feed offline")
    }

    fn prices(_env: Env, _asset: Asset, _records: u32) -> Option<Vec<PriceData>> {
        panic!("feed offline")
    }

    fn lastprice(_env: Env, _asset: Asset) -> Option<PriceData> {
        panic!("feed offline")
    }
}

fn setup_base_env() -> (Env, Address, Address, Address, TripbarOracleClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_sequence_number(1000);
    env.ledger().set_timestamp(1_700_000_000);

    let admin = Address::generate(&env);
    let guardian = Address::generate(&env);
    let oracle_id = env.register(TripbarOracle, ());
    let client = TripbarOracleClient::new(&env, &oracle_id);
    let usd = Asset::Other(Symbol::new(&env, "USD"));
    client.init(&admin, &guardian, &usd);

    (env, admin, guardian, oracle_id, client)
}

#[test]
fn cross_variant_pairing_and_decimal_normalization_work_via_sep40() {
    let (env, _admin, _guardian, oracle_id, oracle) = setup_base_env();
    let feed_a_id = env.register(ConfigurableFeed, ());
    let feed_b_id = env.register(ConfigurableFeed, ());
    let feed_a = ConfigurableFeedClient::new(&env, &feed_a_id);
    let feed_b = ConfigurableFeedClient::new(&env, &feed_b_id);

    let usd = Asset::Other(Symbol::new(&env, "USD"));
    let eurc_sym = Asset::Other(Symbol::new(&env, "EURC"));
    let eurc_addr = Address::generate(&env);
    let eurc_stellar = Asset::Stellar(eurc_addr);

    feed_a.init(&usd, &7);
    feed_b.init(&usd, &14);
    feed_a.set_price(&eurc_sym, &10_500_000, &1_700_000_000);
    feed_b.set_price(&eurc_stellar, &105_000_000_000_000, &1_700_000_000);

    let mut feeds = Vec::new(&env);
    feeds.push_back(FeedSource {
        contract: feed_a_id,
        feed_asset: eurc_sym.clone(),
    });
    feeds.push_back(FeedSource {
        contract: feed_b_id,
        feed_asset: eurc_stellar.clone(),
    });

    oracle.register_asset(
        &eurc_sym,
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

    let sep40 = PriceFeedClient::new(&env, &oracle_id);
    assert_eq!(sep40.decimals(), 14);
    assert_eq!(sep40.resolution(), 300);
    assert_eq!(sep40.base(), usd);
    assert_eq!(sep40.assets().len(), 1);
    assert_eq!(
        sep40.lastprice(&eurc_sym),
        Some(PriceData {
            price: 105_000_000_000_000,
            timestamp: 1_700_000_000,
        })
    );
}

#[test]
fn trapping_upstream_feed_is_isolated_by_2_of_3_quorum() {
    let (env, _admin, _guardian, oracle_id, oracle) = setup_base_env();
    let feed_a_id = env.register(ConfigurableFeed, ());
    let feed_b_id = env.register(ConfigurableFeed, ());
    let trap_id = env.register(PanickingFeed, ());
    let feed_a = ConfigurableFeedClient::new(&env, &feed_a_id);
    let feed_b = ConfigurableFeedClient::new(&env, &feed_b_id);

    let usd = Asset::Other(Symbol::new(&env, "USD"));
    let xlm = Asset::Other(Symbol::new(&env, "XLM"));
    feed_a.init(&usd, &14);
    feed_b.init(&usd, &14);
    feed_a.set_price(&xlm, &12_000_000_000_000, &1_700_000_000);
    feed_b.set_price(&xlm, &12_020_000_000_000, &1_700_000_000);

    let mut feeds = Vec::new(&env);
    feeds.push_back(FeedSource {
        contract: feed_a_id,
        feed_asset: xlm.clone(),
    });
    feeds.push_back(FeedSource {
        contract: feed_b_id,
        feed_asset: xlm.clone(),
    });
    feeds.push_back(FeedSource {
        contract: trap_id,
        feed_asset: xlm.clone(),
    });

    oracle.register_asset(
        &xlm,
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

    let outcome: CheckpointOutcome = oracle.record_checkpoint(&xlm);
    assert!(!outcome.circuit.is_tripped);
    assert!(outcome.checkpoint.is_some());

    let sep40 = PriceFeedClient::new(&env, &oracle_id);
    assert_eq!(sep40.lastprice(&xlm).unwrap().price, 12_010_000_000_000);
}

#[test]
fn record_checkpoint_commits_tripped_state_without_panicking_on_first_breach() {
    let (env, _admin, _guardian, oracle_id, oracle) = setup_base_env();
    let feed_a_id = env.register(ConfigurableFeed, ());
    let feed_b_id = env.register(ConfigurableFeed, ());
    let feed_a = ConfigurableFeedClient::new(&env, &feed_a_id);
    let feed_b = ConfigurableFeedClient::new(&env, &feed_b_id);

    let usd = Asset::Other(Symbol::new(&env, "USD"));
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));
    feed_a.init(&usd, &14);
    feed_b.init(&usd, &14);
    // $1.05 vs $100.00 YieldBlox-scale divergence on first-ever checkpoint call
    feed_a.set_price(&eurc, &105_000_000_000_000, &1_700_000_000);
    feed_b.set_price(&eurc, &10_000_000_000_000_000, &1_700_000_000);

    let mut feeds = Vec::new(&env);
    feeds.push_back(FeedSource {
        contract: feed_a_id,
        feed_asset: eurc.clone(),
    });
    feeds.push_back(FeedSource {
        contract: feed_b_id,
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

    let outcome = oracle.record_checkpoint(&eurc);
    assert!(outcome.checkpoint.is_none());
    assert!(outcome.circuit.is_tripped);
    assert_eq!(outcome.circuit.reason, TripReason::CrossSourceSpread);
    assert!(outcome.circuit.observed_spread_bps > 250);

    let expected_event = CircuitTripped {
        asset: eurc.clone(),
        reason: TripReason::CrossSourceSpread,
        observed_spread_bps: outcome.circuit.observed_spread_bps,
        ledger: 1000,
        timestamp: 1_700_000_000,
    };
    assert_eq!(
        env.events().all(),
        std::vec![expected_event.to_xdr(&env, &oracle_id)]
    );

    let status = oracle.get_status(&eurc);
    assert!(status.circuit.is_tripped);
    assert_eq!(status.last_checkpoint, MaybeCheckpoint::None);
}

#[test]
fn init_guard_policy_validation_and_guardian_halt_auth_hold() {
    let (env, admin, guardian, oracle_id, oracle) = setup_base_env();
    let usd = Asset::Other(Symbol::new(&env, "USD"));
    assert_eq!(
        oracle.try_init(&admin, &guardian, &usd),
        Err(Ok(OracleError::AlreadyInitialized))
    );

    // Self-referential or duplicate feed policy rejected
    let feed_a_id = env.register(ConfigurableFeed, ());
    let feed_b_id = env.register(ConfigurableFeed, ());
    let feed_a = ConfigurableFeedClient::new(&env, &feed_a_id);
    let feed_b = ConfigurableFeedClient::new(&env, &feed_b_id);
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));
    feed_a.init(&usd, &14);
    feed_b.init(&usd, &14);
    feed_a.set_price(&eurc, &105_000_000_000_000, &1_700_000_000);
    feed_b.set_price(&eurc, &105_000_000_000_000, &1_700_000_000);

    let mut dup_feeds = Vec::new(&env);
    dup_feeds.push_back(FeedSource {
        contract: feed_a_id.clone(),
        feed_asset: eurc.clone(),
    });
    dup_feeds.push_back(FeedSource {
        contract: feed_a_id.clone(),
        feed_asset: eurc.clone(),
    });
    assert_eq!(
        oracle.try_register_asset(
            &eurc,
            &AssetPolicy {
                feeds: dup_feeds,
                min_quorum: 2,
                max_staleness_secs: 900,
                max_clamp_age_secs: 3600,
                max_deviation_bps: 250,
                max_step_bps: 500,
                fail_mode: FailMode::HaltReturnNone,
                enabled: true,
            },
        ),
        Err(Ok(OracleError::InvalidPolicy))
    );

    let mut self_feeds = Vec::new(&env);
    self_feeds.push_back(FeedSource {
        contract: oracle_id.clone(),
        feed_asset: eurc.clone(),
    });
    self_feeds.push_back(FeedSource {
        contract: feed_b_id.clone(),
        feed_asset: eurc.clone(),
    });
    assert_eq!(
        oracle.try_register_asset(
            &eurc,
            &AssetPolicy {
                feeds: self_feeds,
                min_quorum: 2,
                max_staleness_secs: 900,
                max_clamp_age_secs: 3600,
                max_deviation_bps: 250,
                max_step_bps: 500,
                fail_mode: FailMode::HaltReturnNone,
                enabled: true,
            },
        ),
        Err(Ok(OracleError::InvalidPolicy))
    );

    // Valid registration
    let mut valid_feeds = Vec::new(&env);
    valid_feeds.push_back(FeedSource {
        contract: feed_a_id,
        feed_asset: eurc.clone(),
    });
    valid_feeds.push_back(FeedSource {
        contract: feed_b_id,
        feed_asset: eurc.clone(),
    });
    oracle.register_asset(
        &eurc,
        &AssetPolicy {
            feeds: valid_feeds,
            min_quorum: 2,
            max_staleness_secs: 900,
            max_clamp_age_secs: 3600,
            max_deviation_bps: 250,
            max_step_bps: 500,
            fail_mode: FailMode::HaltReturnNone,
            enabled: true,
        },
    );

    // Non-guardian auth fails on guardian_halt
    let attacker = Address::generate(&env);
    env.mock_auths(&[MockAuth {
        address: &attacker,
        invoke: &MockAuthInvoke {
            contract: &oracle_id,
            fn_name: "guardian_halt",
            args: (&eurc,).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(oracle.try_guardian_halt(&eurc).is_err());

    // Guardian auth succeeds and latches ManualGuardianHalt
    env.mock_auths(&[MockAuth {
        address: &guardian,
        invoke: &MockAuthInvoke {
            contract: &oracle_id,
            fn_name: "guardian_halt",
            args: (&eurc,).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    let halted = oracle.guardian_halt(&eurc);
    assert!(halted.is_tripped);
    assert_eq!(halted.reason, TripReason::ManualGuardianHalt);

    let expected_event = CircuitTripped {
        asset: eurc.clone(),
        reason: TripReason::ManualGuardianHalt,
        observed_spread_bps: 0,
        ledger: 1000,
        timestamp: 1_700_000_000,
    };
    assert_eq!(
        env.events().all(),
        std::vec![expected_event.to_xdr(&env, &oracle_id)]
    );

    let sep40 = PriceFeedClient::new(&env, &oracle_id);
    assert_eq!(sep40.lastprice(&eurc), None);
}

#[test]
fn velocity_jump_and_clamp_fail_closed_when_missing_or_expired() {
    let (env, _admin, _guardian, oracle_id, oracle) = setup_base_env();
    let feed_a_id = env.register(ConfigurableFeed, ());
    let feed_b_id = env.register(ConfigurableFeed, ());
    let feed_a = ConfigurableFeedClient::new(&env, &feed_a_id);
    let feed_b = ConfigurableFeedClient::new(&env, &feed_b_id);

    let usd = Asset::Other(Symbol::new(&env, "USD"));
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));
    feed_a.init(&usd, &14);
    feed_b.init(&usd, &14);
    feed_a.set_price(&eurc, &105_000_000_000_000, &1_700_000_000);
    feed_b.set_price(&eurc, &105_000_000_000_000, &1_700_000_000);

    let mut feeds = Vec::new(&env);
    feeds.push_back(FeedSource {
        contract: feed_a_id,
        feed_asset: eurc.clone(),
    });
    feeds.push_back(FeedSource {
        contract: feed_b_id,
        feed_asset: eurc.clone(),
    });

    // Start in ClampToLastSafeTWAP with NO checkpoint yet -> fails closed if breached!
    oracle.register_asset(
        &eurc,
        &AssetPolicy {
            feeds,
            min_quorum: 2,
            max_staleness_secs: 900,
            max_clamp_age_secs: 1800,
            max_deviation_bps: 250,
            max_step_bps: 500,
            fail_mode: FailMode::ClampToLastSafeTWAP,
            enabled: true,
        },
    );

    let sep40 = PriceFeedClient::new(&env, &oracle_id);

    // Record baseline checkpoint at $1.05
    let cp_out = oracle.record_checkpoint(&eurc);
    assert!(cp_out.checkpoint.is_some());

    // Both feeds jump simultaneously to $2.00 (0 cross-source spread, > 500 bps step jump)
    feed_a.set_price(&eurc, &200_000_000_000_000, &1_700_000_100);
    feed_b.set_price(&eurc, &200_000_000_000_000, &1_700_000_100);
    env.ledger().set_timestamp(1_700_000_100);

    // lastprice catches velocity jump and applies ClampToLastSafeTWAP -> $1.05
    assert_eq!(
        sep40.lastprice(&eurc),
        Some(PriceData {
            price: 105_000_000_000_000,
            timestamp: 1_700_000_000,
        })
    );

    // check_and_trip latches VelocityJump
    let tripped = oracle.check_and_trip(&eurc);
    assert!(tripped.is_tripped);
    assert_eq!(tripped.reason, TripReason::VelocityJump);

    // Still within max_clamp_age_secs (1800) -> clamped checkpoint returned
    env.ledger().set_timestamp(1_700_001_800);
    assert_eq!(
        sep40.lastprice(&eurc),
        Some(PriceData {
            price: 105_000_000_000_000,
            timestamp: 1_700_000_000,
        })
    );

    // Advance past max_clamp_age_secs (1_700_001_801 - 1_700_000_000 = 1801 > 1800) -> fails closed to None
    env.ledger().set_timestamp(1_700_001_801);
    assert_eq!(sep40.lastprice(&eurc), None);

    // Switch back to HaltReturnNone via set_fail_mode
    oracle.set_fail_mode(&eurc, &FailMode::HaltReturnNone);
    assert_eq!(
        oracle.get_status(&eurc).policy.fail_mode,
        FailMode::HaltReturnNone
    );
    assert_eq!(sep40.lastprice(&eurc), None);
}

#[test]
fn clamp_mode_with_no_checkpoint_fails_closed_to_none() {
    let (env, _admin, _guardian, oracle_id, oracle) = setup_base_env();
    let feed_a_id = env.register(ConfigurableFeed, ());
    let feed_b_id = env.register(ConfigurableFeed, ());
    let feed_a = ConfigurableFeedClient::new(&env, &feed_a_id);
    let feed_b = ConfigurableFeedClient::new(&env, &feed_b_id);

    let usd = Asset::Other(Symbol::new(&env, "USD"));
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));
    feed_a.init(&usd, &14);
    feed_b.init(&usd, &14);
    feed_a.set_price(&eurc, &105_000_000_000_000, &1_700_000_000);
    feed_b.set_price(&eurc, &500_000_000_000_000, &1_700_000_000);

    let mut feeds = Vec::new(&env);
    feeds.push_back(FeedSource {
        contract: feed_a_id,
        feed_asset: eurc.clone(),
    });
    feeds.push_back(FeedSource {
        contract: feed_b_id,
        feed_asset: eurc.clone(),
    });

    oracle.register_asset(
        &eurc,
        &AssetPolicy {
            feeds,
            min_quorum: 2,
            max_staleness_secs: 900,
            max_clamp_age_secs: 1800,
            max_deviation_bps: 250,
            max_step_bps: 500,
            fail_mode: FailMode::ClampToLastSafeTWAP,
            enabled: true,
        },
    );

    let sep40 = PriceFeedClient::new(&env, &oracle_id);
    assert_eq!(sep40.lastprice(&eurc), None);
}

#[test]
fn reset_circuit_refuses_while_diverging_and_succeeds_when_healed() {
    let (env, _admin, guardian, oracle_id, oracle) = setup_base_env();
    let feed_a_id = env.register(ConfigurableFeed, ());
    let feed_b_id = env.register(ConfigurableFeed, ());
    let feed_a = ConfigurableFeedClient::new(&env, &feed_a_id);
    let feed_b = ConfigurableFeedClient::new(&env, &feed_b_id);

    let usd = Asset::Other(Symbol::new(&env, "USD"));
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));
    feed_a.init(&usd, &14);
    feed_b.init(&usd, &14);
    feed_a.set_price(&eurc, &105_000_000_000_000, &1_700_000_000);
    feed_b.set_price(&eurc, &10_000_000_000_000_000, &1_700_000_000);

    let mut feeds = Vec::new(&env);
    feeds.push_back(FeedSource {
        contract: feed_a_id,
        feed_asset: eurc.clone(),
    });
    feeds.push_back(FeedSource {
        contract: feed_b_id,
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

    let tripped = oracle.check_and_trip(&eurc);
    assert!(tripped.is_tripped);

    // Refuses reset while feeds are still diverging
    assert_eq!(
        oracle.try_reset_circuit(&eurc),
        Err(Ok(OracleError::FeedsStillDiverging))
    );

    // Heal Feed B back to $1.05
    feed_b.set_price(&eurc, &105_000_000_000_000, &1_700_000_050);
    env.ledger().set_timestamp(1_700_000_050);
    env.ledger().set_sequence_number(1005);

    let reset = oracle.reset_circuit(&eurc);
    assert!(!reset.is_tripped);
    assert_eq!(reset.reason, TripReason::None);

    let expected_event = CircuitReset {
        asset: eurc.clone(),
        guardian,
        ledger: 1005,
        timestamp: 1_700_000_050,
    };
    assert_eq!(
        env.events().all(),
        std::vec![expected_event.to_xdr(&env, &oracle_id)]
    );

    let sep40 = PriceFeedClient::new(&env, &oracle_id);
    assert_eq!(
        sep40.lastprice(&eurc),
        Some(PriceData {
            price: 105_000_000_000_000,
            timestamp: 1_700_000_025,
        })
    );
}

#[test]
fn stale_and_future_dated_feeds_trigger_stale_or_future_breach() {
    let (env, _admin, _guardian, oracle_id, oracle) = setup_base_env();
    let feed_a_id = env.register(ConfigurableFeed, ());
    let feed_b_id = env.register(ConfigurableFeed, ());
    let feed_a = ConfigurableFeedClient::new(&env, &feed_a_id);
    let feed_b = ConfigurableFeedClient::new(&env, &feed_b_id);

    let usd = Asset::Other(Symbol::new(&env, "USD"));
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));
    feed_a.init(&usd, &14);
    feed_b.init(&usd, &14);
    feed_a.set_price(&eurc, &105_000_000_000_000, &1_700_000_000);
    // Future-dated timestamp (> ledger timestamp 1_700_000_000)
    feed_b.set_price(&eurc, &105_000_000_000_000, &1_700_000_500);

    let mut feeds = Vec::new(&env);
    feeds.push_back(FeedSource {
        contract: feed_a_id,
        feed_asset: eurc.clone(),
    });
    feeds.push_back(FeedSource {
        contract: feed_b_id,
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

    let sep40 = PriceFeedClient::new(&env, &oracle_id);
    assert_eq!(sep40.lastprice(&eurc), None);

    let state = oracle.check_and_trip(&eurc);
    assert!(state.is_tripped);
    assert_eq!(state.reason, TripReason::StaleOrFutureFeed);
}

#[test]
fn prices_returns_newest_first_capped_at_32_and_none_when_tripped() {
    let (env, _admin, _guardian, oracle_id, oracle) = setup_base_env();
    let feed_a_id = env.register(ConfigurableFeed, ());
    let feed_b_id = env.register(ConfigurableFeed, ());
    let feed_a = ConfigurableFeedClient::new(&env, &feed_a_id);
    let feed_b = ConfigurableFeedClient::new(&env, &feed_b_id);

    let usd = Asset::Other(Symbol::new(&env, "USD"));
    let xlm = Asset::Other(Symbol::new(&env, "XLM"));
    feed_a.init(&usd, &14);
    feed_b.init(&usd, &14);

    let mut feeds = Vec::new(&env);
    feeds.push_back(FeedSource {
        contract: feed_a_id,
        feed_asset: xlm.clone(),
    });
    feeds.push_back(FeedSource {
        contract: feed_b_id,
        feed_asset: xlm.clone(),
    });

    oracle.register_asset(
        &xlm,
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

    for i in 1u64..=35u64 {
        let ts = 1_700_000_000 + i * 10;
        let p = 12_000_000_000_000 + (i as i128) * 1_000_000_000;
        env.ledger().set_timestamp(ts);
        env.ledger().set_sequence_number(1000 + i as u32);
        feed_a.set_price(&xlm, &p, &ts);
        feed_b.set_price(&xlm, &p, &ts);
        let outcome = oracle.record_checkpoint(&xlm);
        assert!(!outcome.circuit.is_tripped);
    }

    let sep40 = PriceFeedClient::new(&env, &oracle_id);
    assert_eq!(sep40.prices(&xlm, &0), None);
    let hist = sep40.prices(&xlm, &50).expect("history expected");
    assert_eq!(hist.len(), 32);
    // Newest first: i=35 at index 0, i=4 at index 31
    assert_eq!(hist.get(0).unwrap().timestamp, 1_700_000_350);
    assert_eq!(hist.get(31).unwrap().timestamp, 1_700_000_040);
    assert_eq!(
        sep40.price(&xlm, &1_700_000_350).unwrap().price,
        12_035_000_000_000
    );

    // When halted in HaltReturnNone, price() and prices() return None
    oracle.guardian_halt(&xlm);
    assert_eq!(sep40.prices(&xlm, &5), None);
    assert_eq!(sep40.price(&xlm, &1_700_000_350), None);
}
