"use client";

import {
  Address,
  BASE_FEE,
  Contract,
  Networks,
  nativeToScVal,
  Operation,
  rpc,
  StrKey,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import type { FailMode } from "@tripbar/shared/schemas";

/**
 * Live-verified TripbarOracle WASM SHA-256 already uploaded to Stellar Testnet (Protocol 30).
 * Verified live via getLedgerEntries(contractCode) on soroban-testnet.stellar.org.
 */
export const TRIPBAR_ORACLE_TESTNET_WASM_HASH =
  "ee6c7dc2b74f96e87a3ebb090ccf2e51c02cfd3a7eb1cbaa41f0fd4b2bf7e177";

export const DEFAULT_TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";
export const TESTNET_REFLECTOR_CRYPTO_ID =
  "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
export const TESTNET_REFLECTOR_FX_ID = "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W";
export const TESTNET_REFLECTOR_SDEX_ID = "CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP";

export interface FreighterConnection {
  readonly installed: boolean;
  readonly address: string | null;
  readonly network: string | null;
  readonly networkPassphrase: string | null;
  readonly error: string | null;
}

export interface DeployTxResult {
  readonly txHash: string;
  readonly explorerUrl: string;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error("Expected 64-character hex WASM hash.");
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomSalt32(): Uint8Array {
  const salt = new Uint8Array(32);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(salt);
  } else {
    throw new Error("Secure Web Crypto API is unavailable for salt generation.");
  }
  return salt;
}

function encodeAssetOther(symbol: string): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);
}

function encodeFeedSource(contractId: string, symbol: string): xdr.ScVal {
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

function encodeAssetPolicyScVal(params: {
  readonly feeds: ReadonlyArray<{ readonly contractId: string; readonly symbol: string }>;
  readonly maxDeviationBps: number;
  readonly maxStalenessSecs: number;
  readonly maxClampAgeSecs: number;
  readonly failMode: FailMode;
}): xdr.ScVal {
  // Soroban struct map keys must stay strictly sorted lexicographically.
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("enabled"),
      val: xdr.ScVal.scvBool(true),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("fail_mode"),
      val: xdr.ScVal.scvU32(params.failMode === "ClampToLastSafeTWAP" ? 1 : 0),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("feeds"),
      val: xdr.ScVal.scvVec(
        params.feeds.map((feed) => encodeFeedSource(feed.contractId, feed.symbol)),
      ),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_clamp_age_secs"),
      val: nativeToScVal(BigInt(params.maxClampAgeSecs), { type: "u64" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_deviation_bps"),
      val: nativeToScVal(params.maxDeviationBps, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_staleness_secs"),
      val: nativeToScVal(BigInt(params.maxStalenessSecs), { type: "u64" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_step_bps"),
      val: nativeToScVal(Math.max(500, params.maxDeviationBps * 2), { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("min_quorum"),
      val: nativeToScVal(2, { type: "u32" }),
    }),
  ]);
}

export function resolveTestnetFeedsForAsset(assetCode: string): ReadonlyArray<{
  readonly contractId: string;
  readonly symbol: string;
}> {
  const upper = assetCode.trim().toUpperCase();
  if (upper === "EURC") {
    return [
      { contractId: TESTNET_REFLECTOR_FX_ID, symbol: "EUR" },
      { contractId: TESTNET_REFLECTOR_CRYPTO_ID, symbol: "EURC" },
    ];
  }
  return [
    { contractId: TESTNET_REFLECTOR_CRYPTO_ID, symbol: upper },
    { contractId: TESTNET_REFLECTOR_SDEX_ID, symbol: upper },
  ];
}

export async function connectFreighterTestnet(): Promise<FreighterConnection> {
  if (typeof window === "undefined") {
    return {
      installed: false,
      address: null,
      network: null,
      networkPassphrase: null,
      error: "Freighter wallet is only available in a browser.",
    };
  }

  try {
    const freighter = await import("@stellar/freighter-api");
    const conn = await freighter.isConnected();
    if (!conn.isConnected) {
      return {
        installed: false,
        address: null,
        network: null,
        networkPassphrase: null,
        error: "Freighter extension not detected. Install Freighter to deploy your own oracle.",
      };
    }

    const access = await freighter.requestAccess();
    if (access.error || !access.address) {
      return {
        installed: true,
        address: null,
        network: null,
        networkPassphrase: null,
        error: access.error ?? "Wallet connection was cancelled.",
      };
    }

    const net = await freighter.getNetwork();
    if (net.error) {
      return {
        installed: true,
        address: access.address,
        network: null,
        networkPassphrase: null,
        error: net.error,
      };
    }

    if (net.network !== "TESTNET") {
      return {
        installed: true,
        address: access.address,
        network: net.network,
        networkPassphrase: net.networkPassphrase,
        error: `Freighter is on ${net.network}. Switch network to TESTNET before deploying.`,
      };
    }

    return {
      installed: true,
      address: access.address,
      network: net.network,
      networkPassphrase: net.networkPassphrase,
      error: null,
    };
  } catch (error) {
    return {
      installed: false,
      address: null,
      network: null,
      networkPassphrase: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function signWithFreighterTestnet(
  xdrString: string,
  expectedAddress: string,
): Promise<string> {
  const freighter = await import("@stellar/freighter-api");
  const signed = await freighter.signTransaction(xdrString, {
    networkPassphrase: Networks.TESTNET,
    address: expectedAddress,
  });
  if (signed.error || !signed.signedTxXdr) {
    throw new Error(signed.error ?? "Transaction signing cancelled in Freighter.");
  }
  if (signed.signerAddress !== expectedAddress) {
    throw new Error("Signed wallet address did not match the connected account.");
  }
  return signed.signedTxXdr;
}

export async function buildCreateOracleContractTx(opts: {
  readonly userPubkey: string;
  readonly rpcUrl?: string;
  readonly wasmHashHex?: string;
  readonly saltBytes?: Uint8Array;
}): Promise<{ readonly xdr: string; readonly contractId: string }> {
  if (!StrKey.isValidEd25519PublicKey(opts.userPubkey)) {
    throw new Error("Invalid connected Stellar public key.");
  }
  const server = new rpc.Server(opts.rpcUrl ?? DEFAULT_TESTNET_RPC_URL);
  const account = await server.getAccount(opts.userPubkey);
  const wasmHash = hexToBytes(opts.wasmHashHex ?? TRIPBAR_ORACLE_TESTNET_WASM_HASH);
  const salt = opts.saltBytes ?? randomSalt32();

  const rawTx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.createCustomContract({
        address: new Address(opts.userPubkey),
        wasmHash: wasmHash as unknown as Buffer,
        salt: salt as unknown as Buffer,
      }),
    )
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim) || !rpc.Api.isSimulationSuccess(sim) || !sim.result) {
    const detail = rpc.Api.isSimulationError(sim) ? sim.error : "missing simulation result";
    throw new Error(`Contract deploy simulation failed: ${detail}`);
  }

  const retval = scValToNative(sim.result.retval);
  const contractId =
    typeof retval === "string" ? retval : Address.fromScVal(sim.result.retval).toString();
  if (!StrKey.isValidContract(contractId)) {
    throw new Error("Could not derive deployed TripbarOracle contract ID from simulation.");
  }

  const assembled = rpc.assembleTransaction(rawTx, sim).build();
  return { xdr: assembled.toXDR(), contractId };
}

export async function buildInitOracleTx(opts: {
  readonly userPubkey: string;
  readonly contractId: string;
  readonly guardianPubkey?: string;
  readonly rpcUrl?: string;
}): Promise<{ readonly xdr: string }> {
  if (!StrKey.isValidContract(opts.contractId)) {
    throw new Error("Invalid deployed contract ID.");
  }
  const guardian = opts.guardianPubkey ?? opts.userPubkey;
  const server = new rpc.Server(opts.rpcUrl ?? DEFAULT_TESTNET_RPC_URL);
  const account = await server.getAccount(opts.userPubkey);
  const oracle = new Contract(opts.contractId);

  const rawTx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      oracle.call(
        "init",
        Address.fromString(opts.userPubkey).toScVal(),
        Address.fromString(guardian).toScVal(),
        encodeAssetOther("USD"),
      ),
    )
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim) || !rpc.Api.isSimulationSuccess(sim)) {
    const detail = rpc.Api.isSimulationError(sim) ? sim.error : "unexpected simulation state";
    throw new Error(`Oracle init simulation failed: ${detail}`);
  }

  return { xdr: rpc.assembleTransaction(rawTx, sim).build().toXDR() };
}

export async function buildRegisterAssetPolicyTx(opts: {
  readonly userPubkey: string;
  readonly contractId: string;
  readonly assetSymbol: string;
  readonly maxDeviationBps: number;
  readonly maxStalenessSecs: number;
  readonly maxClampAgeSecs: number;
  readonly failMode: FailMode;
  readonly rpcUrl?: string;
}): Promise<{ readonly xdr: string }> {
  if (!StrKey.isValidContract(opts.contractId)) {
    throw new Error("Invalid deployed contract ID.");
  }
  const feeds = resolveTestnetFeedsForAsset(opts.assetSymbol);
  const server = new rpc.Server(opts.rpcUrl ?? DEFAULT_TESTNET_RPC_URL);
  const account = await server.getAccount(opts.userPubkey);
  const oracle = new Contract(opts.contractId);

  const rawTx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      oracle.call(
        "register_asset",
        encodeAssetOther(opts.assetSymbol.toUpperCase()),
        encodeAssetPolicyScVal({
          feeds,
          maxDeviationBps: opts.maxDeviationBps,
          maxStalenessSecs: opts.maxStalenessSecs,
          maxClampAgeSecs: opts.maxClampAgeSecs,
          failMode: opts.failMode,
        }),
      ),
    )
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim) || !rpc.Api.isSimulationSuccess(sim)) {
    const detail = rpc.Api.isSimulationError(sim) ? sim.error : "unexpected simulation state";
    throw new Error(`Policy registration simulation failed: ${detail}`);
  }

  return { xdr: rpc.assembleTransaction(rawTx, sim).build().toXDR() };
}

export async function submitSignedTestnetTx(opts: {
  readonly signedTxXdr: string;
  readonly rpcUrl?: string;
}): Promise<DeployTxResult> {
  const server = new rpc.Server(opts.rpcUrl ?? DEFAULT_TESTNET_RPC_URL);
  const tx = TransactionBuilder.fromXDR(opts.signedTxXdr, Networks.TESTNET);
  const sendRes = await server.sendTransaction(tx);
  if (sendRes.status === "ERROR") {
    throw new Error("Stellar Testnet RPC rejected the signed transaction.");
  }

  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    const status = await server.getTransaction(sendRes.hash);
    if (status.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return {
        txHash: sendRes.hash,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${sendRes.hash}`,
      };
    }
    if (status.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`Transaction ${sendRes.hash} failed on Stellar Testnet.`);
    }
    await new Promise((r) => setTimeout(r, 1_200));
  }

  throw new Error(`Transaction ${sendRes.hash} confirmation timed out on Testnet.`);
}
