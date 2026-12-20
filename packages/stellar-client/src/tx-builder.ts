import {
  Account,
  Address,
  authorizeEntry,
  BASE_FEE,
  Contract,
  inspectAuthEntry,
  Keypair,
  Networks,
  nativeToScVal,
  Operation,
  rpc,
  StrKey,
  scValToNative,
  type Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { DEFAULT_RPC_TIMEOUT_MS, withTimeout } from "./feeds";

const BORROW_REJECT_REASONS = [
  "None",
  "InvalidInput",
  "OracleCallFailed",
  "OracleReturnedNone",
  "NonPositivePrice",
  "StalePrice",
  "FutureTimestamp",
  "InsufficientCollateral",
  "MathOverflow",
] as const;

export class InvalidTxInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidTxInputError";
  }
}

export class SimulationFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationFailedError";
  }
}

export interface SorobanSimServer {
  getAccount(address: string): Promise<Account>;
  simulateTransaction(tx: Transaction): Promise<rpc.Api.SimulateTransactionResponse>;
}

export interface BuiltSorobanTx {
  readonly transaction: Transaction;
  readonly simulation: rpc.Api.SimulateTransactionSuccessResponse;
  readonly signedAuthCount: number;
  readonly innerXdr: string;
}

export interface BorrowVerdictSummary {
  readonly approved: boolean;
  readonly rejectReason: string;
  readonly oraclePrice: string;
  readonly oracleDecimals: number;
  readonly priceTimestamp: number;
  readonly collateralUsd1e7: string;
  readonly maxBorrowUsd1e7: string;
}

export interface ProbeComparisonSummary {
  readonly unprotected: BorrowVerdictSummary;
  readonly tripbar: BorrowVerdictSummary;
  readonly spreadBps: number;
}

export function encodeOtherAsset(symbol: string): xdr.ScVal {
  const trimmed = symbol.trim();
  if (trimmed.length === 0 || trimmed.length > 12) {
    throw new InvalidTxInputError(`Invalid SEP-40 asset symbol "${symbol}"`);
  }
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(trimmed)]);
}

function assertPublicKey(label: string, value: string): void {
  if (!StrKey.isValidEd25519PublicKey(value)) {
    throw new InvalidTxInputError(`Invalid Stellar public key for ${label}`);
  }
}

function assertContractId(label: string, value: string): void {
  if (!StrKey.isValidContract(value)) {
    throw new InvalidTxInputError(`Invalid Stellar contract ID for ${label}`);
  }
}

function assertPositiveBigInt(label: string, value: bigint): void {
  if (value <= 0n) {
    throw new InvalidTxInputError(`${label} must be strictly positive (> 0)`);
  }
}

function decodeRejectReason(raw: unknown): string {
  if (typeof raw === "number" && Number.isInteger(raw)) {
    return BORROW_REJECT_REASONS[raw] ?? `Code(${String(raw)})`;
  }
  if (typeof raw === "bigint") {
    return BORROW_REJECT_REASONS[Number(raw)] ?? `Code(${raw.toString()})`;
  }
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    return raw[0];
  }
  return typeof raw === "string" ? raw : "Unknown";
}

export function parseBorrowVerdict(raw: unknown): BorrowVerdictSummary {
  const rec = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    approved: Boolean(rec.approved),
    rejectReason: decodeRejectReason(rec.reject_reason),
    oraclePrice: String(rec.oracle_price ?? "0"),
    oracleDecimals: Number(rec.oracle_decimals ?? 0),
    priceTimestamp: Number(rec.price_timestamp ?? 0),
    collateralUsd1e7: String(rec.collateral_usd_1e7 ?? "0"),
    maxBorrowUsd1e7: String(rec.max_borrow_usd_1e7 ?? "0"),
  };
}

async function simulateAndAuthorizeOperation(opts: {
  readonly server: SorobanSimServer;
  readonly channelPubkey: string;
  readonly innerSigner: Keypair;
  readonly operation: xdr.Operation;
  readonly networkPassphrase: string;
  readonly timeoutMs: number;
  readonly label: string;
}): Promise<BuiltSorobanTx> {
  const account = await withTimeout(
    opts.server.getAccount(opts.channelPubkey),
    opts.timeoutMs,
    `getAccount(${opts.label})`,
  );

  const rawTx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: opts.networkPassphrase,
  })
    .addOperation(opts.operation)
    .setTimeout(30)
    .build();

  const sim = await withTimeout(
    opts.server.simulateTransaction(rawTx),
    opts.timeoutMs,
    `simulateTransaction(${opts.label})`,
  );

  if (rpc.Api.isSimulationError(sim)) {
    throw new SimulationFailedError(`Simulation failed for ${opts.label}: ${sim.error}`);
  }
  if (rpc.Api.isSimulationRestore(sim)) {
    throw new SimulationFailedError(`Simulation requires footprint restoration for ${opts.label}`);
  }
  if (!rpc.Api.isSimulationSuccess(sim)) {
    throw new SimulationFailedError(`Unexpected simulation response for ${opts.label}`);
  }

  const validUntilLedgerSeq = sim.latestLedger + 100;
  const authEntries = sim.result?.auth ?? [];
  const innerPub = opts.innerSigner.publicKey();
  let signedAuthCount = 0;

  const signedAuth = await Promise.all(
    authEntries.map(async (entry) => {
      const info = inspectAuthEntry(entry);
      if (info.credentialType === "sourceAccount" || info.signed || info.address === null) {
        return entry;
      }
      if (info.address !== innerPub) {
        throw new SimulationFailedError(
          `Simulation requires auth from ${info.address}, which does not match inner signer ${innerPub}`,
        );
      }
      signedAuthCount += 1;
      return authorizeEntry(entry, opts.innerSigner, validUntilLedgerSeq, opts.networkPassphrase);
    }),
  );

  const assembled = rpc.assembleTransaction(rawTx, sim);
  if (signedAuthCount > 0) {
    const invokeOp = rawTx.operations[0];
    if (invokeOp?.type !== "invokeHostFunction") {
      throw new SimulationFailedError("Expected invokeHostFunction operation during auth assembly");
    }
    assembled.clearOperations().addOperation(
      Operation.invokeHostFunction({
        ...(invokeOp.source !== undefined ? { source: invokeOp.source } : {}),
        func: invokeOp.func,
        auth: signedAuth,
      }),
    );
  }

  const transaction = assembled.build();
  const innerXdr = transaction.toXDR();

  return {
    transaction,
    simulation: sim,
    signedAuthCount,
    innerXdr,
  };
}

/**
 * Simulates and assembles a dual-signer `TripbarBlendProbe::execute_sandbox_replay` transaction:
 * outer `channelPubkey` pays fee/sequence while `callerKeypair` signs inner Soroban `authorizeEntry`.
 */
export async function buildSandboxReplayTx(opts: {
  readonly server: SorobanSimServer;
  readonly channelPubkey: string;
  readonly callerKeypair: Keypair;
  readonly blendProbeId: string;
  readonly chaosFeedId: string;
  readonly oracleId: string;
  readonly assetSymbol: string;
  readonly spikePrice1e14: bigint;
  readonly spikeTs: bigint;
  readonly collateralAmount: bigint;
  readonly borrowUsd1e7: bigint;
  readonly networkPassphrase?: string;
  readonly timeoutMs?: number;
}): Promise<BuiltSorobanTx> {
  assertPublicKey("channelPubkey", opts.channelPubkey);
  assertContractId("blendProbeId", opts.blendProbeId);
  assertContractId("chaosFeedId", opts.chaosFeedId);
  assertContractId("oracleId", opts.oracleId);
  assertPositiveBigInt("spikePrice1e14", opts.spikePrice1e14);
  assertPositiveBigInt("collateralAmount", opts.collateralAmount);
  assertPositiveBigInt("borrowUsd1e7", opts.borrowUsd1e7);
  if (opts.spikeTs < 0n) {
    throw new InvalidTxInputError("spikeTs must be non-negative");
  }

  const assetVal = encodeOtherAsset(opts.assetSymbol);
  const probe = new Contract(opts.blendProbeId);
  const operation = probe.call(
    "execute_sandbox_replay",
    Address.fromString(opts.callerKeypair.publicKey()).toScVal(),
    Address.fromString(opts.chaosFeedId).toScVal(),
    Address.fromString(opts.oracleId).toScVal(),
    assetVal,
    nativeToScVal(opts.spikePrice1e14, { type: "i128" }),
    nativeToScVal(opts.spikeTs, { type: "u64" }),
    nativeToScVal(opts.collateralAmount, { type: "i128" }),
    nativeToScVal(opts.borrowUsd1e7, { type: "i128" }),
  );

  return simulateAndAuthorizeOperation({
    server: opts.server,
    channelPubkey: opts.channelPubkey,
    innerSigner: opts.callerKeypair,
    operation,
    networkPassphrase: opts.networkPassphrase ?? Networks.TESTNET,
    timeoutMs: opts.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS,
    label: "execute_sandbox_replay",
  });
}

/**
 * Simulates and assembles a dual-signer `TripbarBlendProbe::execute_sandbox_reset` transaction
 * co-signed via `authorizeEntry` by `guardianKeypair`.
 */
export async function buildSandboxResetTx(opts: {
  readonly server: SorobanSimServer;
  readonly channelPubkey: string;
  readonly guardianKeypair: Keypair;
  readonly blendProbeId: string;
  readonly chaosFeedId: string;
  readonly oracleId: string;
  readonly assetSymbol: string;
  readonly healPrice1e14: bigint;
  readonly healTs: bigint;
  readonly networkPassphrase?: string;
  readonly timeoutMs?: number;
}): Promise<BuiltSorobanTx> {
  assertPublicKey("channelPubkey", opts.channelPubkey);
  assertContractId("blendProbeId", opts.blendProbeId);
  assertContractId("chaosFeedId", opts.chaosFeedId);
  assertContractId("oracleId", opts.oracleId);
  assertPositiveBigInt("healPrice1e14", opts.healPrice1e14);
  if (opts.healTs < 0n) {
    throw new InvalidTxInputError("healTs must be non-negative");
  }

  const assetVal = encodeOtherAsset(opts.assetSymbol);
  const probe = new Contract(opts.blendProbeId);
  const operation = probe.call(
    "execute_sandbox_reset",
    Address.fromString(opts.guardianKeypair.publicKey()).toScVal(),
    Address.fromString(opts.chaosFeedId).toScVal(),
    Address.fromString(opts.oracleId).toScVal(),
    assetVal,
    nativeToScVal(opts.healPrice1e14, { type: "i128" }),
    nativeToScVal(opts.healTs, { type: "u64" }),
  );

  return simulateAndAuthorizeOperation({
    server: opts.server,
    channelPubkey: opts.channelPubkey,
    innerSigner: opts.guardianKeypair,
    operation,
    networkPassphrase: opts.networkPassphrase ?? Networks.TESTNET,
    timeoutMs: opts.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS,
    label: "execute_sandbox_reset",
  });
}

/**
 * Runs a read-only `TripbarBlendProbe::probe_comparison` simulation on Testnet.
 */
export async function simulateProbeComparison(opts: {
  readonly rpcUrl: string;
  readonly blendProbeId: string;
  readonly unprotectedOracleId: string;
  readonly tripbarOracleId: string;
  readonly assetSymbol: string;
  readonly collateralAmount: bigint;
  readonly borrowUsd1e7: bigint;
  readonly networkPassphrase?: string;
  readonly timeoutMs?: number;
}): Promise<ProbeComparisonSummary> {
  assertContractId("blendProbeId", opts.blendProbeId);
  assertContractId("unprotectedOracleId", opts.unprotectedOracleId);
  assertContractId("tripbarOracleId", opts.tripbarOracleId);
  assertPositiveBigInt("collateralAmount", opts.collateralAmount);
  assertPositiveBigInt("borrowUsd1e7", opts.borrowUsd1e7);

  const timeoutMs = opts.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const networkPassphrase = opts.networkPassphrase ?? Networks.TESTNET;
  const server = new rpc.Server(opts.rpcUrl, {
    allowHttp: opts.rpcUrl.startsWith("http://"),
  });
  const simAccount = new Account(Keypair.random().publicKey(), "0");

  const probe = new Contract(opts.blendProbeId);
  const tx = new TransactionBuilder(simAccount, {
    fee: "100",
    networkPassphrase,
  })
    .addOperation(
      probe.call(
        "probe_comparison",
        Address.fromString(opts.unprotectedOracleId).toScVal(),
        Address.fromString(opts.tripbarOracleId).toScVal(),
        encodeOtherAsset(opts.assetSymbol),
        nativeToScVal(opts.collateralAmount, { type: "i128" }),
        nativeToScVal(opts.borrowUsd1e7, { type: "i128" }),
      ),
    )
    .setTimeout(30)
    .build();

  const sim = await withTimeout(
    server.simulateTransaction(tx),
    timeoutMs,
    "simulateProbeComparison",
  );
  if (rpc.Api.isSimulationError(sim) || !sim.result) {
    throw new SimulationFailedError(
      `probe_comparison simulation failed: ${rpc.Api.isSimulationError(sim) ? sim.error : "missing result"}`,
    );
  }

  const decoded = scValToNative(sim.result.retval);
  const rec = (decoded && typeof decoded === "object" ? decoded : {}) as Record<string, unknown>;
  return {
    unprotected: parseBorrowVerdict(rec.unprotected),
    tripbar: parseBorrowVerdict(rec.tripbar),
    spreadBps: Number(rec.spread_bps ?? 0),
  };
}

/**
 * Builds and simulates a permissionless `TripbarOracle::record_checkpoint(Asset::Other(symbol))`
 * transaction that commits a safe checkpoint (or trips the breaker) and auto-extends Soroban TTLs.
 */
export async function buildPermissionlessCheckpointTx(opts: {
  readonly server: SorobanSimServer;
  readonly channelPubkey: string;
  readonly oracleId: string;
  readonly assetSymbol: string;
  readonly networkPassphrase?: string;
  readonly timeoutMs?: number;
}): Promise<BuiltSorobanTx> {
  assertPublicKey("channelPubkey", opts.channelPubkey);
  assertContractId("oracleId", opts.oracleId);

  const timeoutMs = opts.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const networkPassphrase = opts.networkPassphrase ?? Networks.TESTNET;
  const account = await withTimeout(
    opts.server.getAccount(opts.channelPubkey),
    timeoutMs,
    "getAccount(record_checkpoint)",
  );

  const oracle = new Contract(opts.oracleId);
  const rawTx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase,
  })
    .addOperation(oracle.call("record_checkpoint", encodeOtherAsset(opts.assetSymbol)))
    .setTimeout(30)
    .build();

  const sim = await withTimeout(
    opts.server.simulateTransaction(rawTx),
    timeoutMs,
    `simulateTransaction(record_checkpoint:${opts.assetSymbol})`,
  );

  if (rpc.Api.isSimulationError(sim)) {
    throw new SimulationFailedError(
      `Simulation failed for record_checkpoint(${opts.assetSymbol}): ${sim.error}`,
    );
  }
  if (rpc.Api.isSimulationRestore(sim)) {
    throw new SimulationFailedError(
      `record_checkpoint(${opts.assetSymbol}) requires footprint restoration`,
    );
  }
  if (!rpc.Api.isSimulationSuccess(sim)) {
    throw new SimulationFailedError(
      `Unexpected simulation response for record_checkpoint(${opts.assetSymbol})`,
    );
  }

  const transaction = rpc.assembleTransaction(rawTx, sim).build();
  return {
    transaction,
    simulation: sim,
    signedAuthCount: 0,
    innerXdr: transaction.toXDR(),
  };
}
