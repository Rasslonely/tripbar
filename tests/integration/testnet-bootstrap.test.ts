import { resolve } from "node:path";
import { rpc, StrKey } from "@stellar/stellar-sdk";
import { loadPublicConfig } from "@tripbar/shared/config";
import {
  type DeploymentsManifest,
  DeploymentsSchema,
  readDeploymentsManifest,
} from "@tripbar/shared/schemas";
import { describe, expect, it } from "vitest";
import {
  encodeAssetOther,
  loadLocalEnvFiles,
  simulateReadOnly,
} from "../../scripts/bootstrap-testnet.js";
import {
  validateBootstrapProofs,
  verifyExplorerUrl200,
} from "../../scripts/seed-testnet-proofs.js";

const ROOT = resolve(import.meta.dirname, "../..");

function makeRandomContractId(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return StrKey.encodeContract(Buffer.from(bytes));
}

function makeHash(ch: string, idx: number): string {
  const suffix = idx.toString(16).padStart(4, "0");
  return `${ch.repeat(60)}${suffix}`;
}

function makeSampleManifest(txSteps: string[], duplicateHash = false): DeploymentsManifest {
  return DeploymentsSchema.parse({
    network: "testnet",
    networkPassphrase: "Test SDF Network ; September 2015",
    protocolVersion: 30,
    deployedAt: "2026-12-14T00:00:00.000Z",
    contracts: {
      tripbarOracle: makeRandomContractId(),
      tripbarChaosFeed: makeRandomContractId(),
      tripbarBlendProbe: makeRandomContractId(),
      reflectorExternal: makeRandomContractId(),
      reflectorFx: makeRandomContractId(),
      reflectorSdexMirror: makeRandomContractId(),
    },
    bootstrapTransactions: txSteps.map((step, idx) => {
      const txHash = duplicateHash && idx === 1 ? makeHash("a", 0) : makeHash("a", idx);
      return {
        step,
        txHash,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHash}`,
      };
    }),
  });
}

describe("Execution Unit 04-03: 14+ Testnet proof seeding & 200 OK verification", () => {
  it("adversarially rejects incomplete (< 12) or duplicate tx hashes in validateBootstrapProofs", () => {
    const shortManifest = makeSampleManifest([
      "deploy_oracle",
      "seed_checkpoint_1_eurc",
      "seed_trip_1_yieldblox_eurc",
    ]);
    expect(() => validateBootstrapProofs(shortManifest)).toThrow(/12/);

    const duplicateManifest = makeSampleManifest(
      [
        "seed_checkpoint_1_eurc",
        "seed_checkpoint_2_xlm",
        "seed_checkpoint_3_eurc",
        "seed_checkpoint_4_eurc",
        "seed_checkpoint_5_xlm",
        "seed_checkpoint_6_eurc",
        "seed_trip_1_yieldblox_eurc",
        "seed_trip_2_stale_eurc",
        "seed_trip_3_spike_xlm",
        "seed_blend_probe_1_healthy",
        "seed_blend_probe_2_tripped",
        "seed_reset_1_eurc",
        "seed_reset_2_eurc",
      ],
      true,
    );
    expect(() => validateBootstrapProofs(duplicateManifest)).toThrow(/duplicate/i);

    const missingTripsManifest = makeSampleManifest([
      "seed_checkpoint_1_eurc",
      "seed_checkpoint_2_xlm",
      "seed_checkpoint_3_eurc",
      "seed_checkpoint_4_eurc",
      "seed_checkpoint_5_xlm",
      "seed_checkpoint_6_eurc",
      "seed_blend_probe_1_healthy",
      "seed_blend_probe_2_tripped",
      "seed_reset_1_eurc",
      "seed_reset_2_eurc",
      "seed_reset_3_xlm",
      "deploy_oracle",
    ]);
    expect(() => validateBootstrapProofs(missingTripsManifest)).toThrow(/trip/i);
  });

  it("confirms all >= 12 recorded Testnet txs return SUCCESS on Soroban RPC, 200 OK on Stellar Expert, and clean armed circuit", {
    timeout: 60_000,
  }, async () => {
    loadLocalEnvFiles(ROOT);
    const manifest = readDeploymentsManifest(resolve(ROOT, "deployments/testnet.json"));
    expect(manifest).not.toBeNull();
    const parsed = DeploymentsSchema.parse(manifest);

    const summary = validateBootstrapProofs(parsed);
    expect(summary.total).toBeGreaterThanOrEqual(12);
    expect(summary.checkpoints).toBeGreaterThanOrEqual(6);
    expect(summary.trips).toBeGreaterThanOrEqual(3);
    expect(summary.probes).toBeGreaterThanOrEqual(2);
    expect(summary.resets).toBeGreaterThanOrEqual(2);

    const cfg = loadPublicConfig(process.env);
    const server = new rpc.Server(cfg.urls.testnetRpc);

    // Verify in bounded batches of 5 to avoid Testnet RPC / Stellar Expert throttling.
    for (let i = 0; i < parsed.bootstrapTransactions.length; i += 5) {
      const batch = parsed.bootstrapTransactions.slice(i, i + 5);
      await Promise.all(
        batch.map(async (record) => {
          const tx = await server.getTransaction(record.txHash);
          expect(tx.status).toBe(rpc.Api.GetTransactionStatus.SUCCESS);

          const explorerRes = await verifyExplorerUrl200(record.explorerUrl);
          expect(explorerRes.ok).toBe(true);
          expect(explorerRes.status).toBe(200);
        }),
      );
    }

    for (const sym of ["EURC", "XLM"]) {
      const status = (await simulateReadOnly({
        rpcUrl: cfg.urls.testnetRpc,
        contractId: parsed.contracts.tripbarOracle,
        method: "get_status",
        args: [encodeAssetOther(sym)],
      })) as { circuit?: { is_tripped?: boolean } };
      expect(status.circuit?.is_tripped).toBe(false);
    }
  });
});
