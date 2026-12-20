import { loadPublicConfig } from "@tripbar/shared/config";
import { readDeploymentsManifest } from "@tripbar/shared/schemas";
import { evaluateAssetGuard, findTrackedAsset } from "@tripbar/stellar-client/guard";
import { getTelemetrySnapshot } from "@tripbar/stellar-client/risk";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "public, max-age=10, stale-while-revalidate=30",
} as const;

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly asset: string }> },
) {
  try {
    const { asset: rawAsset } = await context.params;
    const publicCfg = loadPublicConfig(process.env);
    const manifest = readDeploymentsManifest();
    const oracleId =
      publicCfg.tripbarContracts.oracleId ?? manifest?.contracts.tripbarOracle ?? null;

    const snapshot = await getTelemetrySnapshot({ env: process.env });
    const matched = findTrackedAsset(snapshot.assets, rawAsset);
    if (!matched) {
      return NextResponse.json(
        {
          error: `Asset "${rawAsset}" is not tracked by Tripbar.`,
          supportedAssets: snapshot.assets.map((item) => item.code),
        },
        { status: 404, headers: CORS_HEADERS },
      );
    }

    const verdict = evaluateAssetGuard(matched, {
      oracleId,
      snapshotHash: snapshot.snapshotHash,
      evaluatedAt: snapshot.generatedAt,
    });

    return NextResponse.json(verdict, { status: 200, headers: CORS_HEADERS });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `Guard evaluation failed: ${message}` },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
