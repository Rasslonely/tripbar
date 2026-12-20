import { randomUUID } from "node:crypto";
import { Keypair, Networks, rpc, scValToNative, type Transaction } from "@stellar/stellar-sdk";
import {
  type EnvRecord,
  loadPublicConfig,
  loadRedisConfig,
  loadRelayerConfig,
  type RelayerConfig,
} from "@tripbar/shared/config";
import {
  type ReplayProofResult,
  ReplayProofResultSchema,
  type ReplayScenario,
  readDeploymentsManifest,
} from "@tripbar/shared/schemas";
import { Redis } from "@upstash/redis";
import { z } from "zod";
import { DEFAULT_FEED_TIMEOUT_MS, fetchReflectorPrices, withTimeout } from "./feeds";
import { fetchContractTtlLedgers } from "./horizon-ttl";
import { TELEMETRY_CACHE_KEY } from "./risk";
import {
  type BuiltSorobanTx,
  buildSandboxReplayTx,
  buildSandboxResetTx,
  InvalidTxInputError,
  parseBorrowVerdict,
} from "./tx-builder";

export const CHANNEL_LEASE_KEY_PREFIX = "tripbar:channel:lease:";
export const CHANNEL_LEASE_TTL_MS = 20_000;
export const MIN_CHANNEL_BALANCE_XLM = 50;
export const SERVERLESS_POLL_BUDGET_MS = 8_500;
export const CLI_POLL_BUDGET_MS = 18_000;
export const OZ_CHANNELS_TIMEOUT_MS = 4_000;
export const POLL_BACKOFF_SCHEDULE_MS = [500, 800, 1_200, 1_500] as const;

export const RELEASE_LEASE_LUA =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

export class ChannelBusyError extends Error {
  readonly httpStatus = 429;
  readonly code = "CHANNEL_BUSY";

  constructor(message = "All Testnet relayer channel accounts are currently busy") {
    super(message);
    this.name = "ChannelBusyError";
  }
}

export class FriendbotTopupRequiredError extends Error {
  readonly httpStatus = 503;
  readonly code = "FRIEND_BOT_TOPUP_REQUIRED";
  readonly channelPubkey: string;
  readonly balanceXlm: number;

  constructor(channelPubkey: string, balanceXlm: number) {
    super(
      `FRIEND_BOT_TOPUP_REQUIRED: Channel account ${channelPubkey} has ${balanceXlm.toFixed(2)} XLM (< ${String(MIN_CHANNEL_BALANCE_XLM)} XLM)`,
    );
    this.name = "FriendbotTopupRequiredError";
    this.channelPubkey = channelPubkey;
    this.balanceXlm = balanceXlm;
  }
}

export class PollTimeoutError extends Error {
  readonly httpStatus = 504;
  readonly code = "POLL_TIMEOUT";
  readonly txHash: string;

  constructor(txHash: string, maxWaitMs: number) {
    super(`Transaction ${txHash} did not confirm within ${String(maxWaitMs)}ms budget`);
    this.name = "PollTimeoutError";
    this.txHash = txHash;
  }
}

export class RelayerSubmissionError extends Error {
  readonly httpStatus = 502;
  readonly code = "RELAYER_SUBMISSION_FAILED";

  constructor(message: string) {
    super(message);
    this.name = "RelayerSubmissionError";
  }
}

export interface RedisLeaseStore {
  set(key: string, value: string, opts: { px: number; nx: true }): Promise<unknown>;
  eval(script: string, keys: string[], args: string[]): Promise<unknown>;
  del?(key: string): Promise<unknown>;
}

export interface ChannelLease {
  readonly slotIndex: number;
  readonly key: string;
  readonly token: string;
}

export interface RelayerRpcClient {
  sendTransaction(tx: Transaction): Promise<rpc.Api.SendTransactionResponse>;
  getTransaction(hash: string): Promise<rpc.Api.GetTransactionResponse>;
}

export interface RelayResult {
  readonly txHash: string;
  readonly explorerUrl: string;
  readonly submittedVia: "oz_channels" | "channel_pool";
  readonly attempts: number;
  readonly transactionResult: rpc.Api.GetSuccessfulTransactionResponse;
}

const OzChannelsResponseSchema = z.object({
  hash: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .optional(),
  txHash: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .optional(),
});

export function formatChannelLeaseKey(slotIndex: number): string {
  return `${CHANNEL_LEASE_KEY_PREFIX}${String(slotIndex)}`;
}

export function buildTestnetExplorerUrl(txHash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

/**
 * Acquires an exclusive Redis lease (`SET key token PX 20000 NX`) across channel pool slots `0..slotCount-1`.
 */
export async function acquireChannelLease(
  store: RedisLeaseStore,
  slotCount: number,
): Promise<ChannelLease> {
  if (slotCount <= 0) {
    throw new RelayerSubmissionError("Channel pool has 0 configured accounts");
  }
  const token = randomUUID();
  for (let slotIndex = 0; slotIndex < slotCount; slotIndex += 1) {
    const key = formatChannelLeaseKey(slotIndex);
    const acquired = await store.set(key, token, {
      px: CHANNEL_LEASE_TTL_MS,
      nx: true,
    });
    if (acquired === "OK") {
      return { slotIndex, key, token };
    }
  }
  throw new ChannelBusyError();
}

/**
 * Releases a Redis channel lease atomically via Lua compare-and-delete.
 */
export async function releaseChannelLease(
  store: RedisLeaseStore,
  lease: ChannelLease,
): Promise<boolean> {
  const res = await store.eval(RELEASE_LEASE_LUA, [lease.key], [lease.token]);
  return Number(res) === 1;
}

/**
 * Polls `getTransaction(txHash)` using bounded exponential backoff strictly capped at `maxWaitMs`.
 */
export async function pollTransactionBounded(
  rpcClient: Pick<RelayerRpcClient, "getTransaction">,
  txHash: string,
  opts?: {
    readonly maxWaitMs?: number;
    readonly sleepFn?: (ms: number) => Promise<void>;
    readonly nowMs?: () => number;
  },
): Promise<rpc.Api.GetSuccessfulTransactionResponse> {
  const maxWaitMs = opts?.maxWaitMs ?? SERVERLESS_POLL_BUDGET_MS;
  const sleepFn = opts?.sleepFn ?? defaultSleep;
  const nowMs = opts?.nowMs ?? Date.now;
  const startMs = nowMs();

  for (let attempt = 0; ; attempt += 1) {
    const elapsed = nowMs() - startMs;
    const remainingForCall = Math.max(250, maxWaitMs - elapsed);
    const res = await withTimeout(
      rpcClient.getTransaction(txHash),
      Math.min(4_000, remainingForCall),
      `getTransaction(${txHash.slice(0, 8)})`,
    );

    if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return res;
    }
    if (res.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new RelayerSubmissionError(`Testnet transaction ${txHash} failed on-chain`);
    }

    const elapsedAfterCall = nowMs() - startMs;
    const remaining = maxWaitMs - elapsedAfterCall;
    if (remaining <= 0) {
      throw new PollTimeoutError(txHash, maxWaitMs);
    }

    const scheduleDelay =
      POLL_BACKOFF_SCHEDULE_MS[Math.min(attempt, POLL_BACKOFF_SCHEDULE_MS.length - 1)] ?? 1_500;
    const sleepMs = Math.min(scheduleDelay, remaining);
    if (sleepMs <= 0) {
      throw new PollTimeoutError(txHash, maxWaitMs);
    }
    await sleepFn(sleepMs);
  }
}

async function checkChannelBalanceXlm(
  channelPubkey: string,
  horizonUrl: string,
  fetchFn: typeof fetch,
): Promise<number> {
  const url = `${horizonUrl.replace(/\/+$/, "")}/accounts/${encodeURIComponent(channelPubkey)}`;
  const res = await fetchFn(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(DEFAULT_FEED_TIMEOUT_MS),
  });
  if (res.status === 404) {
    return 0;
  }
  if (!res.ok) {
    throw new RelayerSubmissionError(
      `Horizon channel balance check failed with HTTP ${String(res.status)}`,
    );
  }
  const data = (await res.json()) as {
    balances?: Array<{ asset_type?: string; balance?: string }>;
  };
  const native = data.balances?.find((b) => b.asset_type === "native");
  const balance = native?.balance ? Number(native.balance) : 0;
  return Number.isFinite(balance) ? balance : 0;
}

async function submitViaOzChannels(opts: {
  readonly ozChannelsUrl: string;
  readonly ozChannelsApiKey: string;
  readonly innerXdr: string;
  readonly fetchFn: typeof fetch;
}): Promise<
  | { readonly ok: true; readonly txHash: string }
  | { readonly ok: false; readonly retryable: boolean; readonly reason: string }
> {
  const endpoint = `${opts.ozChannelsUrl.replace(/\/+$/, "")}/v1/transactions`;
  try {
    const res = await opts.fetchFn(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${opts.ozChannelsApiKey}`,
      },
      body: JSON.stringify({
        xdr: opts.innerXdr,
        network: "testnet",
      }),
      signal: AbortSignal.timeout(OZ_CHANNELS_TIMEOUT_MS),
    });

    if (res.status >= 500 || res.status === 429) {
      return {
        ok: false,
        retryable: true,
        reason: `OZ_HTTP_${String(res.status)}`,
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        retryable: false,
        reason: `OZ_HTTP_${String(res.status)}`,
      };
    }

    const json: unknown = await res.json();
    const parsed = OzChannelsResponseSchema.safeParse(json);
    const txHash = parsed.success ? (parsed.data.hash ?? parsed.data.txHash) : undefined;
    if (!txHash) {
      return {
        ok: false,
        retryable: true,
        reason: "OZ_MISSING_TX_HASH",
      };
    }
    return { ok: true, txHash };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      retryable: true,
      reason: `OZ_NETWORK_ERROR: ${msg}`,
    };
  }
}

/**
 * Submits a Soroban transaction via OpenZeppelin Channels (when configured) with transparent
 * fallback to a Redis-leased 3-account Testnet channel pool, single `txBadSeq` retry,
 * `< 50 XLM` guard, and bounded `pollTransactionBounded`.
 */
export async function relayTransaction(opts: {
  readonly relayerConfig: RelayerConfig;
  readonly horizonUrl: string;
  readonly rpcClient: RelayerRpcClient;
  readonly leaseStore?: RedisLeaseStore | null;
  readonly fetchFn?: typeof fetch;
  readonly sleepFn?: (ms: number) => Promise<void>;
  readonly nowMs?: () => number;
  readonly maxWaitMs?: number;
  readonly buildTx: (channelPubkey: string) => Promise<BuiltSorobanTx>;
}): Promise<RelayResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const sleepFn = opts.sleepFn ?? defaultSleep;
  const nowMs = opts.nowMs ?? Date.now;
  const maxWaitMs = opts.maxWaitMs ?? SERVERLESS_POLL_BUDGET_MS;

  if (opts.relayerConfig.ozChannelsApiKey !== null) {
    const ozChannelPub = opts.relayerConfig.relayerSecretKeys[0]
      ? Keypair.fromSecret(opts.relayerConfig.relayerSecretKeys[0]).publicKey()
      : Keypair.random().publicKey();
    const ozBuilt = await opts.buildTx(ozChannelPub);
    const ozRes = await submitViaOzChannels({
      ozChannelsUrl: opts.relayerConfig.ozChannelsUrl,
      ozChannelsApiKey: opts.relayerConfig.ozChannelsApiKey,
      innerXdr: ozBuilt.innerXdr,
      fetchFn,
    });

    if (ozRes.ok) {
      const txResult = await pollTransactionBounded(opts.rpcClient, ozRes.txHash, {
        maxWaitMs,
        sleepFn,
        nowMs,
      });
      return {
        txHash: ozRes.txHash,
        explorerUrl: buildTestnetExplorerUrl(ozRes.txHash),
        submittedVia: "oz_channels",
        attempts: 1,
        transactionResult: txResult,
      };
    }

    if (!ozRes.retryable || opts.relayerConfig.relayerSecretKeys.length === 0) {
      throw new RelayerSubmissionError(`OZ Channels submission failed (${ozRes.reason})`);
    }
  }

  const keys = opts.relayerConfig.relayerSecretKeys;
  if (keys.length === 0) {
    throw new RelayerSubmissionError("No RELAYER_SECRET_KEYS configured for channel pool");
  }

  const leaseStore = opts.leaseStore ?? null;
  const lease = leaseStore !== null ? await acquireChannelLease(leaseStore, keys.length) : null;
  const slotIndex = lease?.slotIndex ?? 0;
  const channelSeed = keys[slotIndex];
  if (!channelSeed) {
    if (lease && leaseStore) {
      await releaseChannelLease(leaseStore, lease);
    }
    throw new RelayerSubmissionError(`Missing channel key for slot ${String(slotIndex)}`);
  }

  const channelKeypair = Keypair.fromSecret(channelSeed);
  const channelPubkey = channelKeypair.publicKey();

  try {
    const balanceXlm = await checkChannelBalanceXlm(channelPubkey, opts.horizonUrl, fetchFn);
    if (balanceXlm < MIN_CHANNEL_BALANCE_XLM) {
      throw new FriendbotTopupRequiredError(channelPubkey, balanceXlm);
    }

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const built = await opts.buildTx(channelPubkey);
      built.transaction.sign(channelKeypair);

      let sendRes = await opts.rpcClient.sendTransaction(built.transaction);
      for (let retry = 0; sendRes.status === "TRY_AGAIN_LATER" && retry < 2; retry += 1) {
        await sleepFn(1_000);
        sendRes = await opts.rpcClient.sendTransaction(built.transaction);
      }

      if (sendRes.status === "ERROR") {
        const errType = sendRes.errorResult?.result.type ?? "UNKNOWN_ERROR";
        if (attempt === 1 && errType === "txBadSeq") {
          continue;
        }
        throw new RelayerSubmissionError(`Testnet sendTransaction rejected (${errType})`);
      }

      if (sendRes.status === "TRY_AGAIN_LATER") {
        throw new RelayerSubmissionError("Testnet sendTransaction remained TRY_AGAIN_LATER");
      }

      const txResult = await pollTransactionBounded(opts.rpcClient, sendRes.hash, {
        maxWaitMs,
        sleepFn,
        nowMs,
      });

      return {
        txHash: sendRes.hash,
        explorerUrl: buildTestnetExplorerUrl(sendRes.hash),
        submittedVia: "channel_pool",
        attempts: attempt,
        transactionResult: txResult,
      };
    }

    throw new RelayerSubmissionError("Relayer exhausted sequence retry");
  } finally {
    if (lease && leaseStore) {
      try {
        await releaseChannelLease(leaseStore, lease);
      } catch (releaseError) {
        const msg = releaseError instanceof Error ? releaseError.message : String(releaseError);
        console.warn(
          JSON.stringify({ event: "channel_lease_release_failed", key: lease.key, msg }),
        );
      }
    }
  }
}

function resolveSandboxAssetSymbol(assetId: string): {
  readonly assetSymbol: "EURC" | "XLM";
  readonly reflectorContractType: "fx" | "crypto";
  readonly reflectorSymbol: "EUR" | "XLM";
} {
  const upper = assetId.trim().toUpperCase();
  if (upper === "EURC" || upper.startsWith("EURC:")) {
    return {
      assetSymbol: "EURC",
      reflectorContractType: "fx",
      reflectorSymbol: "EUR",
    };
  }
  if (upper === "XLM" || upper.startsWith("XLM:")) {
    return {
      assetSymbol: "XLM",
      reflectorContractType: "crypto",
      reflectorSymbol: "XLM",
    };
  }
  throw new InvalidTxInputError(
    `Unsupported sandbox assetId "${assetId}"; expected EURC:TESTNET_FX or XLM:native`,
  );
}

/**
 * Executes an atomic single-tx YieldBlox-pattern spike, stale-feed trip, or circuit reset on Testnet
 * and invalidates the cached telemetry snapshot in Redis.
 */
export async function executeSponsoredReplay(opts: {
  readonly scenario: ReplayScenario;
  readonly assetId: string;
  readonly env?: EnvRecord;
  readonly mode?: "serverless" | "cli";
  readonly manifestPath?: string;
}): Promise<ReplayProofResult> {
  const env = opts.env ?? process.env;
  const publicCfg = loadPublicConfig(env);
  const relayerCfg = loadRelayerConfig(env);
  const redisCfg = loadRedisConfig(env);
  const manifest = readDeploymentsManifest(opts.manifestPath);

  const oracleId = publicCfg.tripbarContracts.oracleId ?? manifest?.contracts.tripbarOracle ?? null;
  const chaosFeedId =
    publicCfg.tripbarContracts.chaosFeedId ?? manifest?.contracts.tripbarChaosFeed ?? null;
  const blendProbeId =
    publicCfg.tripbarContracts.blendProbeId ?? manifest?.contracts.tripbarBlendProbe ?? null;

  if (!oracleId || !chaosFeedId || !blendProbeId) {
    throw new RelayerSubmissionError(
      "Tripbar Testnet contract IDs missing; run pnpm bootstrap:testnet or set NEXT_PUBLIC_TRIPBAR_*",
    );
  }

  const assetInfo = resolveSandboxAssetAsset(opts.assetId, publicCfg);
  const server = new rpc.Server(publicCfg.urls.testnetRpc, {
    allowHttp: publicCfg.urls.testnetRpc.startsWith("http://"),
  });
  const guardianKeypair = Keypair.fromSecret(relayerCfg.sandboxGuardianSecretKey);
  const redis = redisCfg ? new Redis({ url: redisCfg.restUrl, token: redisCfg.restToken }) : null;

  const [reflectorReadings, latestLedger] = await Promise.all([
    fetchReflectorPrices({
      rpcUrl: publicCfg.urls.testnetRpc,
      contractId: assetInfo.reflectorContractId,
      symbols: [assetInfo.reflectorSymbol],
      networkPassphrase: Networks.TESTNET,
    }),
    withTimeout(server.getLatestLedger(), 6_000, "getLatestLedger(replay)"),
  ]);

  const liveReflector = reflectorReadings[0];
  if (!liveReflector?.ok) {
    throw new RelayerSubmissionError(
      `Live Testnet Reflector ${assetInfo.reflectorSymbol} unavailable before replay`,
    );
  }

  const closeTimeRaw = latestLedger.closeTime
    ? Number(latestLedger.closeTime)
    : Math.floor(Date.now() / 1000);
  const ledgerTs = BigInt(
    Number.isFinite(closeTimeRaw) ? closeTimeRaw : Math.floor(Date.now() / 1000),
  );

  const isEurc = assetInfo.assetSymbol === "EURC";
  const collateralAmount = isEurc ? 10_000_000_000n : 100_000_000_000n;
  const borrowUsd1e7 =
    opts.scenario === "YIELD_BLOX_100X"
      ? isEurc
        ? 500_000_000_000n
        : 50_000_000_000n
      : 5_000_000_000n;

  const maxWaitMs = opts.mode === "cli" ? CLI_POLL_BUDGET_MS : SERVERLESS_POLL_BUDGET_MS;
  const relayRes = await relayTransaction({
    relayerConfig: relayerCfg,
    horizonUrl: publicCfg.urls.horizonTestnet,
    rpcClient: server,
    leaseStore: redis,
    maxWaitMs,
    buildTx: (channelPubkey) => {
      if (opts.scenario === "RESET") {
        return buildSandboxResetTx({
          server,
          channelPubkey,
          guardianKeypair,
          blendProbeId,
          chaosFeedId,
          oracleId,
          assetSymbol: assetInfo.assetSymbol,
          healPrice1e14: liveReflector.price1e14,
          healTs: ledgerTs,
        });
      }

      const spikePrice1e14 =
        opts.scenario === "YIELD_BLOX_100X"
          ? isEurc
            ? 10_000_000_000_000_000n
            : liveReflector.price1e14 * 100n
          : liveReflector.price1e14;
      const spikeTs = opts.scenario === "STALE_FEED" ? ledgerTs - 7_200n : ledgerTs;

      return buildSandboxReplayTx({
        server,
        channelPubkey,
        callerKeypair: guardianKeypair,
        blendProbeId,
        chaosFeedId,
        oracleId,
        assetSymbol: assetInfo.assetSymbol,
        spikePrice1e14,
        spikeTs,
        collateralAmount,
        borrowUsd1e7,
      });
    },
  });

  if (redis !== null) {
    try {
      await redis.del(TELEMETRY_CACHE_KEY);
    } catch (cacheErr) {
      const msg = cacheErr instanceof Error ? cacheErr.message : String(cacheErr);
      console.warn(JSON.stringify({ event: "telemetry_cache_invalidate_failed", msg }));
    }
  }

  let ttlLedgersAfter = 518_400;
  try {
    const ttlInfo = await fetchContractTtlLedgers({
      rpcUrl: publicCfg.urls.testnetRpc,
      contractIds: [oracleId],
      timeoutMs: 4_000,
    });
    ttlLedgersAfter = ttlInfo.ttlByContract.get(oracleId) ?? ttlLedgersAfter;
  } catch (ttlErr) {
    const msg = ttlErr instanceof Error ? ttlErr.message : String(ttlErr);
    console.warn(JSON.stringify({ event: "post_replay_ttl_check_failed", msg }));
  }

  const rawRet = relayRes.transactionResult.returnValue
    ? scValToNative(relayRes.transactionResult.returnValue)
    : null;
  const retRec = (rawRet && typeof rawRet === "object" ? rawRet : {}) as Record<string, unknown>;

  if (opts.scenario === "RESET") {
    const circuitTripped = Boolean(retRec.is_tripped);
    return ReplayProofResultSchema.parse({
      scenario: opts.scenario,
      assetId: opts.assetId,
      txHash: relayRes.txHash,
      explorerUrl: relayRes.explorerUrl,
      observedSpreadBps: Number(retRec.observed_spread_bps ?? 0),
      circuitTripped,
      unprotectedBorrowOutcome: "RESTORED (BASELINE)",
      tripbarBorrowOutcome: circuitTripped ? "BLOCKED (SAFE)" : "ARMED (HEALTHY)",
      ttlLedgersAfter,
      executedAt: new Date().toISOString(),
    });
  }

  const circuitRec = (
    retRec.circuit && typeof retRec.circuit === "object" ? retRec.circuit : {}
  ) as Record<string, unknown>;
  const unprotected = parseBorrowVerdict(retRec.unprotected);
  const tripbar = parseBorrowVerdict(retRec.tripbar);

  return ReplayProofResultSchema.parse({
    scenario: opts.scenario,
    assetId: opts.assetId,
    txHash: relayRes.txHash,
    explorerUrl: relayRes.explorerUrl,
    observedSpreadBps: Number(circuitRec.observed_spread_bps ?? 0),
    circuitTripped: Boolean(circuitRec.is_tripped),
    unprotectedBorrowOutcome: unprotected.approved
      ? "APPROVED (DRAINED)"
      : `REJECTED (${unprotected.rejectReason})`,
    tripbarBorrowOutcome: tripbar.approved ? "APPROVED" : `BLOCKED (${tripbar.rejectReason})`,
    ttlLedgersAfter,
    executedAt: new Date().toISOString(),
  });
}

function resolveSandboxAssetAsset(
  assetId: string,
  publicCfg: ReturnType<typeof loadPublicConfig>,
): {
  readonly assetSymbol: "EURC" | "XLM";
  readonly reflectorContractId: string;
  readonly reflectorSymbol: "EUR" | "XLM";
} {
  const base = resolveSandboxAssetSymbol(assetId);
  return {
    assetSymbol: base.assetSymbol,
    reflectorContractId:
      base.reflectorContractType === "fx"
        ? publicCfg.reflectorTestnet.fxId
        : publicCfg.reflectorTestnet.cryptoId,
    reflectorSymbol: base.reflectorSymbol,
  };
}
