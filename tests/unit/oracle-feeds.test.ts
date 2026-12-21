import { loadPublicConfig } from "@tripbar/shared/config";
import {
  DEFAULT_FEED_TIMEOUT_MS,
  fetchMainnetRedstonePrices,
  fetchOptionalRedstonePrice,
  fetchPythPrices,
  fetchReflectorPrices,
} from "@tripbar/stellar-client/feeds";
import { describe, expect, it } from "vitest";

describe("Execution Unit 05-01: Reflector SEP-40 & Pyth Hermes live feed readers", () => {
  it("parses and normalizes all 6 canonical Pyth Hermes feed IDs to 10^14 fixed point", async () => {
    const cfg = loadPublicConfig({});
    const nowSecs = Math.floor(Date.now() / 1000);
    const samplePayload = {
      parsed: [
        {
          id: cfg.pythFeedIds.XLM,
          price: { price: "12170000", expo: -8, publish_time: nowSecs },
        },
        {
          id: cfg.pythFeedIds.USDC,
          price: { price: "100010000", expo: -8, publish_time: nowSecs },
        },
        {
          id: cfg.pythFeedIds.EURC,
          price: { price: "107550000", expo: -8, publish_time: nowSecs },
        },
        {
          id: cfg.pythFeedIds.EUR_FX,
          price: { price: "107640000", expo: -8, publish_time: nowSecs },
        },
        {
          id: cfg.pythFeedIds.BTC,
          price: { price: "4680000000000", expo: -8, publish_time: nowSecs },
        },
        {
          id: cfg.pythFeedIds.ETH,
          price: { price: "145000000000", expo: -8, publish_time: nowSecs },
        },
      ],
    };

    const fakeFetch: typeof fetch = async () =>
      new Response(JSON.stringify(samplePayload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    const results = await fetchPythPrices({
      hermesUrl: cfg.urls.pythHermes,
      feedIds: cfg.pythFeedIds,
      apiKey: "test-pyth-key",
      fetchFn: fakeFetch,
    });

    expect(DEFAULT_FEED_TIMEOUT_MS).toBe(4_500);
    expect(results).toHaveLength(6);
    for (const key of ["XLM", "USDC", "EURC", "EUR_FX", "BTC", "ETH"] as const) {
      const cell = results.find((item) => item.key === key);
      expect(cell?.status).toBe("LIVE");
      if (cell?.ok) {
        expect(cell.price1e14).toBeGreaterThan(0n);
        expect(cell.usdPrice).toBeGreaterThan(0);
      }
    }
    const xlmCell = results.find((item) => item.key === "XLM");
    expect(xlmCell?.ok ? xlmCell.price1e14 : null).toBe(12_170_000_000_000n);
  });

  it("adversarially marks Pyth cells with price='0', negative price, or positive expo as DEGRADED while preserving valid cells", async () => {
    const cfg = loadPublicConfig({});
    const nowSecs = Math.floor(Date.now() / 1000);
    const mixedPayload = {
      parsed: [
        {
          id: cfg.pythFeedIds.XLM,
          price: { price: "0", expo: -8, publish_time: nowSecs },
        },
        {
          id: cfg.pythFeedIds.USDC,
          price: { price: "-500", expo: -8, publish_time: nowSecs },
        },
        {
          id: cfg.pythFeedIds.EURC,
          price: { price: "107550000", expo: 2, publish_time: nowSecs },
        },
        {
          id: cfg.pythFeedIds.EUR_FX,
          price: { price: "107640000", expo: -8, publish_time: nowSecs },
        },
        {
          id: cfg.pythFeedIds.BTC,
          price: { price: "4680000000000", expo: -8, publish_time: nowSecs },
        },
        {
          id: cfg.pythFeedIds.ETH,
          price: { price: "145000000000", expo: -8, publish_time: nowSecs },
        },
      ],
    };

    const results = await fetchPythPrices({
      hermesUrl: cfg.urls.pythHermes,
      feedIds: cfg.pythFeedIds,
      allowUnauthenticated: true,
      fetchFn: async () => new Response(JSON.stringify(mixedPayload), { status: 200 }),
    });

    for (const badKey of ["XLM", "USDC", "EURC"] as const) {
      const cell = results.find((item) => item.key === badKey);
      expect(cell?.ok).toBe(false);
      expect(cell?.status).toBe("DEGRADED");
    }
    for (const goodKey of ["EUR_FX", "BTC", "ETH"] as const) {
      const cell = results.find((item) => item.key === goodKey);
      expect(cell?.ok).toBe(true);
      expect(cell?.status).toBe("LIVE");
    }
  });

  it("adversarially degrades cleanly on Pyth 4.5s timeout without unhandled rejection", async () => {
    const cfg = loadPublicConfig({});
    const timeoutFetch: typeof fetch = async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    };

    const results = await fetchPythPrices({
      hermesUrl: cfg.urls.pythHermes,
      feedIds: cfg.pythFeedIds,
      apiKey: "test-pyth-key",
      fetchFn: timeoutFetch,
    });

    expect(results).toHaveLength(6);
    for (const cell of results) {
      expect(cell.ok).toBe(false);
      expect(cell.status).toBe("DEGRADED");
      expect(cell.price1e14).toBeNull();
    }
  });

  it("returns UNCONFIGURED cleanly for blank MAINNET_REDSTONE_ORACLE_ID and unset Pyth API key", async () => {
    const cfg = loadPublicConfig({ MAINNET_REDSTONE_ORACLE_ID: "" });

    const redstone = await fetchOptionalRedstonePrice({
      rpcUrl: cfg.urls.pubnetRpc,
      contractId: cfg.mainnetRedstoneOracleId,
      symbol: "XLM",
    });
    expect(redstone).toEqual({
      ok: false,
      status: "UNCONFIGURED",
      symbol: "XLM",
      price1e14: null,
      usdPrice: null,
      timestamp: null,
      reason: "REDSTONE_UNCONFIGURED",
    });

    const pyth = await fetchPythPrices({
      hermesUrl: cfg.urls.pythHermes,
      feedIds: cfg.pythFeedIds,
      apiKey: null,
    });
    expect(pyth).toHaveLength(6);
    for (const cell of pyth) {
      expect(cell.ok).toBe(false);
      expect(cell.status).toBe("UNCONFIGURED");
      expect(cell.reason).toBe("PYTH_API_KEY_UNSET");
    }
  });

  it("reads live Testnet Reflector Crypto & FX feeds and marks nonexistent symbol DEGRADED", {
    timeout: 20_000,
  }, async () => {
    const cfg = loadPublicConfig({});
    const [cryptoRes, fxRes] = await Promise.all([
      fetchReflectorPrices({
        rpcUrl: cfg.urls.testnetRpc,
        contractId: cfg.reflectorTestnet.cryptoId,
        symbols: ["XLM", "USDC"],
      }),
      fetchReflectorPrices({
        rpcUrl: cfg.urls.testnetRpc,
        contractId: cfg.reflectorTestnet.fxId,
        symbols: ["EUR", "NONEXISTENT_SYM"],
      }),
    ]);

    const xlm = cryptoRes.find((item) => item.symbol === "XLM");
    const usdc = cryptoRes.find((item) => item.symbol === "USDC");
    const eur = fxRes.find((item) => item.symbol === "EUR");
    const missing = fxRes.find((item) => item.symbol === "NONEXISTENT_SYM");

    expect(xlm?.status).toBe("LIVE");
    expect(xlm?.ok ? xlm.price1e14 : 0n).toBeGreaterThan(0n);
    expect(usdc?.status).toBe("LIVE");
    expect(usdc?.ok ? usdc.price1e14 : 0n).toBeGreaterThan(0n);
    expect(eur?.status).toBe("LIVE");
    expect(eur?.ok ? eur.price1e14 : 0n).toBeGreaterThan(0n);
    expect(missing?.status).toBe("DEGRADED");
    expect(missing?.ok).toBe(false);
  });

  it("reads live Mainnet RedStone multi-feed batch + EURC SEP-40 wrapper and degrades cleanly on unreachable RPC", {
    timeout: 25_000,
    retry: 2,
  }, async () => {
    const cfg = loadPublicConfig({});
    const live = await fetchMainnetRedstonePrices({
      rpcUrl: cfg.urls.pubnetRpc,
      multiFeedAdapterId: cfg.mainnetRedstone.multiFeedAdapterId,
      sep40WrapperId: cfg.mainnetRedstone.sep40WrapperId,
      eurcMainnetSacId: cfg.mainnetRedstone.eurcMainnetSacId,
      timeoutMs: 10_000,
    });

    expect(live).toHaveLength(6);
    for (const symbol of ["XLM", "USDC", "BTC", "ETH", "USTRY", "EURC"] as const) {
      const cell = live.find((item) => item.symbol === symbol);
      expect(cell?.status, `${symbol} RedStone status`).toBe("LIVE");
      expect(cell?.ok ? cell.price1e14 : 0n).toBeGreaterThan(0n);
    }

    const degraded = await fetchMainnetRedstonePrices({
      rpcUrl: "http://127.0.0.1:1",
      multiFeedAdapterId: cfg.mainnetRedstone.multiFeedAdapterId,
      sep40WrapperId: cfg.mainnetRedstone.sep40WrapperId,
      eurcMainnetSacId: cfg.mainnetRedstone.eurcMainnetSacId,
      timeoutMs: 1_500,
    });
    expect(degraded).toHaveLength(6);
    for (const cell of degraded) {
      expect(cell.ok).toBe(false);
      expect(cell.status).toBe("DEGRADED");
    }
  });
});
