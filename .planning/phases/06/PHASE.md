# Phase 06 — Dual-Signer Relayer & `tripbar` CLI

- **Milestone:** M06
- **Execution Unit Count:** 3
- **Status:** planned
- **Binding Contract:** `.planning/EXECUTION_CONTRACT.md`
- **Authority:** `SYSTEM_ARCHITECTURE.md`
- **Aggregate Implementation Files (4):** `packages/stellar-client/src/tx-builder.ts`, `packages/stellar-client/src/relayer.ts`, `packages/cli/package.json`, `packages/cli/src/index.ts`
- **Aggregate Test Files (3):** `tests/unit/tx-builder.test.ts`, `tests/integration/relayer-lease.test.ts`, `tests/integration/cli-smoke.test.ts`

- **Dependency Manifest:** `@stellar/stellar-sdk = "17.4.0"`, `@upstash/redis`, `zod`, `tsx`.
- **Structural Craft Floor:** Clean separation between Soroban `tx-builder.ts` (`simulateTransaction` + `assembleTransaction` + `authorizeEntry`), `relayer.ts` (OZ Channels REST + 3-account Redis `PX 20000 NX` leased fallback + `tx_bad_seq` retry + `< 50 XLM` diagnostic), and `packages/cli/src/index.ts`; bounded `pollTransaction` (`<= 8.5s` serverless / `18s` CLI).
- **Re-plan if:** `@stellar/stellar-sdk 17.4.0` `authorizeEntry` API signature differs from verified reference, OR OZ Channels REST requires a custom auth header.

## Phase-Level Integration & Boot Gate

- **Zero-Mock & Real Composition Mandate:** All phase tests MUST run against real module composition, real host configuration, and real persistence without `unittest.mock`, `MagicMock`, `vi.mock`, `jest.mock`, `InMemory*` production stores, or `None`-wiring.
- **Phase Test Suite (3):** `tests/unit/tx-builder.test.ts`, `tests/integration/relayer-lease.test.ts`, `tests/integration/cli-smoke.test.ts`
- **Integration / E2E Anchors (2):** `tests/integration/relayer-lease.test.ts`, `tests/integration/cli-smoke.test.ts`
- **Runtime Smoke-Boot & DB Migration Gate:** Verify entrypoint startup against real `os.environ` / health probe and validate DB schema migrations when persistence files are touched.

```bash
npx tsc --noEmit && npm run build
npx vitest run tests/unit/tx-builder.test.ts tests/integration/relayer-lease.test.ts tests/integration/cli-smoke.test.ts
```
