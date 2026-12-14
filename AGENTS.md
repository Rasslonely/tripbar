# Tripbar — Agent Operating Instructions

- **Workspace Rules (Authoritative):** `.agents/rules/tripbar.md`
- **Architecture & Execution Spec:** `SYSTEM_ARCHITECTURE.md` & `IMPLEMENTATION_SLICES.md`
- **Curated Skills Lockfile:** `skills-lock.json` (project-scoped under `.agents/skills/`)
- **Mandatory Pre-Delivery Gate:** `python "$HOME/.gemini/config/skills/orchestrator-craft-guard/scripts/verify_delivery.py" --target .`

> Execute phases natively via Antigravity Orchestrator (`Gemini 4 Neon High` + `orchestrator-craft-guard`).
> Validate skill additions/updates through `skill-curator` (`SkillSpector` + Rubric >= 75) before use.
