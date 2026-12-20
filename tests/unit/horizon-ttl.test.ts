import { resolve } from "node:path";
import { DEFAULT_MAINNET_RWA, loadPublicConfig } from "@tripbar/shared/config";
import { readDeploymentsManifest } from "@tripbar/shared/schemas";
import {
  computeRemainingTtlLedgers,
  computeTwoPercentDepthUsd,
  extractIssuerFlags,
  fetchContractTtlLedgers,
  fetchHorizonIssuerFlags,
  fetchSdexTwoPercentDepthUsd,
} from "@tripbar/stellar-client/horizon-ttl";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

describe("Execution Unit 05-02: Horizon SDEX 2% depth, RWA issuer flags & RPC TTL probes", () => {
  it("computes conservative minimum 2% depth USD within [mid*0.98, mid*1.02] and ignores outliers", () => {
    const orderBook = {
      bids: [
        // bestBid = 0.99, bestAsk = 1.01 => mid = 1.00 => band [0.98, 1.02]
        // bid.amount is already in counter asset (USDC)
        { price: "0.99", amount: "1200.00" },
        { price: "0.98", amount: "800.00" },
        { price: "0.979", amount: "50000.00" }, // outside -2%, must be excluded
      ],
      asks: [
        // ask.amount is in base asset => USD = amount * price
        { price: "1.01", amount: "1000.00" }, // $1,010.00
        { price: "1.02", amount: "500.00" }, // $510.00
        { price: "1.021", amount: "99999.00" }, // outside +2%, must be excluded
      ],
    };

    // bidDepthUsd = 2000, askDepthUsd = 1520 => min = 1520
    expect(computeTwoPercentDepthUsd(orderBook)).toBeCloseTo(1520, 6);
  });

  it("adversarially returns 0 (never NaN or Infinity) for empty or invalid order books", () => {
    expect(computeTwoPercentDepthUsd({ bids: [], asks: [] })).toBe(0);
    expect(
      computeTwoPercentDepthUsd({
        bids: [{ price: "1.00", amount: "500" }],
        asks: [],
      }),
    ).toBe(0);
    expect(
      computeTwoPercentDepthUsd({
        bids: [],
        asks: [{ price: "1.00", amount: "500" }],
      }),
    ).toBe(0);
    expect(
      computeTwoPercentDepthUsd({
        bids: [{ price: "0", amount: "500" }],
        asks: [{ price: "1.00", amount: "500" }],
      }),
    ).toBe(0);
  });

  it("extracts auth_clawback_enabled and auth_revocable on Etherfuse USTRY and ignores wrong issuers", () => {
    const records = [
      {
        asset_code: "USTRY",
        asset_issuer: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
        accounts: { authorized: 3 },
        flags: {
          auth_required: true,
          auth_revocable: false,
          auth_clawback_enabled: false,
        },
      },
      {
        asset_code: "USTRY",
        asset_issuer: DEFAULT_MAINNET_RWA.issuer,
        accounts: { authorized: 1184 },
        flags: {
          auth_required: false,
          auth_revocable: true,
          auth_clawback_enabled: true,
        },
      },
    ];

    const ustry = extractIssuerFlags(records, "USTRY", DEFAULT_MAINNET_RWA.issuer);
    expect(ustry).toEqual({
      found: true,
      authorizedAccounts: 1184,
      flags: {
        authRequired: false,
        authRevocable: true,
        authClawbackEnabled: true,
      },
    });

    const missing = extractIssuerFlags(records, "USTRY", USDC_ISSUER);
    expect(missing.found).toBe(false);
    expect(missing.flags).toEqual({
      authRequired: false,
      authRevocable: false,
      authClawbackEnabled: false,
    });
  });

  it("computes remaining TTL ledgers accurately and clamps archived/expired entries to 0", () => {
    expect(computeRemainingTtlLedgers(600_000, 100_000)).toBe(500_000);
    expect(computeRemainingTtlLedgers(100_000, 100_000)).toBe(0);
    expect(computeRemainingTtlLedgers(95_000, 100_000)).toBe(0);
    expect(computeRemainingTtlLedgers(undefined, 100_000)).toBe(0);
    expect(computeRemainingTtlLedgers(null, 100_000)).toBe(0);
  });

  it("queries live Mainnet USTRY flags, XLM/USDC SDEX 2% depth, and Testnet TripbarOracle TTL ledgers", {
    timeout: 25_000,
  }, async () => {
    const cfg = loadPublicConfig({});
    const manifest = readDeploymentsManifest(resolve(ROOT, "deployments/testnet.json"));
    expect(manifest).not.toBeNull();
    const oracleId = manifest?.contracts.tripbarOracle ?? "";

    const [rwaFlags, xlmDepth, ttlRes] = await Promise.all([
      fetchHorizonIssuerFlags({
        horizonUrl: cfg.urls.horizonPubnet,
        assetCode: cfg.mainnetRwa.code,
        assetIssuer: cfg.mainnetRwa.issuer,
        timeoutMs: 9_000,
      }),
      fetchSdexTwoPercentDepthUsd({
        horizonUrl: cfg.urls.horizonPubnet,
        selling: { code: "XLM", issuer: null },
        buying: { code: "USDC", issuer: USDC_ISSUER },
        timeoutMs: 9_000,
      }),
      fetchContractTtlLedgers({
        rpcUrl: cfg.urls.testnetRpc,
        contractIds: [oracleId, cfg.reflectorTestnet.fxId],
        timeoutMs: 9_000,
      }),
    ]);

    expect(rwaFlags.found).toBe(true);
    expect(rwaFlags.flags.authClawbackEnabled).toBe(true);
    expect(rwaFlags.flags.authRevocable).toBe(true);
    expect(Number.isFinite(xlmDepth)).toBe(true);
    expect(xlmDepth).toBeGreaterThanOrEqual(0);
    expect(ttlRes.latestLedger).toBeGreaterThan(0);
    expect(ttlRes.ttlByContract.get(oracleId)).toBeGreaterThan(0);
  });
});
