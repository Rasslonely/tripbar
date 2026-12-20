import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type DeploymentsManifest, DeploymentsSchema } from "@tripbar/shared/schemas";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const STELLAR_SECRET_RE = /S[A-Z0-9]{55}/;

function validateSubmissionReadme(readmeText: string, manifest: DeploymentsManifest): void {
  if (STELLAR_SECRET_RE.test(readmeText)) {
    throw new Error("README.md must never contain any Stellar secret key");
  }
  if (!/##\s+How to run\b/i.test(readmeText)) {
    throw new Error('README.md must include a "How to run" section');
  }
  if (!readmeText.includes("pnpm demo")) {
    throw new Error("README.md must document the 1-command `pnpm demo` startup");
  }
  if (!readmeText.includes(".env.example")) {
    throw new Error("README.md must reference .env.example");
  }

  for (const [label, contractId] of [
    ["tripbarOracle", manifest.contracts.tripbarOracle],
    ["tripbarChaosFeed", manifest.contracts.tripbarChaosFeed],
    ["tripbarBlendProbe", manifest.contracts.tripbarBlendProbe],
  ] as const) {
    if (!readmeText.includes(contractId)) {
      throw new Error(`README.md missing live Testnet contract ID for ${label}: ${contractId}`);
    }
  }

  const txUrlsInManifest = new Set(
    manifest.bootstrapTransactions.map((record) => record.explorerUrl),
  );
  const txMatches = readmeText.match(
    /https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-fA-F]{64}/g,
  );
  if (!txMatches || txMatches.length < 6) {
    throw new Error("README.md must list at least 6 verified Stellar Expert testnet tx links");
  }
  for (const url of txMatches) {
    if (!txUrlsInManifest.has(url)) {
      throw new Error(
        `README.md contains unverified tx URL not in deployments/testnet.json: ${url}`,
      );
    }
  }

  if (
    !/Live\s+vs\.?\s+Sandbox/i.test(readmeText) ||
    !readmeText.includes("TripbarChaosFeed") ||
    !/UNCONFIGURED/i.test(readmeText)
  ) {
    throw new Error(
      "README.md must explicitly disclose the Live vs. Sandbox boundary and $0 zero-key UNCONFIGURED feed disclosure",
    );
  }

  if (
    !/How\s+Tripbar\s+Differs/i.test(readmeText) ||
    !readmeText.includes("soroban-oracle-safety") ||
    !readmeText.includes("Templar-Protocol")
  ) {
    throw new Error(
      'README.md must include the "How Tripbar Differs" matrix comparing soroban-oracle-safety and Templar-Protocol',
    );
  }
}

describe("Execution Unit 08-03: Judge-grade README.md with 1-command demo & diff matrix", () => {
  it("validates README.md covers 1-command demo, live contracts, verified tx links, honest boundaries, and diff matrix", () => {
    const readmePath = resolve(ROOT, "README.md");
    expect(existsSync(readmePath)).toBe(true);

    const manifestRaw = JSON.parse(
      readFileSync(resolve(ROOT, "deployments/testnet.json"), "utf8"),
    ) as unknown;
    const manifest = DeploymentsSchema.parse(manifestRaw);
    const readmeText = readFileSync(readmePath, "utf8");

    expect(() => validateSubmissionReadme(readmeText, manifest)).not.toThrow();
  });

  it("adversarially rejects mismatched contract IDs or missing diff matrix in validateSubmissionReadme", () => {
    const manifestRaw = JSON.parse(
      readFileSync(resolve(ROOT, "deployments/testnet.json"), "utf8"),
    ) as unknown;
    const manifest = DeploymentsSchema.parse(manifestRaw);
    const readmeText = readFileSync(resolve(ROOT, "README.md"), "utf8");

    const tampered = readmeText.replaceAll(
      manifest.contracts.tripbarOracle,
      "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    );
    expect(() => validateSubmissionReadme(tampered, manifest)).toThrow(/tripbarOracle/);

    const withoutDiff = readmeText.replace(/soroban-oracle-safety/g, "other-oracle");
    expect(() => validateSubmissionReadme(withoutDiff, manifest)).toThrow(/How Tripbar Differs/);
  });
});
