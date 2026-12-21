"use client";

import {
  ArrowRight,
  CaretDown,
  CaretUp,
  Info,
  MagnifyingGlass,
  ShieldCheck,
  ShieldWarning,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import type { AssetRiskReport, TelemetryResponse } from "@tripbar/shared/schemas";
import { AnimatePresence, motion } from "motion/react";
import { Fragment, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

export type RiskMatrixFilter = "all" | "live" | "sandbox" | "tripped";

export interface RiskMatrixTableProps {
  readonly telemetry: TelemetryResponse | null;
  readonly isLoading: boolean;
  readonly errorMessage: string | null;
  readonly onInspectPolicy?: (assetId: string) => void;
}

const SPREAD_THRESHOLD_BPS = 300;
const MAX_TTL_LEDGERS = 518_400;
const LOW_TTL_LEDGERS = 50_000;

const FILTER_TABS: ReadonlyArray<{ readonly id: RiskMatrixFilter; readonly label: string }> = [
  { id: "all", label: "All assets" },
  { id: "live", label: "Live feeds" },
  { id: "sandbox", label: "Sandbox" },
  { id: "tripped", label: "Tripped" },
];

function formatUsdPrice(val: number | null): string {
  if (val === null || !Number.isFinite(val) || val <= 0) {
    return "Unavailable";
  }
  return val >= 100
    ? `$${val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : `$${val.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 6 })}`;
}

function formatDepthUsd(val: number | null): string {
  if (val === null || !Number.isFinite(val)) {
    return "N/A";
  }
  return `$${Math.round(val).toLocaleString("en-US")}`;
}

function formatLedgers(val: number | null): string {
  if (val === null || !Number.isFinite(val)) {
    return "Off-chain";
  }
  return `${val.toLocaleString("en-US")}`;
}

function renderStatusBadge(status: AssetRiskReport["feedStatus"]) {
  if (status === "LIVE") {
    return (
      <span className="wayfind-stamp border-success bg-success-tint text-ink font-medium">
        LIVE
      </span>
    );
  }
  if (status === "UNCONFIGURED") {
    return (
      <span className="wayfind-stamp border-rule bg-paper-2 text-muted font-medium">
        UNCONFIGURED
      </span>
    );
  }
  return (
    <span className="wayfind-stamp border-error bg-error-tint font-extrabold text-error">
      DEGRADED
    </span>
  );
}

function isAssetOnChainProtected(asset: AssetRiskReport): boolean {
  if (typeof asset.onChainProtected === "boolean") {
    return asset.onChainProtected;
  }
  return asset.feedStatus !== "UNCONFIGURED" && asset.isSandboxOnly;
}

export function RiskMatrixTable({
  telemetry,
  isLoading,
  errorMessage,
  onInspectPolicy,
}: RiskMatrixTableProps) {
  const [activeFilter, setActiveFilter] = useState<RiskMatrixFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedAssetId, setExpandedAssetId] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<RiskMatrixFilter, HTMLButtonElement | null>>>({});

  useEffect(() => {
    if (expandedAssetId === null) {
      return;
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setExpandedAssetId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expandedAssetId]);

  const filteredAssets = useMemo(() => {
    const items = telemetry?.assets ?? [];
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return items.filter((asset) => {
      if (activeFilter === "live" && asset.isSandboxOnly) {
        return false;
      }
      if (activeFilter === "sandbox" && !asset.isSandboxOnly && asset.chaosPrice1e14 === null) {
        return false;
      }
      if (activeFilter === "tripped" && !asset.circuitTripped) {
        return false;
      }
      if (normalizedQuery.length > 0) {
        const matchCode = asset.code.toLowerCase().includes(normalizedQuery);
        const matchId = asset.id.toLowerCase().includes(normalizedQuery);
        const matchReason = asset.tripReason.toLowerCase().includes(normalizedQuery);
        if (!matchCode && !matchId && !matchReason) {
          return false;
        }
      }
      return true;
    });
  }, [telemetry, activeFilter, searchQuery]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex = -1;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % FILTER_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + FILTER_TABS.length) % FILTER_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = FILTER_TABS.length - 1;
    }
    if (nextIndex < 0) {
      return;
    }
    event.preventDefault();
    const targetTab = FILTER_TABS[nextIndex];
    if (!targetTab) {
      return;
    }
    setActiveFilter(targetTab.id);
    tabRefs.current[targetTab.id]?.focus();
  }

  return (
    <section
      id="risk-matrix"
      aria-labelledby="risk-matrix-heading"
      className="border-b-2 border-ink"
    >
      <div className="container py-5 sm:py-6 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-3">
          <div className="min-w-0">
            <h2 id="risk-matrix-heading" className="text-lg sm:text-xl font-extrabold text-ink">
              Tracked assets matrix
            </h2>
            <p className="text-xs sm:text-sm text-muted mt-0.5">
              Live Stellar prices, cross-source gap, manipulation cost, and circuit breaker status.
            </p>
          </div>
          <div className="text-xs text-ink-2 num border border-rule bg-paper-3 px-2.5 py-1">
            {telemetry
              ? `Snapshot ${telemetry.snapshotHash.slice(0, 10)} (${String(filteredAssets.length)}/${String(telemetry.assets.length)})`
              : "Awaiting snapshot"}
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div
            role="tablist"
            aria-label="Filter telemetry rows by plane"
            className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto border-2 border-ink bg-paper-3"
          >
            {FILTER_TABS.map((tab, index) => {
              const selected = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  id={`risk-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="risk-matrix-panel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveFilter(tab.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={`relative min-h-[44px] px-4 py-2 text-sm font-medium transition-colors duration-150 ${
                    selected ? "bg-ink text-paper" : "bg-paper-3 text-ink hover:bg-paper-2"
                  }`}
                >
                  <span className="relative z-10">{tab.label}</span>
                  {selected ? (
                    <motion.span
                      layoutId="tripbar-filter-active"
                      transition={{ duration: 0.18, ease: "easeOut" }}
                      className="absolute inset-x-0 bottom-0 h-1 bg-accent"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="w-full sm:w-80 space-y-1">
            <label htmlFor="risk-asset-search" className="block text-xs font-medium text-ink-2">
              Search tracked assets
            </label>
            <div className="relative">
              <MagnifyingGlass
                size={16}
                weight="bold"
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                id="risk-asset-search"
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                aria-label="Filter tracked Stellar assets"
                placeholder="Filter symbol or trip reason"
                className="wayfind-input w-full pl-9 pr-11 text-sm"
              />
              {searchQuery.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear asset filter"
                  className="absolute right-0 top-0 inline-flex h-[44px] w-[44px] items-center justify-center text-muted hover:text-ink transition-colors duration-150"
                >
                  <X size={15} weight="bold" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <div
          id="risk-matrix-panel"
          role="tabpanel"
          aria-labelledby={`risk-tab-${activeFilter}`}
          className="space-y-4"
        >
          {errorMessage ? (
            <div
              role="alert"
              className="border-2 border-error bg-error-tint p-4 flex items-start gap-3 text-sm text-ink"
            >
              <WarningCircle
                size={18}
                weight="bold"
                aria-hidden="true"
                className="text-error shrink-0 mt-0.5"
              />
              <div>
                <div className="font-extrabold text-error">Telemetry feed probe error</div>
                <p className="mt-1 text-ink-2">{errorMessage}</p>
              </div>
            </div>
          ) : null}

          {isLoading && telemetry === null ? (
            <div className="border-2 border-rule bg-paper-3 p-6 text-sm text-muted">
              Loading live Stellar oracle telemetry from Reflector, Horizon, and Soroban RPC...
            </div>
          ) : null}

          {!isLoading && telemetry !== null && filteredAssets.length === 0 ? (
            <div className="border-2 border-rule bg-paper-3 p-6 flex flex-wrap items-center justify-between gap-4 text-sm">
              <div className="flex items-center gap-2 text-ink">
                <Info size={16} weight="bold" aria-hidden="true" />
                <span>No tracked assets match the current filter.</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveFilter("all");
                  setSearchQuery("");
                }}
                className="wayfind-btn-secondary text-sm"
              >
                Reset table filters
              </button>
            </div>
          ) : null}

          {filteredAssets.length > 0 ? (
            <div className="w-full overflow-x-auto bg-paper border-t-2 border-ink">
              <table
                aria-label="Cross-source oracle risk matrix"
                className="wayfind-matrix w-full min-w-[740px] lg:min-w-0 text-left border-collapse tabular-nums text-xs xl:text-sm"
              >
                <thead>
                  <tr className="text-xs">
                    <th className="py-2.5 pr-2">Asset</th>
                    <th className="py-2.5 px-1.5 xl:px-2.5">Primary feed</th>
                    <th className="py-2.5 px-1.5 xl:px-2.5">Reference feed</th>
                    <th className="py-2.5 px-1.5 xl:px-2.5">Spread</th>
                    <th className="py-2.5 px-1.5 xl:px-2.5">SDEX 2%</th>
                    <th className="py-2.5 px-1.5 xl:px-2.5">Issuer flags</th>
                    <th className="py-2.5 px-1.5 xl:px-2.5">TTL (ledgers)</th>
                    <th className="py-2.5 px-1.5 xl:px-2.5">Protection</th>
                    <th className="py-2.5 pl-1.5 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {filteredAssets.map((asset) => {
                    const isExpanded = expandedAssetId === asset.id;
                    const onChainProtected = isAssetOnChainProtected(asset);
                    const spreadRatio =
                      asset.spreadBps !== null
                        ? Math.min(Math.max(asset.spreadBps / SPREAD_THRESHOLD_BPS, 0.04), 1)
                        : 0;
                    const spreadHigh =
                      asset.spreadBps !== null && asset.spreadBps > SPREAD_THRESHOLD_BPS;
                    const ttlRatio =
                      asset.oracleTtlLedgers !== null
                        ? Math.min(Math.max(asset.oracleTtlLedgers / MAX_TTL_LEDGERS, 0.04), 1)
                        : 0;
                    const ttlLow =
                      asset.oracleTtlLedgers !== null && asset.oracleTtlLedgers < LOW_TTL_LEDGERS;

                    const primaryUsd = asset.reflectorUsd ?? asset.redstoneUsd ?? null;
                    const hasRedstone =
                      asset.redstoneUsd !== undefined && asset.redstoneUsd !== null;
                    const hasSecondaryRef =
                      asset.reflectorUsd !== null &&
                      (asset.pythUsd !== null ||
                        hasRedstone ||
                        (asset.secondaryReflectorUsd !== undefined &&
                          asset.secondaryReflectorUsd !== null) ||
                        (asset.marketSpotUsd !== undefined && asset.marketSpotUsd !== null));

                    return (
                      <Fragment key={asset.id}>
                        <tr
                          className={`transition-colors duration-150 ${
                            asset.circuitTripped
                              ? "bg-error-tint/60 hover:bg-error-tint"
                              : "hover:bg-paper-2"
                          }`}
                        >
                          <td className="py-3 pr-2 align-top">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="font-extrabold text-sm text-ink">{asset.code}</span>
                              {renderStatusBadge(asset.feedStatus)}
                              {asset.isSandboxOnly ? (
                                <span className="wayfind-stamp border-ink bg-accent-2 font-extrabold text-ink">
                                  SANDBOX
                                </span>
                              ) : null}
                            </div>
                            <div className="text-xs text-muted mt-0.5 truncate max-w-[125px] xl:max-w-[165px]">
                              {asset.id}
                            </div>
                          </td>
                          <td className="num py-3 px-1.5 xl:px-2.5 align-top">
                            <div className="font-extrabold text-ink whitespace-nowrap">
                              {formatUsdPrice(primaryUsd)}
                            </div>
                            <div className="text-xs text-muted mt-0.5 leading-tight">
                              {asset.primarySourceLabel ?? "Reflector"}
                            </div>
                          </td>
                          <td className="num py-3 px-1.5 xl:px-2.5 align-top text-ink-2">
                            {asset.reflectorUsd === null && hasRedstone ? (
                              <>
                                <div className="text-xs text-muted">Single on-chain</div>
                                <div className="text-xs text-muted mt-0.5 leading-tight">
                                  RedStone only
                                </div>
                              </>
                            ) : asset.pythUsd !== null ? (
                              <>
                                <div className="whitespace-nowrap">
                                  {formatUsdPrice(asset.pythUsd)}
                                </div>
                                <div className="text-xs text-muted mt-0.5 leading-tight">
                                  Pyth Hermes
                                </div>
                              </>
                            ) : hasRedstone ? (
                              <>
                                <div className="whitespace-nowrap">
                                  {formatUsdPrice(asset.redstoneUsd ?? null)}
                                </div>
                                <div className="text-xs text-muted mt-0.5 leading-tight">
                                  RedStone Mainnet
                                </div>
                              </>
                            ) : asset.secondaryReflectorUsd !== undefined &&
                              asset.secondaryReflectorUsd !== null ? (
                              <>
                                <div className="whitespace-nowrap">
                                  {formatUsdPrice(asset.secondaryReflectorUsd)}
                                </div>
                                <div className="text-xs text-muted mt-0.5 leading-tight">
                                  {asset.secondarySourceLabel ?? "Cross-network"}
                                </div>
                              </>
                            ) : asset.marketSpotUsd !== undefined &&
                              asset.marketSpotUsd !== null ? (
                              <>
                                <div className="whitespace-nowrap">
                                  {formatUsdPrice(asset.marketSpotUsd)}
                                </div>
                                <div className="text-xs text-muted mt-0.5 leading-tight">
                                  {asset.marketSpotSourceLabel ?? "Public Spot"}
                                </div>
                              </>
                            ) : asset.feedStatus === "UNCONFIGURED" ? (
                              <span className="text-xs text-muted">UNCONFIGURED</span>
                            ) : (
                              <span className="text-xs text-muted">Awaiting ref</span>
                            )}
                          </td>
                          <td className="num py-3 px-1.5 xl:px-2.5 align-top">
                            {asset.spreadBps !== null ? (
                              <div className="space-y-1">
                                <span
                                  className={`font-extrabold whitespace-nowrap ${
                                    spreadHigh ? "text-error" : "text-ink"
                                  }`}
                                >
                                  {asset.spreadBps.toLocaleString("en-US")} bps
                                </span>
                                <span className="ml-1 text-xs text-muted whitespace-nowrap">
                                  ({(asset.spreadBps / 100).toFixed(2)}%)
                                </span>
                                <div className="wayfind-meter-track !w-14" aria-hidden="true">
                                  <div
                                    className={`wayfind-meter-fill ${
                                      spreadHigh ? "bg-error" : "bg-accent"
                                    }`}
                                    style={{ transform: `scaleX(${String(spreadRatio)})` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-muted">
                                {hasSecondaryRef ? "Single" : "Single leg"}
                              </span>
                            )}
                          </td>
                          <td className="num py-3 px-1.5 xl:px-2.5 align-top text-ink whitespace-nowrap">
                            {formatDepthUsd(asset.sdexTwoPercentDepthUsd)}
                          </td>
                          <td className="py-3 px-1.5 xl:px-2.5 align-top">
                            <div className="flex flex-wrap gap-1">
                              {asset.issuerFlags.authClawbackEnabled ? (
                                <span className="wayfind-stamp border-error bg-error-tint font-extrabold text-error">
                                  CLAWBACK
                                </span>
                              ) : null}
                              {asset.issuerFlags.authRevocable ? (
                                <span className="wayfind-stamp border-ink bg-accent-2 font-extrabold text-ink">
                                  REVOCABLE
                                </span>
                              ) : null}
                              {asset.issuerFlags.authRequired ? (
                                <span className="wayfind-stamp border-rule bg-paper-3 text-ink-2">
                                  AUTH
                                </span>
                              ) : null}
                              {!asset.issuerFlags.authClawbackEnabled &&
                              !asset.issuerFlags.authRevocable &&
                              !asset.issuerFlags.authRequired ? (
                                <span className="text-xs text-muted">None</span>
                              ) : null}
                            </div>
                          </td>
                          <td className="num py-3 px-1.5 xl:px-2.5 align-top text-ink-2">
                            <div className="space-y-1">
                              <span
                                className={`whitespace-nowrap ${
                                  ttlLow ? "font-extrabold text-error" : ""
                                }`}
                              >
                                {formatLedgers(asset.oracleTtlLedgers)}
                              </span>
                              {asset.oracleTtlLedgers !== null ? (
                                <div className="wayfind-meter-track !w-14" aria-hidden="true">
                                  <div
                                    className={`wayfind-meter-fill ${
                                      ttlLow ? "bg-error" : "bg-success"
                                    }`}
                                    style={{ transform: `scaleX(${String(ttlRatio)})` }}
                                  />
                                </div>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-3 px-1.5 xl:px-2.5 align-top">
                            {asset.circuitTripped ? (
                              <div className="space-y-0.5">
                                <div className="inline-flex items-center gap-1 font-extrabold text-error text-xs">
                                  <ShieldWarning
                                    size={14}
                                    weight="fill"
                                    aria-hidden="true"
                                    className="shrink-0"
                                  />
                                  <span>TRIPPED</span>
                                </div>
                                <div className="text-xs text-error leading-tight break-words">
                                  {asset.tripReason}
                                </div>
                              </div>
                            ) : onChainProtected ? (
                              <div className="space-y-0.5">
                                <div className="inline-flex items-center gap-1 font-extrabold text-success text-xs">
                                  <ShieldCheck
                                    size={14}
                                    weight="fill"
                                    aria-hidden="true"
                                    className="shrink-0"
                                  />
                                  <span>ARMED</span>
                                </div>
                                <div className="text-xs text-muted leading-tight">
                                  Testnet breaker
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <div className="inline-flex items-center gap-1 font-medium text-ink-2 text-xs">
                                  <Info size={14} weight="bold" aria-hidden="true" />
                                  <span>RADAR ONLY</span>
                                </div>
                                <div className="text-xs text-muted leading-tight">
                                  Off-chain monitor
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="py-3 pl-1.5 align-top text-right">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-label={`Inspect ${asset.code} telemetry details`}
                              onClick={() => setExpandedAssetId(isExpanded ? null : asset.id)}
                              className="inline-flex min-h-[44px] items-center gap-1 border border-rule bg-paper-3 px-2.5 py-1.5 text-xs font-medium text-ink hover:border-ink hover:bg-paper-2 transition-colors duration-150 whitespace-nowrap"
                            >
                              <span>{isExpanded ? "Hide" : "Inspect"}</span>
                              {isExpanded ? (
                                <CaretUp size={12} weight="bold" aria-hidden="true" />
                              ) : (
                                <CaretDown size={12} weight="bold" aria-hidden="true" />
                              )}
                            </button>
                          </td>
                        </tr>
                        <AnimatePresence initial={false}>
                          {isExpanded ? (
                            <tr>
                              <td
                                colSpan={9}
                                className="bg-paper-2 border-t-2 border-accent px-4 py-3.5"
                              >
                                <motion.div
                                  initial={{ opacity: 0, y: -4 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -4 }}
                                  transition={{ duration: 0.16 }}
                                  className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs"
                                >
                                  <div className="min-w-0 break-words">
                                    <div className="font-extrabold text-ink">
                                      Canonical 1e14 prices
                                    </div>
                                    <div className="num mt-1 text-ink-2">
                                      Primary ({asset.primarySourceLabel ?? "Reflector"}):{" "}
                                      {asset.reflectorPrice1e14 ??
                                        asset.redstonePrice1e14 ??
                                        "null"}
                                    </div>
                                    {asset.redstonePrice1e14 !== null ? (
                                      <div className="num text-ink-2">
                                        RedStone Mainnet: {asset.redstonePrice1e14}{" "}
                                        {hasRedstone
                                          ? `(${formatUsdPrice(asset.redstoneUsd ?? null)})`
                                          : ""}
                                      </div>
                                    ) : null}
                                    <div className="num text-ink-2">
                                      Reference ({asset.secondarySourceLabel ?? "none"}):{" "}
                                      {asset.pythUsd !== null
                                        ? asset.pythPrice1e14
                                        : asset.reflectorUsd !== null && hasRedstone
                                          ? formatUsdPrice(asset.redstoneUsd ?? null)
                                          : asset.secondaryReflectorUsd !== undefined &&
                                              asset.secondaryReflectorUsd !== null
                                            ? formatUsdPrice(asset.secondaryReflectorUsd)
                                            : asset.marketSpotUsd !== undefined &&
                                                asset.marketSpotUsd !== null
                                              ? formatUsdPrice(asset.marketSpotUsd)
                                              : "null"}
                                    </div>
                                    {asset.marketSpotUsd !== undefined &&
                                    asset.marketSpotUsd !== null ? (
                                      <div className="num text-ink-2">
                                        {asset.marketSpotSourceLabel ?? "Market spot"}:{" "}
                                        {formatUsdPrice(asset.marketSpotUsd)}
                                      </div>
                                    ) : null}
                                    <div className="num text-ink-2">
                                      Chaos sandbox: {asset.chaosPrice1e14 ?? "null"}
                                    </div>
                                  </div>
                                  <div className="min-w-0 break-words">
                                    <div className="font-extrabold text-ink">Circuit policy</div>
                                    <div className="mt-1 text-ink-2">
                                      Fail mode:{" "}
                                      {asset.failMode === "HaltReturnNone"
                                        ? "Emergency Freeze"
                                        : "Lock Safe Price"}{" "}
                                      ({asset.failMode})
                                    </div>
                                    <div className="text-ink-2">
                                      Trip reason: {asset.tripReason}
                                    </div>
                                    <div className="text-muted mt-1">
                                      {asset.failMode === "HaltReturnNone"
                                        ? "Returns None on trip to abort unsafe borrows."
                                        : "Clamps to last safe checkpoint until max_clamp_age_secs."}
                                    </div>
                                  </div>
                                  <div className="min-w-0 break-words">
                                    <div className="font-extrabold text-ink">Provenance</div>
                                    <div className="mt-1 text-ink-2">
                                      {onChainProtected
                                        ? "Registered on TripbarOracle Testnet contract with live circuit protection."
                                        : "Read-only off-chain Mainnet/Testnet radar row. Not yet bound to an on-chain TripbarOracle policy."}
                                    </div>
                                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-muted">Press Escape to collapse.</span>
                                      {onInspectPolicy ? (
                                        <button
                                          type="button"
                                          onClick={() => onInspectPolicy(asset.id)}
                                          className="inline-flex min-h-[44px] items-center gap-1 border border-ink bg-paper-3 px-3 text-xs font-extrabold text-ink hover:bg-ink hover:text-paper transition-colors duration-150"
                                        >
                                          <span>Test in Policy Lab</span>
                                          <ArrowRight size={13} weight="bold" aria-hidden="true" />
                                        </button>
                                      ) : null}
                                    </div>
                                  </div>
                                </motion.div>
                              </td>
                            </tr>
                          ) : null}
                        </AnimatePresence>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
