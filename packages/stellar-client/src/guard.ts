import type { AssetRiskReport, FailMode } from "@tripbar/shared/schemas";
import { z } from "zod";

export const GuardVerdictLevelSchema = z.enum(["SAFE", "CAUTION", "HALT"]);
export type GuardVerdictLevel = z.infer<typeof GuardVerdictLevelSchema>;

export const GuardVerdictSchema = z.object({
  assetId: z.string().min(1),
  symbol: z.string().min(1),
  verdict: GuardVerdictLevelSchema,
  reasons: z.array(z.string()),
  recommendedFailMode: z.enum(["HaltReturnNone", "ClampToLastSafeTWAP"]),
  recommendedMaxDeviationBps: z.number().int().positive(),
  priceUsd: z.number().finite().nonnegative().nullable(),
  referencePriceUsd: z.number().finite().nonnegative().nullable(),
  referenceSource: z.string().nullable(),
  spreadBps: z.number().int().nonnegative().nullable(),
  manipulationCost2PctUsd: z.number().finite().nonnegative().nullable(),
  onChainProtected: z.boolean(),
  onChainCircuitTripped: z.boolean(),
  onChainTripReason: z.string(),
  oracleTtlLedgers: z.number().int().nonnegative().nullable(),
  sep40OracleContractId: z.string().nullable(),
  snapshotHash: z.string().min(1),
  evaluatedAt: z.string().datetime(),
});

export type GuardVerdict = z.infer<typeof GuardVerdictSchema>;

const SPREAD_HALT_BPS = 300;
const DEPTH_CAUTION_USD = 1_000;
const LOW_TTL_CAUTION_LEDGERS = 50_000;

const STABLE_OR_RWA_SYMBOLS = new Set(["USDC", "EURC", "USTRY", "USDT", "USDT0", "PYUSD", "SAFO"]);

export function findTrackedAsset(
  assets: readonly AssetRiskReport[],
  rawQuery: string,
): AssetRiskReport | null {
  const query = decodeURIComponent(rawQuery).trim();
  if (query.length === 0) {
    return null;
  }
  const upper = query.toUpperCase();
  const exactId = assets.find((item) => item.id.toUpperCase() === upper);
  if (exactId) {
    return exactId;
  }
  return assets.find((item) => item.code.toUpperCase() === upper) ?? null;
}

/**
 * Pure machine-readable risk verdict evaluator for AI trading agents, treasury bots,
 * and DeFi lending routers consuming Tripbar telemetry prior to swaps or borrows.
 */
export function evaluateAssetGuard(
  asset: AssetRiskReport,
  ctx: {
    readonly oracleId: string | null;
    readonly snapshotHash: string;
    readonly evaluatedAt: string;
  },
): GuardVerdict {
  const reasons: string[] = [];
  let level: GuardVerdictLevel = "SAFE";

  const escalate = (next: GuardVerdictLevel) => {
    if (next === "HALT") {
      level = "HALT";
    } else if (next === "CAUTION" && level === "SAFE") {
      level = "CAUTION";
    }
  };

  if (asset.circuitTripped) {
    escalate("HALT");
    reasons.push(`On-chain circuit breaker is TRIPPED (${asset.tripReason}).`);
  }
  if (asset.spreadBps !== null && asset.spreadBps > SPREAD_HALT_BPS) {
    escalate("HALT");
    reasons.push(
      `Cross-source spread ${String(asset.spreadBps)} bps exceeds ${String(SPREAD_HALT_BPS)} bps limit.`,
    );
  }
  if (asset.feedStatus === "DEGRADED") {
    escalate("HALT");
    reasons.push("Primary oracle feed status is DEGRADED.");
  }

  if (asset.sdexTwoPercentDepthUsd !== null && asset.sdexTwoPercentDepthUsd < DEPTH_CAUTION_USD) {
    escalate("CAUTION");
    reasons.push(
      `Thin SDEX 2% manipulation cost ($${Math.round(asset.sdexTwoPercentDepthUsd).toLocaleString("en-US")} < $1,000).`,
    );
  }
  if (asset.feedStatus === "UNCONFIGURED") {
    escalate("CAUTION");
    reasons.push("No live secondary SEP-40 price feed bound on-chain.");
  }
  if (asset.issuerFlags.authClawbackEnabled) {
    escalate("CAUTION");
    reasons.push("Asset issuer enables AUTH_CLAWBACK_ENABLED.");
  }
  if (asset.oracleTtlLedgers !== null && asset.oracleTtlLedgers < LOW_TTL_CAUTION_LEDGERS) {
    escalate("CAUTION");
    reasons.push(
      `Oracle contract TTL is low (${asset.oracleTtlLedgers.toLocaleString("en-US")} ledgers remaining).`,
    );
  }

  if (reasons.length === 0) {
    reasons.push("All active quorum, freshness, depth, and TTL checks are healthy.");
  }

  const thinOrClawback =
    (asset.sdexTwoPercentDepthUsd !== null && asset.sdexTwoPercentDepthUsd < DEPTH_CAUTION_USD) ||
    asset.issuerFlags.authClawbackEnabled ||
    asset.feedStatus === "UNCONFIGURED";

  const recommendedFailMode: FailMode = thinOrClawback ? "HaltReturnNone" : "ClampToLastSafeTWAP";
  const recommendedMaxDeviationBps = STABLE_OR_RWA_SYMBOLS.has(asset.code.toUpperCase())
    ? 150
    : 300;

  const referencePriceUsd =
    asset.pythUsd ?? asset.secondaryReflectorUsd ?? asset.marketSpotUsd ?? null;

  const referenceSource =
    asset.pythUsd !== null
      ? "Pyth Hermes"
      : asset.secondaryReflectorUsd !== undefined && asset.secondaryReflectorUsd !== null
        ? (asset.secondarySourceLabel ?? "Reflector Cross-Network")
        : asset.marketSpotUsd !== undefined && asset.marketSpotUsd !== null
          ? (asset.marketSpotSourceLabel ?? "Public Spot")
          : null;

  const onChainProtected =
    typeof asset.onChainProtected === "boolean"
      ? asset.onChainProtected
      : asset.feedStatus !== "UNCONFIGURED" && asset.isSandboxOnly;

  return GuardVerdictSchema.parse({
    assetId: asset.id,
    symbol: asset.code,
    verdict: level,
    reasons,
    recommendedFailMode,
    recommendedMaxDeviationBps,
    priceUsd: asset.reflectorUsd,
    referencePriceUsd,
    referenceSource,
    spreadBps: asset.spreadBps,
    manipulationCost2PctUsd: asset.sdexTwoPercentDepthUsd,
    onChainProtected,
    onChainCircuitTripped: asset.circuitTripped,
    onChainTripReason: asset.tripReason,
    oracleTtlLedgers: asset.oracleTtlLedgers,
    sep40OracleContractId: ctx.oracleId,
    snapshotHash: ctx.snapshotHash,
    evaluatedAt: ctx.evaluatedAt,
  });
}
