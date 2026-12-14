# Tripbar — GSD Implementation Slices & Execution Units

**Complexity Tier:** Tier 2/3 (26 core implementation files, 8 phases, 28 execution units)
**Domain Archetype:** `WEB3_PROTOCOL + FULLSTACK_PLATFORM`
**Authority:** `SYSTEM_ARCHITECTURE.md`
**Execution Engine:** Antigravity Native Orchestrator (`Gemini 4 Neon High` + `/orchestrator-craft-guard`) | Optional L2 (`/omp-auto-phase`)

> This document is the master specification compiled from validated
> sharded drafts under `.planning/drafts/`. Execute slices sequentially.

---


<!-- Shard Source: phases-01-03.md -->

### Phase 01 — Workspace Bootstrap, Shared Contracts & SEP-40 Wire Crate

- **Dependency Manifest:** Rust `>= 1.84` (`wasm32v1-none` target), `stellar-cli 30.0.1`, `soroban-sdk = "30.0.0"`, `proptest = "1.5"`, Node `>= 22.12`, `pnpm`, `@stellar/stellar-sdk = "17.4.0"`, `zod`, `@upstash/redis`, `tsx`, `vitest`, `@biomejs/biome`, `typescript`.
- **Structural Craft Floor:** Zero external `sep-40-oracle` (`^25.0.1`) dependency conflict; local `tripbar-sep40` compiled on `soroban-sdk 30.0.0`; split `loadPublicConfig()` from server-only loaders so Walking-Skeleton Smoke-Boot passes against real `process.env`; root `tokens.css` & `base.css` cleanly preserved for Phase `07` UI hydration.
- **Re-plan if:** Local Rust toolchain lacks `wasm32v1-none` and `rustup target add wasm32v1-none` fails, OR `soroban-sdk = "30.0.0"` fails to resolve from `crates.io`.

#### Execution Unit 01-01 — Workspace Manifests & Root Demo Scripts
- **Target Implementation Files:** `Cargo.toml`, `package.json`, `pnpm-workspace.yaml`
- **Target Test File (Write First):** `tests/unit/workspace-smoke.test.ts`
- **Dependencies:** none

**TDD Task:**
- **RED:** Write `tests/unit/workspace-smoke.test.ts` reading `Cargo.toml`, `package.json`, and `pnpm-workspace.yaml` directly from disk; assert `Cargo.toml` pins `soroban-sdk = "30.0.0"` with `[profile.release]` `opt-level = "z"` and `panic = "abort"`, `pnpm-workspace.yaml` declares `apps/*` and `packages/*` without `scripts`, and `package.json` defines `"demo"` and `"bootstrap:testnet"`. Run `pnpm vitest run tests/unit/workspace-smoke.test.ts` and observe failure before manifests exist.
- **GREEN:** Author `Cargo.toml`, `package.json`, and `pnpm-workspace.yaml`, install workspace tooling, and confirm `tests/unit/workspace-smoke.test.ts` passes with exit code `0`.

### Hard Technical Invariants & Formulas
- Rust workspace release profile MUST set `opt-level = "z"`, `overflow-checks = true`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, and `strip = "symbols"`.
- Zero `sep-40-oracle` external crate dependency in `[workspace.dependencies]`.

### Adversarial Test Cases
- Missing `[profile.release]` `overflow-checks = true` triggers explicit smoke failure.
- Presence of `"scripts"` inside `pnpm-workspace.yaml` fails workspace validation.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/workspace-smoke.test.ts
cargo metadata --no-deps --format-version 1 > /dev/null
```

#### Execution Unit 01-02 — Tooling Configs & Shared Package Manifest
- **Target Implementation Files:** `tsconfig.base.json`, `biome.json`, `packages/shared/package.json`
- **Target Test File (Write First):** `tests/unit/tooling-config.test.ts`
- **Dependencies:** `01-01`

**TDD Task:**
- **RED:** Write `tests/unit/tooling-config.test.ts` asserting `tsconfig.base.json` enables `"strict": true` and `"noUncheckedIndexedAccess": true`, `biome.json` enforces strict lint rules, and `packages/shared/package.json` exports `@tripbar/shared` cleanly. Observe failure before authoring files.
- **GREEN:** Create `tsconfig.base.json`, `biome.json`, and `packages/shared/package.json`; run `pnpm install` and verify `tests/unit/tooling-config.test.ts` and `pnpm biome check .` pass cleanly.

### Hard Technical Invariants & Formulas
- Strict TypeScript mode (`strict: true`, `noUncheckedIndexedAccess: true`) with zero `@ts-ignore` suppressions.

### Adversarial Test Cases
- Disabling `strict` or `noUncheckedIndexedAccess` in `tsconfig.base.json` fails `tooling-config.test.ts`.
- Unresolved workspace dependency in `packages/shared/package.json` fails `pnpm install`.

### GSD Execution & Verification Commands
```bash
pnpm install
pnpm vitest run tests/unit/tooling-config.test.ts
pnpm biome check tsconfig.base.json biome.json packages/shared/package.json
```

#### Execution Unit 01-03 — Split Real-Env Config, Zod Schemas & 10^14 Normalization
- **Target Implementation Files:** `packages/shared/src/config.ts`, `packages/shared/src/schemas.ts`, `packages/shared/src/normalize.ts`
- **Target Test File (Write First):** `tests/unit/config.test.ts`, `tests/unit/shared-core.test.ts`, `tests/unit/normalize.test.ts`
- **Dependencies:** `01-02`

**TDD Task:**
- **RED:** Write `tests/unit/config.test.ts`, `tests/unit/shared-core.test.ts`, and `tests/unit/normalize.test.ts` exercising real `process.env` parsing (`loadPublicConfig` resolving Reflector Testnet IDs, live Pyth Hermes IDs, and Etherfuse `USTRY` issuer `GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC`; `loadRelayerConfig({})` throwing `MissingEnvError`), Zod validation for `TelemetryResponse` / `ReplayRequest` / `ReplayProofResult` / `DeploymentsSchema`, and exact `BigInt` `normalizePriceTo1e14` (`decimals = 7/8/14/18`) + `ceilSpreadBps`. Observe failures prior to implementation.
- **GREEN:** Implement `packages/shared/src/config.ts`, `packages/shared/src/schemas.ts` (including `readDeploymentsManifest()`), and `packages/shared/src/normalize.ts`; run all 3 unit suites and `pnpm tsc --noEmit` to exit `0`.

### Hard Technical Invariants & Formulas
- Canonical fixed-point scale is `10^14`: `scaled = (raw * 10^14) / 10^decimals` for `decimals <= 14` and `raw / 10^(decimals - 14)` for `decimals > 14`, rejecting `raw <= 0n`.
- Ceiling spread formula: `spreadBps = ((maxP - minP) * 10000n + (medianP - 1n)) / medianP`.

### Adversarial Test Cases
- Zero or negative raw price throws `InvalidPriceError` instead of returning `0n`.
- Missing `RELAYER_SECRET_KEYS` & `OZ_CHANNELS_API_KEY` throws `MissingEnvError` in `loadRelayerConfig` without breaking `loadPublicConfig({})`.
- `MAINNET_REDSTONE_ORACLE_ID=""` resolves as `null` (`UNCONFIGURED`), never throwing on boot.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/config.test.ts tests/unit/shared-core.test.ts tests/unit/normalize.test.ts
pnpm tsc --noEmit
```

#### Execution Unit 01-04 — Local `tripbar-sep40` Soroban 30.0.0 Wire Crate
- **Target Implementation Files:** `crates/tripbar-sep40/Cargo.toml`, `crates/tripbar-sep40/src/lib.rs`
- **Target Test File (Write First):** `crates/tripbar-sep40/tests/wire_compat.rs`
- **Dependencies:** `01-01`

**TDD Task:**
- **RED:** Write `crates/tripbar-sep40/tests/wire_compat.rs` instantiating a minimal `#[contract]` implementing `PriceFeedTrait` inside `soroban_sdk::Env::default()` and invoking `PriceFeedClient` (`base`, `assets`, `decimals`, `resolution`, `price`, `prices`, `lastprice`) across both `Asset::Stellar(Address)` and `Asset::Other(Symbol)` variants. Observe compile/test failure before crate exists.
- **GREEN:** Implement `#![no_std]` `crates/tripbar-sep40/src/lib.rs` with `PriceData { price: i128, timestamp: u64 }`, `Asset { Stellar(Address), Other(Symbol) }`, and `#[contractclient(name = "PriceFeedClient")] pub trait PriceFeedTrait`; verify `cargo test -p tripbar-sep40` passes `100%`.

### Hard Technical Invariants & Formulas
- XDR struct field names and enum discriminant order (`Stellar(Address)` then `Other(Symbol)`) MUST match Stellar `SEP-40` wire layout verbatim.

### Adversarial Test Cases
- Calling `lastprice` on an unregistered `Asset::Stellar(Address)` returns `None` cleanly without panicking.
- `prices(asset, 0)` returns `None` when zero records are requested.

### GSD Execution & Verification Commands
```bash
cargo test -p tripbar-sep40
cargo clippy -p tripbar-sep40 --all-targets -- -D warnings
```

---

### Phase 02 — `TripbarOracle` Core Contract (Storage, Math & Circuit Breaker)

- **Dependency Manifest:** Uses hydrated workspace dependencies (`soroban-sdk = "30.0.0"`, `tripbar-sep40`, `proptest`).
- **Structural Craft Floor:** Non-panicking `record_checkpoint` returning `CheckpointOutcome`; `FeedSource { contract, feed_asset }` cross-variant pairing; `try_lastprice` / `try_decimals` fault isolation; `max_step_bps` velocity check inside `lastprice` and `check_and_trip`; `guardian_halt` (`TripReason::ManualGuardianHalt`); overflow-safe `U256` `ceil_div` spread math; Guardian non-floored timestamp clamping `effective_ts <= ledger_ts`; `extend_ttl(17_280, 518_400)` across instance + all persistent per-asset keys.
- **Re-plan if:** `soroban_sdk::U256` API signature in `soroban-sdk 30.0.0` requires helper refactoring or `proptest` uncovers an arithmetic edge case unresolvable within two fix attempts.

#### Execution Unit 02-01 — `TripbarOracle` State Types, `FeedSource` & All-Key TTL Helpers
- **Target Implementation Files:** `contracts/tripbar-oracle/Cargo.toml`, `contracts/tripbar-oracle/src/types.rs`
- **Target Test File (Write First):** `contracts/tripbar-oracle/tests/storage_ttl.rs`
- **Dependencies:** `01-04`

**TDD Task:**
- **RED:** Write `contracts/tripbar-oracle/tests/storage_ttl.rs` verifying `bump_all_asset_ttls` extends TTLs on instance storage AND all existing persistent keys (`Policy(Asset)`, `Circuit(Asset)`, `Checkpoint(Asset)`, `History(Asset)`), and verifying `History` ring buffer caps cleanly at `32` entries without unbounded storage growth. Observe test failure before implementation.
- **GREEN:** Author `contracts/tripbar-oracle/Cargo.toml` (`crate-type = ["lib", "cdylib"]`) and `contracts/tripbar-oracle/src/types.rs` with `FailMode`, `TripReason`, `FeedSource`, `CircuitState`, `AssetPolicy` (including `max_clamp_age_secs`), `SafeCheckpoint`, `CheckpointOutcome`, `OracleStatus`, `DataKey`, `OracleError`, and `bump_all_asset_ttls`; pass `cargo test -p tripbar-oracle --test storage_ttl`.

### Hard Technical Invariants & Formulas
- `INSTANCE_BUMP_THRESHOLD = 17_280`, `INSTANCE_BUMP_AMOUNT = 518_400`; `PERSISTENT_BUMP_THRESHOLD = 17_280`, `PERSISTENT_BUMP_AMOUNT = 518_400`.
- `MAX_HISTORY_RECORDS = 32` strictly bounded on every checkpoint append.

### Adversarial Test Cases
- Advancing ledger sequence by `17_000` ledgers and invoking `bump_all_asset_ttls` preserves every existing `DataKey` entry past `500_000` ledgers.
- Pushing `40` consecutive checkpoints retains only the newest `32` entries in `History(Asset)`.

### GSD Execution & Verification Commands
```bash
cargo test -p tripbar-oracle --test storage_ttl
```

#### Execution Unit 02-02 — Overflow-Safe Median, Spread BPS & Non-Floored Timestamp Math
- **Target Implementation Files:** `contracts/tripbar-oracle/src/math.rs`
- **Target Test File (Write First):** `contracts/tripbar-oracle/tests/math_proptest.rs`
- **Dependencies:** `02-01`

**TDD Task:**
- **RED:** Write `contracts/tripbar-oracle/tests/math_proptest.rs` using `proptest!` over randomized positive/zero/negative `i128` inputs (including `i128::MAX` overflow cases), `N = 2` midpoint and `N >= 3` trimmed-median slices, ceiling-rounded `spread_bps`, `step_bps`, and `clamp_ts(reported_ts, ledger_ts)` asserting `effective_ts <= ledger_ts` and zero panics. Observe failure prior to `math.rs`.
- **GREEN:** Implement pure `#![no_std]` `contracts/tripbar-oracle/src/math.rs` using `U256` / `checked_mul` for overflow-safe `ceil_div` BPS calculations and `normalize_to_14_decimals`; verify `cargo test -p tripbar-oracle --test math_proptest` passes all 256+ property cases.

### Hard Technical Invariants & Formulas
- `N = 2` midpoint: `(a + b) / 2` computed overflow-safely; `N >= 3` trimmed median drops lowest and highest reading before taking median of inner slice.
- `spread_bps = ceil_div((max_p - min_p) * 10_000, median_p)`; arithmetic overflow returns `Err(MathOverflow)` mapped to a circuit breach (never panics).

### Adversarial Test Cases
- `[1, i128::MAX]` produces valid midpoint without `i128` overflow panic and triggers breach on spread comparison.
- `reported_ts > ledger_ts` is rejected as future-dated during freshness check, and `clamp_ts` never emits `ts > ledger_ts`.

### GSD Execution & Verification Commands
```bash
cargo test -p tripbar-oracle --test math_proptest
```

#### Execution Unit 02-03 — `TripbarOracle` `PriceFeedTrait`, `guardian_halt` & Circuit Breaker
- **Target Implementation Files:** `contracts/tripbar-oracle/src/lib.rs`
- **Target Test File (Write First):** `contracts/tripbar-oracle/tests/oracle_invariants.rs`
- **Dependencies:** `02-01`, `02-02`

**TDD Task:**
- **RED:** Write `contracts/tripbar-oracle/tests/oracle_invariants.rs` exercising real `soroban-sdk` multi-contract testutils feeds: (1) cross-variant pairing (`Asset::Other` + `Asset::Stellar` via `FeedSource`), (2) trapping upstream feed handled gracefully via `try_lastprice` without reverting `TripbarOracle`, (3) `record_checkpoint` committing `CircuitState::Tripped` cleanly when first-ever call breaches, (4) `guardian_halt` latching `TripReason::ManualGuardianHalt` (`guardian.require_auth()`), (5) `lastprice` enforcing `max_step_bps` + `ClampToLastSafeTWAP` failing closed to `None` when baseline missing or `> max_clamp_age_secs`, (6) `reset_circuit` refusing while feeds diverge and succeeding once healed, and (7) `prices()` newest-first ordering capped at `32`. Observe failure prior to `lib.rs`.
- **GREEN:** Implement `contracts/tripbar-oracle/src/lib.rs` with full `PriceFeedTrait`, `init`, `register_asset`, `set_fail_mode`, `record_checkpoint`, `check_and_trip`, `guardian_halt`, `reset_circuit`, `get_status`, and Soroban events; run `cargo test -p tripbar-oracle` and `cargo clippy -p tripbar-oracle --all-targets -- -D warnings`.

### Hard Technical Invariants & Formulas
- Checks-Effects-Interactions (CEI) order on `reset_circuit`, `guardian_halt`, `check_and_trip`, and `record_checkpoint`.
- `record_checkpoint` NEVER panics on breach so `CircuitState::Tripped` + `extend_ttl` + `CircuitTripped` commit atomically.

### Adversarial Test Cases
- One of three upstream feeds traps on invocation: `2-of-3` quorum succeeds cleanly without reverting `TripbarOracle`.
- `guardian_halt` called by non-guardian fails auth; `reset_circuit` called while feeds still diverge returns `Err(FeedsStillDiverging)`.

### GSD Execution & Verification Commands
```bash
cargo test -p tripbar-oracle
cargo clippy -p tripbar-oracle --all-targets -- -D warnings
```

---

### Phase 03 — Proof Harness Contracts & WASM Build Gate

- **Dependency Manifest:** Rust `wasm32v1-none`, `stellar-cli 30.0.1`, `tsx`.
- **Structural Craft Floor:** `TripbarChaosFeed` enforces `caller.require_auth()` + allowlist + `extend_ttl`; `TripbarBlendProbe` queries `oracle.decimals()` dynamically (`try_decimals`) and runs atomic `execute_sandbox_replay` / `execute_sandbox_reset` in 1 single Testnet tx (`< 6s`); all 3 compiled `.wasm` files strictly `< 64 KB` enforced by `scripts/check-wasm-sizes.ts`.
- **Re-plan if:** Compiled WASM exceeds `64 KB` or `stellar contract build` hits an unsupported Wasm instruction.

#### Execution Unit 03-01 — `TripbarChaosFeed` Sandbox `SEP-40` Contract
- **Target Implementation Files:** `contracts/tripbar-chaos-feed/Cargo.toml`, `contracts/tripbar-chaos-feed/src/lib.rs`
- **Target Test File (Write First):** `contracts/tripbar-chaos-feed/tests/chaos_feed.rs`
- **Dependencies:** `01-04`

**TDD Task:**
- **RED:** Write `contracts/tripbar-chaos-feed/tests/chaos_feed.rs` asserting unauthorized callers panic on `set_sandbox_price`, authorized callers (e.g., `TripbarBlendProbe` / `CHAOS_ADMIN`) update `lastprice` & `decimals() == 14`, and `extend_ttl` keeps state alive. Observe failure before contract exists.
- **GREEN:** Implement `contracts/tripbar-chaos-feed/src/lib.rs` (`PriceFeedTrait`, `init`, `authorize_caller`, `set_sandbox_price` with `extend_ttl`); pass `cargo test -p tripbar-chaos-feed`.

### Hard Technical Invariants & Formulas
- Rejects `price <= 0` unless explicitly setting a valid sandbox test value; always requires `caller.require_auth()` and caller presence in allowlist.

### Adversarial Test Cases
- Unlisted `Address` attempting `set_sandbox_price` fails with `#ERR_UNAUTHORIZED_CALLER`.
- `prices(asset, 5)` returns latest pushed sandbox reading without panicking.

### GSD Execution & Verification Commands
```bash
cargo test -p tripbar-chaos-feed
```

#### Execution Unit 03-02 — `TripbarBlendProbe` Dynamic-Decimals Borrow & Atomic Replay
- **Target Implementation Files:** `contracts/tripbar-blend-probe/Cargo.toml`, `contracts/tripbar-blend-probe/src/lib.rs`
- **Target Test File (Write First):** `contracts/tripbar-blend-probe/tests/blend_probe_integration.rs`
- **Dependencies:** `02-03`, `03-01`

**TDD Task:**
- **RED:** Write `contracts/tripbar-blend-probe/tests/blend_probe_integration.rs` testing `simulate_borrow` and `probe_comparison` across `decimals = 7`, `8`, and `14`, rejecting `None`, `price <= 0`, and stale timestamps while approving healthy collateralized borrows. Observe failure prior to `lib.rs`.
- **GREEN:** Implement `contracts/tripbar-blend-probe/src/lib.rs` (`simulate_borrow`, `probe_comparison`, `execute_sandbox_replay`, `execute_sandbox_reset`); pass `cargo test -p tripbar-blend-probe --test blend_probe_integration`.

### Hard Technical Invariants & Formulas
- Collateral valuation uses protocol-favoring **floor** division: `(collateral_amount * price) / 10^oracle.decimals()`.

### Adversarial Test Cases
- Stale `PriceData` (`ledger_ts - price.timestamp > max_age`) is rejected atomically in `simulate_borrow`.
- Oracle returning `decimals = 7` vs `14` produces identical USD borrow capacity.

### GSD Execution & Verification Commands
```bash
cargo test -p tripbar-blend-probe --test blend_probe_integration
```

#### Execution Unit 03-03 — YieldBlox Atomic Replay Suite & `<64 KB` WASM Size Gate
- **Target Implementation Files:** `scripts/check-wasm-sizes.ts`
- **Target Test File (Write First):** `contracts/tripbar-blend-probe/tests/yieldblox_replay.rs`
- **Dependencies:** `03-02`

**TDD Task:**
- **RED:** Write `contracts/tripbar-blend-probe/tests/yieldblox_replay.rs` registering `TripbarOracle`, `TripbarChaosFeed`, and a live baseline `SEP-40` feed in `Env::default()`; assert `execute_sandbox_replay` spikes `EURC` (`1.05 -> 100.00`), latches `TripbarOracle`, and returns `unprotected_approved == true` vs `tripbar_approved == false` atomically, and assert `execute_sandbox_reset` heals and clears the circuit cleanly. Observe initial failure before finalizing WASM build checks.
- **GREEN:** Implement `scripts/check-wasm-sizes.ts`, run `cargo test --workspace`, run `stellar contract build`, and run `pnpm tsx scripts/check-wasm-sizes.ts` confirming all 3 `.wasm` binaries pass `< 64 KB`.

### Hard Technical Invariants & Formulas
- Every compiled release `.wasm` (`tripbar_oracle.wasm`, `tripbar_chaos_feed.wasm`, `tripbar_blend_probe.wasm`) MUST be strictly `< 65_536` bytes.

### Adversarial Test Cases
- Attempting `execute_sandbox_reset` with a still-divergent `heal_price_1e14` fails inside `TripbarOracle::reset_circuit`.
- `check-wasm-sizes.ts` exits non-zero if any `.wasm` binary is missing or `>= 65_536` bytes.

### GSD Execution & Verification Commands
```bash
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
stellar contract build
pnpm tsx scripts/check-wasm-sizes.ts
```


<!-- Shard Source: phases-04-06.md -->

### Phase 04 — Live Network Feed Probe, Idempotent Deploy & 15-Tx Seeding

- **Dependency Manifest:** `@stellar/stellar-sdk = "17.4.0"`, `stellar-cli 30.0.1`, `tsx`, `zod`.
- **Structural Craft Floor:** Verify live Testnet Reflector `EURC` (`CCSSO...`) & `XLM` (`CCYOZ...`) + Pyth Hermes feeds before spending a single deployment tx; incremental/idempotent `deployments/testnet.json` persistence with Friendbot balance check + 429 backoff; 12–15 genuine Testnet txs verified `200 OK` on Stellar Expert.
- **Re-plan if:** Testnet Reflector FX (`CCSSO...`) stops returning `EURC` live on Testnet, OR Stellar Testnet RPC / Friendbot experiences sustained outage (`Class B`).

#### Execution Unit 04-01 — Live Reflector Testnet & Pyth Hermes Pre-Deploy Probe
- **Target Implementation Files:** `scripts/probe-live-feeds.ts`
- **Target Test File (Write First):** `tests/integration/live-feeds-probe.test.ts`
- **Dependencies:** `01-03`, `03-03`

**TDD Task:**
- **RED:** Write `tests/integration/live-feeds-probe.test.ts` asserting `probeLiveFeeds()` returns positive normalized `10^14` prices and valid timestamps from live Testnet Reflector Crypto (`CCYOZ...` `XLM`/`USDC`), live Testnet Reflector FX (`CCSSO...` `EURC`), and live Pyth Hermes IDs, plus live Mainnet Etherfuse `USTRY` (`GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC`) issuer flags (`clawback = true`). Observe failure prior to `probe-live-feeds.ts`.
- **GREEN:** Implement `scripts/probe-live-feeds.ts` (`rpc.Server.simulateTransaction` read-only `lastprice` + Pyth Hermes fetch + Horizon `USTRY` check); pass `pnpm tsx scripts/probe-live-feeds.ts` and `tests/integration/live-feeds-probe.test.ts`.

### Hard Technical Invariants & Formulas
- Uses `@stellar/stellar-sdk` `rpc.Server` (never legacy `SorobanRpc`) and `4.5s` `AbortSignal.timeout` bounds per HTTP request.

### Adversarial Test Cases
- Missing or stale upstream feed returns explicit structured `ProbeFailure` status rather than fabricating a synthetic price.
- Non-matching asset issuer on Horizon does not get confused with Etherfuse `USTRY` (`GCRYU...MYWC`).

### GSD Execution & Verification Commands
```bash
pnpm tsx scripts/probe-live-feeds.ts
pnpm vitest run tests/integration/live-feeds-probe.test.ts
```

#### Execution Unit 04-02 — Idempotent Testnet Contract Deploy & Registration
- **Target Implementation Files:** `scripts/bootstrap-testnet.ts`, `deployments/testnet.json`
- **Target Test File (Write First):** `tests/integration/testnet-deploy.test.ts`
- **Dependencies:** `04-01`

**TDD Task:**
- **RED:** Write `tests/integration/testnet-deploy.test.ts` asserting `deployments/testnet.json` parses cleanly via `DeploymentsSchema`, contains valid `C...` contract IDs for `tripbarOracle`, `tripbarChaosFeed`, and `tripbarBlendProbe`, and records deploy/init/authorize/register transaction hashes. Observe failure before deployment.
- **GREEN:** Implement `scripts/bootstrap-testnet.ts` (checks account XLM balance before Friendbot calls with 429 backoff, skips contracts already recorded in `deployments/testnet.json`, deploys/initializes all 3 WASMs, authorizes `TripbarBlendProbe` on `TripbarChaosFeed`, registers `EURC` on `CCSSO...` + `XLM` on `CCYOZ...`, saves incrementally); execute `pnpm bootstrap:testnet` and pass `tests/integration/testnet-deploy.test.ts`.

### Hard Technical Invariants & Formulas
- Writes `deployments/testnet.json` atomically after each contract deploy/init so re-running after a partial network hiccup never orphans one-time `init()` contracts.
- Never commits any secret key (`S...`) inside `deployments/testnet.json`.

### Adversarial Test Cases
- Re-running `bootstrap-testnet.ts` when `deployments/testnet.json` already contains valid `C...` IDs skips re-deployment idempotently.
- Friendbot HTTP `429` triggers bounded exponential backoff rather than crashing immediately.

### GSD Execution & Verification Commands
```bash
pnpm bootstrap:testnet
pnpm vitest run tests/integration/testnet-deploy.test.ts
```

#### Execution Unit 04-03 — 15-Transaction Testnet Proof Seeding & 200 OK Verification
- **Target Implementation Files:** `scripts/seed-testnet-proofs.ts`
- **Target Test File (Write First):** `tests/integration/testnet-bootstrap.test.ts`
- **Dependencies:** `04-02`

**TDD Task:**
- **RED:** Write `tests/integration/testnet-bootstrap.test.ts` asserting `deployments/testnet.json` holds `>= 12` distinct Testnet transaction hashes covering healthy checkpoints, divergence trips, BlendProbe comparisons, and clean resets, each resolving with `https://stellar.expert/explorer/testnet/tx/...` and confirmed on Testnet RPC. Observe failure prior to seeding.
- **GREEN:** Implement `scripts/seed-testnet-proofs.ts` (executes 6 healthy checkpoints, 3 divergence trips, 2 BlendProbe comparisons, 2 clean resets, and appends verified hashes/URLs into `deployments/testnet.json`); run it and pass `tests/integration/testnet-bootstrap.test.ts`.

### Hard Technical Invariants & Formulas
- Every recorded `txHash` MUST return `status === "SUCCESS"` from Testnet Soroban `getTransaction(hash)` and HTTP `200 OK` on Stellar Expert.

### Adversarial Test Cases
- Incomplete seeding (`< 12` distinct txs) fails `testnet-bootstrap.test.ts`.
- Duplicate tx hashes in `bootstrapTransactions` fail uniqueness assertion.

### GSD Execution & Verification Commands
```bash
pnpm tsx scripts/seed-testnet-proofs.ts
pnpm vitest run tests/integration/testnet-bootstrap.test.ts
```

---

### Phase 05 — Live Off-Chain Risk Plane & Upstash 15s SWR Telemetry Engine

- **Dependency Manifest:** `@stellar/stellar-sdk = "17.4.0"`, `@upstash/redis`, `zod`.
- **Structural Craft Floor:** Real Horizon `/order_book` 2%-depth + `/assets` issuer flags (live `USTRY` `clawback=true, revocable=true`) + Pyth Hermes + Reflector `SEP-40` + Soroban `getLedgerEntries` TTL (`Promise.allSettled` partial degradation, zero fabricated fallback prices); Upstash Redis 15s SWR cache + local Redis-free CLI support.
- **Re-plan if:** Horizon or Pyth Hermes changes JSON response shape, OR Upstash Redis connectivity fails in production config.

#### Execution Unit 05-01 — Reflector SEP-40 & Pyth Hermes Live Feed Readers
- **Target Implementation Files:** `packages/stellar-client/package.json`, `packages/stellar-client/src/feeds.ts`
- **Target Test File (Write First):** `tests/unit/oracle-feeds.test.ts`
- **Dependencies:** `01-03`, `04-03`

**TDD Task:**
- **RED:** Write `tests/unit/oracle-feeds.test.ts` validating `fetchReflectorPrices`, `fetchPythPrices`, optional `MAINNET_REDSTONE_ORACLE_ID` returning `UNCONFIGURED` when blank, and `4.5s` `AbortSignal.timeout` degradation (`feedStatus: "DEGRADED"`). Observe failure prior to `feeds.ts`.
- **GREEN:** Create `packages/stellar-client/package.json` and `packages/stellar-client/src/feeds.ts` using `@stellar/stellar-sdk` `rpc.Server` and `fetch`; pass `pnpm vitest run tests/unit/oracle-feeds.test.ts`.

### Hard Technical Invariants & Formulas
- All 6 live-verified Pyth Hermes feed IDs (`XLM`, `USDC`, `EURC`, `FX.EUR`, `BTC`, `ETH`) map cleanly to canonical asset descriptors and normalize via `normalizePriceTo1e14`.

### Adversarial Test Cases
- Pyth Hermes returning `price = "0"` or negative `expo` mismatch fails cell validation and marks `DEGRADED` without crashing matrix.
- Blank `MAINNET_REDSTONE_ORACLE_ID` returns `UNCONFIGURED` cleanly.

### GSD Execution & Verification Commands
```bash
pnpm install
pnpm vitest run tests/unit/oracle-feeds.test.ts
```

#### Execution Unit 05-02 — Horizon SDEX 2% Depth, RWA Issuer Flags & RPC TTL Probes
- **Target Implementation Files:** `packages/stellar-client/src/horizon-ttl.ts`
- **Target Test File (Write First):** `tests/unit/horizon-ttl.test.ts`
- **Dependencies:** `05-01`

**TDD Task:**
- **RED:** Write `tests/unit/horizon-ttl.test.ts` asserting `computeTwoPercentDepthUsd` against Horizon `/order_book` bid/ask ladders, `extractIssuerFlags` detecting `auth_clawback_enabled` & `auth_revocable` on `USTRY` (`GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC`), and `computeRemainingTtlLedgers` handling archived (`<= 0`) vs active entries. Observe failure prior to `horizon-ttl.ts`.
- **GREEN:** Implement `packages/stellar-client/src/horizon-ttl.ts`; pass `pnpm vitest run tests/unit/horizon-ttl.test.ts`.

### Hard Technical Invariants & Formulas
- `sdexTwoPercentDepthUsd` sums ask/bid volume within `[mid * 0.98, mid * 1.02]` and returns the conservative minimum side in USD (`Math.min(bidDepthUsd, askDepthUsd)`).
- `oracleTtlLedgers = max(0, liveUntilLedgerSeq - latestLedger)`.

### Adversarial Test Cases
- Empty SDEX order book (`bids: []` or `asks: []`) returns `0` depth cleanly (never `NaN` or `Infinity`).
- Expired contract ledger entry (`liveUntilLedgerSeq <= latestLedger`) yields `0` ledgers rather than negative counts.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/horizon-ttl.test.ts
```

#### Execution Unit 05-03 — Risk Matrix Aggregator & Upstash 15s SWR Cache
- **Target Implementation Files:** `packages/stellar-client/src/risk.ts`
- **Target Test File (Write First):** `tests/unit/risk-plane.test.ts`
- **Dependencies:** `05-01`, `05-02`

**TDD Task:**
- **RED:** Write `tests/unit/risk-plane.test.ts` verifying `getTelemetrySnapshot` combines live feeds + Horizon depth/flags + Soroban TTL + `TripbarOracle::get_status`, stamps deterministic `SHA-256` `snapshotHash`, returns `cacheStatus: "HIT"` within 15s on Upstash, and degrades gracefully to direct RPC fetch when `UPSTASH_REDIS_REST_URL` is unset locally. Observe failure prior to `risk.ts`.
- **GREEN:** Implement `packages/stellar-client/src/risk.ts` with `Promise.allSettled` resilience and Upstash 15s SWR / 120s stale cache; pass `pnpm vitest run tests/unit/risk-plane.test.ts`.

### Hard Technical Invariants & Formulas
- Cache TTLs: `15s` fresh (`tripbar:telemetry:v1`), `120s` stale fallback (`cacheStatus: "STALE"`, `degraded: true`), `SHA-256` computed over sorted canonical rows.

### Adversarial Test Cases
- Partial upstream failure (`Promise.allSettled` rejected leg) preserves healthy rows and flags `degraded: true`.
- Unconfigured `UPSTASH_REDIS_REST_URL` switches transparently to direct RPC read mode for local `pnpm demo`.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/risk-plane.test.ts
pnpm tsc --noEmit
```

---

### Phase 06 — Dual-Signer Relayer & `tripbar` CLI

- **Dependency Manifest:** `@stellar/stellar-sdk = "17.4.0"`, `@upstash/redis`, `zod`, `tsx`.
- **Structural Craft Floor:** Clean separation between Soroban `tx-builder.ts` (`simulateTransaction` + `assembleTransaction` + `authorizeEntry`), `relayer.ts` (OZ Channels REST + 3-account Redis `PX 20000 NX` leased fallback + `tx_bad_seq` retry + `< 50 XLM` diagnostic), and `packages/cli/src/index.ts`; bounded `pollTransaction` (`<= 8.5s` serverless / `18s` CLI).
- **Re-plan if:** `@stellar/stellar-sdk 17.4.0` `authorizeEntry` API signature differs from verified reference, OR OZ Channels REST requires a custom auth header.

#### Execution Unit 06-01 — Soroban XDR Simulator & Dual-Signer `authorizeEntry` Builder
- **Target Implementation Files:** `packages/stellar-client/src/tx-builder.ts`
- **Target Test File (Write First):** `tests/unit/tx-builder.test.ts`
- **Dependencies:** `01-03`, `04-02`

**TDD Task:**
- **RED:** Write `tests/unit/tx-builder.test.ts` verifying `buildSandboxReplayTx` and `buildSandboxResetTx` build `TransactionBuilder` envelopes with `channelPubkey` as `sourceAccount`, invoke `simulateTransaction`, and attach Soroban `authorizeEntry` signatures for `CHAOS_ADMIN` / `SANDBOX_GUARDIAN` distinct from the outer channel signer. Observe failure before `tx-builder.ts`.
- **GREEN:** Implement `packages/stellar-client/src/tx-builder.ts`; pass `pnpm vitest run tests/unit/tx-builder.test.ts`.

### Hard Technical Invariants & Formulas
- Never build a Soroban write tx without `simulateTransaction` -> `assembleTransaction` -> `authorizeEntry` (when inner auth differs from outer channel `sourceAccount`).

### Adversarial Test Cases
- Failed simulation (`Api.isSimulationError`) throws typed `SimulationFailedError` with diagnostic message before signing.
- Invalid Stellar address or `price <= 0n` rejected before RPC call.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/tx-builder.test.ts
```

#### Execution Unit 06-02 — OZ Channels & 3-Account Redis-Leased Relayer
- **Target Implementation Files:** `packages/stellar-client/src/relayer.ts`
- **Target Test File (Write First):** `tests/integration/relayer-lease.test.ts`
- **Dependencies:** `06-01`

**TDD Task:**
- **RED:** Write `tests/integration/relayer-lease.test.ts` testing Redis channel-lease key/TTL formatting (`tripbar:channel:lease:<idx>`, `PX 20000 NX`), OZ Channels REST -> 3-account pool fallback on HTTP `>= 500`, `tx_bad_seq` single retry, `< 50 XLM` `FRIEND_BOT_TOPUP_REQUIRED` guard, and bounded `pollTransaction` timeout enforcement (`<= 8.5s`). Observe failure prior to `relayer.ts`.
- **GREEN:** Implement `packages/stellar-client/src/relayer.ts`; pass `pnpm vitest run tests/integration/relayer-lease.test.ts`.

### Hard Technical Invariants & Formulas
- Lease acquisition uses Redis `SET key token PX 20000 NX` and Lua compare-and-delete release so concurrent requests never hijack another worker's channel slot.

### Adversarial Test Cases
- Channel pool exhaustion (all slots leased) fails fast with `429 / CHANNEL_BUSY` rather than hanging past Vercel's `10s` limit.
- OZ Channels HTTP `503` transitions transparently to 3-account leased channel pool.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/integration/relayer-lease.test.ts
```

#### Execution Unit 06-03 — `tripbar` CLI (`status`, `probe`, `replay`)
- **Target Implementation Files:** `packages/cli/package.json`, `packages/cli/src/index.ts`
- **Target Test File (Write First):** `tests/integration/cli-smoke.test.ts`
- **Dependencies:** `05-03`, `06-02`

**TDD Task:**
- **RED:** Write `tests/integration/cli-smoke.test.ts` running `tripbar status --json` and `tripbar probe EURC:TESTNET_FX` against live public/Testnet endpoints and asserting valid JSON/tabular output with exit code `0`. Observe failure prior to CLI implementation.
- **GREEN:** Create `packages/cli/package.json` and `packages/cli/src/index.ts` (`status`, `probe`, `replay`); pass `pnpm vitest run tests/integration/cli-smoke.test.ts`.

### Hard Technical Invariants & Formulas
- `tripbar status --json` output MUST parse cleanly against `TelemetryResponseSchema` from `@tripbar/shared`.

### Adversarial Test Cases
- Unknown subcommand or invalid `--scenario` exits with non-zero code and concise usage help.

### GSD Execution & Verification Commands
```bash
pnpm install
pnpm vitest run tests/integration/cli-smoke.test.ts
pnpm tsx packages/cli/src/index.ts status --json
```


<!-- Shard Source: phases-07-08.md -->

### Phase 07 — Hallmark `Wayfind` Operational UI & Rate-Limited API Routes

- **Dependency Manifest:** `next`, `react`, `react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `@phosphor-icons/react` (`apps/web/package.json`).
- **Structural Craft Floor:** Locked Hallmark **`Wayfind`** (`OPERATE` mode) theme — `/* Hallmark · Wayfind */` on line 1 of `apps/web/src/app/globals.css`, `@import "tailwindcss";`, `@import "./tokens.css";`, `@import "./base.css" layer(base);` (`tokens.css` & `base.css` inside `apps/web/src/app/`); `@phosphor-icons/react` single icon family; max 3 bounded cards across `1440px` and `375px` viewports; open `divide-y` `tabular-nums` Risk Matrix table (`overflow-x-auto` on mobile); explicit transitions only (zero `transition-all`); `sloplint.mjs --scope app --tier floor` and `audit-ui-slop.mjs` exit `0`.
- **Re-plan if:** `sloplint.mjs` or `audit-ui-slop.mjs` flags a Hallmark token mismatch or `next build` fails on Tailwind v4 CSS imports.

#### Execution Unit 07-01 — Upstash IP Rate Limiter, Idempotency & Next.js API Routes
- **Target Implementation Files:** `apps/web/src/lib/rate-limit.ts`, `apps/web/src/app/api/telemetry/route.ts`, `apps/web/src/app/api/sandbox/replay/route.ts`
- **Target Test File (Write First):** `tests/integration/api-telemetry.test.ts`, `tests/integration/api-replay.test.ts`
- **Dependencies:** `05-03`, `06-02`

**TDD Task:**
- **RED:** Write `tests/integration/api-telemetry.test.ts` and `tests/integration/api-replay.test.ts` validating `GET /api/telemetry` Zod response contract (`TelemetryResponse`) and `POST /api/sandbox/replay` input validation (`400` on invalid payload, `429` when sliding window `5/min` exceeded, `120s` idempotency cache hit, zero secret leakage). Observe failure prior to route creation.
- **GREEN:** Implement `apps/web/src/lib/rate-limit.ts` and both Next.js route handlers with structured JSON logs (`{ route, requestId, cacheStatus, latencyMs, txHash }`); pass `pnpm vitest run tests/integration/api-telemetry.test.ts tests/integration/api-replay.test.ts`.

### Hard Technical Invariants & Formulas
- Replay rate limit: `REPLAY_RATE_LIMIT_PER_MIN = 5` per `SHA-256(clientIp)` in `60s` sliding window; idempotency TTL `120s`.
- Zero `S...` secret strings or `ORACLE_ADMIN_SECRET_KEY` references in API responses or logs.

### Adversarial Test Cases
- Sending malformed JSON or unsupported `scenario` returns HTTP `400` with Zod error summary.
- 6th replay request inside `60s` from same IP returns HTTP `429` with `Retry-After` header.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/integration/api-telemetry.test.ts tests/integration/api-replay.test.ts
```

#### Execution Unit 07-02 — Web Package Manifest & Relocated Hallmark `Wayfind` Tokens
- **Target Implementation Files:** `apps/web/package.json`, `apps/web/src/app/tokens.css`, `apps/web/src/app/base.css`
- **Target Test File (Write First):** `tests/unit/wayfind-tokens.test.ts`
- **Dependencies:** `01-02`

**TDD Task:**
- **RED:** Write `tests/unit/wayfind-tokens.test.ts` asserting `apps/web/package.json` declares `next`, `react`, `@phosphor-icons/react`, and `tailwindcss` (with zero `lucide-react`), and both `tokens.css` and `base.css` exist inside `apps/web/src/app/` containing Hallmark `Wayfind` `--color-paper` / `--color-ink` / `--color-accent` tokens. Observe failure before relocating tokens and adding web manifest.
- **GREEN:** Author `apps/web/package.json`, relocate root `tokens.css` & `base.css` into `apps/web/src/app/`, run `pnpm install`, and pass `tests/unit/wayfind-tokens.test.ts`.

### Hard Technical Invariants & Formulas
- Surface Mode: `OPERATE` · Hallmark Theme: `Wayfind` · Hero Weapon: `editorial` (Hairline Telemetry & Keyboard-First Table Workspace, zero forced 3D/GSAP bloat).
- Single Icon Family: `@phosphor-icons/react` exclusively.

### Adversarial Test Cases
- Presence of `lucide-react` in `apps/web/package.json` fails single-icon-family check.
- Missing `--color-paper` or `--color-ink` custom property fails token validation.

### GSD Execution & Verification Commands
```bash
pnpm install
pnpm vitest run tests/unit/wayfind-tokens.test.ts
```

#### Execution Unit 07-03 — Hallmark `Wayfind` CSS Entrypoint & `Chivo Mono` App Shell
- **Target Implementation Files:** `apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx`
- **Target Test File (Write First):** `tests/unit/wayfind-layout.test.ts`
- **Dependencies:** `07-02`

**TDD Task:**
- **RED:** Write `tests/unit/wayfind-layout.test.ts` asserting `apps/web/src/app/globals.css` line 1 is `/* Hallmark · Wayfind */`, imports `@import "tailwindcss";`, `@import "./tokens.css";`, and `@import "./base.css" layer(base);`, contains zero `transition-all` or synthetic waiver comments, and `layout.tsx` binds `Chivo_Mono` (`next/font/google`). Observe failure prior to authoring `globals.css` & `layout.tsx`.
- **GREEN:** Author `apps/web/src/app/globals.css` and `apps/web/src/app/layout.tsx`; pass `tests/unit/wayfind-layout.test.ts`.

### Hard Technical Invariants & Formulas
- Line 1 of `apps/web/src/app/globals.css` MUST equal `/* Hallmark · Wayfind */`.
- Zero synthetic waivers (`Hallmark · dismissed` / `waive`), zero `transition-all`, zero `#090D16` / `#38BDF8` dark-slate clichés.

### Adversarial Test Cases
- Inserting `transition-all` or moving `@import "tailwindcss";` above the Hallmark stamp fails `wayfind-layout.test.ts`.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/wayfind-layout.test.ts
node "C:/Users/PC/.gemini/config/skills/hallmark/scripts/sloplint.mjs" apps/web/src --scope app --tier floor
```

#### Execution Unit 07-04 — `HeaderStatusBar` & Open Hairline `RiskMatrixTable`
- **Target Implementation Files:** `apps/web/src/components/HeaderStatusBar.tsx`, `apps/web/src/components/RiskMatrixTable.tsx`
- **Target Test File (Write First):** `tests/unit/risk-matrix-table.test.tsx`
- **Dependencies:** `07-01`, `07-03`

**TDD Task:**
- **RED:** Write `tests/unit/risk-matrix-table.test.tsx` rendering `HeaderStatusBar` and `RiskMatrixTable` with real `TelemetryResponse` fixture; assert `tabular-nums` alignment, `CLAWBACK` / `REVOCABLE` / `AUTH` issuer-flag badges on `USTRY`, `UNCONFIGURED` / `DEGRADED` status pills, copyable `SEP-40` Contract ID, and `overflow-x-auto` hairline `divide-y` rows (zero per-row card wrappers). Observe failure before components exist.
- **GREEN:** Implement `HeaderStatusBar.tsx` and `RiskMatrixTable.tsx` using `@phosphor-icons/react` and Hallmark `Wayfind` utilities (`bg-paper`, `text-ink`, `border-rule`, `bg-accent`); pass `pnpm vitest run tests/unit/risk-matrix-table.test.tsx`.

### Hard Technical Invariants & Formulas
- Anti-Card-Soup Floor: `RiskMatrixTable` renders as an open hairline editorial table (`divide-y`, `tabular-nums`, horizontal scroll on `375px` mobile), NEVER as per-row cards.
- Transitions use explicit property names only (`transition-colors duration-150`, `transition-opacity duration-150`).

### Adversarial Test Cases
- Row with `degraded: true` or `feedStatus: "UNCONFIGURED"` displays crisp status pill without rendering `NaN` or `$0.00`.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/risk-matrix-table.test.tsx
node "C:/Users/PC/.gemini/config/skills/hallmark/scripts/sloplint.mjs" apps/web/src --scope app --tier floor
```

#### Execution Unit 07-05 — `ReplaySandboxPanel` & Server-Hydrated Root Page
- **Target Implementation Files:** `apps/web/src/components/ReplaySandboxPanel.tsx`, `apps/web/src/app/page.tsx`
- **Target Test File (Write First):** `tests/unit/replay-sandbox.test.tsx`
- **Dependencies:** `07-01`, `07-04`

**TDD Task:**
- **RED:** Write `tests/unit/replay-sandbox.test.tsx` asserting `ReplaySandboxPanel` explicitly badges `TripbarChaosFeed` as Testnet Attack Sandbox, exposes 1-click *"Replay YieldBlox-Pattern 100x Spike on Testnet EURC ($1.05 -> $100)"* and *"Reset Sandbox Circuit"* controls, displays side-by-side `TripbarBlendProbe` verdicts + `stellar.expert/explorer/testnet/tx/...` links, and respects the `<= 3` bounded card ceiling on `page.tsx`. Observe failure prior to implementation.
- **GREEN:** Implement `ReplaySandboxPanel.tsx` and server-hydrated `apps/web/src/app/page.tsx` (0% empty state via live Risk Plane + `deployments/testnet.json` bootstrap ledger strip); pass `pnpm vitest run tests/unit/replay-sandbox.test.tsx`, `sloplint.mjs`, and `audit-ui-slop.mjs`.

### Hard Technical Invariants & Formulas
- Maximum `3` bounded cards per viewport across both `1440px` desktop and `375px` mobile (`HeaderStatusBar` strip + open `RiskMatrixTable` + bottom `ReplaySandboxPanel` & `Bootstrap Ledger Strip` bounded containers).
- Truth-in-UI: `TripbarChaosFeed` Testnet Sandbox badge visually distinct from Live Mainnet/Testnet Reflector & Horizon telemetry.

### Adversarial Test Cases
- Attempting a double-click replay reuses the pending state without emitting duplicate concurrent requests (`idempotencyKey`).
- `sloplint.mjs` and `audit-ui-slop.mjs` exit `0` with zero card-soup or palette violations.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/replay-sandbox.test.tsx
node "C:/Users/PC/.gemini/config/skills/hallmark/scripts/sloplint.mjs" apps/web/src --scope app --tier floor
node "C:/Users/PC/.gemini/config/skills/gemini-ui-director/scripts/audit-ui-slop.mjs" --target .
```

---

### Phase 08 — Formal Verification, Submission Docs/CI, E2E Smoke-Boot & Critic Gate

- **Dependency Manifest:** Uses installed `orchestrator-craft-guard` scripts (`property-checker.mjs`, `verify_delivery.py`), `hallmark/scripts/sloplint.mjs`, `gemini-ui-director/scripts/audit-ui-slop.mjs`, and `apps/web/next.config.ts`.
- **Structural Craft Floor:** 6-property formal state verification (`property-checker.mjs` exit `0`); judge-grade `README.md` with 1-command `pnpm demo` & explicit diff table vs `soroban-oracle-safety` / `Templar-Protocol`; `.env.example`, `.gitignore`, and `.github/workflows/ci.yml` verified; production `next build` with `outputFileTracingIncludes` for `deployments/testnet.json`; all 3 Soroban WASMs `< 64 KB`; `verify_delivery.py --target .` exit `0`; fresh `Model="flash"` Critic sign-off on `git diff` + localhost `375px` & `1440px` browser QA.
- **Re-plan if:** Any formal property fails, `next build` misses traced `deployments/testnet.json`, or `verify_delivery.py` / Fresh Flash Critic identifies a `CRITICAL` or `HIGH` defect after two fix attempts.

#### Execution Unit 08-01 — 6-Property Explicit-State Formal Verification Suite
- **Target Implementation Files:** `verify/tripbar-invariants.check.mjs`
- **Target Test File (Write First):** `tests/unit/property-gate.test.ts`
- **Dependencies:** `01-03`, `06-02`

**TDD Task:**
- **RED:** Write `tests/unit/property-gate.test.ts` asserting the pure TypeScript `Tripbar` circuit-breaker & channel-lease state-transition model violates zero invariants across reachable states (quorum loss latches `Tripped`, `guardian_halt` latches `ManualGuardianHalt`, `reset_circuit` refuses while spread `> max_deviation_bps`, `ClampToLastSafeTWAP` expires to `None` past `max_clamp_age_secs`, channel lease cannot double-allocate). Observe initial failure prior to finalizing model checks.
- **GREEN:** Author `verify/tripbar-invariants.check.mjs` conforming to `property-checker.mjs`; run `node "$HOME/.gemini/config/skills/orchestrator-craft-guard/scripts/property-checker.mjs" verify/tripbar-invariants.check.mjs` and `pnpm vitest run tests/unit/property-gate.test.ts`.

### Hard Technical Invariants & Formulas
- All 6 explicit-state properties (Safety, No-Double-Lease, Reset-Refusal-Under-Divergence, Clamp-Expiry-Fail-Closed, Monotonic-Timestamp-Bound, Liveness-Recovery) MUST pass `property-checker.mjs`.

### Adversarial Test Cases
- Injecting a counterfactual state where `reset_circuit` succeeds while `spreadBps > maxDeviationBps` triggers immediate property failure.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/property-gate.test.ts
node "C:/Users/PC/.gemini/config/skills/orchestrator-craft-guard/scripts/property-checker.mjs" verify/tripbar-invariants.check.mjs
```

#### Execution Unit 08-02 — Normative `.env.example`, `.gitignore` & GitHub Actions CI
- **Target Implementation Files:** `.env.example`, `.gitignore`, `.github/workflows/ci.yml`
- **Target Test File (Write First):** `tests/unit/ci-env-hygiene.test.ts`
- **Dependencies:** `01-02`, `04-03`

**TDD Task:**
- **RED:** Write `tests/unit/ci-env-hygiene.test.ts` asserting `.env.example` matches `SYSTEM_ARCHITECTURE.md §7.3` with zero real Stellar secret keys (`S...` values forbidden), `.gitignore` excludes `.env*`, `target/`, `node_modules/`, and `.next/`, and `.github/workflows/ci.yml` executes `cargo test --workspace`, `stellar contract build`, `pnpm tsc --noEmit`, `pnpm vitest run`, and `pnpm --filter web build`. Observe failure before authoring files.
- **GREEN:** Author `.env.example`, `.gitignore`, and `.github/workflows/ci.yml`; pass `pnpm vitest run tests/unit/ci-env-hygiene.test.ts`.

### Hard Technical Invariants & Formulas
- Zero secret keys (`S[A-Z0-9]{55}`) anywhere in `.env.example`, `.github/workflows/ci.yml`, or committed source files.

### Adversarial Test Cases
- Presence of a 56-character `S...` Stellar secret string inside `.env.example` fails `ci-env-hygiene.test.ts`.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/ci-env-hygiene.test.ts
```

#### Execution Unit 08-03 — Judge-Grade `README.md` with 1-Command Demo & Diff Matrix
- **Target Implementation Files:** `README.md`
- **Target Test File (Write First):** `tests/unit/submission-hygiene.test.ts`
- **Dependencies:** `04-03`, `07-05`, `08-02`

**TDD Task:**
- **RED:** Write `tests/unit/submission-hygiene.test.ts` asserting `README.md` contains a `"How to run"` section with `pnpm demo`, lists live Testnet contract IDs (`TripbarOracle`, `TripbarChaosFeed`, `TripbarBlendProbe`) and verified Stellar Expert tx links from `deployments/testnet.json`, explicitly documents the live-vs-sandbox boundary, and includes the *"How Tripbar Differs"* matrix vs `soroban-oracle-safety` and `Templar-Protocol`. Observe failure before authoring `README.md`.
- **GREEN:** Author `README.md`; pass `pnpm vitest run tests/unit/submission-hygiene.test.ts`.

### Hard Technical Invariants & Formulas
- Meets every DoraHacks Full Orbit mandatory submission rule: what it does, who it is for, honest unfinished/sandbox disclosures, `"How to run"` with env vars (zero secrets), and 1-command startup (`pnpm demo`).

### Adversarial Test Cases
- Missing contract ID or mismatch against `deployments/testnet.json` fails `submission-hygiene.test.ts`.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/submission-hygiene.test.ts
```

#### Execution Unit 08-04 — Full-Stack E2E Smoke-Boot, Production Build & Flash Critic Gate
- **Target Implementation Files:** `apps/web/next.config.ts`
- **Target Test File (Write First):** `tests/e2e/full-orbit-smoke.test.ts`
- **Dependencies:** `07-05`, `08-01`, `08-03`

**TDD Task:**
- **RED:** Write `tests/e2e/full-orbit-smoke.test.ts` verifying `deployments/testnet.json` entries resolve live via Stellar Testnet RPC (`getTransaction`), `/api/telemetry` returns `>= 4` live asset risk rows including live `USTRY` flags, and `stellar contract build` produced `< 64 KB` WASM files. Observe failure before final `next.config.ts` & build wiring.
- **GREEN:** Configure `apps/web/next.config.ts` (`outputFileTracingIncludes` for `../../deployments/testnet.json`), run full verification suite (`cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `stellar contract build`, `pnpm tsc --noEmit`, `pnpm biome check .`, `pnpm vitest run`, `pnpm --filter web build`, `sloplint.mjs`, `audit-ui-slop.mjs`, `verify_delivery.py --target . --test-timeout 300`), and dispatch 1 fresh `Model="flash"` Critic subagent to audit `git diff` + localhost `375px` & `1440px` screenshots before final sign-off.

### Hard Technical Invariants & Formulas
- Vercel monorepo serverless build MUST trace `deployments/testnet.json` cleanly inside `apps/web/next.config.ts`.
- All domain gates (`cargo`, `stellar`, `tsc`, `biome`, `vitest`, `next build`, `property-checker.mjs`, `sloplint.mjs`, `audit-ui-slop.mjs`, `verify_delivery.py`) MUST exit `0`.

### Adversarial Test Cases
- Building `apps/web` inside an isolated serverless trace missing `deployments/testnet.json` fails `full-orbit-smoke.test.ts`.

### GSD Execution & Verification Commands
```bash
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
stellar contract build
pnpm tsc --noEmit
pnpm biome check .
pnpm vitest run
pnpm --filter web build
python "C:/Users/PC/.gemini/config/skills/orchestrator-craft-guard/scripts/verify_delivery.py" --target . --test-timeout 300
```


---

# Appendix E — Normative Environment Inventory

Normative environment variable inventory extracted directly from `SYSTEM_ARCHITECTURE.md` §7.3.

```dotenv
# === PUBLIC NETWORK & CLIENT CONFIGURATION (SAFE FOR CLIENT/NEXT) ===
NEXT_PUBLIC_STELLAR_NETWORK=testnet
NEXT_PUBLIC_STELLAR_TESTNET_RPC_URL=https://soroban-testnet.stellar.org
NEXT_PUBLIC_STELLAR_PUBNET_RPC_URL=https://mainnet.sorobanrpc.com
NEXT_PUBLIC_HORIZON_TESTNET_URL=https://horizon-testnet.stellar.org
NEXT_PUBLIC_HORIZON_PUBNET_URL=https://horizon.stellar.org
NEXT_PUBLIC_PYTH_HERMES_URL=https://hermes.pyth.network

# Verified Reflector SEP-40 Testnet Contract IDs (Protocol 30)
NEXT_PUBLIC_REFLECTOR_TESTNET_CRYPTO_ID=CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63
NEXT_PUBLIC_REFLECTOR_TESTNET_FX_ID=CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W
NEXT_PUBLIC_REFLECTOR_TESTNET_SDEX_ID=CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP
NEXT_PUBLIC_CHAINLINK_TESTNET_VERIFIER_ID=CA7GVHWH4GRHE6GI7MHEKQZAOYO4GE7KRGSU3EOS3HYJRVLX3XEA4ONQ

# Mainnet Read-Only Oracle & RWA Probes (blank REDSTONE = UNCONFIGURED gracefully)
MAINNET_REFLECTOR_CRYPTO_ID=CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN
MAINNET_REDSTONE_ORACLE_ID=
MAINNET_RWA_ASSET_CODE=USTRY
MAINNET_RWA_ASSET_ISSUER=GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC

# Live-Verified Pyth Price Feed IDs (64-hex Hermes IDs)
PYTH_FEED_ID_XLM=b7a8eba68a997cd0210c2e1e4ee811ad2d174b3611c22d9ebf16f4cb7e9ba850
PYTH_FEED_ID_USDC=eaa020c61cc479712813461ce153894a96a6c00b21ed0cfc2798d1f9a9e9c94a
PYTH_FEED_ID_EURC=76fa85158bf14ede77087fe3ae472f66213f6ea2f5b411cb2de472794990fa5c
PYTH_FEED_ID_EUR_FX=a995d00bb36a63cef7fd2c287dc105fc8f3d93779f062f09551b0af3e81ec30b
PYTH_FEED_ID_BTC=e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43
PYTH_FEED_ID_ETH=ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace

# Deployed Tripbar Testnet Contracts (auto-read from deployments/testnet.json if omitted)
NEXT_PUBLIC_TRIPBAR_ORACLE_ID=
NEXT_PUBLIC_TRIPBAR_CHAOS_FEED_ID=
NEXT_PUBLIC_TRIPBAR_BLEND_PROBE_ID=

# === SERVER-ONLY CACHE & RATE LIMITING (NEVER EXPOSE TO BROWSER) ===
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
REPLAY_RATE_LIMIT_PER_MIN=5

# === SERVER-ONLY TESTNET RELAYER & SANDBOX SECRETS (NEVER COMMIT REAL KEYS) ===
OZ_CHANNELS_API_KEY=
OZ_CHANNELS_URL=https://channels.openzeppelin.com
# Comma-separated Stellar Testnet secret keys (S...) for 3-account outer channel pool
RELAYER_SECRET_KEYS=
# Server-side keys scoped strictly to Testnet TripbarChaosFeed & sandbox circuit reset
CHAOS_ADMIN_SECRET_KEY=
SANDBOX_GUARDIAN_SECRET_KEY=

# === OFFLINE DEPLOYMENT ONLY (NEVER SET IN VERCEL PRODUCTION ENV) ===
ORACLE_ADMIN_SECRET_KEY=
```
