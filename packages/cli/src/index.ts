#!/usr/bin/env node
import { existsSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { type EnvRecord, loadPublicConfig } from "@tripbar/shared/config";
import {
  type ReplayScenario,
  readDeploymentsManifest,
  type TelemetryResponse,
  TelemetryResponseSchema,
} from "@tripbar/shared/schemas";
import { evaluateAssetGuard, findTrackedAsset } from "@tripbar/stellar-client/guard";
import { runKeeperCycle } from "@tripbar/stellar-client/keeper";
import { executeSponsoredReplay } from "@tripbar/stellar-client/relayer";
import { getTelemetrySnapshot } from "@tripbar/stellar-client/risk";
import { simulateProbeComparison } from "@tripbar/stellar-client/tx-builder";

const USAGE_TEXT = [
  "Tripbar CLI — Stellar SEP-40 Multi-Oracle Circuit Breaker & Liquidity Risk Plane",
  "",
  "Usage:",
  "  tripbar status [--json]                                         Show live Risk Matrix, RWA flags & TTL health",
  "  tripbar guard <asset> [--json]                                  Evaluate machine-readable SAFE/CAUTION/HALT verdict",
  "  tripbar watch [--interval <secs>] [--once] [--webhook <url>] [--execute] [--json]  Run active keeper & TTL watch loop",
  "  tripbar probe <assetId> [--json]                                Run read-only TripbarBlendProbe comparison",
  "  tripbar replay --scenario yieldblox|stale|reset [--asset <id>] [--json]  Execute atomic Testnet replay/reset",
  "  tripbar --help                                                  Show this help message",
].join("\n");

function maybeLoadEnvFile(cwd: string): void {
  const candidates = [resolve(cwd, ".env.local"), resolve(cwd, "../../.env.local")];
  for (const envLocal of candidates) {
    if (existsSync(envLocal) && typeof process.loadEnvFile === "function") {
      process.loadEnvFile(envLocal);
      return;
    }
  }
}

function resolveManifestPath(cwd: string): string {
  const direct = resolve(cwd, "deployments/testnet.json");
  if (existsSync(direct)) {
    return direct;
  }
  const repoRoot = resolve(cwd, "../../deployments/testnet.json");
  if (existsSync(repoRoot)) {
    return repoRoot;
  }
  return direct;
}

function parseScenarioFlag(raw: string | undefined): ReplayScenario | null {
  if (!raw) return null;
  switch (raw.trim().toLowerCase()) {
    case "yieldblox":
    case "yield_blox_100x":
      return "YIELD_BLOX_100X";
    case "stale":
    case "stale_feed":
      return "STALE_FEED";
    case "reset":
      return "RESET";
    default:
      return null;
  }
}

function resolveProbeAssetSymbol(assetId: string): "EURC" | "XLM" | null {
  const upper = assetId.trim().toUpperCase();
  if (upper === "EURC" || upper.startsWith("EURC:")) return "EURC";
  if (upper === "XLM" || upper.startsWith("XLM:")) return "XLM";
  return null;
}

function formatUsdCell(usd: number | null): string {
  if (usd === null) return "—";
  if (usd >= 1000) return `$${usd.toFixed(2)}`;
  return `$${usd.toFixed(4)}`;
}

function formatStatusTable(snapshot: TelemetryResponse): string {
  const lines: string[] = [
    `=== TRIPBAR LIVE RISK MATRIX (Testnet Ledger #${String(snapshot.latestTestnetLedger)} | Cache: ${snapshot.cacheStatus} | Degraded: ${String(snapshot.degraded)}) ===`,
    "Asset               Reflector     RedStone      Spread(bps)  SDEX 2% Depth   RWA Flags             TTL(ledgers)  Circuit",
    "------------------  ------------  ------------  -----------  -------------   --------------------  ------------  ----------------",
  ];

  for (const row of snapshot.assets) {
    const flags: string[] = [];
    if (row.issuerFlags.authClawbackEnabled) flags.push("CLAWBACK");
    if (row.issuerFlags.authRevocable) flags.push("REVOCABLE");
    if (row.issuerFlags.authRequired) flags.push("AUTH_REQ");
    const flagStr = flags.length > 0 ? flags.join(",") : "NONE";

    const circuitStr = row.circuitTripped ? `TRIPPED(${row.tripReason})` : "ARMED";
    const spreadStr = row.spreadBps !== null ? String(row.spreadBps) : "—";
    const depthStr =
      row.sdexTwoPercentDepthUsd !== null ? `$${Math.round(row.sdexTwoPercentDepthUsd)}` : "—";
    const ttlStr = row.oracleTtlLedgers !== null ? String(row.oracleTtlLedgers) : "—";

    lines.push(
      [
        row.id.slice(0, 18).padEnd(18),
        formatUsdCell(row.reflectorUsd).padEnd(12),
        formatUsdCell(row.redstoneUsd ?? null).padEnd(12),
        spreadStr.padEnd(11),
        depthStr.padEnd(13),
        flagStr.slice(0, 20).padEnd(20),
        ttlStr.padEnd(12),
        circuitStr,
      ].join("  "),
    );
  }

  lines.push(
    `Snapshot SHA-256: ${snapshot.snapshotHash} | Verified Testnet Proofs: ${String(snapshot.bootstrapProofs.length)}`,
  );
  return lines.join("\n");
}

function findFlagValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

export async function runCli(
  argv: readonly string[],
  opts?: {
    readonly stdout?: (line: string) => void;
    readonly stderr?: (line: string) => void;
    readonly env?: EnvRecord;
    readonly cwd?: string;
  },
): Promise<number> {
  const out = opts?.stdout ?? ((line: string) => console.log(line));
  const err = opts?.stderr ?? ((line: string) => console.error(line));
  const cwd = opts?.cwd ?? process.cwd();

  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    out(USAGE_TEXT);
    return 0;
  }

  const command = argv[0];
  const rest = argv.slice(1);
  const asJson = rest.includes("--json");
  const manifestPath = resolveManifestPath(cwd);

  if (!opts?.env) {
    maybeLoadEnvFile(cwd);
  }
  const env = opts?.env ?? process.env;

  if (command === "status") {
    const snapshot = TelemetryResponseSchema.parse(
      await getTelemetrySnapshot({
        env,
        manifestPath,
      }),
    );
    if (asJson) {
      out(JSON.stringify(snapshot, null, 2));
    } else {
      out(formatStatusTable(snapshot));
    }
    return 0;
  }

  if (command === "guard") {
    const assetArg = rest.find((arg) => !arg.startsWith("-"));
    if (!assetArg) {
      err("Missing <asset> argument for `tripbar guard`.\n");
      err(USAGE_TEXT);
      return 1;
    }
    const publicCfg = loadPublicConfig(env);
    const manifest = readDeploymentsManifest(manifestPath);
    const oracleId =
      publicCfg.tripbarContracts.oracleId ?? manifest?.contracts.tripbarOracle ?? null;
    const snapshot = await getTelemetrySnapshot({ env, manifestPath });
    const matched = findTrackedAsset(snapshot.assets, assetArg);
    if (!matched) {
      err(
        `Asset "${assetArg}" is not tracked. Supported: ${snapshot.assets.map((a) => a.code).join(", ")}`,
      );
      return 1;
    }
    const verdict = evaluateAssetGuard(matched, {
      oracleId,
      snapshotHash: snapshot.snapshotHash,
      evaluatedAt: snapshot.generatedAt,
    });
    if (asJson) {
      out(JSON.stringify(verdict, null, 2));
    } else {
      out(
        [
          `=== TRIPBAR GUARD VERDICT (${verdict.symbol}) ===`,
          `  Verdict:       ${verdict.verdict}`,
          `  Recommended:   ${verdict.recommendedFailMode} (max ${String(verdict.recommendedMaxDeviationBps)} bps)`,
          `  Price / Ref:   ${formatUsdCell(verdict.priceUsd)} / ${formatUsdCell(verdict.referencePriceUsd)} (${verdict.referenceSource ?? "none"})`,
          `  SDEX 2% Cost:  ${verdict.manipulationCost2PctUsd !== null ? `$${Math.round(verdict.manipulationCost2PctUsd)}` : "N/A"}`,
          `  On-Chain:      protected=${String(verdict.onChainProtected)} tripped=${String(verdict.onChainCircuitTripped)}`,
          ...verdict.reasons.map((r) => `  - ${r}`),
        ].join("\n"),
      );
    }
    return 0;
  }

  if (command === "watch") {
    const runOnce = rest.includes("--once");
    const executeOnChain = rest.includes("--execute");
    const webhookUrl = findFlagValue(rest, "--webhook") ?? null;
    const rawInterval = Number(findFlagValue(rest, "--interval") ?? "60");
    const intervalSecs =
      Number.isFinite(rawInterval) && rawInterval >= 10 ? Math.floor(rawInterval) : 60;

    let stopRequested = false;
    const onStop = () => {
      stopRequested = true;
    };
    process.on("SIGINT", onStop);
    process.on("SIGTERM", onStop);

    try {
      do {
        const report = await runKeeperCycle({
          env,
          manifestPath,
          webhookUrl,
          executeOnChain,
        });
        if (asJson) {
          out(JSON.stringify(report, null, 2));
        } else {
          out(
            [
              `[Tripbar Keeper] Ledger #${String(report.latestTestnetLedger)} | Assets: ${String(report.evaluatedAssets)} | Alerts: ${String(report.alerts.length)} | OnChain: ${String(report.onChainActions.length)} | Webhook: ${report.webhook.attempted ? (report.webhook.ok ? "OK" : `ERR(${report.webhook.error ?? "unknown"})`) : "off"}`,
              ...report.alerts.map((a) => `  [${a.severity}] ${a.symbol}: ${a.summary}`),
              ...report.onChainActions.map(
                (a) => `  [TX ${a.status}] ${a.symbol}: ${a.txHash ?? a.reason}`,
              ),
            ].join("\n"),
          );
        }
        if (runOnce || stopRequested) {
          break;
        }
        await new Promise((resolveSleep) => setTimeout(resolveSleep, intervalSecs * 1000));
      } while (!stopRequested);
    } finally {
      process.off("SIGINT", onStop);
      process.off("SIGTERM", onStop);
    }
    return 0;
  }

  if (command === "probe") {
    const assetArg = rest.find((arg) => !arg.startsWith("-"));
    if (!assetArg) {
      err("Missing <assetId> argument for `tripbar probe`.\n");
      err(USAGE_TEXT);
      return 1;
    }
    const assetSymbol = resolveProbeAssetSymbol(assetArg);
    if (!assetSymbol) {
      err(`Unsupported probe asset "${assetArg}"; expected EURC:TESTNET_FX or XLM:native.\n`);
      err(USAGE_TEXT);
      return 1;
    }

    const publicCfg = loadPublicConfig(env);
    const manifest = readDeploymentsManifest(manifestPath);
    const oracleId =
      publicCfg.tripbarContracts.oracleId ?? manifest?.contracts.tripbarOracle ?? null;
    const chaosId =
      publicCfg.tripbarContracts.chaosFeedId ?? manifest?.contracts.tripbarChaosFeed ?? null;
    const probeId =
      publicCfg.tripbarContracts.blendProbeId ?? manifest?.contracts.tripbarBlendProbe ?? null;

    if (!oracleId || !chaosId || !probeId) {
      err("Missing deployed Tripbar Testnet contract IDs. Run `pnpm bootstrap:testnet` first.");
      return 1;
    }

    const collateral = assetSymbol === "EURC" ? 10_000_000_000n : 100_000_000_000n;
    const borrow = assetSymbol === "EURC" ? 500_000_000_000n : 50_000_000_000n;

    const comparison = await simulateProbeComparison({
      rpcUrl: publicCfg.urls.testnetRpc,
      blendProbeId: probeId,
      unprotectedOracleId: chaosId,
      tripbarOracleId: oracleId,
      assetSymbol,
      collateralAmount: collateral,
      borrowUsd1e7: borrow,
    });

    if (asJson) {
      out(JSON.stringify({ assetId: assetArg, ...comparison }, null, 2));
    } else {
      out(
        [
          `=== TripbarBlendProbe Comparison (${assetArg}) ===`,
          `  Unprotected ChaosFeed: approved=${String(comparison.unprotected.approved)} (reason=${comparison.unprotected.rejectReason})`,
          `  Tripbar SEP-40 Oracle: approved=${String(comparison.tripbar.approved)} (reason=${comparison.tripbar.rejectReason})`,
          `  Observed Spread:       ${String(comparison.spreadBps)} bps`,
        ].join("\n"),
      );
    }
    return 0;
  }

  if (command === "replay") {
    const rawScenario = findFlagValue(rest, "--scenario");
    const scenario = parseScenarioFlag(rawScenario);
    if (!scenario) {
      err(
        `Invalid or missing --scenario "${rawScenario ?? ""}"; expected yieldblox, stale, or reset.\n`,
      );
      err(USAGE_TEXT);
      return 1;
    }
    const assetId = findFlagValue(rest, "--asset") ?? "EURC:TESTNET_FX";
    const result = await executeSponsoredReplay({
      scenario,
      assetId,
      env,
      mode: "cli",
      manifestPath,
    });

    if (asJson) {
      out(JSON.stringify(result, null, 2));
    } else {
      out(
        [
          `=== Tripbar Testnet Replay (${result.scenario} / ${result.assetId}) ===`,
          `  Tx Hash:          ${result.txHash}`,
          `  Explorer URL:     ${result.explorerUrl}`,
          `  Circuit Tripped:  ${String(result.circuitTripped)} (spread=${String(result.observedSpreadBps)} bps)`,
          `  Unprotected Pool: ${result.unprotectedBorrowOutcome}`,
          `  Tripbar SEP-40:   ${result.tripbarBorrowOutcome}`,
          `  Oracle TTL After: ${String(result.ttlLedgersAfter)} ledgers`,
        ].join("\n"),
      );
    }
    return 0;
  }

  err(`Unknown command "${String(command)}".\n`);
  err(USAGE_TEXT);
  return 1;
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  existsSync(process.argv[1]) &&
  pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`tripbar CLI error: ${msg}`);
      process.exitCode = 1;
    });
}
