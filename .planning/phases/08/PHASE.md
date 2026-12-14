# Phase 08 — Formal Verification, Submission Docs/CI, E2E Smoke-Boot & Critic Gate

- **Milestone:** M08
- **Execution Unit Count:** 4
- **Status:** planned
- **Binding Contract:** `.planning/EXECUTION_CONTRACT.md`
- **Authority:** `SYSTEM_ARCHITECTURE.md`
- **Aggregate Implementation Files (6):** `verify/tripbar-invariants.check.mjs`, `.env.example`, `.gitignore`, `.github/workflows/ci.yml`, `README.md`, `apps/web/next.config.ts`
- **Aggregate Test Files (4):** `tests/unit/property-gate.test.ts`, `tests/unit/ci-env-hygiene.test.ts`, `tests/unit/submission-hygiene.test.ts`, `tests/e2e/full-orbit-smoke.test.ts`

- **Dependency Manifest:** Uses installed `orchestrator-craft-guard` scripts (`property-checker.mjs`, `verify_delivery.py`), `hallmark/scripts/sloplint.mjs`, `gemini-ui-director/scripts/audit-ui-slop.mjs`, and `apps/web/next.config.ts`.
- **Structural Craft Floor:** 6-property formal state verification (`property-checker.mjs` exit `0`); judge-grade `README.md` with 1-command `pnpm demo` & explicit diff table vs `soroban-oracle-safety` / `Templar-Protocol`; `.env.example`, `.gitignore`, and `.github/workflows/ci.yml` verified; production `next build` with `outputFileTracingIncludes` for `deployments/testnet.json`; all 3 Soroban WASMs `< 64 KB`; `verify_delivery.py --target .` exit `0`; fresh `Model="flash"` Critic sign-off on `git diff` + localhost `375px` & `1440px` browser QA.
- **Re-plan if:** Any formal property fails, `next build` misses traced `deployments/testnet.json`, or `verify_delivery.py` / Fresh Flash Critic identifies a `CRITICAL` or `HIGH` defect after two fix attempts.

## Phase-Level Integration & Boot Gate

- **Zero-Mock & Real Composition Mandate:** All phase tests MUST run against real module composition, real host configuration, and real persistence without `unittest.mock`, `MagicMock`, `vi.mock`, `jest.mock`, `InMemory*` production stores, or `None`-wiring.
- **Phase Test Suite (4):** `tests/unit/property-gate.test.ts`, `tests/unit/ci-env-hygiene.test.ts`, `tests/unit/submission-hygiene.test.ts`, `tests/e2e/full-orbit-smoke.test.ts`
- **Integration / E2E Anchors (1):** `tests/e2e/full-orbit-smoke.test.ts`
- **Runtime Smoke-Boot & DB Migration Gate:** Verify entrypoint startup against real `os.environ` / health probe and validate DB schema migrations when persistence files are touched.

```bash
npx tsc --noEmit && npm run build
npx vitest run tests/unit/property-gate.test.ts tests/unit/ci-env-hygiene.test.ts tests/unit/submission-hygiene.test.ts tests/e2e/full-orbit-smoke.test.ts
```
