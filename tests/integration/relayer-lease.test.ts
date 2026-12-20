import {
  Account,
  Keypair,
  Networks,
  Operation,
  rpc,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import {
  acquireChannelLease,
  CHANNEL_LEASE_TTL_MS,
  ChannelBusyError,
  CLI_POLL_BUDGET_MS,
  FriendbotTopupRequiredError,
  formatChannelLeaseKey,
  PollTimeoutError,
  pollTransactionBounded,
  type RedisLeaseStore,
  type RelayerRpcClient,
  relayTransaction,
  releaseChannelLease,
  SERVERLESS_POLL_BUDGET_MS,
} from "@tripbar/stellar-client/relayer";
import { describe, expect, it } from "vitest";

function createTestRedisLeaseStore(initial?: Record<string, string>): {
  store: RedisLeaseStore;
  map: Map<string, string>;
  lastSetOpts: Array<{ key: string; opts: { px: number; nx: true } }>;
} {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  const lastSetOpts: Array<{ key: string; opts: { px: number; nx: true } }> = [];

  const store: RedisLeaseStore = {
    async set(key, value, opts) {
      lastSetOpts.push({ key, opts });
      if (opts.nx && map.has(key)) {
        return null;
      }
      map.set(key, String(value));
      return "OK";
    },
    async eval(_script, keys, args) {
      const key = keys[0];
      const expectedToken = args[0];
      if (!key) return 0;
      if (map.get(key) === expectedToken) {
        map.delete(key);
        return 1;
      }
      return 0;
    },
  };

  return { store, map, lastSetOpts };
}

function makeDummyBuiltTx(channelPubkey: string) {
  const acc = new Account(channelPubkey, "42");
  const tx = new TransactionBuilder(acc, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.bumpSequence({ bumpTo: "43" }))
    .setTimeout(30)
    .build();
  return {
    transaction: tx,
    simulation: {} as rpc.Api.SimulateTransactionSuccessResponse,
    signedAuthCount: 1,
    innerXdr: tx.toXDR(),
  };
}

function makeConfig(channelSeeds: readonly string[], ozApiKey: string | null = null) {
  return {
    ozChannelsApiKey: ozApiKey,
    ozChannelsUrl: "https://channels.openzeppelin.com",
    relayerSecretKeys: channelSeeds,
    chaosAdminSecretKey: Keypair.random().secret(),
    sandboxGuardianSecretKey: Keypair.random().secret(),
  };
}

describe("Execution Unit 06-02: OZ Channels & 3-account Redis-leased relayer", () => {
  it("formats lease key/TTL cleanly and enforces atomic Lua compare-and-delete release", async () => {
    expect(formatChannelLeaseKey(0)).toBe("tripbar:channel:lease:0");
    expect(formatChannelLeaseKey(2)).toBe("tripbar:channel:lease:2");
    expect(CHANNEL_LEASE_TTL_MS).toBe(20_000);
    expect(SERVERLESS_POLL_BUDGET_MS).toBe(8_500);
    expect(CLI_POLL_BUDGET_MS).toBe(18_000);

    const { store, map, lastSetOpts } = createTestRedisLeaseStore();
    const lease = await acquireChannelLease(store, 3);
    expect(lease.slotIndex).toBe(0);
    expect(lease.key).toBe("tripbar:channel:lease:0");
    expect(lastSetOpts[0]?.opts).toEqual({ px: 20_000, nx: true });
    expect(map.get(lease.key)).toBe(lease.token);

    // Mismatched token must NOT release another worker's lease.
    const wrongRelease = await releaseChannelLease(store, {
      ...lease,
      token: "wrong-token",
    });
    expect(wrongRelease).toBe(false);
    expect(map.has(lease.key)).toBe(true);

    // Matching token releases atomically.
    const okRelease = await releaseChannelLease(store, lease);
    expect(okRelease).toBe(true);
    expect(map.has(lease.key)).toBe(false);
  });

  it("adversarially throws 429 ChannelBusyError when all 3 channel slots are leased", async () => {
    const { store } = createTestRedisLeaseStore({
      "tripbar:channel:lease:0": "worker-a",
      "tripbar:channel:lease:1": "worker-b",
      "tripbar:channel:lease:2": "worker-c",
    });
    const pool = [Keypair.random().secret(), Keypair.random().secret(), Keypair.random().secret()];

    await expect(acquireChannelLease(store, 3)).rejects.toThrow(ChannelBusyError);

    let caught: unknown;
    try {
      await relayTransaction({
        relayerConfig: makeConfig(pool),
        horizonUrl: "https://horizon-testnet.stellar.org",
        leaseStore: store,
        rpcClient: {
          async sendTransaction() {
            throw new Error("should not send");
          },
          async getTransaction() {
            throw new Error("should not poll");
          },
        },
        buildTx: async (pub) => makeDummyBuiltTx(pub),
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ChannelBusyError);
    expect((caught as ChannelBusyError).httpStatus).toBe(429);
    expect((caught as ChannelBusyError).code).toBe("CHANNEL_BUSY");
  });

  it("adversarially falls back to 3-account leased pool when OZ Channels returns HTTP 503", async () => {
    const { store, map } = createTestRedisLeaseStore();
    const pool = [Keypair.random().secret(), Keypair.random().secret(), Keypair.random().secret()];
    const expectedHash = "a".repeat(64);
    let ozCalled = false;

    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("channels.openzeppelin.com")) {
        ozCalled = true;
        return new Response("service unavailable", { status: 503 });
      }
      if (url.includes("/accounts/")) {
        return new Response(
          JSON.stringify({ balances: [{ asset_type: "native", balance: "9950.0000000" }] }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const rpcClient: RelayerRpcClient = {
      async sendTransaction() {
        return {
          status: "PENDING",
          hash: expectedHash,
          latestLedger: 6246000,
          latestLedgerCloseTime: 1797250000,
        };
      },
      async getTransaction(hash) {
        return {
          status: rpc.Api.GetTransactionStatus.SUCCESS,
          txHash: hash,
          ledger: 6246001,
          createdAt: 1797250005,
          applicationOrder: 1,
          feeBump: false,
          latestLedger: 6246001,
          latestLedgerCloseTime: 1797250005,
          oldestLedger: 6200000,
          oldestLedgerCloseTime: 1797000000,
        } as unknown as rpc.Api.GetTransactionResponse;
      },
    };

    const result = await relayTransaction({
      relayerConfig: makeConfig(pool, "oz-test-key"),
      horizonUrl: "https://horizon-testnet.stellar.org",
      leaseStore: store,
      rpcClient,
      fetchFn: fakeFetch,
      sleepFn: async () => undefined,
      buildTx: async (pub) => makeDummyBuiltTx(pub),
    });

    expect(ozCalled).toBe(true);
    expect(result.submittedVia).toBe("channel_pool");
    expect(result.txHash).toBe(expectedHash);
    expect(result.attempts).toBe(1);
    // Lease must be released after completion.
    expect(map.size).toBe(0);
  });

  it("adversarially retries once on txBadSeq within the same lease and releases lease in finally", async () => {
    const { store, map } = createTestRedisLeaseStore();
    const pool = [Keypair.random().secret(), Keypair.random().secret(), Keypair.random().secret()];
    const expectedHash = "b".repeat(64);
    let sendCount = 0;
    let buildCount = 0;

    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ balances: [{ asset_type: "native", balance: "500.0000000" }] }),
        { status: 200 },
      );

    const rpcClient: RelayerRpcClient = {
      async sendTransaction() {
        sendCount += 1;
        if (sendCount === 1) {
          return {
            status: "ERROR",
            hash: expectedHash,
            latestLedger: 6246000,
            latestLedgerCloseTime: 1797250000,
            errorResult: {
              result: { type: "txBadSeq" },
            } as unknown as rpc.Api.SendTransactionResponse["errorResult"],
          };
        }
        return {
          status: "PENDING",
          hash: expectedHash,
          latestLedger: 6246001,
          latestLedgerCloseTime: 1797250005,
        };
      },
      async getTransaction(hash) {
        return {
          status: rpc.Api.GetTransactionStatus.SUCCESS,
          txHash: hash,
          ledger: 6246002,
          createdAt: 1797250010,
          applicationOrder: 1,
          feeBump: false,
          latestLedger: 6246002,
          latestLedgerCloseTime: 1797250010,
          oldestLedger: 6200000,
          oldestLedgerCloseTime: 1797000000,
        } as unknown as rpc.Api.GetTransactionResponse;
      },
    };

    const result = await relayTransaction({
      relayerConfig: makeConfig(pool),
      horizonUrl: "https://horizon-testnet.stellar.org",
      leaseStore: store,
      rpcClient,
      fetchFn: fakeFetch,
      sleepFn: async () => undefined,
      buildTx: async (pub) => {
        buildCount += 1;
        return makeDummyBuiltTx(pub);
      },
    });

    expect(buildCount).toBe(2);
    expect(sendCount).toBe(2);
    expect(result.attempts).toBe(2);
    expect(result.txHash).toBe(expectedHash);
    expect(map.size).toBe(0);
  });

  it("adversarially guards < 50 XLM channel balance with FRIEND_BOT_TOPUP_REQUIRED without leaking secrets", async () => {
    const { store, map } = createTestRedisLeaseStore();
    const lowSeed = Keypair.random().secret();

    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ balances: [{ asset_type: "native", balance: "12.5000000" }] }),
        { status: 200 },
      );

    let caught: unknown;
    try {
      await relayTransaction({
        relayerConfig: makeConfig([lowSeed]),
        horizonUrl: "https://horizon-testnet.stellar.org",
        leaseStore: store,
        fetchFn: fakeFetch,
        rpcClient: {
          async sendTransaction() {
            throw new Error("should not send when balance < 50");
          },
          async getTransaction() {
            throw new Error("should not poll");
          },
        },
        buildTx: async (pub) => makeDummyBuiltTx(pub),
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(FriendbotTopupRequiredError);
    expect((caught as FriendbotTopupRequiredError).httpStatus).toBe(503);
    expect((caught as FriendbotTopupRequiredError).code).toBe("FRIEND_BOT_TOPUP_REQUIRED");
    expect((caught as Error).message).not.toContain(lowSeed);
    expect(map.size).toBe(0);
  });

  it("adversarially enforces bounded pollTransactionBounded timeout without hanging", async () => {
    let fakeNow = 1_000_000;
    const sleeps: number[] = [];
    const rpcClient: Pick<RelayerRpcClient, "getTransaction"> = {
      async getTransaction(hash) {
        return {
          status: rpc.Api.GetTransactionStatus.NOT_FOUND,
          txHash: hash,
          latestLedger: 6246000,
          latestLedgerCloseTime: 1797250000,
          oldestLedger: 6200000,
          oldestLedgerCloseTime: 1797000000,
        } as unknown as rpc.Api.GetTransactionResponse;
      },
    };

    await expect(
      pollTransactionBounded(rpcClient, "c".repeat(64), {
        maxWaitMs: 2_000,
        nowMs: () => fakeNow,
        sleepFn: async (ms) => {
          sleeps.push(ms);
          fakeNow += ms;
        },
      }),
    ).rejects.toThrow(PollTimeoutError);

    const totalSlept = sleeps.reduce((sum, ms) => sum + ms, 0);
    expect(totalSlept).toBeLessThanOrEqual(2_000);
    expect(sleeps.length).toBeGreaterThanOrEqual(2);
  });
});
