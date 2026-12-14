### Phase 07 — Hallmark `Wayfind` Operational UI & Rate-Limited API Routes

- **Dependency Manifest:** `next`, `react`, `react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `@phosphor-icons/react` (`apps/web/package.json`).
- **Structural Craft Floor:** Locked Hallmark **`Wayfind`** (`OPERATE` mode) theme — `/* Hallmark · Wayfind */` on line 1 of `apps/web/src/app/globals.css`, `@import "tailwindcss";`, `@import "./tokens.css";`, `@import "./base.css" layer(base);` (`tokens.css` & `base.css` inside `apps/web/src/app/`); `@phosphor-icons/react` single icon family; max 3 bounded cards across `1440px` and `375px` viewports; open `divide-y` `tabular-nums` Risk Matrix table (`overflow-x-auto` on mobile); explicit transitions only (zero `transition-all`); `sloplint.mjs --scope app --tier floor` and `audit-ui-slop.mjs` exit `0`.
- **Re-plan if:** `sloplint.mjs` or `audit-ui-slop.mjs` flags a Hallmark token mismatch or `next build` fails on Tailwind v4 CSS imports.

#### Execution Unit 07-01 — Upstash IP Rate Limiter, Idempotency & Next.js API Routes
- **Target Implementation Files:** `apps/web/src/lib/rate-limit.ts`, `apps/web/src/app/api/telemetry/route.ts`, `apps/web/src/app/api/sandbox/replay/route.ts`
- **Target Test File (Write First):** `tests/integration/api-telemetry.test.ts`, `tests/integration/api-replay.test.ts`
- **Dependencies:** `05-03`, `06-02`

**TDD Task:**
- **RED:** Write `tests/integration/api-telemetry.test.ts` and `tests/integration/api-replay.test.ts` validating `GET /api/telemetry` Zod response contract (`TelemetryResponse`) and `POST /api/sandbox/replay` input validation (`400` on invalid payload, `429` when sliding window `5/min` exceeded, `120s` idempotency cache hit, zero secret leakage). Observe failure prior to route creation.
- **GREEN:** Implement `apps/web/src/lib/rate-limit.ts` and both Next.js route handlers with structured JSON logs (`{ route, requestId, cacheStatus, latencyMs, txHash }`); pass `pnpm vitest run tests/integration/api-telemetry.test.ts tests/integration/api-replay.test.ts`.

### Hard Technical Invariants & Formulas
- Replay rate limit: `REPLAY_RATE_LIMIT_PER_MIN = 5` per `SHA-256(clientIp)` in `60s` sliding window; idempotency TTL `120s`.
- Zero `S...` secret strings or `ORACLE_ADMIN_SECRET_KEY` references in API responses or logs.

### Adversarial Test Cases
- Sending malformed JSON or unsupported `scenario` returns HTTP `400` with Zod error summary.
- 6th replay request inside `60s` from same IP returns HTTP `429` with `Retry-After` header.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/integration/api-telemetry.test.ts tests/integration/api-replay.test.ts
```

#### Execution Unit 07-02 — Web Package Manifest & Relocated Hallmark `Wayfind` Tokens
- **Target Implementation Files:** `apps/web/package.json`, `apps/web/src/app/tokens.css`, `apps/web/src/app/base.css`
- **Target Test File (Write First):** `tests/unit/wayfind-tokens.test.ts`
- **Dependencies:** `01-02`

**TDD Task:**
- **RED:** Write `tests/unit/wayfind-tokens.test.ts` asserting `apps/web/package.json` declares `next`, `react`, `@phosphor-icons/react`, and `tailwindcss` (with zero `lucide-react`), and both `tokens.css` and `base.css` exist inside `apps/web/src/app/` containing Hallmark `Wayfind` `--color-paper` / `--color-ink` / `--color-accent` tokens. Observe failure before relocating tokens and adding web manifest.
- **GREEN:** Author `apps/web/package.json`, relocate root `tokens.css` & `base.css` into `apps/web/src/app/`, run `pnpm install`, and pass `tests/unit/wayfind-tokens.test.ts`.

### Hard Technical Invariants & Formulas
- Surface Mode: `OPERATE` · Hallmark Theme: `Wayfind` · Hero Weapon: `editorial` (Hairline Telemetry & Keyboard-First Table Workspace, zero forced 3D/GSAP bloat).
- Single Icon Family: `@phosphor-icons/react` exclusively.

### Adversarial Test Cases
- Presence of `lucide-react` in `apps/web/package.json` fails single-icon-family check.
- Missing `--color-paper` or `--color-ink` custom property fails token validation.

### GSD Execution & Verification Commands
```bash
pnpm install
pnpm vitest run tests/unit/wayfind-tokens.test.ts
```

#### Execution Unit 07-03 — Hallmark `Wayfind` CSS Entrypoint & `Chivo Mono` App Shell
- **Target Implementation Files:** `apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx`
- **Target Test File (Write First):** `tests/unit/wayfind-layout.test.ts`
- **Dependencies:** `07-02`

**TDD Task:**
- **RED:** Write `tests/unit/wayfind-layout.test.ts` asserting `apps/web/src/app/globals.css` line 1 is `/* Hallmark · Wayfind */`, imports `@import "tailwindcss";`, `@import "./tokens.css";`, and `@import "./base.css" layer(base);`, contains zero `transition-all` or synthetic waiver comments, and `layout.tsx` binds `Chivo_Mono` (`next/font/google`). Observe failure prior to authoring `globals.css` & `layout.tsx`.
- **GREEN:** Author `apps/web/src/app/globals.css` and `apps/web/src/app/layout.tsx`; pass `tests/unit/wayfind-layout.test.ts`.

### Hard Technical Invariants & Formulas
- Line 1 of `apps/web/src/app/globals.css` MUST equal `/* Hallmark · Wayfind */`.
- Zero synthetic waivers (`Hallmark · dismissed` / `waive`), zero `transition-all`, zero `#090D16` / `#38BDF8` dark-slate clichés.

### Adversarial Test Cases
- Inserting `transition-all` or moving `@import "tailwindcss";` above the Hallmark stamp fails `wayfind-layout.test.ts`.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/wayfind-layout.test.ts
node "C:/Users/PC/.gemini/config/skills/hallmark/scripts/sloplint.mjs" apps/web/src --scope app --tier floor
```

#### Execution Unit 07-04 — `HeaderStatusBar` & Open Hairline `RiskMatrixTable`
- **Target Implementation Files:** `apps/web/src/components/HeaderStatusBar.tsx`, `apps/web/src/components/RiskMatrixTable.tsx`
- **Target Test File (Write First):** `tests/unit/risk-matrix-table.test.tsx`
- **Dependencies:** `07-01`, `07-03`

**TDD Task:**
- **RED:** Write `tests/unit/risk-matrix-table.test.tsx` rendering `HeaderStatusBar` and `RiskMatrixTable` with real `TelemetryResponse` fixture; assert `tabular-nums` alignment, `CLAWBACK` / `REVOCABLE` / `AUTH` issuer-flag badges on `USTRY`, `UNCONFIGURED` / `DEGRADED` status pills, copyable `SEP-40` Contract ID, and `overflow-x-auto` hairline `divide-y` rows (zero per-row card wrappers). Observe failure before components exist.
- **GREEN:** Implement `HeaderStatusBar.tsx` and `RiskMatrixTable.tsx` using `@phosphor-icons/react` and Hallmark `Wayfind` utilities (`bg-paper`, `text-ink`, `border-rule`, `bg-accent`); pass `pnpm vitest run tests/unit/risk-matrix-table.test.tsx`.

### Hard Technical Invariants & Formulas
- Anti-Card-Soup Floor: `RiskMatrixTable` renders as an open hairline editorial table (`divide-y`, `tabular-nums`, horizontal scroll on `375px` mobile), NEVER as per-row cards.
- Transitions use explicit property names only (`transition-colors duration-150`, `transition-opacity duration-150`).

### Adversarial Test Cases
- Row with `degraded: true` or `feedStatus: "UNCONFIGURED"` displays crisp status pill without rendering `NaN` or `$0.00`.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/risk-matrix-table.test.tsx
node "C:/Users/PC/.gemini/config/skills/hallmark/scripts/sloplint.mjs" apps/web/src --scope app --tier floor
```

#### Execution Unit 07-05 — `ReplaySandboxPanel` & Server-Hydrated Root Page
- **Target Implementation Files:** `apps/web/src/components/ReplaySandboxPanel.tsx`, `apps/web/src/app/page.tsx`
- **Target Test File (Write First):** `tests/unit/replay-sandbox.test.tsx`
- **Dependencies:** `07-01`, `07-04`

**TDD Task:**
- **RED:** Write `tests/unit/replay-sandbox.test.tsx` asserting `ReplaySandboxPanel` explicitly badges `TripbarChaosFeed` as Testnet Attack Sandbox, exposes 1-click *"Replay YieldBlox-Pattern 100x Spike on Testnet EURC ($1.05 -> $100)"* and *"Reset Sandbox Circuit"* controls, displays side-by-side `TripbarBlendProbe` verdicts + `stellar.expert/explorer/testnet/tx/...` links, and respects the `<= 3` bounded card ceiling on `page.tsx`. Observe failure prior to implementation.
- **GREEN:** Implement `ReplaySandboxPanel.tsx` and server-hydrated `apps/web/src/app/page.tsx` (0% empty state via live Risk Plane + `deployments/testnet.json` bootstrap ledger strip); pass `pnpm vitest run tests/unit/replay-sandbox.test.tsx`, `sloplint.mjs`, and `audit-ui-slop.mjs`.

### Hard Technical Invariants & Formulas
- Maximum `3` bounded cards per viewport across both `1440px` desktop and `375px` mobile (`HeaderStatusBar` strip + open `RiskMatrixTable` + bottom `ReplaySandboxPanel` & `Bootstrap Ledger Strip` bounded containers).
- Truth-in-UI: `TripbarChaosFeed` Testnet Sandbox badge visually distinct from Live Mainnet/Testnet Reflector & Horizon telemetry.

### Adversarial Test Cases
- Attempting a double-click replay reuses the pending state without emitting duplicate concurrent requests (`idempotencyKey`).
- `sloplint.mjs` and `audit-ui-slop.mjs` exit `0` with zero card-soup or palette violations.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/replay-sandbox.test.tsx
node "C:/Users/PC/.gemini/config/skills/hallmark/scripts/sloplint.mjs" apps/web/src --scope app --tier floor
node "C:/Users/PC/.gemini/config/skills/gemini-ui-director/scripts/audit-ui-slop.mjs" --target .
```

---

### Phase 08 — Formal Verification, Submission Docs/CI, E2E Smoke-Boot & Critic Gate

- **Dependency Manifest:** Uses installed `orchestrator-craft-guard` scripts (`property-checker.mjs`, `verify_delivery.py`), `hallmark/scripts/sloplint.mjs`, `gemini-ui-director/scripts/audit-ui-slop.mjs`, and `apps/web/next.config.ts`.
- **Structural Craft Floor:** 6-property formal state verification (`property-checker.mjs` exit `0`); judge-grade `README.md` with 1-command `pnpm demo` & explicit diff table vs `soroban-oracle-safety` / `Templar-Protocol`; `.env.example`, `.gitignore`, and `.github/workflows/ci.yml` verified; production `next build` with `outputFileTracingIncludes` for `deployments/testnet.json`; all 3 Soroban WASMs `< 64 KB`; `verify_delivery.py --target .` exit `0`; fresh `Model="flash"` Critic sign-off on `git diff` + localhost `375px` & `1440px` browser QA.
- **Re-plan if:** Any formal property fails, `next build` misses traced `deployments/testnet.json`, or `verify_delivery.py` / Fresh Flash Critic identifies a `CRITICAL` or `HIGH` defect after two fix attempts.

#### Execution Unit 08-01 — 6-Property Explicit-State Formal Verification Suite
- **Target Implementation Files:** `verify/tripbar-invariants.check.mjs`
- **Target Test File (Write First):** `tests/unit/property-gate.test.ts`
- **Dependencies:** `01-03`, `06-02`

**TDD Task:**
- **RED:** Write `tests/unit/property-gate.test.ts` asserting the pure TypeScript `Tripbar` circuit-breaker & channel-lease state-transition model violates zero invariants across reachable states (quorum loss latches `Tripped`, `guardian_halt` latches `ManualGuardianHalt`, `reset_circuit` refuses while spread `> max_deviation_bps`, `ClampToLastSafeTWAP` expires to `None` past `max_clamp_age_secs`, channel lease cannot double-allocate). Observe initial failure prior to finalizing model checks.
- **GREEN:** Author `verify/tripbar-invariants.check.mjs` conforming to `property-checker.mjs`; run `node "$HOME/.gemini/config/skills/orchestrator-craft-guard/scripts/property-checker.mjs" verify/tripbar-invariants.check.mjs` and `pnpm vitest run tests/unit/property-gate.test.ts`.

### Hard Technical Invariants & Formulas
- All 6 explicit-state properties (Safety, No-Double-Lease, Reset-Refusal-Under-Divergence, Clamp-Expiry-Fail-Closed, Monotonic-Timestamp-Bound, Liveness-Recovery) MUST pass `property-checker.mjs`.

### Adversarial Test Cases
- Injecting a counterfactual state where `reset_circuit` succeeds while `spreadBps > maxDeviationBps` triggers immediate property failure.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/property-gate.test.ts
node "C:/Users/PC/.gemini/config/skills/orchestrator-craft-guard/scripts/property-checker.mjs" verify/tripbar-invariants.check.mjs
```

#### Execution Unit 08-02 — Normative `.env.example`, `.gitignore` & GitHub Actions CI
- **Target Implementation Files:** `.env.example`, `.gitignore`, `.github/workflows/ci.yml`
- **Target Test File (Write First):** `tests/unit/ci-env-hygiene.test.ts`
- **Dependencies:** `01-02`, `04-03`

**TDD Task:**
- **RED:** Write `tests/unit/ci-env-hygiene.test.ts` asserting `.env.example` matches `SYSTEM_ARCHITECTURE.md §7.3` with zero real Stellar secret keys (`S...` values forbidden), `.gitignore` excludes `.env*`, `target/`, `node_modules/`, and `.next/`, and `.github/workflows/ci.yml` executes `cargo test --workspace`, `stellar contract build`, `pnpm tsc --noEmit`, `pnpm vitest run`, and `pnpm --filter web build`. Observe failure before authoring files.
- **GREEN:** Author `.env.example`, `.gitignore`, and `.github/workflows/ci.yml`; pass `pnpm vitest run tests/unit/ci-env-hygiene.test.ts`.

### Hard Technical Invariants & Formulas
- Zero secret keys (`S[A-Z0-9]{55}`) anywhere in `.env.example`, `.github/workflows/ci.yml`, or committed source files.

### Adversarial Test Cases
- Presence of a 56-character `S...` Stellar secret string inside `.env.example` fails `ci-env-hygiene.test.ts`.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/ci-env-hygiene.test.ts
```

#### Execution Unit 08-03 — Judge-Grade `README.md` with 1-Command Demo & Diff Matrix
- **Target Implementation Files:** `README.md`
- **Target Test File (Write First):** `tests/unit/submission-hygiene.test.ts`
- **Dependencies:** `04-03`, `07-05`, `08-02`

**TDD Task:**
- **RED:** Write `tests/unit/submission-hygiene.test.ts` asserting `README.md` contains a `"How to run"` section with `pnpm demo`, lists live Testnet contract IDs (`TripbarOracle`, `TripbarChaosFeed`, `TripbarBlendProbe`) and verified Stellar Expert tx links from `deployments/testnet.json`, explicitly documents the live-vs-sandbox boundary, and includes the *"How Tripbar Differs"* matrix vs `soroban-oracle-safety` and `Templar-Protocol`. Observe failure before authoring `README.md`.
- **GREEN:** Author `README.md`; pass `pnpm vitest run tests/unit/submission-hygiene.test.ts`.

### Hard Technical Invariants & Formulas
- Meets every DoraHacks Full Orbit mandatory submission rule: what it does, who it is for, honest unfinished/sandbox disclosures, `"How to run"` with env vars (zero secrets), and 1-command startup (`pnpm demo`).

### Adversarial Test Cases
- Missing contract ID or mismatch against `deployments/testnet.json` fails `submission-hygiene.test.ts`.

### GSD Execution & Verification Commands
```bash
pnpm vitest run tests/unit/submission-hygiene.test.ts
```

#### Execution Unit 08-04 — Full-Stack E2E Smoke-Boot, Production Build & Flash Critic Gate
- **Target Implementation Files:** `apps/web/next.config.ts`
- **Target Test File (Write First):** `tests/e2e/full-orbit-smoke.test.ts`
- **Dependencies:** `07-05`, `08-01`, `08-03`

**TDD Task:**
- **RED:** Write `tests/e2e/full-orbit-smoke.test.ts` verifying `deployments/testnet.json` entries resolve live via Stellar Testnet RPC (`getTransaction`), `/api/telemetry` returns `>= 4` live asset risk rows including live `USTRY` flags, and `stellar contract build` produced `< 64 KB` WASM files. Observe failure before final `next.config.ts` & build wiring.
- **GREEN:** Configure `apps/web/next.config.ts` (`outputFileTracingIncludes` for `../../deployments/testnet.json`), run full verification suite (`cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `stellar contract build`, `pnpm tsc --noEmit`, `pnpm biome check .`, `pnpm vitest run`, `pnpm --filter web build`, `sloplint.mjs`, `audit-ui-slop.mjs`, `verify_delivery.py --target . --test-timeout 300`), and dispatch 1 fresh `Model="flash"` Critic subagent to audit `git diff` + localhost `375px` & `1440px` screenshots before final sign-off.

### Hard Technical Invariants & Formulas
- Vercel monorepo serverless build MUST trace `deployments/testnet.json` cleanly inside `apps/web/next.config.ts`.
- All domain gates (`cargo`, `stellar`, `tsc`, `biome`, `vitest`, `next build`, `property-checker.mjs`, `sloplint.mjs`, `audit-ui-slop.mjs`, `verify_delivery.py`) MUST exit `0`.

### Adversarial Test Cases
- Building `apps/web` inside an isolated serverless trace missing `deployments/testnet.json` fails `full-orbit-smoke.test.ts`.

### GSD Execution & Verification Commands
```bash
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
stellar contract build
pnpm tsc --noEmit
pnpm biome check .
pnpm vitest run
pnpm --filter web build
python "C:/Users/PC/.gemini/config/skills/orchestrator-craft-guard/scripts/verify_delivery.py" --target . --test-timeout 300
```
