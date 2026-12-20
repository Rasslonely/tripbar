import { Keypair, Networks, rpc, StrKey } from "@stellar/stellar-sdk";
import { type EnvRecord, loadPublicConfig } from "@tripbar/shared/config";
import { readDeploymentsManifest } from "@tripbar/shared/schemas";
import { evaluateAssetGuard, type GuardVerdict } from "./guard";
import { buildTestnetExplorerUrl, pollTransactionBounded } from "./relayer";
import { getTelemetrySnapshot } from "./risk";
import { buildPermissionlessCheckpointTx } from "./tx-builder";

export const LOW_TTL_KEEPER_THRESHOLD_LEDGERS = 50_000;
export const WEBHOOK_TIMEOUT_MS = 5_000;

export interface KeeperAlert {
  readonly assetId: string;
  readonly symbol: string;
  readonly severity: "HALT" | "CAUTION" | "LOW_TTL";
  readonly summary: string;
}

export interface KeeperOnChainAction {
  readonly assetId: string;
  readonly symbol: string;
  readonly action: "record_checkpoint";
  readonly status: "SUBMITTED" | "SKIPPED" | "FAILED";
  readonly txHash: string | null;
  readonly explorerUrl: string | null;
  readonly reason: string;
}

export interface KeeperWebhookDelivery {
  readonly attempted: boolean;
  readonly ok: boolean;
  readonly status: number | null;
  readonly provider: "discord" | "slack" | "generic" | null;
  readonly error: string | null;
}

export interface KeeperAlertSummary {
  readonly checkedAt: string;
  readonly latestTestnetLedger: number;
  readonly snapshotHash: string;
  readonly alerts: readonly KeeperAlert[];
  readonly onChainActions: readonly KeeperOnChainAction[];
}

export interface KeeperCycleReport {
  readonly checkedAt: string;
  readonly latestTestnetLedger: number;
  readonly snapshotHash: string;
  readonly evaluatedAssets: number;
  readonly verdicts: readonly GuardVerdict[];
  readonly alerts: readonly KeeperAlert[];
  readonly onChainActions: readonly KeeperOnChainAction[];
  readonly webhook: KeeperWebhookDelivery;
}

export class InvalidWebhookUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidWebhookUrlError";
  }
}

function isBlockedIpv4(hostname: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) {
    return false;
  }
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (a === 0 || a === 10 || a === 127) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  return false;
}

/**
 * Validates outbound keeper alert webhook URLs with strict SSRF defenses:
 * HTTPS only, no embedded credentials, no localhost / RFC1918 / link-local / IPv6 loopback hosts.
 */
export function validateWebhookUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    throw new InvalidWebhookUrlError("Webhook URL cannot be empty.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidWebhookUrlError("Webhook URL must be a valid URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new InvalidWebhookUrlError("Webhook URL must use https:// protocol.");
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new InvalidWebhookUrlError("Webhook URL must not include embedded credentials.");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    throw new InvalidWebhookUrlError("Webhook host cannot target local or internal domains.");
  }

  const unbracketed = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (
    unbracketed === "::1" ||
    unbracketed === "::" ||
    unbracketed.startsWith("fc") ||
    unbracketed.startsWith("fd") ||
    unbracketed.startsWith("fe80:") ||
    unbracketed.startsWith("::ffff:127.")
  ) {
    throw new InvalidWebhookUrlError("Webhook host cannot target loopback or private IPv6 space.");
  }

  if (isBlockedIpv4(host)) {
    throw new InvalidWebhookUrlError(
      "Webhook host cannot target private or link-local IPv4 space.",
    );
  }

  return parsed;
}

function detectWebhookProvider(url: URL): "discord" | "slack" | "generic" {
  const host = url.hostname.toLowerCase();
  if (host === "discord.com" || host === "discordapp.com" || host.endsWith(".discord.com")) {
    return "discord";
  }
  if (host === "hooks.slack.com") {
    return "slack";
  }
  return "generic";
}

export function formatWebhookPayload(
  targetUrl: URL,
  summary: KeeperAlertSummary,
): { readonly provider: "discord" | "slack" | "generic"; readonly body: Record<string, unknown> } {
  const provider = detectWebhookProvider(targetUrl);
  const topLines = summary.alerts
    .slice(0, 6)
    .map((item) => `- [${item.severity}] ${item.symbol}: ${item.summary}`);
  const headerLine =
    summary.alerts.length > 0
      ? `Tripbar Keeper detected ${String(summary.alerts.length)} alert(s) at Testnet ledger #${summary.latestTestnetLedger.toLocaleString("en-US")}`
      : `Tripbar Keeper heartbeat healthy at Testnet ledger #${summary.latestTestnetLedger.toLocaleString("en-US")}`;
  const text = [headerLine, ...topLines, `Snapshot: ${summary.snapshotHash.slice(0, 12)}`].join(
    "\n",
  );

  if (provider === "discord") {
    return {
      provider,
      body: {
        username: "Tripbar Keeper",
        content: text,
      },
    };
  }
  if (provider === "slack") {
    return {
      provider,
      body: {
        text,
      },
    };
  }
  return {
    provider,
    body: {
      source: "tripbar-keeper",
      ...summary,
    },
  };
}

export async function dispatchKeeperWebhook(
  rawUrl: string,
  summary: KeeperAlertSummary,
  opts?: {
    readonly fetchFn?: typeof fetch;
    readonly timeoutMs?: number;
  },
): Promise<KeeperWebhookDelivery> {
  let targetUrl: URL;
  try {
    targetUrl = validateWebhookUrl(rawUrl);
  } catch (error) {
    return {
      attempted: false,
      ok: false,
      status: null,
      provider: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  const { provider, body } = formatWebhookPayload(targetUrl, summary);
  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? WEBHOOK_TIMEOUT_MS;

  try {
    const response = await fetchFn(targetUrl.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return {
      attempted: true,
      ok: response.ok,
      status: response.status,
      provider,
      error: response.ok ? null : `Webhook HTTP ${String(response.status)}`,
    };
  } catch (error) {
    return {
      attempted: true,
      ok: false,
      status: null,
      provider,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function readFirstRelayerKeypair(env: EnvRecord): Keypair | null {
  const raw = env.RELAYER_SECRET_KEYS?.trim();
  if (!raw) {
    return null;
  }
  const firstSeed = raw
    .split(",")
    .map((item) => item.trim())
    .find((item) => item.length > 0);
  if (!firstSeed || !StrKey.isValidEd25519SecretSeed(firstSeed)) {
    return null;
  }
  return Keypair.fromSecret(firstSeed);
}

/**
 * Executes one active Tripbar Keeper cycle:
 * 1) Fetches fresh multi-source telemetry across Reflector, public spot, Horizon SDEX, and Soroban TTLs.
 * 2) Evaluates machine-readable guard verdicts and emits HALT / CAUTION / LOW_TTL alerts.
 * 3) Optionally submits permissionless `record_checkpoint` on Testnet when TTL < 50,000 ledgers (or forced).
 * 4) Optionally sends an SSRF-checked HTTPS webhook notification (Discord, Slack, or JSON).
 */
export async function runKeeperCycle(opts?: {
  readonly env?: EnvRecord;
  readonly manifestPath?: string;
  readonly webhookUrl?: string | null;
  readonly executeOnChain?: boolean;
  readonly forceCheckpoint?: boolean;
  readonly fetchFn?: typeof fetch;
}): Promise<KeeperCycleReport> {
  const env = opts?.env ?? process.env;
  const publicCfg = loadPublicConfig(env);
  const manifest = readDeploymentsManifest(opts?.manifestPath);
  const oracleId = publicCfg.tripbarContracts.oracleId ?? manifest?.contracts.tripbarOracle ?? null;

  const snapshot = await getTelemetrySnapshot({
    env,
    forceRefresh: true,
    ...(opts?.manifestPath !== undefined ? { manifestPath: opts.manifestPath } : {}),
    ...(opts?.fetchFn !== undefined ? { fetchFn: opts.fetchFn } : {}),
  });

  const verdicts = snapshot.assets.map((asset) =>
    evaluateAssetGuard(asset, {
      oracleId,
      snapshotHash: snapshot.snapshotHash,
      evaluatedAt: snapshot.generatedAt,
    }),
  );

  const alerts: KeeperAlert[] = [];
  for (const verdict of verdicts) {
    if (verdict.verdict === "HALT") {
      alerts.push({
        assetId: verdict.assetId,
        symbol: verdict.symbol,
        severity: "HALT",
        summary: verdict.reasons.join(" "),
      });
    } else if (verdict.verdict === "CAUTION") {
      alerts.push({
        assetId: verdict.assetId,
        symbol: verdict.symbol,
        severity: "CAUTION",
        summary: verdict.reasons.join(" "),
      });
    }
    if (
      verdict.oracleTtlLedgers !== null &&
      verdict.oracleTtlLedgers < LOW_TTL_KEEPER_THRESHOLD_LEDGERS &&
      verdict.onChainProtected
    ) {
      alerts.push({
        assetId: verdict.assetId,
        symbol: verdict.symbol,
        severity: "LOW_TTL",
        summary: `Remaining Soroban TTL ${verdict.oracleTtlLedgers.toLocaleString("en-US")} ledgers (< 50,000 threshold).`,
      });
    }
  }

  const onChainActions: KeeperOnChainAction[] = [];
  if (opts?.executeOnChain && oracleId) {
    const channelSigner = readFirstRelayerKeypair(env);
    const targets = verdicts.filter(
      (item) =>
        item.onChainProtected &&
        (opts.forceCheckpoint ||
          (item.oracleTtlLedgers !== null &&
            item.oracleTtlLedgers < LOW_TTL_KEEPER_THRESHOLD_LEDGERS)),
    );

    if (!channelSigner) {
      for (const target of targets) {
        onChainActions.push({
          assetId: target.assetId,
          symbol: target.symbol,
          action: "record_checkpoint",
          status: "SKIPPED",
          txHash: null,
          explorerUrl: null,
          reason: "RELAYER_SECRET_KEYS not configured; skipped on-chain checkpoint.",
        });
      }
    } else {
      const server = new rpc.Server(publicCfg.urls.testnetRpc, {
        allowHttp: publicCfg.urls.testnetRpc.startsWith("http://"),
      });
      for (const target of targets) {
        try {
          const built = await buildPermissionlessCheckpointTx({
            server,
            channelPubkey: channelSigner.publicKey(),
            oracleId,
            assetSymbol: target.symbol,
            networkPassphrase: Networks.TESTNET,
          });
          built.transaction.sign(channelSigner);
          const sent = await server.sendTransaction(built.transaction);
          if (sent.status === "ERROR") {
            throw new Error("Soroban RPC rejected record_checkpoint transaction");
          }
          await pollTransactionBounded(server, sent.hash, { maxWaitMs: 12_000 });
          onChainActions.push({
            assetId: target.assetId,
            symbol: target.symbol,
            action: "record_checkpoint",
            status: "SUBMITTED",
            txHash: sent.hash,
            explorerUrl: buildTestnetExplorerUrl(sent.hash),
            reason: "Permissionless checkpoint submitted and TTL extended on Testnet.",
          });
        } catch (error) {
          onChainActions.push({
            assetId: target.assetId,
            symbol: target.symbol,
            action: "record_checkpoint",
            status: "FAILED",
            txHash: null,
            explorerUrl: null,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  }

  const resolvedWebhookUrl =
    opts?.webhookUrl?.trim() || env.TRIPBAR_ALERT_WEBHOOK_URL?.trim() || null;

  const webhook: KeeperWebhookDelivery = resolvedWebhookUrl
    ? await dispatchKeeperWebhook(
        resolvedWebhookUrl,
        {
          checkedAt: snapshot.generatedAt,
          latestTestnetLedger: snapshot.latestTestnetLedger,
          snapshotHash: snapshot.snapshotHash,
          alerts,
          onChainActions,
        },
        opts?.fetchFn ? { fetchFn: opts.fetchFn } : undefined,
      )
    : {
        attempted: false,
        ok: true,
        status: null,
        provider: null,
        error: null,
      };

  return {
    checkedAt: snapshot.generatedAt,
    latestTestnetLedger: snapshot.latestTestnetLedger,
    snapshotHash: snapshot.snapshotHash,
    evaluatedAssets: verdicts.length,
    verdicts,
    alerts,
    onChainActions,
    webhook,
  };
}
