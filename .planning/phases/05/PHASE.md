# Phase 05 — Live Off-Chain Risk Plane & Upstash 15s SWR Telemetry Engine

- **Milestone:** M05
- **Execution Unit Count:** 3
- **Status:** planned
- **Binding Contract:** `.planning/EXECUTION_CONTRACT.md`
- **Authority:** `SYSTEM_ARCHITECTURE.md`
- **Aggregate Implementation Files (4):** `packages/stellar-client/package.json`, `packages/stellar-client/src/feeds.ts`, `packages/stellar-client/src/horizon-ttl.ts`, `packages/stellar-client/src/risk.ts`
- **Aggregate Test Files (3):** `tests/unit/oracle-feeds.test.ts`, `tests/unit/horizon-ttl.test.ts`, `tests/unit/risk-plane.test.ts`

- **Dependency Manifest:** `@stellar/stellar-sdk = "17.4.0"`, `@upstash/redis`, `zod`.
- **Structural Craft Floor:** Real Horizon `/order_book` 2%-depth + `/assets` issuer flags (live `USTRY` `clawback=true, revocable=true`) + Pyth Hermes + Reflector `SEP-40` + Soroban `getLedgerEntries` TTL (`Promise.allSettled` partial degradation, zero fabricated fallback prices); Upstash Redis 15s SWR cache + local Redis-free CLI support.
- **Re-plan if:** Horizon or Pyth Hermes changes JSON response shape, OR Upstash Redis connectivity fails in production config.

## Phase-Level Integration & Boot Gate

- **Zero-Mock & Real Composition Mandate:** All phase tests MUST run against real module composition, real host configuration, and real persistence without `unittest.mock`, `MagicMock`, `vi.mock`, `jest.mock`, `InMemory*` production stores, or `None`-wiring.
- **Phase Test Suite (3):** `tests/unit/oracle-feeds.test.ts`, `tests/unit/horizon-ttl.test.ts`, `tests/unit/risk-plane.test.ts`
- **Runtime Smoke-Boot & DB Migration Gate:** Verify entrypoint startup against real `os.environ` / health probe and validate DB schema migrations when persistence files are touched.

```bash
npx tsc --noEmit && npm run build
npx vitest run tests/unit/oracle-feeds.test.ts tests/unit/horizon-ttl.test.ts tests/unit/risk-plane.test.ts
```
