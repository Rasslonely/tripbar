"use client";

import {
  ArrowClockwise,
  Check,
  Circuitry,
  Copy,
  ShieldCheck,
  ShieldWarning,
} from "@phosphor-icons/react";
import type { TelemetryResponse } from "@tripbar/shared/schemas";
import { motion } from "motion/react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

export type TripbarWorkspaceView = "monitor" | "policy" | "proof";

export interface HeaderStatusBarProps {
  readonly telemetry: TelemetryResponse | null;
  readonly oracleId: string | null;
  readonly chaosFeedId: string | null;
  readonly isRefreshing: boolean;
  readonly onRefresh: () => void;
  readonly activeView?: TripbarWorkspaceView;
  readonly onSelectView?: (view: TripbarWorkspaceView) => void;
  readonly activeScenario?: string | null;
}

const WORKSPACE_VIEWS: ReadonlyArray<{
  readonly id: TripbarWorkspaceView;
  readonly label: string;
  readonly href: string;
}> = [
  { id: "monitor", label: "1. Risk Monitor", href: "#risk-matrix" },
  { id: "policy", label: "2. Policy Lab", href: "#policy-lab" },
  { id: "proof", label: "3. Attack Proof", href: "#replay-sandbox" },
];

export function HeaderStatusBar({
  telemetry,
  oracleId,
  isRefreshing,
  onRefresh,
  activeView = "monitor",
  onSelectView,
  activeScenario,
}: HeaderStatusBarProps) {
  const [copiedOracle, setCopiedOracle] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabRefs = useRef<Partial<Record<TripbarWorkspaceView, HTMLButtonElement | null>>>({});

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const ledgerDisplay =
    telemetry && telemetry.latestTestnetLedger > 0
      ? telemetry.latestTestnetLedger.toLocaleString("en-US")
      : "Offline";

  const trippedCount = telemetry
    ? telemetry.assets.filter((item) => item.circuitTripped).length
    : 0;
  const protectedCount =
    telemetry?.assets.filter(
      (item) => item.onChainProtected ?? (item.feedStatus !== "UNCONFIGURED" && item.isSandboxOnly),
    ).length ?? 0;

  async function handleCopyContractId() {
    if (!oracleId || typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(oracleId);
      setCopiedOracle(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedOracle(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      setCopiedOracle(false);
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (!onSelectView) {
      return;
    }
    let nextIndex = -1;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % WORKSPACE_VIEWS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + WORKSPACE_VIEWS.length) % WORKSPACE_VIEWS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = WORKSPACE_VIEWS.length - 1;
    }
    if (nextIndex < 0) {
      return;
    }
    event.preventDefault();
    const target = WORKSPACE_VIEWS[nextIndex];
    if (!target) {
      return;
    }
    onSelectView(target.id);
    tabRefs.current[target.id]?.focus();
  }

  return (
    <header className="wayfind-plate">
      <div className="container py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-4 gap-y-2 min-h-[64px]">
        {/* Left: Wordmark */}
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center bg-accent text-accent-ink">
            <Circuitry size={18} weight="bold" aria-hidden="true" />
          </span>
          <div className="flex items-baseline gap-2">
            <h1 className="text-lg sm:text-xl font-extrabold text-paper leading-none">Tripbar</h1>
            <span className="hidden xl:inline text-xs text-ink-muted">SEP-40</span>
          </div>
        </div>

        {/* Center: 3-View Workspace Navigation */}
        {onSelectView ? (
          <div
            role="tablist"
            aria-label="Tripbar workspace views"
            className="flex flex-wrap items-center gap-1 order-3 lg:order-2 w-full lg:w-auto border-t border-ink-rule pt-2 lg:border-t-0 lg:pt-0"
          >
            {WORKSPACE_VIEWS.map((view, idx) => {
              const selected = activeView === view.id;
              return (
                <button
                  key={view.id}
                  ref={(el) => {
                    tabRefs.current[view.id] = el;
                  }}
                  id={`view-tab-${view.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`view-panel-${view.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => onSelectView(view.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, idx)}
                  className={`relative inline-flex min-h-[44px] items-center px-3 text-xs sm:text-sm whitespace-nowrap transition-colors duration-150 ${
                    selected
                      ? "font-extrabold text-paper"
                      : "font-medium text-ink-muted hover:text-paper"
                  }`}
                >
                  <span>{view.label}</span>
                  {selected ? (
                    <motion.span
                      layoutId="tripbar-workspace-tab"
                      transition={{ duration: 0.18, ease: "easeOut" }}
                      className="absolute inset-x-0 bottom-0 h-[3px] bg-accent"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : (
          <nav
            aria-label="Console sections"
            className="flex flex-wrap items-center gap-1 order-3 lg:order-2"
          >
            {WORKSPACE_VIEWS.map((view) => (
              <a
                key={view.id}
                href={view.href}
                className="inline-flex min-h-[44px] items-center px-2.5 text-xs sm:text-sm text-paper-2 underline decoration-ink-rule hover:text-accent-2 transition-colors duration-150 whitespace-nowrap"
              >
                {view.label}
              </a>
            ))}
          </nav>
        )}

        {/* Right: Signage telemetry + compact actions */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 order-2 lg:order-3">
          <div className="hidden sm:flex items-center gap-3 text-xs pr-2 border-r border-ink-rule">
            <span className="figure num font-extrabold text-sm">#{ledgerDisplay}</span>
            <span className="inline-flex items-center gap-1 font-extrabold">
              {activeScenario ? (
                <span className="text-accent-2 num">Running</span>
              ) : trippedCount > 0 ? (
                <>
                  <ShieldWarning
                    size={14}
                    weight="fill"
                    aria-hidden="true"
                    className="text-accent-2"
                  />
                  <span className="text-accent-2 num">{String(trippedCount)} Tripped</span>
                </>
              ) : (
                <>
                  <ShieldCheck size={14} weight="fill" aria-hidden="true" className="text-paper" />
                  <span className="text-paper num">{String(protectedCount)} Armed</span>
                </>
              )}
            </span>
            <span className="text-ink-muted hidden xl:inline" role="status">
              {telemetry ? (telemetry.degraded ? "Partial" : "Synced") : "Pending"}
            </span>
          </div>

          {oracleId ? (
            <button
              type="button"
              onClick={handleCopyContractId}
              aria-label="Copy SEP-40 contract ID"
              className="inline-flex min-h-[44px] items-center gap-1.5 border border-ink-rule bg-ink px-2.5 text-xs text-paper hover:border-accent-2 hover:text-accent-2 transition-colors duration-150 whitespace-nowrap"
            >
              {copiedOracle ? (
                <Check size={14} weight="bold" aria-hidden="true" />
              ) : (
                <Copy size={14} weight="bold" aria-hidden="true" />
              )}
              <span className="num">{copiedOracle ? "Copied" : "Copy ID"}</span>
            </button>
          ) : null}
          <span className="sr-only" aria-live="polite">
            {copiedOracle ? "Copied SEP-40 contract ID to clipboard." : ""}
          </span>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label="Refresh live feeds"
            className="inline-flex min-h-[44px] items-center gap-1.5 border border-accent bg-accent px-3 text-xs font-extrabold text-accent-ink hover:bg-paper hover:text-ink hover:border-paper disabled:border-ink-rule disabled:bg-ink-2 disabled:text-ink-muted transition-colors duration-150 whitespace-nowrap"
          >
            <ArrowClockwise size={14} weight="bold" aria-hidden="true" />
            <span>{isRefreshing ? "Syncing" : "Refresh"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
