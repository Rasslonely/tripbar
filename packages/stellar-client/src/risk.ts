import { createHash } from "node:crypto";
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
import {
  type EnvRecord,
  loadPublicConfig,
  loadRedisConfig,
  type PublicConfig,
} from "@tripbar/shared/config";
import { ceilSpreadBps, price1e14ToUsdNumber } from "@tripbar/shared/normalize";
import {
  type AssetRiskReport,
  type FailMode,
  FailModeSchema,
  type FeedStatus,
  type IssuerFlags,
  readDeploymentsManifest,
  type TelemetryResponse,
  TelemetryResponseSchema,
  type TripReason,
  TripReasonSchema,
} from "@tripbar/shared/schemas";
import { Redis } from "@upstash/redis";
import {
  DEFAULT_FEED_TIMEOUT_MS,
  DEFAULT_RPC_TIMEOUT_MS,
  type FeedReading,
  fetchMainnetRedstonePrices,
  fetchOptionalRedstonePrice,
  fetchPublicMarketSpotPrices,
  fetchPythPrices,
  fetchReflectorPrices,
  type MarketSpotResult,
  type PythFeedReading,
  TRACKED_ASSETS,
  type TrackedAssetDescriptor,
  withTimeout,
} from "./feeds";
import {
  fetchContractTtlLedgers,
  fetchHorizonIssuerFlags,
  fetchSdexTwoPercentDepthUsd,
  type HorizonAssetDescriptor,
  type IssuerFlagsResult,
} from "./horizon-ttl";

export const TELEMETRY_CACHE_KEY = "tripbar:telemetry:v1";
export const TELEMETRY_FRESH_TTL_SECS = 15;
export const TELEMETRY_STALE_TTL_SECS = 120;

const USDC_MAINNET_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const EURC_MAINNET_ISSUER = "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2";

const TRIP_REASON_BY_CODE: readonly TripReason[] = [
  "None",
  "InsufficientQuorum",
  "StaleOrFutureFeed",
  "CrossSourceSpread",
  "VelocityJump",
  "ManualGuardianHalt",
] as const;

const FAIL_MODE_BY_CODE: readonly FailMode[] = ["HaltReturnNone", "ClampToLastSafeTWAP"] as const;

export interface TelemetryCacheStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, opts?: { ex: number }): Promise<unknown>;
}

interface TelemetryCacheEnvelope {
  readonly cachedAtMs: number;
  readonly snapshot: TelemetryResponse;
}

interface OnChainOracleAssetStatus {
  readonly circuitTripped: boolean;
  readonly tripReason: TripReason;
  readonly failMode: FailMode;
  readonly observedSpreadBps: number | null;
}

/**
 * Decodes Soroban `TripReason` (either numeric `ScSpecUdtEnumV0` discriminant or string) safely.
 */
export function decodeTripReason(raw: unknown): TripReason {
  if (typeof raw === "number" && Number.isInteger(raw)) {
    return TRIP_REASON_BY_CODE[raw] ?? "None";
  }
  if (typeof raw === "bigint") {
    return TRIP_REASON_BY_CODE[Number(raw)] ?? "None";
  }
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    const parsed = TripReasonSchema.safeParse(raw[0]);
    if (parsed.success) return parsed.data;
  }
  const parsed = TripReasonSchema.safeParse(raw);
  return parsed.success ? parsed.data : "None";
}

/**
 * Decodes Soroban `FailMode` (either numeric `ScSpecUdtEnumV0` discriminant or string) safely.
 */
export function decodeFailMode(raw: unknown): FailMode {
  if (typeof raw === "number" && Number.isInteger(raw)) {
    return FAIL_MODE_BY_CODE[raw] ?? "HaltReturnNone";
  }
  if (typeof raw === "bigint") {
    return FAIL_MODE_BY_CODE[Number(raw)] ?? "HaltReturnNone";
  }
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    const parsed = FailModeSchema.safeParse(raw[0]);
    if (parsed.success) return parsed.data;
  }
  const parsed = FailModeSchema.safeParse(raw);
  return parsed.success ? parsed.data : "HaltReturnNone";
}

/**
 * Computes a deterministic `SHA-256` hex fingerprint over `(latestTestnetLedger, sortedAssetRows)`.
 */
export function computeSnapshotHash(
  latestTestnetLedger: number,
  assets: readonly AssetRiskReport[],
): string {
  const sorted = [...assets].sort((a, b) => a.id.localeCompare(b.id));
  const canonicalPayload = JSON.stringify({
    latestTestnetLedger,
    assets: sorted,
  });
  return createHash("sha256").update(canonicalPayload).digest("hex");
}

async function fetchTripbarOracleAssetStatus(opts: {
  readonly rpcUrl: string;
  readonly oracleId: string;
  readonly assetSymbol: string;
  readonly timeoutMs?: number;
}): Promise<OnChainOracleAssetStatus> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const server = new rpc.Server(opts.rpcUrl, {
    allowHttp: opts.rpcUrl.startsWith("http://"),
  });
  const simAccount = new Account(Keypair.random().publicKey(), "0");
  const contract = new Contract(opts.oracleId);
  const assetScVal = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("Other"),
    xdr.ScVal.scvSymbol(opts.assetSymbol),
  ]);
  const tx = new TransactionBuilder(simAccount, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call("get_status", assetScVal))
    .setTimeout(30)
    .build();

  const sim = await withTimeout(
    server.simulateTransaction(tx),
    timeoutMs,
    `get_status(${opts.assetSymbol})`,
  );
  if (rpc.Api.isSimulationError(sim) || !sim.result) {
    throw new Error(`get_status(${opts.assetSymbol}) simulation failed`);
  }

  const decoded = scValToNative(sim.result.retval);
  if (decoded === null || typeof decoded !== "object") {
    throw new Error(`Unexpected get_status(${opts.assetSymbol}) return value`);
  }
  const rec = decoded as Record<string, unknown>;
  const circuit = (rec.circuit ?? {}) as Record<string, unknown>;
  const policy = (rec.policy ?? {}) as Record<string, unknown>;
  const observedRaw = circuit.observed_spread_bps;
  const observedSpreadBps =
    typeof observedRaw === "number" && Number.isFinite(observedRaw) ? observedRaw : null;

  return {
    circuitTripped: Boolean(circuit.is_tripped),
    tripReason: decodeTripReason(circuit.reason),
    failMode: decodeFailMode(policy.fail_mode),
    observedSpreadBps,
  };
}

/**
 * Computes conservative ceiling cross-source spread in bps when at least 2 live legs exist.
 * Returns `null` when fewer than 2 feeds are available so single-leg rows never report a fake `0 bps`.
 */
export function resolveSpreadBps(prices: readonly (bigint | null)[]): number | null {
  const valid = prices.filter((p): p is bigint => p !== null && p > 0n);
  if (valid.length < 2) {
    return null;
  }
  const sorted = [...valid].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const minP = sorted[0];
  const maxP = sorted[sorted.length - 1];
  const midIdx = Math.floor(sorted.length / 2);
  const loMid = sorted[midIdx - 1];
  const hiMid = sorted[midIdx];
  if (!minP || !maxP || !hiMid) {
    return null;
  }
  const medianP = sorted.length % 2 === 1 || !loMid ? hiMid : (loMid + hiMid) / 2n;
  return Number(ceilSpreadBps(minP, maxP, medianP));
}

function emptyIssuerFlags(): IssuerFlags {
  return {
    authRequired: false,
    authRevocable: false,
    authClawbackEnabled: false,
  };
}

function resolveCacheStore(
  env: EnvRecord,
  explicitStore: TelemetryCacheStore | null | undefined,
): TelemetryCacheStore | null {
  if (explicitStore !== undefined) {
    return explicitStore;
  }
  const redisCfg = loadRedisConfig(env);
  if (redisCfg === null) {
    return null;
  }
  return new Redis({
    url: redisCfg.restUrl,
    token: redisCfg.restToken,
  });
}

function readOptionalPythKey(env: EnvRecord): string | null {
  const raw = env.PYTH_API_KEY ?? env.PYTH_HERMES_API_KEY;
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toMapBySymbol(readings: readonly FeedReading[]): Map<string, FeedReading> {
  return new Map(readings.map((item) => [item.symbol, item]));
}

function unwrapSettled<T>(result: PromiseSettledResult<T>): {
  readonly ok: boolean;
  readonly value: T | null;
} {
  return result.status === "fulfilled"
    ? { ok: true, value: result.value }
    : { ok: false, value: null };
}

function buildAssetRiskRow(opts: {
  readonly descriptor: TrackedAssetDescriptor;
  readonly publicCfg: PublicConfig;
  readonly testnetCryptoBySym: ReadonlyMap<string, FeedReading>;
  readonly testnetFxBySym: ReadonlyMap<string, FeedReading>;
  readonly mainnetCryptoBySym: ReadonlyMap<string, FeedReading>;
  readonly marketSpotBySym: ReadonlyMap<string, MarketSpotResult>;
  readonly pythByKey: ReadonlyMap<string, PythFeedReading>;
  readonly redstoneBySym: ReadonlyMap<string, FeedReading>;
  readonly chaosBySym: ReadonlyMap<string, FeedReading>;
  readonly oracleStatusBySym: ReadonlyMap<string, OnChainOracleAssetStatus>;
  readonly oracleTtlLedgers: number | null;
  readonly reflectorTtlLedgers: number | null;
  readonly mainnetReflectorTtlLedgers: number | null;
  readonly mainnetRedstoneTtlLedgers: number | null;
  readonly depthByAssetId: ReadonlyMap<string, number | null>;
  readonly flagsByAssetId: ReadonlyMap<string, IssuerFlagsResult | null>;
}): { readonly row: AssetRiskReport; readonly rowDegraded: boolean } {
  const { descriptor } = opts;

  let primaryReflector: FeedReading | undefined;
  let secondaryReflector: FeedReading | undefined;

  let primarySourceLabel = "Mainnet Horizon RWA";
  if (descriptor.code === "EURC") {
    primaryReflector = opts.testnetFxBySym.get("EUR") ?? opts.testnetCryptoBySym.get("EURC");
    secondaryReflector = opts.mainnetCryptoBySym.get("EURC");
    primarySourceLabel = opts.testnetFxBySym.get("EUR")
      ? "Testnet Reflector FX"
      : "Testnet Reflector Crypto";
  } else if (descriptor.code === "XLM" || descriptor.code === "USDC") {
    primaryReflector = opts.testnetCryptoBySym.get(descriptor.code);
    secondaryReflector = opts.mainnetCryptoBySym.get(descriptor.code);
    primarySourceLabel = "Testnet Reflector Crypto";
  } else if (descriptor.code === "BTC" || descriptor.code === "ETH") {
    primaryReflector = opts.mainnetCryptoBySym.get(descriptor.code);
    secondaryReflector = opts.testnetCryptoBySym.get(descriptor.code);
    primarySourceLabel = "Mainnet Reflector Crypto";
  }

  const pythCell = descriptor.pythKey ? opts.pythByKey.get(descriptor.pythKey) : undefined;
  const redstoneCell = opts.redstoneBySym.get(descriptor.code);
  const marketSpotCell = opts.marketSpotBySym.get(descriptor.code);
  const chaosCell = opts.chaosBySym.get(descriptor.code);
  const oracleStatus = opts.oracleStatusBySym.get(descriptor.code);

  const reflectorPrice1e14 = primaryReflector?.ok ? primaryReflector.price1e14 : null;
  const secondaryReflectorPrice1e14 = secondaryReflector?.ok ? secondaryReflector.price1e14 : null;
  const marketSpotPrice1e14 = marketSpotCell?.ok ? marketSpotCell.price1e14 : null;
  const marketSpotSourceLabel = marketSpotCell?.ok ? marketSpotCell.sourceLabel : null;
  const pythPrice1e14 = pythCell?.ok ? pythCell.price1e14 : null;
  const redstonePrice1e14 = redstoneCell?.ok ? redstoneCell.price1e14 : null;
  const chaosPrice1e14 = chaosCell?.ok ? chaosCell.price1e14 : null;

  const secondarySourceLabel =
    reflectorPrice1e14 === null
      ? null
      : pythPrice1e14 !== null
        ? "Pyth Hermes"
        : redstonePrice1e14 !== null
          ? "RedStone Mainnet"
          : secondaryReflectorPrice1e14 !== null
            ? descriptor.code === "BTC" || descriptor.code === "ETH"
              ? "Testnet Reflector"
              : "Mainnet Reflector"
            : marketSpotSourceLabel;

  const spreadBps = resolveSpreadBps([
    reflectorPrice1e14,
    secondaryReflectorPrice1e14,
    pythPrice1e14,
    redstonePrice1e14,
    marketSpotPrice1e14,
  ]);

  const issuerFlagsResult = opts.flagsByAssetId.get(descriptor.id) ?? null;
  const sdexDepth = opts.depthByAssetId.get(descriptor.id) ?? null;

  let feedStatus: FeedStatus;
  let rowDegraded = false;
  if (descriptor.code === opts.publicCfg.mainnetRwa.code) {
    if (redstonePrice1e14 !== null) {
      primarySourceLabel = "RedStone Mainnet";
      if (issuerFlagsResult?.found && sdexDepth !== null) {
        feedStatus = "LIVE";
      } else {
        feedStatus = "DEGRADED";
        rowDegraded = true;
      }
    } else if (issuerFlagsResult?.found && sdexDepth !== null) {
      feedStatus = "UNCONFIGURED";
    } else {
      feedStatus = "DEGRADED";
      rowDegraded = true;
    }
  } else if (primaryReflector?.ok) {
    feedStatus = "LIVE";
  } else {
    feedStatus = "DEGRADED";
    rowDegraded = true;
  }

  const rowTtlLedgers =
    descriptor.code === "EURC" || descriptor.code === "XLM"
      ? opts.oracleTtlLedgers
      : descriptor.code === "USDC"
        ? opts.reflectorTtlLedgers
        : descriptor.code === "BTC" || descriptor.code === "ETH"
          ? opts.mainnetReflectorTtlLedgers
          : descriptor.code === opts.publicCfg.mainnetRwa.code && redstonePrice1e14 !== null
            ? opts.mainnetRedstoneTtlLedgers
            : null;

  return {
    rowDegraded,
    row: {
      id: descriptor.id,
      code: descriptor.code,
      issuer: descriptor.issuer,
      isSandboxOnly: descriptor.isSandboxOnly,
      reflectorPrice1e14: reflectorPrice1e14 !== null ? reflectorPrice1e14.toString() : null,
      pythPrice1e14: pythPrice1e14 !== null ? pythPrice1e14.toString() : null,
      redstonePrice1e14: redstonePrice1e14 !== null ? redstonePrice1e14.toString() : null,
      chaosPrice1e14: chaosPrice1e14 !== null ? chaosPrice1e14.toString() : null,
      reflectorUsd: reflectorPrice1e14 !== null ? price1e14ToUsdNumber(reflectorPrice1e14) : null,
      pythUsd: pythPrice1e14 !== null ? price1e14ToUsdNumber(pythPrice1e14) : null,
      redstoneUsd: redstonePrice1e14 !== null ? price1e14ToUsdNumber(redstonePrice1e14) : null,
      spreadBps,
      sdexTwoPercentDepthUsd: sdexDepth,
      issuerFlags: issuerFlagsResult ? issuerFlagsResult.flags : emptyIssuerFlags(),
      oracleTtlLedgers: rowTtlLedgers,
      circuitTripped: oracleStatus?.circuitTripped ?? false,
      tripReason: oracleStatus?.tripReason ?? "None",
      failMode: oracleStatus?.failMode ?? "HaltReturnNone",
      feedStatus,
      primarySourceLabel,
      secondaryReflectorUsd:
        secondaryReflectorPrice1e14 !== null
          ? price1e14ToUsdNumber(secondaryReflectorPrice1e14)
          : null,
      secondarySourceLabel,
      marketSpotUsd:
        marketSpotPrice1e14 !== null ? price1e14ToUsdNumber(marketSpotPrice1e14) : null,
      marketSpotSourceLabel,
      onChainProtected: oracleStatus !== undefined,
    },
  };
}

/**
 * Aggregates live Mainnet/Testnet Reflector SEP-40 prices, optional Pyth/RedStone feeds,
 * Horizon SDEX 2% depth, RWA issuer flags, Soroban TTLs, and `TripbarOracle::get_status`
 * behind an Upstash 15s SWR / 120s stale cache (transparently Redis-free when unconfigured locally).
 */
export async function getTelemetrySnapshot(opts?: {
  readonly env?: EnvRecord;
  readonly cacheStore?: TelemetryCacheStore | null;
  readonly fetchFn?: typeof fetch;
  readonly nowMs?: () => number;
  readonly forceRefresh?: boolean;
  readonly manifestPath?: string;
  readonly timeoutMs?: number;
}): Promise<TelemetryResponse> {
  const env = opts?.env ?? process.env;
  const publicCfg = loadPublicConfig(env);
  const manifest = readDeploymentsManifest(opts?.manifestPath);
  const cacheStore = resolveCacheStore(env, opts?.cacheStore);
  const nowFn = opts?.nowMs ?? Date.now;
  const nowMs = nowFn();
  const fetchFn = opts?.fetchFn ?? fetch;
  const httpTimeoutMs = opts?.timeoutMs ?? DEFAULT_FEED_TIMEOUT_MS;
  const rpcTimeoutMs = Math.max(httpTimeoutMs, DEFAULT_RPC_TIMEOUT_MS);

  let cachedEnvelope: TelemetryCacheEnvelope | null = null;
  let cacheErrorDegraded = false;
  if (cacheStore !== null) {
    try {
      const rawCached = await cacheStore.get<TelemetryCacheEnvelope>(TELEMETRY_CACHE_KEY);
      if (rawCached && typeof rawCached.cachedAtMs === "number" && rawCached.snapshot) {
        const parsedCached = TelemetryResponseSchema.safeParse(rawCached.snapshot);
        if (parsedCached.success) {
          cachedEnvelope = {
            cachedAtMs: rawCached.cachedAtMs,
            snapshot: parsedCached.data,
          };
          const ageMs = nowMs - rawCached.cachedAtMs;
          if (!opts?.forceRefresh && ageMs >= 0 && ageMs <= TELEMETRY_FRESH_TTL_SECS * 1000) {
            return {
              ...parsedCached.data,
              cacheStatus: "HIT",
            };
          }
        }
      }
    } catch {
      cacheErrorDegraded = true;
    }
  }

  const oracleId = publicCfg.tripbarContracts.oracleId ?? manifest?.contracts.tripbarOracle ?? null;
  const chaosFeedId =
    publicCfg.tripbarContracts.chaosFeedId ?? manifest?.contracts.tripbarChaosFeed ?? null;
  const pythApiKey = readOptionalPythKey(env);

  const usdcAsset: HorizonAssetDescriptor = { code: "USDC", issuer: USDC_MAINNET_ISSUER };
  const eurcAsset: HorizonAssetDescriptor = { code: "EURC", issuer: EURC_MAINNET_ISSUER };
  const xlmAsset: HorizonAssetDescriptor = { code: "XLM", issuer: null };
  const ustryAsset: HorizonAssetDescriptor = {
    code: publicCfg.mainnetRwa.code,
    issuer: publicCfg.mainnetRwa.issuer,
  };

  const ttlContractIds = [
    ...(oracleId ? [oracleId] : []),
    publicCfg.reflectorTestnet.fxId,
    publicCfg.reflectorTestnet.cryptoId,
  ];
  const mainnetRedstoneContractId =
    publicCfg.mainnetRedstoneOracleId ?? publicCfg.mainnetRedstone.multiFeedAdapterId;
  const mainnetTtlContractIds = [publicCfg.mainnetReflectorCryptoId, mainnetRedstoneContractId];

  const [
    testnetCryptoSettled,
    testnetFxSettled,
    mainnetCryptoSettled,
    pythSettled,
    redstoneSettled,
    marketSpotSettled,
    chaosSettled,
    oracleEurcStatusSettled,
    oracleXlmStatusSettled,
    ttlSettled,
    mainnetTtlSettled,
    eurcDepthSettled,
    xlmDepthSettled,
    ustryDepthSettled,
    eurcFlagsSettled,
    usdcFlagsSettled,
    ustryFlagsSettled,
  ] = await Promise.allSettled([
    fetchReflectorPrices({
      rpcUrl: publicCfg.urls.testnetRpc,
      contractId: publicCfg.reflectorTestnet.cryptoId,
      symbols: ["XLM", "USDC", "EURC", "BTC", "ETH"],
      networkPassphrase: Networks.TESTNET,
      timeoutMs: rpcTimeoutMs,
    }),
    fetchReflectorPrices({
      rpcUrl: publicCfg.urls.testnetRpc,
      contractId: publicCfg.reflectorTestnet.fxId,
      symbols: ["EUR"],
      networkPassphrase: Networks.TESTNET,
      timeoutMs: rpcTimeoutMs,
    }),
    fetchReflectorPrices({
      rpcUrl: publicCfg.urls.pubnetRpc,
      contractId: publicCfg.mainnetReflectorCryptoId,
      symbols: ["XLM", "USDC", "EURC", "BTC", "ETH"],
      networkPassphrase: Networks.PUBLIC,
      timeoutMs: rpcTimeoutMs,
    }),
    fetchPythPrices({
      hermesUrl: publicCfg.urls.pythHermes,
      feedIds: publicCfg.pythFeedIds,
      apiKey: pythApiKey,
      timeoutMs: httpTimeoutMs,
      fetchFn,
    }),
    publicCfg.mainnetRedstoneOracleId !== null
      ? Promise.all(
          (["XLM", "USDC", "EURC", "BTC", "ETH", "USTRY"] as const).map((symbol) =>
            fetchOptionalRedstonePrice({
              rpcUrl: publicCfg.urls.pubnetRpc,
              contractId: publicCfg.mainnetRedstoneOracleId,
              symbol,
              networkPassphrase: Networks.PUBLIC,
              timeoutMs: rpcTimeoutMs,
            }),
          ),
        )
      : fetchMainnetRedstonePrices({
          rpcUrl: publicCfg.urls.pubnetRpc,
          multiFeedAdapterId: publicCfg.mainnetRedstone.multiFeedAdapterId,
          sep40WrapperId: publicCfg.mainnetRedstone.sep40WrapperId,
          eurcMainnetSacId: publicCfg.mainnetRedstone.eurcMainnetSacId,
          timeoutMs: rpcTimeoutMs,
        }),
    fetchPublicMarketSpotPrices({
      timeoutMs: httpTimeoutMs,
      fetchFn,
    }),
    chaosFeedId
      ? fetchReflectorPrices({
          rpcUrl: publicCfg.urls.testnetRpc,
          contractId: chaosFeedId,
          symbols: ["EURC", "XLM"],
          networkPassphrase: Networks.TESTNET,
          timeoutMs: rpcTimeoutMs,
        })
      : Promise.resolve([]),
    oracleId
      ? fetchTripbarOracleAssetStatus({
          rpcUrl: publicCfg.urls.testnetRpc,
          oracleId,
          assetSymbol: "EURC",
          timeoutMs: rpcTimeoutMs,
        })
      : Promise.resolve(null),
    oracleId
      ? fetchTripbarOracleAssetStatus({
          rpcUrl: publicCfg.urls.testnetRpc,
          oracleId,
          assetSymbol: "XLM",
          timeoutMs: rpcTimeoutMs,
        })
      : Promise.resolve(null),
    fetchContractTtlLedgers({
      rpcUrl: publicCfg.urls.testnetRpc,
      contractIds: ttlContractIds,
      timeoutMs: rpcTimeoutMs,
    }),
    fetchContractTtlLedgers({
      rpcUrl: publicCfg.urls.pubnetRpc,
      contractIds: mainnetTtlContractIds,
      timeoutMs: rpcTimeoutMs,
    }),
    fetchSdexTwoPercentDepthUsd({
      horizonUrl: publicCfg.urls.horizonPubnet,
      selling: eurcAsset,
      buying: usdcAsset,
      timeoutMs: httpTimeoutMs,
      fetchFn,
    }),
    fetchSdexTwoPercentDepthUsd({
      horizonUrl: publicCfg.urls.horizonPubnet,
      selling: xlmAsset,
      buying: usdcAsset,
      timeoutMs: httpTimeoutMs,
      fetchFn,
    }),
    fetchSdexTwoPercentDepthUsd({
      horizonUrl: publicCfg.urls.horizonPubnet,
      selling: ustryAsset,
      buying: usdcAsset,
      timeoutMs: httpTimeoutMs,
      fetchFn,
    }),
    fetchHorizonIssuerFlags({
      horizonUrl: publicCfg.urls.horizonPubnet,
      assetCode: "EURC",
      assetIssuer: EURC_MAINNET_ISSUER,
      timeoutMs: httpTimeoutMs,
      fetchFn,
    }),
    fetchHorizonIssuerFlags({
      horizonUrl: publicCfg.urls.horizonPubnet,
      assetCode: "USDC",
      assetIssuer: USDC_MAINNET_ISSUER,
      timeoutMs: httpTimeoutMs,
      fetchFn,
    }),
    fetchHorizonIssuerFlags({
      horizonUrl: publicCfg.urls.horizonPubnet,
      assetCode: publicCfg.mainnetRwa.code,
      assetIssuer: publicCfg.mainnetRwa.issuer,
      timeoutMs: httpTimeoutMs,
      fetchFn,
    }),
  ]);

  const testnetCrypto = unwrapSettled(testnetCryptoSettled);
  const testnetFx = unwrapSettled(testnetFxSettled);
  const mainnetCrypto = unwrapSettled(mainnetCryptoSettled);
  const pythRes = unwrapSettled(pythSettled);
  const redstoneRes = unwrapSettled(redstoneSettled);
  const marketSpotRes = unwrapSettled(marketSpotSettled);
  const chaosRes = unwrapSettled(chaosSettled);
  const oracleEurcStatus = unwrapSettled(oracleEurcStatusSettled);
  const oracleXlmStatus = unwrapSettled(oracleXlmStatusSettled);
  const ttlRes = unwrapSettled(ttlSettled);
  const mainnetTtlRes = unwrapSettled(mainnetTtlSettled);

  const testnetCryptoLiveCount = (testnetCrypto.value ?? []).filter((r) => r.ok).length;
  const testnetFxLiveCount = (testnetFx.value ?? []).filter((r) => r.ok).length;
  const mainnetCryptoLiveCount = (mainnetCrypto.value ?? []).filter((r) => r.ok).length;
  const allLiveFeedsFailed =
    testnetCryptoLiveCount === 0 &&
    testnetFxLiveCount === 0 &&
    mainnetCryptoLiveCount === 0 &&
    !ttlRes.ok;

  if (allLiveFeedsFailed && cachedEnvelope !== null) {
    const staleAgeMs = nowMs - cachedEnvelope.cachedAtMs;
    if (staleAgeMs >= 0 && staleAgeMs <= TELEMETRY_STALE_TTL_SECS * 1000) {
      return {
        ...cachedEnvelope.snapshot,
        cacheStatus: "STALE",
        degraded: true,
      };
    }
  }

  const eurcDepth = unwrapSettled(eurcDepthSettled);
  const xlmDepth = unwrapSettled(xlmDepthSettled);
  const ustryDepth = unwrapSettled(ustryDepthSettled);
  const eurcFlags = unwrapSettled(eurcFlagsSettled);
  const usdcFlags = unwrapSettled(usdcFlagsSettled);
  const ustryFlags = unwrapSettled(ustryFlagsSettled);

  const testnetCryptoBySym = toMapBySymbol(testnetCrypto.value ?? []);
  const testnetFxBySym = toMapBySymbol(testnetFx.value ?? []);
  const mainnetCryptoBySym = toMapBySymbol(mainnetCrypto.value ?? []);
  const pythByKey = new Map((pythRes.value ?? []).map((item) => [item.key, item]));
  const redstoneBySym = toMapBySymbol(redstoneRes.value ?? []);
  const marketSpotBySym = new Map((marketSpotRes.value ?? []).map((item) => [item.symbol, item]));
  const chaosBySym = toMapBySymbol(chaosRes.value ?? []);

  const oracleStatusBySym = new Map<string, OnChainOracleAssetStatus>();
  if (oracleEurcStatus.value) {
    oracleStatusBySym.set("EURC", oracleEurcStatus.value);
  }
  if (oracleXlmStatus.value) {
    oracleStatusBySym.set("XLM", oracleXlmStatus.value);
  }

  const depthByAssetId = new Map<string, number | null>([
    ["EURC:TESTNET_FX", eurcDepth.value],
    ["XLM:native", xlmDepth.value],
    [`${publicCfg.mainnetRwa.code}:${publicCfg.mainnetRwa.issuer}`, ustryDepth.value],
  ]);

  const flagsByAssetId = new Map<string, IssuerFlagsResult | null>([
    ["EURC:TESTNET_FX", eurcFlags.value],
    [`USDC:${USDC_MAINNET_ISSUER}`, usdcFlags.value],
    [`${publicCfg.mainnetRwa.code}:${publicCfg.mainnetRwa.issuer}`, ustryFlags.value],
  ]);

  const oracleTtlLedgers = oracleId ? (ttlRes.value?.ttlByContract.get(oracleId) ?? null) : null;
  const reflectorTtlLedgers =
    ttlRes.value?.ttlByContract.get(publicCfg.reflectorTestnet.cryptoId) ?? null;
  const mainnetReflectorTtlLedgers =
    mainnetTtlRes.value?.ttlByContract.get(publicCfg.mainnetReflectorCryptoId) ?? null;
  const mainnetRedstoneTtlLedgers =
    mainnetTtlRes.value?.ttlByContract.get(mainnetRedstoneContractId) ?? null;

  let anyRowDegraded = false;
  const assets: AssetRiskReport[] = TRACKED_ASSETS.map((descriptor) => {
    const built = buildAssetRiskRow({
      descriptor,
      publicCfg,
      testnetCryptoBySym,
      testnetFxBySym,
      mainnetCryptoBySym,
      marketSpotBySym,
      pythByKey,
      redstoneBySym,
      chaosBySym,
      oracleStatusBySym,
      oracleTtlLedgers,
      reflectorTtlLedgers,
      mainnetReflectorTtlLedgers,
      mainnetRedstoneTtlLedgers,
      depthByAssetId,
      flagsByAssetId,
    });
    if (built.rowDegraded) {
      anyRowDegraded = true;
    }
    return built.row;
  });

  const pythExpectedButDegraded =
    pythApiKey !== null && (pythRes.value ?? []).some((item) => !item.ok);

  const degraded =
    cacheErrorDegraded ||
    anyRowDegraded ||
    !ttlRes.ok ||
    !eurcDepth.ok ||
    !xlmDepth.ok ||
    !ustryDepth.ok ||
    !eurcFlags.ok ||
    !usdcFlags.ok ||
    !ustryFlags.ok ||
    pythExpectedButDegraded;

  const latestTestnetLedger = ttlRes.value?.latestLedger ?? 0;
  const snapshot: TelemetryResponse = TelemetryResponseSchema.parse({
    generatedAt: new Date(nowMs).toISOString(),
    snapshotHash: computeSnapshotHash(latestTestnetLedger, assets),
    cacheStatus: "MISS",
    degraded,
    latestTestnetLedger,
    assets,
    bootstrapProofs: manifest?.bootstrapTransactions ?? [],
  });

  if (cacheStore !== null) {
    try {
      await cacheStore.set(
        TELEMETRY_CACHE_KEY,
        {
          cachedAtMs: nowMs,
          snapshot,
        } satisfies TelemetryCacheEnvelope,
        { ex: TELEMETRY_STALE_TTL_SECS },
      );
    } catch {
      return {
        ...snapshot,
        degraded: true,
      };
    }
  }

  return snapshot;
}
