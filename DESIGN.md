# Tripbar — Design Direction & Anti-Slop Contract

## Direction Summary
- **Product:** Tripbar (Stellar Protocol 30 / Soroban `SEP-40` Circuit Breaker, Cross-Source Oracle Telemetry, Public Guard API, Active Keeper & YieldBlox Attack Replay Console)
- **Live Production URL:** https://tripbar.vercel.app
- **Surface Mode:** `OPERATE` (`--scope app --tier floor`)
- **Hallmark Theme:** `Wayfind` (`wayfind: platform` colourway — locked in `docs/SYSTEM_ARCHITECTURE.md §6.2`)
- **Dials (`antislop` Part 3):** `ENERGY 2` (confident switchgear authority) | `RHYTHM 2` (compact 66px dark ink header -> 3-view tabbed workspace -> open hairline matrix -> focused action console) | `MOTION 2` (purposeful switchgear micro-states, lazy-mounted 3D quorum rig, Motion tab/drawer choreography, GSAP verdict bar impulse)
- **Token SSOT:** `apps/web/src/app/tokens.css` + `apps/web/src/app/base.css` (persisted blueprint in `design-system/tripbar/MASTER.md`)
- **Single Icon Family:** `@phosphor-icons/react` exclusively (zero `lucide-react`, zero emoji icons)
- **CSS Line 1 Stamp:** `/* Hallmark · Wayfind */` on line 1 of `apps/web/src/app/globals.css`

## 3-View Wayfind Command Center Architecture
1. **`1. Risk Monitor` (`TryHackSimulatorStrip`, `RiskLiquidityChart`, `RiskMatrixTable`):**
   - Instant 0ms 3-step attack story strip (`Normal Price`, `Inject 100x Fake Price`, `Freeze Price Feed`) contrasting `$10.69M` vault impact without requiring a wallet.
   - Dark ink signage plate surfacing the cheapest live Mainnet SDEX 2% manipulation cost (`~$58`/`$59` `USTRY`, `CLAWBACK + REVOCABLE`) paired with an interactive SVG bar chart (click any bar -> Policy Lab).
   - Open hairline `RiskMatrixTable` with `%` + `bps` spread readouts, live cross-source reference feeds (`Reflector`, optional `Pyth Hermes`, `CoinGecko`/`Kraken` spot fallback), honest `RADAR ONLY` vs `ARMED` / `TRIPPED` status, and expandable `Inspect` drawers (`Escape` to close).
2. **`2. Policy Lab` (`PolicyStressLab`, `PolicyDeployAndGuardPanel`):**
   - Human-first parameter controls (`Emergency Freeze` / `HaltReturnNone` vs `Lock Safe Price` / `ClampToLastSafeTWAP`, `%` + price-delta shock sliders, dynamic dollar savings readout, auto-generated Soroban CLI & `PriceFeedClient` snippet).
   - Opt-in non-custodial **Freighter Wallet** self-deployer (`Deploy your own TripbarOracle` from live Testnet WASM hash `ee6c7dc2b74f96e87a3ebb090ccf2e51c02cfd3a7eb1cbaa41f0fd4b2bf7e177`).
   - Live **`Probe Guard API`** (`GET /api/v1/guard/{asset}`) and **`Run Keeper Check`** (`POST /api/cron/keeper` with SSRF-validated HTTPS Discord/Slack/JSON webhook input).
3. **`3. Attack Proof` (`CircuitQuorumStage`, `ReplaySandboxPanel`, `Verified Testnet proof ledger`):**
   - Lazy-mounted interactive 3D Three.js multi-source quorum busbar and knife-switch (`Pause`/`Resume`, drag-to-orbit + `Reset`, 4 anatomy tabs, `Preview trip`, DPR cap `<= 2`, full `.dispose()` cleanup).
   - Gas-sponsored zero-wallet atomic YieldBlox 100x replay with explicit dollar-impact cards and Stellar Expert receipt explainer.
   - Collapsible 25-tx `Verified Testnet proof ledger` (`3` ↔ `25` txs).

## Purpose-Gate Decisions (`antislop` R-31)
1. **Palette (`Wayfind Platform` OKLCH):** Cool grey paper (`--color-paper`) preserves high daytime readability across dense `tabular-nums` numbers, while the blue-black ink plate (`--color-ink`) anchors Protocol 30 status and lets amber (`--color-accent-2`) mark high-priority alerts and ledger figures on ink.
2. **Typography (`Chivo Mono` 400 / 500 / 800):** Matches departure-board switchgear clarity with native fixed-width alignment across Stellar contract IDs, `10^14` prices, spread `bps`/`%`, SDEX depths, and ledger counts.
3. **Layout & Anti-Card-Soup (`<= 3` Bounded Containers):** Only `replay-sandbox` and `bootstrap-ledger` use `data-bounded-panel` (`2` bounded panels total, strictly `<= 3`); `TryHackSimulatorStrip` and `RiskMatrixTable` use full-bleed hairline sections.
4. **Human-First Copy & Technical Provenance:** Headline controls translate Rust/Soroban identifiers into plain English (`Emergency Freeze`, `Lock Safe Price`, `3% · 300 bps`, `Cheapest cost to skew price by 2%`) while preserving exact contract enum names as secondary sub-labels.
5. **Truth-in-UI Live vs Sandbox Separation:** Live Mainnet/Testnet Reflector, CoinGecko/Kraken spot, Horizon `USTRY` flags, SDEX 2% depth, and RPC TTL telemetry remain isolated from `TripbarChaosFeed` Testnet Attack Sandbox controls (`Testnet attack sandbox: TripbarChaosFeed`).
6. **Craft & Slop Hygiene:** Zero `transition-all`, zero em/en dashes or multi-dot metadata chains inside UI JSX copy, `>= 44px` interactive targets, `0px` mobile horizontal overflow at `375px`, and verified `sloplint: 0 FAIL, 0 REFLEX, 0 WARN`.
