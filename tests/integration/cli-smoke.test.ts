import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { TelemetryResponseSchema } from "@tripbar/shared/schemas";
import { describe, expect, it } from "vitest";
import { runCli } from "../../packages/cli/src/index.js";

const execFileAsync = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "../..");

describe("Execution Unit 06-03: tripbar CLI (status, probe, replay)", () => {
  it("executes `tripbar status --json` via subprocess and validates TelemetryResponseSchema", {
    timeout: 35_000,
  }, async () => {
    const tsxBin = resolve(ROOT, "node_modules/tsx/dist/cli.mjs");
    const cliEntry = resolve(ROOT, "packages/cli/src/index.ts");

    const { stdout } = await execFileAsync(
      process.execPath,
      [tsxBin, cliEntry, "status", "--json"],
      {
        cwd: ROOT,
        encoding: "utf8",
      },
    );

    const parsed = TelemetryResponseSchema.parse(JSON.parse(stdout));
    expect(parsed.assets).toHaveLength(6);
    expect(parsed.latestTestnetLedger).toBeGreaterThan(0);
    expect(parsed.bootstrapProofs.length).toBeGreaterThanOrEqual(12);
  });

  it("executes `tripbar probe EURC:TESTNET_FX` in JSON and tabular modes against live Testnet", {
    timeout: 25_000,
  }, async () => {
    const jsonOut: string[] = [];
    const jsonErr: string[] = [];
    const codeJson = await runCli(["probe", "EURC:TESTNET_FX", "--json"], {
      cwd: ROOT,
      stdout: (line) => jsonOut.push(line),
      stderr: (line) => jsonErr.push(line),
    });

    expect(codeJson).toBe(0);
    expect(jsonErr).toHaveLength(0);
    const verdict = JSON.parse(jsonOut.join("\n")) as {
      assetId: string;
      unprotected: { approved: boolean };
      tripbar: { approved: boolean };
      spreadBps: number;
    };
    expect(verdict.assetId).toBe("EURC:TESTNET_FX");
    expect(typeof verdict.unprotected.approved).toBe("boolean");
    expect(typeof verdict.tripbar.approved).toBe("boolean");
    expect(verdict.spreadBps).toBeGreaterThanOrEqual(0);

    const textOut: string[] = [];
    const codeText = await runCli(["probe", "EURC:TESTNET_FX"], {
      cwd: ROOT,
      stdout: (line) => textOut.push(line),
      stderr: (line) => jsonErr.push(line),
    });
    expect(codeText).toBe(0);
    expect(textOut.join("\n")).toContain("TripbarBlendProbe");
  });

  it("adversarially exits non-zero with usage help on unknown command or invalid --scenario", async () => {
    const out: string[] = [];
    const errUnknown: string[] = [];
    const codeUnknown = await runCli(["unknown-cmd"], {
      cwd: ROOT,
      stdout: (line) => out.push(line),
      stderr: (line) => errUnknown.push(line),
    });
    expect(codeUnknown).toBe(1);
    expect(errUnknown.join("\n")).toMatch(/Usage:/i);

    const errScenario: string[] = [];
    const codeScenario = await runCli(["replay", "--scenario", "bogus-attack"], {
      cwd: ROOT,
      stdout: (line) => out.push(line),
      stderr: (line) => errScenario.push(line),
    });
    expect(codeScenario).toBe(1);
    expect(errScenario.join("\n")).toMatch(/scenario/i);

    const errProbeMissing: string[] = [];
    const codeProbeMissing = await runCli(["probe"], {
      cwd: ROOT,
      stdout: (line) => out.push(line),
      stderr: (line) => errProbeMissing.push(line),
    });
    expect(codeProbeMissing).toBe(1);
    expect(errProbeMissing.join("\n")).toMatch(/asset/i);
  });
});
