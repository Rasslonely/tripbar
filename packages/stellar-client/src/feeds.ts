import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  nativeToScVal,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { DEFAULT_MAINNET_RWA } from "@tripbar/shared/config";
import {
  normalizePriceTo1e14,
  normalizePythPriceTo1e14,
  price1e14ToUsdNumber,
} from "@tripbar/shared/normalize";
import type { FeedStatus } from "@tripbar/shared/schemas";
import { z } from "zod";

export const DEFAULT_FEED_TIMEOUT_MS = 4_500;
export const DEFAULT_RPC_TIMEOUT_MS = 8_000;
export const DEFAULT_PYTH_CRYPTO_MAX_AGE_SECS = 3_600;
export const DEFAULT_PYTH_FX_MAX_AGE_SECS = 72 * 3_600;

export interface TrackedAssetDescriptor {
  readonly id: string;
  readonly code: string;
  readonly issuer: string | null;
  readonly isSandboxOnly: boolean;
  readonly oracleSymbol: string;
  readonly pythKey: "XLM" | "USDC" | "EURC" | "EUR_FX" | "BTC" | "ETH" | null;
  readonly sep40Kind: "Other";
}

export const TRACKED_ASSETS: readonly TrackedAssetDescriptor[] = [
  {
    id: "EURC:TESTNET_FX",
    code: "EURC",
    issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2",
    isSandboxOnly: false,
    oracleSymbol: "EURC",
    pythKey: "EURC",
    sep40Kind: "Other",
  },
  {
    id: "XLM:native",
    code: "XLM",
    issuer: null,
    isSandboxOnly: false,
    oracleSymbol: "XLM",
    pythKey: "XLM",
    sep40Kind: "Other",
  },
  {
    id: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    code: "USDC",
    issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    isSandboxOnly: false,
    oracleSymbol: "USDC",
    pythKey: "USDC",
    sep40Kind: "Other",
  },
  {
    id: "BTC:native-proxy",
    code: "BTC",
    issuer: null,
    isSandboxOnly: false,
    oracleSymbol: "BTC",
    pythKey: "BTC",
    sep40Kind: "Other",
  },
  {
    id: "ETH:native-proxy",
    code: "ETH",
    issuer: null,
    isSandboxOnly: false,
    oracleSymbol: "ETH",
    pythKey: "ETH",
    sep40Kind: "Other",
  },
  {
    id: `${DEFAULT_MAINNET_RWA.code}:${DEFAULT_MAINNET_RWA.issuer}`,
    code: DEFAULT_MAINNET_RWA.code,
    issuer: DEFAULT_MAINNET_RWA.issuer,
    isSandboxOnly: false,
    oracleSymbol: DEFAULT_MAINNET_RWA.code,
    pythKey: null,
    sep40Kind: "Other",
  },
] as const;

export interface FeedReadingSuccess {
  readonly ok: true;
  readonly status: "LIVE";
  readonly symbol: string;
  readonly price1e14: bigint;
  readonly usdPrice: number;
  readonly timestamp: number;
  readonly reason: null;
}

export interface FeedReadingFailure {
  readonly ok: false;
  readonly status: Exclude<FeedStatus, "LIVE">;
  readonly symbol: string;
  readonly price1e14: null;
  readonly usdPrice: null;
  readonly timestamp: null;
  readonly reason: string;
}

export type FeedReading = FeedReadingSuccess | FeedReadingFailure;

export type PythFeedReading =
  | (FeedReadingSuccess & { readonly key: string; readonly feedId: string })
  | (FeedReadingFailure & { readonly key: string; readonly feedId: string });

const PythParsedEntrySchema = z.object({
  id: z.string().min(1),
  price: z.object({
    price: z.string().regex(/^-?\d+$/),
    expo: z.number().int(),
    publish_time: z.number().int().nonnegative(),
  }),
});

const PythResponseSchema = z.object({
  parsed: z.array(PythParsedEntrySchema),
});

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

function parsePriceData(value: unknown): { price: bigint; timestamp: number } | null {
  if (value === null || value === undefined || typeof value !== "object") {
    return null;
  }
  const rec = value as Record<string, unknown>;
  const rawPrice = rec.price;
  const rawTs = rec.timestamp;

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
  if (typeof rawTs === "bigint") {
    timestamp = Number(rawTs);
  } else if (typeof rawTs === "number" && Number.isFinite(rawTs)) {
    timestamp = rawTs;
  } else if (typeof rawTs === "string" && /^\d+$/.test(rawTs)) {
    timestamp = Number(rawTs);
  } else {
    return null;
  }

  return { price, timestamp };
}

function degradedFeed(symbol: string, reason: string): FeedReadingFailure {
  return {
    ok: false,
    status: "DEGRADED",
    symbol,
    price1e14: null,
    usdPrice: null,
    timestamp: null,
    reason,
  };
}

/**
 * Queries one or more `Asset::Other(symbol)` prices from a SEP-40 Reflector (or compatible) contract
 * using read-only `simulateTransaction` and normalizes them to canonical `10^14` precision.
 */
export async function fetchReflectorPrices(opts: {
  readonly rpcUrl: string;
  readonly contractId: string;
  readonly symbols: readonly string[];
  readonly networkPassphrase?: string;
  readonly timeoutMs?: number;
}): Promise<readonly FeedReading[]> {
  if (opts.symbols.length === 0) {
    return [];
  }

  const timeoutMs = opts.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const networkPassphrase = opts.networkPassphrase ?? Networks.TESTNET;
  let server: rpc.Server;
  try {
    server = new rpc.Server(opts.rpcUrl, {
      allowHttp: opts.rpcUrl.startsWith("http://"),
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return opts.symbols.map((symbol) => degradedFeed(symbol, `RPC_INIT_FAILED: ${msg}`));
  }
  const simAccount = new Account(Keypair.random().publicKey(), "0");
  const contract = new Contract(opts.contractId);

  let decimals = 14;
  try {
    const decTx = new TransactionBuilder(simAccount, {
      fee: "100",
      networkPassphrase,
    })
      .addOperation(contract.call("decimals"))
      .setTimeout(30)
      .build();
    const decSim = await withTimeout(
      server.simulateTransaction(decTx),
      timeoutMs,
      `decimals(${opts.contractId})`,
    );
    if (rpc.Api.isSimulationError(decSim) || !decSim.result) {
      return opts.symbols.map((symbol) => degradedFeed(symbol, "DECIMALS_SIMULATION_FAILED"));
    }
    const decoded = scValToNative(decSim.result.retval);
    decimals = typeof decoded === "number" ? decoded : Number(decoded);
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
      return opts.symbols.map((symbol) =>
        degradedFeed(symbol, `INVALID_DECIMALS_${String(decoded)}`),
      );
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return opts.symbols.map((symbol) => degradedFeed(symbol, `RPC_ERROR: ${msg}`));
  }

  const settled = await Promise.allSettled(
    opts.symbols.map(async (symbol): Promise<FeedReading> => {
      const assetScVal = xdr.ScVal.scvVec([
        xdr.ScVal.scvSymbol("Other"),
        xdr.ScVal.scvSymbol(symbol),
      ]);
      const tx = new TransactionBuilder(simAccount, {
        fee: "100",
        networkPassphrase,
      })
        .addOperation(contract.call("lastprice", assetScVal))
        .setTimeout(30)
        .build();

      const sim = await withTimeout(
        server.simulateTransaction(tx),
        timeoutMs,
        `lastprice(${symbol})`,
      );
      if (rpc.Api.isSimulationError(sim) || !sim.result) {
        return degradedFeed(symbol, "SIMULATION_ERROR");
      }

      const parsed = parsePriceData(scValToNative(sim.result.retval));
      if (!parsed) {
        return degradedFeed(symbol, "FEED_RETURNED_NONE");
      }

      try {
        const price1e14 = normalizePriceTo1e14(parsed.price, decimals);
        return {
          ok: true,
          status: "LIVE",
          symbol,
          price1e14,
          usdPrice: price1e14ToUsdNumber(price1e14),
          timestamp: parsed.timestamp,
          reason: null,
        };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return degradedFeed(symbol, `NORMALIZE_FAILED: ${msg}`);
      }
    }),
  );

  return settled.map((item, idx) => {
    if (item.status === "fulfilled") {
      return item.value;
    }
    const sym = opts.symbols[idx] ?? "UNKNOWN";
    const msg = item.reason instanceof Error ? item.reason.message : String(item.reason);
    return degradedFeed(sym, `RPC_FAILED: ${msg}`);
  });
}

/**
 * Parses and normalizes a Pyth Hermes `/v2/updates/price/latest` JSON payload into canonical `10^14` cells.
 * Marks malformed/zero/negative cells `DEGRADED` without discarding healthy entries.
 */
export function parsePythLatestPayload(
  rawJson: unknown,
  feedIds: Readonly<Record<string, string>>,
  opts?: {
    readonly nowSecs?: number;
    readonly cryptoMaxAgeSecs?: number;
    readonly fxMaxAgeSecs?: number;
  },
): readonly PythFeedReading[] {
  const entries = Object.entries(feedIds);
  const parsedBody = PythResponseSchema.safeParse(rawJson);
  if (!parsedBody.success) {
    return entries.map(([key, feedId]) => ({
      ...degradedFeed(key, "PYTH_SCHEMA_INVALID"),
      key,
      feedId,
    }));
  }

  const byId = new Map(parsedBody.data.parsed.map((item) => [item.id.toLowerCase(), item]));
  const nowSecs = opts?.nowSecs ?? Math.floor(Date.now() / 1000);
  const cryptoMaxAge = opts?.cryptoMaxAgeSecs ?? DEFAULT_PYTH_CRYPTO_MAX_AGE_SECS;
  const fxMaxAge = opts?.fxMaxAgeSecs ?? DEFAULT_PYTH_FX_MAX_AGE_SECS;

  return entries.map(([key, feedId]) => {
    const item = byId.get(feedId.toLowerCase());
    if (!item) {
      return {
        ...degradedFeed(key, "PYTH_FEED_MISSING"),
        key,
        feedId,
      };
    }

    const maxAge = key === "EUR_FX" ? fxMaxAge : cryptoMaxAge;
    const ageSecs = nowSecs - item.price.publish_time;
    if (ageSecs > maxAge) {
      return {
        ...degradedFeed(key, `PYTH_STALE_FEED (${String(ageSecs)}s)`),
        key,
        feedId,
      };
    }

    try {
      const price1e14 = normalizePythPriceTo1e14(item.price.price, item.price.expo);
      return {
        ok: true,
        status: "LIVE",
        symbol: key,
        key,
        feedId,
        price1e14,
        usdPrice: price1e14ToUsdNumber(price1e14),
        timestamp: item.price.publish_time,
        reason: null,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        ...degradedFeed(key, `PYTH_INVALID_VALUE: ${msg}`),
        key,
        feedId,
      };
    }
  });
}

/**
 * Fetches Pyth Hermes latest prices with `4.5s` `AbortSignal.timeout`.
 * Returns `UNCONFIGURED` cleanly when `apiKey` is unset (unless `allowUnauthenticated` is specified).
 */
export async function fetchPythPrices(opts: {
  readonly hermesUrl: string;
  readonly feedIds: Readonly<Record<string, string>>;
  readonly apiKey?: string | null;
  readonly allowUnauthenticated?: boolean;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}): Promise<readonly PythFeedReading[]> {
  const entries = Object.entries(opts.feedIds);
  const trimmedKey = opts.apiKey?.trim();
  if (!trimmedKey && !opts.allowUnauthenticated) {
    return entries.map(([key, feedId]) => ({
      ok: false,
      status: "UNCONFIGURED",
      symbol: key,
      key,
      feedId,
      price1e14: null,
      usdPrice: null,
      timestamp: null,
      reason: "PYTH_API_KEY_UNSET",
    }));
  }

  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_FEED_TIMEOUT_MS;
  const url = new URL("/v2/updates/price/latest", opts.hermesUrl);
  for (const [, feedId] of entries) {
    url.searchParams.append("ids[]", feedId);
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }

  try {
    const response = await fetchFn(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return entries.map(([key, feedId]) => ({
        ...degradedFeed(key, `PYTH_HTTP_${String(response.status)}`),
        key,
        feedId,
      }));
    }
    const json: unknown = await response.json();
    return parsePythLatestPayload(json, opts.feedIds);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return entries.map(([key, feedId]) => ({
      ...degradedFeed(key, `PYTH_FETCH_FAILED: ${msg}`),
      key,
      feedId,
    }));
  }
}

/**
 * Fetches an optional Mainnet RedStone SEP-40 price.
 * Returns `UNCONFIGURED` cleanly without RPC calls when `contractId` is `null` or blank.
 */
export async function fetchOptionalRedstonePrice(opts: {
  readonly rpcUrl: string;
  readonly contractId: string | null;
  readonly symbol: string;
  readonly networkPassphrase?: string;
  readonly timeoutMs?: number;
}): Promise<FeedReading> {
  const contractId = opts.contractId?.trim() ?? "";
  if (contractId.length === 0) {
    return {
      ok: false,
      status: "UNCONFIGURED",
      symbol: opts.symbol,
      price1e14: null,
      usdPrice: null,
      timestamp: null,
      reason: "REDSTONE_UNCONFIGURED",
    };
  }

  const results = await fetchReflectorPrices({
    rpcUrl: opts.rpcUrl,
    contractId,
    symbols: [opts.symbol],
    networkPassphrase: opts.networkPassphrase ?? Networks.PUBLIC,
    ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
  });
  return results[0] ?? degradedFeed(opts.symbol, "REDSTONE_EMPTY_RESULT");
}

const DEFAULT_REDSTONE_BATCH_SYMBOLS = ["XLM", "USDC", "BTC", "ETH", "USTRY"] as const;
const REDSTONE_DECIMALS = 8;

function parseRedstoneInteger(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  return null;
}

/**
 * Fetches live Mainnet RedStone prices using two parallel read-only Soroban RPC simulations ($0, zero API key):
 * 1) Multi-feed adapter `read_price_data` batch call (8 decimals, ms timestamp) for XLM/USDC/BTC/ETH/USTRY.
 * 2) SEP-40 wrapper `decimals` + `lastprice(Asset::Stellar(EURC_SAC))` for EURC.
 */
export async function fetchMainnetRedstonePrices(opts: {
  readonly rpcUrl: string;
  readonly multiFeedAdapterId: string;
  readonly sep40WrapperId: string;
  readonly eurcMainnetSacId: string;
  readonly batchSymbols?: readonly string[];
  readonly networkPassphrase?: string;
  readonly timeoutMs?: number;
}): Promise<readonly FeedReading[]> {
  const batchSymbols = opts.batchSymbols ?? DEFAULT_REDSTONE_BATCH_SYMBOLS;
  const allSymbols = [...batchSymbols, "EURC"];
  const timeoutMs = opts.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const networkPassphrase = opts.networkPassphrase ?? Networks.PUBLIC;

  let server: rpc.Server;
  try {
    server = new rpc.Server(opts.rpcUrl, {
      allowHttp: opts.rpcUrl.startsWith("http://"),
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return allSymbols.map((symbol) => degradedFeed(symbol, `REDSTONE_RPC_INIT_FAILED: ${msg}`));
  }

  const simAccount = new Account(Keypair.random().publicKey(), "0");

  const readBatch = async (): Promise<readonly FeedReading[]> => {
    if (batchSymbols.length === 0) {
      return [];
    }
    try {
      const adapter = new Contract(opts.multiFeedAdapterId);
      const batchArg = xdr.ScVal.scvVec(
        batchSymbols.map((sym) => nativeToScVal(sym, { type: "string" })),
      );
      const tx = new TransactionBuilder(simAccount, {
        fee: "100",
        networkPassphrase,
      })
        .addOperation(adapter.call("read_price_data", batchArg))
        .setTimeout(30)
        .build();

      const sim = await withTimeout(
        server.simulateTransaction(tx),
        timeoutMs,
        "redstone_read_price_data",
      );
      if (rpc.Api.isSimulationError(sim) || !sim.result) {
        return batchSymbols.map((symbol) => degradedFeed(symbol, "REDSTONE_SIMULATION_ERROR"));
      }

      const decoded = scValToNative(sim.result.retval);
      if (!Array.isArray(decoded) || decoded.length !== batchSymbols.length) {
        return batchSymbols.map((symbol) => degradedFeed(symbol, "REDSTONE_MALFORMED_BATCH"));
      }

      return batchSymbols.map((symbol, idx) => {
        const entry = decoded[idx];
        if (entry === null || entry === undefined || typeof entry !== "object") {
          return degradedFeed(symbol, "REDSTONE_ENTRY_INVALID");
        }
        const rec = entry as Record<string, unknown>;
        const rawPrice = parseRedstoneInteger(rec.price);
        const rawTsMs = parseRedstoneInteger(rec.package_timestamp);
        if (rawPrice === null || rawPrice <= 0n || rawTsMs === null || rawTsMs <= 0n) {
          return degradedFeed(symbol, "REDSTONE_NON_POSITIVE_DATA");
        }
        try {
          const price1e14 = normalizePriceTo1e14(rawPrice, REDSTONE_DECIMALS);
          return {
            ok: true,
            status: "LIVE",
            symbol,
            price1e14,
            usdPrice: price1e14ToUsdNumber(price1e14),
            timestamp: Math.floor(Number(rawTsMs) / 1000),
            reason: null,
          };
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          return degradedFeed(symbol, `REDSTONE_NORMALIZE_FAILED: ${msg}`);
        }
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return batchSymbols.map((symbol) => degradedFeed(symbol, `REDSTONE_RPC_FAILED: ${msg}`));
    }
  };

  const readEurcSep40 = async (): Promise<FeedReading> => {
    try {
      const wrapper = new Contract(opts.sep40WrapperId);
      const decTx = new TransactionBuilder(simAccount, {
        fee: "100",
        networkPassphrase,
      })
        .addOperation(wrapper.call("decimals"))
        .setTimeout(30)
        .build();
      const assetScVal = xdr.ScVal.scvVec([
        xdr.ScVal.scvSymbol("Stellar"),
        Address.fromString(opts.eurcMainnetSacId).toScVal(),
      ]);
      const priceTx = new TransactionBuilder(simAccount, {
        fee: "100",
        networkPassphrase,
      })
        .addOperation(wrapper.call("lastprice", assetScVal))
        .setTimeout(30)
        .build();

      const [decSim, priceSim] = await Promise.all([
        withTimeout(server.simulateTransaction(decTx), timeoutMs, "redstone_sep40_decimals"),
        withTimeout(
          server.simulateTransaction(priceTx),
          timeoutMs,
          "redstone_sep40_lastprice_eurc",
        ),
      ]);

      if (rpc.Api.isSimulationError(decSim) || !decSim.result) {
        return degradedFeed("EURC", "REDSTONE_DECIMALS_SIMULATION_FAILED");
      }
      const decodedDecimals = scValToNative(decSim.result.retval);
      const decimals =
        typeof decodedDecimals === "number" ? decodedDecimals : Number(decodedDecimals);
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
        return degradedFeed("EURC", `REDSTONE_INVALID_DECIMALS_${String(decodedDecimals)}`);
      }

      if (rpc.Api.isSimulationError(priceSim) || !priceSim.result) {
        return degradedFeed("EURC", "REDSTONE_EURC_SIMULATION_FAILED");
      }
      const parsed = parsePriceData(scValToNative(priceSim.result.retval));
      if (!parsed || parsed.price <= 0n) {
        return degradedFeed("EURC", "REDSTONE_EURC_RETURNED_NONE");
      }

      const price1e14 = normalizePriceTo1e14(parsed.price, decimals);
      return {
        ok: true,
        status: "LIVE",
        symbol: "EURC",
        price1e14,
        usdPrice: price1e14ToUsdNumber(price1e14),
        timestamp: parsed.timestamp,
        reason: null,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return degradedFeed("EURC", `REDSTONE_EURC_RPC_FAILED: ${msg}`);
    }
  };

  const [batchResults, eurcResult] = await Promise.all([readBatch(), readEurcSep40()]);
  return [...batchResults, eurcResult];
}

export interface MarketSpotReading extends FeedReadingSuccess {
  readonly sourceLabel: "CoinGecko Spot" | "Kraken Spot";
}

export type MarketSpotResult = MarketSpotReading | FeedReadingFailure;

const COINGECKO_SPOT_URL =
  "https://api.coingecko.com/api/v3/simple/price?ids=stellar,usd-coin,euro-coin,bitcoin,ethereum&vs_currencies=usd";
const KRAKEN_SPOT_URL = "https://api.kraken.com/0/public/Ticker?pair=XLMUSD,USDCUSD,BTCUSD,ETHUSD";

const COINGECKO_SYMBOL_MAP: ReadonlyArray<readonly [string, string]> = [
  ["stellar", "XLM"],
  ["usd-coin", "USDC"],
  ["euro-coin", "EURC"],
  ["bitcoin", "BTC"],
  ["ethereum", "ETH"],
];

const KRAKEN_SYMBOL_MAP: ReadonlyArray<readonly [readonly string[], string]> = [
  [["XXLMZUSD", "XLMUSD"], "XLM"],
  [["USDCUSD"], "USDC"],
  [["XXBTZUSD", "XBTUSD", "BTCUSD"], "BTC"],
  [["XETHZUSD", "ETHUSD"], "ETH"],
];

function positiveUsdTo1e14(usd: number): bigint | null {
  if (!Number.isFinite(usd) || usd <= 0) {
    return null;
  }
  const scaled = Math.round(usd * 1e8);
  if (!Number.isSafeInteger(scaled) || scaled <= 0) {
    return null;
  }
  return BigInt(scaled) * 1_000_000n;
}

const CoinGeckoSpotSchema = z.record(
  z.string(),
  z.object({
    usd: z.number().finite().positive().optional(),
  }),
);

const KrakenTickerSchema = z.object({
  result: z
    .record(
      z.string(),
      z.object({
        c: z.array(z.string()).min(1).optional(),
      }),
    )
    .optional(),
});

/**
 * Best-effort zero-key public market spot reference feed (CoinGecko primary, Kraken fallback).
 * Strictly non-fatal: never throws and returns DEGRADED cells on rate limits or network failures.
 */
export async function fetchPublicMarketSpotPrices(opts?: {
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}): Promise<readonly MarketSpotResult[]> {
  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_FEED_TIMEOUT_MS;
  const nowSecs = Math.floor(Date.now() / 1000);
  const providerErrors: string[] = [];

  // Primary: CoinGecko simple price endpoint (covers XLM, USDC, EURC, BTC, ETH)
  try {
    const cgRes = await fetchFn(COINGECKO_SPOT_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (cgRes.ok) {
      const json: unknown = await cgRes.json();
      const parsed = CoinGeckoSpotSchema.safeParse(json);
      if (parsed.success) {
        const readings: MarketSpotResult[] = [];
        for (const [cgId, symbol] of COINGECKO_SYMBOL_MAP) {
          const usd = parsed.data[cgId]?.usd;
          const price1e14 = usd !== undefined ? positiveUsdTo1e14(usd) : null;
          if (price1e14 !== null && usd !== undefined) {
            readings.push({
              ok: true,
              status: "LIVE",
              symbol,
              price1e14,
              usdPrice: price1e14ToUsdNumber(price1e14),
              timestamp: nowSecs,
              reason: null,
              sourceLabel: "CoinGecko Spot",
            });
          } else {
            readings.push(degradedFeed(symbol, "COINGECKO_SYMBOL_MISSING"));
          }
        }
        if (readings.some((item) => item.ok)) {
          return readings;
        }
      }
    }
  } catch (error) {
    providerErrors.push(`coingecko:${error instanceof Error ? error.message : String(error)}`);
  }

  // Fallback: Kraken public ticker endpoint (covers XLM, USDC, BTC, ETH)
  try {
    const krakenRes = await fetchFn(KRAKEN_SPOT_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (krakenRes.ok) {
      const json: unknown = await krakenRes.json();
      const parsed = KrakenTickerSchema.safeParse(json);
      if (parsed.success && parsed.data.result) {
        const resultMap = parsed.data.result;
        const readings: MarketSpotResult[] = [];
        for (const [pairKeys, symbol] of KRAKEN_SYMBOL_MAP) {
          const matchedKey = pairKeys.find((k) => k in resultMap);
          const lastTradeRaw = matchedKey ? resultMap[matchedKey]?.c?.[0] : undefined;
          const usd = lastTradeRaw !== undefined ? Number(lastTradeRaw) : Number.NaN;
          const price1e14 = positiveUsdTo1e14(usd);
          if (price1e14 !== null) {
            readings.push({
              ok: true,
              status: "LIVE",
              symbol,
              price1e14,
              usdPrice: price1e14ToUsdNumber(price1e14),
              timestamp: nowSecs,
              reason: null,
              sourceLabel: "Kraken Spot",
            });
          } else {
            readings.push(degradedFeed(symbol, "KRAKEN_PAIR_MISSING"));
          }
        }
        if (readings.some((item) => item.ok)) {
          return readings;
        }
      }
    }
  } catch (error) {
    providerErrors.push(`kraken:${error instanceof Error ? error.message : String(error)}`);
  }

  const reason =
    providerErrors.length > 0
      ? `PUBLIC_MARKET_SPOT_UNAVAILABLE (${providerErrors.join("; ")})`
      : "PUBLIC_MARKET_SPOT_UNAVAILABLE";
  return COINGECKO_SYMBOL_MAP.map(([, symbol]) => degradedFeed(symbol, reason));
}
