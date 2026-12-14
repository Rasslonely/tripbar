# Phase 04 — Live Network Feed Probe, Idempotent Deploy & 15-Tx Seeding

- **Milestone:** M04
- **Execution Unit Count:** 3
- **Status:** planned
- **Binding Contract:** `.planning/EXECUTION_CONTRACT.md`
- **Authority:** `SYSTEM_ARCHITECTURE.md`
- **Aggregate Implementation Files (4):** `scripts/probe-live-feeds.ts`, `scripts/bootstrap-testnet.ts`, `deployments/testnet.json`, `scripts/seed-testnet-proofs.ts`
- **Aggregate Test Files (3):** `tests/integration/live-feeds-probe.test.ts`, `tests/integration/testnet-deploy.test.ts`, `tests/integration/testnet-bootstrap.test.ts`

- **Dependency Manifest:** `@stellar/stellar-sdk = "17.4.0"`, `stellar-cli 30.0.1`, `tsx`, `zod`.
- **Structural Craft Floor:** Verify live Testnet Reflector `EURC` (`CCSSO...`) & `XLM` (`CCYOZ...`) + Pyth Hermes feeds before spending a single deployment tx; incremental/idempotent `deployments/testnet.json` persistence with Friendbot balance check + 429 backoff; 12–15 genuine Testnet txs verified `200 OK` on Stellar Expert.
- **Re-plan if:** Testnet Reflector FX (`CCSSO...`) stops returning `EURC` live on Testnet, OR Stellar Testnet RPC / Friendbot experiences sustained outage (`Class B`).

## Phase-Level Integration & Boot Gate

- **Zero-Mock & Real Composition Mandate:** All phase tests MUST run against real module composition, real host configuration, and real persistence without `unittest.mock`, `MagicMock`, `vi.mock`, `jest.mock`, `InMemory*` production stores, or `None`-wiring.
- **Phase Test Suite (3):** `tests/integration/live-feeds-probe.test.ts`, `tests/integration/testnet-deploy.test.ts`, `tests/integration/testnet-bootstrap.test.ts`
- **Integration / E2E Anchors (3):** `tests/integration/live-feeds-probe.test.ts`, `tests/integration/testnet-deploy.test.ts`, `tests/integration/testnet-bootstrap.test.ts`
- **Runtime Smoke-Boot & DB Migration Gate:** Verify entrypoint startup against real `os.environ` / health probe and validate DB schema migrations when persistence files are touched.

```bash
npx tsc --noEmit && npm run build
npx vitest run tests/integration/live-feeds-probe.test.ts tests/integration/testnet-deploy.test.ts tests/integration/testnet-bootstrap.test.ts
```
