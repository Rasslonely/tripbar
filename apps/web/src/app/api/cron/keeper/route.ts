import { defaultKeeperGet, defaultKeeperPost } from "@/lib/keeper-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return defaultKeeperGet(request);
}

export async function POST(request: Request): Promise<Response> {
  return defaultKeeperPost(request);
}
