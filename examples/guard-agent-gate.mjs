#!/usr/bin/env node
/**
 * Tripbar Guard API — Zero-dependency AI Agent / DeFi Router pre-trade gate.
 *
 * Usage:
 *   node examples/guard-agent-gate.mjs
 *   node examples/guard-agent-gate.mjs --base-url http://localhost:3000 EURC USTRY
 */

const DEFAULT_BASE_URL = "https://tripbar.vercel.app";
const DEFAULT_ASSETS = ["EURC", "XLM", "USTRY"];

function parseArgs(argv) {
  let baseUrl = DEFAULT_BASE_URL;
  const assets = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base-url") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("Missing URL after --base-url");
      }
      baseUrl = next.replace(/\/+$/, "");
      i += 1;
      continue;
    }
    if (arg !== undefined && !arg.startsWith("-")) {
      assets.push(arg.trim().toUpperCase());
    }
  }

  return {
    baseUrl,
    assets: assets.length > 0 ? assets : DEFAULT_ASSETS,
  };
}

function decideAction(verdict) {
  if (verdict === "SAFE") {
    return "ALLOW_TRADE";
  }
  if (verdict === "CAUTION") {
    return "REDUCE_LIMIT_OR_REVIEW";
  }
  return "ABORT_TRANSACTION";
}

function formatUsd(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "n/a";
  }
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

async function checkAsset(baseUrl, asset) {
  const endpoint = `${baseUrl}/api/v1/guard/${encodeURIComponent(asset)}`;
  const res = await fetch(endpoint, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`Guard API returned HTTP ${String(res.status)} for ${asset} (${endpoint})`);
  }

  const data = await res.json();
  const action = decideAction(data.verdict);
  const spread = typeof data.spreadBps === "number" ? `${String(data.spreadBps)} bps` : "n/a";
  const depth = formatUsd(data.manipulationCost2PctUsd);
  const tripped = Boolean(data.onChainCircuitTripped);

  console.log(
    `[${data.symbol ?? asset}] verdict=${data.verdict} -> ${action} | spread=${spread} | 2%_cost=${depth} | onChainTripped=${String(tripped)}`,
  );
  if (Array.isArray(data.reasons) && data.reasons.length > 0) {
    console.log(`  reasons: ${data.reasons.join(" | ")}`);
  }

  return { asset: data.symbol ?? asset, verdict: data.verdict, action };
}

async function main() {
  const { baseUrl, assets } = parseArgs(process.argv.slice(2));
  console.log(`Tripbar Guard Agent Gate -> ${baseUrl}`);

  const results = [];
  for (const asset of assets) {
    results.push(await checkAsset(baseUrl, asset));
  }

  const blocked = results.filter((r) => r.action === "ABORT_TRANSACTION").length;
  const cautioned = results.filter((r) => r.action === "REDUCE_LIMIT_OR_REVIEW").length;
  console.log(
    `Summary: ${String(results.length)} checked | ${String(blocked)} ABORT | ${String(cautioned)} CAUTION`,
  );
}

main().catch((err) => {
  console.error(`Tripbar guard gate failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
