import { StrKey } from "@stellar/stellar-sdk";

export type EnvRecord = Readonly<Record<string, string | undefined>>;

export class MissingEnvError extends Error {
  readonly missingKeys: readonly string[];

  constructor(missingKeys: readonly string[], context: string) {
    super(`Missing required environment variable(s) for ${context}: ${missingKeys.join(", ")}`);
    this.name = "MissingEnvError";
    this.missingKeys = missingKeys;
  }
}

export class InvalidConfigError extends Error {
  readonly key: string;

  constructor(key: string, reason: string) {
    // Never include raw env values in error messages to prevent secret leakage.
    super(`Invalid configuration for ${key}: ${reason}`);
    this.name = "InvalidConfigError";
    this.key = key;
  }
}

export const DEFAULT_PUBLIC_URLS = {
  testnetRpc: "https://soroban-testnet.stellar.org",
  pubnetRpc: "https://mainnet.sorobanrpc.com",
  horizonTestnet: "https://horizon-testnet.stellar.org",
  horizonPubnet: "https://horizon.stellar.org",
  pythHermes: "https://hermes.pyth.network",
} as const;

export const DEFAULT_REFLECTOR_TESTNET_IDS = {
  cryptoId: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  fxId: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
  sdexMirrorId: "CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP",
} as const;

export const DEFAULT_CHAINLINK_TESTNET_VERIFIER_ID =
  "CA7GVHWH4GRHE6GI7MHEKQZAOYO4GE7KRGSU3EOS3HYJRVLX3XEA4ONQ";

export const DEFAULT_MAINNET_REFLECTOR_CRYPTO_ID =
  "CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN";

export const DEFAULT_MAINNET_REDSTONE_IDS = {
  multiFeedAdapterId: "CA526Y2NQWGWVVQ7RFFPGAZMU66PSYJ3UC2MTVAV4ZU7OM5BOPHDXUSG",
  sep40WrapperId: "CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF",
  eurcMainnetSacId: "CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV",
} as const;

export const DEFAULT_MAINNET_RWA = {
  code: "USTRY",
  issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
} as const;

export const DEFAULT_PYTH_FEED_IDS = {
  XLM: "b7a8eba68a997cd0210c2e1e4ee811ad2d174b3611c22d9ebf16f4cb7e9ba850",
  USDC: "eaa020c61cc479712813461ce153894a96a6c00b21ed0cfc2798d1f9a9e9c94a",
  EURC: "76fa85158bf14ede77087fe3ae472f66213f6ea2f5b411cb2de472794990fa5c",
  EUR_FX: "a995d00bb36a63cef7fd2c287dc105fc8f3d93779f062f09551b0af3e81ec30b",
  BTC: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  ETH: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
} as const;

export const DEFAULT_OZ_CHANNELS_URL = "https://channels.openzeppelin.com";
export const DEFAULT_REPLAY_RATE_LIMIT_PER_MIN = 5;

export interface PublicConfig {
  readonly network: "testnet" | "pubnet";
  readonly urls: {
    readonly testnetRpc: string;
    readonly pubnetRpc: string;
    readonly horizonTestnet: string;
    readonly horizonPubnet: string;
    readonly pythHermes: string;
  };
  readonly reflectorTestnet: {
    readonly cryptoId: string;
    readonly fxId: string;
    readonly sdexMirrorId: string;
  };
  readonly chainlinkTestnetVerifierId: string;
  readonly mainnetReflectorCryptoId: string;
  readonly mainnetRedstone: {
    readonly multiFeedAdapterId: string;
    readonly sep40WrapperId: string;
    readonly eurcMainnetSacId: string;
  };
  readonly mainnetRedstoneOracleId: string | null;
  readonly mainnetRwa: {
    readonly code: string;
    readonly issuer: string;
  };
  readonly pythFeedIds: {
    readonly XLM: string;
    readonly USDC: string;
    readonly EURC: string;
    readonly EUR_FX: string;
    readonly BTC: string;
    readonly ETH: string;
  };
  readonly tripbarContracts: {
    readonly oracleId: string | null;
    readonly chaosFeedId: string | null;
    readonly blendProbeId: string | null;
  };
}

export interface RedisConfig {
  readonly restUrl: string;
  readonly restToken: string;
  readonly replayRateLimitPerMin: number;
}

export interface RelayerConfig {
  readonly ozChannelsApiKey: string | null;
  readonly ozChannelsUrl: string;
  readonly relayerSecretKeys: readonly string[];
  readonly chaosAdminSecretKey: string;
  readonly sandboxGuardianSecretKey: string;
}

export interface OfflineDeployerConfig {
  readonly oracleAdminSecretKey: string;
  readonly chaosAdminSecretKey: string;
  readonly sandboxGuardianSecretKey: string;
}

function trimmedOrNull(env: EnvRecord, key: string): string | null {
  const raw = env[key];
  if (raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function validateUrl(key: string, value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new InvalidConfigError(key, "must be a valid HTTP/HTTPS URL");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new InvalidConfigError(key, "protocol must be http or https");
  }
  return value.replace(/\/+$/, "");
}

function validateContractId(key: string, value: string): string {
  if (!StrKey.isValidContract(value)) {
    throw new InvalidConfigError(key, "must be a valid Stellar contract ID (C...)");
  }
  return value;
}

function validatePublicKey(key: string, value: string): string {
  if (!StrKey.isValidEd25519PublicKey(value)) {
    throw new InvalidConfigError(key, "must be a valid Stellar public key (G...)");
  }
  return value;
}

function validateSecretSeed(key: string, value: string): string {
  if (!StrKey.isValidEd25519SecretSeed(value)) {
    throw new InvalidConfigError(key, "must be a valid Stellar Ed25519 secret seed (S...)");
  }
  return value;
}

function validatePythFeedId(key: string, value: string): string {
  const normalized = value.startsWith("0x") ? value.slice(2) : value;
  if (!/^[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new InvalidConfigError(key, "must be a 64-character hex Pyth feed ID");
  }
  return normalized.toLowerCase();
}

function readOptionalContractId(env: EnvRecord, key: string): string | null {
  const value = trimmedOrNull(env, key);
  return value === null ? null : validateContractId(key, value);
}

function readContractIdWithDefault(env: EnvRecord, key: string, fallback: string): string {
  const value = trimmedOrNull(env, key) ?? fallback;
  return validateContractId(key, value);
}

function readUrlWithDefault(env: EnvRecord, key: string, fallback: string): string {
  const value = trimmedOrNull(env, key) ?? fallback;
  return validateUrl(key, value);
}

function readPythWithDefault(env: EnvRecord, key: string, fallback: string): string {
  const value = trimmedOrNull(env, key) ?? fallback;
  return validatePythFeedId(key, value);
}

/**
 * Loads public network, oracle, asset, and optional Tripbar contract configuration.
 * Safe for smoke-boot with an empty `env` (`{}`): optional contracts resolve to `null`.
 */
export function loadPublicConfig(env: EnvRecord = process.env): PublicConfig {
  const rawNetwork = trimmedOrNull(env, "NEXT_PUBLIC_STELLAR_NETWORK") ?? "testnet";
  if (rawNetwork !== "testnet" && rawNetwork !== "pubnet") {
    throw new InvalidConfigError(
      "NEXT_PUBLIC_STELLAR_NETWORK",
      'must be either "testnet" or "pubnet"',
    );
  }

  const rwaCode = trimmedOrNull(env, "MAINNET_RWA_ASSET_CODE") ?? DEFAULT_MAINNET_RWA.code;
  if (!/^[A-Za-z0-9]{1,12}$/.test(rwaCode)) {
    throw new InvalidConfigError(
      "MAINNET_RWA_ASSET_CODE",
      "must be a 1-12 character alphanumeric Stellar asset code",
    );
  }

  const rwaIssuer = validatePublicKey(
    "MAINNET_RWA_ASSET_ISSUER",
    trimmedOrNull(env, "MAINNET_RWA_ASSET_ISSUER") ?? DEFAULT_MAINNET_RWA.issuer,
  );

  return {
    network: rawNetwork,
    urls: {
      testnetRpc: readUrlWithDefault(
        env,
        "NEXT_PUBLIC_STELLAR_TESTNET_RPC_URL",
        DEFAULT_PUBLIC_URLS.testnetRpc,
      ),
      pubnetRpc: readUrlWithDefault(
        env,
        "NEXT_PUBLIC_STELLAR_PUBNET_RPC_URL",
        DEFAULT_PUBLIC_URLS.pubnetRpc,
      ),
      horizonTestnet: readUrlWithDefault(
        env,
        "NEXT_PUBLIC_HORIZON_TESTNET_URL",
        DEFAULT_PUBLIC_URLS.horizonTestnet,
      ),
      horizonPubnet: readUrlWithDefault(
        env,
        "NEXT_PUBLIC_HORIZON_PUBNET_URL",
        DEFAULT_PUBLIC_URLS.horizonPubnet,
      ),
      pythHermes: readUrlWithDefault(
        env,
        "NEXT_PUBLIC_PYTH_HERMES_URL",
        DEFAULT_PUBLIC_URLS.pythHermes,
      ),
    },
    reflectorTestnet: {
      cryptoId: readContractIdWithDefault(
        env,
        "NEXT_PUBLIC_REFLECTOR_TESTNET_CRYPTO_ID",
        DEFAULT_REFLECTOR_TESTNET_IDS.cryptoId,
      ),
      fxId: readContractIdWithDefault(
        env,
        "NEXT_PUBLIC_REFLECTOR_TESTNET_FX_ID",
        DEFAULT_REFLECTOR_TESTNET_IDS.fxId,
      ),
      sdexMirrorId: readContractIdWithDefault(
        env,
        "NEXT_PUBLIC_REFLECTOR_TESTNET_SDEX_ID",
        DEFAULT_REFLECTOR_TESTNET_IDS.sdexMirrorId,
      ),
    },
    chainlinkTestnetVerifierId: readContractIdWithDefault(
      env,
      "NEXT_PUBLIC_CHAINLINK_TESTNET_VERIFIER_ID",
      DEFAULT_CHAINLINK_TESTNET_VERIFIER_ID,
    ),
    mainnetReflectorCryptoId: readContractIdWithDefault(
      env,
      "MAINNET_REFLECTOR_CRYPTO_ID",
      DEFAULT_MAINNET_REFLECTOR_CRYPTO_ID,
    ),
    mainnetRedstone: {
      multiFeedAdapterId: readContractIdWithDefault(
        env,
        "MAINNET_REDSTONE_MULTI_FEED_ID",
        DEFAULT_MAINNET_REDSTONE_IDS.multiFeedAdapterId,
      ),
      sep40WrapperId: readContractIdWithDefault(
        env,
        "MAINNET_REDSTONE_SEP40_ID",
        DEFAULT_MAINNET_REDSTONE_IDS.sep40WrapperId,
      ),
      eurcMainnetSacId: readContractIdWithDefault(
        env,
        "MAINNET_EURC_SAC_ID",
        DEFAULT_MAINNET_REDSTONE_IDS.eurcMainnetSacId,
      ),
    },
    mainnetRedstoneOracleId: readOptionalContractId(env, "MAINNET_REDSTONE_ORACLE_ID"),
    mainnetRwa: {
      code: rwaCode,
      issuer: rwaIssuer,
    },
    pythFeedIds: {
      XLM: readPythWithDefault(env, "PYTH_FEED_ID_XLM", DEFAULT_PYTH_FEED_IDS.XLM),
      USDC: readPythWithDefault(env, "PYTH_FEED_ID_USDC", DEFAULT_PYTH_FEED_IDS.USDC),
      EURC: readPythWithDefault(env, "PYTH_FEED_ID_EURC", DEFAULT_PYTH_FEED_IDS.EURC),
      EUR_FX: readPythWithDefault(env, "PYTH_FEED_ID_EUR_FX", DEFAULT_PYTH_FEED_IDS.EUR_FX),
      BTC: readPythWithDefault(env, "PYTH_FEED_ID_BTC", DEFAULT_PYTH_FEED_IDS.BTC),
      ETH: readPythWithDefault(env, "PYTH_FEED_ID_ETH", DEFAULT_PYTH_FEED_IDS.ETH),
    },
    tripbarContracts: {
      oracleId: readOptionalContractId(env, "NEXT_PUBLIC_TRIPBAR_ORACLE_ID"),
      chaosFeedId: readOptionalContractId(env, "NEXT_PUBLIC_TRIPBAR_CHAOS_FEED_ID"),
      blendProbeId: readOptionalContractId(env, "NEXT_PUBLIC_TRIPBAR_BLEND_PROBE_ID"),
    },
  };
}

/**
 * Loads Upstash Redis configuration for SWR cache, rate limiting, and channel leases.
 * Returns `null` when both URL and token are unset so local `pnpm demo` runs Redis-free.
 */
export function loadRedisConfig(env: EnvRecord = process.env): RedisConfig | null {
  const restUrl =
    trimmedOrNull(env, "UPSTASH_REDIS_REST_URL") ?? trimmedOrNull(env, "KV_REST_API_URL");
  const restToken =
    trimmedOrNull(env, "UPSTASH_REDIS_REST_TOKEN") ?? trimmedOrNull(env, "KV_REST_API_TOKEN");

  if (restUrl === null && restToken === null) {
    return null;
  }

  const missing: string[] = [];
  if (restUrl === null) missing.push("UPSTASH_REDIS_REST_URL");
  if (restToken === null) missing.push("UPSTASH_REDIS_REST_TOKEN");
  if (missing.length > 0) {
    throw new MissingEnvError(missing, "Upstash Redis");
  }

  const rawRateLimit = trimmedOrNull(env, "REPLAY_RATE_LIMIT_PER_MIN");
  let replayRateLimitPerMin = DEFAULT_REPLAY_RATE_LIMIT_PER_MIN;
  if (rawRateLimit !== null) {
    const parsed = Number(rawRateLimit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 120) {
      throw new InvalidConfigError(
        "REPLAY_RATE_LIMIT_PER_MIN",
        "must be an integer between 1 and 120",
      );
    }
    replayRateLimitPerMin = parsed;
  }

  return {
    // Both non-null verified above.
    restUrl: validateUrl("UPSTASH_REDIS_REST_URL", restUrl ?? ""),
    restToken: restToken ?? "",
    replayRateLimitPerMin,
  };
}

/**
 * Loads server-side Testnet sandbox relayer credentials (OZ Channels or 3-account channel pool).
 * Explicitly omits `ORACLE_ADMIN_SECRET_KEY` so web routes can never touch admin contract controls.
 */
export function loadRelayerConfig(env: EnvRecord = process.env): RelayerConfig {
  const ozChannelsApiKey = trimmedOrNull(env, "OZ_CHANNELS_API_KEY");
  const rawRelayerKeys = trimmedOrNull(env, "RELAYER_SECRET_KEYS");
  const chaosAdminRaw = trimmedOrNull(env, "CHAOS_ADMIN_SECRET_KEY");
  const sandboxGuardianRaw = trimmedOrNull(env, "SANDBOX_GUARDIAN_SECRET_KEY");

  const missing: string[] = [];
  if (ozChannelsApiKey === null && rawRelayerKeys === null) {
    missing.push("OZ_CHANNELS_API_KEY or RELAYER_SECRET_KEYS");
  }
  if (chaosAdminRaw === null) {
    missing.push("CHAOS_ADMIN_SECRET_KEY");
  }
  if (sandboxGuardianRaw === null) {
    missing.push("SANDBOX_GUARDIAN_SECRET_KEY");
  }
  if (missing.length > 0) {
    throw new MissingEnvError(missing, "Testnet relayer");
  }

  const relayerSecretKeys =
    rawRelayerKeys === null
      ? []
      : rawRelayerKeys
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
          .map((seed, idx) => validateSecretSeed(`RELAYER_SECRET_KEYS[${idx}]`, seed));

  if (ozChannelsApiKey === null && relayerSecretKeys.length === 0) {
    throw new MissingEnvError(["OZ_CHANNELS_API_KEY or RELAYER_SECRET_KEYS"], "Testnet relayer");
  }

  return {
    ozChannelsApiKey,
    ozChannelsUrl: readUrlWithDefault(env, "OZ_CHANNELS_URL", DEFAULT_OZ_CHANNELS_URL),
    relayerSecretKeys,
    chaosAdminSecretKey: validateSecretSeed("CHAOS_ADMIN_SECRET_KEY", chaosAdminRaw ?? ""),
    sandboxGuardianSecretKey: validateSecretSeed(
      "SANDBOX_GUARDIAN_SECRET_KEY",
      sandboxGuardianRaw ?? "",
    ),
  };
}

/**
 * Offline-only deployer configuration used strictly by local bootstrap scripts.
 */
export function loadOfflineDeployerConfig(env: EnvRecord = process.env): OfflineDeployerConfig {
  const oracleAdminRaw = trimmedOrNull(env, "ORACLE_ADMIN_SECRET_KEY");
  const chaosAdminRaw = trimmedOrNull(env, "CHAOS_ADMIN_SECRET_KEY");
  const sandboxGuardianRaw = trimmedOrNull(env, "SANDBOX_GUARDIAN_SECRET_KEY");

  const missing: string[] = [];
  if (oracleAdminRaw === null) missing.push("ORACLE_ADMIN_SECRET_KEY");
  if (chaosAdminRaw === null) missing.push("CHAOS_ADMIN_SECRET_KEY");
  if (sandboxGuardianRaw === null) missing.push("SANDBOX_GUARDIAN_SECRET_KEY");
  if (missing.length > 0) {
    throw new MissingEnvError(missing, "offline Testnet deployer");
  }

  return {
    oracleAdminSecretKey: validateSecretSeed("ORACLE_ADMIN_SECRET_KEY", oracleAdminRaw ?? ""),
    chaosAdminSecretKey: validateSecretSeed("CHAOS_ADMIN_SECRET_KEY", chaosAdminRaw ?? ""),
    sandboxGuardianSecretKey: validateSecretSeed(
      "SANDBOX_GUARDIAN_SECRET_KEY",
      sandboxGuardianRaw ?? "",
    ),
  };
}
