import {
  InvalidWebhookUrlError,
  runKeeperCycle,
  validateWebhookUrl,
} from "@tripbar/stellar-client/keeper";
import { NextResponse } from "next/server";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KeeperPostBodySchema = z.object({
  webhookUrl: z.string().trim().max(512).optional(),
  dryRun: z.boolean().optional(),
});

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (cronSecret) {
    const authHeader = request.headers.get("authorization");
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized cron invocation." }, { status: 401 });
    }
  }

  try {
    const report = await runKeeperCycle({
      env: process.env,
      executeOnChain: Boolean(process.env.RELAYER_SECRET_KEYS?.trim()),
    });
    return NextResponse.json(report, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: `Keeper cycle failed: ${message}` }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let body: z.infer<typeof KeeperPostBodySchema>;
  try {
    const raw: unknown = await request.json();
    body = KeeperPostBodySchema.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid keeper request payload." }, { status: 400 });
  }

  const webhookUrl = body.webhookUrl && body.webhookUrl.length > 0 ? body.webhookUrl : null;
  if (webhookUrl !== null) {
    try {
      validateWebhookUrl(webhookUrl);
    } catch (error) {
      const message =
        error instanceof InvalidWebhookUrlError ? error.message : "Invalid webhook URL.";
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }

  try {
    // Public POST checks live feeds & optionally tests user's SSRF-validated HTTPS webhook without draining relayer gas.
    const report = await runKeeperCycle({
      env: process.env,
      webhookUrl,
      executeOnChain: false,
    });
    return NextResponse.json(report, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: `Keeper check failed: ${message}` }, { status: 500 });
  }
}
