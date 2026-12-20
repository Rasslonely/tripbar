use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke,
    },
    Address, Env, Event as _, IntoVal, Symbol,
};
use tripbar_chaos_feed::{
    CallerAuthorized, ChaosError, DataKey, SandboxPriceUpdated, TripbarChaosFeed,
    TripbarChaosFeedClient, PERSISTENT_BUMP_AMOUNT,
};
use tripbar_sep40::{Asset, PriceData, PriceFeedClient};

fn setup_chaos() -> (Env, Address, Address, TripbarChaosFeedClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_sequence_number(500);
    env.ledger().set_timestamp(1_700_000_000);

    let admin = Address::generate(&env);
    let contract_id = env.register(TripbarChaosFeed, ());
    let client = TripbarChaosFeedClient::new(&env, &contract_id);
    let usd = Asset::Other(Symbol::new(&env, "USD"));
    client.init(&admin, &usd);

    (env, admin, contract_id, client)
}

#[test]
fn unauthorized_caller_is_rejected_and_init_is_guarded() {
    let (env, admin, contract_id, client) = setup_chaos();
    let usd = Asset::Other(Symbol::new(&env, "USD"));
    assert_eq!(
        client.try_init(&admin, &usd),
        Err(Ok(ChaosError::AlreadyInitialized))
    );

    let unlisted = Address::generate(&env);
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));
    assert!(!client.is_authorized(&unlisted));
    assert_eq!(
        client.try_set_sandbox_price(&unlisted, &eurc, &10_000_000_000_000_000, &1_700_000_100),
        Err(Ok(ChaosError::UnauthorizedCaller))
    );

    // Even when listed, calling with wrong auth fails host authorization
    client.authorize_caller(&unlisted);
    assert!(client.is_authorized(&unlisted));
    let impostor = Address::generate(&env);
    env.mock_auths(&[MockAuth {
        address: &impostor,
        invoke: &MockAuthInvoke {
            contract: &contract_id,
            fn_name: "set_sandbox_price",
            args: (
                &unlisted,
                &eurc,
                &105_000_000_000_000_i128,
                &1_700_000_100_u64,
            )
                .into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(client
        .try_set_sandbox_price(&unlisted, &eurc, &105_000_000_000_000, &1_700_000_100)
        .is_err());

    // Non-admin cannot authorize new callers
    env.mock_auths(&[MockAuth {
        address: &impostor,
        invoke: &MockAuthInvoke {
            contract: &contract_id,
            fn_name: "authorize_caller",
            args: (&impostor,).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(client.try_authorize_caller(&impostor).is_err());
}

#[test]
fn authorized_callers_update_sep40_state_history_and_reject_non_positive() {
    let (env, admin, contract_id, client) = setup_chaos();
    let probe = Address::generate(&env);
    client.authorize_caller(&probe);
    assert_eq!(
        env.events().all(),
        std::vec![CallerAuthorized {
            caller: probe.clone()
        }
        .to_xdr(&env, &contract_id)]
    );

    let eurc_other = Asset::Other(Symbol::new(&env, "EURC"));
    let eurc_stellar = Asset::Stellar(Address::generate(&env));

    assert_eq!(
        client.try_set_sandbox_price(&probe, &eurc_other, &0, &1_700_000_010),
        Err(Ok(ChaosError::InvalidPrice))
    );
    assert_eq!(
        client.try_set_sandbox_price(&probe, &eurc_other, &-5, &1_700_000_010),
        Err(Ok(ChaosError::InvalidPrice))
    );

    client.set_sandbox_price(&admin, &eurc_other, &105_000_000_000_000, &1_700_000_010);
    let updated =
        client.set_sandbox_price(&probe, &eurc_other, &10_000_000_000_000_000, &1_700_000_020);
    assert_eq!(
        updated,
        PriceData {
            price: 10_000_000_000_000_000,
            timestamp: 1_700_000_020,
        }
    );
    assert_eq!(
        env.events().all(),
        std::vec![SandboxPriceUpdated {
            asset: eurc_other.clone(),
            caller: probe.clone(),
            price: 10_000_000_000_000_000,
            timestamp: 1_700_000_020,
        }
        .to_xdr(&env, &contract_id)]
    );

    client.set_sandbox_price(&probe, &eurc_stellar, &106_000_000_000_000, &1_700_000_030);

    let sep40 = PriceFeedClient::new(&env, &contract_id);
    assert_eq!(sep40.decimals(), 14);
    assert_eq!(sep40.resolution(), 60);
    assert_eq!(sep40.base(), Asset::Other(Symbol::new(&env, "USD")));
    assert_eq!(sep40.assets().len(), 2);
    assert_eq!(sep40.lastprice(&eurc_other), Some(updated.clone()));
    assert_eq!(
        sep40.price(&eurc_other, &1_700_000_010),
        Some(PriceData {
            price: 105_000_000_000_000,
            timestamp: 1_700_000_010,
        })
    );
    assert_eq!(sep40.prices(&eurc_other, &0), None);
    let hist = sep40.prices(&eurc_other, &5).expect("expected history");
    assert_eq!(hist.len(), 2);
    assert_eq!(hist.get(0).unwrap(), updated);

    // Revoking caller removes allowlist permission
    client.revoke_caller(&probe);
    assert!(!client.is_authorized(&probe));
    assert_eq!(
        client.try_set_sandbox_price(&probe, &eurc_other, &105_000_000_000_000, &1_700_000_040),
        Err(Ok(ChaosError::UnauthorizedCaller))
    );
}

#[test]
fn set_sandbox_price_extends_instance_and_persistent_ttls() {
    let (env, _admin, contract_id, client) = setup_chaos();
    let probe = Address::generate(&env);
    let eurc = Asset::Other(Symbol::new(&env, "EURC"));
    client.authorize_caller(&probe);
    client.set_sandbox_price(&probe, &eurc, &105_000_000_000_000, &1_700_000_000);

    // Advance ledger past threshold (500 + 505_000) so remaining TTL < 17_280, then mutate again
    env.ledger().set_sequence_number(505_500);
    client.set_sandbox_price(&probe, &eurc, &106_000_000_000_000, &1_700_000_100);

    env.as_contract(&contract_id, || {
        assert!(env.storage().instance().get_ttl() >= PERSISTENT_BUMP_AMOUNT);
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::AuthorizedCaller(probe.clone()))
                >= PERSISTENT_BUMP_AMOUNT
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::LatestPrice(eurc.clone()))
                >= PERSISTENT_BUMP_AMOUNT
        );
        assert!(
            env.storage()
                .persistent()
                .get_ttl(&DataKey::History(eurc.clone()))
                >= PERSISTENT_BUMP_AMOUNT
        );
    });
}
