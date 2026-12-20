# Tripbar — Design Direction & Anti-Slop Contract

## Direction Summary
- **Product:** Tripbar (Stellar Protocol 30 / Soroban `SEP-40` Circuit Breaker, Cross-Source Oracle Telemetry & YieldBlox Attack Replay Console)
- **Surface Mode:** `OPERATE` (`--scope app --tier floor`)
- **Hallmark Theme:** `Wayfind` (`wayfind: platform` colourway — locked in `SYSTEM_ARCHITECTURE.md §6.2`)
- **Dials (`antislop` Part 3):** `ENERGY 2` (confident switchgear authority) | `RHYTHM 2` (full-bleed ink plate -> open hairline matrix -> split bounded action console) | `MOTION 2` (purposeful switchgear micro-states, 3D quorum rig, Motion tab/drawer choreography, GSAP verdict bar impulse)
- **Token SSOT:** `apps/web/src/app/tokens.css` + `apps/web/src/app/base.css` (persisted blueprint in `design-system/tripbar/MASTER.md`)
- **Single Icon Family:** `@phosphor-icons/react` exclusively (zero `lucide-react`, zero emoji icons)
- **CSS Line 1 Stamp:** `/* Hallmark · Wayfind */` on line 1 of `apps/web/src/app/globals.css`

## Purpose-Gate Decisions (`antislop` R-31)
1. **Palette (`Wayfind Platform` OKLCH):** Cool grey paper (`--color-paper`) preserves high daytime readability across dense `tabular-nums` numbers, while the blue-black ink header plate (`--color-ink`) anchors Protocol 30 status and lets amber (`--color-accent-2`) mark live ledger figures on ink without amber-on-paper contrast failures.
2. **Typography (`Chivo Mono` 400 / 500 / 800):** Matches departure-board switchgear clarity with native fixed-width alignment across Stellar contract IDs, `10^14` prices, spread bps, SDEX depths, and ledger counts without mixing unrelated display fonts.
3. **Layout & Anti-Card-Soup (`<= 3` Bounded Containers):** `RiskMatrixTable` uses a full-bleed hairline `divide-y` matrix (`overflow-x-auto` on `375px` mobile) rather than repeating card boxes so asset rows scan vertically at high density; only `ReplaySandboxPanel` and the `Bootstrap Ledger Strip` use bounded `2px` ink-bordered panels (`2` bounded panels total, well under the `<= 3` ceiling).
4. **3D Hero Switchgear Rig (`three` — `CircuitQuorumStage`):** Renders the live multi-source oracle quorum & articulating circuit-breaker arm directly inside the ink header plate, physically swinging open and shifting bus lines to semantic error on any `CIRCUIT TRIPPED` asset while staying render-on-demand (DPR `<= 2`, offscreen/hidden pause, `prefers-reduced-motion` static frame, explicit Pause/Resume control, full `.dispose()` cleanup).
5. **Interactive Choreography (`motion/react` & `gsap` / `@gsap/react`):** `motion` drives shared-layout filter tab indicators (`layoutId`) and expandable per-asset forensic detail drawers (`AnimatePresence`), while `useGSAP` drives the GPU-composited (`scaleX` / `opacity`) unprotected-vs-Tripbar borrow verdict bar impulse when a Testnet replay completes (`ScrollTrigger.config({ ignoreMobileResize: true })` + `gsap.matchMedia()`).
6. **Truth-in-UI Live vs Sandbox Separation:** Live Mainnet/Testnet Reflector, Horizon `USTRY` flags (`CLAWBACK`, `REVOCABLE`), SDEX 2% depth, and RPC TTL telemetry are strictly isolated visually and semantically from the `TripbarChaosFeed` Testnet Attack Sandbox (`Testnet attack sandbox: TripbarChaosFeed`).
7. **Copy & Craft Discipline:** Sentence-case labels (no uppercase eyebrows, no em/en dashes, no glued button arrows, no middle-dot metadata chains), explicit property transitions only (zero `transition-all`), 3-channel disabled states, instant `:focus-visible` outlines, and full Empty / Loading / Error states.
