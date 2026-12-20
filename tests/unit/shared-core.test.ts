import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { DEFAULT_MAINNET_RWA, DEFAULT_REFLECTOR_TESTNET_IDS } from "@tripbar/shared/config";
import {
  DeploymentsSchema,
  ReplayProofResultSchema,
  ReplayRequestSchema,
  readDeploymentsManifest,
  TelemetryResponseSchema,
} from "@tripbar/shared/schemas";
import { describe, expect, it } from "vitest";

function makeRandomContractId(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return StrKey.encodeContract(Buffer.from(bytes));
}

function makeSampleTxHash(fill: string): string {
  return fill.repeat(64).slice(0, 64);
}

describe("Execution Unit 01-03: Shared Zod schemas & deployments manifest", () => {
  it("validates TelemetryResponseSchema with canonical AssetRiskReport rows", () => {
    const payload = {
      generatedAt: "2026-12-14T10:00:00.000Z",
      snapshotHash: makeSampleTxHash("a"),
      cacheStatus: "MISS",
      degraded: false,
      latestTestnetLedger: 512345,
      assets: [
        {
          id: "EURC:TESTNET_FX",
          code: "EURC",
          issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2",
          isSandboxOnly: false,
          reflectorPrice1e14: "105000000000000",
          pythPrice1e14: "105020000000000",
          redstonePrice1e14: null,
          chaosPrice1e14: null,
          reflectorUsd: 1.05,
          pythUsd: 1.0502,
          spreadBps: 2,
          sdexTwoPercentDepthUsd: 42500,
          issuerFlags: {
            authRequired: false,
            authRevocable: true,
            authClawbackEnabled: true,
          },
          oracleTtlLedgers: 518000,
          circuitTripped: false,
          tripReason: "None",
          failMode: "HaltReturnNone",
          feedStatus: "LIVE",
        },
        {
          id: `USTRY:${DEFAULT_MAINNET_RWA.issuer}`,
          code: "USTRY",
          issuer: DEFAULT_MAINNET_RWA.issuer,
          isSandboxOnly: false,
          reflectorPrice1e14: null,
          pythPrice1e14: null,
          redstonePrice1e14: null,
          chaosPrice1e14: null,
          reflectorUsd: null,
          pythUsd: null,
          spreadBps: null,
          sdexTwoPercentDepthUsd: 1850,
          issuerFlags: {
            authRequired: false,
            authRevocable: true,
            authClawbackEnabled: true,
          },
          oracleTtlLedgers: null,
          circuitTripped: false,
          tripReason: "None",
          failMode: "HaltReturnNone",
          feedStatus: "UNCONFIGURED",
        },
      ],
      bootstrapProofs: [
        {
          step: "deploy_oracle",
          txHash: makeSampleTxHash("b"),
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${makeSampleTxHash("b")}`,
        },
      ],
    };

    const parsed = TelemetryResponseSchema.parse(payload);
    expect(parsed.assets).toHaveLength(2);
    expect(parsed.assets[0]?.spreadBps).toBe(2);
    expect(parsed.assets[1]?.feedStatus).toBe("UNCONFIGURED");

    const nativeAssetParsed = TelemetryResponseSchema.parse({
      ...payload,
      assets: [
        {
          ...payload.assets[0],
          id: "XLM:native",
          code: "XLM",
          issuer: null,
        },
      ],
    });
    expect(nativeAssetParsed.assets[0]?.issuer).toBeNull();
  });

  it("validates ReplayRequestSchema and ReplayProofResultSchema and rejects bad scenarios", () => {
    const validReq = ReplayRequestSchema.parse({
      scenario: "YIELD_BLOX_100X",
      assetId: "EURC:TESTNET_FX",
      idempotencyKey: "550e8400-e29b-41d4-a716-446655440000",
    });
    expect(validReq.scenario).toBe("YIELD_BLOX_100X");

    expect(() =>
      ReplayRequestSchema.parse({
        scenario: "UNKNOWN_ATTACK",
        assetId: "EURC:TESTNET_FX",
        idempotencyKey: "abc",
      }),
    ).toThrow();

    const txHash = makeSampleTxHash("c");
    const proof = ReplayProofResultSchema.parse({
      scenario: "YIELD_BLOX_100X",
      assetId: "EURC:TESTNET_FX",
      txHash,
      explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHash}`,
      observedSpreadBps: 942381,
      circuitTripped: true,
      unprotectedBorrowOutcome: "APPROVED (DRAINED)",
      tripbarBorrowOutcome: "BLOCKED (SAFE)",
      ttlLedgersAfter: 518400,
      executedAt: "2026-12-14T10:05:00.000Z",
    });
    expect(proof.circuitTripped).toBe(true);
  });

  it("validates DeploymentsSchema and rejects embedded secret seeds", () => {
    const validManifest = {
      network: "testnet",
      networkPassphrase: "Test SDF Network ; September 2015",
      protocolVersion: 30,
      deployedAt: "2026-12-14T00:00:00Z",
      contracts: {
        tripbarOracle: makeRandomContractId(),
        tripbarChaosFeed: makeRandomContractId(),
        tripbarBlendProbe: makeRandomContractId(),
        reflectorExternal: DEFAULT_REFLECTOR_TESTNET_IDS.cryptoId,
        reflectorFx: DEFAULT_REFLECTOR_TESTNET_IDS.fxId,
        reflectorSdexMirror: DEFAULT_REFLECTOR_TESTNET_IDS.sdexMirrorId,
      },
      bootstrapTransactions: [
        {
          step: "deploy_oracle",
          txHash: makeSampleTxHash("d"),
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${makeSampleTxHash("d")}`,
        },
      ],
    };

    expect(DeploymentsSchema.parse(validManifest).protocolVersion).toBe(30);

    const leakedSecret = Keypair.random().secret();
    expect(() =>
      DeploymentsSchema.parse({
        ...validManifest,
        contracts: {
          ...validManifest.contracts,
          tripbarOracle: leakedSecret,
        },
      }),
    ).toThrow();
  });

  it("reads deployments manifest from disk cleanly and returns null when absent", () => {
    const dir = mkdtempSync(join(tmpdir(), "tripbar-manifest-"));
    try {
      const missingPath = join(dir, "missing.json");
      expect(readDeploymentsManifest(missingPath)).toBeNull();

      const validPath = join(dir, "testnet.json");
      const manifest = {
        network: "testnet",
        networkPassphrase: "Test SDF Network ; September 2015",
        protocolVersion: 30,
        deployedAt: "2026-12-14T00:00:00Z",
        contracts: {
          tripbarOracle: makeRandomContractId(),
          tripbarChaosFeed: makeRandomContractId(),
          tripbarBlendProbe: makeRandomContractId(),
          reflectorExternal: DEFAULT_REFLECTOR_TESTNET_IDS.cryptoId,
          reflectorFx: DEFAULT_REFLECTOR_TESTNET_IDS.fxId,
          reflectorSdexMirror: DEFAULT_REFLECTOR_TESTNET_IDS.sdexMirrorId,
        },
        bootstrapTransactions: [],
      };
      writeFileSync(validPath, JSON.stringify(manifest, null, 2), "utf8");
      const loaded = readDeploymentsManifest(validPath);
      expect(loaded?.contracts.tripbarOracle).toBe(manifest.contracts.tripbarOracle);

      writeFileSync(validPath, "{corrupt json", "utf8");
      expect(() => readDeploymentsManifest(validPath)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
