# Phase 01 — Workspace Bootstrap, Shared Contracts & SEP-40 Wire Crate

- **Milestone:** M01
- **Execution Unit Count:** 4
- **Status:** planned
- **Binding Contract:** `.planning/EXECUTION_CONTRACT.md`
- **Authority:** `SYSTEM_ARCHITECTURE.md`
- **Aggregate Implementation Files (11):** `Cargo.toml`, `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `biome.json`, `packages/shared/package.json`, `packages/shared/src/config.ts`, `packages/shared/src/schemas.ts`, `packages/shared/src/normalize.ts`, `crates/tripbar-sep40/Cargo.toml`, `crates/tripbar-sep40/src/lib.rs`
- **Aggregate Test Files (6):** `tests/unit/workspace-smoke.test.ts`, `tests/unit/tooling-config.test.ts`, `tests/unit/config.test.ts`, `tests/unit/shared-core.test.ts`, `tests/unit/normalize.test.ts`, `crates/tripbar-sep40/tests/wire_compat.rs`

- **Dependency Manifest:** Rust `>= 1.84` (`wasm32v1-none` target), `stellar-cli 30.0.1`, `soroban-sdk = "30.0.0"`, `proptest = "1.5"`, Node `>= 22.12`, `pnpm`, `@stellar/stellar-sdk = "17.4.0"`, `zod`, `@upstash/redis`, `tsx`, `vitest`, `@biomejs/biome`, `typescript`.
- **Structural Craft Floor:** Zero external `sep-40-oracle` (`^25.0.1`) dependency conflict; local `tripbar-sep40` compiled on `soroban-sdk 30.0.0`; split `loadPublicConfig()` from server-only loaders so Walking-Skeleton Smoke-Boot passes against real `process.env`; root `tokens.css` & `base.css` cleanly preserved for Phase `07` UI hydration.
- **Re-plan if:** Local Rust toolchain lacks `wasm32v1-none` and `rustup target add wasm32v1-none` fails, OR `soroban-sdk = "30.0.0"` fails to resolve from `crates.io`.

## Phase-Level Integration & Boot Gate

- **Zero-Mock & Real Composition Mandate:** All phase tests MUST run against real module composition, real host configuration, and real persistence without `unittest.mock`, `MagicMock`, `vi.mock`, `jest.mock`, `InMemory*` production stores, or `None`-wiring.
- **Phase Test Suite (6):** `tests/unit/workspace-smoke.test.ts`, `tests/unit/tooling-config.test.ts`, `tests/unit/config.test.ts`, `tests/unit/shared-core.test.ts`, `tests/unit/normalize.test.ts`, `crates/tripbar-sep40/tests/wire_compat.rs`
- **Runtime Smoke-Boot & DB Migration Gate:** Verify entrypoint startup against real `os.environ` / health probe and validate DB schema migrations when persistence files are touched.

```bash
npx tsc --noEmit && npm run build
npx vitest run tests/unit/workspace-smoke.test.ts tests/unit/tooling-config.test.ts tests/unit/config.test.ts tests/unit/shared-core.test.ts tests/unit/normalize.test.ts
```
