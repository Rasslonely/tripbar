import { loadPublicConfig } from "@tripbar/shared/config";
import { readDeploymentsManifest, type TelemetryResponse } from "@tripbar/shared/schemas";
import { getTelemetrySnapshot } from "@tripbar/stellar-client/risk";
import { TripbarConsoleShell } from "@/components/TripbarConsoleShell";
import { ensureMonorepoEnvLoaded } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  ensureMonorepoEnvLoaded();
  const publicCfg = loadPublicConfig(process.env);
  const manifest = readDeploymentsManifest();

  const oracleId = publicCfg.tripbarContracts.oracleId ?? manifest?.contracts.tripbarOracle ?? null;
  const chaosFeedId =
    publicCfg.tripbarContracts.chaosFeedId ?? manifest?.contracts.tripbarChaosFeed ?? null;
  const blendProbeId =
    publicCfg.tripbarContracts.blendProbeId ?? manifest?.contracts.tripbarBlendProbe ?? null;

  let initialTelemetry: TelemetryResponse | null = null;
  let initialError: string | null = null;

  try {
    initialTelemetry = await getTelemetrySnapshot({ env: process.env });
  } catch (error) {
    initialError = error instanceof Error ? error.message : String(error);
  }

  return (
    <TripbarConsoleShell
      initialTelemetry={initialTelemetry}
      initialError={initialError}
      initialProofs={manifest?.bootstrapTransactions ?? []}
      oracleId={oracleId}
      chaosFeedId={chaosFeedId}
      blendProbeId={blendProbeId}
    />
  );
}
