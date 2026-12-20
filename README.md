# Tripbar — Multi-Oracle `SEP-40` Circuit Breaker & Liquidity Risk Plane for Stellar DeFi

**Drop-in `SEP-40` multi-oracle circuit breaker and live SDEX / RWA / TTL risk plane that snaps shut before a thin-book price spike drains your Stellar lending pool.**

> **Live Demo (Public):** https://tripbar.vercel.app  
> **Guard API:** `GET https://tripbar.vercel.app/api/v1/guard/USTRY`  
> **Built for:** Lending pool deployers, DAO risk stewards, and DeFi protocol engineers building on **Blend v2.1**, **DeFindex**, **Templar Precept**, and **Soroswap** who list tokenized RWAs (`USTRY`, `SAFO`, `SWEEP`) or thinner-liquidity assets (`EURC`).  
> **Grounded in Evidence:** Directly mitigates the Feb 22, 2026 **$10.8M YieldBlox / Blend v2** single-oracle thin-book manipulation exploit, Guardian-documented `SEP-40` timestamp-flooring collisions, and Soroban persistent/instance TTL archival risk on **Protocol 30 ("Bell")** (`soroban-sdk = "30.0.0"`, `stellar-cli 30.0.1`).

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

## 3-View Operational Console & Public HTTP API

1. **`1. Risk Monitor`:** Starts with the instant 0ms **3-step Attack Story Strip** (`$10.69M` unprotected vault vs Tripbar-protected vault), followed by the live **Mainnet Horizon `USTRY`** SDEX 2% manipulation cost signage plate (fluctuating live with orderbook depth, observed as thin as `$58`–`$59` during off-peak liquidity), interactive depth/spread chart, and full `Tracked assets matrix` with `%` spreads, issuer flags (`CLAWBACK`, `REVOCABLE`, `AUTH`), and Soroban TTL meters.
2. **`2. Policy Lab`:** Plain-English threshold & FailMode stress tester (**Emergency Freeze** `HaltReturnNone` vs **Lock Safe Price** `ClampToLastSafeTWAP`), live Soroban CLI + `PriceFeedClient` drop-in snippet, **Opt-In Freighter Self-Deploy** (`Deploy your own TripbarOracle` from live Testnet WASM hash `ee6c7dc2b74f96e87a3ebb090ccf2e51c02cfd3a7eb1cbaa41f0fd4b2bf7e177`, E2E verified instance `CBICDNZSL7373VWPCV52PD4NIS7DI4BJ3YMUEZ74I56D3MZIL243DPHY`), live **`Probe Guard API`**, and **`Run Keeper Check`** with SSRF-protected HTTPS webhook testing.
3. **`3. Attack Proof`:** Interactive 3D Three.js switchgear anatomy rig (`Pause`/`Resume`, drag-to-orbit, 4 stages, `Preview trip`), gas-sponsored atomic 1-tx YieldBlox replay (zero wallet required), and collapsible **25-tx Verified Testnet proof ledger**.

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/telemetry` | `GET` | Live multi-source telemetry snapshot (`Reflector`, `CoinGecko`/`Kraken` spot fallback, Horizon SDEX/flags, Soroban TTLs) |
| `/api/v1/guard/{asset}` | `GET` | Public CORS-enabled machine-readable risk verdict (`SAFE` / `CAUTION` / `HALT`) for AI agents and DeFi routers |
| `/api/cron/keeper` | `GET` / `POST` | Active keeper scan + optional permissionless `record_checkpoint` (`GET` with `CRON_SECRET`) or SSRF-safe HTTPS webhook test (`POST`) |
| `/api/sandbox/replay` | `POST` | Gas-sponsored Testnet atomic replay (`YIELD_BLOX_100X`, `STALE_FEED`, `RESET`) on `TripbarChaosFeed` + `TripbarBlendProbe` |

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

- **Untouched Live Risk Matrix:** `GET /api/telemetry` reads live, unmodified **Testnet Reflector Crypto/FX** (`CCYOZ...`, `CCSSO...`), **Mainnet Reflector Crypto** (`CAFJZ...`), **Public CoinGecko/Kraken Spot** fallback (when `PYTH_API_KEY` is blank), **Mainnet Horizon `/order_book`** (2%-depth manipulation cost), **Mainnet Horizon `/assets`** (`USTRY` `GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC` live `CLAWBACK` & `REVOCABLE` flags), and **Soroban RPC `getLedgerEntries`** TTL horizons.
- **24/7 Active Keeper & Public Risk Guard API:**
  - `GET /api/v1/guard/{asset}` returns machine-readable `SAFE` / `CAUTION` / `HALT` verdicts, manipulation costs, spread bps, and recommended `FailMode` for AI agents and DeFi routers.
  - `GET/POST /api/cron/keeper` and `tripbar watch` run active risk/TTL watch loops and deliver SSRF-protected HTTPS webhook alerts (Discord, Slack, or JSON) with optional permissionless `record_checkpoint` execution to keep Soroban TTLs alive.
- **Opt-In Self-Service Freighter Deployment (`2. Policy Lab`):** Developers can connect Freighter (Testnet) to deploy, initialize, and configure their own personal `TripbarOracle` instance directly from the live on-chain WASM hash (`ee6c7dc2...`) while keeping `3. Attack Proof` zero-wallet for instant evaluation.
- **Explicit Testnet Attack Sandbox (`TripbarChaosFeed`):** Because live Reflector and Pyth feeds cannot (and must not) be manipulated in public demos, interactive **YieldBlox 100x Spike** and **Stale Feed** replays execute real Stellar Testnet transactions that spike **`TripbarChaosFeed` (`CA2CH...`)**, trigger permissionless `TripbarOracle::check_and_trip()`, and verify borrow halts on **`TripbarBlendProbe` (`CBEJT...`)**. The UI isolates live feeds from sandbox controls with explicit `Testnet attack sandbox` badging.
- **`$0` Zero-Key Disclosure (`UNCONFIGURED`):** Pyth Hermes public unauthenticated endpoints return HTTP `401` on this runtime environment, and `MAINNET_REDSTONE_ORACLE_ID` is empty unless configured. Rather than faking fallback prices, unconfigured feeds render cleanly as `UNCONFIGURED` (`pythPrice1e14: null`), or accept an optional `PYTH_API_KEY` in server env.
- **What's Built vs. What's Next:** Mainnet deployments with real user funds, user accounts/OAuth, governance voting, and PagerDuty webhooks are intentionally out of scope for this hackathon slice. Testnet relayer execution uses OpenZeppelin Channels Testnet (`OZ_CHANNELS_API_KEY`) or a 3-account Friendbot Testnet channel pool (`RELAYER_SECRET_KEYS`) stored strictly server-side; `ORACLE_ADMIN_SECRET_KEY` is offline-only (`scripts/bootstrap-testnet.ts`) and never referenced by web routes or browser bundles.

---

## How to run

### 1. Configure Environment (Zero Secrets Required for Read-Only Telemetry)
Copy the normative template [`.env.example`](.env.example) to `.env.local` (all secrets remain empty for local read-only mode; fill server-only `CHAOS_ADMIN_SECRET_KEY`, `SANDBOX_GUARDIAN_SECRET_KEY`, and `RELAYER_SECRET_KEYS` / `OZ_CHANNELS_API_KEY` only if submitting live Testnet replay transactions):

```bash
cp .env.example .env.local
```

### 2. Prerequisites & Install
- **Node.js** `>= 22.12` and **`pnpm`** `11.18.0`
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
