import { getCurbData } from "@/lib/curb-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const payload = await getCurbData();
  return Response.json(payload, {
    headers: {
      "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
      "X-Curb-Source": payload.source,
      "X-Fetched-At": payload.fetchedAt,
      "X-Cache-Age": String(payload.cacheAgeSec),
    },
  });
}
