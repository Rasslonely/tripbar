import { existsSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  Address,
  Contract,
  Keypair,
  nativeToScVal,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import { loadOfflineDeployerConfig, loadPublicConfig } from "@tripbar/shared/config";
import { ceilSpreadBps } from "@tripbar/shared/normalize";
import { type DeploymentsManifest, DeploymentsSchema } from "@tripbar/shared/schemas";
import {
  encodeAssetOther,
  invokeAndConfirm,
  loadLocalEnvFiles,
  simulateReadOnly,
  writeManifestAtomic,
} from "./bootstrap-testnet.js";
import { probeReflectorFeed, withTimeout } from "./probe-live-feeds.js";

export interface BootstrapProofSummary {
  readonly total: number;
  readonly checkpoints: number;
  readonly trips: number;
  readonly probes: number;
  readonly resets: number;
}

/**
 * Validates that `deployments/testnet.json` contains >= 12 unique Testnet proof transactions
 * spanning checkpoints (>= 6), divergence trips (>= 3), BlendProbe comparisons (>= 2), and resets (>= 2).
 */
export function validateBootstrapProofs(manifest: DeploymentsManifest): BootstrapProofSummary {
  const txs = manifest.bootstrapTransactions;
  if (txs.length < 12) {
    throw new Error(
      `Expected at least 12 bootstrapTransactions in deployments/testnet.json, found ${String(txs.length)}`,
    );
  }

  const uniqueHashes = new Set(txs.map((item) => item.txHash.toLowerCase()));
  if (uniqueHashes.size !== txs.length) {
    throw new Error("Detected duplicate txHash entries in bootstrapTransactions");
  }

  let checkpoints = 0;
  let trips = 0;
  let probes = 0;
  let resets = 0;
  for (const item of txs) {
    if (item.step.startsWith("seed_checkpoint_")) checkpoints += 1;
    if (item.step.startsWith("seed_trip_")) trips += 1;
    if (item.step.startsWith("seed_blend_probe_")) probes += 1;
    if (item.step.startsWith("seed_reset_")) resets += 1;
  }

  if (checkpoints < 6) {
    throw new Error(`Expected >= 6 checkpoint transactions, found ${String(checkpoints)}`);
  }
  if (trips < 3) {
    throw new Error(`Expected >= 3 trip transactions, found ${String(trips)}`);
  }
  if (probes < 2) {
    throw new Error(`Expected >= 2 BlendProbe transactions, found ${String(probes)}`);
  }
  if (resets < 2) {
    throw new Error(`Expected >= 2 reset transactions, found ${String(resets)}`);
  }

  return {
    total: txs.length,
    checkpoints,
    trips,
    probes,
    resets,
  };
}

/**
 * Verifies that a Stellar Expert Testnet explorer URL returns HTTP 200 OK with bounded retries.
 */
export async function verifyExplorerUrl200(
  url: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ readonly url: string; readonly status: number; readonly ok: boolean }> {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetchFn(url, {
        method: "HEAD",
        headers: { Accept: "text/html,application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      lastStatus = res.status;
      await res.body?.cancel();
      if (res.status === 200) {
        return { url, status: 200, ok: true };
      }
      if (res.status === 405) {
        const getRes = await fetchFn(url, {
          method: "GET",
          headers: { Accept: "text/html,application/json" },
          signal: AbortSignal.timeout(10_000),
        });
        lastStatus = getRes.status;
        await getRes.body?.cancel();
        if (getRes.status === 200) {
          return { url, status: 200, ok: true };
        }
      }
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 750 * (attempt + 1)));
        continue;
      }
      break;
    } catch (error) {
      if (attempt < 2 && error instanceof Error) {
        await new Promise((r) => setTimeout(r, 750 * (attempt + 1)));
        continue;
      }
      throw error;
    }
  }
  return { url, status: lastStatus, ok: false };
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || value === undefined || typeof value !== "object") {
    throw new Error(`Expected object return value for ${label}, received ${String(value)}`);
  }
  return value as Record<string, unknown>;
}

async function getLiveBaseline(opts: {
  readonly rpcUrl: string;
  readonly server: rpc.Server;
  readonly reflectorContractId: string;
  readonly reflectorSymbol: string;
}): Promise<{ readonly price1e14: bigint; readonly ledgerTs: bigint }> {
  let probe = await probeReflectorFeed({
    rpcUrl: opts.rpcUrl,
    contractId: opts.reflectorContractId,
    symbol: opts.reflectorSymbol,
    timeoutMs: 12_000,
  });
  if (!probe.ok && probe.reason.includes("timed out")) {
    await new Promise((r) => setTimeout(r, 1_500));
    probe = await probeReflectorFeed({
      rpcUrl: opts.rpcUrl,
      contractId: opts.reflectorContractId,
      symbol: opts.reflectorSymbol,
      timeoutMs: 12_000,
    });
  }
  if (!probe.ok) {
    throw new Error(
      `Live Reflector ${opts.reflectorSymbol} (${opts.reflectorContractId}) unavailable: ${probe.reason}`,
    );
  }
  const ledger = await withTimeout(opts.server.getLatestLedger(), 12_000, "getLatestLedger");
  const rawCloseTime = ledger.closeTime ? Number(ledger.closeTime) : Math.floor(Date.now() / 1000);
  const ledgerTs = BigInt(
    Number.isFinite(rawCloseTime) ? rawCloseTime : Math.floor(Date.now() / 1000),
  );
  return {
    price1e14: BigInt(probe.price1e14),
    ledgerTs,
  };
}

async function syncChaosToLiveIfNeeded(opts: {
  readonly rpcUrl: string;
  readonly server: rpc.Server;
  readonly chaosAdmin: Keypair;
  readonly chaosContractId: string;
  readonly chaosSymbol: string;
  readonly reflectorContractId: string;
  readonly reflectorSymbol: string;
}): Promise<{ readonly price1e14: bigint; readonly ledgerTs: bigint }> {
  const live = await getLiveBaseline({
    rpcUrl: opts.rpcUrl,
    server: opts.server,
    reflectorContractId: opts.reflectorContractId,
    reflectorSymbol: opts.reflectorSymbol,
  });

  const existingRaw = await simulateReadOnly({
    rpcUrl: opts.rpcUrl,
    contractId: opts.chaosContractId,
    method: "lastprice",
    args: [encodeAssetOther(opts.chaosSymbol)],
  });

  let needsUpdate = true;
  if (existingRaw !== null && existingRaw !== undefined && typeof existingRaw === "object") {
    const rec = existingRaw as Record<string, unknown>;
    const existingPrice =
      typeof rec.price === "bigint" ? rec.price : BigInt(String(rec.price ?? "0"));
    const existingTs =
      typeof rec.timestamp === "bigint" ? rec.timestamp : BigInt(String(rec.timestamp ?? "0"));
    if (existingPrice > 0n && live.ledgerTs - existingTs <= 300n) {
      const minP = existingPrice <= live.price1e14 ? existingPrice : live.price1e14;
      const maxP = existingPrice >= live.price1e14 ? existingPrice : live.price1e14;
      const midP = (minP + maxP) / 2n;
      const spreadBps = ceilSpreadBps(minP, maxP, midP);
      if (spreadBps <= 50n) {
        needsUpdate = false;
      }
    }
  }

  if (needsUpdate) {
    const chaosContract = new Contract(opts.chaosContractId);
    await invokeAndConfirm({
      server: opts.server,
      sourceKeypair: opts.chaosAdmin,
      operation: chaosContract.call(
        "set_sandbox_price",
        Address.fromString(opts.chaosAdmin.publicKey()).toScVal(),
        encodeAssetOther(opts.chaosSymbol),
        nativeToScVal(live.price1e14, { type: "i128" }),
        nativeToScVal(live.ledgerTs, { type: "u64" }),
      ),
    });
  }

  return live;
}

/**
 * Executes 14 idempotent Testnet proof transactions (checkpoints, divergence trips,
 * BlendProbe comparisons, and clean resets) and verifies RPC + Stellar Expert 200 OK.
 */
export async function seedTestnetProofs(opts?: {
  readonly cwd?: string;
  readonly manifestPath?: string;
  readonly env?: Record<string, string | undefined>;
  readonly verifyExplorer?: boolean;
}): Promise<{
  readonly manifest: DeploymentsManifest;
  readonly txsSubmitted: number;
  readonly skippedSteps: readonly string[];
}> {
  const cwd = opts?.cwd ?? process.cwd();
  const manifestPath = opts?.manifestPath ?? resolve(cwd, "deployments/testnet.json");
  const env = opts?.env ?? process.env;
  const verifyExplorer = opts?.verifyExplorer ?? true;

  loadLocalEnvFiles(cwd, env);
  if (!existsSync(manifestPath)) {
    throw new Error(`Missing ${manifestPath}. Run pnpm bootstrap:testnet first.`);
  }

  const manifest = DeploymentsSchema.parse(JSON.parse(readFileSync(manifestPath, "utf8")));
  const publicCfg = loadPublicConfig(env);
  const deployerCfg = loadOfflineDeployerConfig(env);
  const chaosAdmin = Keypair.fromSecret(deployerCfg.chaosAdminSecretKey);
  const sandboxGuardian = Keypair.fromSecret(deployerCfg.sandboxGuardianSecretKey);
  const relayerFirstSeed = (env.RELAYER_SECRET_KEYS ?? "")
    .split(",")
    .map((s) => s.trim())
    .find((s) => s.length > 0);
  const outerChannelKeypair = relayerFirstSeed ? Keypair.fromSecret(relayerFirstSeed) : chaosAdmin;

  const server = new rpc.Server(publicCfg.urls.testnetRpc);
  const oracleId = manifest.contracts.tripbarOracle;
  const chaosId = manifest.contracts.tripbarChaosFeed;
  const probeId = manifest.contracts.tripbarBlendProbe;

  const oracleContract = new Contract(oracleId);
  const probeContract = new Contract(probeId);

  const completedSteps = new Set(manifest.bootstrapTransactions.map((tx) => tx.step));
  const skippedSteps: string[] = [];
  let txsSubmitted = 0;

  const recordStep = (step: string, txHash: string, explorerUrl: string): void => {
    manifest.bootstrapTransactions.push({ step, txHash, explorerUrl });
    completedSteps.add(step);
    txsSubmitted += 1;
    writeManifestAtomic(manifestPath, manifest);
  };

  const runCheckpoint = async (
    step: string,
    assetSymbol: "EURC" | "XLM",
    reflectorContractId: string,
    reflectorSymbol: string,
  ): Promise<void> => {
    if (completedSteps.has(step)) {
      skippedSteps.push(step);
      return;
    }
    await syncChaosToLiveIfNeeded({
      rpcUrl: publicCfg.urls.testnetRpc,
      server,
      chaosAdmin,
      chaosContractId: chaosId,
      chaosSymbol: assetSymbol,
      reflectorContractId,
      reflectorSymbol,
    });
    const res = await invokeAndConfirm({
      server,
      sourceKeypair: outerChannelKeypair,
      operation: oracleContract.call("record_checkpoint", encodeAssetOther(assetSymbol)),
    });
    const decoded = asRecord(
      res.returnValue ? scValToNative(res.returnValue) : null,
      `${step} returnValue`,
    );
    const circuit = asRecord(decoded.circuit, `${step} circuit`);
    if (circuit.is_tripped !== false) {
      throw new Error(
        `${step} unexpectedly tripped circuit (reason=${String(circuit.reason)}, spread=${String(circuit.observed_spread_bps)})`,
      );
    }
    recordStep(step, res.txHash, res.explorerUrl);
  };

  const runBlendProbe = async (step: string, expectTripbarApproved: boolean): Promise<void> => {
    if (completedSteps.has(step)) {
      skippedSteps.push(step);
      return;
    }
    const collateral = 10_000_000_000n;
    const borrow = expectTripbarApproved ? 5_000_000_000n : 500_000_000_000n;
    const res = await invokeAndConfirm({
      server,
      sourceKeypair: outerChannelKeypair,
      operation: probeContract.call(
        "probe_comparison",
        Address.fromString(chaosId).toScVal(),
        Address.fromString(oracleId).toScVal(),
        encodeAssetOther("EURC"),
        nativeToScVal(collateral, { type: "i128" }),
        nativeToScVal(borrow, { type: "i128" }),
      ),
    });
    const decoded = asRecord(
      res.returnValue ? scValToNative(res.returnValue) : null,
      `${step} returnValue`,
    );
    const unprotected = asRecord(decoded.unprotected, `${step} unprotected`);
    const tripbar = asRecord(decoded.tripbar, `${step} tripbar`);
    if (unprotected.approved !== true) {
      throw new Error(`${step} expected unprotected.approved === true`);
    }
    if (tripbar.approved !== expectTripbarApproved) {
      throw new Error(
        `${step} expected tripbar.approved === ${String(expectTripbarApproved)}, got ${String(tripbar.approved)}`,
      );
    }
    recordStep(step, res.txHash, res.explorerUrl);
  };

  const runSandboxReplay = async (optsReplay: {
    readonly step: string;
    readonly assetSymbol: "EURC" | "XLM";
    readonly spikePrice1e14: bigint;
    readonly spikeTs: bigint;
    readonly collateral: bigint;
    readonly borrow: bigint;
    readonly expectUnprotectedApproved: boolean;
  }): Promise<void> => {
    if (completedSteps.has(optsReplay.step)) {
      skippedSteps.push(optsReplay.step);
      return;
    }
    const res = await invokeAndConfirm({
      server,
      sourceKeypair: outerChannelKeypair,
      extraSigners: [sandboxGuardian],
      operation: probeContract.call(
        "execute_sandbox_replay",
        Address.fromString(sandboxGuardian.publicKey()).toScVal(),
        Address.fromString(chaosId).toScVal(),
        Address.fromString(oracleId).toScVal(),
        encodeAssetOther(optsReplay.assetSymbol),
        nativeToScVal(optsReplay.spikePrice1e14, { type: "i128" }),
        nativeToScVal(optsReplay.spikeTs, { type: "u64" }),
        nativeToScVal(optsReplay.collateral, { type: "i128" }),
        nativeToScVal(optsReplay.borrow, { type: "i128" }),
      ),
    });
    const decoded = asRecord(
      res.returnValue ? scValToNative(res.returnValue) : null,
      `${optsReplay.step} returnValue`,
    );
    const circuit = asRecord(decoded.circuit, `${optsReplay.step} circuit`);
    const unprotected = asRecord(decoded.unprotected, `${optsReplay.step} unprotected`);
    const tripbar = asRecord(decoded.tripbar, `${optsReplay.step} tripbar`);

    if (circuit.is_tripped !== true) {
      throw new Error(`${optsReplay.step} expected circuit.is_tripped === true`);
    }
    if (unprotected.approved !== optsReplay.expectUnprotectedApproved) {
      throw new Error(
        `${optsReplay.step} expected unprotected.approved === ${String(optsReplay.expectUnprotectedApproved)}`,
      );
    }
    if (tripbar.approved !== false) {
      throw new Error(`${optsReplay.step} expected tripbar.approved === false`);
    }
    recordStep(optsReplay.step, res.txHash, res.explorerUrl);
  };

  const runSandboxReset = async (
    step: string,
    assetSymbol: "EURC" | "XLM",
    reflectorContractId: string,
    reflectorSymbol: string,
  ): Promise<void> => {
    if (completedSteps.has(step)) {
      skippedSteps.push(step);
      return;
    }
    const live = await getLiveBaseline({
      rpcUrl: publicCfg.urls.testnetRpc,
      server,
      reflectorContractId,
      reflectorSymbol,
    });
    const res = await invokeAndConfirm({
      server,
      sourceKeypair: outerChannelKeypair,
      extraSigners: [sandboxGuardian],
      operation: probeContract.call(
        "execute_sandbox_reset",
        Address.fromString(sandboxGuardian.publicKey()).toScVal(),
        Address.fromString(chaosId).toScVal(),
        Address.fromString(oracleId).toScVal(),
        encodeAssetOther(assetSymbol),
        nativeToScVal(live.price1e14, { type: "i128" }),
        nativeToScVal(live.ledgerTs, { type: "u64" }),
      ),
    });
    const circuit = asRecord(
      res.returnValue ? scValToNative(res.returnValue) : null,
      `${step} circuit`,
    );
    if (circuit.is_tripped !== false) {
      throw new Error(`${step} expected clean circuit.is_tripped === false after reset`);
    }
    recordStep(step, res.txHash, res.explorerUrl);
  };

  const fxId = publicCfg.reflectorTestnet.fxId;
  const cryptoId = publicCfg.reflectorTestnet.cryptoId;

  // Checkpoints 1-3 (healthy baseline)
  await runCheckpoint("seed_checkpoint_1_eurc", "EURC", fxId, "EUR");
  await runCheckpoint("seed_checkpoint_2_xlm", "XLM", cryptoId, "XLM");
  await runCheckpoint("seed_checkpoint_3_eurc", "EURC", fxId, "EUR");

  // BlendProbe Comparison #1 (healthy collateralized borrow)
  await runBlendProbe("seed_blend_probe_1_healthy", true);

  // Divergence Trip #1: YieldBlox-pattern 100x spike on EURC ($1.08 -> $100.00)
  const eurLiveForTrip1 = await getLiveBaseline({
    rpcUrl: publicCfg.urls.testnetRpc,
    server,
    reflectorContractId: fxId,
    reflectorSymbol: "EUR",
  });
  await runSandboxReplay({
    step: "seed_trip_1_yieldblox_eurc",
    assetSymbol: "EURC",
    spikePrice1e14: 10_000_000_000_000_000n,
    spikeTs: eurLiveForTrip1.ledgerTs,
    collateral: 10_000_000_000n,
    borrow: 500_000_000_000n,
    expectUnprotectedApproved: true,
  });

  // BlendProbe Comparison #2 (while tripped: unprotected approves $50k, Tripbar blocks)
  await runBlendProbe("seed_blend_probe_2_tripped", false);

  // Clean Reset #1 (restores EURC to live Reflector FX EUR and unlocks TripbarOracle)
  await runSandboxReset("seed_reset_1_eurc", "EURC", fxId, "EUR");

  // Checkpoints 4-5 (post-recovery healthy baseline)
  await runCheckpoint("seed_checkpoint_4_eurc", "EURC", fxId, "EUR");
  await runCheckpoint("seed_checkpoint_5_xlm", "XLM", cryptoId, "XLM");

  // Divergence Trip #2: Stale feed timestamp breach on EURC (now - 7200s)
  const eurLiveForTrip2 = await getLiveBaseline({
    rpcUrl: publicCfg.urls.testnetRpc,
    server,
    reflectorContractId: fxId,
    reflectorSymbol: "EUR",
  });
  await runSandboxReplay({
    step: "seed_trip_2_stale_eurc",
    assetSymbol: "EURC",
    spikePrice1e14: eurLiveForTrip2.price1e14,
    spikeTs: eurLiveForTrip2.ledgerTs - 7_200n,
    collateral: 10_000_000_000n,
    borrow: 5_000_000_000n,
    expectUnprotectedApproved: false,
  });

  // Clean Reset #2 (EURC)
  await runSandboxReset("seed_reset_2_eurc", "EURC", fxId, "EUR");

  // Divergence Trip #3: 10x price spike on XLM
  const xlmLiveForTrip3 = await getLiveBaseline({
    rpcUrl: publicCfg.urls.testnetRpc,
    server,
    reflectorContractId: cryptoId,
    reflectorSymbol: "XLM",
  });
  await runSandboxReplay({
    step: "seed_trip_3_spike_xlm",
    assetSymbol: "XLM",
    spikePrice1e14: xlmLiveForTrip3.price1e14 * 10n,
    spikeTs: xlmLiveForTrip3.ledgerTs,
    collateral: 100_000_000_000n,
    borrow: 50_000_000_000n,
    expectUnprotectedApproved: true,
  });

  // Clean Reset #3 (XLM)
  await runSandboxReset("seed_reset_3_xlm", "XLM", cryptoId, "XLM");

  // Checkpoint 6 (final armed healthy proof)
  await runCheckpoint("seed_checkpoint_6_eurc", "EURC", fxId, "EUR");

  const finalManifest = DeploymentsSchema.parse(manifest);
  validateBootstrapProofs(finalManifest);

  if (verifyExplorer) {
    for (let i = 0; i < finalManifest.bootstrapTransactions.length; i += 5) {
      const batch = finalManifest.bootstrapTransactions.slice(i, i + 5);
      await Promise.all(
        batch.map(async (item) => {
          const tx = await withTimeout(
            server.getTransaction(item.txHash),
            10_000,
            `getTransaction(${item.step})`,
          );
          if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
            throw new Error(
              `Transaction ${item.txHash} (${item.step}) has RPC status ${tx.status}`,
            );
          }
          const explorer = await verifyExplorerUrl200(item.explorerUrl);
          if (!explorer.ok) {
            throw new Error(
              `Explorer URL ${item.explorerUrl} (${item.step}) returned HTTP ${String(explorer.status)}`,
            );
          }
        }),
      );
    }
  }

  return {
    manifest: finalManifest,
    txsSubmitted,
    skippedSteps,
  };
}

async function main(): Promise<number> {
  const result = await seedTestnetProofs();
  const summary = validateBootstrapProofs(result.manifest);
  console.log(
    `=== TRIPBAR TESTNET SEEDING COMPLETE (newTxs=${String(result.txsSubmitted)}, skipped=${String(result.skippedSteps.length)}, totalRecorded=${String(summary.total)}) ===`,
  );
  console.log(
    `  Checkpoints=${String(summary.checkpoints)}, Trips=${String(summary.trips)}, BlendProbes=${String(summary.probes)}, Resets=${String(summary.resets)}`,
  );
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
      console.error("Testnet proof seeding failed:", error);
      process.exitCode = 1;
    });
}
