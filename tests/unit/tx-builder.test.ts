import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { inspectAuthEntry, Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { loadPublicConfig, loadRelayerConfig } from "@tripbar/shared/config";
import { readDeploymentsManifest } from "@tripbar/shared/schemas";
import { fetchReflectorPrices } from "@tripbar/stellar-client/feeds";
import {
  buildSandboxReplayTx,
  buildSandboxResetTx,
  InvalidTxInputError,
  SimulationFailedError,
  type SorobanSimServer,
} from "@tripbar/stellar-client/tx-builder";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

function ensureLocalEnv(): void {
  const envLocal = resolve(ROOT, ".env.local");
  if (existsSync(envLocal) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envLocal);
  }
}

ensureLocalEnv();

const HAS_LIVE_RELAYER_ENV = Boolean(
  (process.env.OZ_CHANNELS_API_KEY?.trim() || process.env.RELAYER_SECRET_KEYS?.trim()) &&
    process.env.CHAOS_ADMIN_SECRET_KEY?.trim() &&
    process.env.SANDBOX_GUARDIAN_SECRET_KEY?.trim(),
);

describe("Execution Unit 06-01: Soroban XDR simulator & dual-signer authorizeEntry builder", () => {
  it.skipIf(!HAS_LIVE_RELAYER_ENV)(
    "builds dual-signer replay and reset transactions with distinct inner authorizeEntry signatures on live Testnet",
    {
      timeout: 30_000,
    },
    async () => {
      ensureLocalEnv();
      const publicCfg = loadPublicConfig(process.env);
      const relayerCfg = loadRelayerConfig(process.env);
      const manifest = readDeploymentsManifest(resolve(ROOT, "deployments/testnet.json"));
      expect(manifest).not.toBeNull();

      const channelSeed = relayerCfg.relayerSecretKeys[0];
      expect(channelSeed).toBeTruthy();
      const channelPubkey = Keypair.fromSecret(channelSeed ?? "").publicKey();
      const guardianKeypair = Keypair.fromSecret(relayerCfg.sandboxGuardianSecretKey);
      expect(channelPubkey).not.toBe(guardianKeypair.publicKey());

      const server = new rpc.Server(publicCfg.urls.testnetRpc, {
        allowHttp: publicCfg.urls.testnetRpc.startsWith("http://"),
      });
      const [reflectorReadings, latestLedger] = await Promise.all([
        fetchReflectorPrices({
          rpcUrl: publicCfg.urls.testnetRpc,
          contractId: publicCfg.reflectorTestnet.fxId,
          symbols: ["EUR"],
          networkPassphrase: Networks.TESTNET,
        }),
        server.getLatestLedger(),
      ]);
      const liveEur = reflectorReadings[0];
      expect(liveEur?.ok).toBe(true);
      if (!liveEur?.ok) {
        throw new Error(`Live Testnet Reflector EUR unavailable: ${liveEur?.reason ?? "unknown"}`);
      }

      const closeTimeRaw = latestLedger.closeTime
        ? Number(latestLedger.closeTime)
        : Math.floor(Date.now() / 1000);
      const ledgerTs = BigInt(
        Number.isFinite(closeTimeRaw) ? closeTimeRaw : Math.floor(Date.now() / 1000),
      );

      const replayBuilt = await buildSandboxReplayTx({
        server,
        channelPubkey,
        callerKeypair: guardianKeypair,
        blendProbeId: manifest?.contracts.tripbarBlendProbe ?? "",
        chaosFeedId: manifest?.contracts.tripbarChaosFeed ?? "",
        oracleId: manifest?.contracts.tripbarOracle ?? "",
        assetSymbol: "EURC",
        spikePrice1e14: 10_000_000_000_000_000n,
        spikeTs: ledgerTs,
        collateralAmount: 10_000_000_000n,
        borrowUsd1e7: 500_000_000_000n,
      });

      expect(replayBuilt.transaction.source).toBe(channelPubkey);
      expect(replayBuilt.signedAuthCount).toBeGreaterThanOrEqual(1);
      expect(replayBuilt.innerXdr.length).toBeGreaterThan(20);

      const replayOp = replayBuilt.transaction.operations[0];
      expect(replayOp?.type).toBe("invokeHostFunction");
      if (replayOp?.type === "invokeHostFunction") {
        const authInfos = (replayOp.auth ?? []).map((entry) => inspectAuthEntry(entry));
        expect(
          authInfos.some(
            (info) => info.address === guardianKeypair.publicKey() && info.signed === true,
          ),
        ).toBe(true);
      }

      const resetBuilt = await buildSandboxResetTx({
        server,
        channelPubkey,
        guardianKeypair,
        blendProbeId: manifest?.contracts.tripbarBlendProbe ?? "",
        chaosFeedId: manifest?.contracts.tripbarChaosFeed ?? "",
        oracleId: manifest?.contracts.tripbarOracle ?? "",
        assetSymbol: "EURC",
        healPrice1e14: liveEur.price1e14,
        healTs: ledgerTs,
      });

      expect(resetBuilt.transaction.source).toBe(channelPubkey);
      expect(resetBuilt.signedAuthCount).toBeGreaterThanOrEqual(1);
      const resetOp = resetBuilt.transaction.operations[0];
      if (resetOp?.type === "invokeHostFunction") {
        const authInfos = (resetOp.auth ?? []).map((entry) => inspectAuthEntry(entry));
        expect(
          authInfos.some(
            (info) => info.address === guardianKeypair.publicKey() && info.signed === true,
          ),
        ).toBe(true);
      }
    },
  );

  it("adversarially throws SimulationFailedError before signing when simulation fails", async () => {
    const channelPubkey = Keypair.random().publicKey();
    const guardianKeypair = Keypair.random();
    const contractId = "CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU";

    const failingServer: SorobanSimServer = {
      async getAccount(address: string) {
        const { Account } = await import("@stellar/stellar-sdk");
        return new Account(address, "10");
      },
      async simulateTransaction() {
        return {
          id: "sim-err",
          latestLedger: 6246000,
          error: "HostError: Error(Contract, #4)",
          events: [],
          _parsed: true,
        } as unknown as rpc.Api.SimulateTransactionResponse;
      },
    };

    await expect(
      buildSandboxReplayTx({
        server: failingServer,
        channelPubkey,
        callerKeypair: guardianKeypair,
        blendProbeId: contractId,
        chaosFeedId: contractId,
        oracleId: contractId,
        assetSymbol: "EURC",
        spikePrice1e14: 10_000_000_000_000_000n,
        spikeTs: 1_797_250_000n,
        collateralAmount: 10_000_000_000n,
        borrowUsd1e7: 500_000_000_000n,
        networkPassphrase: Networks.TESTNET,
      }),
    ).rejects.toThrow(SimulationFailedError);
  });

  it("adversarially rejects invalid addresses and non-positive price or collateral before RPC calls", async () => {
    let rpcTouched = false;
    const guardServer: SorobanSimServer = {
      async getAccount() {
        rpcTouched = true;
        throw new Error("should not reach getAccount");
      },
      async simulateTransaction() {
        rpcTouched = true;
        throw new Error("should not reach simulateTransaction");
      },
    };

    const validContract = "CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU";
    const validPub = Keypair.random().publicKey();
    const caller = Keypair.random();

    await expect(
      buildSandboxReplayTx({
        server: guardServer,
        channelPubkey: "BAD_PUBKEY",
        callerKeypair: caller,
        blendProbeId: validContract,
        chaosFeedId: validContract,
        oracleId: validContract,
        assetSymbol: "EURC",
        spikePrice1e14: 100n,
        spikeTs: 1000n,
        collateralAmount: 100n,
        borrowUsd1e7: 100n,
      }),
    ).rejects.toThrow(InvalidTxInputError);

    await expect(
      buildSandboxReplayTx({
        server: guardServer,
        channelPubkey: validPub,
        callerKeypair: caller,
        blendProbeId: "NOT_A_CONTRACT",
        chaosFeedId: validContract,
        oracleId: validContract,
        assetSymbol: "EURC",
        spikePrice1e14: 100n,
        spikeTs: 1000n,
        collateralAmount: 100n,
        borrowUsd1e7: 100n,
      }),
    ).rejects.toThrow(InvalidTxInputError);

    await expect(
      buildSandboxReplayTx({
        server: guardServer,
        channelPubkey: validPub,
        callerKeypair: caller,
        blendProbeId: validContract,
        chaosFeedId: validContract,
        oracleId: validContract,
        assetSymbol: "EURC",
        spikePrice1e14: 0n,
        spikeTs: 1000n,
        collateralAmount: 100n,
        borrowUsd1e7: 100n,
      }),
    ).rejects.toThrow(InvalidTxInputError);

    await expect(
      buildSandboxResetTx({
        server: guardServer,
        channelPubkey: validPub,
        guardianKeypair: caller,
        blendProbeId: validContract,
        chaosFeedId: validContract,
        oracleId: validContract,
        assetSymbol: "",
        healPrice1e14: 100n,
        healTs: 1000n,
      }),
    ).rejects.toThrow(InvalidTxInputError);

    expect(rpcTouched).toBe(false);
  });
});
