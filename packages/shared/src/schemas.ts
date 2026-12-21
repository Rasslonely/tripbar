import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";

export const StellarContractIdSchema = z
  .string()
  .refine((val) => StrKey.isValidContract(val) && !StrKey.isValidEd25519SecretSeed(val), {
    message: "Expected valid Stellar contract ID (C...)",
  });

export const StellarPublicKeySchema = z
  .string()
  .refine((val) => StrKey.isValidEd25519PublicKey(val) && !StrKey.isValidEd25519SecretSeed(val), {
    message: "Expected valid Stellar public key (G...)",
  });

export const TxHashSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/, "Expected 64-character hex Stellar transaction hash");

export const BigIntStringSchema = z
  .string()
  .regex(/^-?\d+$/, "Expected base-10 integer string representation");

export const FailModeSchema = z.enum(["HaltReturnNone", "ClampToLastSafeTWAP"]);

export const TripReasonSchema = z.enum([
  "None",
  "InsufficientQuorum",
  "StaleOrFutureFeed",
  "CrossSourceSpread",
  "VelocityJump",
  "ManualGuardianHalt",
]);

export const FeedStatusSchema = z.enum(["LIVE", "DEGRADED", "UNCONFIGURED"]);

export const IssuerFlagsSchema = z.object({
  authRequired: z.boolean(),
  authRevocable: z.boolean(),
  authClawbackEnabled: z.boolean(),
});

export const AssetRiskReportSchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1).max(12),
  issuer: z.string().min(1).nullable(),
  isSandboxOnly: z.boolean(),
  reflectorPrice1e14: BigIntStringSchema.nullable(),
  pythPrice1e14: BigIntStringSchema.nullable(),
  redstonePrice1e14: BigIntStringSchema.nullable(),
  chaosPrice1e14: BigIntStringSchema.nullable(),
  reflectorUsd: z.number().finite().nonnegative().nullable(),
  pythUsd: z.number().finite().nonnegative().nullable(),
  redstoneUsd: z.number().finite().nonnegative().nullable().optional(),
  spreadBps: z.number().int().nonnegative().nullable(),
  sdexTwoPercentDepthUsd: z.number().finite().nonnegative().nullable(),
  issuerFlags: IssuerFlagsSchema,
  oracleTtlLedgers: z.number().int().nonnegative().nullable(),
  circuitTripped: z.boolean(),
  tripReason: TripReasonSchema,
  failMode: FailModeSchema,
  feedStatus: FeedStatusSchema,
  primarySourceLabel: z.string().min(1).optional(),
  secondaryReflectorUsd: z.number().finite().nonnegative().nullable().optional(),
  secondarySourceLabel: z.string().min(1).nullable().optional(),
  marketSpotUsd: z.number().finite().positive().nullable().optional(),
  marketSpotSourceLabel: z.string().min(1).nullable().optional(),
  onChainProtected: z.boolean().optional(),
});

export const BootstrapTxRecordSchema = z.object({
  step: z.string().min(1),
  txHash: TxHashSchema,
  explorerUrl: z
    .string()
    .url()
    .refine((val) => val.startsWith("https://stellar.expert/explorer/testnet/tx/"), {
      message: "explorerUrl must point to stellar.expert testnet tx explorer",
    }),
});

export const TelemetryResponseSchema = z.object({
  generatedAt: z.string().datetime(),
  snapshotHash: TxHashSchema,
  cacheStatus: z.enum(["HIT", "MISS", "STALE"]),
  degraded: z.boolean(),
  latestTestnetLedger: z.number().int().nonnegative(),
  assets: z.array(AssetRiskReportSchema).min(1),
  bootstrapProofs: z.array(BootstrapTxRecordSchema),
});

export const ReplayScenarioSchema = z.enum(["YIELD_BLOX_100X", "STALE_FEED", "RESET"]);

export const ReplayRequestSchema = z.object({
  scenario: ReplayScenarioSchema,
  assetId: z.string().min(1).max(80),
  idempotencyKey: z.string().min(8).max(128),
});

export const ReplayProofResultSchema = z.object({
  scenario: ReplayScenarioSchema,
  assetId: z.string().min(1),
  txHash: TxHashSchema,
  explorerUrl: z
    .string()
    .url()
    .refine((val) => val.startsWith("https://stellar.expert/explorer/testnet/tx/"), {
      message: "explorerUrl must point to stellar.expert testnet tx explorer",
    }),
  observedSpreadBps: z.number().int().nonnegative(),
  circuitTripped: z.boolean(),
  unprotectedBorrowOutcome: z.string().min(1),
  tripbarBorrowOutcome: z.string().min(1),
  ttlLedgersAfter: z.number().int().nonnegative(),
  executedAt: z.string().datetime(),
});

export const DeploymentsSchema = z.object({
  network: z.literal("testnet"),
  networkPassphrase: z.literal("Test SDF Network ; September 2015"),
  protocolVersion: z.number().int().min(30),
  deployedAt: z.string().datetime(),
  contracts: z.object({
    tripbarOracle: StellarContractIdSchema,
    tripbarChaosFeed: StellarContractIdSchema,
    tripbarBlendProbe: StellarContractIdSchema,
    reflectorExternal: StellarContractIdSchema,
    reflectorFx: StellarContractIdSchema,
    reflectorSdexMirror: StellarContractIdSchema,
  }),
  bootstrapTransactions: z.array(BootstrapTxRecordSchema),
});

export type FailMode = z.infer<typeof FailModeSchema>;
export type TripReason = z.infer<typeof TripReasonSchema>;
export type FeedStatus = z.infer<typeof FeedStatusSchema>;
export type IssuerFlags = z.infer<typeof IssuerFlagsSchema>;
export type AssetRiskReport = z.infer<typeof AssetRiskReportSchema>;
export type BootstrapTxRecord = z.infer<typeof BootstrapTxRecordSchema>;
export type TelemetryResponse = z.infer<typeof TelemetryResponseSchema>;
export type ReplayScenario = z.infer<typeof ReplayScenarioSchema>;
export type ReplayRequest = z.infer<typeof ReplayRequestSchema>;
export type ReplayProofResult = z.infer<typeof ReplayProofResultSchema>;
export type DeploymentsManifest = z.infer<typeof DeploymentsSchema>;

/**
 * Reads and validates `deployments/testnet.json` from disk.
 * Checks cwd and monorepo root fallback (`../../deployments/testnet.json`) when path is omitted.
 * Returns `null` when the manifest file does not yet exist; throws on malformed JSON/schema.
 */
export function readDeploymentsManifest(manifestPath?: string): DeploymentsManifest | null {
  const candidates = manifestPath
    ? [manifestPath]
    : [
        resolve(process.cwd(), "deployments/testnet.json"),
        resolve(process.cwd(), "../../deployments/testnet.json"),
      ];
  const resolved = candidates.find((candidate) => existsSync(candidate));
  if (!resolved) {
    return null;
  }
  const raw = readFileSync(resolved, "utf8");
  const parsed: unknown = JSON.parse(raw);
  return DeploymentsSchema.parse(parsed);
}
