"use client";

import { ArrowRight, ShieldWarning } from "@phosphor-icons/react";
import type { AssetRiskReport } from "@tripbar/shared/schemas";
import { useMemo, useState } from "react";

export interface RiskLiquidityChartProps {
  readonly assets: readonly AssetRiskReport[];
  readonly onSelectAssetPolicy: (assetId: string) => void;
  readonly onOpenAttackProof: () => void;
}

type ChartMode = "depth" | "spread";

const DANGER_DEPTH_USD = 1_000;
const MAX_DEPTH_LOG = Math.log10(250_000);
const SPREAD_LIMIT_BPS = 300;

function formatCompactUsd(val: number): string {
  if (val >= 1000) {
    return `$${(val / 1000).toFixed(val >= 10_000 ? 1 : 2)}k`;
  }
  return `$${Math.round(val).toLocaleString("en-US")}`;
}

export function RiskLiquidityChart({
  assets,
  onSelectAssetPolicy,
  onOpenAttackProof,
}: RiskLiquidityChartProps) {
  const [mode, setMode] = useState<ChartMode>("depth");

  const highestRiskAsset = useMemo(() => {
    const withDepth = assets.filter(
      (a): a is AssetRiskReport & { readonly sdexTwoPercentDepthUsd: number } =>
        a.sdexTwoPercentDepthUsd !== null && Number.isFinite(a.sdexTwoPercentDepthUsd),
    );
    if (withDepth.length === 0) {
      return assets[0] ?? null;
    }
    return withDepth.reduce((min, curr) =>
      curr.sdexTwoPercentDepthUsd < min.sdexTwoPercentDepthUsd ? curr : min,
    );
  }, [assets]);

  const protectedCount = useMemo(
    () =>
      assets.filter(
        (item) =>
          item.onChainProtected ?? (item.feedStatus !== "UNCONFIGURED" && item.isSandboxOnly),
      ).length,
    [assets],
  );

  const sortedAssets = useMemo(() => {
    const copy = [...assets];
    if (mode === "depth") {
      return copy.sort((a, b) => {
        const av = a.sdexTwoPercentDepthUsd ?? Number.POSITIVE_INFINITY;
        const bv = b.sdexTwoPercentDepthUsd ?? Number.POSITIVE_INFINITY;
        return av - bv;
      });
    }
    return copy.sort((a, b) => (b.spreadBps ?? -1) - (a.spreadBps ?? -1));
  }, [assets, mode]);

  const dangerLinePct = (Math.log10(DANGER_DEPTH_USD) / MAX_DEPTH_LOG) * 100;
  const heroFlags: string[] = [];
  if (highestRiskAsset?.issuerFlags.authClawbackEnabled) {
    heroFlags.push("CLAWBACK");
  }
  if (highestRiskAsset?.issuerFlags.authRevocable) {
    heroFlags.push("REVOCABLE");
  }

  return (
    <section aria-label="Live risk posture and liquidity chart" className="border-b-2 border-ink">
      <div className="container py-6 sm:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left: Wayfind Signage Figure Plate */}
          <div className="lg:col-span-5 bg-ink text-paper border-2 border-ink p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <div className="text-xs text-ink-muted flex items-center gap-1.5">
                <ShieldWarning
                  size={14}
                  weight="fill"
                  aria-hidden="true"
                  className="text-accent-2"
                />
                <span>Cheapest cost to skew price by 2%</span>
              </div>
              <div className="figure num text-5xl sm:text-6xl font-extrabold leading-none">
                {highestRiskAsset?.sdexTwoPercentDepthUsd !== null &&
                highestRiskAsset?.sdexTwoPercentDepthUsd !== undefined
                  ? formatCompactUsd(highestRiskAsset.sdexTwoPercentDepthUsd)
                  : "N/A"}
              </div>
              <div className="text-sm text-paper-2">
                <strong className="text-paper">{highestRiskAsset?.code ?? "No asset"}</strong>
                {heroFlags.length > 0 ? ` · ${heroFlags.join(" + ")}` : ""}
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">
                {highestRiskAsset?.sdexTwoPercentDepthUsd !== null &&
                highestRiskAsset?.sdexTwoPercentDepthUsd !== undefined
                  ? `Only ${formatCompactUsd(highestRiskAsset.sdexTwoPercentDepthUsd)} on Stellar DEX can bend ${highestRiskAsset.code}'s price by 2% if a vault trusts one feed.`
                  : "Awaiting live Stellar DEX orderbook depth for manipulation cost estimates."}
              </p>
            </div>

            <dl className="grid grid-cols-3 divide-x divide-ink-rule border-y border-ink-rule py-3 text-xs">
              <div className="pr-2.5">
                <dt className="text-ink-muted">Protected</dt>
                <dd className="num text-sm font-extrabold text-paper mt-0.5">
                  {String(protectedCount)} / {String(assets.length)}
                </dd>
              </div>
              <div className="px-2.5">
                <dt className="text-ink-muted">Max price gap</dt>
                <dd className="num text-sm font-extrabold text-paper mt-0.5">3% · 300 bps</dd>
              </div>
              <div className="pl-2.5">
                <dt className="text-ink-muted">Formal checks</dt>
                <dd className="num text-sm font-extrabold text-accent-2 mt-0.5">6,480</dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (highestRiskAsset) {
                    onSelectAssetPolicy(highestRiskAsset.id);
                  }
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 border-2 border-accent bg-accent px-4 text-sm font-extrabold text-accent-ink hover:bg-paper hover:text-ink hover:border-paper transition-colors duration-150"
              >
                <span>Configure safety rules</span>
                <ArrowRight size={15} weight="bold" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onOpenAttackProof}
                className="inline-flex min-h-[44px] items-center border-2 border-ink-rule bg-ink px-4 text-sm font-medium text-paper hover:border-accent-2 hover:text-accent-2 transition-colors duration-150"
              >
                Run live 100x proof
              </button>
            </div>
          </div>

          {/* Right: Interactive Risk Chart (SVG, tokenized, click any bar -> Policy Lab) */}
          <div className="lg:col-span-7 border-2 border-ink bg-paper-3 p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3">
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-ink">
                  {mode === "depth"
                    ? "Cost to manipulate price by 2% (log scale)"
                    : "Price gap between sources vs 3% (300 bps) limit"}
                </h2>
                <p className="text-xs text-muted mt-0.5">
                  Click any asset bar to stress-test its Tripbar policy.
                </p>
              </div>

              <div className="inline-flex border-2 border-ink bg-paper">
                <button
                  type="button"
                  aria-pressed={mode === "depth"}
                  onClick={() => setMode("depth")}
                  className={`min-h-[44px] px-3 text-xs font-extrabold transition-colors duration-150 ${
                    mode === "depth" ? "bg-ink text-paper" : "bg-paper text-ink hover:bg-paper-2"
                  }`}
                >
                  SDEX 2% depth
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "spread"}
                  onClick={() => setMode("spread")}
                  className={`min-h-[44px] px-3 text-xs font-extrabold transition-colors duration-150 ${
                    mode === "spread" ? "bg-ink text-paper" : "bg-paper text-ink hover:bg-paper-2"
                  }`}
                >
                  Spread bps
                </button>
              </div>
            </div>

            <div className="relative space-y-2.5 py-1">
              {/* Vertical threshold reference line */}
              <div
                aria-hidden="true"
                className="pointer-events-none hidden sm:block absolute top-0 bottom-6 border-l-2 border-dashed border-error z-10"
                style={{
                  left:
                    mode === "depth"
                      ? `calc(72px + (100% - 148px) * ${String(dangerLinePct / 100)})`
                      : "calc(72px + (100% - 148px) * 1)",
                }}
              >
                <span className="absolute -top-0.5 -translate-x-full pr-1.5 text-xs font-extrabold text-error whitespace-nowrap">
                  {mode === "depth" ? "$1k danger" : "300 bps trip"}
                </span>
              </div>

              {sortedAssets.map((asset) => {
                const depthVal = asset.sdexTwoPercentDepthUsd;
                const spreadVal = asset.spreadBps;
                const ratio =
                  mode === "depth"
                    ? depthVal !== null && depthVal > 0
                      ? Math.min(Math.max(Math.log10(depthVal) / MAX_DEPTH_LOG, 0.04), 1)
                      : 0
                    : spreadVal !== null
                      ? Math.min(Math.max(spreadVal / SPREAD_LIMIT_BPS, 0.025), 1)
                      : 0;

                const isDanger =
                  mode === "depth"
                    ? depthVal !== null && depthVal < DANGER_DEPTH_USD
                    : spreadVal !== null && spreadVal >= SPREAD_LIMIT_BPS;

                const readout =
                  mode === "depth"
                    ? depthVal !== null
                      ? formatCompactUsd(depthVal)
                      : "N/A"
                    : spreadVal !== null
                      ? `${String(spreadVal)} bps`
                      : "1 leg";

                return (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => onSelectAssetPolicy(asset.id)}
                    className="w-full min-h-[44px] grid grid-cols-[64px_1fr_68px] items-center gap-2 text-left hover:bg-paper-2 px-1 transition-colors duration-150"
                  >
                    <span className="text-xs font-extrabold text-ink">{asset.code}</span>
                    <span className="relative h-5 w-full bg-paper-2 overflow-hidden flex items-center">
                      {ratio > 0 ? (
                        <span
                          className={`h-full w-full origin-left transition-transform duration-300 ${
                            isDanger ? "bg-error" : mode === "depth" ? "bg-ink" : "bg-accent"
                          }`}
                          style={{ transform: `scaleX(${String(ratio)})` }}
                        />
                      ) : (
                        <span className="text-xs text-muted px-2">
                          {mode === "depth" ? "No SDEX quote" : "Single price leg"}
                        </span>
                      )}
                    </span>
                    <span
                      className={`num text-xs text-right font-extrabold whitespace-nowrap ${
                        isDanger ? "text-error" : "text-ink-2"
                      }`}
                    >
                      {readout}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted border-t border-rule pt-2.5">
              <span>
                {mode === "depth"
                  ? "Red bars cost under $1,000 to skew: prime targets for oracle hacks."
                  : "Live price gap compared against the 3% (300 bps) circuit breaker limit."}
              </span>
              <span className="num text-ink-2">{String(assets.length)} tracked assets</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
