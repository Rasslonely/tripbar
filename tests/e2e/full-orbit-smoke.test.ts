import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rpc } from "@stellar/stellar-sdk";
import { loadPublicConfig } from "@tripbar/shared/config";
import { DeploymentsSchema, readDeploymentsManifest } from "@tripbar/shared/schemas";
import { describe, expect, it } from "vitest";
import { createTelemetryHandler } from "../../apps/web/src/lib/telemetry-handler";
import { checkWasmSizes } from "../../scripts/check-wasm-sizes";

const ROOT = resolve(import.meta.dirname, "../..");

function assertNextConfigTracesDeployments(configText: string): void {
  if (
    !configText.includes("outputFileTracingIncludes") ||
    !configText.includes("deployments/testnet.json")
  ) {
    throw new Error(
      "apps/web/next.config.ts must configure outputFileTracingIncludes for ../../deployments/testnet.json",
    );
  }
}

describe("Execution Unit 08-04: Full-Orbit E2E Smoke-Boot & Deployment Trace Gate", () => {
  it("verifies apps/web/next.config.ts configures outputFileTracingIncludes for deployments/testnet.json", () => {
    const nextConfigPath = resolve(ROOT, "apps/web/next.config.ts");
    expect(existsSync(nextConfigPath)).toBe(true);
    const configText = readFileSync(nextConfigPath, "utf8");
    expect(() => assertNextConfigTracesDeployments(configText)).not.toThrow();

    expect(() =>
      assertNextConfigTracesDeployments("const nextConfig = { transpilePackages: [] };"),
    ).toThrow(/deployments\/testnet\.json/);
  });

  it("confirms all 3 built Soroban WASM contracts exist and are under 64 KB", () => {
    const report = checkWasmSizes(resolve(ROOT, "target/wasm32v1-none/release"));
    expect(report.passed).toBe(true);
    expect(report.entries).toHaveLength(3);
    for (const entry of report.entries) {
      expect(entry.passed, `${entry.file}: ${entry.reason}`).toBe(true);
      expect(entry.bytes).not.toBeNull();
      expect(entry.bytes ?? 0).toBeLessThan(65_536);
    }
  });

  it("confirms representative Testnet bootstrap/proof transactions resolve SUCCESS live on Soroban Testnet RPC", {
    timeout: 60_000,
  }, async () => {
    const manifest = readDeploymentsManifest(resolve(ROOT, "deployments/testnet.json"));
    expect(manifest).not.toBeNull();
    const parsed = DeploymentsSchema.parse(manifest);
    expect(parsed.bootstrapTransactions.length).toBeGreaterThanOrEqual(12);

    const targetSteps = [
      "deploy_oracle",
      "deploy_chaos_feed",
      "deploy_blend_probe",
      "seed_trip_1_yieldblox_eurc",
      "seed_blend_probe_2_tripped",
      "seed_reset_1_eurc",
    ];
    const records = targetSteps.map((step) => {
      const found = parsed.bootstrapTransactions.find((tx) => tx.step === step);
      expect(found, `Missing step ${step} in deployments/testnet.json`).toBeDefined();
      return found as NonNullable<typeof found>;
    });

    const cfg = loadPublicConfig(process.env);
    const server = new rpc.Server(cfg.urls.testnetRpc);

    for (let i = 0; i < records.length; i += 3) {
      const batch = records.slice(i, i + 3);
      await Promise.all(
        batch.map(async (record) => {
          const tx = await server.getTransaction(record.txHash);
          expect(tx.status, `${record.step} (${record.txHash}) status`).toBe(
            rpc.Api.GetTransactionStatus.SUCCESS,
          );
        }),
      );
    }
  });

  it("streams >= 4 live asset risk rows including live Mainnet USTRY clawback/revocable flags from /api/telemetry handler", {
    timeout: 60_000,
  }, async () => {
    const handler = createTelemetryHandler({
      log: () => undefined,
    });
    const response = await handler(new Request("http://127.0.0.1:3000/api/telemetry"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=15");

    const payload = (await response.json()) as {
      latestTestnetLedger: number;
      bootstrapProofs: Array<{ txHash: string }>;
      assets: Array<{
        id: string;
        code: string;
        issuer: string | null;
        issuerFlags: {
          authRequired: boolean;
          authRevocable: boolean;
          authClawbackEnabled: boolean;
        };
      }>;
    };

    expect(payload.latestTestnetLedger).toBeGreaterThan(0);
    expect(payload.bootstrapProofs.length).toBeGreaterThanOrEqual(12);
    expect(payload.assets.length).toBeGreaterThanOrEqual(4);

    const ustry = payload.assets.find((asset) => asset.code === "USTRY");
    expect(ustry).toBeDefined();
    expect(ustry?.issuer).toBe("GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC");
    expect(ustry?.issuerFlags.authClawbackEnabled).toBe(true);
    expect(ustry?.issuerFlags.authRevocable).toBe(true);
  });

  it("passes exhaustive formal property verification on verify/tripbar-invariants.check.mjs", {
    timeout: 30_000,
  }, () => {
    const checkPath = resolve(ROOT, "verify/tripbar-invariants.check.mjs");
    const rawJson = execFileSync(process.execPath, [checkPath, "--json"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    const report = JSON.parse(rawJson) as {
      exhaustive: boolean;
      checks: Array<{ name: string; ok: boolean }>;
    };
    expect(report.exhaustive).toBe(true);
    expect(report.checks.every((check) => check.ok)).toBe(true);
  });
});
