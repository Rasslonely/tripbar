import { Address, Contract, rpc, StrKey } from "@stellar/stellar-sdk";
import type { IssuerFlags } from "@tripbar/shared/schemas";
import { z } from "zod";
import { DEFAULT_FEED_TIMEOUT_MS, DEFAULT_RPC_TIMEOUT_MS, withTimeout } from "./feeds";

export interface HorizonOrderBookLevel {
  readonly price: string;
  readonly amount: string;
}

export interface HorizonOrderBookInput {
  readonly bids: readonly HorizonOrderBookLevel[];
  readonly asks: readonly HorizonOrderBookLevel[];
}

export interface HorizonAssetDescriptor {
  readonly code: string;
  readonly issuer: string | null;
}

export interface IssuerFlagsResult {
  readonly found: boolean;
  readonly authorizedAccounts: number;
  readonly flags: IssuerFlags;
}

export interface ContractTtlResult {
  readonly latestLedger: number;
  readonly ttlByContract: ReadonlyMap<string, number>;
}

export const HorizonOrderBookSchema = z.object({
  bids: z.array(
    z.object({
      price: z.string(),
      amount: z.string(),
    }),
  ),
  asks: z.array(
    z.object({
      price: z.string(),
      amount: z.string(),
    }),
  ),
});

export const HorizonAssetRecordSchema = z.object({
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

export const HorizonAssetsSchema = z.object({
  _embedded: z.object({
    records: z.array(HorizonAssetRecordSchema),
  }),
});

export type HorizonAssetRecord = z.infer<typeof HorizonAssetRecordSchema>;

/**
 * Computes conservative USD manipulation cost within `+-2%` of SDEX mid-price.
 * In Horizon `/order_book`, `bids[i].amount` is denominated in the counter (USD) asset,
 * while `asks[i].amount` is denominated in the base asset (`USD = amount * price`).
 */
export function computeTwoPercentDepthUsd(orderBook: HorizonOrderBookInput): number {
  if (orderBook.bids.length === 0 || orderBook.asks.length === 0) {
    return 0;
  }
  const bestBid = Number(orderBook.bids[0]?.price);
  const bestAsk = Number(orderBook.asks[0]?.price);
  if (!Number.isFinite(bestBid) || !Number.isFinite(bestAsk) || bestBid <= 0 || bestAsk <= 0) {
    return 0;
  }

  const mid = (bestBid + bestAsk) / 2;
  const minPrice = mid * 0.98;
  const maxPrice = mid * 1.02;

  let bidDepthUsd = 0;
  for (const level of orderBook.bids) {
    const price = Number(level.price);
    const amount = Number(level.amount);
    if (
      Number.isFinite(price) &&
      Number.isFinite(amount) &&
      price >= minPrice &&
      price <= maxPrice &&
      amount > 0
    ) {
      bidDepthUsd += amount;
    }
  }

  let askDepthUsd = 0;
  for (const level of orderBook.asks) {
    const price = Number(level.price);
    const amount = Number(level.amount);
    if (
      Number.isFinite(price) &&
      Number.isFinite(amount) &&
      price >= minPrice &&
      price <= maxPrice &&
      amount > 0
    ) {
      askDepthUsd += amount * price;
    }
  }

  const minDepth = Math.min(bidDepthUsd, askDepthUsd);
  return Number.isFinite(minDepth) && minDepth > 0 ? minDepth : 0;
}

/**
 * Extracts exact `(assetCode, assetIssuer)` flags from Horizon `/assets` records.
 */
export function extractIssuerFlags(
  records: readonly HorizonAssetRecord[],
  assetCode: string,
  assetIssuer: string,
): IssuerFlagsResult {
  const match = records.find(
    (rec) => rec.asset_code === assetCode && rec.asset_issuer === assetIssuer,
  );
  if (!match) {
    return {
      found: false,
      authorizedAccounts: 0,
      flags: {
        authRequired: false,
        authRevocable: false,
        authClawbackEnabled: false,
      },
    };
  }
  return {
    found: true,
    authorizedAccounts: match.accounts?.authorized ?? 0,
    flags: {
      authRequired: match.flags.auth_required,
      authRevocable: match.flags.auth_revocable,
      authClawbackEnabled: match.flags.auth_clawback_enabled,
    },
  };
}

/**
 * Computes remaining Soroban contract TTL ledgers (`max(0, liveUntilLedgerSeq - latestLedger)`).
 */
export function computeRemainingTtlLedgers(
  liveUntilLedgerSeq: number | null | undefined,
  latestLedger: number,
): number {
  if (
    liveUntilLedgerSeq === null ||
    liveUntilLedgerSeq === undefined ||
    !Number.isFinite(liveUntilLedgerSeq) ||
    !Number.isFinite(latestLedger)
  ) {
    return 0;
  }
  return Math.max(0, Math.floor(liveUntilLedgerSeq) - Math.floor(latestLedger));
}

function appendOrderBookAssetParams(
  params: URLSearchParams,
  prefix: "selling" | "buying",
  asset: HorizonAssetDescriptor,
): void {
  if (asset.issuer === null) {
    params.set(`${prefix}_asset_type`, "native");
    return;
  }
  const assetType = asset.code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12";
  params.set(`${prefix}_asset_type`, assetType);
  params.set(`${prefix}_asset_code`, asset.code);
  params.set(`${prefix}_asset_issuer`, asset.issuer);
}

/**
 * Fetches a Horizon `/order_book` snapshot and returns conservative `+-2%` depth in USD.
 */
export async function fetchSdexTwoPercentDepthUsd(opts: {
  readonly horizonUrl: string;
  readonly selling: HorizonAssetDescriptor;
  readonly buying: HorizonAssetDescriptor;
  readonly limit?: number;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}): Promise<number> {
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_FEED_TIMEOUT_MS;
  const url = new URL("/order_book", opts.horizonUrl);
  appendOrderBookAssetParams(url.searchParams, "selling", opts.selling);
  appendOrderBookAssetParams(url.searchParams, "buying", opts.buying);
  url.searchParams.set("limit", String(opts.limit ?? 50));

  const res = await fetchFn(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`Horizon /order_book failed with HTTP ${String(res.status)}`);
  }
  const json: unknown = await res.json();
  const parsed = HorizonOrderBookSchema.parse(json);
  return computeTwoPercentDepthUsd(parsed);
}

/**
 * Fetches Horizon `/assets` flags for a classic Stellar asset issuer (`auth_clawback_enabled`, etc.).
 */
export async function fetchHorizonIssuerFlags(opts: {
  readonly horizonUrl: string;
  readonly assetCode: string;
  readonly assetIssuer: string;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}): Promise<IssuerFlagsResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_FEED_TIMEOUT_MS;
  const url = new URL("/assets", opts.horizonUrl);
  url.searchParams.set("asset_code", opts.assetCode);
  url.searchParams.set("asset_issuer", opts.assetIssuer);

  const res = await fetchFn(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`Horizon /assets failed with HTTP ${String(res.status)}`);
  }
  const json: unknown = await res.json();
  const parsed = HorizonAssetsSchema.parse(json);
  return extractIssuerFlags(parsed._embedded.records, opts.assetCode, opts.assetIssuer);
}

/**
 * Batch-queries Soroban RPC `getLedgerEntries` for contract instance TTLs.
 */
export async function fetchContractTtlLedgers(opts: {
  readonly rpcUrl: string;
  readonly contractIds: readonly string[];
  readonly timeoutMs?: number;
}): Promise<ContractTtlResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const server = new rpc.Server(opts.rpcUrl, {
    allowHttp: opts.rpcUrl.startsWith("http://"),
  });
  const validIds = Array.from(new Set(opts.contractIds.filter((id) => StrKey.isValidContract(id))));

  if (validIds.length === 0) {
    const ledger = await withTimeout(server.getLatestLedger(), timeoutMs, "getLatestLedger");
    return {
      latestLedger: ledger.sequence,
      ttlByContract: new Map(),
    };
  }

  const keys = validIds.map((id) => new Contract(id).getFootprint());
  const res = await withTimeout(
    server.getLedgerEntries(...keys),
    timeoutMs,
    "getLedgerEntries(ttl)",
  );

  const ttlByContract = new Map<string, number>();
  for (const id of validIds) {
    ttlByContract.set(id, 0);
  }
  for (const entry of res.entries) {
    if (entry.key.type === "contractData") {
      const contractId = Address.fromScAddress(entry.key.contractData.contract).toString();
      ttlByContract.set(
        contractId,
        computeRemainingTtlLedgers(entry.liveUntilLedgerSeq, res.latestLedger),
      );
    }
  }

  return {
    latestLedger: res.latestLedger,
    ttlByContract,
  };
}
