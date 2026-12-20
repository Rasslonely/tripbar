import { existsSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  Account,
  Contract,
  Keypair,
  Networks,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { type EnvRecord, loadPublicConfig } from "@tripbar/shared/config";
import {
  normalizePriceTo1e14,
  normalizePythPriceTo1e14,
  price1e14ToUsdNumber,
} from "@tripbar/shared/normalize";
import { z } from "zod";

export const DEFAULT_PROBE_TIMEOUT_MS = 4_500;
export const DEFAULT_RPC_PROBE_TIMEOUT_MS = 9_000;
export const DEFAULT_REFLECTOR_MAX_STALENESS_SECS = 1_800;
export const DEFAULT_PYTH_CRYPTO_MAX_STALENESS_SECS = 3_600;
export const DEFAULT_PYTH_FX_MAX_STALENESS_SECS = 72 * 3_600;

export interface ProbeFailure {
  readonly ok: false;
  readonly reason: string;
}

export interface ReflectorProbeSuccess {
  readonly ok: true;
  readonly contractId: string;
  readonly symbol: string;
  readonly decimals: number;
  readonly rawPrice: string;
  readonly price1e14: string;
  readonly usdPrice: number;
  readonly timestamp: number;
  readonly ageSecs: number;
}

export type ReflectorProbeResult =
  ReflectorProbeSuccess | (ProbeFailure & { readonly symbol: string; readonly contractId: string });

export type PythFeedStatus = "LIVE" | "UNCONFIGURED" | "AUTH_REQUIRED" | "DEGRADED";

export interface PythFeedSuccess {
  readonly ok: true;
  readonly status: "LIVE";
  readonly key: string;
  readonly feedId: string;
  readonly price1e14: string;
  readonly usdPrice: number;
  readonly timestamp: number;
  readonly ageSecs: number;
}

export type PythFeedResult =
  | PythFeedSuccess
  | (ProbeFailure & {
      readonly status: Exclude<PythFeedStatus, "LIVE">;
      readonly key: string;
      readonly feedId: string;
    });

export interface RwaFlagsSuccess {
  readonly ok: true;
  readonly assetCode: string;
  readonly assetIssuer: string;
  readonly authorizedAccounts: number;
  readonly flags: {
    readonly authRequired: boolean;
    readonly authRevocable: boolean;
    readonly authClawbackEnabled: boolean;
  };
}

export type RwaFlagsProbeResult =
  RwaFlagsSuccess | (ProbeFailure & { readonly assetCode: string; readonly assetIssuer: string });

export interface LiveFeedsProbeReport {
  readonly probedAt: string;
  readonly protocolVersion: number;
  readonly latestTestnetLedger: number;
  readonly ledgerCloseTime: number;
  readonly mainnetProtocolVersion: number;
  readonly latestMainnetLedger: number;
  readonly reflectorFeeds: readonly ReflectorProbeResult[];
  readonly mainnetReflectorFeeds: readonly ReflectorProbeResult[];
  readonly pythConfigured: boolean;
  readonly pythFeeds: readonly PythFeedResult[];
  readonly mainnetRwa: RwaFlagsProbeResult;
  readonly allPassed: boolean;
}

const PythParsedItemSchema = z.object({
  id: z.string().min(1),
  price: z.object({
    price: z.string().regex(/^-?\d+$/),
    expo: z.number().int(),
    publish_time: z.number().int().nonnegative(),
  }),
});

const PythLatestResponseSchema = z.object({
  parsed: z.array(PythParsedItemSchema),
});

const HorizonAssetRecordSchema = z.object({
  asset_code: z.string(),
  asset_issuer: z.string(),
  accounts: z
    .object({
      authorized: z.number().int().nonnegative(),
    })
    .optional(),
  flags: z.object({
    auth_required: z.boolean(),
    auth_revocable: z.boolean(),
    auth_clawback_enabled: z.boolean(),
  }),
});

const HorizonAssetsResponseSchema = z.object({
  _embedded: z.object({
    records: z.array(HorizonAssetRecordSchema),
  }),
});

function formatErrorReason(prefix: string, err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return `${prefix}: ${msg}`;
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out after ${String(timeoutMs)}ms`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function parseReflectorPriceData(value: unknown): { price: bigint; timestamp: number } | null {
  if (value === null || value === undefined || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const rawPrice = record.price;
  const rawTimestamp = record.timestamp;

  let price: bigint;
  if (typeof rawPrice === "bigint") {
    price = rawPrice;
  } else if (typeof rawPrice === "number" && Number.isInteger(rawPrice)) {
    price = BigInt(rawPrice);
  } else if (typeof rawPrice === "string" && /^-?\d+$/.test(rawPrice)) {
    price = BigInt(rawPrice);
  } else {
    return null;
  }

  let timestamp: number;
  if (typeof rawTimestamp === "bigint") {
    timestamp = Number(rawTimestamp);
  } else if (typeof rawTimestamp === "number" && Number.isFinite(rawTimestamp)) {
    timestamp = rawTimestamp;
  } else if (typeof rawTimestamp === "string" && /^\d+$/.test(rawTimestamp)) {
    timestamp = Number(rawTimestamp);
  } else {
    return null;
  }

  return { price, timestamp };
}

function parseCloseTime(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === "string" && /^\d+$/.test(raw)) {
    return Number(raw);
  }
  return Math.floor(Date.now() / 1000);
}

function resolvePythApiKey(env: EnvRecord): string | null {
  const raw = env.PYTH_API_KEY ?? env.PYTH_HERMES_API_KEY;
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Probes a single Reflector SEP-40 `Asset::Other(symbol)` reading via read-only `simulateTransaction`.
 */
export async function probeReflectorFeed(opts: {
  readonly rpcUrl: string;
  readonly contractId: string;
  readonly symbol: string;
  readonly networkPassphrase?: string;
  readonly maxStalenessSecs?: number;
  readonly nowTsOverride?: number;
  readonly timeoutMs?: number;
}): Promise<ReflectorProbeResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_RPC_PROBE_TIMEOUT_MS;
  const maxStalenessSecs = opts.maxStalenessSecs ?? DEFAULT_REFLECTOR_MAX_STALENESS_SECS;
  const networkPassphrase = opts.networkPassphrase ?? Networks.TESTNET;
  const server = new rpc.Server(opts.rpcUrl);
  const simAccount = new Account(Keypair.random().publicKey(), "0");
  const contract = new Contract(opts.contractId);

  try {
    const ledgerInfo = await withTimeout(server.getLatestLedger(), timeoutMs, "getLatestLedger");
    const referenceNowTs = opts.nowTsOverride ?? parseCloseTime(ledgerInfo.closeTime);

    const assetScVal = xdr.ScVal.scvVec([
      xdr.ScVal.scvSymbol("Other"),
      xdr.ScVal.scvSymbol(opts.symbol),
    ]);
    const priceTx = new TransactionBuilder(simAccount, {
      fee: "100",
      networkPassphrase,
    })
      .addOperation(contract.call("lastprice", assetScVal))
      .setTimeout(30)
      .build();

    const decimalsTx = new TransactionBuilder(simAccount, {
      fee: "100",
      networkPassphrase,
    })
      .addOperation(contract.call("decimals"))
      .setTimeout(30)
      .build();

    const [priceSim, decimalsSim] = await Promise.all([
      withTimeout(server.simulateTransaction(priceTx), timeoutMs, `lastprice(${opts.symbol})`),
      withTimeout(
        server.simulateTransaction(decimalsTx),
        timeoutMs,
        `decimals(${opts.contractId})`,
      ),
    ]);

    if (rpc.Api.isSimulationError(priceSim) || !priceSim.result) {
      return {
        ok: false,
        contractId: opts.contractId,
        symbol: opts.symbol,
        reason: `SIMULATION_ERROR: ${rpc.Api.isSimulationError(priceSim) ? priceSim.error : "missing result"}`,
      };
    }

    if (rpc.Api.isSimulationError(decimalsSim) || !decimalsSim.result) {
      return {
        ok: false,
        contractId: opts.contractId,
        symbol: opts.symbol,
        reason: "DECIMALS_SIMULATION_ERROR",
      };
    }

    const decodedDecimals = scValToNative(decimalsSim.result.retval);
    const decimals =
      typeof decodedDecimals === "number" ? decodedDecimals : Number(decodedDecimals);
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
      return {
        ok: false,
        contractId: opts.contractId,
        symbol: opts.symbol,
        reason: `INVALID_DECIMALS: ${String(decodedDecimals)}`,
      };
    }

    const decodedPrice = scValToNative(priceSim.result.retval);
    const parsed = parseReflectorPriceData(decodedPrice);
    if (parsed === null) {
      return {
        ok: false,
        contractId: opts.contractId,
        symbol: opts.symbol,
        reason: "FEED_RETURNED_NONE",
      };
    }

    if (parsed.price <= 0n) {
      return {
        ok: false,
        contractId: opts.contractId,
        symbol: opts.symbol,
        reason: "NON_POSITIVE_PRICE",
      };
    }

    const ageSecs = referenceNowTs - parsed.timestamp;
    if (ageSecs < -120) {
      return {
        ok: false,
        contractId: opts.contractId,
        symbol: opts.symbol,
        reason: `FUTURE_TIMESTAMP: age=${String(ageSecs)}s`,
      };
    }
    if (ageSecs > maxStalenessSecs) {
      return {
        ok: false,
        contractId: opts.contractId,
        symbol: opts.symbol,
        reason: `STALE_FEED: age=${String(ageSecs)}s > max=${String(maxStalenessSecs)}s`,
      };
    }

    const price1e14 = normalizePriceTo1e14(parsed.price, decimals);
    return {
      ok: true,
      contractId: opts.contractId,
      symbol: opts.symbol,
      decimals,
      rawPrice: parsed.price.toString(),
      price1e14: price1e14.toString(),
      usdPrice: price1e14ToUsdNumber(price1e14),
      timestamp: parsed.timestamp,
      ageSecs: Math.max(0, ageSecs),
    };
  } catch (error) {
    return {
      ok: false,
      contractId: opts.contractId,
      symbol: opts.symbol,
      reason: formatErrorReason("RPC_PROBE_FAILED", error),
    };
  }
}

/**
 * Probes Pyth Hermes latest price endpoints when `apiKey` is configured.
 * When `apiKey` is unset, returns explicit `UNCONFIGURED` (`PYTH_API_KEY_UNSET`) without fabricating prices.
 */
export async function probePythHermesFeeds(opts: {
  readonly hermesUrl: string;
  readonly feedIds: Readonly<Record<string, string>>;
  readonly apiKey?: string | null;
  readonly timeoutMs?: number;
  readonly cryptoMaxStalenessSecs?: number;
  readonly fxMaxStalenessSecs?: number;
}): Promise<readonly PythFeedResult[]> {
  const entries = Object.entries(opts.feedIds);
  const apiKey = opts.apiKey?.trim();
  if (!apiKey) {
    return entries.map(([key, feedId]) => ({
      ok: false,
      status: "UNCONFIGURED",
      key,
      feedId,
      reason: "PYTH_API_KEY_UNSET",
    }));
  }

  const timeoutMs = opts.timeoutMs ?? DEFAULT_RPC_PROBE_TIMEOUT_MS;
  const cryptoMaxStaleness = opts.cryptoMaxStalenessSecs ?? DEFAULT_PYTH_CRYPTO_MAX_STALENESS_SECS;
  const fxMaxStaleness = opts.fxMaxStalenessSecs ?? DEFAULT_PYTH_FX_MAX_STALENESS_SECS;

  const url = new URL("/v2/updates/price/latest", opts.hermesUrl);
  for (const [, feedId] of entries) {
    url.searchParams.append("ids[]", feedId);
  }

  let parsedMap: Map<string, z.infer<typeof PythParsedItemSchema>>;
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const status =
        response.status === 401 || response.status === 403 ? "AUTH_REQUIRED" : "DEGRADED";
      return entries.map(([key, feedId]) => ({
        ok: false,
        status,
        key,
        feedId,
        reason: `PYTH_HTTP_${String(response.status)}`,
      }));
    }
    const json: unknown = await response.json();
    const parsed = PythLatestResponseSchema.parse(json);
    parsedMap = new Map(parsed.parsed.map((item) => [item.id.toLowerCase(), item]));
  } catch (error) {
    const reason = formatErrorReason("PYTH_FETCH_FAILED", error);
    return entries.map(([key, feedId]) => ({
      ok: false,
      status: "DEGRADED",
      key,
      feedId,
      reason,
    }));
  }

  const nowSecs = Math.floor(Date.now() / 1000);
  return entries.map(([key, feedId]) => {
    const item = parsedMap.get(feedId.toLowerCase());
    if (!item) {
      return {
        ok: false,
        status: "DEGRADED",
        key,
        feedId,
        reason: "PYTH_FEED_MISSING",
      };
    }

    const maxAge = key === "EUR_FX" ? fxMaxStaleness : cryptoMaxStaleness;
    const ageSecs = nowSecs - item.price.publish_time;
    if (ageSecs > maxAge) {
      return {
        ok: false,
        status: "DEGRADED",
        key,
        feedId,
        reason: `STALE_PYTH_FEED: age=${String(ageSecs)}s > max=${String(maxAge)}s`,
      };
    }

    try {
      const price1e14 = normalizePythPriceTo1e14(item.price.price, item.price.expo);
      return {
        ok: true,
        status: "LIVE",
        key,
        feedId,
        price1e14: price1e14.toString(),
        usdPrice: price1e14ToUsdNumber(price1e14),
        timestamp: item.price.publish_time,
        ageSecs: Math.max(0, ageSecs),
      };
    } catch (error) {
      return {
        ok: false,
        status: "DEGRADED",
        key,
        feedId,
        reason: formatErrorReason("PYTH_NORMALIZE_FAILED", error),
      };
    }
  });
}

/**
 * Probes Mainnet Horizon `/assets` for exact `(assetCode, assetIssuer)` flags (`auth_clawback_enabled`, etc.).
 */
export async function probeMainnetRwaFlags(opts: {
  readonly horizonUrl: string;
  readonly assetCode: string;
  readonly assetIssuer: string;
  readonly timeoutMs?: number;
}): Promise<RwaFlagsProbeResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_RPC_PROBE_TIMEOUT_MS;
  const url = new URL("/assets", opts.horizonUrl);
  url.searchParams.set("asset_code", opts.assetCode);
  url.searchParams.set("asset_issuer", opts.assetIssuer);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return {
        ok: false,
        assetCode: opts.assetCode,
        assetIssuer: opts.assetIssuer,
        reason: `HORIZON_HTTP_${String(response.status)}`,
      };
    }

    const json: unknown = await response.json();
    const parsed = HorizonAssetsResponseSchema.parse(json);
    const exactMatch = parsed._embedded.records.find(
      (rec) => rec.asset_code === opts.assetCode && rec.asset_issuer === opts.assetIssuer,
    );
    if (!exactMatch) {
      return {
        ok: false,
        assetCode: opts.assetCode,
        assetIssuer: opts.assetIssuer,
        reason: "ASSET_ISSUER_NOT_FOUND",
      };
    }

    return {
      ok: true,
      assetCode: exactMatch.asset_code,
      assetIssuer: exactMatch.asset_issuer,
      authorizedAccounts: exactMatch.accounts?.authorized ?? 0,
      flags: {
        authRequired: exactMatch.flags.auth_required,
        authRevocable: exactMatch.flags.auth_revocable,
        authClawbackEnabled: exactMatch.flags.auth_clawback_enabled,
      },
    };
  } catch (error) {
    return {
      ok: false,
      assetCode: opts.assetCode,
      assetIssuer: opts.assetIssuer,
      reason: formatErrorReason("HORIZON_PROBE_FAILED", error),
    };
  }
}

/**
 * Runs the full `$0` pre-deploy probe across Testnet Reflector Crypto/FX, Mainnet Reflector Crypto,
 * Horizon Mainnet Etherfuse `USTRY`, and optional authenticated Pyth Hermes feeds.
 */
export async function probeLiveFeeds(env: EnvRecord = process.env): Promise<LiveFeedsProbeReport> {
  const config = loadPublicConfig(env);
  const pythApiKey = resolvePythApiKey(env);
  const pythConfigured = pythApiKey !== null;

  const testnetServer = new rpc.Server(config.urls.testnetRpc);
  const mainnetServer = new rpc.Server(config.urls.pubnetRpc);

  const [testnetLedger, mainnetLedger] = await Promise.all([
    withTimeout(
      testnetServer.getLatestLedger(),
      DEFAULT_RPC_PROBE_TIMEOUT_MS,
      "getLatestLedger(testnet)",
    ),
    withTimeout(
      mainnetServer.getLatestLedger(),
      DEFAULT_RPC_PROBE_TIMEOUT_MS,
      "getLatestLedger(mainnet)",
    ),
  ]);

  const [reflectorFeeds, mainnetReflectorFeeds, pythFeeds, mainnetRwa] = await Promise.all([
    Promise.all([
      probeReflectorFeed({
        rpcUrl: config.urls.testnetRpc,
        contractId: config.reflectorTestnet.cryptoId,
        symbol: "XLM",
        networkPassphrase: Networks.TESTNET,
      }),
      probeReflectorFeed({
        rpcUrl: config.urls.testnetRpc,
        contractId: config.reflectorTestnet.cryptoId,
        symbol: "USDC",
        networkPassphrase: Networks.TESTNET,
      }),
      probeReflectorFeed({
        rpcUrl: config.urls.testnetRpc,
        contractId: config.reflectorTestnet.cryptoId,
        symbol: "EURC",
        networkPassphrase: Networks.TESTNET,
      }),
      probeReflectorFeed({
        rpcUrl: config.urls.testnetRpc,
        contractId: config.reflectorTestnet.fxId,
        symbol: "EUR",
        networkPassphrase: Networks.TESTNET,
      }),
    ]),
    Promise.all(
      (["XLM", "USDC", "EURC", "BTC", "ETH"] as const).map((symbol) =>
        probeReflectorFeed({
          rpcUrl: config.urls.pubnetRpc,
          contractId: config.mainnetReflectorCryptoId,
          symbol,
          networkPassphrase: Networks.PUBLIC,
        }),
      ),
    ),
    probePythHermesFeeds({
      hermesUrl: config.urls.pythHermes,
      feedIds: config.pythFeedIds,
      apiKey: pythApiKey,
    }),
    probeMainnetRwaFlags({
      horizonUrl: config.urls.horizonPubnet,
      assetCode: config.mainnetRwa.code,
      assetIssuer: config.mainnetRwa.issuer,
    }),
  ]);

  const testnetProto = Number(testnetLedger.protocolVersion);
  const mainnetProto = Number(mainnetLedger.protocolVersion);
  const pythOk = !pythConfigured || pythFeeds.every((item) => item.ok);
  const allPassed =
    testnetProto >= 30 &&
    mainnetProto >= 30 &&
    reflectorFeeds.every((item) => item.ok) &&
    mainnetReflectorFeeds.every((item) => item.ok) &&
    mainnetRwa.ok &&
    mainnetRwa.flags.authClawbackEnabled &&
    mainnetRwa.flags.authRevocable &&
    pythOk;

  return {
    probedAt: new Date().toISOString(),
    protocolVersion: testnetProto,
    latestTestnetLedger: testnetLedger.sequence,
    ledgerCloseTime: parseCloseTime(testnetLedger.closeTime),
    mainnetProtocolVersion: mainnetProto,
    latestMainnetLedger: mainnetLedger.sequence,
    reflectorFeeds,
    mainnetReflectorFeeds,
    pythConfigured,
    pythFeeds,
    mainnetRwa,
    allPassed,
  };
}

async function main(): Promise<number> {
  const report = await probeLiveFeeds();
  console.log(
    `=== TRIPBAR PRE-DEPLOY LIVE FEED PROBE (Testnet P${String(report.protocolVersion)} L${String(report.latestTestnetLedger)} | Mainnet P${String(report.mainnetProtocolVersion)} L${String(report.latestMainnetLedger)}) ===`,
  );
  for (const item of report.reflectorFeeds) {
    if (item.ok) {
      console.log(
        `  [PASS] Testnet Reflector ${item.symbol} (${item.contractId.slice(0, 6)}...): $${item.usdPrice.toFixed(4)} (age ${String(item.ageSecs)}s)`,
      );
    } else {
      console.log(
        `  [FAIL] Testnet Reflector ${item.symbol} (${item.contractId.slice(0, 6)}...): ${item.reason}`,
      );
    }
  }
  for (const item of report.mainnetReflectorFeeds) {
    if (item.ok) {
      console.log(
        `  [PASS] Mainnet Reflector ${item.symbol} (${item.contractId.slice(0, 6)}...): $${item.usdPrice.toFixed(4)} (age ${String(item.ageSecs)}s)`,
      );
    } else {
      console.log(
        `  [FAIL] Mainnet Reflector ${item.symbol} (${item.contractId.slice(0, 6)}...): ${item.reason}`,
      );
    }
  }
  for (const item of report.pythFeeds) {
    if (item.ok) {
      console.log(
        `  [PASS] Pyth ${item.key}: $${item.usdPrice.toFixed(4)} (age ${String(item.ageSecs)}s)`,
      );
    } else {
      console.log(`  [${item.status}] Pyth ${item.key}: ${item.reason}`);
    }
  }
  if (report.mainnetRwa.ok) {
    const f = report.mainnetRwa.flags;
    console.log(
      `  [PASS] Horizon Mainnet ${report.mainnetRwa.assetCode}: clawback=${String(f.authClawbackEnabled)}, revocable=${String(f.authRevocable)}, auth_req=${String(f.authRequired)}, accounts=${String(report.mainnetRwa.authorizedAccounts)}`,
    );
  } else {
    console.log(`  [FAIL] Horizon Mainnet USTRY: ${report.mainnetRwa.reason}`);
  }
  return report.allPassed ? 0 : 1;
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  existsSync(process.argv[1]) &&
  pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error("Live feed probe crashed:", error);
      process.exitCode = 1;
    });
}
