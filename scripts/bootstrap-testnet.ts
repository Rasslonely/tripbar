import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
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
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import {
  loadOfflineDeployerConfig,
  loadPublicConfig,
  MissingEnvError,
} from "@tripbar/shared/config";
import {
  type BootstrapTxRecord,
  type DeploymentsManifest,
  DeploymentsSchema,
} from "@tripbar/shared/schemas";
import { checkWasmSizes } from "./check-wasm-sizes.js";
import { probeReflectorFeed, withTimeout } from "./probe-live-feeds.js";

const SECRET_SEED_REGEX = /\bS[A-Z2-7]{55}\b/;
const DEFAULT_FRIENDBOT_URL = "https://friendbot.stellar.org";
const DEFAULT_HTTP_TIMEOUT_MS = 4_500;
const DEFAULT_FRIENDBOT_TIMEOUT_MS = 12_000;

interface PartialDeployments {
  network: "testnet";
  networkPassphrase: "Test SDF Network ; September 2015";
  protocolVersion: number;
  deployedAt: string;
  contracts: {
    tripbarOracle?: string;
    tripbarChaosFeed?: string;
    tripbarBlendProbe?: string;
    reflectorExternal: string;
    reflectorFx: string;
    reflectorSdexMirror: string;
  };
  bootstrapTransactions: BootstrapTxRecord[];
}

export interface PolicyInput {
  readonly feeds: ReadonlyArray<{ readonly contractId: string; readonly symbol: string }>;
  readonly minQuorum: number;
  readonly maxStalenessSecs: bigint;
  readonly maxClampAgeSecs: bigint;
  readonly maxDeviationBps: number;
  readonly maxStepBps: number;
  readonly failMode: 0 | 1;
  readonly enabled: boolean;
}

export function buildExplorerUrl(txHash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}

export function encodeAssetOther(symbol: string): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);
}

export function encodeFeedSource(contractId: string, symbol: string): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("contract"),
      val: Address.fromString(contractId).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("feed_asset"),
      val: encodeAssetOther(symbol),
    }),
  ]);
}

export function encodeAssetPolicy(policy: PolicyInput): xdr.ScVal {
  // Map keys must be strictly sorted lexicographically for Soroban struct decoding.
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("enabled"),
      val: xdr.ScVal.scvBool(policy.enabled),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("fail_mode"),
      val: xdr.ScVal.scvU32(policy.failMode),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("feeds"),
      val: xdr.ScVal.scvVec(
        policy.feeds.map((feed) => encodeFeedSource(feed.contractId, feed.symbol)),
      ),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_clamp_age_secs"),
      val: nativeToScVal(policy.maxClampAgeSecs, { type: "u64" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_deviation_bps"),
      val: nativeToScVal(policy.maxDeviationBps, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_staleness_secs"),
      val: nativeToScVal(policy.maxStalenessSecs, { type: "u64" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_step_bps"),
      val: nativeToScVal(policy.maxStepBps, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("min_quorum"),
      val: nativeToScVal(policy.minQuorum, { type: "u32" }),
    }),
  ]);
}

function parseEnvContent(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const normalized = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = normalized.indexOf("=");
    if (eqIdx <= 0) {
      continue;
    }
    const key = normalized.slice(0, eqIdx).trim();
    let val = normalized.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key.length > 0) {
      map.set(key, val);
    }
  }
  return map;
}

/**
 * Loads `.env.local` and `.env` into `targetEnv` without overwriting already-set values.
 */
export function loadLocalEnvFiles(
  cwd: string = process.cwd(),
  targetEnv: Record<string, string | undefined> = process.env,
): void {
  // .env.local takes priority over .env while real process.env overrides both.
  for (const filename of [".env.local", ".env"]) {
    const filePath = resolve(cwd, filename);
    if (!existsSync(filePath)) {
      continue;
    }
    const parsed = parseEnvContent(readFileSync(filePath, "utf8"));
    for (const [key, value] of parsed.entries()) {
      const current = targetEnv[key];
      if (current === undefined || current.trim().length === 0) {
        targetEnv[key] = value;
      }
    }
  }
}

function upsertEnvLocalEntries(
  envFilePath: string,
  updates: Readonly<Record<string, string>>,
): void {
  const existingLines = existsSync(envFilePath)
    ? readFileSync(envFilePath, "utf8").split(/\r?\n/)
    : ["# Tripbar auto-generated Testnet sandbox & deployer keys (gitignored)"];

  const remaining = new Map(Object.entries(updates));
  const nextLines = existingLines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      return line;
    }
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) {
      return line;
    }
    const key = trimmed.slice(0, eqIdx).trim();
    const nextVal = remaining.get(key);
    if (nextVal !== undefined) {
      remaining.delete(key);
      return `${key}=${nextVal}`;
    }
    return line;
  });

  for (const [key, value] of remaining.entries()) {
    nextLines.push(`${key}=${value}`);
  }

  const output = `${nextLines.filter((l, i, arr) => !(i === arr.length - 1 && l === "")).join("\n")}\n`;
  writeFileSync(envFilePath, output, { encoding: "utf8", mode: 0o600 });
  if (process.platform !== "win32") {
    chmodSync(envFilePath, 0o600);
  }
}

/**
 * Ensures Testnet signer secrets exist in `targetEnv` / `.env.local`.
 * Never generates replacement keys when `deployments/testnet.json` already exists.
 */
export function ensureTestnetEnvKeys(opts?: {
  readonly cwd?: string;
  readonly manifestPath?: string;
  readonly env?: Record<string, string | undefined>;
}): { readonly generatedKeys: readonly string[]; readonly envFilePath: string } {
  const cwd = opts?.cwd ?? process.cwd();
  const targetEnv = opts?.env ?? process.env;
  const manifestPath = opts?.manifestPath ?? resolve(cwd, "deployments/testnet.json");
  const envFilePath = resolve(cwd, ".env.local");

  loadLocalEnvFiles(cwd, targetEnv);

  const missingAdminKeys = (
    ["ORACLE_ADMIN_SECRET_KEY", "CHAOS_ADMIN_SECRET_KEY", "SANDBOX_GUARDIAN_SECRET_KEY"] as const
  ).filter((key) => !targetEnv[key] || targetEnv[key]?.trim().length === 0);

  const missingRelayer =
    !targetEnv.RELAYER_SECRET_KEYS || targetEnv.RELAYER_SECRET_KEYS.trim().length === 0;

  if (missingAdminKeys.length > 0 && existsSync(manifestPath)) {
    throw new MissingEnvError(
      missingAdminKeys,
      "existing deployments/testnet.json requires matching Testnet signer keys in .env.local",
    );
  }

  const updates: Record<string, string> = {};
  const generatedKeys: string[] = [];

  for (const key of missingAdminKeys) {
    const secret = Keypair.random().secret();
    targetEnv[key] = secret;
    updates[key] = secret;
    generatedKeys.push(key);
  }

  if (missingRelayer) {
    const pool = [
      Keypair.random().secret(),
      Keypair.random().secret(),
      Keypair.random().secret(),
    ].join(",");
    targetEnv.RELAYER_SECRET_KEYS = pool;
    updates.RELAYER_SECRET_KEYS = pool;
    generatedKeys.push("RELAYER_SECRET_KEYS");
  }

  if (generatedKeys.length > 0) {
    upsertEnvLocalEntries(envFilePath, updates);
  }

  loadOfflineDeployerConfig(targetEnv);
  return { generatedKeys, envFilePath };
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function fetchNativeBalanceXlm(
  publicKey: string,
  horizonUrl: string,
  fetchFn: typeof fetch,
): Promise<number | null> {
  const url = `${horizonUrl.replace(/\/+$/, "")}/accounts/${encodeURIComponent(publicKey)}`;
  const res = await fetchFn(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(DEFAULT_HTTP_TIMEOUT_MS),
  });
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`Horizon account check failed with HTTP ${String(res.status)}`);
  }
  const data = (await res.json()) as {
    balances?: Array<{ asset_type?: string; balance?: string }>;
  };
  const native = data.balances?.find((b) => b.asset_type === "native");
  const parsed = native?.balance ? Number(native.balance) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseRetryAfterMs(headerVal: string | null, fallbackMs: number): number {
  if (!headerVal) {
    return fallbackMs;
  }
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(15_000, Math.round(secs * 1000));
  }
  return fallbackMs;
}

/**
 * Checks Horizon Testnet balance before calling Friendbot and applies bounded exponential backoff on HTTP 429/5xx.
 */
export async function ensureFundedAccount(opts: {
  readonly publicKey: string;
  readonly horizonUrl: string;
  readonly friendbotUrl?: string;
  readonly minBalanceXlm?: number;
  readonly maxRetries?: number;
  readonly baseDelayMs?: number;
  readonly fetchFn?: typeof fetch;
  readonly sleepFn?: (ms: number) => Promise<void>;
}): Promise<{
  readonly publicKey: string;
  readonly funded: boolean;
  readonly skipped: boolean;
  readonly attempts: number;
  readonly balanceXlm: number;
}> {
  const fetchFn = opts.fetchFn ?? fetch;
  const sleepFn = opts.sleepFn ?? defaultSleep;
  const friendbotUrl = (opts.friendbotUrl ?? DEFAULT_FRIENDBOT_URL).replace(/\/+$/, "");
  const minBalanceXlm = opts.minBalanceXlm ?? 10;
  const maxRetries = opts.maxRetries ?? 5;
  const baseDelayMs = opts.baseDelayMs ?? 1_000;

  const existingBalance = await fetchNativeBalanceXlm(opts.publicKey, opts.horizonUrl, fetchFn);
  if (existingBalance !== null && existingBalance >= minBalanceXlm) {
    return {
      publicKey: opts.publicKey,
      funded: true,
      skipped: true,
      attempts: 0,
      balanceXlm: existingBalance,
    };
  }

  let attempts = 0;
  let lastError = "unknown Friendbot failure";
  while (attempts <= maxRetries) {
    attempts += 1;
    const url = `${friendbotUrl}/?addr=${encodeURIComponent(opts.publicKey)}`;
    const res = await fetchFn(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(DEFAULT_FRIENDBOT_TIMEOUT_MS),
    });

    if (res.ok) {
      const updated = await fetchNativeBalanceXlm(opts.publicKey, opts.horizonUrl, fetchFn);
      return {
        publicKey: opts.publicKey,
        funded: true,
        skipped: false,
        attempts,
        balanceXlm: updated ?? 10_000,
      };
    }

    if (res.status === 400) {
      const text = await res.text();
      if (text.includes("createAccountAlreadyExist")) {
        const updated = await fetchNativeBalanceXlm(opts.publicKey, opts.horizonUrl, fetchFn);
        if (updated !== null && updated > 0) {
          return {
            publicKey: opts.publicKey,
            funded: true,
            skipped: false,
            attempts,
            balanceXlm: updated,
          };
        }
      }
      throw new Error(`Friendbot rejected ${opts.publicKey} with HTTP 400: ${text.slice(0, 200)}`);
    }

    if (res.status === 429 || res.status >= 500) {
      lastError = `Friendbot HTTP ${String(res.status)}`;
      if (attempts > maxRetries) {
        break;
      }
      const fallbackDelay = Math.min(15_000, baseDelayMs * 2 ** (attempts - 1));
      const delayMs = parseRetryAfterMs(res.headers.get("retry-after"), fallbackDelay);
      await sleepFn(delayMs);
      continue;
    }

    throw new Error(`Friendbot failed with unexpected HTTP ${String(res.status)}`);
  }

  throw new Error(`Friendbot exhausted retries for ${opts.publicKey}: ${lastError}`);
}

/**
 * Atomically persists a deployment manifest (partial or complete) and guarantees zero `S...` seeds.
 */
export function writeManifestAtomic(
  manifestPath: string,
  data: DeploymentsManifest | PartialDeployments,
): void {
  const serialized = `${JSON.stringify(data, null, 2)}\n`;
  if (SECRET_SEED_REGEX.test(serialized)) {
    throw new Error("Refusing to write deployments manifest containing a Stellar secret seed");
  }
  const dir = dirname(manifestPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${manifestPath}.tmp.${String(process.pid)}`;
  writeFileSync(tmpPath, serialized, "utf8");
  renameSync(tmpPath, manifestPath);
}

/**
 * Executes a read-only Soroban contract call via `simulateTransaction` and decodes `scValToNative`.
 */
export async function simulateReadOnly(opts: {
  readonly rpcUrl: string;
  readonly contractId: string;
  readonly method: string;
  readonly args?: readonly xdr.ScVal[];
  readonly networkPassphrase?: string;
  readonly timeoutMs?: number;
}): Promise<unknown> {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const server = new rpc.Server(opts.rpcUrl);
  const simAccount = new Account(Keypair.random().publicKey(), "0");
  const contract = new Contract(opts.contractId);
  const tx = new TransactionBuilder(simAccount, {
    fee: "100",
    networkPassphrase: opts.networkPassphrase ?? Networks.TESTNET,
  })
    .addOperation(contract.call(opts.method, ...(opts.args ?? [])))
    .setTimeout(30)
    .build();

  const sim = await withTimeout(
    server.simulateTransaction(tx),
    timeoutMs,
    `simulateReadOnly(${opts.method})`,
  );
  if (rpc.Api.isSimulationError(sim) || !sim.result) {
    throw new Error(
      `Read-only simulation failed for ${opts.method}: ${rpc.Api.isSimulationError(sim) ? sim.error : "missing result"}`,
    );
  }
  return scValToNative(sim.result.retval);
}

async function authorizeSimulationEntries(opts: {
  readonly server: rpc.Server;
  readonly entries: readonly xdr.SorobanAuthorizationEntry[];
  readonly signers: readonly Keypair[];
  readonly networkPassphrase: string;
}): Promise<{
  readonly entries: xdr.SorobanAuthorizationEntry[];
  readonly modified: boolean;
}> {
  if (opts.entries.length === 0) {
    return { entries: [], modified: false };
  }
  const signerByPub = new Map(opts.signers.map((kp) => [kp.publicKey(), kp]));
  const latest = await opts.server.getLatestLedger();
  const validUntil = latest.sequence + 100;
  let modified = false;

  const entries = await Promise.all(
    opts.entries.map(async (entry) => {
      const info = inspectAuthEntry(entry);
      if (info.credentialType === "sourceAccount" || info.signed || info.address === null) {
        return entry;
      }
      const signer = signerByPub.get(info.address);
      if (!signer) {
        throw new Error(`Missing signer keypair for required Soroban auth address ${info.address}`);
      }
      modified = true;
      return authorizeEntry(entry, signer, validUntil, opts.networkPassphrase);
    }),
  );

  return { entries, modified };
}

async function assembleAndSignSorobanTx(opts: {
  readonly server: rpc.Server;
  readonly tx: ReturnType<TransactionBuilder["build"]>;
  readonly sim: rpc.Api.SimulateTransactionSuccessResponse;
  readonly sourceKeypair: Keypair;
  readonly allSigners: readonly Keypair[];
  readonly networkPassphrase: string;
}): Promise<ReturnType<TransactionBuilder["build"]>> {
  const { entries: signedAuth, modified } = await authorizeSimulationEntries({
    server: opts.server,
    entries: opts.sim.result?.auth ?? [],
    signers: opts.allSigners,
    networkPassphrase: opts.networkPassphrase,
  });

  const assembled = rpc.assembleTransaction(opts.tx, opts.sim);
  if (modified) {
    const invokeOp = opts.tx.operations[0];
    if (invokeOp?.type !== "invokeHostFunction") {
      throw new Error("Expected invokeHostFunction operation for Soroban auth attachment");
    }
    assembled.clearOperations().addOperation(
      Operation.invokeHostFunction({
        ...(invokeOp.source !== undefined ? { source: invokeOp.source } : {}),
        func: invokeOp.func,
        auth: signedAuth,
      }),
    );
  }

  const built = assembled.build();
  built.sign(opts.sourceKeypair);
  return built;
}

/**
 * Simulates, optionally restores footprint, attaches Soroban `authorizeEntry` signatures,
 * submits, and polls a Soroban transaction until confirmed `SUCCESS`.
 */
export async function invokeAndConfirm(opts: {
  readonly server: rpc.Server;
  readonly sourceKeypair: Keypair;
  readonly operation: xdr.Operation;
  readonly extraSigners?: readonly Keypair[];
  readonly networkPassphrase?: string;
}): Promise<{
  readonly txHash: string;
  readonly explorerUrl: string;
  readonly ledger: number;
  readonly returnValue: xdr.ScVal | undefined;
}> {
  const networkPassphrase = opts.networkPassphrase ?? Networks.TESTNET;
  const allSigners = [opts.sourceKeypair, ...(opts.extraSigners ?? [])];

  for (let seqAttempt = 0; seqAttempt < 2; seqAttempt += 1) {
    const account = await opts.server.getAccount(opts.sourceKeypair.publicKey());
    const rawTx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase,
    })
      .addOperation(opts.operation)
      .setTimeout(60)
      .build();

    let txForSubmit = rawTx;
    let sim = await opts.server.simulateTransaction(rawTx);
    if (rpc.Api.isSimulationRestore(sim)) {
      const restoreAccount = await opts.server.getAccount(opts.sourceKeypair.publicKey());
      const restoreTx = new TransactionBuilder(restoreAccount, {
        fee: BASE_FEE,
        networkPassphrase,
      })
        .addOperation(Operation.restoreFootprint({}))
        .setTimeout(60)
        .build();
      const preparedRestore = await opts.server.prepareTransaction(restoreTx);
      preparedRestore.sign(opts.sourceKeypair);
      await submitAndPoll(opts.server, preparedRestore);

      const refreshedAccount = await opts.server.getAccount(opts.sourceKeypair.publicKey());
      txForSubmit = new TransactionBuilder(refreshedAccount, {
        fee: BASE_FEE,
        networkPassphrase,
      })
        .addOperation(opts.operation)
        .setTimeout(60)
        .build();
      sim = await opts.server.simulateTransaction(txForSubmit);
    }

    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Soroban simulation failed: ${sim.error}`);
    }
    if (!rpc.Api.isSimulationSuccess(sim)) {
      throw new Error("Soroban simulation did not succeed");
    }

    const built = await assembleAndSignSorobanTx({
      server: opts.server,
      tx: txForSubmit,
      sim,
      sourceKeypair: opts.sourceKeypair,
      allSigners,
      networkPassphrase,
    });

    try {
      return await submitAndPoll(opts.server, built);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (seqAttempt === 0 && (msg.includes("txBadSeq") || msg.includes("txBAD_SEQ"))) {
        continue;
      }
      throw error;
    }
  }

  throw new Error("Transaction submission failed after sequence retry");
}

async function submitAndPoll(
  server: rpc.Server,
  built: ReturnType<TransactionBuilder["build"]>,
): Promise<{
  readonly txHash: string;
  readonly explorerUrl: string;
  readonly ledger: number;
  readonly returnValue: xdr.ScVal | undefined;
}> {
  let sendRes = await server.sendTransaction(built);
  for (let retry = 0; sendRes.status === "TRY_AGAIN_LATER" && retry < 4; retry += 1) {
    await defaultSleep(2_000);
    sendRes = await server.sendTransaction(built);
  }
  if (sendRes.status === "ERROR") {
    const code = sendRes.errorResult?.result.type ?? "UNKNOWN_ERROR";
    throw new Error(`sendTransaction rejected (${code})`);
  }
  if (sendRes.status === "TRY_AGAIN_LATER") {
    throw new Error("sendTransaction remained TRY_AGAIN_LATER after retries");
  }

  const txResult = await server.pollTransaction(sendRes.hash, { attempts: 30 });
  if (txResult.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`Transaction ${sendRes.hash} ended with status ${txResult.status}`);
  }

  return {
    txHash: sendRes.hash,
    explorerUrl: buildExplorerUrl(sendRes.hash),
    ledger: txResult.ledger,
    returnValue: txResult.returnValue,
  };
}

function loadPartialManifest(
  manifestPath: string,
  publicCfg: ReturnType<typeof loadPublicConfig>,
): PartialDeployments {
  if (!existsSync(manifestPath)) {
    return {
      network: "testnet",
      networkPassphrase: "Test SDF Network ; September 2015",
      protocolVersion: 30,
      deployedAt: new Date().toISOString(),
      contracts: {
        reflectorExternal: publicCfg.reflectorTestnet.cryptoId,
        reflectorFx: publicCfg.reflectorTestnet.fxId,
        reflectorSdexMirror: publicCfg.reflectorTestnet.sdexMirrorId,
      },
      bootstrapTransactions: [],
    };
  }
  const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as Partial<PartialDeployments>;
  return {
    network: "testnet",
    networkPassphrase: "Test SDF Network ; September 2015",
    protocolVersion: raw.protocolVersion ?? 30,
    deployedAt: raw.deployedAt ?? new Date().toISOString(),
    contracts: {
      ...(raw.contracts?.tripbarOracle ? { tripbarOracle: raw.contracts.tripbarOracle } : {}),
      ...(raw.contracts?.tripbarChaosFeed
        ? { tripbarChaosFeed: raw.contracts.tripbarChaosFeed }
        : {}),
      ...(raw.contracts?.tripbarBlendProbe
        ? { tripbarBlendProbe: raw.contracts.tripbarBlendProbe }
        : {}),
      reflectorExternal: publicCfg.reflectorTestnet.cryptoId,
      reflectorFx: publicCfg.reflectorTestnet.fxId,
      reflectorSdexMirror: publicCfg.reflectorTestnet.sdexMirrorId,
    },
    bootstrapTransactions: Array.isArray(raw.bootstrapTransactions)
      ? raw.bootstrapTransactions
      : [],
  };
}

async function deployContractWasm(opts: {
  readonly server: rpc.Server;
  readonly deployer: Keypair;
  readonly wasmPath: string;
}): Promise<{
  readonly contractId: string;
  readonly txHash: string;
  readonly explorerUrl: string;
}> {
  const wasmBytes = readFileSync(opts.wasmPath);
  const wasmHash = createHash("sha256").update(wasmBytes).digest();

  await invokeAndConfirm({
    server: opts.server,
    sourceKeypair: opts.deployer,
    operation: Operation.uploadContractWasm({ wasm: wasmBytes }),
  });

  const deployResult = await invokeAndConfirm({
    server: opts.server,
    sourceKeypair: opts.deployer,
    operation: Operation.createCustomContract({
      address: Address.fromString(opts.deployer.publicKey()),
      wasmHash,
      salt: randomBytes(32),
    }),
  });

  if (!deployResult.returnValue) {
    throw new Error(`Contract deploy tx ${deployResult.txHash} returned no contract address`);
  }
  const contractId = Address.fromScVal(deployResult.returnValue).toString();
  if (!StrKey.isValidContract(contractId)) {
    throw new Error(`Invalid deployed contract ID decoded: ${contractId}`);
  }
  return {
    contractId,
    txHash: deployResult.txHash,
    explorerUrl: deployResult.explorerUrl,
  };
}

/**
 * Idempotently deploys, initializes, authorizes, and registers all 3 Tripbar Testnet contracts,
 * persisting `deployments/testnet.json` atomically after each step.
 */
export async function bootstrapTestnet(opts?: {
  readonly cwd?: string;
  readonly manifestPath?: string;
  readonly wasmDir?: string;
  readonly env?: Record<string, string | undefined>;
  readonly skipEnvProvision?: boolean;
}): Promise<{
  readonly manifest: DeploymentsManifest;
  readonly txsSubmitted: number;
  readonly skippedSteps: readonly string[];
}> {
  const cwd = opts?.cwd ?? process.cwd();
  const manifestPath = opts?.manifestPath ?? resolve(cwd, "deployments/testnet.json");
  const wasmDir = opts?.wasmDir ?? resolve(cwd, "target/wasm32v1-none/release");
  const env = opts?.env ?? process.env;

  const wasmReport = checkWasmSizes(wasmDir);
  if (!wasmReport.passed) {
    const failed = wasmReport.entries.filter((e) => !e.passed).map((e) => `${e.file}: ${e.reason}`);
    throw new Error(`WASM size gate failed prior to deploy: ${failed.join("; ")}`);
  }

  if (!opts?.skipEnvProvision) {
    ensureTestnetEnvKeys({ cwd, manifestPath, env });
  } else {
    loadLocalEnvFiles(cwd, env);
  }

  const publicCfg = loadPublicConfig(env);
  const deployerCfg = loadOfflineDeployerConfig(env);
  const oracleAdmin = Keypair.fromSecret(deployerCfg.oracleAdminSecretKey);
  const chaosAdmin = Keypair.fromSecret(deployerCfg.chaosAdminSecretKey);
  const sandboxGuardian = Keypair.fromSecret(deployerCfg.sandboxGuardianSecretKey);

  const manifest = loadPartialManifest(manifestPath, publicCfg);
  const completedSteps = new Set(manifest.bootstrapTransactions.map((tx) => tx.step));
  const skippedSteps: string[] = [];
  let txsSubmitted = 0;

  const requiredSteps = [
    "deploy_oracle",
    "init_oracle",
    "deploy_chaos_feed",
    "init_chaos_feed",
    "deploy_blend_probe",
    "authorize_probe_on_chaos",
    "authorize_guardian_on_chaos",
    "seed_chaos_baseline_eurc",
    "seed_chaos_baseline_xlm",
    "register_asset_eurc",
    "register_asset_xlm",
  ] as const;

  const allAlreadyComplete =
    Boolean(manifest.contracts.tripbarOracle) &&
    Boolean(manifest.contracts.tripbarChaosFeed) &&
    Boolean(manifest.contracts.tripbarBlendProbe) &&
    requiredSteps.every((step) => completedSteps.has(step));

  if (allAlreadyComplete) {
    return {
      manifest: DeploymentsSchema.parse(manifest),
      txsSubmitted: 0,
      skippedSteps: [...requiredSteps],
    };
  }

  // Fund all required accounts (skipping any already above 10 XLM on Horizon).
  const relayerPubs = (env.RELAYER_SECRET_KEYS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((seed) => Keypair.fromSecret(seed).publicKey());

  const accountsToFund = Array.from(
    new Set([
      oracleAdmin.publicKey(),
      chaosAdmin.publicKey(),
      sandboxGuardian.publicKey(),
      ...relayerPubs,
    ]),
  );
  for (const pub of accountsToFund) {
    await ensureFundedAccount({
      publicKey: pub,
      horizonUrl: publicCfg.urls.horizonTestnet,
      minBalanceXlm: 10,
    });
  }

  const server = new rpc.Server(publicCfg.urls.testnetRpc);
  const latestLedger = await withTimeout(server.getLatestLedger(), 10_000, "getLatestLedger");
  manifest.protocolVersion = Number(latestLedger.protocolVersion);

  const recordStep = (step: string, txHash: string, explorerUrl: string): void => {
    manifest.bootstrapTransactions.push({ step, txHash, explorerUrl });
    completedSteps.add(step);
    txsSubmitted += 1;
    writeManifestAtomic(manifestPath, manifest);
  };

  // 1. Deploy TripbarOracle
  if (!manifest.contracts.tripbarOracle || !completedSteps.has("deploy_oracle")) {
    const deployed = await deployContractWasm({
      server,
      deployer: oracleAdmin,
      wasmPath: resolve(wasmDir, "tripbar_oracle.wasm"),
    });
    manifest.contracts.tripbarOracle = deployed.contractId;
    manifest.deployedAt = new Date().toISOString();
    recordStep("deploy_oracle", deployed.txHash, deployed.explorerUrl);
  } else {
    skippedSteps.push("deploy_oracle");
  }

  const oracleId = manifest.contracts.tripbarOracle;
  if (!oracleId) {
    throw new Error("tripbarOracle contract ID missing after deploy step");
  }
  const oracleContract = new Contract(oracleId);

  // 2. Initialize TripbarOracle
  if (!completedSteps.has("init_oracle")) {
    const res = await invokeAndConfirm({
      server,
      sourceKeypair: oracleAdmin,
      operation: oracleContract.call(
        "init",
        Address.fromString(oracleAdmin.publicKey()).toScVal(),
        Address.fromString(sandboxGuardian.publicKey()).toScVal(),
        encodeAssetOther("USD"),
      ),
    });
    recordStep("init_oracle", res.txHash, res.explorerUrl);
  } else {
    skippedSteps.push("init_oracle");
  }

  // 3. Deploy TripbarChaosFeed
  if (!manifest.contracts.tripbarChaosFeed || !completedSteps.has("deploy_chaos_feed")) {
    const deployed = await deployContractWasm({
      server,
      deployer: chaosAdmin,
      wasmPath: resolve(wasmDir, "tripbar_chaos_feed.wasm"),
    });
    manifest.contracts.tripbarChaosFeed = deployed.contractId;
    recordStep("deploy_chaos_feed", deployed.txHash, deployed.explorerUrl);
  } else {
    skippedSteps.push("deploy_chaos_feed");
  }

  const chaosId = manifest.contracts.tripbarChaosFeed;
  if (!chaosId) {
    throw new Error("tripbarChaosFeed contract ID missing after deploy step");
  }
  const chaosContract = new Contract(chaosId);

  // 4. Initialize TripbarChaosFeed
  if (!completedSteps.has("init_chaos_feed")) {
    const res = await invokeAndConfirm({
      server,
      sourceKeypair: chaosAdmin,
      operation: chaosContract.call(
        "init",
        Address.fromString(chaosAdmin.publicKey()).toScVal(),
        encodeAssetOther("USD"),
      ),
    });
    recordStep("init_chaos_feed", res.txHash, res.explorerUrl);
  } else {
    skippedSteps.push("init_chaos_feed");
  }

  // 5. Deploy TripbarBlendProbe
  if (!manifest.contracts.tripbarBlendProbe || !completedSteps.has("deploy_blend_probe")) {
    const deployed = await deployContractWasm({
      server,
      deployer: oracleAdmin,
      wasmPath: resolve(wasmDir, "tripbar_blend_probe.wasm"),
    });
    manifest.contracts.tripbarBlendProbe = deployed.contractId;
    recordStep("deploy_blend_probe", deployed.txHash, deployed.explorerUrl);
  } else {
    skippedSteps.push("deploy_blend_probe");
  }

  const probeId = manifest.contracts.tripbarBlendProbe;
  if (!probeId) {
    throw new Error("tripbarBlendProbe contract ID missing after deploy step");
  }

  // 6. Authorize TripbarBlendProbe on TripbarChaosFeed
  if (!completedSteps.has("authorize_probe_on_chaos")) {
    const res = await invokeAndConfirm({
      server,
      sourceKeypair: chaosAdmin,
      operation: chaosContract.call("authorize_caller", Address.fromString(probeId).toScVal()),
    });
    recordStep("authorize_probe_on_chaos", res.txHash, res.explorerUrl);
  } else {
    skippedSteps.push("authorize_probe_on_chaos");
  }

  // 7. Authorize Sandbox Guardian on TripbarChaosFeed
  if (!completedSteps.has("authorize_guardian_on_chaos")) {
    const res = await invokeAndConfirm({
      server,
      sourceKeypair: chaosAdmin,
      operation: chaosContract.call(
        "authorize_caller",
        Address.fromString(sandboxGuardian.publicKey()).toScVal(),
      ),
    });
    recordStep("authorize_guardian_on_chaos", res.txHash, res.explorerUrl);
  } else {
    skippedSteps.push("authorize_guardian_on_chaos");
  }

  // 8. Seed initial baseline prices matching live Reflector Testnet feeds
  const needsBaselineSeed =
    !completedSteps.has("seed_chaos_baseline_eurc") ||
    !completedSteps.has("seed_chaos_baseline_xlm");

  if (needsBaselineSeed) {
    const [eurProbe, xlmProbe, freshLedger] = await Promise.all([
      probeReflectorFeed({
        rpcUrl: publicCfg.urls.testnetRpc,
        contractId: publicCfg.reflectorTestnet.fxId,
        symbol: "EUR",
      }),
      probeReflectorFeed({
        rpcUrl: publicCfg.urls.testnetRpc,
        contractId: publicCfg.reflectorTestnet.cryptoId,
        symbol: "XLM",
      }),
      withTimeout(server.getLatestLedger(), 10_000, "getLatestLedger(baseline)"),
    ]);

    if (!eurProbe.ok) {
      throw new Error(
        `Live Reflector FX EUR probe failed before baseline seed: ${eurProbe.reason}`,
      );
    }
    if (!xlmProbe.ok) {
      throw new Error(
        `Live Reflector Crypto XLM probe failed before baseline seed: ${xlmProbe.reason}`,
      );
    }

    const ledgerTs = BigInt(freshLedger.closeTime ?? Math.floor(Date.now() / 1000));

    if (!completedSteps.has("seed_chaos_baseline_eurc")) {
      const res = await invokeAndConfirm({
        server,
        sourceKeypair: chaosAdmin,
        operation: chaosContract.call(
          "set_sandbox_price",
          Address.fromString(chaosAdmin.publicKey()).toScVal(),
          encodeAssetOther("EURC"),
          nativeToScVal(BigInt(eurProbe.price1e14), { type: "i128" }),
          nativeToScVal(ledgerTs, { type: "u64" }),
        ),
      });
      recordStep("seed_chaos_baseline_eurc", res.txHash, res.explorerUrl);
    } else {
      skippedSteps.push("seed_chaos_baseline_eurc");
    }

    if (!completedSteps.has("seed_chaos_baseline_xlm")) {
      const res = await invokeAndConfirm({
        server,
        sourceKeypair: chaosAdmin,
        operation: chaosContract.call(
          "set_sandbox_price",
          Address.fromString(chaosAdmin.publicKey()).toScVal(),
          encodeAssetOther("XLM"),
          nativeToScVal(BigInt(xlmProbe.price1e14), { type: "i128" }),
          nativeToScVal(ledgerTs, { type: "u64" }),
        ),
      });
      recordStep("seed_chaos_baseline_xlm", res.txHash, res.explorerUrl);
    } else {
      skippedSteps.push("seed_chaos_baseline_xlm");
    }
  } else {
    skippedSteps.push("seed_chaos_baseline_eurc", "seed_chaos_baseline_xlm");
  }

  // 9. Register EURC on TripbarOracle (Reflector FX Other("EUR") + TripbarChaosFeed Other("EURC"))
  if (!completedSteps.has("register_asset_eurc")) {
    const eurcPolicy = encodeAssetPolicy({
      feeds: [
        { contractId: publicCfg.reflectorTestnet.fxId, symbol: "EUR" },
        { contractId: chaosId, symbol: "EURC" },
      ],
      minQuorum: 2,
      maxStalenessSecs: 900n,
      maxClampAgeSecs: 3600n,
      maxDeviationBps: 250,
      maxStepBps: 500,
      failMode: 0,
      enabled: true,
    });
    const res = await invokeAndConfirm({
      server,
      sourceKeypair: oracleAdmin,
      operation: oracleContract.call("register_asset", encodeAssetOther("EURC"), eurcPolicy),
    });
    recordStep("register_asset_eurc", res.txHash, res.explorerUrl);
  } else {
    skippedSteps.push("register_asset_eurc");
  }

  // 10. Register XLM on TripbarOracle (Reflector Crypto Other("XLM") + TripbarChaosFeed Other("XLM"))
  if (!completedSteps.has("register_asset_xlm")) {
    const xlmPolicy = encodeAssetPolicy({
      feeds: [
        { contractId: publicCfg.reflectorTestnet.cryptoId, symbol: "XLM" },
        { contractId: chaosId, symbol: "XLM" },
      ],
      minQuorum: 2,
      maxStalenessSecs: 900n,
      maxClampAgeSecs: 3600n,
      maxDeviationBps: 250,
      maxStepBps: 500,
      failMode: 0,
      enabled: true,
    });
    const res = await invokeAndConfirm({
      server,
      sourceKeypair: oracleAdmin,
      operation: oracleContract.call("register_asset", encodeAssetOther("XLM"), xlmPolicy),
    });
    recordStep("register_asset_xlm", res.txHash, res.explorerUrl);
  } else {
    skippedSteps.push("register_asset_xlm");
  }

  const finalManifest = DeploymentsSchema.parse(manifest);
  writeManifestAtomic(manifestPath, finalManifest);

  if (!opts?.skipEnvProvision) {
    upsertEnvLocalEntries(resolve(cwd, ".env.local"), {
      NEXT_PUBLIC_TRIPBAR_ORACLE_ID: finalManifest.contracts.tripbarOracle,
      NEXT_PUBLIC_TRIPBAR_CHAOS_FEED_ID: finalManifest.contracts.tripbarChaosFeed,
      NEXT_PUBLIC_TRIPBAR_BLEND_PROBE_ID: finalManifest.contracts.tripbarBlendProbe,
    });
  }

  return {
    manifest: finalManifest,
    txsSubmitted,
    skippedSteps,
  };
}

async function main(): Promise<number> {
  const result = await bootstrapTestnet();
  console.log(
    `=== TRIPBAR TESTNET BOOTSTRAP (txsSubmitted=${String(result.txsSubmitted)}, skipped=${String(result.skippedSteps.length)}) ===`,
  );
  console.log(`  TripbarOracle:     ${result.manifest.contracts.tripbarOracle}`);
  console.log(`  TripbarChaosFeed:  ${result.manifest.contracts.tripbarChaosFeed}`);
  console.log(`  TripbarBlendProbe: ${result.manifest.contracts.tripbarBlendProbe}`);
  console.log(`  Recorded txs:      ${String(result.manifest.bootstrapTransactions.length)}`);
  return 0;
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  existsSync(process.argv[1]) &&
  pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error("Testnet bootstrap failed:", error);
      process.exitCode = 1;
    });
}
