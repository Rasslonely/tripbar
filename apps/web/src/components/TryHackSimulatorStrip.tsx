"use client";

import {
  ArrowRight,
  Check,
  ClockCountdown,
  Copy,
  Lightning,
  ShieldCheck,
  ShieldWarning,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

export type TryHackMode = "normal" | "spike_100x" | "stale_15m";

export interface TryHackSimulatorStripProps {
  readonly oracleId: string | null;
  readonly onOpenPolicy: () => void;
  readonly onOpenAttackProof: () => void;
}

const VAULT_SIZE_LABEL = "$10.69M";

export function TryHackSimulatorStrip({
  oracleId,
  onOpenPolicy,
  onOpenAttackProof,
}: TryHackSimulatorStripProps) {
  const [mode, setMode] = useState<TryHackMode>("normal");
  const [copiedOracle, setCopiedOracle] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleCopyOracle() {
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

  const isSpike = mode === "spike_100x";
  const isStale = mode === "stale_15m";

  const unprotectedBalance = isSpike ? "$0" : VAULT_SIZE_LABEL;
  const unprotectedRatio = isSpike ? 0.03 : isStale ? 0.82 : 1;
  const unprotectedStatus = isSpike
    ? "-$10.69M STOLEN · Borrow Approved"
    : isStale
      ? "Risk exposed · No shared breaker latch"
      : `${VAULT_SIZE_LABEL} safe · Normal market`;

  const protectedRatio = 1;
  const protectedStatus = isSpike
    ? "$0 LOST · Circuit Snapped Shut"
    : isStale
      ? "Stale price blocked · Breaker latched OPEN across all pools"
      : `${VAULT_SIZE_LABEL} safe · Monitoring live feeds`;

  return (
    <section aria-labelledby="try-hack-heading" className="border-b-2 border-ink bg-paper-2">
      <div className="container py-5 sm:py-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-3.5">
          <div className="max-w-3xl space-y-1">
            <h2
              id="try-hack-heading"
              className="text-xl sm:text-2xl font-extrabold text-ink leading-tight"
            >
              Stop $10.69M oracle hacks automatically
            </h2>
            <p className="text-xs sm:text-sm text-ink-2">
              Tripbar acts like a circuit breaker for Stellar lending vaults. Fake a 100x price
              below to see an unprotected vault get drained while Tripbar locks automatically.
            </p>
          </div>
          <span className="border border-ink bg-paper px-2.5 py-1 text-xs font-extrabold text-ink whitespace-nowrap">
            Instant preview · 0ms
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Step 1: Act as the attacker + Vault Balance Comparison */}
          <div className="lg:col-span-8 space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-extrabold text-ink">
                1. Try attacking a lending vault
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  aria-pressed={mode === "normal"}
                  onClick={() => setMode("normal")}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 border-2 px-3 py-2 text-xs font-extrabold transition-colors duration-150 ${
                    mode === "normal"
                      ? "border-ink bg-ink text-paper"
                      : "border-rule bg-paper text-ink hover:border-ink"
                  }`}
                >
                  <ShieldCheck size={14} weight="bold" aria-hidden="true" className="shrink-0" />
                  <span>Normal Price ($1.05)</span>
                </button>

                <button
                  type="button"
                  aria-pressed={isSpike}
                  onClick={() => setMode("spike_100x")}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 border-2 px-3 py-2 text-xs font-extrabold transition-colors duration-150 ${
                    isSpike
                      ? "border-ink bg-accent text-accent-ink"
                      : "border-accent bg-accent text-accent-ink hover:bg-ink hover:text-paper hover:border-ink"
                  }`}
                >
                  <Lightning size={14} weight="fill" aria-hidden="true" className="shrink-0" />
                  <span>Inject 100x Fake Price ($100)</span>
                </button>

                <button
                  type="button"
                  aria-pressed={isStale}
                  onClick={() => setMode("stale_15m")}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 border-2 px-3 py-2 text-xs font-extrabold transition-colors duration-150 ${
                    isStale
                      ? "border-ink bg-accent-2 text-ink"
                      : "border-rule bg-paper text-ink hover:border-ink"
                  }`}
                >
                  <ClockCountdown size={14} weight="bold" aria-hidden="true" className="shrink-0" />
                  <span>Freeze Price Feed (15m stale)</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-live="polite">
              <div
                className={`border-2 p-3.5 space-y-2 transition-colors duration-150 ${
                  isSpike ? "border-error bg-error-tint" : "border-rule bg-paper"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
                  <span className={isSpike ? "text-error" : "text-ink"}>Unprotected Vault</span>
                  <ShieldWarning
                    size={15}
                    weight="fill"
                    aria-hidden="true"
                    className={isSpike ? "text-error" : "text-muted"}
                  />
                </div>
                <div
                  className={`num text-2xl font-extrabold leading-none ${
                    isSpike ? "text-error" : "text-ink"
                  }`}
                >
                  {unprotectedBalance}
                </div>
                <div className="h-2.5 w-full bg-paper-3 overflow-hidden" aria-hidden="true">
                  <div
                    className={`h-full w-full origin-left transition-transform duration-300 ${
                      isSpike ? "bg-error" : isStale ? "bg-accent-2" : "bg-ink"
                    }`}
                    style={{ transform: `scaleX(${String(unprotectedRatio)})` }}
                  />
                </div>
                <div className={`text-xs font-medium ${isSpike ? "text-error" : "text-ink-2"}`}>
                  {unprotectedStatus}
                </div>
              </div>

              <div className="border-2 border-ink bg-ink text-paper p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-accent-2">
                  <span>Tripbar-Protected Vault</span>
                  <ShieldCheck size={15} weight="fill" aria-hidden="true" />
                </div>
                <div className="num text-2xl font-extrabold leading-none text-paper">
                  {VAULT_SIZE_LABEL}
                </div>
                <div className="h-2.5 w-full bg-ink-rule overflow-hidden" aria-hidden="true">
                  <div
                    className={`h-full w-full origin-left transition-transform duration-300 ${
                      isSpike || isStale ? "bg-accent-2" : "bg-accent"
                    }`}
                    style={{ transform: `scaleX(${String(protectedRatio)})` }}
                  />
                </div>
                <div className="text-xs font-medium text-paper-2">{protectedStatus}</div>
              </div>
            </div>
          </div>

          {/* Steps 2 & 3: Actionable Next Steps */}
          <div className="lg:col-span-4 border-t-2 lg:border-t-0 lg:border-l-2 border-rule pt-4 lg:pt-0 lg:pl-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="text-xs font-extrabold text-ink">
                2. Prove it on Stellar blockchain
              </div>
              <p className="text-xs text-ink-2">
                Run this exact attack against real Testnet contracts (gas-sponsored, no wallet
                needed).
              </p>
              <button
                type="button"
                onClick={onOpenAttackProof}
                className="inline-flex min-h-[44px] w-full items-center justify-between gap-2 border-2 border-ink bg-paper px-3.5 text-xs font-extrabold text-ink hover:bg-ink hover:text-paper transition-colors duration-150"
              >
                <span>Run Real Testnet Proof (Free)</span>
                <ArrowRight size={14} weight="bold" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2 border-t border-rule pt-3.5">
              <div className="text-xs font-extrabold text-ink">
                3. Protect your protocol (0 code changes)
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onOpenPolicy}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border-2 border-ink bg-paper px-3 text-xs font-extrabold text-ink hover:bg-ink hover:text-paper transition-colors duration-150 whitespace-nowrap"
                >
                  <span>Tune Safety Rules</span>
                  <ArrowRight size={13} weight="bold" aria-hidden="true" />
                </button>
                {oracleId ? (
                  <button
                    type="button"
                    onClick={handleCopyOracle}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border-2 border-ink-rule bg-ink px-3 text-xs font-extrabold text-paper hover:border-accent-2 hover:text-accent-2 transition-colors duration-150 whitespace-nowrap"
                  >
                    {copiedOracle ? (
                      <Check size={13} weight="bold" aria-hidden="true" />
                    ) : (
                      <Copy size={13} weight="bold" aria-hidden="true" />
                    )}
                    <span>{copiedOracle ? "Copied" : "Copy SEP-40 Address"}</span>
                  </button>
                ) : null}
              </div>
              <span className="sr-only" aria-live="polite">
                {copiedOracle ? "Copied SEP-40 oracle contract address." : ""}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
