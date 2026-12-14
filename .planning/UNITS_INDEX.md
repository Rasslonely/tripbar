# Execution Unit Index

Master index mapping every unit to its file budget and dedicated test(s).

| Milestone | Phase | Unit | Title | Target Files | Dedicated Test(s) | Dependencies |
|---|---|---|---|---:|---|---|
| M01 | 01 | 01-01 | Workspace Manifests & Root Demo Scripts | 3 | `tests/unit/workspace-smoke.test.ts` | none |
| M01 | 01 | 01-02 | Tooling Configs & Shared Package Manifest | 3 | `tests/unit/tooling-config.test.ts` | 01-01 |
| M01 | 01 | 01-03 | Split Real-Env Config, Zod Schemas & 10^14 Normalization | 3 | `tests/unit/config.test.ts`, `tests/unit/shared-core.test.ts`, `tests/unit/normalize.test.ts` | 01-02 |
| M01 | 01 | 01-04 | Local `tripbar-sep40` Soroban 30.0.0 Wire Crate | 2 | `crates/tripbar-sep40/tests/wire_compat.rs` | 01-01 |
| M02 | 02 | 02-01 | `TripbarOracle` State Types, `FeedSource` & All-Key TTL Helpers | 2 | `contracts/tripbar-oracle/tests/storage_ttl.rs` | 01-04 |
| M02 | 02 | 02-02 | Overflow-Safe Median, Spread BPS & Non-Floored Timestamp Math | 1 | `contracts/tripbar-oracle/tests/math_proptest.rs` | 02-01 |
| M02 | 02 | 02-03 | `TripbarOracle` `PriceFeedTrait`, `guardian_halt` & Circuit Breaker | 1 | `contracts/tripbar-oracle/tests/oracle_invariants.rs` | 02-01, 02-02 |
| M03 | 03 | 03-01 | `TripbarChaosFeed` Sandbox `SEP-40` Contract | 2 | `contracts/tripbar-chaos-feed/tests/chaos_feed.rs` | 01-04 |
| M03 | 03 | 03-02 | `TripbarBlendProbe` Dynamic-Decimals Borrow & Atomic Replay | 2 | `contracts/tripbar-blend-probe/tests/blend_probe_integration.rs` | 02-03, 03-01 |
| M03 | 03 | 03-03 | YieldBlox Atomic Replay Suite & `<64 KB` WASM Size Gate | 1 | `contracts/tripbar-blend-probe/tests/yieldblox_replay.rs` | 03-02 |
| M04 | 04 | 04-01 | Live Reflector Testnet & Pyth Hermes Pre-Deploy Probe | 1 | `tests/integration/live-feeds-probe.test.ts` | 01-03, 03-03 |
| M04 | 04 | 04-02 | Idempotent Testnet Contract Deploy & Registration | 2 | `tests/integration/testnet-deploy.test.ts` | 04-01 |
| M04 | 04 | 04-03 | 15-Transaction Testnet Proof Seeding & 200 OK Verification | 1 | `tests/integration/testnet-bootstrap.test.ts` | 04-02 |
| M05 | 05 | 05-01 | Reflector SEP-40 & Pyth Hermes Live Feed Readers | 2 | `tests/unit/oracle-feeds.test.ts` | 01-03, 04-03 |
| M05 | 05 | 05-02 | Horizon SDEX 2% Depth, RWA Issuer Flags & RPC TTL Probes | 1 | `tests/unit/horizon-ttl.test.ts` | 05-01 |
| M05 | 05 | 05-03 | Risk Matrix Aggregator & Upstash 15s SWR Cache | 1 | `tests/unit/risk-plane.test.ts` | 05-01, 05-02 |
| M06 | 06 | 06-01 | Soroban XDR Simulator & Dual-Signer `authorizeEntry` Builder | 1 | `tests/unit/tx-builder.test.ts` | 01-03, 04-02 |
| M06 | 06 | 06-02 | OZ Channels & 3-Account Redis-Leased Relayer | 1 | `tests/integration/relayer-lease.test.ts` | 06-01 |
| M06 | 06 | 06-03 | `tripbar` CLI (`status`, `probe`, `replay`) | 2 | `tests/integration/cli-smoke.test.ts` | 05-03, 06-02 |
| M07 | 07 | 07-01 | Upstash IP Rate Limiter, Idempotency & Next.js API Routes | 3 | `tests/integration/api-telemetry.test.ts`, `tests/integration/api-replay.test.ts` | 05-03, 06-02 |
| M07 | 07 | 07-02 | Web Package Manifest & Relocated Hallmark `Wayfind` Tokens | 3 | `tests/unit/wayfind-tokens.test.ts` | 01-02 |
| M07 | 07 | 07-03 | Hallmark `Wayfind` CSS Entrypoint & `Chivo Mono` App Shell | 2 | `tests/unit/wayfind-layout.test.ts` | 07-02 |
| M07 | 07 | 07-04 | `HeaderStatusBar` & Open Hairline `RiskMatrixTable` | 2 | `tests/unit/risk-matrix-table.test.tsx` | 07-01, 07-03 |
| M07 | 07 | 07-05 | `ReplaySandboxPanel` & Server-Hydrated Root Page | 2 | `tests/unit/replay-sandbox.test.tsx` | 07-01, 07-04 |
| M08 | 08 | 08-01 | 6-Property Explicit-State Formal Verification Suite | 1 | `tests/unit/property-gate.test.ts` | 01-03, 06-02 |
| M08 | 08 | 08-02 | Normative `.env.example`, `.gitignore` & GitHub Actions CI | 3 | `tests/unit/ci-env-hygiene.test.ts` | 01-02, 04-03 |
| M08 | 08 | 08-03 | Judge-Grade `README.md` with 1-Command Demo & Diff Matrix | 1 | `tests/unit/submission-hygiene.test.ts` | 04-03, 07-05, 08-02 |
| M08 | 08 | 08-04 | Full-Stack E2E Smoke-Boot, Production Build & Flash Critic Gate | 1 | `tests/e2e/full-orbit-smoke.test.ts` | 07-05, 08-01, 08-03 |
