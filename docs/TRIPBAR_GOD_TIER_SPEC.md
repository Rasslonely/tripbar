# TRIPBAR: MULTI-ORACLE SEP-40 CIRCUIT BREAKER & LIQUIDITY RISK PLANE FOR STELLAR DEFI

> **Hackathon:** Stellar Hacks: Full Orbit (*The 2026 Year in Review Hackathon*, Stellar Development Foundation, DoraHacks — Dec 14–29, 2026 UTC / Dec 30 03:00 UTC+7, ~15 days, $10,000 USD open pool in XLM, Top 10 overall)
> **Judging Weights:** Working Product 30% (tie-breaker) · Innovation 25% · Market Fit 25% · Code Quality 20%
> **Pipeline Stage:** Upgraded from Zero-to-One Architect v6.0 Concept #3 (renamed from AI-slop working title `PrismGuard` -> **`Tripbar`** via [`glacierphonk/naming`](https://github.com/glacierphonk/naming)) -> Ready for `/document-project-maker` v3.0
> **Budget Constraint:** Strictly `$0` personal spend · 0% dummy/mock core logic · 0% empty state

---

## 0. Anti-Slop Naming Upgrade (`glacierphonk/naming` 7-Step Process)

### Why Working Title `PrismGuard` Failed Anti-Patterns
Under [`anti-patterns.md`](https://github.com/glacierphonk/naming/blob/main/anti-patterns.md), **`PrismGuard`** fails three separate gates:
1. **Category + Modifier Trap:** Pairs an abstract modifier with a generic security suffix (`CloudGuard`, `SiteWatch`, `DataSync`) — tells you the broad category for 3 seconds and gives the listener nothing concrete to remember.
2. **Thesaurus Extraction:** `Prism` is generic light-refraction thesaurus vocabulary with zero mechanical link to stopping a $10.8M lending-pool oracle drain.
3. **Overused Security Territory:** `Guard`, `Watch`, and `Sentinel` are the single most saturated suffixes across Web3 security tools — swappable across dozens of unrelated products.

### Naming Brief & Metaphor Territories Explored
- **Core Function (1 sentence):** *"Cross-checks independent price readings and liquidity depth, then snaps shut the instant a single reading spikes or goes thin."*
- **Metaphor Territories Explored:**
  1. **Electrical Switchgear Protection:** *Tripbar, Breaker, Arcfault, Relay* — multi-pole mechanical linkage that trips an entire circuit open when any single phase faults.
  2. **Heavy Drivetrain Mechanical Safety:** *Shearpin, Detent, Clutch, Governor* — sacrificial or calibrated mechanical limits engineered to snap cleanly before a $10M gearbox shears.
  3. **Maritime Hull & Canal Safety:** *Lockgate, Bulkhead, Ballast, Bollard, Keel, Seawall, Freeboard, Spillway* — watertight isolation and water-level equalization gates.
- **Disqualified Collisions Caught via Live Tool Checks (Dec 14, 2026):**
  - `Ballast` — collides with **Ballast Re**, an existing RWA reinsurance protocol natively on Stellar/Soroban (`baUSD`).
  - `Keel` — collides with **Keel API / `keel-mcp`**, existing Stellar/Soroban Blend liquidity tooling.
  - `Detent` — collides with **Detent** (`detentlabs.ai`), an existing Web3/Stellar AI-agent payment firewall.
  - `Bulkhead` — collides with **Bulkhead**, an existing Solana circuit breaker pattern/project.
  - `Bollard` — taken on `crates.io` (`76,997,199` downloads, Docker Rust client) and `npm`.
  - `Clamp` — shadows `soroban-sdk` / Rust's native `.clamp()` method (`202,008` crate downloads).
  - `Spillway` / `Crossbar` / `Freeboard` / `Seawall` / `Breakwater` — taken across `crates.io` and/or `npm`.

### Finalist Side-by-Side Comparison (`evaluation.md` 110-Point Weighted Rubric) & Tool-Verified Availability

| Criterion (Weight) | **`Tripbar`** (Winner) | **`Shearpin`** | **`Lockgate`** |
| :--- | :---: | :---: | :---: |
| Metaphor Strength (`3x`) | `5 × 3 = 15` | `5 × 3 = 15` | `4 × 3 = 12` |
| Memorability (`3x`) | `5 × 3 = 15` | `4 × 3 = 12` | `4 × 3 = 12` |
| Story (`2x`) | `5 × 2 = 10` | `5 × 2 = 10` | `4 × 2 = 8` |
| Distinctiveness (`2x`) | `5 × 2 = 10` | `4 × 2 = 8` | `4 × 2 = 8` |
| Phone Test (`2x`) | `5 × 2 = 10` | `3 × 2 = 6` *(Shear vs Sheer)* | `5 × 2 = 10` |
| Length (`1x`) | `5 × 1 = 5` *(2 syl, 7 ch)* | `4 × 1 = 4` *(2 syl, 8 ch)* | `4 × 1 = 4` *(2 syl, 8 ch)* |
| Sound Alignment (`1x`) | `5 × 1 = 5` | `4 × 1 = 4` | `4 × 1 = 4` |
| Availability (`1x`) | `4 × 1 = 4` *(crates+npm free)* | `4 × 1 = 4` *(crates+npm free)* | `4 × 1 = 4` *(crates+npm free)* |
| Brand Fit (`1x`) | `5 × 1 = 5` | `5 × 1 = 5` | `4 × 1 = 4` |
| Global Friendliness (`1x`) | `4 × 1 = 4` | `4 × 1 = 4` | `5 × 1 = 5` |
| Longevity (`1x`) | `5 × 1 = 5` | `5 × 1 = 5` | `5 × 1 = 5` |
| Searchability (`2x`) | `4 × 2 = 8` | `4 × 2 = 8` | `4 × 2 = 8` |
| Competitive Density (`1x`) | `4 × 1 = 4` | `5 × 1 = 5` | `4 × 1 = 4` |
| **TOTAL (`/ 110`)** | **100 / 110** | **90 / 110** | **88 / 110** |

#### Finalist Dossiers (Verified Dec 14, 2026)

1. **`Tripbar` — 100 / 110 (SELECTED WINNER)**
   - **Origin (15-second story):** Inside every multi-pole industrial circuit breaker sits a rigid steel cross-rod called the **trip bar** linking independent sensor poles together; if any single pole detects a fault surge or phase mismatch, the trip bar snaps the whole breaker open atomically before the downstream transformer melts. `Tripbar` does the exact same thing across Stellar `SEP-40` price oracles and SDEX liquidity feeds.
   - **Metaphor & Sound:** Concrete switchgear hardware image; 2 syllables, 7 characters; crisp mechanical plosives (`t`, `p`, `b`); `5/5` Phone Test (`T-R-I-P-B-A-R`).
   - **Verified Availability:** `crates.io/crates/tripbar` = **AVAILABLE** · `npmjs.com/package/tripbar` = **AVAILABLE** · Web3 / Stellar / DeFi collisions = **0** · GitHub user `tripbar` taken (host under `<your-handle>/tripbar` or `tripbar-stellar`).
   - **Sentence Test:** *"Drop Tripbar in front of your Blend pool — it latches the feed shut on Transaction #1 of a thin-book spike."*

2. **`Shearpin` — 90 / 110 (Runner-Up)**
   - **Origin:** A calibrated sacrificial metal pin inside marine/industrial drivetrains engineered to snap cleanly on torque spikes so a $10M gearbox survives.
   - **Verified Availability:** `crates.io/crates/shearpin` = **AVAILABLE** · `npmjs.com/package/shearpin` = **AVAILABLE** · Web3 collisions = **0**.
   - **Trade-off:** Homophone friction on the Phone Test (`Shear` vs. `Sheer`).

3. **`Lockgate` — 88 / 110 (Third Finalist)**
   - **Origin:** Canal lock gates that physically refuse to open until water levels on both sides equalize within safe tolerance.
   - **Verified Availability:** `crates.io/crates/lockgate` = **AVAILABLE** · `npmjs.com/package/lockgate` = **AVAILABLE** · Web3 collisions = **0** (`github.com/lockgate` org exists outside Stellar).
   - **Trade-off:** Less immediate electrical "circuit breaker" clarity than `Tripbar`.

---

## 1. `strategy-red-team` Teardown, 6-Fatal-Traps Audit & Verdict

### Verdict: **`GO` (Upgraded & Differentiated)**

The core pain is anchored by a verified **$10.8M Stellar mainnet exploit on Feb 22, 2026** (YieldBlox DAO / Blend V2), and `$0` real-data feasibility is high. The project earns a strict **`GO`** **provided** it differentiates visibly beyond existing single-oracle Soroban wrappers (`soroban-oracle-safety`) and internal institutional kernels (`Templar-Protocol`) by uniting:
1. True **multi-source `SEP-40` quorum** (cross-oracle trimmed median + divergence spread),
2. **Live SDEX 2%-depth manipulation cost**, **classic RWA issuer flags** (`AUTH_CLAWBACK_ENABLED`, `AUTH_REVOCABLE`, `AUTH_REQUIRED`), and **Soroban oracle TTL health telemetry**,
3. **Guardian-audit-hardened non-floored timestamps** (`effective_ts <= ledger_ts`), and
4. **Configurable Blend-safe fail-modes** (`HaltReturnNone` vs. `ClampToLastSafeTWAP`) verified against an on-chain Blend consumer probe.

### The 6 Fatal Traps Diagnostic Filter

| Fatal Trap | Diagnostic Verdict | Structural Mitigation in `Tripbar` |
| :--- | :--- | :--- |
| **1. Dummy-Data / Vaporware Trap** | **CLEARED** | Zero hardcoded price arrays or fake tx hashes. Streams live Reflector `SEP-40`, Pyth Hermes, Horizon `/order_book` & `/assets`, and Soroban RPC `getLedgerEntries` TTLs; executes 12–15 genuine Testnet txs via `scripts/bootstrap-testnet.ts`. |
| **2. "Full Product" Scope-Creep Trap** | **CLEARED** | Cuts lending UI, user auth, billing, DAO governance, PagerDuty webhooks, and multi-chain bridges. Ships 1 vertical slice: `TripbarOracle` (`SEP-40`) + `TripbarChaosFeed` + `TripbarBlendProbe` + live Risk Plane & YieldBlox Replay UI + CLI. |
| **3. Hidden Paid-Infra Trap (`> $0`)** | **CLEARED** | Strictly `$0`: Vercel Hobby, Upstash Redis Free, Stellar Public/Testnet RPC + Horizon, Pyth Hermes REST, OpenZeppelin Channels Testnet (or 3-account Friendbot pool). |
| **4. High-Friction Judge Barrier (`> 30s`)** | **CLEARED** | Live telemetry & pre-bootstrapped Testnet proofs render on page load (`0s`). 1-click Testnet replay executes sponsored tx without Freighter/Varial install or manual faucet hunting (`< 30s`). |
| **5. Unverified Urgency Mirage** | **CLEARED** | Directly addresses the Feb 22, 2026 $10.8M YieldBlox / Blend V2 exploit + documented Soroban TTL archival & RWA issuer-flag risks. |
| **6. Fragile Free-Tier / Secret-Leak Trap** | **CLEARED** | Rejects Supabase Free (7-day auto-pause risk before Jan 2027 judging) in favor of Upstash Redis 15s cache + on-chain state. Relayer secret lives exclusively in server env vars with per-IP rate limiting. |

### Top 5 Ranked Kill-Assumptions (Ranked by `Impact × Likelihood × Cheapness-to-Test`)

1. **Claim:** Existing Stellar Testnet `SEP-40` oracles (Reflector + RedStone) provide active, overlapping live feeds on Testnet today so multi-oracle quorum runs live cross-contract on Testnet.
   - **Steelman:** Both Reflector and RedStone publicly document native `SEP-40` compliance (`lastprice`, `price`, `prices`, `decimals`), and Reflector maintains 3 distinct live Testnet contracts (External CEX/DEX, Fiat FX, and Stellar Mainnet DEX Mirror).
   - **Fails if:** RedStone Testnet is stale or lacks overlapping asset identifiers (`Asset::Other(Symbol)` vs. `Asset::Stellar(Address)`) with Reflector Testnet.
   - **Evidence to get this week:** Run `stellar contract invoke --network testnet --id <ID> -- lastprice ...` against Reflector's 3 verified Testnet contracts (`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`, `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`, `CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP`) and probe Testnet RedStone / Chainlink Verifier (`CA7GVHWH4GRHE6GI7MHEKQZAOYO4GE7KRGSU3EOS3HYJRVLX3XEA4ONQ`) + Pyth pull updates.
   - **Kill / Pivot criterion:** If RedStone Testnet is stale or non-overlapping, pair **Reflector External CEX/DEX (`CCYOZ...`) + Reflector SDEX Mirror (`CAVLP...`) + Pyth pull-verified update** on Testnet while streaming live Mainnet Reflector + RedStone + Pyth on the Risk Plane (documented transparently in `README.md`).
   - **Cheapest test:** 15-minute `stellar-cli 30.0.1` read-only `invoke` script on Day 1.

2. **Claim:** Judges view `Tripbar` as meaningfully differentiated from existing open-source Stellar oracle safety projects (`soroban-oracle-safety`, `Templar-Protocol` proxy kernel, `Vigente`, `script3/sep-40-oracle`).
   - **Steelman:** Existing repos solve isolated slices (`soroban-oracle-safety` checks single-oracle `prices()` deltas; `Templar-Protocol` is an internal institutional lending kernel), whereas none combines live SDEX 2%-depth manipulation cost + classic RWA issuer clawback/allowlist flags + Soroban TTL archival telemetry + drop-in Blend-tested `SEP-40` multi-oracle circuit breaker.
   - **Fails if:** `Tripbar`'s README and demo only look like a single-contract `prices()` deviation check without proving multi-source cross-domain verification + SDEX/RWA/TTL risk plane + Blend fail-mode safety.
   - **Evidence to get this week:** Audit `soroban-oracle-safety` and `Templar-Protocol` proxy oracle code on GitHub (30 mins) and publish an explicit *"How Tripbar Differs"* comparison matrix in `README.md`.
   - **Kill / Pivot criterion:** If our on-chain contract ends up checking only 1 oracle's history without cross-oracle quorum or Blend adapter verification, pivot before writing UI code.
   - **Cheapest test:** Write the 4-row competitor diff matrix and verify 2-source cross-contract aggregation in `cargo test` on Day 2.

3. **Claim:** Blend v2.1 pools safely halt malicious borrows without breaking pool accounting or trapping honest repayers when a `SEP-40` oracle returns `None` during a circuit-breaker trip.
   - **Steelman:** Under `SEP-40` (`Option<PriceData>`), returning `None` causes Blend's oracle consumer to reject new borrows cleanly with an explicit invalid-price error rather than accepting a 100x manipulated collateral valuation.
   - **Fails if:** Returning `None` blocks emergency repayments/liquidations, OR timestamp rounding inside our adapter trips Blend's future-dated freshness check (the exact vulnerability class flagged by Guardian Security's Soroban oracle-adapter audit).
   - **Evidence to get this week:** Inspect `blend-contracts` oracle consumer (`lastprice` handling & timestamp freshness bounds) and test both `HaltReturnNone` and `ClampToLastSafeTWAP` fail-modes in `TripbarBlendProbe`.
   - **Kill / Pivot criterion:** Never floor timestamps below upstream timestamps without enforcing `effective_ts <= env.ledger().timestamp()`; support configurable per-asset fail-mode (`HaltReturnNone` default for thin-book RWA borrows, optional `ClampToLastSafeTWAP` for liquidation continuity).
   - **Cheapest test:** 2-hour Rust integration test in `soroban-sdk 30.0.0` mimicking Blend's `lastprice` validation & borrow health check.

4. **Claim:** Judges trust the Testnet YieldBlox replay and do not mistake the controlled Testnet spike feed for a "fake/mocked demo."
   - **Steelman:** Because nobody can (or should) manipulate live Reflector/Pyth feeds, pairing untouched live Testnet Reflector Feed #1 with a real, verifiable on-chain Testnet `TripbarChaosFeed` contract (Feed #2) lets judges execute a genuine cross-contract divergence and watch `TripbarOracle::check_and_trip()` verify and latch on-chain.
   - **Fails if:** The UI blurs the line between live Mainnet/Testnet feeds and the Testnet Chaos Simulator Feed, violating DoraHacks Rules' honesty requirement.
   - **Evidence to get this week:** Clearly separate the **Live Real-Time Telemetry Strip** (untouched Mainnet/Testnet Reflector + Pyth + Horizon SDEX) from the explicitly badged **Testnet On-Chain Attack Sandbox (`TripbarChaosFeed`)** with clickable Stellar Expert links for every contract and tx.
   - **Kill / Pivot criterion:** 100% of displayed transaction hashes and contract IDs must return HTTP `200 OK` on `stellar.expert/explorer/testnet`.
   - **Cheapest test:** Automated link/RPC verification check on `deployments/testnet.json` before submission.

5. **Claim:** A zero-wallet 30-second judge demo sponsored by OpenZeppelin Channels / Testnet Relayer survives DoraHacks judging without rate-limit exhaustion or secret exposure.
   - **Steelman:** OpenZeppelin Channels (`channels.openzeppelin.com`) eliminates Stellar sequence-number collisions via parallel channel accounts and automatic fee-bumping at `$0` on Testnet, paired with Upstash Redis caching (`$0`) for read endpoints.
   - **Fails if:** OZ Channels Testnet onboarding stalls, repeated judge clicks drain a single Friendbot relayer account, or public Horizon/RPC returns HTTP `429`s during judging.
   - **Evidence to get this week:** Provision OZ Channels Testnet credentials on Day 1 and load-test 20 concurrent read + 5 concurrent sponsored trip calls behind Upstash Redis 15s cache + per-IP rate limiting (`5 trips/min`).
   - **Kill / Pivot criterion:** If OZ Channels Testnet onboarding takes `> 24h`, fall back cleanly to a 3-channel-account Friendbot pool managed strictly in Vercel server env vars (with automated Testnet Friendbot top-up alert when balance `< 50 XLM`).
   - **Cheapest test:** 30-minute smoke test executing 1 channel-sponsored tx on Testnet on Day 1.

### What Holds Up & Missing Context
- **What Holds Up:** Exact `SEP-40` drop-in compatibility (`0` lines changed in consuming Blend v2.1 pools); unmistakable Stellar-native urgency ($10.8M Feb 2026 YieldBlox exploit); 100% `$0` live public data availability; clean 15-day solo/small-team scope.
- **Missing Context (Confirm Before Coding):**
  1. Team size (spec assumes solo or 2-person team across 15 days).
  2. Local environment status (`stellar-cli 30.0.1` + Rust `wasm32v1-none` target + Node `>= 22.12`).
  3. Preference on live Vercel deployment URL + 1-command local `pnpm demo`.

---

## 2. Live Evidence & Technical Verification

### Demand & Competitor Citations (Primary-Source Evidence)

1. **YieldBlox DAO / Blend V2 $10.2M–$10.8M Oracle Manipulation Exploit (Feb 22, 2026):**
   - Attacker targeted `USTRY` (yield-bearing tokenized Treasury issued by Etherfuse) with thin order books on SDEX, pumped spot price from `~$1.05` to `>$100`, caused single-source Reflector raw spot feed to report the spike without TWAP/quorum/depth checks, and drained `~$10.8M` from USDC/XLM pools.
   - Primary Analyses:
     - Halborn — *Explained: The YieldBlox Hack (February 2026)* ([halborn.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFMW68RA1qDV4Z-7FTfAYA6yyko8kmvYAWO_8lmL_3L3N4eIBMPPtSqvUbalAKNWWPrYVGmO8x0V8c8sRwU4cOmOgp7S2zt3djLUmjFva4-K4Ru-I9e90QJlJTOF6U05ODkODUOeIE6vbDkFF24Bf7_cMk_hx--ghsiSJ2Uh5kj6I8h))
     - Olympix — *YieldBlox Exploit Post-Mortem: How a Single Trade Drained $10M* ([medium.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHNscXIMUmTm2Imd2qKJElaWDLggVXtUHhMEzdw5bH_m6RtAND_f-_l9J_aMwjK7civVLF0EfvkTjhrtbsKpJTqWh3SXQBzkI_a9N4z1uYF1aLXEBvy4dneVH1DZOX3eY24PePmU8repBgtFuEuhgGEe6JIi_AQrbMDAHJe2RSKS9RYR0HIm0kN6njEqbUFHNcmsPoAWKySV1PJMw==))
     - BlockSec — *Incidente del DAO YieldBlox en Stellar: Una Mala Configuración del Oráculo* ([blocksec/medium](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQE5MF-h-zp4-5O9mFi-w5u4U_lpeYmDdxWauVe29OmnnHAYj7F57hHCOD_lq5QR_WmPbguR5wnbn_z9vKhfs0BoeFt2QMYQ_vMNm3yTO5_w0OthaDOn9FfZWqk48cNMG5HSuxM8l2tyCdtP1FEzs7zZjwd4XP-6Sc9xw876eFdcw2O-0zLgjXFfLPTNlRUKh1olUdjdvhqJGxZXy2jobLg__))

2. **Soroban `SEP-40` Adapter Timestamp-Flooring Vulnerability (Guardian Security Audit):**
   - Documented Soroban lending adapter flaw where flooring oracle timestamps down to a resolution boundary can collide with future-dated / staleness checks (`InvalidPrice` or silent bypass). ([guardian.security](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGPt3dS3Ekp_T-Y9N2dtQd-BS-5bvu7shzgjlUd1yl3a-fc0NamGFF-A8ecjWGxehmf3I9BRwd_gGR5RjN0xwH18QlYVvhB3gZFvUKBlXC-K4IGc3Ce_EtvgtubzaoL9PHSQrC3_2Q6fd8ewMoeEGFTIUqzeWqEbgivDSkMjrDJMA==))

3. **Soroban TTL Archival (`extend_ttl`), Classic SAC Clawback/Trustlines & Hackathon Gotchas (2025–2026):**
   - Unbumped persistent/instance entries silently archive (`RestoreFootprintOp` fee shock / halted borrows): [r/Stellar TTL & Lazarus Discussion](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQH7UTKwq4iXaajHnDzoXfdQrzYr1WZkGwBc4mDjUgJPcC8oUIJYKlvg-HI-r2yqLy1WVa4GsvLOmDE5jy0zqVx4fiB0oWC5kfu3eEfnhPxlg8gKEH96tfcTzvhYQvM3klZZyMxoQp6X-ianBa34oDZkrmSUOTZBHLSTrP54cb-TOWUUJEfepCUkZMDXxUeakYlLK-2ogxb1Uw==)
   - Classic SAC trustline & `AUTH_CLAWBACK_ENABLED` / `AUTHORIZED_FLAG` traps: [GitHub Soroban SAC Checks](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGar3f2UNcmpHeWd2M6Fg-yZhBEWOi5_4tzS8Jnjjj8MOdibvKWpIJVbt3MeRv_fpKXE8peC46v2lNpsAOQmjfhw9gtQWCCBZT0wu-H3CJW-Mt3dAppXVoglL_uEGh1Na_HMCZQaiw=)
   - Testnet USDC issuer fragmentation across DEX/Blend/Etherfuse & JS SDK `rpc` gotchas: [`github.com/briwylde08/stellar-hackathon-faq`](https://github.com/briwylde08/stellar-hackathon-faq) (Mar 2, 2026).

4. **Competitor Landscape & How `Tripbar` Wins:**
   - **`soroban-oracle-safety` / `safe-oracle`:** Single-oracle `SEP-40` wrapper checking `prices()` history deltas; lacks multi-oracle quorum, SDEX 2%-depth telemetry, RWA flag checks, and live exploit probe.
   - **`Templar-Protocol` Proxy Kernel:** Internal institutional lending proxy (`MedianLow` + stepwise/windowed breakers); tightly coupled to Templar rather than an open drop-in Blend/DeFindex guard + liquidity/TTL risk plane.
   - **`Vigente Protocol`:** Margin control + 3-of-5 threshold aggregator; lacks SDEX manipulation-cost scoring and self-healing TTL dashboarding.
   - **`script3/sep-40-oracle` & `Stellar-Unified-Price-Oracle-Aggregator`:** Trait & base-asset normalizers without active circuit-breaker latching or Blend fail-mode probing.
   - **DoraHacks Full Orbit Explicit Signal:** `IDEAS` tab calls out *"Multi-oracle median Price Guard"*; `RESOURCES` tab explicitly warns builders to check RWA/stablecoin allowlist and clawback flags.

### Verified Stellar Protocol 30 ("Bell") Stack Facts

- **Protocol & SDK Versions (from DoraHacks `RESOURCES` tab):**
  - Network: **Protocol 30 ("Bell")** (Mainnet & Testnet live Nov 2026)
  - `stellar-cli`: **`30.0.1`**
  - `soroban-sdk` (Rust): **`30.0.0`**
  - `@stellar/stellar-sdk` (TS/JS): **`17.4.0`** (Node `>= 22.12`; uses `rpc.Server`, NOT legacy `SorobanRpc`; requires `simulateTransaction` before `sendTransaction`, bounded polling, 7-decimal stroops)
- **Verified Live Reflector Testnet `SEP-40` Contract Addresses:**
  - **External CEX/DEX Crypto Feed:** `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`
  - **Fiat FX Feed:** `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`
  - **Stellar Mainnet DEX Mirror (Testnet):** `CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP`
- **Verified Secondary Oracle Endpoints:**
  - **RedStone:** Native `SEP-40` (`lastprice`, `price`, `prices`, `decimals`, `history_retention_period`)
  - **Chainlink Data Streams Testnet Verifier:** `CA7GVHWH4GRHE6GI7MHEKQZAOYO4GE7KRGSU3EOS3HYJRVLX3XEA4ONQ`
  - **Pyth:** Public Hermes REST (`latest` feeds for Risk Plane) + Soroban `verify_update` pull verification
- **`SEP-40` `PriceFeedTrait` Interface:**
  - `base() -> Asset`, `assets() -> Vec<Asset>`, `decimals() -> u32`, `resolution() -> u32`, `lastprice(asset: Asset) -> Option<PriceData>`, `price(asset: Asset, timestamp: u64) -> Option<PriceData>`, `prices(asset: Asset, records: u32) -> Option<Vec<PriceData>>` *(confirm exact `sep-40-oracle` crate version/types on Day 1 via Cargo before implementing)*.
- **Protocol 30 Features Used:**
  - `CAP-0088` millisecond close-time ledger freshness validation (`effective_ts <= ledger_ts`, zero unsafe timestamp flooring).
  - Automatic `extend_ttl` on instance + persistent asset storage entries inside state-mutating calls.
- **Corrected Assumptions Flagged:**
  1. Never assume a single Testnet USDC issuer works across DEX, Blend, and Etherfuse — always index assets explicitly by `(asset_code, issuer)` or `Asset::Other(Symbol)` / `Asset::Stellar(Address)`.
  2. Never floor upstream oracle timestamps without clamping `<= env.ledger().timestamp()`.
  3. Never use Supabase Free (7-day auto-pause risk) — use **Upstash Redis Free** + on-chain Soroban state.

---

## 3. Upgraded `$0` Production-Grade Vertical Slice Spec

### Title & Punchy One-Liner
**Tripbar** — *Drop-in `SEP-40` multi-oracle circuit breaker and live SDEX/RWA liquidity risk plane that snaps shut before a thin-book price spike drains your Stellar lending pool.*

### Sharp Beachhead Segment (`beachhead-segment`)
- **Primary Launch Segment:** Lending pool deployers, DAO risk stewards, and DeFi protocol engineers building on **Blend v2.1**, **DeFindex**, **Templar Precept**, and **Soroswap** who list tokenized RWAs (`USTRY`, `SAFO`, `SWEEP`, `JQQQ`) or thinner-liquidity stablecoins (`EURC`, `PYUSD`, `MGUSD`).
- **Burning Pain & Workaround Cost:** Single-oracle misconfiguration lost **$10.8M** in one transaction sequence on Feb 22, 2026; today's workaround is manual Discord monitoring, post-exploit multisig emergency pauses (too slow), and brittle hot-key cron scripts bumping Soroban oracle TTLs.
- **Winnability & Referral Wedge:** `0` lines of Blend pool code need to change — pool deployers point the pool's oracle parameter to a `TripbarOracle` `C...` address. Solving this for one Blend/DeFindex pool creates immediate word-of-mouth across the Stellar DeFi developer Discord.

### Scope Lock ("What's Built vs. What's Next")

#### In-Scope (1 Bulletproof Core User Loop End-to-End)
1. **Live Multi-Stream Risk Plane (Always-On Read Layer):**
   - Polls (15s Upstash-cached) live Stellar Mainnet & Testnet feeds: **Reflector (`SEP-40`)**, **Pyth Hermes**, and **RedStone** (where active) to compute live cross-source spreads (`bps`).
   - Queries **Horizon `/order_book`** to compute real-time **2%-depth manipulation cost (USD)** on SDEX and **Horizon `/assets`** to surface **`AUTH_CLAWBACK_ENABLED`**, **`AUTH_REVOCABLE`**, and **`AUTH_REQUIRED`** issuer flags on RWAs/stablecoins.
   - Queries **Soroban RPC `getLedgerEntries`** to display live **remaining TTL ledgers** on `TripbarOracle` and upstream oracle contracts.
2. **On-Chain `TripbarOracle` Contract (`soroban-sdk 30.0.0`, `SEP-40` Compliant):**
   - Aggregates `>= 2` registered `SEP-40` upstream feeds using trimmed median.
   - Validates strict freshness (`ts <= now` and `now - ts <= max_staleness`, zero unsafe timestamp flooring), cross-source spread (`spread_bps <= max_deviation_bps`), and stepwise velocity vs. last safe checkpoint (`delta_bps <= max_step_bps`).
   - **Permissionless `check_and_trip(asset)`:** Anyone (keeper, bot, or judge) can trigger on-chain verification; if a breach holds, the contract atomically latches `CircuitState::Tripped`, emits `CircuitTripped(asset, spread_bps, reason, ledger)`, and calls `extend_ttl` on its own instance and persistent storage.
   - **Configurable Per-Asset `FailMode`:** `FailMode::HaltReturnNone` (default — returns `None` from `lastprice` to abort malicious borrows cleanly) or `FailMode::ClampToLastSafeTWAP` (bounded safe price for liquidation continuity), plus guardian-gated `reset_circuit(asset)` that refuses to reset while upstream feeds are still diverging.
3. **On-Chain Proof Harness (`TripbarChaosFeed` + `TripbarBlendProbe`) + Interactive Replay UI + `tripbar` CLI:**
   - `TripbarChaosFeed` (explicitly badged Testnet simulator feed) paired alongside untouched live Testnet **Reflector** feed inside `TripbarOracle`.
   - `TripbarBlendProbe` tests `simulate_borrow(oracle_addr, asset, collateral_amount)` atomically on Testnet: Unprotected single oracle -> `BORROW_APPROVED (DRAINED)` vs. `TripbarOracle` -> `BORROW_BLOCKED (CIRCUIT_TRIPPED)`.
   - 1-command local runner (`pnpm demo`), deployed Vercel Hobby URL, and `proptest` Rust property suite covering zero/negative prices, future/stale timestamps, 100x spikes, TTL bumps, and fail-mode switches.

#### Explicitly Cut (Non-Goals for 15-Day Sprint)
- Custom lending protocol, AMM, or vault deposit UI
- User accounts, login walls, OAuth, or SaaS subscription billing
- Governance token, staking, or on-chain DAO voting
- Paid webhook, PagerDuty, or SMS alerting integrations
- Multi-chain EVM/Solana oracle monitoring
- Mainnet deployment with real user liquidity (Testnet execution + live Mainnet read-only telemetry only)

### System Architecture Diagram

```mermaid
flowchart TD
    subgraph STREAMS["1. Live Public Data Streams ($0)"]
        R_MAIN["Mainnet & Testnet Reflector (SEP-40)"]
        PYTH["Pyth Hermes REST & Soroban Pull"]
        HZ["Stellar Horizon (/order_book & /assets)"]
        SRPC["Soroban RPC (getLedgerEntries TTL)"]
    end

    subgraph EDGE["2. $0 Telemetry & Relayer Edge (Vercel Hobby)"]
        REDIS["Upstash Redis (15s Cache + 5/min IP Limit)"]
        API["Next.js Route Handlers (Read Risk + Sponsored Trip)"]
        RELAY["OZ Channels Testnet / 3-Account Channel Pool"]
    end

    subgraph CHAIN["3. Stellar Protocol 30 Testnet Contracts"]
        R_TEST["Live Testnet Reflector (CCYOZ... / CAVLP...)"]
        CHAOS["TripbarChaosFeed (Explicit Sandbox Simulator)"]
        ORACLE["TripbarOracle (SEP-40 Multi-Oracle + TTL Self-Heal)"]
        PROBE["TripbarBlendProbe (Borrow Halt Verifier)"]
    end

    subgraph UI["4. Judge & Operator Interfaces"]
        WEB["Live Risk Matrix & YieldBlox Exploit Replay UI"]
        CLI["tripbar CLI / 1-Command pnpm demo"]
    end

    R_MAIN --> REDIS
    PYTH --> REDIS
    HZ --> REDIS
    SRPC --> REDIS
    REDIS --> API
    API --> WEB
    WEB -->|"1-Click Replay (Zero Wallet)"| API
    API --> RELAY
    RELAY -->|"Sponsored check_and_trip()"| CHAOS
    RELAY --> ORACLE
    R_TEST -->|"Feed #1 (Untouched)"| ORACLE
    CHAOS -->|"Feed #2 (Sandbox Spike)"| ORACLE
    ORACLE -->|"lastprice() -> None or Clamped"| PROBE
    CLI --> ORACLE
    CLI --> PROBE
```

### Zero-Dummy Real Data & Compute Engine
1. **Engine A — Live Public Telemetry (0% Empty State):** Queries real Mainnet + Testnet Reflector `SEP-40`, Pyth Hermes, Horizon `/order_book` (SDEX 2% depth), Horizon `/assets` (clawback/revocable/auth flags), and Soroban RPC TTL ledgers on first load, cached 15s in Upstash Redis.
2. **Engine B — Real Testnet Bootstrap Script (`scripts/bootstrap-testnet.ts`):** Executes **12–15 genuine Stellar Testnet transactions** before submission (deploying `TripbarOracle`, `TripbarChaosFeed`, `TripbarBlendProbe`; registering feeds; executing 6 healthy median checkpoints, 3 live divergence trips, 2 Blend-probe borrow blocks, and 2 clean resets) and writes verified contract IDs + `stellar.expert/explorer/testnet/tx/...` links into `deployments/testnet.json`.

### 30-Second Real Judge Entry Flow
- **Step 1 (0–5s):** Judge opens the live URL (or runs `pnpm demo`) -> immediately sees the **live Stellar Oracle Spread Matrix** (Reflector vs. Pyth across XLM, USDC, EURC, BTC, ETH), live **SDEX 2%-depth manipulation cost**, **classic RWA issuer flags** (`AUTH_CLAWBACK_ENABLED` / `AUTH_REQUIRED`), **Soroban TTL remaining ledgers**, and 12+ verified Testnet tx links (0% empty state).
- **Step 2 (5–18s):** Judge clicks **"Replay Feb 2026 YieldBlox Exploit ($1.05 -> $100) on Testnet"** -> backend relays a real Testnet tx pushing a `100x` spike onto `TripbarChaosFeed` while untouched Testnet Reflector stays normal, then submits `TripbarOracle::check_and_trip()` via OZ Channels / channel pool (zero wallet, zero faucet).
- **Step 3 (18–30s):** Real Testnet tx settles -> UI renders live `CircuitTripped` Soroban event, bumped TTL ledger horizon, side-by-side `TripbarBlendProbe` comparison (**Unprotected Single Oracle: BORROW DRAINED** vs. **Tripbar SEP-40: `lastprice() -> None`, BORROW BLOCKED**), clickable **`stellar.expert/explorer/testnet/tx/...`** link, and 1-click copyable `SEP-40` Contract ID.

### `$0` Free-Tier Infrastructure Envelope & Key Isolation

| Layer | Provider | Free Tier Quota | 429 / Outage Mitigation | Security Boundary |
| :--- | :--- | :--- | :--- | :--- |
| **Web & API Routes** | Vercel Hobby | `$0` (100 GB bandwidth, serverless functions) | Stateless handlers; fast timeouts (`< 10s`) | Server-only `RELAYER_SECRET_KEY` / `OZ_CHANNELS_API_KEY` env vars |
| **Cache & Rate Limit** | Upstash Redis Free | `$0` (500k cmds/mo, zero 7-day auto-pause) | 15s `stale-while-revalidate` cache for Horizon/RPC + `5 trips/min/IP` rate limit | No secrets stored in Redis; public telemetry keys only |
| **Chain & RPC** | Stellar Testnet & Pubnet RPC + Horizon | `$0` public endpoints | Aggregated & cached through Upstash Redis; bounded polling retries | Read-only Mainnet; write operations Testnet-only |
| **Fee Sponsorship** | OpenZeppelin Channels Testnet (fallback: 3-account Friendbot pool) | `$0` Testnet sponsorship | Parallel channel accounts prevent sequence collisions; auto balance check | Secret keys excluded from Git via `.gitignore`; `.env.example` placeholders only |
| **State Persistence** | On-Chain Soroban State + `deployments/testnet.json` | `$0` (Testnet XLM via Friendbot) | `extend_ttl` called on every checkpoint/trip | Zero centralized DB required |

### Honest 1–10 Scorecard & Trade-Offs

| Criterion | Score | Candid Justification & Limitations |
| :--- | :---: | :--- |
| 1. Evidence-Backed Urgency | **9.0 / 10** | Directly prevents a repeat of Stellar's verified Feb 22, 2026 **$10.8M YieldBlox / Blend V2** exploit + resolves documented Soroban TTL & RWA flag blind spots. |
| 2. Core Loop Depth & Novelty | **8.5 / 10** | Goes decisively beyond single-oracle wrappers (`soroban-oracle-safety`) via multi-oracle `SEP-40` quorum + SDEX 2%-depth + RWA flags + self-healing TTL + Guardian-safe timestamps + Blend fail-mode probing. |
| 3. `$0` Real-Data Feasibility | **9.0 / 10** | 100% free public feeds + verified Testnet Reflector IDs + OZ Channels + Upstash Redis. |
| 4. 30s Judge Frictionlessness | **9.0 / 10** | Zero-click live telemetry on landing + 1-click sponsored Testnet trip + 1-command `pnpm demo`. |
| 5. Scope Realism (15 Days) | **8.5 / 10** | 1 core `SEP-40` contract + 2 focused harness contracts + 1 streamlined Risk Plane & Replay UI + CLI fits cleanly in 15 days. |
| 6. Post-Hackathon Viability | **9.0 / 10** | Zero-code-change `SEP-40` drop-in for Blend v2.1 / DeFindex pools with a strong Stellar Community Fund (SCF) audit-grant path. |

**Candid Limitations:**
- Soroban contracts cannot natively read classic SDEX order-book depth inside contract execution today; therefore **SDEX 2%-depth manipulation cost** and **classic RWA issuer flags** operate in the live off-chain Risk Plane (and off-chain advisory), while **on-chain circuit breaking** enforces multi-oracle quorum, staleness, and velocity bounds. This boundary is stated transparently in UI and `README.md`.
- Live Testnet breach replay uses an explicitly badged `TripbarChaosFeed` alongside untouched live Testnet Reflector because live market feeds cannot be arbitrarily manipulated by judges.

### 90-Second Demo & Pitch Sequence
- **0–15s (Problem):** On Feb 22, 2026, a single thin-book `USTRY` trade on SDEX spiked a single oracle 100x and drained **$10.8M** from YieldBlox on Blend. Existing single-oracle wrappers still miss cross-source divergence, thin SDEX liquidity, and RWA clawback/TTL traps.
- **15–60s (Live Real Loop):** Open `Tripbar` -> show live Mainnet/Testnet Reflector vs. Pyth spread + SDEX 2%-depth manipulation cost + RWA issuer flags + TTL gauges -> click **"Replay Feb 2026 YieldBlox Exploit on Testnet"** -> watch real Testnet tx call `TripbarOracle::check_and_trip()`, emit `CircuitTripped`, bump TTL automatically, and cause `TripbarBlendProbe` to block the borrow atomically.
- **60–90s (Verification & Roadmap):** Open the live **Stellar Expert Testnet tx proof**, show `cargo test` (`proptest` fuzz invariants passing), highlight the 1-line `SEP-40` drop-in Contract ID (`0` lines changed in Blend), and outline v2 (formal audit + SCF grant + Protocol 28 fleet-upgrade factory + signed SDEX depth attestations).

---

## 4. Upstream Brief / RFC Handoff Block (For `/document-project-maker` v3.0)

```markdown
# UPSTREAM BRIEF / RFC: TRIPBAR (STELLAR HACKS: FULL ORBIT)

- **Project Name:** `Tripbar` (`tripbar`) — Drop-in `SEP-40` Multi-Oracle Circuit Breaker & Live SDEX/RWA Liquidity Risk Plane for Stellar DeFi
- **Domain Archetype:** `WEB3_PROTOCOL` (Primary) + `FULLSTACK_PLATFORM` (Secondary — live telemetry plane & interactive Testnet proof sandbox)
- **Hackathon Context:** Stellar Hacks: Full Orbit (Dec 14–29, 2026 UTC, ~15 days, $10,000 open pool in XLM; Judging: Working Product 30% tie-breaker, Innovation 25%, Market Fit 25%, Code Quality 20%).
- **Target Core Loop & Non-Goals (Contract for `SYSTEM_ARCHITECTURE.md §1.2`):**
  - **Core Loop (End-to-End):**
    1. Live off-chain Risk Plane ingests Mainnet/Testnet Reflector `SEP-40` (`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`, `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`, `CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP`), Pyth Hermes REST, Horizon `/order_book` (SDEX 2%-depth cost) & `/assets` (`AUTH_CLAWBACK_ENABLED`, `AUTH_REVOCABLE`, `AUTH_REQUIRED`), and Soroban RPC `getLedgerEntries` (TTL remaining ledgers).
    2. Soroban Protocol 30 (`soroban-sdk 30.0.0`) workspace with 3 contracts:
       - `tripbar-oracle` (`TripbarOracle`): Strict `SEP-40` (`PriceFeedTrait`) drop-in aggregator computing trimmed median over `>= 2` registered `SEP-40` feeds, checking freshness (`CAP-0088`), cross-source spread (`max_deviation_bps`), and stepwise jump (`max_step_bps`), exposing permissionless `check_and_trip(asset)`, automatic `extend_ttl`, and per-asset `FailMode` (`HaltReturnNone` vs `ClampToLastSafeTWAP`).
       - `tripbar-chaos-feed` (`TripbarChaosFeed`): Explicitly badged Testnet simulator `SEP-40` feed enabling deterministic live spike replays alongside untouched Testnet Reflector.
       - `tripbar-blend-probe` (`TripbarBlendProbe`): Minimal Blend-compatible lending health probe proving atomic borrow acceptance on unprotected oracle vs. atomic borrow block on `TripbarOracle`.
    3. Next.js Risk Plane & 1-click YieldBlox Replay UI + `tripbar` CLI + `pnpm demo` single-command startup + `scripts/bootstrap-testnet.ts` executing 12–15 real Testnet txs (`deployments/testnet.json`).
  - **Explicitly Cut Non-Goals:** Custom lending/AMM UI, user auth/login, billing, governance tokens, paid webhook/SMS alerts, multi-chain EVM/Solana feeds, mainnet real-value deployment.
- **`$0` Free-Tier Constraints & Data Sources (Contract for `§1.4` & `§2`):**
  - Strictly `$0`: Vercel Hobby + Upstash Redis Free (15s `stale-while-revalidate` cache + `5 trips/min/IP` rate limit; NO Supabase Free) + Stellar Protocol 30 Testnet/Pubnet RPC & Horizon (`@stellar/stellar-sdk 17.4.0` `rpc.Server`, Node `>= 22.12`) + Pyth Hermes + OpenZeppelin Channels Testnet (with 3-account Friendbot channel-pool fallback).
  - Testnet asset fragmentation rule: never assume a single Testnet USDC issuer works across DEX, Blend, and Etherfuse; key assets explicitly by `(asset_code, issuer)` or `Asset::Other(Symbol)` / `Asset::Stellar(Address)`.
- **Zero-Mock & Security Invariants (Contract for `§1.5` & `§8.2`):**
  1. `0%` hardcoded prices, fake transaction hashes, or mocked borrow verdicts; every displayed tx/contract must resolve `200 OK` on `stellar.expert/explorer/testnet`.
  2. Strict `SEP-40` trait compatibility + Guardian-audit-hardened timestamp invariant (`effective_ts <= env.ledger().timestamp()`, zero unsafe timestamp flooring).
  3. Automatic `extend_ttl` self-healing on state writes + bounded reset (`reset_circuit` refuses while upstream spreads exceed threshold).
  4. Relayer keys isolated strictly in server env vars (`.env.example` placeholder-only; pre-commit secret guard) + Upstash per-IP rate limiter.
  5. Explicit UI/README distinction between untouched live Mainnet/Testnet feeds and the Testnet `TripbarChaosFeed` attack sandbox.
- **Recommended Project Skills (from `C:\Users\PC\.gemini\config\reference-skills\`):**
  1. `secure-workflow-guide`
  2. `strategy-red-team`
  3. `beachhead-segment`
  *(Note: Only promote external Stellar skills such as `stellar/stellar-dev-skill` after passing the Dual-Gate `skill-curator` + `SkillSpector` security audit.)*
- **Next Action:** Invoke `/document-project-maker` with this Section 4 brief to generate `SYSTEM_ARCHITECTURE.md` and `IMPLEMENTATION_SLICES.md` (do NOT use legacy Chief System Architect / Chief TPM prompts).
```
