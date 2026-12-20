use proptest::prelude::*;
use soroban_sdk::Env;
use tripbar_oracle::math::{
    aggregate_prices, calc_spread_bps, calc_step_bps, clamp_ts, is_fresh_timestamp,
    median_timestamp, normalize_to_14_decimals, safe_midpoint_i128,
};
use tripbar_oracle::types::OracleError;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(256))]

    #[test]
    fn prop_normalize_to_14_decimals_never_panics_and_rejects_invalid(
        raw in any::<i128>(),
        decimals in 0u32..=40u32,
    ) {
        let res = normalize_to_14_decimals(raw, decimals);
        if decimals > 36 {
            prop_assert_eq!(res, Err(OracleError::InvalidDecimals));
        } else if raw <= 0 {
            prop_assert_eq!(res, Err(OracleError::InvalidPrice));
        } else {
            match res {
                Ok(v) => prop_assert!(v > 0),
                Err(OracleError::MathOverflow) | Err(OracleError::InvalidPrice) => {}
                Err(other) => prop_assert!(false, "unexpected error: {:?}", other),
            }
        }
    }

    #[test]
    fn prop_aggregate_prices_midpoint_and_trimmed_median_never_panic(
        prices in prop::collection::vec(1i128..=i128::MAX, 2..=7),
    ) {
        let res = aggregate_prices(&prices);
        let (median, min_p, max_p) = res.expect("positive slice of length 2..=7 must succeed");
        prop_assert!(min_p > 0);
        prop_assert!(min_p <= median);
        prop_assert!(median <= max_p);
        let expected_min = *prices.iter().min().unwrap();
        let expected_max = *prices.iter().max().unwrap();
        prop_assert_eq!(min_p, expected_min);
        prop_assert_eq!(max_p, expected_max);
    }

    #[test]
    fn prop_spread_and_step_bps_ceil_round_without_panicking(
        a in 1i128..=i128::MAX,
        b in 1i128..=i128::MAX,
    ) {
        let env = Env::default();
        let (min_p, max_p) = if a <= b { (a, b) } else { (b, a) };
        let median_p = safe_midpoint_i128(min_p, max_p).unwrap();

        let spread = calc_spread_bps(&env, min_p, max_p, median_p);
        if min_p == max_p {
            prop_assert_eq!(spread, Ok(0));
        } else {
            match spread {
                Ok(bps) => prop_assert!(bps >= 1),
                Err(OracleError::MathOverflow) => {}
                Err(other) => prop_assert!(false, "unexpected spread error: {:?}", other),
            }
        }

        let step = calc_step_bps(&env, a, b);
        if a == b {
            prop_assert_eq!(step, Ok(0));
        } else {
            match step {
                Ok(bps) => prop_assert!(bps >= 1),
                Err(OracleError::MathOverflow) => {}
                Err(other) => prop_assert!(false, "unexpected step error: {:?}", other),
            }
        }
    }

    #[test]
    fn prop_freshness_and_clamp_ts_respect_non_floored_ledger_bound(
        reported_ts in any::<u64>(),
        ledger_ts in any::<u64>(),
        max_staleness in any::<u64>(),
    ) {
        let clamped = clamp_ts(reported_ts, ledger_ts);
        prop_assert!(clamped <= ledger_ts);

        let fresh = is_fresh_timestamp(reported_ts, ledger_ts, max_staleness);
        if reported_ts > ledger_ts {
            prop_assert!(!fresh);
        } else {
            prop_assert_eq!(fresh, ledger_ts - reported_ts <= max_staleness);
        }
    }
}

#[test]
fn extreme_midpoint_and_spread_edge_cases() {
    let env = Env::default();

    // Exact decimal cases
    assert_eq!(
        normalize_to_14_decimals(10_500_000, 7),
        Ok(105_000_000_000_000)
    );
    assert_eq!(
        normalize_to_14_decimals(105_000_000, 8),
        Ok(105_000_000_000_000)
    );
    assert_eq!(
        normalize_to_14_decimals(105_000_000_000_000, 14),
        Ok(105_000_000_000_000)
    );
    assert_eq!(
        normalize_to_14_decimals(1_050_000_000_000_000_000, 18),
        Ok(105_000_000_000_000)
    );
    assert_eq!(
        normalize_to_14_decimals(i128::MAX, 7),
        Err(OracleError::MathOverflow)
    );

    // Adversarial [1, i128::MAX] midpoint must not overflow i128
    let (mid, min_p, max_p) = aggregate_prices(&[1, i128::MAX]).unwrap();
    assert_eq!(min_p, 1);
    assert_eq!(max_p, i128::MAX);
    assert_eq!(mid, (i128::MAX / 2) + 1);
    // Spread = ceil((i128::MAX - 1) * 10_000 / ((i128::MAX / 2) + 1)) == 20_000 bps
    assert_eq!(calc_spread_bps(&env, min_p, max_p, mid), Ok(20_000));

    // Trimmed median drops single outlier on N = 3: [105, 105, 10_000] -> 105
    let (trimmed, tmin, tmax) = aggregate_prices(&[10_000, 105, 105]).unwrap();
    assert_eq!(trimmed, 105);
    assert_eq!(tmin, 105);
    assert_eq!(tmax, 10_000);

    // [1, 1, i128::MAX] produces median = 1, spread exceeds u32::MAX -> Err(MathOverflow)
    let (m2, min2, max2) = aggregate_prices(&[1, i128::MAX, 1]).unwrap();
    assert_eq!(m2, 1);
    assert_eq!(
        calc_spread_bps(&env, min2, max2, m2),
        Err(OracleError::MathOverflow)
    );

    // Median timestamp
    assert_eq!(median_timestamp(&[300, 100, 200]), Ok(200));
    assert_eq!(median_timestamp(&[100, 200]), Ok(150));
    assert_eq!(median_timestamp(&[]), Err(OracleError::EmptySlice));
}
