# Phase 02 — `TripbarOracle` Core Contract (Storage, Math & Circuit Breaker)

- **Milestone:** M02
- **Execution Unit Count:** 3
- **Status:** planned
- **Binding Contract:** `.planning/EXECUTION_CONTRACT.md`
- **Authority:** `SYSTEM_ARCHITECTURE.md`
- **Aggregate Implementation Files (4):** `contracts/tripbar-oracle/Cargo.toml`, `contracts/tripbar-oracle/src/types.rs`, `contracts/tripbar-oracle/src/math.rs`, `contracts/tripbar-oracle/src/lib.rs`
- **Aggregate Test Files (3):** `contracts/tripbar-oracle/tests/storage_ttl.rs`, `contracts/tripbar-oracle/tests/math_proptest.rs`, `contracts/tripbar-oracle/tests/oracle_invariants.rs`

- **Dependency Manifest:** Uses hydrated workspace dependencies (`soroban-sdk = "30.0.0"`, `tripbar-sep40`, `proptest`).
- **Structural Craft Floor:** Non-panicking `record_checkpoint` returning `CheckpointOutcome`; `FeedSource { contract, feed_asset }` cross-variant pairing; `try_lastprice` / `try_decimals` fault isolation; `max_step_bps` velocity check inside `lastprice` and `check_and_trip`; `guardian_halt` (`TripReason::ManualGuardianHalt`); overflow-safe `U256` `ceil_div` spread math; Guardian non-floored timestamp clamping `effective_ts <= ledger_ts`; `extend_ttl(17_280, 518_400)` across instance + all persistent per-asset keys.
- **Re-plan if:** `soroban_sdk::U256` API signature in `soroban-sdk 30.0.0` requires helper refactoring or `proptest` uncovers an arithmetic edge case unresolvable within two fix attempts.

## Phase-Level Integration & Boot Gate

- **Zero-Mock & Real Composition Mandate:** All phase tests MUST run against real module composition, real host configuration, and real persistence without `unittest.mock`, `MagicMock`, `vi.mock`, `jest.mock`, `InMemory*` production stores, or `None`-wiring.
- **Phase Test Suite (3):** `contracts/tripbar-oracle/tests/storage_ttl.rs`, `contracts/tripbar-oracle/tests/math_proptest.rs`, `contracts/tripbar-oracle/tests/oracle_invariants.rs`
- **Runtime Smoke-Boot & DB Migration Gate:** Verify entrypoint startup against real `os.environ` / health probe and validate DB schema migrations when persistence files are touched.

```bash
# Run phase integration tests and entrypoint smoke-boot verification
```
