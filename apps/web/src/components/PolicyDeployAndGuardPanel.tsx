"use client";

import {
  ArrowSquareOut,
  BellRinging,
  CheckCircle,
  PlugsConnected,
  Robot,
  RocketLaunch,
  Wallet,
  WarningCircle,
} from "@phosphor-icons/react";
import type { FailMode } from "@tripbar/shared/schemas";
import { useState } from "react";
import {
  buildCreateOracleContractTx,
  buildInitOracleTx,
  buildRegisterAssetPolicyTx,
  connectFreighterTestnet,
  type DeployTxResult,
  SELF_DEPLOY_SUPPORTED_ASSETS,
  signWithFreighterTestnet,
  submitSignedTestnetTx,
  TRIPBAR_ORACLE_TESTNET_WASM_HASH,
} from "../lib/self-deploy";

export interface PolicyDeployAndGuardPanelProps {
  readonly assetCode: string;
  readonly maxDeviationBps: number;
  readonly maxStalenessSecs: number;
  readonly maxClampAgeSecs: number;
  readonly failMode: FailMode;
  readonly onDeployedContractId?: (contractId: string) => void;
}

interface GuardPreviewResponse {
  readonly assetId: string;
  readonly symbol: string;
  readonly verdict: "SAFE" | "CAUTION" | "HALT";
  readonly reasons: readonly string[];
  readonly recommendedFailMode: string;
  readonly recommendedMaxDeviationBps: number;
  readonly manipulationCost2PctUsd: number | null;
  readonly spreadBps: number | null;
  readonly onChainProtected: boolean;
}

interface KeeperPreviewResponse {
  readonly latestTestnetLedger: number;
  readonly evaluatedAssets: number;
  readonly alerts: ReadonlyArray<{
    readonly symbol: string;
    readonly severity: string;
    readonly summary: string;
  }>;
  readonly webhook: {
    readonly attempted: boolean;
    readonly ok: boolean;
    readonly provider: string | null;
    readonly status: number | null;
    readonly error: string | null;
  };
}

export function PolicyDeployAndGuardPanel({
  assetCode,
  maxDeviationBps,
  maxStalenessSecs,
  maxClampAgeSecs,
  failMode,
  onDeployedContractId,
}: PolicyDeployAndGuardPanelProps) {
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [walletMissing, setWalletMissing] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [busyStep, setBusyStep] = useState<"connect" | "deploy" | "init" | "register" | null>(null);

  const [deployedContractId, setDeployedContractId] = useState<string | null>(null);
  const [deployTx, setDeployTx] = useState<DeployTxResult | null>(null);
  const [initTx, setInitTx] = useState<DeployTxResult | null>(null);
  const [registerTx, setRegisterTx] = useState<DeployTxResult | null>(null);

  const [guardLoading, setGuardLoading] = useState(false);
  const [guardResult, setGuardResult] = useState<GuardPreviewResponse | null>(null);
  const [guardError, setGuardError] = useState<string | null>(null);

  const [webhookInput, setWebhookInput] = useState("");
  const [keeperLoading, setKeeperLoading] = useState(false);
  const [keeperResult, setKeeperResult] = useState<KeeperPreviewResponse | null>(null);
  const [keeperError, setKeeperError] = useState<string | null>(null);

  const supportedForSelfDeploy = (SELF_DEPLOY_SUPPORTED_ASSETS as readonly string[]).includes(
    assetCode.toUpperCase(),
  );
  const deployAssetSymbol = "EURC";

  async function handleConnectWallet() {
    setBusyStep("connect");
    setWalletError(null);
    setWalletMissing(false);
    try {
      const res = await connectFreighterTestnet();
      if (!res.installed) {
        setWalletMissing(true);
      }
      if (res.error || !res.address) {
        setWalletError(res.error ?? "Could not connect Freighter wallet.");
        return;
      }
      setWalletAddress(res.address);
    } finally {
      setBusyStep(null);
    }
  }

  async function handleDeployContract() {
    if (!walletAddress) {
      return;
    }
    setBusyStep("deploy");
    setWalletError(null);
    try {
      const built = await buildCreateOracleContractTx({ userPubkey: walletAddress });
      const signedXdr = await signWithFreighterTestnet(built.xdr, walletAddress);
      const txRes = await submitSignedTestnetTx({ signedTxXdr: signedXdr });
      setDeployedContractId(built.contractId);
      setDeployTx(txRes);
      onDeployedContractId?.(built.contractId);
    } catch (error) {
      setWalletError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyStep(null);
    }
  }

  async function handleInitContract() {
    if (!walletAddress || !deployedContractId) {
      return;
    }
    setBusyStep("init");
    setWalletError(null);
    try {
      const built = await buildInitOracleTx({
        userPubkey: walletAddress,
        contractId: deployedContractId,
      });
      const signedXdr = await signWithFreighterTestnet(built.xdr, walletAddress);
      const txRes = await submitSignedTestnetTx({ signedTxXdr: signedXdr });
      setInitTx(txRes);
    } catch (error) {
      setWalletError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyStep(null);
    }
  }

  async function handleRegisterPolicy() {
    if (!walletAddress || !deployedContractId) {
      return;
    }
    setBusyStep("register");
    setWalletError(null);
    try {
      const built = await buildRegisterAssetPolicyTx({
        userPubkey: walletAddress,
        contractId: deployedContractId,
        assetSymbol: deployAssetSymbol,
        maxDeviationBps,
        maxStalenessSecs,
        maxClampAgeSecs,
        failMode,
      });
      const signedXdr = await signWithFreighterTestnet(built.xdr, walletAddress);
      const txRes = await submitSignedTestnetTx({ signedTxXdr: signedXdr });
      setRegisterTx(txRes);
    } catch (error) {
      setWalletError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyStep(null);
    }
  }

  async function handleProbeGuardApi() {
    setGuardLoading(true);
    setGuardError(null);
    try {
      const response = await fetch(`/api/v1/guard/${encodeURIComponent(assetCode)}`, {
        method: "GET",
      });
      const payload = (await response.json()) as GuardPreviewResponse & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? `Guard API HTTP ${String(response.status)}`);
      }
      setGuardResult(payload);
    } catch (error) {
      setGuardError(error instanceof Error ? error.message : String(error));
    } finally {
      setGuardLoading(false);
    }
  }

  async function handleRunKeeperCheck() {
    setKeeperLoading(true);
    setKeeperError(null);
    try {
      const trimmedWebhook = webhookInput.trim();
      const response = await fetch("/api/cron/keeper", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(trimmedWebhook.length > 0 ? { webhookUrl: trimmedWebhook } : {}),
          dryRun: true,
        }),
      });
      const payload = (await response.json()) as KeeperPreviewResponse & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? `Keeper HTTP ${String(response.status)}`);
      }
      setKeeperResult(payload);
    } catch (error) {
      setKeeperError(error instanceof Error ? error.message : String(error));
    } finally {
      setKeeperLoading(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pt-2">
      {/* Left: Self-Service Non-Custodial Freighter Wallet Deployer */}
      <div className="lg:col-span-6 border-2 border-ink bg-paper-3 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-rule pb-3">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-extrabold text-ink flex items-center gap-2">
              <RocketLaunch size={18} weight="bold" aria-hidden="true" className="text-accent" />
              <span>Deploy your own TripbarOracle</span>
            </h3>
            <p className="text-xs text-ink-2">
              Non-custodial Freighter Testnet deploy using the live WASM already stored on Stellar.
              Your wallet becomes contract admin and guardian.
            </p>
          </div>
          <span className="border border-ink bg-paper px-2 py-0.5 text-xs font-extrabold text-ink">
            Opt-in wallet
          </span>
        </div>

        <div className="text-xs text-muted num break-all">
          Live WASM hash: {TRIPBAR_ORACLE_TESTNET_WASM_HASH.slice(0, 14)}..
          {TRIPBAR_ORACLE_TESTNET_WASM_HASH.slice(-8)}
        </div>

        {!supportedForSelfDeploy ? (
          <p className="border border-rule bg-paper px-3 py-2 text-xs text-ink-2">
            Testnet self-deploy binds the live 2-of-2 EURC Reflector quorum (FX + Crypto) using your
            selected thresholds.
          </p>
        ) : null}

        {!walletAddress ? (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busyStep !== null}
              onClick={handleConnectWallet}
              className="wayfind-btn-primary w-full justify-center text-sm"
            >
              <Wallet size={16} weight="bold" aria-hidden="true" />
              <span>
                {busyStep === "connect" ? "Connecting Freighter..." : "Connect Freighter (Testnet)"}
              </span>
            </button>
            {walletMissing ? (
              <div className="text-xs text-ink-2 flex flex-wrap items-center justify-between gap-2 border border-rule bg-paper p-2.5">
                <span>No wallet extension found in this browser.</span>
                <a
                  href="https://www.freighter.app/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-extrabold text-accent underline"
                >
                  <span>Install Freighter</span>
                  <ArrowSquareOut size={13} weight="bold" aria-hidden="true" />
                </a>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="border border-ink bg-ink text-paper p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 font-extrabold">
                <PlugsConnected
                  size={15}
                  weight="bold"
                  aria-hidden="true"
                  className="text-accent-2"
                />
                <span className="num">
                  {walletAddress.slice(0, 8)}..{walletAddress.slice(-6)}
                </span>
              </div>
              <span className="text-accent-2 font-extrabold">TESTNET</span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={busyStep !== null || deployTx !== null}
                onClick={handleDeployContract}
                className="wayfind-btn-secondary w-full justify-between text-xs"
              >
                <span className="font-extrabold">
                  {deployTx
                    ? "1. Oracle deployed"
                    : busyStep === "deploy"
                      ? "1. Deploying on Testnet..."
                      : "1. Deploy Oracle Contract"}
                </span>
                {deployTx ? (
                  <CheckCircle
                    size={15}
                    weight="fill"
                    aria-hidden="true"
                    className="text-success"
                  />
                ) : null}
              </button>

              <button
                type="button"
                disabled={busyStep !== null || !deployedContractId || initTx !== null}
                onClick={handleInitContract}
                className="wayfind-btn-secondary w-full justify-between text-xs"
              >
                <span className="font-extrabold">
                  {initTx
                    ? "2. Admin & guardian bound"
                    : busyStep === "init"
                      ? "2. Initializing oracle..."
                      : "2. Initialize Admin & Guardian"}
                </span>
                {initTx ? (
                  <CheckCircle
                    size={15}
                    weight="fill"
                    aria-hidden="true"
                    className="text-success"
                  />
                ) : null}
              </button>

              <button
                type="button"
                disabled={busyStep !== null || !initTx || registerTx !== null}
                onClick={handleRegisterPolicy}
                className="wayfind-btn-secondary w-full justify-between text-xs"
              >
                <span className="font-extrabold">
                  {registerTx
                    ? `3. ${deployAssetSymbol} policy live`
                    : busyStep === "register"
                      ? "3. Registering policy..."
                      : `3. Register ${deployAssetSymbol} Policy (${(maxDeviationBps / 100).toFixed(2)}%)`}
                </span>
                {registerTx ? (
                  <CheckCircle
                    size={15}
                    weight="fill"
                    aria-hidden="true"
                    className="text-success"
                  />
                ) : null}
              </button>
            </div>

            {deployedContractId ? (
              <div className="border border-ink bg-paper p-3 text-xs space-y-1.5">
                <div className="font-extrabold text-ink">Your Testnet Contract ID</div>
                <div className="num break-all text-ink-2">{deployedContractId}</div>
                <div className="flex flex-wrap gap-3 pt-1">
                  {deployTx ? (
                    <a
                      href={deployTx.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-extrabold text-accent underline"
                    >
                      <span>Deploy tx</span>
                      <ArrowSquareOut size={12} weight="bold" aria-hidden="true" />
                    </a>
                  ) : null}
                  {registerTx ? (
                    <a
                      href={registerTx.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-extrabold text-accent underline"
                    >
                      <span>Policy tx</span>
                      <ArrowSquareOut size={12} weight="bold" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        )}

        {walletError ? (
          <div
            role="alert"
            className="border border-error bg-error-tint p-2.5 text-xs text-error flex items-start gap-2"
          >
            <WarningCircle size={15} weight="fill" aria-hidden="true" className="shrink-0 mt-0.5" />
            <span>{walletError}</span>
          </div>
        ) : null}
      </div>

      {/* Right: AI Agent Guard API + Active Keeper Webhook Test */}
      <div className="lg:col-span-6 border-2 border-ink bg-paper-3 p-5 sm:p-6 space-y-5">
        <div className="space-y-3 border-b border-rule pb-4">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-extrabold text-ink flex items-center gap-2">
              <Robot size={18} weight="bold" aria-hidden="true" className="text-accent" />
              <span>AI Agent &amp; DeFi Risk Guard API</span>
            </h3>
            <p className="text-xs text-ink-2">
              Machine-readable endpoint returning SAFE, CAUTION, or HALT so autonomous agents and
              routers can pause swaps before executing into thin or manipulated pools.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 min-w-[200px] border border-rule bg-paper px-3 py-2 text-xs num text-ink truncate">
              GET /api/v1/guard/{assetCode}
            </code>
            <button
              type="button"
              disabled={guardLoading}
              onClick={handleProbeGuardApi}
              className="wayfind-btn-secondary text-xs whitespace-nowrap"
            >
              <span>{guardLoading ? "Querying..." : "Probe Guard API"}</span>
            </button>
          </div>

          {guardError ? (
            <div
              role="alert"
              className="border border-error bg-error-tint p-2.5 text-xs text-error"
            >
              {guardError}
            </div>
          ) : null}

          {guardResult ? (
            <div className="border border-ink bg-ink text-paper p-3 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold">
                  Verdict:{" "}
                  <span
                    className={
                      guardResult.verdict === "HALT"
                        ? "text-accent-2"
                        : guardResult.verdict === "CAUTION"
                          ? "text-accent-2"
                          : "text-paper"
                    }
                  >
                    {guardResult.verdict}
                  </span>
                </span>
                <span className="num text-ink-muted">
                  Recommended: {guardResult.recommendedFailMode}
                </span>
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-paper-2">
                {guardResult.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <h4 className="text-sm font-extrabold text-ink flex items-center gap-2">
              <BellRinging size={16} weight="bold" aria-hidden="true" className="text-ink" />
              <span>24/7 Active Keeper &amp; Webhook Alerts</span>
            </h4>
            <p className="text-xs text-ink-2">
              Run a live keeper scan across all assets. Optionally enter an HTTPS Discord, Slack, or
              JSON webhook URL to receive a real alert test (SSRF-protected).
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <label htmlFor="keeper-webhook-url" className="sr-only">
              Optional HTTPS webhook URL
            </label>
            <input
              id="keeper-webhook-url"
              type="url"
              value={webhookInput}
              onChange={(event) => setWebhookInput(event.target.value)}
              placeholder="https://discord.com/api/webhooks/..."
              className="wayfind-input flex-1 min-w-[210px] text-xs"
            />
            <button
              type="button"
              disabled={keeperLoading}
              onClick={handleRunKeeperCheck}
              className="wayfind-btn-primary text-xs whitespace-nowrap"
            >
              <span>{keeperLoading ? "Scanning..." : "Run Keeper Check"}</span>
            </button>
          </div>

          {keeperError ? (
            <div
              role="alert"
              className="border border-error bg-error-tint p-2.5 text-xs text-error"
            >
              {keeperError}
            </div>
          ) : null}

          {keeperResult ? (
            <div className="border border-rule bg-paper p-3 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 font-extrabold text-ink">
                <span className="num">
                  Ledger #{keeperResult.latestTestnetLedger.toLocaleString("en-US")}
                </span>
                <span>
                  {String(keeperResult.evaluatedAssets)} assets checked,{" "}
                  {String(keeperResult.alerts.length)} alerts
                </span>
              </div>
              <div className="text-ink-2">
                Webhook:{" "}
                {keeperResult.webhook.attempted
                  ? keeperResult.webhook.ok
                    ? `Delivered (${keeperResult.webhook.provider ?? "generic"} HTTP ${String(keeperResult.webhook.status)})`
                    : `Failed (${keeperResult.webhook.error ?? "unknown error"})`
                  : "Skipped (no URL entered)"}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
