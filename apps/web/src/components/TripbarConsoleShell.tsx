"use client";

import { useGSAP } from "@gsap/react";
import { ArrowSquareOut, CaretDown, CaretUp, CheckCircle } from "@phosphor-icons/react";
import type {
  BootstrapTxRecord,
  ReplayProofResult,
  ReplayScenario,
  TelemetryResponse,
} from "@tripbar/shared/schemas";
import gsap from "gsap";
import { MotionConfig } from "motion/react";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { HeaderStatusBar, type TripbarWorkspaceView } from "./HeaderStatusBar";
import { PolicyStressLab } from "./PolicyStressLab";
import { ReplaySandboxPanel } from "./ReplaySandboxPanel";
import { RiskLiquidityChart } from "./RiskLiquidityChart";
import { RiskMatrixTable } from "./RiskMatrixTable";
import { TryHackSimulatorStrip } from "./TryHackSimulatorStrip";

const DynamicCircuitQuorumStage = dynamic(
  () => import("./CircuitQuorumStage").then((mod) => mod.CircuitQuorumStage),
  {
    ssr: false,
    loading: () => (
      <div className="h-[310px] sm:h-[326px] w-full border border-ink-rule bg-ink flex items-center justify-center p-4 text-sm text-ink-muted">
        Initializing interactive SEP-40 3D anatomy
      </div>
    ),
  },
);

export interface TripbarConsoleShellProps {
  readonly initialTelemetry: TelemetryResponse | null;
  readonly initialError: string | null;
  readonly initialProofs?: readonly BootstrapTxRecord[];
  readonly oracleId: string | null;
  readonly chaosFeedId: string | null;
  readonly blendProbeId: string | null;
}

function describeProofStep(step: string): string {
  if (step.startsWith("deploy_")) {
    return "Contract deployment";
  }
  if (step.startsWith("init_")) {
    return "Contract initialization";
  }
  if (step.includes("reset")) {
    return "Sandbox circuit reset";
  }
  if (step.includes("trip") || step.includes("100x") || step.includes("spike")) {
    return "Attack trip proof";
  }
  if (step.includes("stale")) {
    return "Stale feed trip proof";
  }
  if (step.includes("blend_probe")) {
    return "Borrow verdict probe";
  }
  if (step.includes("checkpoint")) {
    return "Safe price checkpoint";
  }
  return "Verified Testnet tx";
}

export function TripbarConsoleShell({
  initialTelemetry,
  initialError,
  initialProofs,
  oracleId,
  chaosFeedId,
  blendProbeId,
}: TripbarConsoleShellProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pulseBarRef = useRef<HTMLDivElement>(null);

  const [activeView, setActiveView] = useState<TripbarWorkspaceView>("monitor");
  const [policyAssetId, setPolicyAssetId] = useState<string | undefined>(undefined);
  const [showAllProofs, setShowAllProofs] = useState<boolean>(false);

  const [telemetry, setTelemetry] = useState<TelemetryResponse | null>(initialTelemetry);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [activeScenario, setActiveScenario] = useState<ReplayScenario | null>(null);
  const [selectedSandboxAsset, setSelectedSandboxAsset] = useState<
    "EURC:TESTNET_FX" | "XLM:native"
  >("EURC:TESTNET_FX");
  const [proofs, setProofs] = useState<readonly BootstrapTxRecord[]>(
    () => initialTelemetry?.bootstrapProofs ?? initialProofs ?? [],
  );

  // Purpose-gated GPU impulse across the top hairline when a new telemetry snapshot lands
  useGSAP(
    () => {
      if (
        !telemetry?.snapshotHash ||
        !pulseBarRef.current ||
        typeof window === "undefined" ||
        typeof window.matchMedia !== "function"
      ) {
        return;
      }
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          pulseBarRef.current,
          { scaleX: 0, opacity: 1, transformOrigin: "left center" },
          { scaleX: 1, opacity: 0.35, duration: 0.55, ease: "power2.out" },
        );
      });
      return () => mm.revert();
    },
    { scope: rootRef, dependencies: [telemetry?.snapshotHash] },
  );

  async function refreshTelemetry() {
    setIsRefreshing(true);
    try {
      const response = await fetch("/api/telemetry", { method: "GET" });
      if (!response.ok) {
        const errPayload = (await response.json()) as { error?: string };
        throw new Error(errPayload.error ?? `Telemetry HTTP ${String(response.status)}`);
      }
      const nextSnapshot = (await response.json()) as TelemetryResponse;
      setTelemetry(nextSnapshot);
      setErrorMessage(null);
      if (nextSnapshot.bootstrapProofs.length > 0) {
        setProofs((prev) => {
          const seen = new Set(prev.map((item) => item.txHash));
          const merged = [...prev];
          for (const item of nextSnapshot.bootstrapProofs) {
            if (!seen.has(item.txHash)) {
              merged.push(item);
            }
          }
          return merged;
        });
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setIsRefreshing(false);
    }
  }

  function handleProofExecuted(result: ReplayProofResult) {
    const newRecord: BootstrapTxRecord = {
      step: `live_${result.scenario.toLowerCase()}`,
      txHash: result.txHash,
      explorerUrl: result.explorerUrl,
    };
    setProofs((prev) => {
      if (prev.some((item) => item.txHash === newRecord.txHash)) {
        return prev;
      }
      return [newRecord, ...prev];
    });

    setTelemetry((prev) => {
      if (!prev) {
        return prev;
      }
      const nextAssets = prev.assets.map((asset) => {
        if (asset.id !== result.assetId) {
          return asset;
        }
        return {
          ...asset,
          circuitTripped: result.circuitTripped,
          tripReason: result.circuitTripped
            ? result.scenario === "STALE_FEED"
              ? ("StaleOrFutureFeed" as const)
              : ("CrossSourceSpread" as const)
            : ("None" as const),
          oracleTtlLedgers: result.ttlLedgersAfter,
          onChainProtected: true,
        };
      });
      return {
        ...prev,
        assets: nextAssets,
      };
    });

    void refreshTelemetry();
  }

  function handleSelectView(view: TripbarWorkspaceView) {
    setActiveView(view);
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }

  function openPolicyForAsset(assetId: string) {
    setPolicyAssetId(assetId);
    handleSelectView("policy");
  }

  function openAttackProof() {
    handleSelectView("proof");
  }

  const assets = telemetry?.assets ?? [];
  const trippedCount = assets.filter((item) => item.circuitTripped).length;
  const selectedAssetRow = assets.find((asset) => asset.id === selectedSandboxAsset) ?? null;

  const selectedAssetStatus = selectedAssetRow
    ? {
        circuitTripped: selectedAssetRow.circuitTripped,
        tripReason: selectedAssetRow.tripReason,
        failMode: selectedAssetRow.failMode,
        oracleTtlLedgers: selectedAssetRow.oracleTtlLedgers,
      }
    : null;

  const visibleProofs = showAllProofs ? proofs : proofs.slice(0, 3);

  return (
    <MotionConfig reducedMotion="user">
      <div ref={rootRef} className="min-h-[100dvh] flex flex-col bg-paper text-ink">
        <div className="sticky top-0 z-40">
          <HeaderStatusBar
            telemetry={telemetry}
            oracleId={oracleId}
            chaosFeedId={chaosFeedId}
            isRefreshing={isRefreshing}
            activeView={activeView}
            onSelectView={handleSelectView}
            activeScenario={activeScenario}
            onRefresh={() => {
              void refreshTelemetry();
            }}
          />

          <div aria-hidden="true" className="h-[3px] w-full bg-rule overflow-hidden">
            <div ref={pulseBarRef} className="h-full w-full bg-accent" />
          </div>
        </div>

        <main id="main-content" className="flex-1">
          {/* View 1: Risk Monitor (Default Daily Operations View) */}
          <div
            id="view-panel-monitor"
            role="tabpanel"
            aria-labelledby="view-tab-monitor"
            hidden={activeView !== "monitor"}
          >
            <TryHackSimulatorStrip
              oracleId={oracleId}
              onOpenPolicy={() =>
                openPolicyForAsset(
                  assets.find((item) => item.code === "USTRY")?.id ??
                    assets[0]?.id ??
                    "EURC:TESTNET_FX",
                )
              }
              onOpenAttackProof={openAttackProof}
            />

            {assets.length > 0 ? (
              <RiskLiquidityChart
                assets={assets}
                onSelectAssetPolicy={openPolicyForAsset}
                onOpenAttackProof={openAttackProof}
              />
            ) : null}

            <RiskMatrixTable
              telemetry={telemetry}
              isLoading={isRefreshing && telemetry === null}
              errorMessage={errorMessage}
              onInspectPolicy={openPolicyForAsset}
            />
          </div>

          {/* View 2: Policy & Stress Lab (Interactive B2B Config & Simulation) */}
          <div
            id="view-panel-policy"
            role="tabpanel"
            aria-labelledby="view-tab-policy"
            hidden={activeView !== "policy"}
          >
            <PolicyStressLab
              assets={assets}
              initialAssetId={policyAssetId}
              oracleId={oracleId}
              onOpenAttackProof={openAttackProof}
            />
          </div>

          {/* View 3: Dedicated Attack Proof Studio (3D Anatomy + Testnet Replay + Proof Ledger) */}
          <div
            id="view-panel-proof"
            role="tabpanel"
            aria-labelledby="view-tab-proof"
            hidden={activeView !== "proof"}
          >
            <section
              aria-label="On-chain attack proof studio"
              className="container py-6 sm:py-8 space-y-6"
            >
              <div className="border-b-2 border-ink pb-3 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-ink">
                    On-chain attack proof studio
                  </h2>
                  <p className="text-sm text-muted mt-0.5">
                    Sponsored YieldBlox replay on Stellar Testnet paired with live 3D breaker
                    anatomy.
                  </p>
                </div>
                <span className="border border-ink bg-accent-2 px-2.5 py-1 text-xs font-extrabold text-ink">
                  Zero wallet required
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-6">
                  {activeView === "proof" ? (
                    <DynamicCircuitQuorumStage
                      trippedCount={trippedCount}
                      assetCount={assets.length}
                      latestLedger={telemetry?.latestTestnetLedger ?? 0}
                      degraded={telemetry?.degraded ?? false}
                      activeScenario={activeScenario}
                    />
                  ) : null}
                </div>

                <div className="lg:col-span-6">
                  <ReplaySandboxPanel
                    chaosFeedId={chaosFeedId}
                    blendProbeId={blendProbeId}
                    selectedAssetStatus={selectedAssetStatus}
                    onAssetChange={setSelectedSandboxAsset}
                    onScenarioPending={setActiveScenario}
                    onProofExecuted={handleProofExecuted}
                  />
                </div>
              </div>

              <aside
                id="bootstrap-ledger"
                data-bounded-panel="bootstrap-ledger"
                aria-labelledby="bootstrap-ledger-heading"
                className="border-2 border-ink bg-paper-3 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                      <h2 id="bootstrap-ledger-heading" className="text-lg font-extrabold text-ink">
                        Verified Testnet proof ledger
                      </h2>
                      <span className="num whitespace-nowrap border border-ink bg-paper px-2 py-0.5 text-xs font-extrabold text-ink">
                        {String(proofs.length)} txs
                      </span>
                    </div>
                    <p className="text-xs text-ink-2">
                      Public Stellar Testnet receipts proving every deployment, blocked attack, and
                      circuit reset happened on-chain, not in a mock frontend.
                    </p>
                  </div>

                  {proofs.length > 3 ? (
                    <button
                      type="button"
                      aria-expanded={showAllProofs}
                      onClick={() => setShowAllProofs((prev) => !prev)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 border border-ink bg-paper px-3 text-xs font-extrabold text-ink hover:bg-ink hover:text-paper transition-colors duration-150"
                    >
                      <span>
                        {showAllProofs ? "Show latest 3" : `Show all ${String(proofs.length)} txs`}
                      </span>
                      {showAllProofs ? (
                        <CaretUp size={13} weight="bold" aria-hidden="true" />
                      ) : (
                        <CaretDown size={13} weight="bold" aria-hidden="true" />
                      )}
                    </button>
                  ) : null}
                </div>

                {visibleProofs.length > 0 ? (
                  <ul className="divide-y divide-rule border-t border-rule">
                    {visibleProofs.map((proof, index) => (
                      <li
                        key={proof.txHash}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="num text-xs text-muted shrink-0">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <CheckCircle
                            size={15}
                            weight="fill"
                            aria-hidden="true"
                            className="text-success shrink-0"
                          />
                          <span className="font-extrabold text-ink truncate">{proof.step}</span>
                          <span className="hidden sm:inline text-xs text-muted">
                            {describeProofStep(proof.step)}
                          </span>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="num text-xs text-muted hidden md:inline">
                            {proof.txHash.slice(0, 12)}..{proof.txHash.slice(-6)}
                          </span>
                          <a
                            href={proof.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`View ${proof.step} on Stellar Expert`}
                            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 border border-rule bg-paper px-3 py-1.5 text-xs font-medium text-ink hover:border-ink hover:bg-ink hover:text-paper transition-colors duration-150"
                          >
                            <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
                            <span>Explorer</span>
                          </a>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="border border-rule bg-paper p-4 text-sm text-muted">
                    No bootstrap proofs recorded yet. Run pnpm bootstrap:testnet and pnpm
                    seed:testnet.
                  </div>
                )}
              </aside>
            </section>
          </div>
        </main>

        <footer className="border-t-2 border-ink bg-paper-2 py-4 text-xs">
          <div className="container flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="font-extrabold text-ink">Tripbar</span>
              <span className="text-ink-2 ml-2">Stellar Protocol 30 SEP-40 Circuit Breaker.</span>
            </div>
            <div className="num text-ink-2 shrink-0">
              {oracleId ? `Oracle: ${oracleId.slice(0, 10)}..${oracleId.slice(-6)}` : "Unbound"}
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
