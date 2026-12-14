# GSD Execution Roadmap

> Master milestone and phase checklist for autonomous execution.

- [ ] **Phase 01: Workspace Bootstrap, Shared Contracts & SEP-40 Wire Crate**
  - [ ] `01-01`: Workspace Manifests & Root Demo Scripts (`tests/unit/workspace-smoke.test.ts`)
  - [ ] `01-02`: Tooling Configs & Shared Package Manifest (`tests/unit/tooling-config.test.ts`)
  - [ ] `01-03`: Split Real-Env Config, Zod Schemas & 10^14 Normalization (`tests/unit/config.test.ts`, `tests/unit/shared-core.test.ts`, `tests/unit/normalize.test.ts`)
  - [ ] `01-04`: Local `tripbar-sep40` Soroban 30.0.0 Wire Crate (`crates/tripbar-sep40/tests/wire_compat.rs`)

- [ ] **Phase 02: `TripbarOracle` Core Contract (Storage, Math & Circuit Breaker)**
  - [ ] `02-01`: `TripbarOracle` State Types, `FeedSource` & All-Key TTL Helpers (`contracts/tripbar-oracle/tests/storage_ttl.rs`)
  - [ ] `02-02`: Overflow-Safe Median, Spread BPS & Non-Floored Timestamp Math (`contracts/tripbar-oracle/tests/math_proptest.rs`)
  - [ ] `02-03`: `TripbarOracle` `PriceFeedTrait`, `guardian_halt` & Circuit Breaker (`contracts/tripbar-oracle/tests/oracle_invariants.rs`)

- [ ] **Phase 03: Proof Harness Contracts & WASM Build Gate**
  - [ ] `03-01`: `TripbarChaosFeed` Sandbox `SEP-40` Contract (`contracts/tripbar-chaos-feed/tests/chaos_feed.rs`)
  - [ ] `03-02`: `TripbarBlendProbe` Dynamic-Decimals Borrow & Atomic Replay (`contracts/tripbar-blend-probe/tests/blend_probe_integration.rs`)
  - [ ] `03-03`: YieldBlox Atomic Replay Suite & `<64 KB` WASM Size Gate (`contracts/tripbar-blend-probe/tests/yieldblox_replay.rs`)

- [ ] **Phase 04: Live Network Feed Probe, Idempotent Deploy & 15-Tx Seeding**
  - [ ] `04-01`: Live Reflector Testnet & Pyth Hermes Pre-Deploy Probe (`tests/integration/live-feeds-probe.test.ts`)
  - [ ] `04-02`: Idempotent Testnet Contract Deploy & Registration (`tests/integration/testnet-deploy.test.ts`)
  - [ ] `04-03`: 15-Transaction Testnet Proof Seeding & 200 OK Verification (`tests/integration/testnet-bootstrap.test.ts`)

- [ ] **Phase 05: Live Off-Chain Risk Plane & Upstash 15s SWR Telemetry Engine**
  - [ ] `05-01`: Reflector SEP-40 & Pyth Hermes Live Feed Readers (`tests/unit/oracle-feeds.test.ts`)
  - [ ] `05-02`: Horizon SDEX 2% Depth, RWA Issuer Flags & RPC TTL Probes (`tests/unit/horizon-ttl.test.ts`)
  - [ ] `05-03`: Risk Matrix Aggregator & Upstash 15s SWR Cache (`tests/unit/risk-plane.test.ts`)

- [ ] **Phase 06: Dual-Signer Relayer & `tripbar` CLI**
  - [ ] `06-01`: Soroban XDR Simulator & Dual-Signer `authorizeEntry` Builder (`tests/unit/tx-builder.test.ts`)
  - [ ] `06-02`: OZ Channels & 3-Account Redis-Leased Relayer (`tests/integration/relayer-lease.test.ts`)
  - [ ] `06-03`: `tripbar` CLI (`status`, `probe`, `replay`) (`tests/integration/cli-smoke.test.ts`)

- [ ] **Phase 07: Hallmark `Wayfind` Operational UI & Rate-Limited API Routes**
  - [ ] `07-01`: Upstash IP Rate Limiter, Idempotency & Next.js API Routes (`tests/integration/api-telemetry.test.ts`, `tests/integration/api-replay.test.ts`)
  - [ ] `07-02`: Web Package Manifest & Relocated Hallmark `Wayfind` Tokens (`tests/unit/wayfind-tokens.test.ts`)
  - [ ] `07-03`: Hallmark `Wayfind` CSS Entrypoint & `Chivo Mono` App Shell (`tests/unit/wayfind-layout.test.ts`)
  - [ ] `07-04`: `HeaderStatusBar` & Open Hairline `RiskMatrixTable` (`tests/unit/risk-matrix-table.test.tsx`)
  - [ ] `07-05`: `ReplaySandboxPanel` & Server-Hydrated Root Page (`tests/unit/replay-sandbox.test.tsx`)

- [ ] **Phase 08: Formal Verification, Submission Docs/CI, E2E Smoke-Boot & Critic Gate**
  - [ ] `08-01`: 6-Property Explicit-State Formal Verification Suite (`tests/unit/property-gate.test.ts`)
  - [ ] `08-02`: Normative `.env.example`, `.gitignore` & GitHub Actions CI (`tests/unit/ci-env-hygiene.test.ts`)
  - [ ] `08-03`: Judge-Grade `README.md` with 1-Command Demo & Diff Matrix (`tests/unit/submission-hygiene.test.ts`)
  - [ ] `08-04`: Full-Stack E2E Smoke-Boot, Production Build & Flash Critic Gate (`tests/e2e/full-orbit-smoke.test.ts`)
