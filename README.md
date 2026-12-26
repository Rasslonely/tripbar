# Tripbar — Multi-Oracle `SEP-40` Circuit Breaker & Liquidity Risk Plane for Stellar DeFi

**Drop-in Protocol 30 (`soroban-sdk = "30.0.0"`, `wasm32v1-none`) multi-oracle `SEP-40` circuit breaker and live SDEX / RWA / TTL risk plane that snaps shut before a thin-book price spike drains your Stellar lending pool.**

[![CI](https://github.com/Rasslonely/tripbar/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/Rasslonely/tripbar/actions/workflows/ci.yml)
[![Live Console](https://img.shields.io/badge/Live_Demo-tripbar.vercel.app-2553F3?style=flat-square)](https://tripbar.vercel.app)
[![Guard API](https://img.shields.io/badge/Guard_API-SAFE%20%2F%20CAUTION%20%2F%20HALT-0B7A4B?style=flat-square)](https://tripbar.vercel.app/api/v1/guard/USTRY)
[![Stellar Protocol 30](https://img.shields.io/badge/Stellar-Protocol_30_Testnet-1B1F2A?style=flat-square)](https://stellar.expert/explorer/testnet/contract/CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU)
[![Verification](https://img.shields.io/badge/Checks-108_Tests_%7C_6%2C480_States-2553F3?style=flat-square)](#5-full-verification-suite)
[![License: MIT](https://img.shields.io/badge/License-MIT-525C6E?style=flat-square)](LICENSE)

> **30-Second Judge Quickstart (Zero Wallet Required)**  
> 1. Open **[https://tripbar.vercel.app](https://tripbar.vercel.app)** → click **`Inject 100x Fake Price ($100)`** to simulate the Feb 2026 YieldBlox attack instantly (`$10.69M` unprotected loss vs. `$0 lost` with Tripbar).  
> 2. Switch to **`2. Policy Lab`** → test **Emergency Freeze** (`HaltReturnNone`) vs. **Lock Safe Price** (`ClampToLastSafeTWAP`), click **`Probe Guard API`**, or deploy your own `TripbarOracle` via Freighter.  
> 3. Switch to **`3. Attack Proof`** → inspect the 3D switchgear and execute a **real atomic 1-tx Stellar Testnet replay** (gas-sponsored, no wallet needed).  
> **Guard API:** `curl https://tripbar.vercel.app/api/v1/guard/USTRY`  
> **Built for:** Lending pool deployers, DAO risk stewards, AI trading agents, and DeFi protocol engineers building on **Blend v2.1**, **Etherfuse `USTRY`**, **DeFindex**, **Templar Precept**, and **Soroswap**.

---

## Why Tripbar Exists

On **February 22, 2026**, a single thin-book oracle price manipulation drained **$10.8M** from a YieldBlox / Blend v2 pool on Stellar. As tokenized RWAs (`USTRY`, `SAFO`, `SWEEP`) and thinner-liquidity FX assets (`EURC`) migrate on-chain, single-feed `SEP-40` consumers remain exposed to three failure modes:

1. **Thin-book spoofing:** Moving a shallow SDEX order book temporarily inflates collateral valuation without crossing a multi-oracle quorum.
2. **Timestamp-flooring collisions:** Unsafe oracle resolution flooring can produce future-dated or masked stale timestamps (`CAP-0088`).
3. **Silent Soroban TTL archival:** Expired persistent/instance entries freeze price reads unexpectedly when no active keeper extends TTLs.

Tripbar closes all three gaps with a **drop-in `SEP-40` replacement contract** requiring zero changes to existing Blend `PriceFeedClient` borrow logic, paired with a live `$0` off-chain risk plane and 24/7 active keeper.

---

## System Architecture

![Tripbar System Architecture](docs/assets/tripbar-architecture.png)

*Editorial schematic styled with `diagram-design` principles.* Tripbar cleanly separates **four zones**:
- **1. Live Public Streams (`$0`):** Untouched Mainnet/Testnet **Reflector `SEP-40`** contracts (`CCYOZ...`, `CCSSO...`, `CAFJZ...`), **RedStone Mainnet** contracts (`CA526...` multi-feed batch & `CBMGL...` `SEP-40` wrapper for all 6 assets including `USTRY` & `EURC`, zero API key), **Horizon** `/order_book` & `/assets` (SDEX 2%-depth manipulation cost + live `USTRY` issuer flags), **CoinGecko → Kraken** spot fallback, and **Soroban RPC** `getLedgerEntries` TTL meters.
- **2. Off-Chain Risk Plane:** Typed **Next.js** routes (`/api/telemetry`, CORS-enabled `/api/v1/guard/{asset}`, SSRF-safe `/api/cron/keeper`) shielded by **Upstash Redis** (15s SWR cache, 5 req/min IP limit, fenced channel leases) and a 3-account Testnet relayer pool (with OpenZeppelin Channels support).
- **3. Stellar Protocol 30 On-Chain (`wasm32v1-none`):** **`TripbarOracle`** (trimmed median / midpoint quorum, strict `effective_ts <= ledger_ts`, per-asset `FailMode`, automatic `extend_ttl(17_280, 518_400)`), explicitly badged **`TripbarChaosFeed`** sandbox simulator, and **`TripbarBlendProbe`** atomic borrow verifier.
- **4. Operator, Developer & Agent Surfaces:** Wayfind 3-view console, machine-readable Guard API for AI agents/routers, `tripbar` CLI/keeper, and opt-in **Freighter Self-Deploy** from the live Testnet WASM hash.

---

## How Tripbar Stops an Attack Before Tx #1

![YieldBlox Attack Defense Sequence](docs/assets/tripbar-exploit-sequence.png)

In a **single atomic Stellar Testnet transaction** (`TripbarBlendProbe::execute_sandbox_replay`), Tripbar proves both sides side-by-side:
- **Unprotected single-oracle pool:** Reads the poisoned `100x` feed (`$1.07 → $100.00`) with no quorum check → **`BORROW APPROVED` (`$10.69M` drained)**.
- **Tripbar-protected pool:** Compares `TripbarChaosFeed` (`$100.00`) against untouched live Testnet Reflector (`~$1.07`, spread `> 9,200 bps`) → latches **`CircuitState::Tripped`**, extends TTL to `518,400` ledgers, returns **`None`** (`HaltReturnNone`) → **`BORROW BLOCKED` (`$0` lost)**.

---

## Live 3-View Operational Console

### 1. Risk Monitor (`100x` Instant Simulator, Live SDEX Depth & Asset Matrix)
Starts with an instant 0ms **3-step Attack Story Strip** (`$10.69M` unprotected vault vs. Tripbar-protected vault), followed by the live **Mainnet Horizon `USTRY`** SDEX 2% manipulation cost signage plate (fluctuating live with orderbook depth, observed as thin as `$58`–`$59` during off-peak liquidity), log-scale manipulation cost chart across all 6 assets, and full `Tracked assets matrix` with `%` spreads, issuer flags (`CLAWBACK`, `REVOCABLE`, `AUTH`), and Soroban TTL meters.

![Tripbar 1. Risk Monitor Screenshot](docs/assets/dashboard-risk-monitor.png)

### 2. Policy Lab (FailMode Stress Tester, Guard API, Keeper & Freighter Self-Deploy)
Plain-English threshold & FailMode stress tester (**Emergency Freeze** `HaltReturnNone` vs. **Lock Safe Price** `ClampToLastSafeTWAP`), generated Soroban CLI + `PriceFeedClient` drop-in snippet, **Opt-In Freighter Self-Deploy** (`Deploy your own TripbarOracle` from live Testnet WASM hash `ee6c7dc2b74f96e87a3ebb090ccf2e51c02cfd3a7eb1cbaa41f0fd4b2bf7e177`, E2E verified instance `CBICDNZSL7373VWPCV52PD4NIS7DI4BJ3YMUEZ74I56D3MZIL243DPHY`), live **`Probe Guard API`**, and **`Run Keeper Check`** with SSRF-protected HTTPS webhook testing.

![Tripbar 2. Policy Lab Screenshot](docs/assets/dashboard-policy-lab.png)

### 3. Attack Proof (3D Quorum Switchgear & Atomic Testnet Replay)
Interactive 3D Three.js switchgear anatomy rig (`Pause`/`Resume`, drag-to-orbit, 4 stages, `Preview trip`), gas-sponsored atomic 1-tx YieldBlox replay (zero wallet required), side-by-side impact verdict, and collapsible **25-tx Verified Testnet proof ledger**.

![Tripbar 3. Attack Proof Screenshot](docs/assets/dashboard-attack-proof.png)

---

## Live Protocol 30 Testnet Deployments & Verified Proofs

All smart contracts are compiled to `wasm32v1-none` (`< 64 KB`), deployed to **Stellar Testnet (Protocol 30)**, and exercised end-to-end across **25 confirmed Testnet transactions** recorded in [`deployments/testnet.json`](deployments/testnet.json):

| Contract | Purpose | Testnet Contract ID | Explorer |
| :--- | :--- | :--- | :--- |
| **`TripbarOracle`** | Drop-in `SEP-40` multi-oracle aggregator, trimmed median / midpoint, non-floored timestamps (`effective_ts <= ledger_ts`), FailModes (`HaltReturnNone` / `ClampToLastSafeTWAP`), & auto `extend_ttl` | `CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU) |
| **`TripbarChaosFeed`** | Explicitly badged Testnet attack-simulator `SEP-40` feed (`caller` allowlisted) paired alongside untouched live Testnet Reflector | `CA2CH7YH3VF44IVJDLDMQOTG2YCWA3DHU7INCT5UOQ52XIHZLO7A4N3V` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CA2CH7YH3VF44IVJDLDMQOTG2YCWA3DHU7INCT5UOQ52XIHZLO7A4N3V) |
| **`TripbarBlendProbe`** | Atomic `execute_sandbox_replay` & `execute_sandbox_reset` Borrow Verifier proving Unprotected (`BORROW_APPROVED`) vs Tripbar (`BORROW_BLOCKED`) in 1 Testnet tx | `CBEJTHJM37WW2MXN2G4YVT2SJCARSEGF47UIPEO2UZ7XVW7WIC5CPQRE` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CBEJTHJM37WW2MXN2G4YVT2SJCARSEGF47UIPEO2UZ7XVW7WIC5CPQRE) |

### Highlighted Verified Testnet Proof Transactions (`deployments/testnet.json`)

| Proof Step | Confirmed Testnet Transaction |
| :--- | :--- |
| `deploy_oracle` | https://stellar.expert/explorer/testnet/tx/a3b2d9807251266097b4af7d0a4da4f5b416c1533104878bff46d808285e54fa |
| `seed_checkpoint_1_eurc` | https://stellar.expert/explorer/testnet/tx/18b00e2766a0b7c333cc7bc6d9113a0daa4dc23fa53000264bce9abc45b7ae62 |
| `seed_blend_probe_1_healthy` | https://stellar.expert/explorer/testnet/tx/91811f0e1b88dfdeae7ae67a5225a790c60722f9f4a99fbf299174494e17d7be |
| `seed_trip_1_yieldblox_eurc` | https://stellar.expert/explorer/testnet/tx/dc86f33355be3b2e4ef79cdec1ac32e3237b418edddf288f9bbf7b7c365a4f5d |
| `seed_blend_probe_2_tripped` | https://stellar.expert/explorer/testnet/tx/8f7c2fd91d64fd9ce94c0d9be0d4167411bc0f6fa08608203e03679034a82ec7 |
| `seed_reset_1_eurc` | https://stellar.expert/explorer/testnet/tx/65fc5609d26b9bab1f00d6ed7481dd792110a7665afbc887885a1b4b4c988350 |
| `seed_trip_2_stale_eurc` | https://stellar.expert/explorer/testnet/tx/81627a954a17f1c322305ec93328df2883a4b9072872939b8eec20ac4e873d07 |
| `seed_trip_3_spike_xlm` | https://stellar.expert/explorer/testnet/tx/a1b5e02ca529cc80e9762231eef1464dfffa8cb51779f2fe81c6bab63e5538ed |

---

## Public HTTP API

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/telemetry` | `GET` | Live multi-source telemetry snapshot (`Reflector`, `CoinGecko`/`Kraken` spot fallback, Horizon SDEX/flags, Soroban TTLs) |
| `/api/v1/guard/{asset}` | `GET` | Public CORS-enabled machine-readable risk verdict (`SAFE` / `CAUTION` / `HALT`) for AI agents and DeFi routers |
| `/api/cron/keeper` | `GET` / `POST` | Fail-closed `CRON_SECRET`-authenticated keeper cycle + optional `record_checkpoint` (`GET`, `503` if unset) or IP-rate-limited, DNS/redirect-SSRF-protected webhook scan (`POST`, cached SWR) |
| `/api/sandbox/replay` | `POST` | Gas-sponsored Testnet atomic replay (`YIELD_BLOX_100X`, `STALE_FEED`, `RESET`) on `TripbarChaosFeed` + `TripbarBlendProbe` |

### Drop-In Integration Examples (`examples/`)

- **Zero-dependency AI Agent / Router pre-trade gate:** Run live against production or localhost (`SAFE` → `ALLOW_TRADE`, `CAUTION` → `REDUCE_LIMIT_OR_REVIEW`, `HALT` → `ABORT_TRANSACTION`):
  ```bash
  node examples/guard-agent-gate.mjs
  ```
- **Soroban Protocol 30 lending pool consumer:** See [`examples/blend-sep40-consumer.rs`](examples/blend-sep40-consumer.rs) for how a Blend v2.1 pool drops in `TripbarOracle` via standard `SEP-40` `PriceFeedClient::lastprice(&asset)` with fail-closed `OracleCircuitHalted` abort behavior.
- **Pinned `TripbarOracle` Testnet WASM Hash:** `ee6c7dc2b74f96e87a3ebb090ccf2e51c02cfd3a7eb1cbaa41f0fd4b2bf7e177` (reproducible with `rust-toolchain.toml` targeting `wasm32v1-none`).

---

## How Tripbar Differs

| Capability | **`Tripbar`** | `soroban-oracle-safety` | `Templar-Protocol` | `script3/sep-40-oracle` |
| :--- | :--- | :--- | :--- | :--- |
| **Multi-Oracle `SEP-40` Quorum** | Trimmed median (`N >= 3`) / midpoint (`N = 2`) with fault-isolated `try_lastprice` / `try_decimals` | Single-oracle history delta wrapper | Internal institutional proxy kernel | Trait definition & interface crate |
| **Guardian Timestamp Safety** | Strict non-floored `effective_ts <= ledger_ts` (`CAP-0088`) | Standard `prices()` loop | Windowed history bounds | Interface only |
| **SDEX 2%-Depth & RWA Flags** | Live Horizon `/order_book` 2%-depth cost + live Mainnet `USTRY` `AUTH_CLAWBACK_ENABLED` / `AUTH_REVOCABLE` telemetry | None | None | None |
| **Soroban TTL Self-Healing** | Automatic `extend_ttl(17_280, 518_400)` on instance & per-asset persistent keys + live RPC TTL dashboarding | Manual | Internal only | None |
| **Blend-Tested FailModes** | Per-asset `HaltReturnNone` vs `ClampToLastSafeTWAP` (`max_clamp_age_secs` fail-closed) + `TripbarBlendProbe` | Pause/fallback only | Internal health logic | None |
| **Explicit-State Verification** | Exhaustive 6,480-state JS/TS model checker (`verify/tripbar-invariants.check.mjs`) + Rust `proptest` fuzzing | Unit tests | Contract tests | Wire tests |

---

## Live vs. Sandbox Boundary (Honest Disclosures)

- **Untouched Live Risk Matrix:** `GET /api/telemetry` reads live, unmodified **Testnet Reflector Crypto/FX** (`CCYOZ...`, `CCSSO...`), **Mainnet Reflector Crypto** (`CAFJZ...`), **Mainnet RedStone Multi-Feed & `SEP-40` Wrapper** (`CA526...` batch `read_price_data` for `XLM`, `USDC`, `BTC`, `ETH`, `USTRY` + `CBMGL...` `lastprice` for `EURC`, `$0` zero-key), **Public CoinGecko/Kraken Spot** fallback (when `PYTH_API_KEY` is blank), **Mainnet Horizon `/order_book`** (2%-depth manipulation cost), **Mainnet Horizon `/assets`** (`USTRY` `GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC` live `CLAWBACK` & `REVOCABLE` flags), and **Soroban RPC `getLedgerEntries`** TTL horizons.
- **24/7 Active Keeper & Public Risk Guard API:**
  - `GET /api/v1/guard/{asset}` returns machine-readable `SAFE` / `CAUTION` / `HALT` verdicts, manipulation costs, spread bps, and recommended `FailMode` for AI agents and DeFi routers.
  - `GET/POST /api/cron/keeper` and `tripbar watch` run active risk/TTL watch loops and deliver SSRF-protected HTTPS webhook alerts (Discord, Slack, or JSON) with optional permissionless `record_checkpoint` execution to keep Soroban TTLs alive.
- **Opt-In Self-Service Freighter Deployment (`2. Policy Lab`):** Developers can connect Freighter (Testnet) to deploy, initialize, and configure their own personal `TripbarOracle` instance directly from the live on-chain WASM hash (`ee6c7dc2...`) while keeping `3. Attack Proof` zero-wallet for instant evaluation.
- **Explicit Testnet Attack Sandbox (`TripbarChaosFeed`):** Because live Reflector and RedStone feeds cannot (and must not) be manipulated in public demos, interactive **YieldBlox 100x Spike** and **Stale Feed** replays execute real Stellar Testnet transactions that spike **`TripbarChaosFeed` (`CA2CH...`)**, trigger permissionless `TripbarOracle::check_and_trip()`, and verify borrow halts on **`TripbarBlendProbe` (`CBEJT...`)**. The UI isolates live feeds from sandbox controls with explicit `Testnet attack sandbox` badging.
- **`$0` Zero-Key Disclosure (`UNCONFIGURED`):** All 6 tracked assets (including `USTRY` and `EURC`) read live **RedStone Mainnet** on-chain prices without API keys (`CA526...` / `CBMGL...`). Optional Pyth Hermes unauthenticated endpoints return HTTP `401` on this runtime environment, so Pyth renders cleanly as `UNCONFIGURED` (`pythPrice1e14: null`) unless `PYTH_API_KEY` is provided in server env (and `MAINNET_REDSTONE_ORACLE_ID` remains an optional `SEP-40` override).
- **What's Built vs. What's Next:** Mainnet deployments with real user funds, user accounts/OAuth, governance voting, and PagerDuty webhooks are intentionally out of scope for this hackathon slice. Testnet relayer execution uses OpenZeppelin Channels Testnet (`OZ_CHANNELS_API_KEY`) or a 3-account Friendbot Testnet channel pool (`RELAYER_SECRET_KEYS`) stored strictly server-side; `ORACLE_ADMIN_SECRET_KEY` is offline-only (`scripts/bootstrap-testnet.ts`) and never referenced by web routes or browser bundles.
- **Build Timeline & Originality Disclosure:** Initial commit `e09259b` (Dec 14, 2026 morning UTC) contained only architectural planning specs and base CSS tokens. **100% of Soroban contracts, API routes, CLI tooling, the 3-view operational console, verification suites, and live Stellar Testnet deployments** were authored and deployed within the official Dec 14–29, 2026 Stellar Hacks: Full Orbit window.

### Security & Known Limitations (v1 Testnet)

- **Conservative `N >= 3` spread bound:** `TripbarOracle::evaluate_live` computes trimmed median for `N >= 3` feeds, while v1 spread checks intentionally use untrimmed `(min_p, max_p)` to favor fail-closed safety over liveness; quorum-cluster inlier spread is planned for Mainnet v2.
- **Lifecycle & role rotation:** The deployed Testnet `TripbarOracle` (`CAB7K...`) uses one-time `init()` (already initialized on-chain). Protocol 30 `pub fn __constructor(...)` and two-step `Ownable2Step` admin/guardian rotation are planned for Mainnet v2 prior to external Rust audits.
- **`VelocityJump` & clamp bounds:** After prolonged keeper downtime during `> max_step_bps` market moves, a guardian re-anchors via `reset_circuit` once feeds agree. `max_clamp_age_secs` is enforced strictly on `lastprice()` (the Blend v2 `PriceFeedClient` borrow path); extending clamp-age checks to historical `price()`/`prices()` is slated for v2.
- **Verification scope:** `verify/tripbar-invariants.check.mjs` exhaustively checks the 6,480-state JS/TS protocol state-machine model alongside 28 native Rust contract tests and `proptest` fuzzing (not WASM bytecode symbolic execution).
- **Freighter self-deploy feed pairing:** Self-service Testnet deploy in `2. Policy Lab` is scoped to `EURC` (`Reflector FX + Reflector Crypto`, both `Asset::Other` wire-compatible), because Testnet SDEX Reflector (`CAVLP5...`) indexes `Asset::Stellar` SACs rather than `Asset::Other` symbols.

---

## How to run

### 1. Configure Environment (Zero Secrets Required for Read-Only Telemetry)
Copy the normative template [`.env.example`](.env.example) to `.env.local` (all secrets remain empty for local read-only mode; fill server-only `CHAOS_ADMIN_SECRET_KEY`, `SANDBOX_GUARDIAN_SECRET_KEY`, and `RELAYER_SECRET_KEYS` / `OZ_CHANNELS_API_KEY` only if submitting live Testnet replay transactions):

```bash
cp .env.example .env.local
```

### 2. Prerequisites & Install
- **Node.js** `>= 22.13` and **`pnpm`** `11.18.0`
- *(Optional, for rebuilding/testing Rust contracts)* **Rust** stable with `wasm32v1-none` target & **`stellar-cli 30.0.1`**

```bash
pnpm install
```

### 3. 1-Command Local Startup (`pnpm demo`)
Prints live Testnet/Mainnet telemetry from the `tripbar` CLI and starts the Next.js operational console on `http://localhost:3000`:

```bash
pnpm demo
```

### 4. CLI Commands
```bash
pnpm --filter @tripbar/cli exec tsx src/index.ts status
pnpm --filter @tripbar/cli exec tsx src/index.ts guard USTRY
pnpm --filter @tripbar/cli exec tsx src/index.ts watch --once
pnpm --filter @tripbar/cli exec tsx src/index.ts probe XLM:native
pnpm --filter @tripbar/cli exec tsx src/index.ts replay --scenario yieldblox --asset EURC:TESTNET_FX
```

### 5. Full Verification Suite
```bash
# Formal 6-property explicit-state verification (6,480 reachable states)
node verify/tripbar-invariants.check.mjs --json

# TypeScript, Biome lint/format, Vitest suite & Next.js production build
pnpm biome check .
pnpm tsc --noEmit
pnpm vitest run
pnpm --filter web build

# Rust / Soroban Protocol 30 suite & WASM size gate (< 64 KB)
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
stellar contract build
pnpm check:wasm
```
