import { resolve } from "node:path";
import { DEFAULT_MAINNET_RWA } from "@tripbar/shared/config";
import { type AssetRiskReport, TelemetryResponseSchema } from "@tripbar/shared/schemas";
import {
  computeSnapshotHash,
  getTelemetrySnapshot,
  resolveSpreadBps,
  TELEMETRY_CACHE_KEY,
  TELEMETRY_FRESH_TTL_SECS,
  TELEMETRY_STALE_TTL_SECS,
  type TelemetryCacheStore,
} from "@tripbar/stellar-client/risk";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

function createTestCacheStore(): TelemetryCacheStore {
  const map = new Map<string, unknown>();
  return {
    async get<T>(key: string): Promise<T | null> {
      const value = map.get(key);
      return value === undefined ? null : (value as T);
    },
    async set(key: string, value: unknown): Promise<unknown> {
      map.set(key, value);
      return "OK";
    },
  };
}

function makeSampleRow(id: string, code: string, price: string): AssetRiskReport {
  return {
    id,
    code,
    issuer: null,
    isSandboxOnly: false,
    reflectorPrice1e14: price,
    pythPrice1e14: null,
    redstonePrice1e14: null,
    chaosPrice1e14: null,
    reflectorUsd: 1,
    pythUsd: null,
    spreadBps: 0,
    sdexTwoPercentDepthUsd: 1000,
    issuerFlags: {
      authRequired: false,
      authRevocable: false,
      authClawbackEnabled: false,
    },
    oracleTtlLedgers: 500_000,
    circuitTripped: false,
    tripReason: "None",
    failMode: "HaltReturnNone",
    feedStatus: "LIVE",
  };
}

describe("Execution Unit 05-03: Risk Matrix aggregator & Upstash 15s SWR cache", () => {
  it("computes deterministic SHA-256 snapshotHash invariant to row ordering", () => {
    const rowA = makeSampleRow("EURC:TESTNET_FX", "EURC", "107500000000000");
    const rowB = makeSampleRow("XLM:native", "XLM", "12170000000000");

    const h1 = computeSnapshotHash(6246000, [rowA, rowB]);
    const h2 = computeSnapshotHash(6246000, [rowB, rowA]);
    const hLedgerChanged = computeSnapshotHash(6246001, [rowA, rowB]);
    const hPriceChanged = computeSnapshotHash(6246000, [
      rowA,
      makeSampleRow("XLM:native", "XLM", "12180000000000"),
    ]);

    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hLedgerChanged);
    expect(h1).not.toBe(hPriceChanged);
  });

  it("returns null spread when fewer than 2 valid feed legs exist", () => {
    expect(resolveSpreadBps([])).toBeNull();
    expect(resolveSpreadBps([null, 0n])).toBeNull();
    expect(resolveSpreadBps([108_420_000_000_000n])).toBeNull();
    expect(resolveSpreadBps([100_000_000_000_000n, 100_000_000_000_000n])).toBe(0);
    expect(resolveSpreadBps([100_000_000_000_000n, 103_000_000_000_000n])).toBeGreaterThan(0);
  });

  it("enforces 15s HIT cache and 120s STALE fallback on upstream failure", {
    timeout: 30_000,
  }, async () => {
    expect(TELEMETRY_CACHE_KEY).toBe("tripbar:telemetry:v1");
    expect(TELEMETRY_FRESH_TTL_SECS).toBe(15);
    expect(TELEMETRY_STALE_TTL_SECS).toBe(120);

    const cacheStore = createTestCacheStore();
    let currentMs = 1_797_250_000_000;
    const manifestPath = resolve(ROOT, "deployments/testnet.json");

    // 1) Initial cold fetch -> MISS
    const first = await getTelemetrySnapshot({
      env: {},
      cacheStore,
      nowMs: () => currentMs,
      manifestPath,
      timeoutMs: 9_000,
    });
    expect(TelemetryResponseSchema.parse(first).assets).toHaveLength(6);
    expect(first.cacheStatus).toBe("MISS");

    // 2) Within 15s -> HIT without calling upstream even with unreachable URLs
    currentMs += 10_000;
    const hit = await getTelemetrySnapshot({
      env: {
        NEXT_PUBLIC_STELLAR_TESTNET_RPC_URL: "http://127.0.0.1:1",
        NEXT_PUBLIC_STELLAR_PUBNET_RPC_URL: "http://127.0.0.1:1",
        NEXT_PUBLIC_HORIZON_PUBNET_URL: "http://127.0.0.1:1",
      },
      cacheStore,
      nowMs: () => currentMs,
      manifestPath,
    });
    expect(hit.cacheStatus).toBe("HIT");
    expect(hit.snapshotHash).toBe(first.snapshotHash);

    // 3) Past 15s (<= 120s) when all upstream endpoints fail -> STALE fallback
    currentMs += 25_000;
    const stale = await getTelemetrySnapshot({
      env: {
        NEXT_PUBLIC_STELLAR_TESTNET_RPC_URL: "http://127.0.0.1:1",
        NEXT_PUBLIC_STELLAR_PUBNET_RPC_URL: "http://127.0.0.1:1",
        NEXT_PUBLIC_HORIZON_PUBNET_URL: "http://127.0.0.1:1",
      },
      cacheStore,
      fetchFn: async () => new Response("upstream down", { status: 503 }),
      nowMs: () => currentMs,
      manifestPath,
      timeoutMs: 1_500,
    });
    expect(stale.cacheStatus).toBe("STALE");
    expect(stale.degraded).toBe(true);
    expect(stale.snapshotHash).toBe(first.snapshotHash);
  });

  it("preserves healthy Reflector rows and flags degraded=true when Horizon returns 503", {
    timeout: 25_000,
    retry: 2,
  }, async () => {
    const snapshot = await getTelemetrySnapshot({
      env: {},
      cacheStore: null,
      fetchFn: async () => new Response("horizon unavailable", { status: 503 }),
      manifestPath: resolve(ROOT, "deployments/testnet.json"),
      timeoutMs: 9_000,
    });

    const parsed = TelemetryResponseSchema.parse(snapshot);
    expect(parsed.degraded).toBe(true);
    const eurc = parsed.assets.find((item) => item.id === "EURC:TESTNET_FX");
    const xlm = parsed.assets.find((item) => item.id === "XLM:native");
    expect(eurc?.reflectorPrice1e14).not.toBeNull();
    expect(xlm?.reflectorPrice1e14).not.toBeNull();
  });

  it("runs transparently without Redis in local mode and returns live USTRY flags, TTLs, and >= 12 proofs", {
    timeout: 30_000,
  }, async () => {
    const snapshot = await getTelemetrySnapshot({
      env: {},
      manifestPath: resolve(ROOT, "deployments/testnet.json"),
      timeoutMs: 9_000,
    });

    const parsed = TelemetryResponseSchema.parse(snapshot);
    expect(parsed.cacheStatus).toBe("MISS");
    expect(parsed.latestTestnetLedger).toBeGreaterThan(0);
    expect(parsed.assets).toHaveLength(6);
    expect(parsed.bootstrapProofs.length).toBeGreaterThanOrEqual(12);

    const eurc = parsed.assets.find((item) => item.id === "EURC:TESTNET_FX");
    expect(eurc?.feedStatus).toBe("LIVE");
    expect(eurc?.reflectorUsd ?? 0).toBeGreaterThan(0.5);
    expect(eurc?.oracleTtlLedgers ?? 0).toBeGreaterThan(0);
    expect(eurc?.onChainProtected).toBe(true);
    expect(typeof eurc?.circuitTripped).toBe("boolean");

    const ustry = parsed.assets.find((item) => item.code === DEFAULT_MAINNET_RWA.code);
    expect(ustry?.issuer).toBe(DEFAULT_MAINNET_RWA.issuer);
    expect(ustry?.issuerFlags.authClawbackEnabled).toBe(true);
    expect(ustry?.issuerFlags.authRevocable).toBe(true);
    if (ustry?.reflectorPrice1e14 === null) {
      expect(ustry.spreadBps).toBeNull();
    }
    if (ustry?.oracleTtlLedgers !== null && ustry?.oracleTtlLedgers !== undefined) {
      const usdc = parsed.assets.find((item) => item.code === "USDC");
      expect(ustry.oracleTtlLedgers).not.toBe(usdc?.oracleTtlLedgers);
    }
  });
});
