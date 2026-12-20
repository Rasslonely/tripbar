import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

function validateCargoManifest(tomlText: string): void {
  if (!/soroban-sdk\s*=\s*"30\.0\.0"/.test(tomlText)) {
    throw new Error('Cargo.toml must pin soroban-sdk = "30.0.0"');
  }
  if (/sep-40-oracle/.test(tomlText)) {
    throw new Error("Cargo.toml must not depend on external sep-40-oracle");
  }
  const releaseSectionMatch = tomlText.match(/\[profile\.release\]([\s\S]*?)(?:\n\[|$)/);
  if (!releaseSectionMatch?.[1]) {
    throw new Error("Cargo.toml missing [profile.release]");
  }
  const releaseBody = releaseSectionMatch[1];
  const requiredReleaseSettings: Array<[string, RegExp]> = [
    ['opt-level = "z"', /opt-level\s*=\s*"z"/],
    ["overflow-checks = true", /overflow-checks\s*=\s*true/],
    ["lto = true", /lto\s*=\s*true/],
    ["codegen-units = 1", /codegen-units\s*=\s*1/],
    ['panic = "abort"', /panic\s*=\s*"abort"/],
    ['strip = "symbols"', /strip\s*=\s*"symbols"/],
  ];
  for (const [label, pattern] of requiredReleaseSettings) {
    if (!pattern.test(releaseBody)) {
      throw new Error(`Cargo.toml [profile.release] missing ${label}`);
    }
  }
}

function validatePnpmWorkspace(yamlText: string): void {
  if (!yamlText.includes("apps/*") || !yamlText.includes("packages/*")) {
    throw new Error("pnpm-workspace.yaml must declare apps/* and packages/*");
  }
  if (/^\s*scripts\s*:/m.test(yamlText) || /"scripts"|'scripts'/.test(yamlText)) {
    throw new Error("pnpm-workspace.yaml must not contain scripts");
  }
}

describe("Execution Unit 01-01: Workspace manifests & root scripts", () => {
  it("validates Cargo.toml protocol 30 settings and absence of sep-40-oracle", () => {
    const cargoPath = resolve(ROOT, "Cargo.toml");
    expect(existsSync(cargoPath)).toBe(true);
    const cargoText = readFileSync(cargoPath, "utf8");
    expect(() => validateCargoManifest(cargoText)).not.toThrow();
  });

  it("validates pnpm-workspace.yaml packages without scripts", () => {
    const wsPath = resolve(ROOT, "pnpm-workspace.yaml");
    expect(existsSync(wsPath)).toBe(true);
    const wsText = readFileSync(wsPath, "utf8");
    expect(() => validatePnpmWorkspace(wsText)).not.toThrow();
  });

  it("validates package.json demo, bootstrap:testnet, build, test, and lint scripts", () => {
    const pkgPath = resolve(ROOT, "package.json");
    expect(existsSync(pkgPath)).toBe(true);
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    expect(pkg.scripts?.demo).toBeTruthy();
    expect(pkg.scripts?.["bootstrap:testnet"]).toBeTruthy();
    expect(pkg.scripts?.test).toBeTruthy();
    expect(pkg.scripts?.lint).toBeTruthy();
    expect(pkg.scripts?.build).toBeTruthy();
    expect(pkg.dependencies?.["@stellar/stellar-sdk"]).toBe("17.4.0");
  });

  it("preserves root tokens.css and base.css for Phase 07 UI hydration", () => {
    expect(existsSync(resolve(ROOT, "tokens.css"))).toBe(true);
    expect(existsSync(resolve(ROOT, "base.css"))).toBe(true);
  });

  it("adversarially rejects missing overflow-checks = true in Cargo manifest", () => {
    const brokenCargo = `
[workspace.dependencies]
soroban-sdk = "30.0.0"

[profile.release]
opt-level = "z"
lto = true
codegen-units = 1
panic = "abort"
strip = "symbols"
`;
    expect(() => validateCargoManifest(brokenCargo)).toThrow(/overflow-checks = true/);
  });

  it("adversarially rejects scripts inside pnpm-workspace.yaml", () => {
    const brokenWs = `
packages:
  - "apps/*"
  - "packages/*"
scripts:
  demo: "echo bad"
`;
    expect(() => validatePnpmWorkspace(brokenWs)).toThrow(/must not contain scripts/);
  });
});
