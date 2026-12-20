import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

const STELLAR_SECRET_RE = /S[A-Z0-9]{55}/g;

const REQUIRED_ENV_KEYS = [
  "NEXT_PUBLIC_STELLAR_NETWORK",
  "NEXT_PUBLIC_STELLAR_TESTNET_RPC_URL",
  "NEXT_PUBLIC_STELLAR_PUBNET_RPC_URL",
  "NEXT_PUBLIC_HORIZON_TESTNET_URL",
  "NEXT_PUBLIC_HORIZON_PUBNET_URL",
  "NEXT_PUBLIC_PYTH_HERMES_URL",
  "NEXT_PUBLIC_REFLECTOR_TESTNET_CRYPTO_ID",
  "NEXT_PUBLIC_REFLECTOR_TESTNET_FX_ID",
  "NEXT_PUBLIC_REFLECTOR_TESTNET_SDEX_ID",
  "NEXT_PUBLIC_CHAINLINK_TESTNET_VERIFIER_ID",
  "MAINNET_REFLECTOR_CRYPTO_ID",
  "MAINNET_REDSTONE_ORACLE_ID",
  "MAINNET_RWA_ASSET_CODE",
  "MAINNET_RWA_ASSET_ISSUER",
  "PYTH_FEED_ID_XLM",
  "PYTH_FEED_ID_USDC",
  "PYTH_FEED_ID_EURC",
  "PYTH_FEED_ID_EUR_FX",
  "PYTH_FEED_ID_BTC",
  "PYTH_FEED_ID_ETH",
  "PYTH_API_KEY",
  "NEXT_PUBLIC_TRIPBAR_ORACLE_ID",
  "NEXT_PUBLIC_TRIPBAR_CHAOS_FEED_ID",
  "NEXT_PUBLIC_TRIPBAR_BLEND_PROBE_ID",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "REPLAY_RATE_LIMIT_PER_MIN",
  "OZ_CHANNELS_API_KEY",
  "OZ_CHANNELS_URL",
  "RELAYER_SECRET_KEYS",
  "CHAOS_ADMIN_SECRET_KEY",
  "SANDBOX_GUARDIAN_SECRET_KEY",
  "ORACLE_ADMIN_SECRET_KEY",
] as const;

function assertNoStellarSecretKeys(text: string, label: string): void {
  const matches = text.match(STELLAR_SECRET_RE);
  if (matches && matches.length > 0) {
    throw new Error(`Detected committed Stellar secret key pattern in ${label}`);
  }
}

function assertEnvTemplateComplete(envText: string): void {
  assertNoStellarSecretKeys(envText, ".env.example");
  for (const key of REQUIRED_ENV_KEYS) {
    const lineRe = new RegExp(`^${key}=`, "m");
    if (!lineRe.test(envText)) {
      throw new Error(`.env.example missing required variable ${key}=`);
    }
  }
}

describe("Execution Unit 08-02: Normative .env.example, .gitignore & GitHub Actions CI", () => {
  it("validates .env.example matches SYSTEM_ARCHITECTURE.md §7.3 with zero secret keys", () => {
    const envExamplePath = resolve(ROOT, ".env.example");
    expect(existsSync(envExamplePath)).toBe(true);
    const text = readFileSync(envExamplePath, "utf8");
    expect(() => assertEnvTemplateComplete(text)).not.toThrow();
  });

  it("adversarially rejects any 56-character Stellar S... secret key in config templates", () => {
    const syntheticSecret = `S${"A".repeat(55)}`;
    const leaked = `RELAYER_SECRET_KEYS=${syntheticSecret}\n`;
    expect(() => assertNoStellarSecretKeys(leaked, "synthetic.env")).toThrow(/Stellar secret key/i);
  });

  it("validates .gitignore excludes .env*, target/, node_modules/, and .next/", () => {
    const gitignorePath = resolve(ROOT, ".gitignore");
    expect(existsSync(gitignorePath)).toBe(true);
    const text = readFileSync(gitignorePath, "utf8");
    const lines = text.split(/\r?\n/).map((line) => line.trim());
    expect(lines).toContain(".env");
    expect(lines).toContain(".env.*");
    expect(lines).toContain("!.env.example");
    expect(lines).toContain("target/");
    expect(lines).toContain("node_modules/");
    expect(lines).toContain(".next/");
  });

  it("validates .github/workflows/ci.yml executes cargo, stellar build, tsc, vitest, formal check, and web build", () => {
    const ciPath = resolve(ROOT, ".github/workflows/ci.yml");
    expect(existsSync(ciPath)).toBe(true);
    const yml = readFileSync(ciPath, "utf8");
    assertNoStellarSecretKeys(yml, ".github/workflows/ci.yml");

    expect(yml).toContain("cargo fmt --check");
    expect(yml).toContain("cargo clippy --workspace --all-targets -- -D warnings");
    expect(yml).toContain("cargo test --workspace");
    expect(yml).toContain("stellar contract build");
    expect(yml).toContain("pnpm check:wasm");
    expect(yml).toContain("pnpm biome check .");
    expect(yml).toContain("pnpm tsc --noEmit");
    expect(yml).toContain("node verify/tripbar-invariants.check.mjs --json");
    expect(yml).toContain("pnpm vitest run");
    expect(yml).toContain("pnpm --filter web build");
  });

  it("confirms deployments/testnet.json contains zero secret keys", () => {
    const deploymentsPath = resolve(ROOT, "deployments/testnet.json");
    expect(existsSync(deploymentsPath)).toBe(true);
    const json = readFileSync(deploymentsPath, "utf8");
    expect(() => assertNoStellarSecretKeys(json, "deployments/testnet.json")).not.toThrow();
  });
});
