import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  DEFAULT_MAINNET_REFLECTOR_CRYPTO_ID,
  DEFAULT_MAINNET_RWA,
  DEFAULT_PYTH_FEED_IDS,
  DEFAULT_REFLECTOR_TESTNET_IDS,
  InvalidConfigError,
  loadOfflineDeployerConfig,
  loadPublicConfig,
  loadRedisConfig,
  loadRelayerConfig,
  MissingEnvError,
} from "@tripbar/shared/config";
import { describe, expect, it } from "vitest";

function makeRandomContractId(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return StrKey.encodeContract(Buffer.from(bytes));
}

describe("Execution Unit 01-03: Split real-env configuration loaders", () => {
  it("passes Walking-Skeleton Smoke-Boot with empty env via loadPublicConfig({})", () => {
    const cfg = loadPublicConfig({});

    expect(cfg.network).toBe("testnet");
    expect(cfg.reflectorTestnet.cryptoId).toBe(DEFAULT_REFLECTOR_TESTNET_IDS.cryptoId);
    expect(cfg.reflectorTestnet.fxId).toBe(DEFAULT_REFLECTOR_TESTNET_IDS.fxId);
    expect(cfg.reflectorTestnet.sdexMirrorId).toBe(DEFAULT_REFLECTOR_TESTNET_IDS.sdexMirrorId);
    expect(cfg.mainnetReflectorCryptoId).toBe(DEFAULT_MAINNET_REFLECTOR_CRYPTO_ID);
    expect(cfg.mainnetRedstoneOracleId).toBeNull();
    expect(cfg.mainnetRwa.code).toBe("USTRY");
    expect(cfg.mainnetRwa.issuer).toBe("GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC");
    expect(cfg.mainnetRwa.issuer).toBe(DEFAULT_MAINNET_RWA.issuer);
    expect(cfg.pythFeedIds).toEqual(DEFAULT_PYTH_FEED_IDS);
    expect(cfg.tripbarContracts).toEqual({
      oracleId: null,
      chaosFeedId: null,
      blendProbeId: null,
    });
  });

  it("reads real process.env cleanly without throwing when optional secrets are unset", () => {
    const cfg = loadPublicConfig(process.env);
    expect(cfg.urls.testnetRpc).toMatch(/^https:\/\//);
    expect(cfg.urls.pythHermes).toMatch(/^https:\/\//);
  });

  it("treats MAINNET_REDSTONE_ORACLE_ID='' as null (UNCONFIGURED) without throwing", () => {
    const cfg = loadPublicConfig({
      MAINNET_REDSTONE_ORACLE_ID: "   ",
      NEXT_PUBLIC_TRIPBAR_ORACLE_ID: "",
    });
    expect(cfg.mainnetRedstoneOracleId).toBeNull();
    expect(cfg.tripbarContracts.oracleId).toBeNull();
  });

  it("accepts valid contract overrides and rejects malformed contract or Pyth IDs", () => {
    const customOracle = makeRandomContractId();
    const customRedstone = makeRandomContractId();
    const cfg = loadPublicConfig({
      NEXT_PUBLIC_TRIPBAR_ORACLE_ID: customOracle,
      MAINNET_REDSTONE_ORACLE_ID: customRedstone,
    });
    expect(cfg.tripbarContracts.oracleId).toBe(customOracle);
    expect(cfg.mainnetRedstoneOracleId).toBe(customRedstone);

    expect(() =>
      loadPublicConfig({
        NEXT_PUBLIC_TRIPBAR_ORACLE_ID: "NOT_A_CONTRACT",
      }),
    ).toThrow(InvalidConfigError);

    expect(() =>
      loadPublicConfig({
        PYTH_FEED_ID_XLM: "short-hex",
      }),
    ).toThrow(InvalidConfigError);

    expect(() =>
      loadPublicConfig({
        MAINNET_RWA_ASSET_ISSUER: "BAD_ISSUER",
      }),
    ).toThrow(InvalidConfigError);
  });

  it("keeps loadRedisConfig optional locally but rejects partial Redis configuration", () => {
    expect(loadRedisConfig({})).toBeNull();

    expect(() =>
      loadRedisConfig({
        UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
      }),
    ).toThrow(MissingEnvError);

    const redisCfg = loadRedisConfig({
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "test-token-value",
      REPLAY_RATE_LIMIT_PER_MIN: "7",
    });
    expect(redisCfg).toEqual({
      restUrl: "https://example.upstash.io",
      restToken: "test-token-value",
      replayRateLimitPerMin: 7,
    });

    expect(() =>
      loadRedisConfig({
        KV_REST_API_URL: "https://kv-example.upstash.io",
      }),
    ).toThrow(MissingEnvError);

    expect(
      loadRedisConfig({
        KV_REST_API_URL: "https://kv-example.upstash.io",
        KV_REST_API_TOKEN: "kv-token-value",
      }),
    ).toEqual({
      restUrl: "https://kv-example.upstash.io",
      restToken: "kv-token-value",
      replayRateLimitPerMin: 5,
    });

    expect(
      loadRedisConfig({
        UPSTASH_REDIS_REST_URL: "https://primary.upstash.io",
        UPSTASH_REDIS_REST_TOKEN: "primary-token",
        KV_REST_API_URL: "https://kv-fallback.upstash.io",
        KV_REST_API_TOKEN: "kv-fallback-token",
      }),
    ).toEqual({
      restUrl: "https://primary.upstash.io",
      restToken: "primary-token",
      replayRateLimitPerMin: 5,
    });
  });

  it("throws MissingEnvError in loadRelayerConfig({}) without breaking loadPublicConfig({})", () => {
    expect(() => loadRelayerConfig({})).toThrow(MissingEnvError);
    expect(() => loadPublicConfig({})).not.toThrow();
  });

  it("parses valid RelayerConfig with OZ Channels or 3-account channel pool and never leaks secrets", () => {
    const chaosAdmin = Keypair.random().secret();
    const sandboxGuardian = Keypair.random().secret();
    const ch1 = Keypair.random().secret();
    const ch2 = Keypair.random().secret();
    const ch3 = Keypair.random().secret();

    const relayer = loadRelayerConfig({
      OZ_CHANNELS_API_KEY: "oz-live-test-key",
      RELAYER_SECRET_KEYS: `${ch1},${ch2},${ch3}`,
      CHAOS_ADMIN_SECRET_KEY: chaosAdmin,
      SANDBOX_GUARDIAN_SECRET_KEY: sandboxGuardian,
    });

    expect(relayer.ozChannelsApiKey).toBe("oz-live-test-key");
    expect(relayer.relayerSecretKeys).toHaveLength(3);
    expect(relayer.chaosAdminSecretKey).toBe(chaosAdmin);
    expect(relayer.sandboxGuardianSecretKey).toBe(sandboxGuardian);
    expect("oracleAdminSecretKey" in relayer).toBe(false);

    const bogusSecret = "SBADSECRETVALUE123456";
    let caught: unknown;
    try {
      loadRelayerConfig({
        RELAYER_SECRET_KEYS: bogusSecret,
        CHAOS_ADMIN_SECRET_KEY: chaosAdmin,
        SANDBOX_GUARDIAN_SECRET_KEY: sandboxGuardian,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(InvalidConfigError);
    expect((caught as Error).message).not.toContain(bogusSecret);
  });

  it("isolates ORACLE_ADMIN_SECRET_KEY to loadOfflineDeployerConfig only", () => {
    expect(() => loadOfflineDeployerConfig({})).toThrow(MissingEnvError);

    const adminSecret = Keypair.random().secret();
    const chaosSecret = Keypair.random().secret();
    const guardianSecret = Keypair.random().secret();
    const cfg = loadOfflineDeployerConfig({
      ORACLE_ADMIN_SECRET_KEY: adminSecret,
      CHAOS_ADMIN_SECRET_KEY: chaosSecret,
      SANDBOX_GUARDIAN_SECRET_KEY: guardianSecret,
    });
    expect(cfg.oracleAdminSecretKey).toBe(adminSecret);
  });
});
