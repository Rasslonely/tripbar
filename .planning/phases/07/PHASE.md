# Phase 07 — Hallmark `Wayfind` Operational UI & Rate-Limited API Routes

- **Milestone:** M07
- **Execution Unit Count:** 5
- **Status:** planned
- **Binding Contract:** `.planning/EXECUTION_CONTRACT.md`
- **Authority:** `SYSTEM_ARCHITECTURE.md`
- **Aggregate Implementation Files (12):** `apps/web/src/lib/rate-limit.ts`, `apps/web/src/app/api/telemetry/route.ts`, `apps/web/src/app/api/sandbox/replay/route.ts`, `apps/web/package.json`, `apps/web/src/app/tokens.css`, `apps/web/src/app/base.css`, `apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx`, `apps/web/src/components/HeaderStatusBar.tsx`, `apps/web/src/components/RiskMatrixTable.tsx`, `apps/web/src/components/ReplaySandboxPanel.tsx`, `apps/web/src/app/page.tsx`
- **Aggregate Test Files (6):** `tests/integration/api-telemetry.test.ts`, `tests/integration/api-replay.test.ts`, `tests/unit/wayfind-tokens.test.ts`, `tests/unit/wayfind-layout.test.ts`, `tests/unit/risk-matrix-table.test.tsx`, `tests/unit/replay-sandbox.test.tsx`

- **Dependency Manifest:** `next`, `react`, `react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `@phosphor-icons/react` (`apps/web/package.json`).
- **Structural Craft Floor:** Locked Hallmark **`Wayfind`** (`OPERATE` mode) theme — `/* Hallmark · Wayfind */` on line 1 of `apps/web/src/app/globals.css`, `@import "tailwindcss";`, `@import "./tokens.css";`, `@import "./base.css" layer(base);` (`tokens.css` & `base.css` inside `apps/web/src/app/`); `@phosphor-icons/react` single icon family; max 3 bounded cards across `1440px` and `375px` viewports; open `divide-y` `tabular-nums` Risk Matrix table (`overflow-x-auto` on mobile); explicit transitions only (zero `transition-all`); `sloplint.mjs --scope app --tier floor` and `audit-ui-slop.mjs` exit `0`.
- **Re-plan if:** `sloplint.mjs` or `audit-ui-slop.mjs` flags a Hallmark token mismatch or `next build` fails on Tailwind v4 CSS imports.

## Phase-Level Integration & Boot Gate

- **Zero-Mock & Real Composition Mandate:** All phase tests MUST run against real module composition, real host configuration, and real persistence without `unittest.mock`, `MagicMock`, `vi.mock`, `jest.mock`, `InMemory*` production stores, or `None`-wiring.
- **Phase Test Suite (6):** `tests/integration/api-telemetry.test.ts`, `tests/integration/api-replay.test.ts`, `tests/unit/wayfind-tokens.test.ts`, `tests/unit/wayfind-layout.test.ts`, `tests/unit/risk-matrix-table.test.tsx`, `tests/unit/replay-sandbox.test.tsx`
- **Integration / E2E Anchors (2):** `tests/integration/api-telemetry.test.ts`, `tests/integration/api-replay.test.ts`
- **Runtime Smoke-Boot & DB Migration Gate:** Verify entrypoint startup against real `os.environ` / health probe and validate DB schema migrations when persistence files are touched.

```bash
npx tsc --noEmit && npm run build
npx vitest run tests/integration/api-telemetry.test.ts tests/integration/api-replay.test.ts tests/unit/wayfind-tokens.test.ts tests/unit/wayfind-layout.test.ts tests/unit/risk-matrix-table.test.tsx tests/unit/replay-sandbox.test.tsx
```
