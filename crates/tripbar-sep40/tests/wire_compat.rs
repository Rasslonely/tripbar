use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::Address as _,
    xdr::{ScMap, ScMapEntry, ScSymbol, ScVal},
    Address, Env, IntoVal, Symbol, TryFromVal, Val, Vec,
};
use tripbar_sep40::{Asset, PriceData, PriceFeedClient, PriceFeedTrait};

#[contracttype]
#[derive(Clone)]
enum TestKey {
    Base,
    Assets,
    History(Asset),
}

#[contract]
pub struct WireCompatFeed;

#[contractimpl]
impl WireCompatFeed {
    pub fn init(env: Env, base: Asset, assets: Vec<Asset>) {
        env.storage().instance().set(&TestKey::Base, &base);
        env.storage().instance().set(&TestKey::Assets, &assets);
    }

    pub fn seed_price(env: Env, asset: Asset, price: i128, timestamp: u64) {
        let mut history: Vec<PriceData> = env
            .storage()
            .persistent()
            .get(&TestKey::History(asset.clone()))
            .unwrap_or_else(|| Vec::new(&env));
        history.push_front(PriceData { price, timestamp });
        env.storage()
            .persistent()
            .set(&TestKey::History(asset), &history);
    }
}

#[contractimpl]
impl PriceFeedTrait for WireCompatFeed {
    fn base(env: Env) -> Asset {
        env.storage()
            .instance()
            .get(&TestKey::Base)
            .expect("base asset not initialized")
    }

    fn assets(env: Env) -> Vec<Asset> {
        env.storage()
            .instance()
            .get(&TestKey::Assets)
            .unwrap_or_else(|| Vec::new(&env))
    }

    fn decimals(_env: Env) -> u32 {
        14
    }

    fn resolution(_env: Env) -> u32 {
        300
    }

    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let history: Vec<PriceData> = env.storage().persistent().get(&TestKey::History(asset))?;
        history.iter().find(|entry| entry.timestamp == timestamp)
    }

    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        if records == 0 {
            return None;
        }
        let history: Vec<PriceData> = env.storage().persistent().get(&TestKey::History(asset))?;
        if history.is_empty() {
            return None;
        }
        let mut out = Vec::new(&env);
        let limit = core::cmp::min(records, history.len());
        for idx in 0..limit {
            if let Some(entry) = history.get(idx) {
                out.push_back(entry);
            }
        }
        Some(out)
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let history: Vec<PriceData> = env.storage().persistent().get(&TestKey::History(asset))?;
        history.get(0)
    }
}

#[contract]
pub struct TrappingFeed;

#[contractimpl]
impl PriceFeedTrait for TrappingFeed {
    fn base(env: Env) -> Asset {
        Asset::Other(Symbol::new(&env, "USD"))
    }

    fn assets(env: Env) -> Vec<Asset> {
        Vec::new(&env)
    }

    fn decimals(_env: Env) -> u32 {
        panic!("upstream feed decimals unavailable")
    }

    fn resolution(_env: Env) -> u32 {
        300
    }

    fn price(_env: Env, _asset: Asset, _timestamp: u64) -> Option<PriceData> {
        panic!("upstream feed price unavailable")
    }

    fn prices(_env: Env, _asset: Asset, _records: u32) -> Option<Vec<PriceData>> {
        panic!("upstream feed prices unavailable")
    }

    fn lastprice(_env: Env, _asset: Asset) -> Option<PriceData> {
        panic!("upstream feed lastprice unavailable")
    }
}

#[test]
fn sep40_wire_compat_across_both_asset_variants() {
    let env = Env::default();
    let contract_id = env.register(WireCompatFeed, ());
    let seed_client = WireCompatFeedClient::new(&env, &contract_id);
    let feed_client = PriceFeedClient::new(&env, &contract_id);

    let usd = Asset::Other(Symbol::new(&env, "USD"));
    let xlm_other = Asset::Other(Symbol::new(&env, "XLM"));
    let eurc_addr = Address::generate(&env);
    let eurc_stellar = Asset::Stellar(eurc_addr.clone());

    let mut supported = Vec::new(&env);
    supported.push_back(xlm_other.clone());
    supported.push_back(eurc_stellar.clone());
    seed_client.init(&usd, &supported);

    seed_client.seed_price(&xlm_other, &12_500_000_000_000i128, &1_700_000_000u64);
    seed_client.seed_price(&xlm_other, &12_700_000_000_000i128, &1_700_000_300u64);
    seed_client.seed_price(&eurc_stellar, &105_000_000_000_000i128, &1_700_000_300u64);

    assert_eq!(feed_client.base(), usd);
    assert_eq!(feed_client.assets().len(), 2);
    assert_eq!(feed_client.decimals(), 14);
    assert_eq!(feed_client.resolution(), 300);

    assert_eq!(
        feed_client.lastprice(&xlm_other),
        Some(PriceData {
            price: 12_700_000_000_000,
            timestamp: 1_700_000_300,
        })
    );
    assert_eq!(
        feed_client.price(&xlm_other, &1_700_000_000),
        Some(PriceData {
            price: 12_500_000_000_000,
            timestamp: 1_700_000_000,
        })
    );
    assert_eq!(
        feed_client.lastprice(&eurc_stellar),
        Some(PriceData {
            price: 105_000_000_000_000,
            timestamp: 1_700_000_300,
        })
    );

    let history = feed_client
        .prices(&xlm_other, &2)
        .expect("expected history");
    assert_eq!(history.len(), 2);
    assert_eq!(history.get(0).unwrap().timestamp, 1_700_000_300);
    assert_eq!(history.get(1).unwrap().timestamp, 1_700_000_000);

    // Fault-isolated try_* methods succeed cleanly
    assert_eq!(feed_client.try_decimals(), Ok(Ok(14)));
    assert_eq!(
        feed_client.try_lastprice(&eurc_stellar),
        Ok(Ok(Some(PriceData {
            price: 105_000_000_000_000,
            timestamp: 1_700_000_300,
        })))
    );

    // Adversarial: unregistered Asset::Stellar returns None without panicking
    let unknown = Asset::Stellar(Address::generate(&env));
    assert_eq!(feed_client.lastprice(&unknown), None);

    // Adversarial: zero records requested returns None
    assert_eq!(feed_client.prices(&xlm_other, &0), None);
}

#[test]
fn sep40_xdr_layout_matches_canonical_variant_names_and_fields() {
    let env = Env::default();
    let addr = Address::generate(&env);
    let stellar_val: Val = Asset::Stellar(addr.clone()).into_val(&env);
    let other_val: Val = Asset::Other(Symbol::new(&env, "EURC")).into_val(&env);

    let stellar_scval = ScVal::try_from_val(&env, &stellar_val).expect("ScVal for Asset::Stellar");
    let other_scval = ScVal::try_from_val(&env, &other_val).expect("ScVal for Asset::Other");

    match stellar_scval {
        ScVal::Vec(Some(items)) => {
            assert_eq!(items.len(), 2);
            assert_eq!(
                items[0],
                ScVal::Symbol(ScSymbol("Stellar".try_into().unwrap()))
            );
        }
        other => panic!("Expected ScVal::Vec for Asset::Stellar, got {other:?}"),
    }

    match other_scval {
        ScVal::Vec(Some(items)) => {
            assert_eq!(items.len(), 2);
            assert_eq!(
                items[0],
                ScVal::Symbol(ScSymbol("Other".try_into().unwrap()))
            );
        }
        other => panic!("Expected ScVal::Vec for Asset::Other, got {other:?}"),
    }

    let pd = PriceData {
        price: 105_000_000_000_000,
        timestamp: 1_700_000_300,
    };
    let pd_val: Val = pd.clone().into_val(&env);
    let pd_scval = ScVal::try_from_val(&env, &pd_val).expect("ScVal for PriceData");
    match pd_scval {
        ScVal::Map(Some(ScMap(entries))) => {
            assert_eq!(entries.len(), 2);
            let k0 = &entries[0];
            let k1 = &entries[1];
            assert!(
                matches!(k0, ScMapEntry { key: ScVal::Symbol(s), .. } if s.0.as_slice() == b"price")
            );
            assert!(
                matches!(k1, ScMapEntry { key: ScVal::Symbol(s), .. } if s.0.as_slice() == b"timestamp")
            );
        }
        other => panic!("Expected ScVal::Map for PriceData, got {other:?}"),
    }

    let roundtrip = PriceData::try_from_val(&env, &pd_val).expect("PriceData roundtrip");
    assert_eq!(roundtrip, pd);
}

#[test]
fn try_client_methods_isolate_upstream_traps() {
    let env = Env::default();
    let trap_id = env.register(TrappingFeed, ());
    let client = PriceFeedClient::new(&env, &trap_id);
    let xlm = Asset::Other(Symbol::new(&env, "XLM"));

    assert!(client.try_decimals().is_err());
    assert!(client.try_lastprice(&xlm).is_err());
}
