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
