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
