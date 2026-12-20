import { Keypair } from "@stellar/stellar-sdk";
import { loadPublicConfig } from "@tripbar/shared/config";
import { describe, expect, it } from "vitest";
import {
  probeLiveFeeds,
  probeMainnetRwaFlags,
  probePythHermesFeeds,
  probeReflectorFeed,
} from "../../scripts/probe-live-feeds.js";

describe("Execution Unit 04-01: Live Reflector Testnet/Mainnet, Horizon USTRY & optional Pyth probe", () => {
  it("returns positive 10^14 prices, timestamps, and USTRY flags from live endpoints", {
    timeout: 30_000,
  }, async () => {
    const report = await probeLiveFeeds();

    expect(report.protocolVersion).toBeGreaterThanOrEqual(30);
    expect(report.latestTestnetLedger).toBeGreaterThan(0);
    expect(report.mainnetProtocolVersion).toBeGreaterThanOrEqual(30);
    expect(report.latestMainnetLedger).toBeGreaterThan(0);
    expect(report.allPassed).toBe(true);

    for (const sym of ["XLM", "USDC", "EURC", "EUR"]) {
      const entry = report.reflectorFeeds.find((item) => item.symbol === sym);
      expect(entry).toBeDefined();
      expect(entry?.ok).toBe(true);
      if (entry?.ok) {
        expect(BigInt(entry.price1e14)).toBeGreaterThan(0n);
        expect(entry.usdPrice).toBeGreaterThan(0);
        expect(entry.timestamp).toBeGreaterThan(0);
      }
    }

    for (const sym of ["XLM", "USDC", "EURC", "BTC", "ETH"]) {
      const entry = report.mainnetReflectorFeeds.find((item) => item.symbol === sym);
      expect(entry).toBeDefined();
      expect(entry?.ok).toBe(true);
      if (entry?.ok) {
        expect(BigInt(entry.price1e14)).toBeGreaterThan(0n);
        expect(entry.usdPrice).toBeGreaterThan(0);
        expect(entry.timestamp).toBeGreaterThan(0);
      }
    }

    const expectedPythKeys = ["XLM", "USDC", "EURC", "EUR_FX", "BTC", "ETH"];
    for (const key of expectedPythKeys) {
      const entry = report.pythFeeds.find((item) => item.key === key);
      expect(entry).toBeDefined();
      if (report.pythConfigured) {
        expect(entry?.ok).toBe(true);
      } else {
        expect(entry?.ok).toBe(false);
        if (entry && !entry.ok) {
          expect(entry.status).toBe("UNCONFIGURED");
          expect(entry.reason).toBe("PYTH_API_KEY_UNSET");
        }
      }
    }

    expect(report.mainnetRwa.ok).toBe(true);
    if (report.mainnetRwa.ok) {
      expect(report.mainnetRwa.assetCode).toBe("USTRY");
      expect(report.mainnetRwa.assetIssuer).toBe(
        "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
      );
      expect(report.mainnetRwa.flags.authClawbackEnabled).toBe(true);
      expect(report.mainnetRwa.flags.authRevocable).toBe(true);
    }
  });

  it("returns explicit UNCONFIGURED status for Pyth Hermes when PYTH_API_KEY is unset", {
    timeout: 10_000,
  }, async () => {
    const cfg = loadPublicConfig();
    const pyth = await probePythHermesFeeds({
      hermesUrl: cfg.urls.pythHermes,
      feedIds: cfg.pythFeedIds,
      apiKey: null,
    });

    expect(pyth).toHaveLength(6);
    for (const item of pyth) {
      expect(item.ok).toBe(false);
      if (!item.ok) {
        expect(item.status).toBe("UNCONFIGURED");
        expect(item.reason).toBe("PYTH_API_KEY_UNSET");
      }
    }
  });

  it("returns structured ProbeFailure for missing Reflector symbol without fabricating prices", {
    timeout: 20_000,
  }, async () => {
    const cfg = loadPublicConfig();
    // Reflector FX (CCSSO...) exposes EUR rather than EURC.
    const res = await probeReflectorFeed({
      rpcUrl: cfg.urls.testnetRpc,
      contractId: cfg.reflectorTestnet.fxId,
      symbol: "EURC",
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason.length).toBeGreaterThan(0);
    }
  });

  it("returns structured stale ProbeFailure when ledger close time exceeds maxStalenessSecs", {
    timeout: 20_000,
  }, async () => {
    const cfg = loadPublicConfig();
    const res = await probeReflectorFeed({
      rpcUrl: cfg.urls.testnetRpc,
      contractId: cfg.reflectorTestnet.fxId,
      symbol: "EUR",
      maxStalenessSecs: 900,
      nowTsOverride: 2_500_000_000,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toMatch(/STALE/i);
    }
  });

  it("does not confuse non-matching USTRY issuer on Horizon with Etherfuse", {
    timeout: 20_000,
  }, async () => {
    const cfg = loadPublicConfig();
    const randomIssuer = Keypair.random().publicKey();
    const res = await probeMainnetRwaFlags({
      horizonUrl: cfg.urls.horizonPubnet,
      assetCode: "USTRY",
      assetIssuer: randomIssuer,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("ASSET_ISSUER_NOT_FOUND");
    }
  });
});
