import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Address, Keypair } from "@stellar/stellar-sdk";
import { loadOfflineDeployerConfig, loadPublicConfig } from "@tripbar/shared/config";
import { DeploymentsSchema, readDeploymentsManifest } from "@tripbar/shared/schemas";
import { describe, expect, it } from "vitest";
import {
  bootstrapTestnet,
  encodeAssetOther,
  ensureFundedAccount,
  loadLocalEnvFiles,
  simulateReadOnly,
} from "../../scripts/bootstrap-testnet.js";

const ROOT = resolve(import.meta.dirname, "../..");
const SECRET_SEED_PATTERN = /\bS[A-Z2-7]{55}\b/;

describe("Execution Unit 04-02: Idempotent Testnet contract deploy & registration", () => {
  it("validates deployments/testnet.json schema, unique tx hashes, zero secrets, and live on-chain state", {
    timeout: 30_000,
  }, async () => {
    loadLocalEnvFiles(ROOT);
    const manifestPath = resolve(ROOT, "deployments/testnet.json");
    const rawJson = readFileSync(manifestPath, "utf8");
    expect(SECRET_SEED_PATTERN.test(rawJson)).toBe(false);

    const manifest = readDeploymentsManifest(manifestPath);
    expect(manifest).not.toBeNull();
    const parsed = DeploymentsSchema.parse(manifest);

    expect(parsed.network).toBe("testnet");
    expect(parsed.protocolVersion).toBeGreaterThanOrEqual(30);

    const steps = parsed.bootstrapTransactions.map((entry) => entry.step);
    for (const requiredStep of [
      "deploy_oracle",
      "init_oracle",
      "deploy_chaos_feed",
      "init_chaos_feed",
      "deploy_blend_probe",
      "authorize_probe_on_chaos",
      "authorize_guardian_on_chaos",
      "register_asset_eurc",
      "register_asset_xlm",
    ]) {
      expect(steps).toContain(requiredStep);
    }

    const txHashes = parsed.bootstrapTransactions.map((entry) => entry.txHash);
    expect(new Set(txHashes).size).toBe(txHashes.length);

    const publicCfg = loadPublicConfig(process.env);
    const deployerCfg = loadOfflineDeployerConfig(process.env);
    const guardianPub = Keypair.fromSecret(deployerCfg.sandboxGuardianSecretKey).publicKey();

    const decimals = await simulateReadOnly({
      rpcUrl: publicCfg.urls.testnetRpc,
      contractId: parsed.contracts.tripbarOracle,
      method: "decimals",
    });
    expect(Number(decimals)).toBe(14);

    const registeredAssets = await simulateReadOnly({
      rpcUrl: publicCfg.urls.testnetRpc,
      contractId: parsed.contracts.tripbarOracle,
      method: "assets",
    });
    expect(Array.isArray(registeredAssets)).toBe(true);
    const assetSymbols = (registeredAssets as unknown[]).map((entry) =>
      Array.isArray(entry) ? String(entry[1] ?? "") : "",
    );
    expect(assetSymbols).toContain("EURC");
    expect(assetSymbols).toContain("XLM");

    const eurcStatus = (await simulateReadOnly({
      rpcUrl: publicCfg.urls.testnetRpc,
      contractId: parsed.contracts.tripbarOracle,
      method: "get_status",
      args: [encodeAssetOther("EURC")],
    })) as { policy?: { min_quorum?: number; enabled?: boolean } };
    expect(eurcStatus.policy?.min_quorum).toBe(2);
    expect(eurcStatus.policy?.enabled).toBe(true);

    const probeAuth = await simulateReadOnly({
      rpcUrl: publicCfg.urls.testnetRpc,
      contractId: parsed.contracts.tripbarChaosFeed,
      method: "is_authorized",
      args: [Address.fromString(parsed.contracts.tripbarBlendProbe).toScVal()],
    });
    expect(probeAuth).toBe(true);

    const guardianAuth = await simulateReadOnly({
      rpcUrl: publicCfg.urls.testnetRpc,
      contractId: parsed.contracts.tripbarChaosFeed,
      method: "is_authorized",
      args: [Address.fromString(guardianPub).toScVal()],
    });
    expect(guardianAuth).toBe(true);
  });

  it("skips re-deployment idempotently when deployments/testnet.json already exists", {
    timeout: 25_000,
  }, async () => {
    loadLocalEnvFiles(ROOT);
    const sourceManifestPath = resolve(ROOT, "deployments/testnet.json");
    const original = DeploymentsSchema.parse(readDeploymentsManifest(sourceManifestPath));

    const dir = mkdtempSync(join(tmpdir(), "tripbar-idempotent-deploy-"));
    try {
      const tempManifestPath = join(dir, "testnet.json");
      copyFileSync(sourceManifestPath, tempManifestPath);

      const result = await bootstrapTestnet({
        cwd: ROOT,
        manifestPath: tempManifestPath,
        env: process.env,
        skipEnvProvision: true,
      });

      expect(result.txsSubmitted).toBe(0);
      expect(result.skippedSteps.length).toBeGreaterThanOrEqual(9);
      expect(result.manifest.contracts).toEqual(original.contracts);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("handles Friendbot HTTP 429 with bounded exponential backoff rather than crashing", async () => {
    const pub = Keypair.random().publicKey();
    const sleeps: number[] = [];
    let friendbotCalls = 0;

    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/accounts/")) {
        return new Response(JSON.stringify({ status: 404 }), { status: 404 });
      }
      friendbotCalls += 1;
      if (friendbotCalls === 1) {
        return new Response("rate limited", {
          status: 429,
          headers: { "retry-after": "1" },
        });
      }
      if (friendbotCalls === 2) {
        return new Response("rate limited", { status: 429 });
      }
      return new Response(JSON.stringify({ hash: "ok" }), { status: 200 });
    };

    const res = await ensureFundedAccount({
      publicKey: pub,
      horizonUrl: "https://horizon-testnet.stellar.org",
      friendbotUrl: "https://friendbot.stellar.org",
      minBalanceXlm: 10,
      maxRetries: 4,
      baseDelayMs: 50,
      fetchFn: fakeFetch,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
    });

    expect(res.funded).toBe(true);
    expect(res.skipped).toBe(false);
    expect(res.attempts).toBe(3);
    expect(sleeps).toEqual([1000, 100]);
  });
});
