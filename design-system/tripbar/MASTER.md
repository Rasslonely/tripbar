# Design System Master File

> **LOGIC:** Authoritative design system SSOT for **Tripbar**, reconciled to **Hallmark `Wayfind`** (`platform` colourway, `OPERATE` surface mode, `--scope app --tier floor`) per `gemini-ui-director` Step 2 precedence and `docs/SYSTEM_ARCHITECTURE.md §6.2`.

---

**Project:** Tripbar
**Updated:** 2026-12-20
**Category:** Operational Web3 Risk Console (`OPERATE`)
**Token files:** `apps/web/src/app/tokens.css` (runtime SSOT), `design-system/tripbar/tokens.css`, `tokens.css` (root mirror preserved for `workspace-smoke.test.ts`).
**CSS entrypoint:** `apps/web/src/app/globals.css` (`/* Hallmark · Wayfind */` on line 1 + pre-emit critique stamp on line 3).
**Design Dials:** Variance 6/10 (Structured Switchgear) | Motion 6/10 (On-Demand 3D + Telemetry Impulse) | Density 7/10 (Operational Matrix)

---

## Global Rules

### Color Palette (Hallmark Wayfind Platform OKLCH)

| Role | OKLCH Token Value | CSS Variable |
|------|-------------------|--------------|
| Paper (Canvas) | `oklch(95.5% 0.006 250)` | `--color-paper` |
| Paper 2 (Hover / Subtle Rail) | `oklch(91% 0.009 250)` | `--color-paper-2` |
| Paper 3 (Elevated Surface) | `oklch(99.5% 0.005 250)` | `--color-paper-3` |
| Ink (Primary Text / Dark Header Plate) | `oklch(16% 0.014 262)` | `--color-ink` |
| Ink 2 (Secondary Text on Paper) | `oklch(29% 0.014 262)` | `--color-ink-2` |
| Muted (Tertiary Text on Paper) | `oklch(47% 0.016 260)` | `--color-muted` |
| Ink Muted (Secondary Text on Dark Ink) | `oklch(78% 0.01 255)` | `--color-ink-muted` |
| Rule (Hairline Border on Paper) | `oklch(80% 0.011 250)` | `--color-rule` |
| Ink Rule (Hairline Border on Ink) | `oklch(34% 0.014 262)` | `--color-ink-rule` |
| Accent (Cobalt Live Signal) | `oklch(51% 0.22 264)` | `--color-accent` |
| Accent Ink | `oklch(99.5% 0.003 250)` | `--color-accent-ink` |
| Accent Tint | `oklch(94% 0.03 264)` | `--color-accent-tint` |
| Accent 2 (Amber Figures on Ink / Sandbox) | `oklch(81% 0.16 82)` | `--color-accent-2` |
| Focus Ring | `oklch(51% 0.22 264)` | `--color-focus` |
| Error (Circuit Tripped / Breach) | `oklch(52% 0.19 27)` | `--color-error` |
| Error Tint | `oklch(95% 0.03 27)` | `--color-error-tint` |
| Success (Armed / Healthy TTL) | `oklch(50% 0.12 150)` | `--color-success` |
| Success Tint | `oklch(95% 0.03 150)` | `--color-success-tint` |

**Contrast Rule:** Never place `--color-muted` on `--color-ink`. Always use `--color-ink-muted` (`> 8:1` WCAG AA) or `--color-paper-2` on dark ink surfaces.

### Typography

- **Primary Face:** `Chivo Mono` (`400`, `500`, `800`) loaded via `next/font/google` (`--font-chivo-mono`).
- **Tabular Numerals:** `font-variant-numeric: tabular-nums` enforced across every price, spread bps, SDEX depth, ledger height, and sequence index.
- **Readability Floor:** Primary table values, button labels, nav links, and form controls use `14px` (`--text-sm`); secondary contract hashes, stamps, and metadata captions use `12px` (`--text-xs`).

### Spacing & Borders

- Gutters: `64px` desktop (`> 60rem`), `24px` tablet (`<= 60rem`), `16px` mobile (`<= 40rem`).
- Border Radius: `0` square switchgear edges (`--radius-card: 0`).
- Border Weights: `1px` hairlines (`--rule-hair`) for table rows, stamps, and telemetry dividers; `2px` structural ink bars (`--rule-bar`) for the 2 bounded action panels and interactive buttons.

---

## Component Specs

- **Buttons (`.wayfind-btn-primary`, `.wayfind-btn-secondary`):** `min-height: 44px`, explicit transitions (`background-color`, `color`, `border-color`, `transform`), 3-channel `:disabled` (`background`, `color`, `border-color`, `cursor: not-allowed`). Never use `transition-all`.
- **Inputs (`.wayfind-input`):** `min-height: 44px`, paired with visible `<label>`, instant `:focus-visible` outline (`2px solid var(--color-focus)`).
- **Typographic Stamps (`.wayfind-stamp`):** Compact `1px` hairline status markers with subtle semantic tints (`bg-error-tint`, `bg-success-tint`, `bg-paper-2`), keeping rows scannable without thick box clutter.
- **Inline Hairline Meters (`.wayfind-meter-track` / `.wayfind-meter-fill`):** GPU-only `transform: scaleX(...)` bars for Spread vs `300 bps` threshold and Oracle TTL vs `518,400` ledgers.

---

## Layout & Creative Stack Contract

- **Anti-Card-Soup Ceiling:** Maximum `3` bounded panels across desktop (`1440px`) and mobile (`375px`):
  1. Full-bleed ink plate `HeaderStatusBar` with unified hairline telemetry rail (`divide-x`) and compact 3D `CircuitQuorumStage`.
  2. Open full-bleed hairline `RiskMatrixTable` (`overflow-x-auto` on mobile, zero per-row cards) with WAI-ARIA keyboard tablist and `Escape`-dismissible forensic drawer.
  3. Bottom split with exactly `2` bounded panels: `ReplaySandboxPanel` and `Verified Testnet proof ledger` (`[data-bounded-panel]`).
- **Iconography:** `@phosphor-icons/react` exclusively (zero `lucide-react`, zero emoji icons).
- **Purpose-Gated Motion & 60 FPS Stack:**
  - `three`: `CircuitQuorumStage` precision multi-source quorum busbar & dual-blade knife-switch assembly with true render-on-demand RAF (sleeps at rest when `trippedCount === 0`), DPR `<= 2` (`<= 1.5` mobile), `IntersectionObserver` + `visibilitychange`, `webglcontextlost`/`webglcontextrestored` handling, off-DOM canvas color resolution, and full `.dispose()` cleanup.
  - `gsap` + `@gsap/react` (`useGSAP`): GPU-only (`scaleX`, `y`, `opacity`) telemetry snapshot refresh impulse hairline and YieldBlox verdict bar impulse, gated by `gsap.matchMedia()` `prefers-reduced-motion`.
  - `motion` (`motion/react`): `MotionConfig reducedMotion="user"`, `layoutId` shared filter-tab indicator bar, and `AnimatePresence` expandable forensic row detail drawer inside `RiskMatrixTable`.
