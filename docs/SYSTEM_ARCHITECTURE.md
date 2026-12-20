# Tripbar — System Architecture Specification

> **Document Authority:** Normative 8-Chapter Architectural Contract (`document-project-maker` v3.0, Goldfish-Reviewed)
> **Project:** `Tripbar` (`tripbar`) — Multi-Oracle `SEP-40` Circuit Breaker & Live SDEX/RWA Liquidity Risk Plane for Stellar DeFi
> **Target Event:** Stellar Hacks: Full Orbit (*The 2026 Year in Review Hackathon*, SDF / DoraHacks — Dec 14–29, 2026 UTC)
> **Domain Archetype:** `WEB3_PROTOCOL` (Primary) + `FULLSTACK_PLATFORM` (Secondary)
> **Complexity Tier:** Tier 2/3 (`~26` non-test core implementation files, `8` phases, `28` execution units across `3` shards)
> **Budget & Zero-Mock Mandate:** Strictly `$0` personal spend · 0% dummy/mock core logic · 0% empty state

---

## Chapter 1: Executive Summary & System Topology

### 1.1 Document Authority & Feasibility
This document is the authoritative single source of truth (SSOT) for implementing **Tripbar**. It translates the approved upstream spec ([`TRIPBAR_GOD_TIER_SPEC.md`](TRIPBAR_GOD_TIER_SPEC.md)) into deterministic Rust/Soroban Protocol 30 ("Bell") smart contracts, a live `$0` off-chain risk telemetry plane, a CLI, and a Hallmark `Wayfind` operational web console.

**Feasibility Boundaries:**
- All core data feeds (Stellar Mainnet/Testnet RPC, Horizon, Reflector `SEP-40` contracts, Pyth Hermes REST, RedStone `SEP-40`) are public and free (`$0`).
- **Critical Crate Constraint (Verified Dec 14, 2026):** External `sep-40-oracle` v1.4.0 depends on `soroban-sdk = "^25.0.1"`, which conflicts with Protocol 30's `soroban-sdk = "30.0.0"`. Therefore, `Tripbar` defines a local workspace wire-compatible crate `crates/tripbar-sep40` compiled directly against `soroban-sdk = "30.0.0"` using the exact `SEP-40` types (`Asset`, `PriceData`, `PriceFeedTrait`).
- **On-Chain vs. Off-Chain Boundary:** Soroban contracts cannot natively inspect classic SDEX order-book depth inside a smart contract invocation today. Consequently, **SDEX 2%-depth manipulation cost** and **classic RWA issuer flags** (`AUTH_CLAWBACK_ENABLED`, `AUTH_REVOCABLE`, `AUTH_REQUIRED`) are computed and surfaced in the live off-chain Risk Plane, while **on-chain circuit breaking** enforces multi-oracle quorum, strict freshness, cross-source spread bounds, stepwise velocity limits, and automatic TTL self-healing.

### 1.2 Objectives & Non-Goals (Scope Lock)
- **Guaranteed Deliverables (In-Scope Vertical Slice):**
  1. **On-Chain `TripbarOracle` (`soroban-sdk 30.0.0`, `SEP-40` compliant):** Aggregates `>= 2` registered `FeedSource { contract, feed_asset }` entries via trimmed median (`N >= 3`) or midpoint (`N = 2`), validates non-floored freshness (`CAP-0088`), cross-source spread (`bps`), and stepwise velocity (`max_step_bps`), exposes permissionless `check_and_trip(asset)`, self-heals instance/persistent TTLs via `extend_ttl`, and enforces configurable per-asset `FailMode` (`HaltReturnNone` or `ClampToLastSafeTWAP` bounded by `max_clamp_age_secs`).
  2. **On-Chain Atomic Proof Harness (`TripbarChaosFeed` + `TripbarBlendProbe`):** Explicit Testnet simulator feed paired with untouched live Testnet Reflector (`EURC` on FX `CCSSO...` at `~$1.05` & `XLM` on Crypto `CCYOZ...`), plus `TripbarBlendProbe` exposing an atomic single-tx `execute_sandbox_replay(...)` (and `execute_sandbox_reset(...)`) so judges complete the full spike -> circuit-trip -> borrow-block verification in `< 6s` (well inside Vercel Hobby's 10s serverless budget).
  3. **Live Risk Telemetry Plane & 30-Second Judge Replay UI + `tripbar` CLI:** Streams real Mainnet/Testnet oracle spreads, SDEX 2%-depth manipulation costs, RWA issuer flags, and Soroban TTL remaining ledgers; executes 1-click sponsored YieldBlox-pattern replay on Testnet without requiring a browser wallet; ships `scripts/bootstrap-testnet.ts` executing 12–15 real Testnet txs (`deployments/testnet.json`) and 1-command `pnpm demo`.
- **Explicitly Cut Non-Goals:**
  - Custom lending pool, AMM, or yield-vault UI
  - User authentication, login walls, OAuth, or SaaS billing
  - Governance tokens, staking, or DAO voting mechanisms
  - Paid webhook, PagerDuty, or SMS alerting pipelines
  - Multi-chain EVM/Solana oracle monitoring
  - Mainnet deployment with real user liquidity (read-only Mainnet telemetry + write execution on Stellar Testnet only)

### 1.3 System Topology (Mermaid)
```mermaid
flowchart TB
    subgraph L1["1. Live Public Data Streams ($0)"]
        R_M["Mainnet & Testnet Reflector (SEP-40)"]
        PYTH["Pyth Hermes REST & Soroban Pull"]
        RED["RedStone (SEP-40 Mainnet/Testnet)"]
        HZ["Stellar Horizon (/order_book & /assets)"]
        SRPC["Soroban RPC (getLedgerEntries TTL)"]
    end

    subgraph L2["2. Vercel Hobby Edge & Upstash Cache ($0)"]
        REDIS["Upstash Redis (15s SWR Cache + 5/min IP Limit + Channel Lease)"]
        API_T["GET /api/telemetry"]
        API_R["POST /api/sandbox/replay"]
        RELAY["OZ Channels Testnet / 3-Account Channel Pool"]
    end

    subgraph L3["3. Stellar Protocol 30 Testnet Contracts"]
        R_T["Live Testnet Reflector (Untouched Feed #1)"]
        CHAOS["TripbarChaosFeed (Explicit Sandbox Feed #2)"]
        ORACLE["TripbarOracle (SEP-40 Quorum + Circuit Breaker + extend_ttl)"]
        PROBE["TripbarBlendProbe (Atomic Replay & Borrow Halt Verifier)"]
    end

    subgraph L4["4. Operator & Judge Surfaces"]
        UI["Wayfind Operational Console (Next.js App Router)"]
        CLI["tripbar CLI & pnpm demo"]
    end

    R_M --> API_T
    PYTH --> API_T
    RED --> API_T
    HZ --> API_T
    SRPC --> API_T
    API_T <--> REDIS
    API_T --> UI
    UI -->|"1-Click Replay (Zero Wallet)"| API_R
    API_R <--> REDIS
    API_R --> RELAY
    RELAY -->|"1 Atomic Tx: execute_sandbox_replay()"| PROBE
    PROBE -->|"Spike"| CHAOS
    PROBE -->|"check_and_trip()"| ORACLE
    R_T -->|"SEP-40 try_lastprice()"| ORACLE
    CHAOS -->|"SEP-40 try_lastprice()"| ORACLE
    ORACLE -->|"lastprice() -> None or Clamped"| PROBE
    CLI --> ORACLE
    CLI --> PROBE
```

### 1.4 Service Ownership & `$0` Free-Tier Envelope

| Service / Layer | Provider | Free-Tier Quota & Limits | Mitigation & Local Fallback |
| :--- | :--- | :--- | :--- |
| **Web Hosting & API Routes** | Vercel Hobby | `$0`, 100 GB bandwidth, 10s serverless timeout | Single-tx composite `execute_sandbox_replay()` / `execute_sandbox_reset()` completes in `~5s`; `GET /api/telemetry` serves cached `< 300ms` |
| **Cache, Rate Limit & Leases** | Upstash Redis Free | `$0`, 500k commands/month, **zero 7-day auto-pause** (unlike Supabase Free) | 15s SWR telemetry cache + 120s stale fallback; if `UPSTASH_*` unset locally (`pnpm demo`), direct RPC read + local slot-0 lock |
| **Smart Contracts & Chain RPC** | Stellar Testnet & Pubnet RPC + Horizon | `$0` public endpoints (`soroban-testnet.stellar.org`, `horizon.stellar.org`) | Cached 15s in Upstash to prevent HTTP `429`s; unit tests run offline via `soroban-sdk` `Env::default()` |
| **Fee Sponsorship & Parallel Tx** | OpenZeppelin Channels Testnet (`channels.openzeppelin.com`) | `$0` Testnet sponsorship & channel pool | Automatic fallback to server-managed 3-account Friendbot Testnet channel pool (`RELAYER_SECRET_KEYS`) |
| **On-Chain State & Registry** | Soroban Storage + `deployments/testnet.json` | `$0` (Testnet XLM via Friendbot) | `extend_ttl` invoked on every state write; `deployments/testnet.json` imported statically via `@tripbar/shared` + `outputFileTracingIncludes` |

### 1.5 Security, Networking & Availability Contract
- **Fail-Closed Defaults:** Missing/corrupted upstream feeds, stale timestamps (`now - ts > max_staleness_secs`), future timestamps (`ts > now`), or cross-source spreads exceeding `max_deviation_bps` latch `CircuitState::Tripped` or fall back per `FailMode` (`HaltReturnNone` by default) rather than returning an unverified price.
- **Guardian-Hardened Timestamp Invariant:** Never floor upstream oracle timestamps below reported time without clamping `effective_ts <= env.ledger().timestamp()`, eliminating future-dated validation collisions flagged in Soroban adapter audits.
- **Credential & Key Isolation (Strict Scope Separation):**
  - `ORACLE_ADMIN_SECRET_KEY` (controls `TripbarOracle::register_asset` / `set_fail_mode`) is used **strictly offline** in `scripts/bootstrap-testnet.ts` and is **never** deployed to Vercel or reachable from any web endpoint.
  - `CHAOS_ADMIN_SECRET_KEY` and `SANDBOX_GUARDIAN_SECRET_KEY` live strictly in server-side Vercel env vars and are scoped **exclusively** to the Testnet sandbox `TripbarChaosFeed` and sandbox `TripbarOracle::reset_circuit` behind Upstash per-IP rate limiting (`5` req/min/IP).
  - `RELAYER_SECRET_KEYS` (3-account Testnet channel pool) signs **only** the outer Stellar transaction envelope (`sourceAccount` sequence + XLM fee), while Soroban `require_auth` payloads are co-signed via `authorizeEntry` with `CHAOS_ADMIN_SECRET_KEY` / `SANDBOX_GUARDIAN_SECRET_KEY`.
  - Zero secrets in `NEXT_PUBLIC_*`, `README.md`, or Git history.
- **Truth-in-UI Invariant:** The UI strictly separates the **Live Telemetry Matrix** (untouched Mainnet/Testnet feeds) from the explicitly badged **Testnet On-Chain Attack Sandbox (`TripbarChaosFeed`)**.

---

## Chapter 2: Data Acquisition, Ingress & External Integration Matrix

### 2.1 Chain, Oracle & Public Feed Matrix (`WEB3_PROTOCOL` + `FULLSTACK_PLATFORM`)

| Source | Network | Endpoint / Contract ID | Protocol / Standard | Cadence & Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **Reflector External CEX/DEX** | Stellar Testnet | `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63` | `SEP-40` (`Asset::Other(Symbol)` for `XLM`, `BTC`, `ETH`, `USDC`) | Live Testnet Feed #1 (XLM benchmark) |
| **Reflector Fiat FX** | Stellar Testnet | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` | `SEP-40` (`Asset::Other(Symbol)` for `EURC`, `BRL`, `ARS`) | Live Testnet Feed #1 (`EURC ~$1.05` YieldBlox-scale replay pair) |
| **Reflector Mainnet DEX Mirror** | Stellar Testnet | `CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP` | `SEP-40` (`Asset::Stellar(Address)`) | Live Testnet SDEX Mirror Feed |
| **Chainlink Data Streams Verifier** | Stellar Testnet | `CA7GVHWH4GRHE6GI7MHEKQZAOYO4GE7KRGSU3EOS3HYJRVLX3XEA4ONQ` | Chainlink Verifier | Reference Testnet availability probe |
| **Mainnet Reflector / RedStone** | Stellar Pubnet | `MAINNET_REFLECTOR_CRYPTO_ID`, optional `MAINNET_REDSTONE_ORACLE_ID` | `SEP-40` read-only (`simulateTransaction`) | Live off-chain spread monitoring (if `MAINNET_REDSTONE_ORACLE_ID` empty, renders `UNCONFIGURED`) |
| **Pyth Hermes REST** | Off-Chain Public | `https://hermes.pyth.network/v2/updates/price/latest` | JSON REST (`ids[]` configured in `feeds.ts` / env) | Independent CEX/off-chain benchmark price |
| **Stellar Horizon** | Pubnet & Testnet | `https://horizon.stellar.org` / `https://horizon-testnet.stellar.org` | `/order_book`, `/assets` | SDEX 2%-depth USD cost + `auth_required`, `auth_revocable`, `auth_clawback_enabled` flags |
| **Soroban RPC** | Pubnet & Testnet | `https://soroban-testnet.stellar.org` / Pubnet RPC | `getLedgerEntries`, `simulateTransaction`, `sendTransaction` | Live contract TTL (`liveUntilLedgerSeq - latestLedger`) + Testnet replay execution |

#### Canonical Tracked Asset Matrix (`packages/stellar-client/src/feeds.ts`)
To prevent Testnet USDC issuer fragmentation (`stellar-hackathon-faq`), every tracked asset is keyed by an explicit `(id, code, issuer, sep40Kind, pythIdVar)` descriptor (all Pyth IDs & Mainnet `USTRY` issuer live-verified Dec 14, 2026):
- `XLM:native` (Mainnet live + Testnet live Reflector `CCYOZ...` `Other("XLM")` + Pyth `Crypto.XLM/USD` `b7a8eba6...9ba850`)
- `EURC:GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2` (Mainnet Circle EURC flags/SDEX + Testnet live Reflector FX `CCSSO...` `Other("EURC")` at `~$1.05` + `TripbarChaosFeed` sandbox replay target + Pyth `Crypto.EURC/USD` `76fa8515...90fa5c` / `FX.EUR/USD` `a995d00b...81ec30b`)
- `USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN` (Mainnet Circle USDC flags/SDEX + Testnet Reflector `CCYOZ...` `Other("USDC")` + Pyth `Crypto.USDC/USD` `eaa020c6...9e9c94a`)
- `BTC:native-proxy` / `ETH:native-proxy` (Live Reflector `Other("BTC")`/`Other("ETH")` vs Pyth `Crypto.BTC/USD` `e62df6c8...a415b43` & `Crypto.ETH/USD` `ff61491a...34fd0ace`)
- `USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC` (Live-verified Etherfuse Mainnet `USTRY` issuer with `1,184` authorized accounts, `auth_clawback_enabled: true`, `auth_revocable: true`, `auth_required: false`, queried live alongside SDEX 2%-depth risk).

### 2.2 Resilience, Nonce/Sequence Management & Rate-Limit Protocol
1. **Mandatory `simulateTransaction` Pre-Flight:** Every Soroban transaction constructed by `packages/stellar-client` calls `server.simulateTransaction(tx)` first to compute exact footprint & resource fees, attaches `assembleTransaction`, and then applies required Soroban auth signatures before envelope signing.
2. **Dual-Signer Leased Channel Submission (`relayer.ts`):**
   - **Option A (OpenZeppelin Channels REST):** When `OZ_CHANNELS_API_KEY` is configured, `POST ${OZ_CHANNELS_URL}/v1/transactions` (Bearer `OZ_CHANNELS_API_KEY`, JSON `{ xdr: <authSignedInnerXdr>, network: "testnet" }`) sponsors and submits via OZ's parallel channel pool. If OZ returns HTTP `>= 500` or times out (`> 4s`), `relayer.ts` automatically falls back to Option B.
   - **Option B (3-Account Channel Pool):** Acquires a fenced Redis lease (`tripbar:channel:lease:<idx>`, `20s` TTL) over `RELAYER_SECRET_KEYS`, sets that channel account as outer Stellar `sourceAccount`, signs any `TripbarChaosFeed` / `reset_circuit` Soroban auth entries via `@stellar/stellar-sdk` `authorizeEntry` using `CHAOS_ADMIN_SECRET_KEY` / `SANDBOX_GUARDIAN_SECRET_KEY`, signs the transaction envelope with the leased channel keypair, and retries once on `tx_bad_seq`.
3. **Bounded Polling & Timeout:** `pollTransaction(hash)` polls `server.getTransaction(hash)` with exponential backoff (`500ms -> 800ms -> 1200ms -> 1500ms`) capped at `8.5s` inside serverless routes (`18s` in CLI `bootstrap-testnet.ts`), ensuring Vercel Hobby never hits a `10s` `504` timeout.
4. **Anti-429 Upstream Shield:** `feeds.ts` serves cached telemetry from Upstash Redis (`15s` fresh TTL, `120s` stale fallback) with `Promise.allSettled` across feeds (`4.5s` per-source `AbortSignal.timeout`) so one slow upstream feed degrades only that cell (`degraded: true`) without blanking the matrix.

### 2.3 Provenance, Validation & Canonical Normalization
- **Off-Chain Zod Validation:** Every Horizon, Pyth, and Soroban RPC response is parsed via strict `zod` schemas in `packages/shared/src/schemas.ts`. Malformed or non-finite numbers are rejected immediately.
- **Canonical Fixed-Point Normalization (`10^14`):** Both Rust (`normalize_to_14_decimals`) and TypeScript (`normalizePriceTo1e14`) convert valid positive integers (`price > 0`) from any upstream `decimals()` precision to `10^14` using overflow-checked arithmetic (`checked_mul` / `checked_div` / `U256` fallback in Rust; `BigInt` in TS).
- **Content Fingerprinting:** Each `TelemetrySnapshot` computes a deterministic `SHA-256` digest over `(latestTestnetLedger, sortedAssetRiskRows)` for verifiable cache provenance.

---

## Chapter 3: Core Engine, State Machine & Orchestration Gateway

### 3.1 Core State Schema

#### A. Wire-Compatible `SEP-40` Crate (`crates/tripbar-sep40/src/lib.rs`)
```rust
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contractclient(name = "PriceFeedClient")]
pub trait PriceFeedTrait {
    fn base(env: Env) -> Asset;
    fn assets(env: Env) -> Vec<Asset>;
    fn decimals(env: Env) -> u32;
    fn resolution(env: Env) -> u32;
    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData>;
    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>>;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}
```

#### B. `TripbarOracle` State Types (`contracts/tripbar-oracle/src/types.rs`)
```rust
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum FailMode {
    HaltReturnNone = 0,
    ClampToLastSafeTWAP = 1,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum TripReason {
    None = 0,
    InsufficientQuorum = 1,
    StaleOrFutureFeed = 2,
    CrossSourceSpread = 3,
    VelocityJump = 4,
    ManualGuardianHalt = 5,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeedSource {
    pub contract: Address,
    pub feed_asset: Asset,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CircuitState {
    pub is_tripped: bool,
    pub reason: TripReason,
    pub observed_spread_bps: u32,
    pub tripped_at_ledger: u32,
    pub tripped_at_ts: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetPolicy {
    pub feeds: Vec<FeedSource>,
    pub min_quorum: u32,
    pub max_staleness_secs: u64,
    pub max_clamp_age_secs: u64,
    pub max_deviation_bps: u32,
    pub max_step_bps: u32,
    pub fail_mode: FailMode,
    pub enabled: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SafeCheckpoint {
    pub price: i128,
    pub timestamp: u64,
    pub ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CheckpointOutcome {
    pub checkpoint: Option<SafeCheckpoint>,
    pub circuit: CircuitState,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OracleStatus {
    pub policy: AssetPolicy,
    pub circuit: CircuitState,
    pub last_checkpoint: Option<SafeCheckpoint>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    Guardian,
    BaseAsset,
    RegisteredAssets,
    Policy(Asset),
    Circuit(Asset),
    Checkpoint(Asset),
    History(Asset),
}
```

#### C. Canonical TypeScript Risk Models (`packages/shared/src/schemas.ts`)
Aligned across UI, API routes, and CLI:
- `AssetRiskReport`: `{ id, code, issuer, isSandboxOnly, reflectorPrice1e14, pythPrice1e14, redstonePrice1e14, chaosPrice1e14, reflectorUsd, pythUsd, spreadBps, sdexTwoPercentDepthUsd, issuerFlags: { authRequired, authRevocable, authClawbackEnabled }, oracleTtlLedgers, circuitTripped, tripReason, failMode, feedStatus: "LIVE" | "DEGRADED" | "UNCONFIGURED" }`.
- `TelemetryResponse`: `{ generatedAt, snapshotHash, cacheStatus: "HIT" | "MISS" | "STALE", degraded, latestTestnetLedger, assets: AssetRiskReport[], bootstrapProofs: BootstrapTxRecord[] }`.
- `ReplayRequest`: `{ scenario: "YIELD_BLOX_100X" | "STALE_FEED" | "RESET", assetId: string, idempotencyKey: string }`.
- `ReplayProofResult`: `{ scenario, assetId, txHash, explorerUrl, observedSpreadBps, circuitTripped, unprotectedBorrowOutcome, tripbarBorrowOutcome, ttlLedgersAfter, executedAt }`.

### 3.2 Contract Transitions & Checks-Effects-Interactions (CEI) Rules

#### `TripbarOracle` Entrypoints (`contracts/tripbar-oracle/src/lib.rs`)
1. `init(env: Env, admin: Address, guardian: Address, base: Asset)` — One-time initializer (`DataKey::Admin` absent check). Sets admin, guardian, base asset (`decimals() = 14`, `resolution() = 300`), bumps instance TTL.
2. `register_asset(env: Env, asset: Asset, policy: AssetPolicy)` — `admin.require_auth()`. Validates `policy.feeds.len() >= 2`, `policy.min_quorum >= 2`, `policy.min_quorum <= policy.feeds.len()`, `policy.max_deviation_bps > 0`, `policy.max_clamp_age_secs >= policy.max_staleness_secs`. Writes policy, initializes clean `CircuitState`, adds to `RegisteredAssets` if absent, bumps instance + all persistent keys for `asset`.
3. `set_fail_mode(env: Env, asset: Asset, fail_mode: FailMode)` — `admin.require_auth()`. Updates `policy.fail_mode` and bumps instance + all existing persistent keys for `asset`.
4. **Unified Quorum & Freshness Filter (Shared by `record_checkpoint`, `check_and_trip`, `lastprice`):**
   - Calls each `FeedSource` via **`PriceFeedClient::try_lastprice(&source.feed_asset)`** and **`try_decimals()`** so a trapped or archived upstream feed degrades gracefully instead of aborting `TripbarOracle`.
   - Filters out invalid/stale/future entries (`price <= 0 || ts > now || now - ts > max_staleness_secs`) and normalizes valid readings to `10^14`.
   - If `valid.len() < min_quorum` -> breach (`TripReason::InsufficientQuorum` or `StaleOrFutureFeed` if stale/future entries caused shortfall).
   - Computes aggregate price: **midpoint** `(a + b) / 2` for `N = 2` (e.g., Reflector + ChaosFeed) or **trimmed median** (dropping min & max, median of inner values) for `N >= 3`.
   - Computes overflow-safe `spread_bps = ceil_div((max_p - min_p) * 10_000, median_p)` (via `U256` / `checked_mul`, treating overflow as breach `CrossSourceSpread`). If `spread_bps > max_deviation_bps` -> breach (`TripReason::CrossSourceSpread`).
   - Checks `SafeCheckpoint` (if present): `step_bps = ceil_div(|median_p - prev_p| * 10_000, prev_p)`. If `step_bps > max_step_bps` -> breach (`TripReason::VelocityJump`).
5. `record_checkpoint(env: Env, asset: Asset) -> CheckpointOutcome` — **Permissionless & Non-Panicking!** If unified evaluation succeeds, updates `Checkpoint(asset)`, appends bounded `History(asset)` (`max 32`, newest last or indexed newest-first), bumps instance + ALL persistent keys for `asset`, emits `CheckpointRecorded`, and returns `CheckpointOutcome { checkpoint: Some(cp), circuit }`. If evaluation breaches, atomically commits `CircuitState { is_tripped: true, ... }`, bumps ALL TTLs, emits `CircuitTripped`, and returns `CheckpointOutcome { checkpoint: prior_cp, circuit }` (**never panics**, so state & TTL writes always persist!).
6. `check_and_trip(env: Env, asset: Asset) -> CircuitState` — Permissionless circuit breaker! Runs unified evaluation; if any breach holds, latches `CircuitState::Tripped`, bumps instance + ALL persistent keys for `asset`, emits `CircuitTripped`, and returns `CircuitState`.
7. `reset_circuit(env: Env, asset: Asset) -> CircuitState` — `guardian.require_auth()`. Re-runs unified evaluation live; **refuses reset** (`#ERR_FEEDS_STILL_DIVERGING`) if any breach still holds! Clears `is_tripped = false`, records fresh `SafeCheckpoint`, bumps ALL TTLs, emits `CircuitReset`.
8. `guardian_halt(env: Env, asset: Asset) -> CircuitState` — `guardian.require_auth()`. Emergency manual circuit latch setting `CircuitState { is_tripped: true, reason: TripReason::ManualGuardianHalt, observed_spread_bps: 0, tripped_at_ledger: env.ledger().sequence(), tripped_at_ts: env.ledger().timestamp() }`, bumps ALL asset TTLs, and emits `CircuitTripped`.
9. `get_status(env: Env, asset: Asset) -> OracleStatus` — Read-only view returning `{ policy, circuit, last_checkpoint }`.
10. **Strict `PriceFeedTrait` Implementation:**
   - `lastprice(env, asset) -> Option<PriceData>`: Reads `CircuitState` and `AssetPolicy`.
     - If `is_tripped`:
       - `FailMode::HaltReturnNone` -> returns `None`.
       - `FailMode::ClampToLastSafeTWAP` -> reads `Checkpoint(asset)`; returns `None` if no checkpoint exists OR `now - cp.timestamp > policy.max_clamp_age_secs` (fail closed!), else returns `Some(PriceData { price: cp.price, timestamp: min(cp.timestamp, now) })`.
     - If NOT tripped: runs unified live read-only check **including `max_step_bps` vs `Checkpoint(asset)`**. If valid, returns `Some(PriceData { price: median_p, timestamp: min(median_ts, now) })`; if breached, applies `FailMode` (`None` or bounded checkpoint).
   - `price(env, asset, timestamp)` & `prices(env, asset, records)`: Reads bounded `History(asset)` ring buffer (`max 32` entries, returned **newest-first**, `None` if `records == 0`), returning `None` while tripped in `HaltReturnNone` mode.

#### `TripbarChaosFeed` (`contracts/tripbar-chaos-feed/src/lib.rs`)
- Implements `PriceFeedTrait` (`decimals() = 14`, `resolution() = 60`).
- `init(env, admin, base)`, `authorize_caller(env, caller)` (`admin.require_auth()` — allows `TripbarBlendProbe` composite replay contract + `CHAOS_ADMIN` to push sandbox prices), `set_sandbox_price(env, caller, asset, price, timestamp)` (`caller.require_auth()` + allowlist check, auto-calls `extend_ttl` on instance + persistent storage!).

#### `TripbarBlendProbe` (`contracts/tripbar-blend-probe/src/lib.rs`)
- Minimal Blend-v2.1-semantics consumer probe (queries `oracle.decimals()` dynamically instead of assuming `10^14`!):
  - `simulate_borrow(env, oracle: Address, asset: Asset, collateral_amount: i128, borrow_usd_1e7: i128) -> BorrowVerdict`: Calls `try_lastprice(&asset)` + `try_decimals()`, rejects `None`, `price <= 0`, or stale `now - ts > max_age`.
  - `probe_comparison(env, unprotected_oracle: Address, tripbar_oracle: Address, asset: Asset, collateral_amount: i128, borrow_usd_1e7: i128) -> ComparisonVerdict`: Non-panicking side-by-side probe emitting `ProbeCompared`.
  - **`execute_sandbox_replay(env, caller: Address, chaos_feed: Address, tripbar_oracle: Address, asset: Asset, spike_price_1e14: i128, spike_ts: u64, collateral_amount: i128, borrow_usd_1e7: i128) -> ReplayVerdict`:** Single atomic transaction! (1) Calls `chaos_feed.set_sandbox_price(...)`, (2) calls `tripbar_oracle.check_and_trip(&asset)`, (3) executes `probe_comparison(...)` against `chaos_feed` vs `tripbar_oracle` and returns `ReplayVerdict` in **1 Testnet tx (~5s)**.
  - **`execute_sandbox_reset(env, guardian: Address, chaos_feed: Address, tripbar_oracle: Address, asset: Asset, heal_price_1e14: i128, heal_ts: u64) -> CircuitState`:** Single atomic transaction! (1) Restores `chaos_feed` to live Reflector price + fresh timestamp, (2) calls `tripbar_oracle.reset_circuit(&asset)` (forwarding `guardian` auth).

### 3.3 Access Control, Rounding & Soroban Resource Budgets
- **Protocol-Favoring Integer Rounding (`math.rs`):**
  - `spread_bps = ceil_div((max_p - min_p) * 10_000, median_p)` (overflow-checked via `U256`; overflow triggers breach instead of panicking).
  - Collateral valuation in `TripbarBlendProbe` uses **floor** division scaled dynamically by `10^oracle.decimals()`.
- **Self-Healing TTL Policy:**
  - `INSTANCE_BUMP_THRESHOLD = 17_280` ledgers (~24h), `INSTANCE_BUMP_AMOUNT = 518_400` ledgers (~30 days).
  - `PERSISTENT_BUMP_THRESHOLD = 17_280`, `PERSISTENT_BUMP_AMOUNT = 518_400`.
  - **Every** mutating entrypoint on `TripbarOracle` and `TripbarChaosFeed` calls `bump_asset_ttls(env, asset)` across instance + `Policy`, `Circuit`, `Checkpoint`, and `History` keys.
- **WASM Size Budget:** `TripbarOracle` compiled with `opt-level = "z"`, `lto = true`, `panic = "abort"`, `strip = "symbols"` MUST stay `< 64 KB`.

---

## Chapter 4: Database Schemas & Storage Hierarchy

### 4.1 Primary Persistence (On-Chain Soroban Storage & `deployments/testnet.json`)

#### Soroban Storage Packing Map (`TripbarOracle`)
| Storage Tier | `DataKey` Variant | Value Type | Est. Size | TTL Bump Policy |
| :--- | :--- | :--- | :--- | :--- |
| **Instance** | `Admin`, `Guardian`, `BaseAsset`, `RegisteredAssets` | `Address`, `Asset`, `Vec<Asset>` | `< 1.5 KB` | `extend_ttl(17_280, 518_400)` on every mutating call |
| **Persistent** | `Policy(Asset)` | `AssetPolicy` | `~240 B` | `extend_ttl(17_280, 518_400)` on every per-asset write |
| **Persistent** | `Circuit(Asset)` | `CircuitState` | `~48 B` | `extend_ttl(17_280, 518_400)` on every per-asset write |
| **Persistent** | `Checkpoint(Asset)` | `SafeCheckpoint` | `~40 B` | `extend_ttl(17_280, 518_400)` on every per-asset write |
| **Persistent** | `History(Asset)` | `Vec<SafeCheckpoint>` (capped `32`) | `< 1.3 KB` | `extend_ttl(17_280, 518_400)` on every per-asset write |

#### `deployments/testnet.json` Registry Schema
Exported via `@tripbar/shared` (`deployments.ts`) AND traced in `apps/web/next.config.ts` (`outputFileTracingIncludes`) so Vercel serverless functions never hit `ENOENT`:
```json
{
  "network": "testnet",
  "networkPassphrase": "Test SDF Network ; September 2015",
  "protocolVersion": 30,
  "deployedAt": "2026-12-14T00:00:00Z",
  "contracts": {
    "tripbarOracle": "C...",
    "tripbarChaosFeed": "C...",
    "tripbarBlendProbe": "C...",
    "reflectorExternal": "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
    "reflectorFx": "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
    "reflectorSdexMirror": "CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP"
  },
  "bootstrapTransactions": [
    {
      "step": "deploy_oracle",
      "txHash": "...",
      "explorerUrl": "https://stellar.expert/explorer/testnet/tx/..."
    }
  ]
}
```

### 4.2 Specialized Storage (Upstash Redis Cache & Rate-Limit Keys)

| Redis Key Pattern | Data Type | TTL | Purpose |
| :--- | :--- | :--- | :--- |
| `tripbar:telemetry:v1` | JSON string | `15s` fresh (`stale-until` `120s`) | Anti-429 snapshot cache of Horizon + Reflector + Pyth + TTL |
| `tripbar:ratelimit:replay:<sha256_ip>` | Integer counter | `60s` | Sliding cap of `5` Testnet replays/min/IP |
| `tripbar:channel:lease:<idx>` | Lock token (`uuid`) | `20s` (`PX 20000 NX`) | Fenced channel-account lease preventing sequence collisions |
| `tripbar:replay:idemp:<asset>:<nonce>` | JSON string | `120s` | Idempotent response cache for duplicate UI clicks |

### 4.3 Concurrency, Fenced Channel Lease & Idempotency Schema
- **Channel Lease Acquisition:** `relayer.ts` iterates channel slots `0..N-1` issuing `SET tripbar:channel:lease:<idx> <leaseId> PX 20000 NX`. Only the lease holder submits using that channel account's sequence number, releasing via Lua compare-and-delete on completion. When `UPSTASH_REDIS_REST_URL` is unset in local `pnpm demo`, `relayer.ts` runs explicitly in single-slot local mode.
- **Replay Idempotency:** `POST /api/sandbox/replay` accepts `idempotencyKey` (auto-generated UUID per click) cached for `120s` in Upstash so double-clicks return the identical `ReplayProofResult` without submitting duplicate transactions.

---

## Chapter 5: Input-Process-Output (IPO) Specifications

### 5.1 Step-by-Step Execution Chronology

#### Flow A: Live Multi-Stream Risk Plane (`GET /api/telemetry`)
1. Check Upstash Redis key `tripbar:telemetry:v1` (when Redis configured). If age `<= 15s`, return cached snapshot (`cacheStatus: "HIT"`).
2. On miss, fetch concurrently (`Promise.allSettled`, `4.5s` per-source timeout):
   - Stellar Mainnet & Testnet Reflector `SEP-40` `lastprice` (`simulateTransaction` read-only)
   - Pyth Hermes latest price feeds
   - Optional Mainnet RedStone `SEP-40` (if `MAINNET_REDSTONE_ORACLE_ID` configured)
   - Horizon `/order_book` (`limit=50`) -> compute USD cost to move mid-price `+2%` / `-2%`
   - Horizon `/assets` -> inspect `flags` (`auth_required`, `auth_revocable`, `auth_clawback_enabled`)
   - Soroban RPC `getLedgerEntries` on `TripbarOracle` + Reflector contracts -> compute `liveUntilLedgerSeq - latestLedger`
   - `TripbarOracle::get_status(asset)` on Testnet + `deployments/testnet.json` bootstrap proof list.
3. Normalize all prices to `10^14`, compute cross-source `spreadBps`, stamp `SHA-256` snapshot hash, store in Upstash Redis, and return HTTP `200`.

#### Flow B: 1-Click Sponsored YieldBlox-Pattern Replay (`POST /api/sandbox/replay`)
1. Validate request JSON with Zod (`{ scenario: "YIELD_BLOX_100X" | "STALE_FEED" | "RESET", assetId, idempotencyKey }`).
2. Enforce Upstash rate limit (`5 req/min` per `SHA-256(ip)`) and check idempotency key.
3. Acquire fenced channel lease via `relayer.ts`.
4. Execute **1 single atomic Soroban Testnet transaction** (`<= 6s`):
   - **If `YIELD_BLOX_100X` or `STALE_FEED`:** Query current Testnet Reflector price for `EURC` (`~$1.05` on FX `CCSSO...`, matching YieldBlox's `~$1.05 -> $100` scale). Submit `TripbarBlendProbe::execute_sandbox_replay(...)` which atomically (a) sets `TripbarChaosFeed` to `$100.00` (or stale timestamp `now - 7200`), (b) calls `TripbarOracle::check_and_trip`, and (c) evaluates `probe_comparison` showing `TripbarChaosFeed: BORROW_APPROVED (DRAINED)` vs. `TripbarOracle: BORROW_BLOCKED (SAFE)`.
   - **If `RESET`:** Query current Testnet Reflector price + ledger timestamp, then submit `TripbarBlendProbe::execute_sandbox_reset(...)` (co-signed by `SANDBOX_GUARDIAN_SECRET_KEY` via `authorizeEntry`) which restores `TripbarChaosFeed` to live Reflector price + fresh timestamp and calls `TripbarOracle::reset_circuit`.
5. Invalidate `tripbar:telemetry:v1`, release channel lease, and return `ReplayProofResult` with live Stellar Expert Testnet `txHash` & `explorerUrl`.

### 5.2 Deterministic Input/Output Contracts

- **`GET /api/telemetry` Response (`200 OK`):**
  Matches `TelemetryResponse` Zod schema (`{ generatedAt, snapshotHash, cacheStatus, degraded, latestTestnetLedger, assets: AssetRiskReport[], bootstrapProofs }`).
- **`POST /api/sandbox/replay` Request / Response:**
  - Request: `{ "scenario": "YIELD_BLOX_100X", "assetId": "EURC:TESTNET_FX", "idempotencyKey": "..." }`
  - Response (`200 OK`): `{ "scenario": "YIELD_BLOX_100X", "assetId": "EURC:TESTNET_FX", "txHash": "...", "explorerUrl": "https://stellar.expert/explorer/testnet/tx/...", "observedSpreadBps": 942381, "circuitTripped": true, "unprotectedBorrowOutcome": "APPROVED (DRAINED)", "tripbarBorrowOutcome": "BLOCKED (SAFE)", "ttlLedgersAfter": 518400, "executedAt": "..." }`.
- **`tripbar` CLI (`packages/cli/src/index.ts`) & `pnpm demo`:**
  - `tripbar status [--json]` — Prints live Risk Matrix & TTL health.
  - `tripbar probe <assetId>` — Runs read-only `TripbarBlendProbe::probe_comparison` on Testnet.
  - `tripbar replay --scenario yieldblox|reset` — Runs the atomic Testnet replay/reset from terminal and prints Stellar Expert URL.
  - Root `pnpm demo`: Runs `tsx packages/cli/src/index.ts status && pnpm --filter web dev` for single-command local judging.

### 5.3 Durable Error Recovery
- **Upstream Feed Timeout:** If Pyth or Horizon fails while Reflector succeeds, return HTTP `200` with `degraded: true`, `feedStatus: "DEGRADED"` badge on the timed-out row, and last Redis snapshot (up to `120s`). Never synthesize fake prices.
- **Channel Sequence Collision (`tx_bad_seq`):** Refresh sequence number from `server.getAccount(channelPubkey)` and retry once within the same lease.
- **Low Testnet XLM Balance & Bootstrap Idempotency:** `bootstrap-testnet.ts` checks XLM balances before calling Friendbot (respecting backoff on `429`), persists `deployments/testnet.json` incrementally after every contract deploy/init so interrupted runs resume cleanly, and `relayer.ts` surfaces `FRIEND_BOT_TOPUP_REQUIRED` (`503`) if balance `< 50 XLM`.

---

## Chapter 6: Artifact, UI & Output Schemas

### 6.1 Structured Data Contract
- **Soroban Events Published by `TripbarOracle` & `TripbarBlendProbe`:**
  - `("tripbar", "tripped", asset)` -> `(reason: TripReason, observed_spread_bps: u32, ledger: u32, timestamp: u64)`
  - `("tripbar", "reset", asset)` -> `(guardian: Address, ledger: u32, timestamp: u64)`
  - `("tripbar", "chkpt", asset)` -> `(price: i128, ledger: u32, timestamp: u64)`
  - `("probe", "replay", asset)` -> `(unprotected_approved: bool, tripbar_approved: bool, spread_bps: u32)`
- **TypeScript Validation:** All API routes export strict Zod schemas shared with `apps/web` and `packages/cli` via `@tripbar/shared`.

### 6.2 Rendered Artifacts, View Specifications & Aesthetic Archetype
- **Locked Hallmark Theme (`theme-scout.mjs` Verified):**
  - **Theme:** **`Wayfind`** (`slug: "wayfind"`, `surfaceMode: "OPERATE"`, `sloplintScope: "app"`, `weapon: "editorial"` — Hairline Telemetry & Keyboard-First Table Workspace).
  - **Material & Typography:** Cool grey paper (`--color-paper`, L: 95.5, hue: 250), blue-black ink (`--color-ink`), `Chivo Mono` display & monospace tabular figures (`tabular-nums`), square `2px` ink borders, cobalt accent (`--color-accent`, hue: 264) for live state, amber figure highlight on dark ink plates.
  - **Mandatory CSS Entrypoint (`apps/web/src/app/globals.css`):**
    Line 1 MUST be `/* Hallmark · Wayfind */`, followed immediately by `@import "tailwindcss";`, `@import "./tokens.css";`, and `@import "./base.css" layer(base);`. (`tokens.css` and `base.css` reside directly in `apps/web/src/app/`.)
  - **Single Icon Family:** `@phosphor-icons/react` exclusively (no `lucide-react` mixing).
- **Anti-Card-Soup Floor & Layout Architecture (`1440px` Desktop & `375px` Mobile):**
  - **Maximum 3 bounded cards per viewport** across both desktop and `375px` mobile. Primary layout uses full-bleed hairline borders (`border-b`, `divide-y`, `border-rule`) rather than card grids:
    1. **Top Strip (Ink Plate Header):** `Tripbar` switchgear wordmark + Live Protocol 30 Testnet/Pubnet Ledger Pulse + `SEP-40` Drop-In Contract ID copy button + Live/Sandbox separation badge.
    2. **Primary Surface (Open Editorial Hairline Table — `RiskMatrixTable.tsx`):** High-density `divide-y` `tabular-nums` matrix (`overflow-x-auto` hairline table on `375px` mobile — never expands rows into cards!) showing Asset, Reflector Price, Pyth Price, Spread (`bps`), SDEX 2% Depth (`USD`), RWA Flags (`CLAWBACK` / `REVOCABLE` / `AUTH`), TTL Remaining (`ledgers`), and Circuit State (`ARMED` / `TRIPPED`).
    3. **Bottom Split Action Console (Max 2 Bounded Panels):**
       - **Panel A (`ReplaySandboxPanel.tsx`):** 1-Click *"Replay YieldBlox-Pattern 100x Spike on Testnet EURC ($1.05 -> $100)"* + *"Reset Sandbox Circuit"* controls + side-by-side `TripbarBlendProbe` verdict (`Unprotected: DRAINED` vs `Tripbar SEP-40: BLOCKED`) + clickable Stellar Expert tx links.
       - **Panel B (`Bootstrap Ledger Strip`):** Verified list of pre-bootstrapped Testnet txs from `deployments/testnet.json`.
- **Motion & CSS Discipline:** Explicit property transitions only (`transition-colors duration-150`, `transition-opacity duration-150`); `transition-all` is strictly banned. Zero unrequested 3D/GSAP bloat in `OPERATE` mode.

### 6.3 Dispatch & Telemetry
- Structured JSON logs emitted by Next.js Route Handlers (`{ route, requestId, cacheStatus, latencyMs, txHash }`) with zero secret values.
- Every on-chain mutation renders direct `https://stellar.expert/explorer/testnet/tx/<hash>` and `https://stellar.expert/explorer/testnet/contract/<id>` links.

---

## Chapter 7: Monorepo Structure & Environment Inventory

### 7.1 Target Repository Structure
```text
stellar-hacks-full-orbit/
├── Cargo.toml                                        # Rust workspace (soroban-sdk = "30.0.0", release opt-level="z")
├── package.json                                      # Root pnpm scripts ("demo", "bootstrap:testnet", "build", "test", "lint")
├── pnpm-workspace.yaml                               # Workspaces: apps/*, packages/*
├── tsconfig.base.json                                # Shared strict TypeScript config
├── biome.json                                        # Formatter & strict linter config
├── .env.example                                      # Normative zero-secret env template
├── .gitignore                                        # Excludes .env*, target/, node_modules/, .next/
├── README.md                                         # Judge-grade setup, 1-command demo & competitor diff matrix
├── skills-lock.json                                  # Project-scoped vetted skills lockfile
├── AGENTS.md                                         # Cross-tool agent entry pointer
├── .github/
│   └── workflows/
│       └── ci.yml                                    # Automated CI: cargo test, stellar contract build, vitest, next build
├── deployments/
│   └── testnet.json                                  # Populated by bootstrap-testnet.ts & seed-testnet-proofs.ts
├── crates/
│   └── tripbar-sep40/
│       ├── Cargo.toml                                # Local SEP-40 crate on soroban-sdk 30.0.0
│       ├── src/
│       │   └── lib.rs                                # Asset, PriceData, PriceFeedTrait, PriceFeedClient
│       └── tests/
│           └── wire_compat.rs                        # XDR & trait signature compatibility tests
├── contracts/
│   ├── tripbar-oracle/
│   │   ├── Cargo.toml
│   │   ├── src/
│   │   │   ├── types.rs                              # FailMode, TripReason, FeedSource, CircuitState, AssetPolicy, DataKey
│   │   │   ├── math.rs                               # Midpoint/trimmed median, U256 ceil spread_bps, non-floored ts
│   │   │   └── lib.rs                                # TripbarOracle SEP-40, try_* quorum, check_and_trip, guardian_halt, reset, extend_ttl
│   │   └── tests/
│   │       ├── storage_ttl.rs                        # Storage packing & all-key TTL bump assertions
│   │       ├── math_proptest.rs                      # proptest fuzzing: extreme prices, zero/neg, spikes
│   │       └── oracle_invariants.rs                  # Quorum, Guardian halt/reset, non-floored ts, max_clamp_age
│   ├── tripbar-chaos-feed/
│   │   ├── Cargo.toml
│   │   ├── src/
│   │   │   └── lib.rs                                # Explicit Testnet sandbox SEP-40 feed + caller allowlist + extend_ttl
│   │   └── tests/
│   │       └── chaos_feed.rs                         # Auth & sandbox price mutation tests
│   └── tripbar-blend-probe/
│       ├── Cargo.toml
│       ├── src/
│       │   └── lib.rs                                # Dynamic-decimals Blend probe + atomic execute_sandbox_replay/reset
│       └── tests/
│           ├── blend_probe_integration.rs            # End-to-end Soroban multi-contract borrow block & dynamic decimals tests
│           └── yieldblox_replay.rs                   # Full atomic YieldBlox-pattern spike, trip & reset tests
├── packages/
│   ├── shared/
│   │   ├── package.json
│   │   └── src/
│   │       ├── config.ts                             # Split loadPublicConfig() / loadRedisConfig() / loadRelayerConfig()
│   │       ├── schemas.ts                            # Canonical Zod schemas & deployments/testnet.json accessor
│   │       └── normalize.ts                          # 10^14 fixed-point normalization & spread math
│   ├── stellar-client/
│   │   ├── package.json
│   │   └── src/
│   │       ├── feeds.ts                              # Reflector SEP-40 & Pyth Hermes live reads
│   │       ├── horizon-ttl.ts                        # Horizon SDEX 2% depth, RWA issuer flags & Soroban RPC TTL probes
│   │       ├── risk.ts                               # Risk matrix aggregator + Upstash 15s SWR cache (direct local fallback)
│   │       ├── tx-builder.ts                         # simulateTransaction + assembleTransaction + dual-signer authorizeEntry
│   │       └── relayer.ts                            # OZ Channels + 3-account Redis-leased tx submitter
│   └── cli/
│       ├── package.json
│       └── src/
│           └── index.ts                              # tripbar CLI (status, probe, replay)
├── apps/
│   └── web/
│       ├── package.json
│       ├── next.config.ts                            # outputFileTracingIncludes for deployments/testnet.json
│       └── src/
│           ├── lib/
│           │   └── rate-limit.ts                     # Upstash sliding-window IP rate limiter + replay idempotency guard
│           ├── app/
│           │   ├── tokens.css                        # Hallmark Wayfind design tokens (moved from root)
│           │   ├── base.css                          # Hallmark Wayfind base layer (moved from root)
│           │   ├── globals.css                       # /* Hallmark · Wayfind */ + @import tailwindcss/tokens/base
│           │   ├── layout.tsx                        # Chivo Mono font + Wayfind shell
│           │   ├── page.tsx                          # Server-hydrated Wayfind operational console
│           │   └── api/
│           │       ├── telemetry/
│           │       │   └── route.ts                  # GET /api/telemetry (Upstash cached live feeds)
│           │       └── sandbox/
│           │           └── replay/
│           │               └── route.ts              # POST /api/sandbox/replay (rate-limited atomic Testnet tx)
│           └── components/
│               ├── HeaderStatusBar.tsx               # Ink plate header, ledger pulse, SEP-40 ID copy
│               ├── RiskMatrixTable.tsx               # Open hairline divide-y tabular-nums matrix (mobile overflow-x)
│               └── ReplaySandboxPanel.tsx            # 1-click YieldBlox-pattern replay & BlendProbe verdict view
├── scripts/
│   ├── check-wasm-sizes.ts                           # Asserts all built .wasm contracts < 64 KB
│   ├── probe-live-feeds.ts                           # Verifies live Reflector Testnet & Pyth Hermes feeds pre-deploy
│   ├── bootstrap-testnet.ts                          # Idempotent incremental deployer -> deployments/testnet.json
│   └── seed-testnet-proofs.ts                        # Executes 12-15 real Testnet proof txs & verifies 200 OK explorer links
├── verify/
│   └── tripbar-invariants.check.mjs                  # 6-property formal explicit-state verification script
└── tests/
    ├── unit/
    │   ├── workspace-smoke.test.ts                   # Verifies workspace manifests & package resolution
    │   ├── tooling-config.test.ts                    # Verifies tsconfig.base, biome, and @tripbar/shared manifest
    │   ├── config.test.ts                            # Smoke-boot env & config test (public + optional secrets)
    │   ├── shared-core.test.ts                       # Shared schema & deployment manifest accessor tests
    │   ├── normalize.test.ts                         # Fixed-point 10^14 & spread math unit tests
    │   ├── oracle-feeds.test.ts                      # Reflector & Pyth Hermes parser & normalization tests
    │   ├── horizon-ttl.test.ts                       # SDEX 2% depth, RWA flags, TTL calculation tests
    │   ├── risk-plane.test.ts                        # Risk matrix aggregation & Upstash SWR fallback tests
    │   ├── tx-builder.test.ts                        # Dual-signer authorizeEntry & XDR builder unit tests
    │   ├── wayfind-tokens.test.ts                    # Hallmark Wayfind tokens.css, base.css & web package tests
    │   ├── wayfind-layout.test.ts                    # Hallmark Wayfind CSS header & Chivo Mono layout tests
    │   ├── risk-matrix-table.test.tsx                # UI hairline table render & zero-empty-state test
    │   ├── replay-sandbox.test.tsx                   # Replay sandbox state & Stellar Expert link tests
    │   ├── property-gate.test.ts                     # Pure Vitest invariant verification (zero host-path coupling)
    │   ├── ci-env-hygiene.test.ts                    # Validates .env.example, .gitignore, and GitHub Actions CI
    │   └── submission-hygiene.test.ts                # Checks README 1-command demo, contract IDs & diff matrix
    ├── integration/
    │   ├── live-feeds-probe.test.ts                  # Live/recorded probe contract test for Reflector & Pyth
    │   ├── testnet-deploy.test.ts                    # Validates incremental deploy state in deployments/testnet.json
    │   ├── testnet-bootstrap.test.ts                 # Validates 12-15 real Testnet tx hashes & explorer URLs
    │   ├── relayer-lease.test.ts                     # Fenced Redis channel-lease & OZ fallback tests
    │   ├── cli-smoke.test.ts                         # tripbar CLI status/probe/replay command tests
    │   ├── api-telemetry.test.ts                     # GET /api/telemetry route schema & SWR headers test
    │   └── api-replay.test.ts                        # POST /api/sandbox/replay rate-limit & idempotency test
    └── e2e/
        └── full-orbit-smoke.test.ts                  # Full-stack smoke boot & live telemetry/probe E2E check
```

### 7.2 Dependency & Runtime Policy
- **Rust / Soroban:** Rust `>= 1.84` with `wasm32v1-none` target, `stellar-cli 30.0.1`, `soroban-sdk = "30.0.0"`, `proptest` (dev-dependency). Release profile strictly sets `opt-level = "z"`, `overflow-checks = true`, `lto = true`, `panic = "abort"`, `strip = "symbols"`.
- **Node / TypeScript:** Node `>= 22.12`, `pnpm` (`pnpm-lock.yaml`), `@stellar/stellar-sdk = "17.4.0"` (using `rpc.Server`), `next` (App Router), `react` 19, `tailwindcss` v4, `@phosphor-icons/react`, `@upstash/redis`, `zod`, `tsx`, `vitest`, `@biomejs/biome`.
- **Skill Governance:** Project-scoped vetted skills recorded in `skills-lock.json` under `.agents/skills/` via `skill-curator` (zero `-g -y` global bloat).

### 7.3 Complete `.env.example`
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

---

## Chapter 8: Phased Implementation Roadmap

### 8.1 Phase 01 Walking-Skeleton Smoke-Boot & Dependency Mandate
Phase `01` MUST hydrate all declared workspace dependencies (`Cargo.toml`, `package.json`, `pnpm-workspace.yaml`, `pnpm install`), move scaffolded `tokens.css`/`base.css` cleanly into `apps/web/src/app/`, verify `cargo check --workspace` and `stellar-cli 30.0.1` availability, and execute a real Walking-Skeleton Smoke-Boot test (`tests/unit/config.test.ts`) validating `loadPublicConfig()` (and optional Redis/Relayer parsers) against real `process.env` without mocks.

### 8.2 Sequential Core Phases (`01` through `07`)
- **Phase 01 — Workspace Manifests, Real-Env Config & `tripbar-sep40` Wire Crate:** Hydrates dependencies, implements `@tripbar/shared` split config + `10^14` normalization + Zod schemas, and authors local `crates/tripbar-sep40` on `soroban-sdk 30.0.0`.
- **Phase 02 — `TripbarOracle` Core Contract (`SEP-40` Quorum, Math & Self-Healing TTL):** Implements `types.rs`, overflow-safe `math.rs`, and `lib.rs` (`PriceFeedTrait` with `try_lastprice`/`try_decimals`, non-panicking `record_checkpoint`, `check_and_trip`, `guardian_halt`, guardian-gated `reset_circuit`, `get_status`, and all-key `extend_ttl`), verified by `proptest` fuzzing and invariant unit tests.
- **Phase 03 — Proof Harness Contracts (`TripbarChaosFeed`, `TripbarBlendProbe`) & WASM Build Gate:** Implements sandbox simulator feed + dynamic-decimals Blend borrow probe (`execute_sandbox_replay` & `execute_sandbox_reset` atomic composite txs), runs full Rust workspace tests, and enforces `< 64 KB` optimized WASMs via `scripts/check-wasm-sizes.ts`.
- **Phase 04 — Live Network Feed Probe, Idempotent Deploy & 15-Tx Seeding:** Executes live Reflector Testnet & Pyth Hermes pre-deploy probe (`scripts/probe-live-feeds.ts`), deploys & wires all 3 contracts incrementally (`scripts/bootstrap-testnet.ts`), and seeds 12–15 verified Testnet transactions (`scripts/seed-testnet-proofs.ts` -> `deployments/testnet.json`).
- **Phase 05 — Live Off-Chain Risk Plane & Upstash 15s SWR Telemetry Engine:** Implements Reflector/Pyth feeds (`feeds.ts`), Horizon SDEX 2%-depth + live `USTRY` clawback/revocable flags + RPC TTL probes (`horizon-ttl.ts`), and Upstash 15s SWR cache with local Redis-free CLI fallback (`risk.ts`).
- **Phase 06 — Dual-Signer Relayer (`authorizeEntry` + OZ Channels) & `tripbar` CLI:** Separates `tx-builder.ts` (`simulateTransaction` + `authorizeEntry` XDR assembly), `relayer.ts` (OZ Channels REST + 3-account Redis-leased fallback + `tx_bad_seq` retry), and `packages/cli/src/index.ts` (`status`, `probe`, `replay`).
- **Phase 07 — Hallmark `Wayfind` Operational UI & Rate-Limited Next.js API Routes:** Builds `rate-limit.ts` + `/api/telemetry` + `/api/sandbox/replay`, `HeaderStatusBar`, `RiskMatrixTable`, `ReplaySandboxPanel`, and server-hydrated `Wayfind` `OPERATE` console (`/* Hallmark · Wayfind */`, `@phosphor-icons/react`, max 3 bounded cards across desktop/375px mobile).

Zero-Mock Law across all phases: `unittest.mock`, `MagicMock`, `vi.mock`, `jest.mock`, `InMemory*` production stores, and `None`-wiring are strictly forbidden.

### 8.3 Mandatory Final Phase 08: Formal Verification, Submission Docs/CI, E2E Smoke-Boot & Critic Gate
Phase `08` delivers:
1. `verify/tripbar-invariants.check.mjs` — 6-property formal state-transition verification via `property-checker.mjs` covering `TripbarOracle` latching, `guardian_halt`, reset refusal on diverging feeds, `max_clamp_age_secs` expiry, and channel-lease safety.
2. Judge-grade submission hygiene: `.env.example`, `.gitignore`, `.github/workflows/ci.yml` (`cargo test`, `stellar contract build`, `vitest`, `next build`), and `README.md` (with 1-command `pnpm demo` & explicit diff matrix vs `soroban-oracle-safety` / `Templar-Protocol`).
3. Full-stack `tests/e2e/full-orbit-smoke.test.ts` + Mandatory Domain Gates + Fresh `Model="flash"` Critic subagent sign-off on `git diff` + localhost `375px` / `1440px` visual QA.

### 8.4 Concrete Verification Exit Criteria
- **Rust / Soroban Gate:**
  `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, and `stellar contract build` (`wasm32v1-none` WASMs `< 64 KB`).
- **TypeScript / Build / Formal Gate:**
  `pnpm tsc --noEmit`, `pnpm biome check .`, `pnpm vitest run`, `pnpm --filter web build`, and `node "$HOME/.gemini/config/skills/orchestrator-craft-guard/scripts/property-checker.mjs" verify/tripbar-invariants.check.mjs`.
- **UI & Delivery Gate:**
  `node "$HOME/.gemini/config/skills/hallmark/scripts/sloplint.mjs" apps/web/src --scope app --tier floor`, `node "$HOME/.gemini/config/skills/gemini-ui-director/scripts/audit-ui-slop.mjs" --target .`, and `python "$HOME/.gemini/config/skills/orchestrator-craft-guard/scripts/verify_delivery.py" --target . --test-timeout 300` exiting `0`.


---

## Appendix A: Live Production & Post-MVP Real-Product Sync (Dec 20, 2026)

This appendix documents the verified additions shipped beyond the initial MVP architecture while preserving all original Protocol 30, `SEP-40`, and key-isolation invariants:

1. **Public Production Deployment (Vercel):**
   - Live URL: `https://tripbar.vercel.app` (`rass-projects-22613bf8/tripbar`, `rootDirectory: apps/web`, `vercel.json` daily cron `0 8 * * *` targeting `/api/cron/keeper`).
   - Safe Testnet env vars synced (`NEXT_PUBLIC_TRIPBAR_*`, `CHAOS_ADMIN_SECRET_KEY`, `SANDBOX_GUARDIAN_SECRET_KEY`, `RELAYER_SECRET_KEYS`); **`ORACLE_ADMIN_SECRET_KEY` remains strictly offline-only**.
2. **Zero-Key Public Market Spot Fallback (`packages/stellar-client/src/feeds.ts`, `risk.ts`):**
   - Because unauthenticated Pyth Hermes endpoints return `HTTP 401`, `fetchPublicMarketSpotPrices` adds live CoinGecko spot prices with Kraken ticker fallback (strictly non-fatal best-effort) so active rows corroborate multi-source prices without rendering `Key unset`.
3. **Public AI-Agent & DeFi Risk Guard API (`packages/stellar-client/src/guard.ts`, `apps/web/src/app/api/v1/guard/[asset]/route.ts`):**
   - Exposes CORS-enabled `GET /api/v1/guard/{asset}` returning Zod-validated `SAFE` / `CAUTION` / `HALT` verdicts, reasons, `manipulationCost2PctUsd`, `spreadBps`, `recommendedFailMode`, and `sep40OracleContractId`. Also available via CLI: `tripbar guard <asset>`.
4. **24/7 Active Keeper Engine & SSRF-Safe Webhooks (`packages/stellar-client/src/keeper.ts`, `apps/web/src/app/api/cron/keeper/route.ts`):**
   - Evaluates live guard verdicts, raises `HALT` / `CAUTION` / `LOW_TTL` (`< 50,000` ledgers) alerts, optionally submits permissionless `record_checkpoint` transactions to maintain oracle liveness and TTLs, and dispatches SSRF-validated HTTPS webhooks (Discord, Slack, or JSON; blocks `http://`, `localhost`, RFC1918, `169.254.169.254`, `[::1]`, and embedded credentials).
   - Also available via CLI: `tripbar watch [--interval <secs>] [--once] [--webhook <https-url>] [--execute]`.
   - Note: `packages/cli/src/index.ts` resolves `deployments/testnet.json` and `.env.local` from both cwd and monorepo root (`../../`).
5. **Opt-In Non-Custodial Freighter Self-Deploy (`apps/web/src/lib/self-deploy.ts`, `PolicyDeployAndGuardPanel.tsx`):**
   - Uses `@stellar/freighter-api@^6.0.2` and `Operation.createCustomContract` targeting the already-live Testnet `TripbarOracle` WASM hash `ee6c7dc2b74f96e87a3ebb090ccf2e51c02cfd3a7eb1cbaa41f0fd4b2bf7e177`.
   - Developers deploy, initialize (`init`), and configure (`register_asset`) their own personal oracle contract while `3. Attack Proof` remains zero-wallet.
   - E2E live Testnet verification deployed **`CBICDNZSL7373VWPCV52PD4NIS7DI4BJ3YMUEZ74I56D3MZIL243DPHY`** (serving live `EURC` quorum price `106825983154885`).
6. **3-View Wayfind Command Center (`apps/web/src/components/`):**
   - Upgraded to a tabbed operational console (`1. Risk Monitor` with `TryHackSimulatorStrip`, `2. Policy Lab` with humanized `Emergency Freeze` / `Lock Safe Price` + self-deploy/guard/keeper panel, and `3. Attack Proof` with lazy-mounted 3D `CircuitQuorumStage`, dollar-impact verdict comparison, and collapsible 25-tx proof ledger).
7. **Verification Baseline:**
   - `verify_delivery.py`: **`10/10 PASS`** prior to transient public Mainnet RPC timeout in `live-feeds-probe.test.ts`; `103` tests, `6,480` formal reachable states, `88` AST-clean files, `80` carbon-clean files, `sloplint`: `0 FAIL, 0 REFLEX, 0 WARN` across 21 files.
