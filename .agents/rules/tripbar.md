---
trigger: always_on
description: "Workspace architecture rules, curated skill routing, and domain verification gates for Tripbar."
---

# Tripbar — Workspace Rules & Quality Contract

- **Domain Archetype:** `WEB3_PROTOCOL` | **Active Packs:** `web3, web` | **Mode:** `Local Workspace`
- **Primary Execution Engine:** Antigravity Native Orchestrator (`Gemini 4 Neon High` Planner + Executor) + `orchestrator-craft-guard`

## 1. Curated Skill & Docs Routing

| Capability / Domain | Source / Path | Provenance & Audit | Responsibility |
| :--- | :--- | :--- | :--- |
| Core Engineering & Gates | `~/.gemini/config/skills/orchestrator-craft-guard/SKILL.md` | Global Core | 1-Phase-1-Plan batching, Anti-Silent-Reversion, `verify_delivery.py` |
| Skill Discovery & Freshness | `~/.gemini/config/skills/skill-curator/SKILL.md` | Local Global Core | Quarantine + NVIDIA `SkillSpector` + Rubric `>=75` + freshness check |
| Live Library API Docs | `context7` MCP (`resolve-library-id` + `query-docs`) | Live MCP | Version-exact Next.js / AI SDK / Viem / Playwright / LangGraph docs (0 bloat) |
| `stellar-assets` | `.agents/skills/stellar-assets/SKILL.md` | `stellar/stellar-dev-skill` @ `5a40eb3a` (APPROVE / Q:89) | Stellar Assets (classic) + trustlines + Stellar Asset Contract (SAC) bridge to smart contracts. Covers asset issuance, distribution, authori |
| `stellar-data` | `.agents/skills/stellar-data/SKILL.md` | `stellar/stellar-dev-skill` @ `5a40eb3a` (APPROVE / Q:88) | Querying Stellar chain data via Stellar RPC (preferred) and Horizon (legacy). Covers RPC JSON-RPC methods, Horizon REST endpoints, streaming |
| `stellar-smart-contracts` | `.agents/skills/stellar-smart-contracts/SKILL.md` | `stellar/stellar-dev-skill` @ `5a40eb3a` (APPROVE / Q:90) | Stellar smart contract development (Rust, soroban-sdk). Entry point with project setup, contract anatomy, and build/deploy workflow, routing |

## 2. Native Orchestrator Execution Protocol
- **1-Phase = 1-Plan Batching:** Plan an entire phase (typically 3 units from `IMPLEMENTATION_SLICES.md`) in **1 `exit_plan_mode` pass** so execution stays inside 1 warm KV-cache run. Do NOT invoke `/antigravity-auto-phase` unless running on an account without Native Orchestrator.
- **Anti-Silent-Reversion:** Never revert an approved planned feature or bug fix just to appease a legacy unit test. If a legacy test conflicts with `SYSTEM_ARCHITECTURE.md`, call `enter_plan_mode` so the Planner decides whether to update the test or revise the spec.
- **Re-Plan Triggers (`enter_plan_mode`):** Stop and escalate ONLY if a verification gate fails twice, a declared schema/API breaks, a dependency install (`Class B`) requires approval, or an explicit `Re-plan if:` condition triggers.
- **Skill-to-Import & Upfront Dependencies:** Install declared libraries once in Slice `01` via `ask_question` (or autonomously in Cloud `always-proceed` sessions when listed in `SYSTEM_ARCHITECTURE.md §7.2`), and verify real imports exist in `src/` (no CSS/mock imitations of claimed frameworks).
- **Fresh-Context Phase-End Critic:** At the end of any UI, Web3, AI/Eval, Auth/Security, or Video phase, dispatch **1 ephemeral `Model="flash"` critic subagent** to audit `git diff` + visual/eval artifacts (zero PNG/MP4 accumulation in Main Orchestrator context).
- **Zero Active Polling:** Never poll long tasks with `schedule` or repeated `manage_task(status)`; rely on reactive wakeup.

## 3. Domain-Specific Hard Verification Gates
Before marking any phase complete, run `python "$HOME/.gemini/config/skills/orchestrator-craft-guard/scripts/verify_delivery.py" --target .` plus the active domain gates below:

- **Web3 / Stellar Soroban Contracts:** `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (including `proptest` fuzzing & multi-contract Soroban integration tests), `stellar contract build` targeting `wasm32v1-none` (all WASMs `< 64 KB`), and mandatory `Model="flash"` Security Critic audit on diff before delivery.
- **Website / Fullstack:** `pnpm tsc --noEmit`, `pnpm biome check .`, `pnpm --filter web build`, zero-mock `pnpm vitest run`, `node "$HOME/.gemini/config/skills/orchestrator-craft-guard/scripts/property-checker.mjs" verify/tripbar-invariants.check.mjs`, `node "$HOME/.gemini/config/skills/hallmark/scripts/sloplint.mjs" apps/web/src --scope app --tier floor`, `node "$HOME/.gemini/config/skills/gemini-ui-director/scripts/audit-ui-slop.mjs" --target .`, `verify_delivery.py`, and live browser QA via `flash` subagent (HTTP < 400, 0 console errors, 375px & 1440px).

## 4. Architectural SSOT & Skill Freshness Discipline
- `SYSTEM_ARCHITECTURE.md` and `IMPLEMENTATION_SLICES.md` are authoritative contracts; log deliberate deviations explicitly rather than drifting silently.
- Before installing or updating any project skill under `.agents/skills/`, run `curate_skill.py check-freshness --project . --json` and pass `skill-curator` (`SkillSpector` + Rubric `>= 75`). Never use `-g -y` or `--bypass-audit`.
- Keep zero-mock unit/integration tests and forbid placeholders, empty catches, or `@ts-ignore` / `# type: ignore` suppressions.
- **Local `tripbar-sep40` Wire Crate:** Never depend on `sep-40-oracle` (`soroban-sdk ^25.0.1`); use local `crates/tripbar-sep40` compiled against `soroban-sdk = "30.0.0"` (`wasm32v1-none`), using `FeedSource { contract, feed_asset }` + `try_lastprice` / `try_decimals` for fault-isolated quorum.
- **Guardian Timestamp & TTL Invariants:** Enforce `effective_ts <= env.ledger().timestamp()` (no unsafe resolution flooring), non-panicking `record_checkpoint` returning `CheckpointOutcome`, explicit `guardian_halt(env, asset)` (`TripReason::ManualGuardianHalt`), explicit `FailMode` (`HaltReturnNone` vs `ClampToLastSafeTWAP` bounded by `max_clamp_age_secs`), and automatic `extend_ttl(17_280, 518_400)` across instance + all per-asset persistent keys on mutating calls.
- **Live-Verified Feed & RWA Constants:** Use live-verified Pyth Hermes feed IDs (`XLM`, `USDC`, `EURC`, `FX.EUR`, `BTC`, `ETH`) and Etherfuse Mainnet `USTRY` issuer `GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC` (`clawback=true, revocable=true`) defined in `SYSTEM_ARCHITECTURE.md §2.1` & `§7.3`.
- **UI, Storage & Relayer Invariants:** Lock Hallmark `Wayfind` (`OPERATE` mode, `/* Hallmark · Wayfind */` on line 1 of `apps/web/src/app/globals.css`, `@phosphor-icons/react` only, `<= 3` bounded cards across desktop & `375px` mobile, zero `transition-all`). Use Upstash Redis Free (never Supabase Free); keep `ORACLE_ADMIN_SECRET_KEY` offline-only, isolate `CHAOS_ADMIN_SECRET_KEY` / `SANDBOX_GUARDIAN_SECRET_KEY` / `RELAYER_SECRET_KEYS` strictly server-side, and clearly badge `TripbarChaosFeed` separately from untouched live Mainnet/Testnet feeds.
