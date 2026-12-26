"use client";

import { ArrowRight, Check, Copy, ShieldCheck, ShieldWarning } from "@phosphor-icons/react";
import type { AssetRiskReport, FailMode } from "@tripbar/shared/schemas";
import { useEffect, useMemo, useRef, useState } from "react";
import { PolicyDeployAndGuardPanel } from "./PolicyDeployAndGuardPanel";

export interface PolicyStressLabProps {
  readonly assets: readonly AssetRiskReport[];
  readonly initialAssetId?: string;
  readonly oracleId: string | null;
  readonly onOpenAttackProof: () => void;
}

function formatUsdCompact(val: number): string {
  if (val >= 1_000_000) {
    return `$${(val / 1_000_000).toFixed(2)}M`;
  }
  if (val >= 1_000) {
    return `$${(val / 1_000).toFixed(1)}k`;
  }
  if (val >= 100) {
    return `$${val.toFixed(0)}`;
  }
  return `$${val.toFixed(4)}`;
}

/**
 * Mirrors TripbarOracle on-chain breach checks (midpoint spread_bps, staleness,
 * and per-asset FailMode) so protocol stewards can tune real parameters at 0ms.
 */
function simulatePolicy(params: {
  readonly basePrice: number;
  readonly shockMultiplier: number;
  readonly maxDeviationBps: number;
  readonly feedAgeSecs: number;
  readonly maxStalenessSecs: number;
  readonly maxClampAgeSecs: number;
  readonly failMode: FailMode;
  readonly exposureUsd: number;
}) {
  const shockedPrice = params.basePrice * params.shockMultiplier;
  const midpoint = (shockedPrice + params.basePrice) / 2;
  const spreadBps =
    midpoint > 0 ? Math.ceil((Math.abs(shockedPrice - params.basePrice) * 10_000) / midpoint) : 0;

  const isStale = params.feedAgeSecs > params.maxStalenessSecs;
  const isSpreadBreach = spreadBps > params.maxDeviationBps;
  const tripped = isStale || isSpreadBreach;
  const tripReason = isSpreadBreach ? "CrossSourceSpread" : isStale ? "StaleOrFutureFeed" : "None";

  const clampExpired = params.feedAgeSecs > params.maxClampAgeSecs;
  const protectedOutput = !tripped
    ? midpoint
    : params.failMode === "HaltReturnNone" || clampExpired
      ? null
      : params.basePrice;

  const badDebtPrevented =
    tripped && params.shockMultiplier > 1
      ? params.exposureUsd * (1 - 1 / params.shockMultiplier)
      : 0;

  return {
    shockedPrice,
    midpoint,
    spreadBps,
    tripped,
    tripReason,
    clampExpired,
    protectedOutput,
    badDebtPrevented,
  };
}

export function PolicyStressLab({
  assets,
  initialAssetId,
  oracleId,
  onOpenAttackProof,
}: PolicyStressLabProps) {
  const [selectedAssetId, setSelectedAssetId] = useState<string>(
    initialAssetId ?? assets[0]?.id ?? "EURC:TESTNET_FX",
  );
  const [maxDeviationBps, setMaxDeviationBps] = useState<number>(300);
  const [shockMultiplier, setShockMultiplier] = useState<number>(100);
  const [feedAgeSecs, setFeedAgeSecs] = useState<number>(45);
  const [exposureMillions, setExposureMillions] = useState<number>(10.8);
  const [failMode, setFailMode] = useState<FailMode>("HaltReturnNone");
  const [copiedSnippet, setCopiedSnippet] = useState<boolean>(false);
  const [userDeployedOracleId, setUserDeployedOracleId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (initialAssetId) {
      setSelectedAssetId(initialAssetId);
    }
  }, [initialAssetId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const selectedAsset = useMemo(
    () => assets.find((item) => item.id === selectedAssetId) ?? assets[0] ?? null,
    [assets, selectedAssetId],
  );

  const basePrice = selectedAsset?.reflectorUsd ?? selectedAsset?.redstoneUsd ?? 1.05;
  const maxStalenessSecs = 600;
  const maxClampAgeSecs = 900;

  const sim = useMemo(
    () =>
      simulatePolicy({
        basePrice,
        shockMultiplier,
        maxDeviationBps,
        feedAgeSecs,
        maxStalenessSecs,
        maxClampAgeSecs,
        failMode,
        exposureUsd: exposureMillions * 1_000_000,
      }),
    [basePrice, shockMultiplier, maxDeviationBps, feedAgeSecs, failMode, exposureMillions],
  );

  const assetCode = selectedAsset?.code ?? "EURC";
  const contractRef = userDeployedOracleId ?? oracleId ?? "TRIPBAR_ORACLE_ID";
  const configSnippet = [
    `# Register ${assetCode} policy on TripbarOracle`,
    `stellar contract invoke --id ${contractRef} --network testnet -- \\`,
    `  register_asset --asset '${assetCode}' --max_deviation_bps ${String(maxDeviationBps)} \\`,
    `  --max_staleness_secs ${String(maxStalenessSecs)} --fail_mode ${failMode}`,
    ``,
    `// Blend / Soroban drop-in read (0 pool lines changed)`,
    `let price = PriceFeedClient::new(&env, &"${contractRef}").lastprice(&asset);`,
  ].join("\n");

  async function handleCopySnippet() {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(configSnippet);
      setCopiedSnippet(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedSnippet(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      setCopiedSnippet(false);
    }
  }

  // Build SVG path points across 10 ledgers (spike hits at ledger index 5)
  const chartW = 560;
  const chartH = 148;
  const padX = 16;
  const padY = 18;
  const maxChartPrice = Math.max(sim.shockedPrice, basePrice * 1.35);

  const toY = (price: number) =>
    chartH -
    padY -
    ((price - basePrice * 0.85) / (maxChartPrice - basePrice * 0.85)) * (chartH - padY * 2);
  const toX = (idx: number) => padX + (idx / 9) * (chartW - padX * 2);

  const spotPoints = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((idx) => {
    const val = idx < 5 ? basePrice : sim.shockedPrice;
    return `${toX(idx).toFixed(1)},${Math.max(padY, Math.min(chartH - padY, toY(val))).toFixed(1)}`;
  });

  const tripbarPoints = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((idx) => {
    const val = idx < 5 ? basePrice : (sim.protectedOutput ?? basePrice);
    return `${toX(idx).toFixed(1)},${Math.max(padY, Math.min(chartH - padY, toY(val))).toFixed(1)}`;
  });

  return (
    <section
      id="policy-lab"
      aria-labelledby="policy-lab-heading"
      className="container py-6 sm:py-8 space-y-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-ink pb-4">
        <div>
          <h2 id="policy-lab-heading" className="text-xl sm:text-2xl font-extrabold text-ink">
            Policy and stress lab
          </h2>
          <p className="text-sm text-muted mt-1">
            Simulate oracle thresholds, shock multipliers, and FailModes locally. Generates ready
            Soroban config.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAttackProof}
          className="inline-flex min-h-[44px] items-center gap-1.5 border-2 border-ink bg-paper-3 px-3.5 text-sm font-extrabold text-ink hover:bg-ink hover:text-paper transition-colors duration-150"
        >
          <span>Verify live on Testnet</span>
          <ArrowRight size={15} weight="bold" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Policy Parameters */}
        <div className="lg:col-span-5 border-2 border-ink bg-paper-3 p-5 sm:p-6 space-y-5">
          <div className="space-y-2">
            <span className="block text-xs font-extrabold text-ink">Target asset</span>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {assets.map((asset) => {
                const active = selectedAsset?.id === asset.id;
                return (
                  <button
                    key={asset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedAssetId(asset.id)}
                    className={`min-h-[44px] border text-xs font-extrabold transition-colors duration-150 ${
                      active
                        ? "border-ink bg-ink text-paper"
                        : "border-rule bg-paper text-ink hover:border-ink"
                    }`}
                  >
                    {asset.code}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="policy-max-spread" className="font-extrabold text-ink">
                  Max allowed price gap
                </label>
                <span className="num font-extrabold text-accent">
                  {(maxDeviationBps / 100).toFixed(2)}% ({String(maxDeviationBps)} bps)
                </span>
              </div>
              <input
                id="policy-max-spread"
                type="range"
                min={50}
                max={1000}
                step={25}
                value={maxDeviationBps}
                onChange={(e) => setMaxDeviationBps(Number(e.target.value))}
                className="w-full min-h-[44px] accent-[var(--color-accent)] cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="policy-shock" className="font-extrabold text-ink">
                  Simulated spot shock
                </label>
                <span className="num font-extrabold text-error">
                  {String(shockMultiplier)}x ({formatUsdCompact(basePrice)} -&gt;{" "}
                  {formatUsdCompact(sim.shockedPrice)})
                </span>
              </div>
              <input
                id="policy-shock"
                type="range"
                min={1}
                max={100}
                step={1}
                value={shockMultiplier}
                onChange={(e) => setShockMultiplier(Number(e.target.value))}
                className="w-full min-h-[44px] accent-[var(--color-error)] cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="policy-staleness" className="font-extrabold text-ink">
                  Oracle data age (limit 10m / 600s)
                </label>
                <span
                  className={`num font-extrabold ${
                    feedAgeSecs > maxStalenessSecs ? "text-error" : "text-ink-2"
                  }`}
                >
                  {String(feedAgeSecs)}s
                </span>
              </div>
              <input
                id="policy-staleness"
                type="range"
                min={0}
                max={1200}
                step={15}
                value={feedAgeSecs}
                onChange={(e) => setFeedAgeSecs(Number(e.target.value))}
                className="w-full min-h-[44px] accent-[var(--color-ink)] cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="policy-exposure" className="font-extrabold text-ink">
                  Vault funds at risk
                </label>
                <span className="num font-extrabold text-ink">${exposureMillions.toFixed(1)}M</span>
              </div>
              <input
                id="policy-exposure"
                type="range"
                min={0.5}
                max={20}
                step={0.1}
                value={exposureMillions}
                onChange={(e) => setExposureMillions(Number(e.target.value))}
                className="w-full min-h-[44px] accent-[var(--color-ink)] cursor-pointer"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-rule">
            <span className="block text-xs font-extrabold text-ink">
              What happens when an attack triggers?
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 border-2 border-ink">
              <button
                type="button"
                aria-pressed={failMode === "HaltReturnNone"}
                onClick={() => setFailMode("HaltReturnNone")}
                className={`min-h-[52px] px-3 py-2 text-left transition-colors duration-150 ${
                  failMode === "HaltReturnNone"
                    ? "bg-ink text-paper"
                    : "bg-paper-3 text-ink hover:bg-paper-2"
                }`}
              >
                <span className="block text-xs font-extrabold">Emergency Freeze</span>
                <span
                  className={`block text-xs mt-0.5 ${
                    failMode === "HaltReturnNone" ? "text-ink-muted" : "text-muted"
                  }`}
                >
                  HaltReturnNone (pause borrows)
                </span>
              </button>
              <button
                type="button"
                aria-pressed={failMode === "ClampToLastSafeTWAP"}
                onClick={() => setFailMode("ClampToLastSafeTWAP")}
                className={`min-h-[52px] px-3 py-2 text-left transition-colors duration-150 ${
                  failMode === "ClampToLastSafeTWAP"
                    ? "bg-ink text-paper"
                    : "bg-paper-3 text-ink hover:bg-paper-2"
                }`}
              >
                <span className="block text-xs font-extrabold">Lock Safe Price</span>
                <span
                  className={`block text-xs mt-0.5 ${
                    failMode === "ClampToLastSafeTWAP" ? "text-ink-muted" : "text-muted"
                  }`}
                >
                  ClampToLastSafeTWAP (keep running)
                </span>
              </button>
            </div>
            <p className="text-xs text-muted">
              {failMode === "HaltReturnNone"
                ? "Cuts price output to None so new borrows pause immediately until feeds agree again."
                : "Ignores the fake spike and holds the last safe average price for up to 15m (900s), then freezes if still broken."}
            </p>
          </div>
        </div>

        {/* Right: Verdict Plate + SVG Shock Curve + Generated Config */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-ink text-paper border-2 border-ink p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-sm font-extrabold">
                {sim.tripped ? (
                  <>
                    <ShieldWarning
                      size={18}
                      weight="fill"
                      aria-hidden="true"
                      className="text-accent-2"
                    />
                    <span className="text-accent-2">
                      TRIPPED:{" "}
                      {sim.tripReason === "CrossSourceSpread"
                        ? "Price gap breached (CrossSourceSpread)"
                        : "Stale data (StaleOrFutureFeed)"}
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldCheck
                      size={18}
                      weight="fill"
                      aria-hidden="true"
                      className="text-paper"
                    />
                    <span className="text-paper">ARMED (WITHIN BOUNDS)</span>
                  </>
                )}
              </div>
              <span className="text-xs text-ink-muted num">
                Baseline: {formatUsdCompact(basePrice)}
              </span>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-ink-rule border-t border-ink-rule pt-3 gap-y-2">
              <div className="sm:pr-3">
                <dt className="text-xs text-ink-muted">Detected price gap</dt>
                <dd className="figure num text-xl font-extrabold mt-0.5">
                  {(sim.spreadBps / 100).toFixed(1)}% · {sim.spreadBps.toLocaleString("en-US")} bps
                </dd>
              </div>
              <div className="pt-2 sm:pt-0 sm:px-3">
                <dt className="text-xs text-ink-muted">Price sent to vault</dt>
                <dd className="num text-xl font-extrabold text-paper mt-0.5">
                  {sim.protectedOutput === null
                    ? "Frozen (None)"
                    : `Locked ${formatUsdCompact(sim.protectedOutput)}`}
                </dd>
              </div>
              <div className="pt-2 sm:pt-0 sm:pl-3">
                <dt className="text-xs text-ink-muted">Vault funds saved</dt>
                <dd className="figure num text-xl font-extrabold mt-0.5">
                  {formatUsdCompact(sim.badDebtPrevented)}
                </dd>
              </div>
            </dl>
            {sim.tripped && sim.badDebtPrevented > 0 ? (
              <div className="border-t border-ink-rule pt-2.5 text-xs text-paper-2">
                Without Tripbar:{" "}
                <strong className="text-accent-2 num">
                  -{formatUsdCompact(sim.badDebtPrevented)} drained
                </strong>{" "}
                · With Tripbar: <strong className="text-paper num">$0 lost</strong>
              </div>
            ) : null}
          </div>

          <div className="border-2 border-ink bg-paper-3 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-extrabold text-ink">
                Spot feed vs Tripbar SEP-40 output ({assetCode})
              </span>
              <div className="flex items-center gap-3 text-ink-2">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1 w-3 bg-error inline-block" aria-hidden="true" />
                  <span>Unprotected spot</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1 w-3 bg-accent inline-block" aria-hidden="true" />
                  <span>Tripbar</span>
                </span>
              </div>
            </div>

            <svg
              viewBox={`0 0 ${String(chartW)} ${String(chartH)}`}
              role="img"
              aria-label={`Shock curve comparing unprotected ${assetCode} spot feed peaking at ${formatUsdCompact(sim.shockedPrice)} against Tripbar output`}
              className="w-full h-[148px] bg-paper border border-rule"
            >
              <line
                x1={toX(5)}
                y1={padY}
                x2={toX(5)}
                y2={chartH - padY}
                stroke="var(--color-rule)"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
              <polyline
                fill="none"
                stroke="var(--color-error)"
                strokeWidth="2.5"
                points={spotPoints.join(" ")}
              />
              <polyline
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth="2.5"
                strokeDasharray={sim.protectedOutput === null ? "6 4" : undefined}
                points={tripbarPoints.join(" ")}
              />
              <text
                x={toX(5) + 6}
                y={padY + 12}
                fontSize="11"
                fill="var(--color-muted)"
                fontFamily="var(--font-body)"
              >
                Shock ledger t=5
              </text>
              <text
                x={chartW - padX}
                y={chartH - 5}
                textAnchor="end"
                fontSize="11"
                fill="var(--color-ink-2)"
                fontFamily="var(--font-body)"
              >
                {sim.protectedOutput === null
                  ? "Halted: returns None"
                  : `Clamped at ${formatUsdCompact(sim.protectedOutput)}`}
              </text>
            </svg>
          </div>

          <div className="border-2 border-ink bg-paper-3 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-ink">
                Generated Soroban policy &amp; Blend read snippet
              </span>
              <button
                type="button"
                onClick={handleCopySnippet}
                className="inline-flex min-h-[44px] items-center gap-1.5 border border-ink bg-paper px-3 text-xs font-extrabold text-ink hover:bg-ink hover:text-paper transition-colors duration-150"
              >
                {copiedSnippet ? (
                  <Check size={14} weight="bold" aria-hidden="true" />
                ) : (
                  <Copy size={14} weight="bold" aria-hidden="true" />
                )}
                <span>{copiedSnippet ? "Copied snippet" : "Copy snippet"}</span>
              </button>
              <span className="sr-only" aria-live="polite">
                {copiedSnippet ? "Copied Soroban policy snippet." : ""}
              </span>
            </div>
            <pre className="bg-ink text-paper-2 p-3 text-xs whitespace-pre-wrap break-all border border-ink">
              <code>{configSnippet}</code>
            </pre>
          </div>
        </div>
      </div>

      <PolicyDeployAndGuardPanel
        assetCode={assetCode}
        maxDeviationBps={maxDeviationBps}
        maxStalenessSecs={maxStalenessSecs}
        maxClampAgeSecs={maxClampAgeSecs}
        failMode={failMode}
        onDeployedContractId={setUserDeployedOracleId}
      />
    </section>
  );
}
