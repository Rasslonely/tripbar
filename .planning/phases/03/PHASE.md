# Phase 03 — Proof Harness Contracts & WASM Build Gate

- **Milestone:** M03
- **Execution Unit Count:** 3
- **Status:** planned
- **Binding Contract:** `.planning/EXECUTION_CONTRACT.md`
- **Authority:** `SYSTEM_ARCHITECTURE.md`
- **Aggregate Implementation Files (5):** `contracts/tripbar-chaos-feed/Cargo.toml`, `contracts/tripbar-chaos-feed/src/lib.rs`, `contracts/tripbar-blend-probe/Cargo.toml`, `contracts/tripbar-blend-probe/src/lib.rs`, `scripts/check-wasm-sizes.ts`
- **Aggregate Test Files (3):** `contracts/tripbar-chaos-feed/tests/chaos_feed.rs`, `contracts/tripbar-blend-probe/tests/blend_probe_integration.rs`, `contracts/tripbar-blend-probe/tests/yieldblox_replay.rs`

- **Dependency Manifest:** Rust `wasm32v1-none`, `stellar-cli 30.0.1`, `tsx`.
- **Structural Craft Floor:** `TripbarChaosFeed` enforces `caller.require_auth()` + allowlist + `extend_ttl`; `TripbarBlendProbe` queries `oracle.decimals()` dynamically (`try_decimals`) and runs atomic `execute_sandbox_replay` / `execute_sandbox_reset` in 1 single Testnet tx (`< 6s`); all 3 compiled `.wasm` files strictly `< 64 KB` enforced by `scripts/check-wasm-sizes.ts`.
- **Re-plan if:** Compiled WASM exceeds `64 KB` or `stellar contract build` hits an unsupported Wasm instruction.

## Phase-Level Integration & Boot Gate

- **Zero-Mock & Real Composition Mandate:** All phase tests MUST run against real module composition, real host configuration, and real persistence without `unittest.mock`, `MagicMock`, `vi.mock`, `jest.mock`, `InMemory*` production stores, or `None`-wiring.
- **Phase Test Suite (3):** `contracts/tripbar-chaos-feed/tests/chaos_feed.rs`, `contracts/tripbar-blend-probe/tests/blend_probe_integration.rs`, `contracts/tripbar-blend-probe/tests/yieldblox_replay.rs`
- **Runtime Smoke-Boot & DB Migration Gate:** Verify entrypoint startup against real `os.environ` / health probe and validate DB schema migrations when persistence files are touched.

```bash
npx tsc --noEmit && npm run build
# Run phase integration tests and entrypoint smoke-boot verification
```
