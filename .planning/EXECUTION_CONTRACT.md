# Binding Execution Contract — Tripbar (`stellar-hacks-full-orbit`)

> **Authority:** Compiled directly from `SYSTEM_ARCHITECTURE.md` (Goldfish-Reviewed, 8 Phases / 28 Execution Units).
> **Rule:** Downstream execution units MUST import shared types, schemas, constants, and invariants from their canonical shared modules (`crates/tripbar-sep40`, `contracts/tripbar-oracle/src/types.rs`, `packages/shared/src/*`) rather than duplicating them across isolated files (`Chaos Islands` forbidden).

---

## 1. Data & Persistence Contracts (`SYSTEM_ARCHITECTURE.md §4`)

### 1.1 Soroban Storage Packing & Self-Healing TTL Constants (`TripbarOracle` & `TripbarChaosFeed`)
- **TTL Bump Constants:**
  - `INSTANCE_BUMP_THRESHOLD: u32 = 17_280` (~24 hours at ~5s/ledger)
  - `INSTANCE_BUMP_AMOUNT: u32 = 518_400` (~30 days)
  - `PERSISTENT_BUMP_THRESHOLD: u32 = 17_280`
  - `PERSISTENT_BUMP_AMOUNT: u32 = 518_400`
  - `MAX_HISTORY_RECORDS: u32 = 32`
- **Canonical `DataKey` Map (`contracts/tripbar-oracle/src/types.rs`):**
  - Instance storage: `Admin`, `Guardian`, `BaseAsset`, `RegisteredAssets`
  - Persistent storage: `Policy(Asset)`, `Circuit(Asset)`, `Checkpoint(Asset)`, `History(Asset)`
  - Every mutating entrypoint (`register_asset`, `set_fail_mode`, `record_checkpoint`, `check_and_trip`, `guardian_halt`, `reset_circuit`) MUST invoke `bump_all_asset_ttls(env, asset)` extending TTLs across instance storage and all existing per-asset persistent keys.

### 1.2 `deployments/testnet.json` Registry Contract
- Exported statically via `@tripbar/shared` (`readDeploymentsManifest()`) and traced in `apps/web/next.config.ts` (`outputFileTracingIncludes: { "/api/**": ["../../deployments/testnet.json"], "/": ["../../deployments/testnet.json"] }`):
  - `network`: `"testnet"`
  - `networkPassphrase`: `"Test SDF Network ; September 2015"`
  - `protocolVersion`: `30`
  - `contracts`: `{ tripbarOracle, tripbarChaosFeed, tripbarBlendProbe, reflectorExternal, reflectorFx, reflectorSdexMirror }`
  - `bootstrapTransactions`: Array of `{ step, txHash, explorerUrl }` (`>= 12` distinct `SUCCESS` Testnet transactions).

### 1.3 Upstash Redis Cache, Rate-Limit & Channel Lease Keys
- `tripbar:telemetry:v1` — JSON `TelemetryResponse` (`15s` fresh TTL, `120s` stale fallback).
- `tripbar:ratelimit:replay:<sha256_ip>` — Sliding-window counter (`60s` TTL, max `REPLAY_RATE_LIMIT_PER_MIN = 5`).
- `tripbar:channel:lease:<idx>` — Fenced lock token (`SET key uuid PX 20000 NX`, Lua compare-and-delete release).
- `tripbar:replay:idemp:<asset>:<nonce>` — Cached `ReplayProofResult` (`120s` TTL).
- **Local Fallback:** When `UPSTASH_REDIS_REST_URL` is unset locally (`pnpm demo`), `risk.ts` reads directly from public RPC/Horizon/Pyth and `relayer.ts` runs in single-slot local mode (zero `InMemory*` production stores).

---

## 2. Core Type & State Schemas (`SYSTEM_ARCHITECTURE.md §3 & §6`)

### 2.1 Local Wire-Compatible `SEP-40` Crate (`crates/tripbar-sep40/src/lib.rs`)
Compiled directly against `soroban-sdk = "30.0.0"` (never depend on external `sep-40-oracle` v1.4.0 which pins `^25.0.1`):
- `PriceData { pub price: i128, pub timestamp: u64 }`
- `Asset { Stellar(Address), Other(Symbol) }`
- `#[contractclient(name = "PriceFeedClient")] pub trait PriceFeedTrait`:
  `base`, `assets`, `decimals`, `resolution`, `price(asset, timestamp)`, `prices(asset, records)`, `lastprice(asset)`

### 2.2 `TripbarOracle` Domain Types & Entrypoints (`contracts/tripbar-oracle`)
- **Enums & Structs (`types.rs`):**
  - `FailMode { HaltReturnNone = 0, ClampToLastSafeTWAP = 1 }`
  - `TripReason { None = 0, InsufficientQuorum = 1, StaleOrFutureFeed = 2, CrossSourceSpread = 3, VelocityJump = 4, ManualGuardianHalt = 5 }`
  - `FeedSource { pub contract: Address, pub feed_asset: Asset }`
  - `CircuitState { pub is_tripped: bool, pub reason: TripReason, pub observed_spread_bps: u32, pub tripped_at_ledger: u32, pub tripped_at_ts: u64 }`
  - `AssetPolicy { pub feeds: Vec<FeedSource>, pub min_quorum: u32, pub max_staleness_secs: u64, pub max_clamp_age_secs: u64, pub max_deviation_bps: u32, pub max_step_bps: u32, pub fail_mode: FailMode, pub enabled: bool }`
  - `SafeCheckpoint { pub price: i128, pub timestamp: u64, pub ledger: u32 }`
  - `CheckpointOutcome { pub checkpoint: Option<SafeCheckpoint>, pub circuit: CircuitState }`
  - `OracleStatus { pub policy: AssetPolicy, pub circuit: CircuitState, pub last_checkpoint: Option<SafeCheckpoint> }`
- **Entrypoints (`lib.rs`):** `init`, `register_asset`, `set_fail_mode`, `record_checkpoint` (non-panicking!), `check_and_trip`, `guardian_halt`, `reset_circuit` (refuses while feeds still diverge), `get_status`, plus `PriceFeedTrait` (`decimals() = 14`, `resolution() = 300`, `prices()` newest-first capped at `32`).
- **Soroban Events:** `("tripbar", "tripped", asset)`, `("tripbar", "reset", asset)`, `("tripbar", "chkpt", asset)`, `("probe", "replay", asset)`.

### 2.3 Proof Harness Contracts (`TripbarChaosFeed` & `TripbarBlendProbe`)
- `TripbarChaosFeed`: `PriceFeedTrait`, `init(admin, base)`, `authorize_caller(caller)`, `set_sandbox_price(caller, asset, price, timestamp)` (`caller.require_auth()` + allowlist + `extend_ttl`).
- `TripbarBlendProbe`: `simulate_borrow`, `probe_comparison`, `execute_sandbox_replay` (single atomic tx: spike -> `check_and_trip` -> `probe_comparison`), `execute_sandbox_reset` (single atomic tx: heal -> `reset_circuit`). Queries `try_decimals()` dynamically (`floor` valuation).

### 2.4 Canonical TypeScript / Zod Contracts (`packages/shared/src/schemas.ts`)
- `AssetRiskReport`: `{ id, code, issuer, isSandboxOnly, reflectorPrice1e14, pythPrice1e14, redstonePrice1e14, chaosPrice1e14, reflectorUsd, pythUsd, spreadBps, sdexTwoPercentDepthUsd, issuerFlags: { authRequired, authRevocable, authClawbackEnabled }, oracleTtlLedgers, circuitTripped, tripReason, failMode, feedStatus: "LIVE" | "DEGRADED" | "UNCONFIGURED" }`
- `TelemetryResponse`: `{ generatedAt, snapshotHash, cacheStatus: "HIT" | "MISS" | "STALE", degraded, latestTestnetLedger, assets: AssetRiskReport[], bootstrapProofs }`
- `ReplayRequest`: `{ scenario: "YIELD_BLOX_100X" | "STALE_FEED" | "RESET", assetId: string, idempotencyKey: string }`
- `ReplayProofResult`: `{ scenario, assetId, txHash, explorerUrl, observedSpreadBps, circuitTripped, unprotectedBorrowOutcome, tripbarBorrowOutcome, ttlLedgersAfter, executedAt }`

---

## 3. Global Invariants, Aesthetic Binding & Live Constants (`§1, §2, §6.2, §7.3`)

- **Math & Timestamp Invariants:** Canonical scale `10^14`; `spread_bps` uses overflow-safe `U256` `ceil_div`; collateral valuation uses `floor` division; Guardian non-floored timestamp clamping enforces `effective_ts <= env.ledger().timestamp()`; `record_checkpoint` never panics on breach; `try_lastprice` / `try_decimals` isolate upstream traps.
- **WASM & Serverless Budgets:** All 3 release `.wasm` files `< 64 KB` (`65_536` bytes); Vercel Hobby serverless replay executes in 1 atomic Testnet tx (`< 6s`, polling cap `8.5s`).
- **Live-Verified Addresses & Feed IDs (`Dec 14, 2026`):**
  - Reflector Testnet Crypto: `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`
  - Reflector Testnet FX (`EURC ~$1.05`): `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`
  - Reflector Testnet SDEX Mirror: `CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP`
  - Chainlink Testnet Verifier: `CA7GVHWH4GRHE6GI7MHEKQZAOYO4GE7KRGSU3EOS3HYJRVLX3XEA4ONQ`
  - Mainnet Etherfuse `USTRY` Issuer: `GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC` (`auth_clawback_enabled=true`, `auth_revocable=true`)
  - Pyth Hermes Feed IDs: `XLM=b7a8eba68a997cd0210c2e1e4ee811ad2d174b3611c22d9ebf16f4cb7e9ba850`, `USDC=eaa020c61cc479712813461ce153894a96a6c00b21ed0cfc2798d1f9a9e9c94a`, `EURC=76fa85158bf14ede77087fe3ae472f66213f6ea2f5b411cb2de472794990fa5c`, `EUR_FX=a995d00bb36a63cef7fd2c287dc105fc8f3d93779f062f09551b0af3e81ec30b`, `BTC=e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`, `ETH=ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace`
- **Hallmark UI Floor:** Theme **`Wayfind`** (`OPERATE` mode, `editorial` weapon), `/* Hallmark · Wayfind */` on line 1 of `apps/web/src/app/globals.css`, `@phosphor-icons/react` only, max `3` bounded cards per viewport (`1440px` & `375px`), explicit property transitions only (zero `transition-all`), zero synthetic Hallmark waivers.
- **Credential Isolation:** `ORACLE_ADMIN_SECRET_KEY` offline-only; `CHAOS_ADMIN_SECRET_KEY`, `SANDBOX_GUARDIAN_SECRET_KEY`, `RELAYER_SECRET_KEYS`, `OZ_CHANNELS_API_KEY`, and `UPSTASH_REDIS_REST_TOKEN` server-only.

---

## 4. Controlled Contract-Amendment Valve (`## Interface Delta`)

Downstream execution units MUST NOT silently alter shared types, constants, or schemas. If an execution unit discovers an unavoidable shared interface change:
1. Append a typed `### Delta {XX-YY}: {Title}` entry under `## Interface Delta` below specifying exact changed symbols, rationale, and impacted callers.
2. Update the single canonical shared module (`crates/tripbar-sep40`, `contracts/tripbar-oracle/src/types.rs`, or `packages/shared/src/*`) within the unit's file budget.
3. Run full workspace static checks (`cargo check --workspace && pnpm tsc --noEmit`) across all callers to verify zero cross-slice breakage before marking the unit complete.

## Interface Delta
- *(None — initial baseline contract bound from `SYSTEM_ARCHITECTURE.md`)*
