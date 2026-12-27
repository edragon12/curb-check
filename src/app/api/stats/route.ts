import { loadUsageStats } from "@/lib/usage-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const stats = await loadUsageStats();
  return Response.json(stats, {
    headers: { "Cache-Control": "no-store" },
  });
}
