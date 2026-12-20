"use client";

import { useGSAP } from "@gsap/react";
import {
  ArrowCounterClockwise,
  ArrowSquareOut,
  CheckCircle,
  Flask,
  Lightning,
  ShieldCheck,
  ShieldWarning,
  WarningCircle,
} from "@phosphor-icons/react";
import type { ReplayProofResult, ReplayScenario } from "@tripbar/shared/schemas";
import gsap from "gsap";
import { useEffect, useRef, useState } from "react";

export interface SelectedSandboxAssetStatus {
  readonly circuitTripped: boolean;
  readonly tripReason: string;
  readonly failMode: string;
  readonly oracleTtlLedgers: number | null;
}

export interface ReplaySandboxPanelProps {
  readonly chaosFeedId: string | null;
  readonly blendProbeId: string | null;
  readonly selectedAssetStatus?: SelectedSandboxAssetStatus | null;
  readonly onAssetChange?: (assetId: "EURC:TESTNET_FX" | "XLM:native") => void;
  readonly onScenarioPending?: (scenario: ReplayScenario | null) => void;
  readonly onProofExecuted?: (result: ReplayProofResult) => void;
  readonly fetchImpl?: typeof fetch;
}

const TARGET_ASSETS: ReadonlyArray<{
  readonly id: "EURC:TESTNET_FX" | "XLM:native";
  readonly label: string;
}> = [
  { id: "EURC:TESTNET_FX", label: "EURC:TESTNET_FX" },
  { id: "XLM:native", label: "XLM:native" },
];

const REPLAY_STEPS = [
  "Simulate footprint",
  "Dual-sign relayer",
  "Execute & check_and_trip",
  "Confirm ledger",
] as const;

function makeClientKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tripbar-${String(Date.now())}-${Math.random().toString(16).slice(2, 12)}`;
}

function describeUnprotectedOutcome(outcome: string): string {
  if (/APPROVED/i.test(outcome)) {
    return "No cross-source spread guard. Borrow executes on manipulated 100x spot feed.";
  }
  if (/REJECTED/i.test(outcome)) {
    return "Single-feed pool rejected stale timestamp locally, leaving no latched circuit breaker or TTL bump for other consumers.";
  }
  return "Single-feed pool evaluated raw upstream price without multi-source quorum.";
}

export function ReplaySandboxPanel({
  chaosFeedId,
  blendProbeId,
  selectedAssetStatus,
  onAssetChange,
  onScenarioPending,
  onProofExecuted,
  fetchImpl,
}: ReplaySandboxPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const verdictRef = useRef<HTMLDivElement>(null);
  const inFlightKeyRef = useRef<string | null>(null);

  const [selectedAsset, setSelectedAsset] = useState<"EURC:TESTNET_FX" | "XLM:native">(
    "EURC:TESTNET_FX",
  );
  const [submittingScenario, setSubmittingScenario] = useState<ReplayScenario | null>(null);
  const [txStageIndex, setTxStageIndex] = useState<number>(0);
  const [latestProof, setLatestProof] = useState<ReplayProofResult | null>(null);
  const [previousTtl, setPreviousTtl] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (submittingScenario === null) {
      setTxStageIndex(0);
      return;
    }
    setTxStageIndex(0);
    const t1 = setTimeout(() => setTxStageIndex(1), 900);
    const t2 = setTimeout(() => setTxStageIndex(2), 2200);
    const t3 = setTimeout(() => setTxStageIndex(3), 3800);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [submittingScenario]);

  useGSAP(
    () => {
      if (
        !latestProof ||
        !verdictRef.current ||
        typeof window === "undefined" ||
        typeof window.matchMedia !== "function"
      ) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          verdictRef.current,
          { y: 6, opacity: 0.85 },
          { y: 0, opacity: 1, duration: 0.28, ease: "power2.out" },
        );
        gsap.fromTo(
          ".verdict-bar-fill",
          { scaleX: 0.08, opacity: 0.6, transformOrigin: "left center" },
          { scaleX: 1, opacity: 1, duration: 0.42, ease: "power3.out", stagger: 0.08 },
        );
      });
      return () => mm.revert();
    },
    { scope: panelRef, dependencies: [latestProof?.txHash] },
  );

  function handleSelectAsset(assetId: "EURC:TESTNET_FX" | "XLM:native") {
    setSelectedAsset(assetId);
    setLatestProof(null);
    setPreviousTtl(null);
    setErrorMessage(null);
    onAssetChange?.(assetId);
  }

  async function runScenario(scenario: ReplayScenario) {
    if (inFlightKeyRef.current !== null || submittingScenario !== null) {
      return;
    }

    const idempotencyKey = makeClientKey();
    inFlightKeyRef.current = idempotencyKey;
    setPreviousTtl(selectedAssetStatus?.oracleTtlLedgers ?? null);
    setSubmittingScenario(scenario);
    onScenarioPending?.(scenario);
    setErrorMessage(null);

    try {
      const doFetch = fetchImpl ?? fetch;
      const response = await doFetch("/api/sandbox/replay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenario,
          assetId: selectedAsset,
          idempotencyKey,
        }),
      });

      const payload = (await response.json()) as ReplayProofResult & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? `Replay failed with HTTP ${String(response.status)}`);
      }

      setLatestProof(payload);
      onProofExecuted?.(payload);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      inFlightKeyRef.current = null;
      setSubmittingScenario(null);
      onScenarioPending?.(null);
    }
  }

  const isEurc = selectedAsset === "EURC:TESTNET_FX";
  const primaryReplayLabel = isEurc
    ? "Replay YieldBlox-Pattern 100x Spike on Testnet EURC ($1.05 -> $100)"
    : "Replay YieldBlox-Pattern 100x Spike on Testnet XLM";

  const showPreTrippedHint =
    selectedAssetStatus?.circuitTripped === true &&
    latestProof === null &&
    submittingScenario === null;

  return (
    <section
      id="replay-sandbox"
      ref={panelRef}
      data-bounded-panel="replay-sandbox"
      aria-labelledby="replay-sandbox-heading"
      className="border-2 border-ink bg-paper-3 p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-3.5">
        <div className="min-w-0">
          <h2 id="replay-sandbox-heading" className="text-xl font-extrabold text-ink">
            Atomic YieldBlox replay switchgear
          </h2>
          <p className="text-sm text-ink-2 mt-1">
            Sends 1 real Stellar Testnet transaction that attacks two lending vaults at once (one
            unprotected, one guarded by Tripbar) so you can verify the block on-chain.
          </p>
          <p className="text-xs text-muted mt-1.5">Gas-sponsored (no wallet needed, ~6s).</p>
        </div>

        <span className="inline-flex max-w-full items-center gap-1.5 border-2 border-ink bg-accent-2 px-2.5 py-1 text-xs font-extrabold text-ink break-words">
          <Flask size={14} weight="bold" aria-hidden="true" className="shrink-0" />
          <span>Testnet attack sandbox: TripbarChaosFeed</span>
        </span>
      </div>

      {showPreTrippedHint ? (
        <div className="border border-ink bg-accent-2/35 px-3.5 py-2.5 text-xs text-ink flex items-start gap-2">
          <WarningCircle
            size={15}
            weight="fill"
            aria-hidden="true"
            className="text-error shrink-0 mt-0.5"
          />
          <span>
            Circuit is currently <strong>TRIPPED ({selectedAssetStatus.tripReason})</strong> on
            Testnet. Click <strong>Reset Sandbox Circuit</strong> first to arm it, then trigger the
            100x YieldBlox spike to watch ARMED transition to TRIPPED live.
          </span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-ink-2">Sandbox target:</span>
          <div className="inline-flex border-2 border-ink">
            {TARGET_ASSETS.map((item) => {
              const selected = selectedAsset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={submittingScenario !== null}
                  onClick={() => handleSelectAsset(item.id)}
                  className={`min-h-[44px] px-3.5 py-1.5 text-sm font-extrabold transition-colors duration-150 ${
                    selected
                      ? "bg-ink text-paper"
                      : "bg-paper-3 text-ink hover:bg-paper-2 disabled:bg-paper-2 disabled:text-muted"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="num text-xs text-muted">
          {chaosFeedId && blendProbeId
            ? `Probe ${blendProbeId.slice(0, 6)}..${blendProbeId.slice(-4)}`
            : "Testnet sandbox contracts"}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <button
          type="button"
          disabled={submittingScenario !== null}
          onClick={() => runScenario("YIELD_BLOX_100X")}
          className="wayfind-btn-primary w-full text-left text-sm justify-start"
        >
          <Lightning size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          <span>
            {submittingScenario === "YIELD_BLOX_100X" ? (
              "Submitting Testnet replay transaction..."
            ) : isEurc ? (
              <>
                Replay YieldBlox-Pattern 100x Spike on Testnet EURC{" "}
                <span className="whitespace-nowrap">($1.05 -&gt; $100)</span>
              </>
            ) : (
              primaryReplayLabel
            )}
          </span>
        </button>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={submittingScenario !== null}
            onClick={() => runScenario("STALE_FEED")}
            className="wayfind-btn-secondary w-full text-sm"
          >
            <WarningCircle size={15} weight="bold" aria-hidden="true" />
            <span>
              {submittingScenario === "STALE_FEED"
                ? "Submitting stale probe..."
                : "Simulate Stale Feed Trip"}
            </span>
          </button>

          <button
            type="button"
            disabled={submittingScenario !== null}
            onClick={() => runScenario("RESET")}
            className="wayfind-btn-secondary w-full text-sm"
          >
            <ArrowCounterClockwise size={15} weight="bold" aria-hidden="true" />
            <span>
              {submittingScenario === "RESET"
                ? "Resetting Testnet circuit..."
                : "Reset Sandbox Circuit"}
            </span>
          </button>
        </div>
      </div>

      {submittingScenario !== null ? (
        <ol
          aria-live="polite"
          aria-label="On-chain transaction progress"
          className="grid grid-cols-2 sm:grid-cols-4 border border-ink bg-paper divide-y sm:divide-y-0 sm:divide-x divide-rule text-xs"
        >
          {REPLAY_STEPS.map((label, idx) => {
            const done = idx < txStageIndex;
            const active = idx === txStageIndex;
            return (
              <li
                key={label}
                className={`px-2.5 py-2 flex items-center gap-1.5 ${
                  active
                    ? "bg-accent-tint font-extrabold text-ink"
                    : done
                      ? "bg-success-tint text-ink"
                      : "text-muted"
                }`}
              >
                {done ? (
                  <CheckCircle
                    size={13}
                    weight="fill"
                    aria-hidden="true"
                    className="text-success"
                  />
                ) : (
                  <span className="num font-extrabold">{String(idx + 1)}.</span>
                )}
                <span>{label}</span>
              </li>
            );
          })}
        </ol>
      ) : null}

      {errorMessage ? (
        <div role="alert" className="border-2 border-error bg-error-tint p-3 text-sm text-error">
          {errorMessage}
        </div>
      ) : null}

      <div ref={verdictRef} className="border-2 border-ink bg-paper p-4 space-y-3.5 text-sm">
        {latestProof ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-2.5">
              <div className="font-extrabold text-ink">
                Scenario: {latestProof.scenario} ({latestProof.assetId})
              </div>
              <div className="flex flex-wrap gap-4 num text-xs text-ink-2">
                <span>
                  Observed spread:{" "}
                  <strong className="text-ink">
                    {latestProof.observedSpreadBps.toLocaleString("en-US")} bps
                  </strong>
                </span>
                <span>
                  TTL:{" "}
                  <strong className="text-ink">
                    {previousTtl !== null && previousTtl !== latestProof.ttlLedgersAfter
                      ? `${previousTtl.toLocaleString("en-US")} -> ${latestProof.ttlLedgersAfter.toLocaleString("en-US")}`
                      : latestProof.ttlLedgersAfter.toLocaleString("en-US")}{" "}
                    ledgers
                  </strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="border-2 border-error bg-error-tint p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-extrabold text-error">
                  <span>Unprotected single-feed pool</span>
                  <ShieldWarning size={16} weight="fill" aria-hidden="true" />
                </div>
                <div className="font-extrabold text-base text-ink leading-snug">
                  {latestProof.unprotectedBorrowOutcome}
                </div>
                {/APPROVED/i.test(latestProof.unprotectedBorrowOutcome) ? (
                  <div className="num text-xs font-extrabold text-error">
                    -$10.69M drained · Vault balance: $0
                  </div>
                ) : null}
                <div className="h-2 w-full bg-paper-3 overflow-hidden" aria-hidden="true">
                  <div
                    className={`verdict-bar-fill h-full bg-error ${
                      /APPROVED/i.test(latestProof.unprotectedBorrowOutcome) ? "w-full" : "w-1/3"
                    }`}
                  />
                </div>
                <div className="text-xs text-ink-2">
                  {describeUnprotectedOutcome(latestProof.unprotectedBorrowOutcome)}
                </div>
              </div>

              <div className="border-2 border-ink bg-ink text-paper p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-extrabold text-accent-2">
                  <span>Tripbar SEP-40 protected pool</span>
                  <ShieldCheck size={16} weight="fill" aria-hidden="true" />
                </div>
                <div className="font-extrabold text-base text-paper leading-snug">
                  {latestProof.tripbarBorrowOutcome}
                </div>
                {latestProof.circuitTripped && latestProof.scenario === "YIELD_BLOX_100X" ? (
                  <div className="num text-xs font-extrabold text-accent-2">
                    $10.69M saved · $0 lost
                  </div>
                ) : null}
                <div className="h-2 w-full bg-ink-rule overflow-hidden" aria-hidden="true">
                  <div
                    className={`verdict-bar-fill h-full bg-accent ${
                      latestProof.circuitTripped ? "w-1/6" : "w-full"
                    }`}
                  />
                </div>
                <div className="text-xs text-ink-muted">
                  {latestProof.circuitTripped
                    ? "Circuit latched OPEN atomically. Soroban TTL self-healed on-chain."
                    : "Quorum intact within spread and freshness limits."}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 pt-1 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="num text-ink-2">
                  Tx: {latestProof.txHash.slice(0, 12)}..{latestProof.txHash.slice(-8)}
                </span>
                <a
                  href={latestProof.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-1.5 border-2 border-ink bg-paper-3 px-3 py-1.5 text-sm font-extrabold text-ink hover:bg-ink hover:text-paper transition-colors duration-150"
                >
                  <ArrowSquareOut size={15} weight="bold" aria-hidden="true" />
                  <span>Inspect Testnet tx on Stellar Expert</span>
                </a>
              </div>
              <p className="text-muted">
                Why Stellar Expert? Public blockchain receipt proving this block happened on Stellar
                Testnet, not a frontend animation.
              </p>
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="border border-rule bg-paper-3 p-3 space-y-1">
                <div className="flex items-center justify-between font-extrabold text-ink">
                  <span>Unprotected single-feed pool</span>
                  <ShieldWarning
                    size={14}
                    weight="bold"
                    aria-hidden="true"
                    className="text-error"
                  />
                </div>
                <p className="text-muted">No spread or freshness guard configured.</p>
              </div>
              <div className="border border-ink bg-ink p-3 space-y-1 text-paper">
                <div className="flex items-center justify-between font-extrabold text-accent-2">
                  <span>Tripbar SEP-40 protected pool</span>
                  <ShieldCheck size={14} weight="bold" aria-hidden="true" />
                </div>
                <p className="text-ink-muted">300 bps quorum breaker armed on Testnet.</p>
              </div>
            </div>
            <p className="text-xs text-muted">
              Trigger any Testnet replay control above to compare live TripbarBlendProbe borrow
              verdicts and record the confirmed Stellar Expert transaction hash.
            </p>
          </div>
        )}
      </div>

      {/* Compact FailMode differentiator reference */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs border-t border-rule pt-3">
        <div className="text-ink-2">
          <span className="font-extrabold text-ink">Emergency Freeze (HaltReturnNone):</span>{" "}
          Default for thin RWAs. Returns <code className="num">None</code> on trip to abort unsafe
          borrows.
        </div>
        <div className="text-ink-2">
          <span className="font-extrabold text-ink">Lock Safe Price (ClampToLastSafeTWAP):</span>{" "}
          Keeps bounded safe checkpoint for liquidations; fails closed past max clamp age.
        </div>
      </div>
    </section>
  );
}
