import { NextRequest } from "next/server";
import { parseCityId } from "@/cities";
import { getCurbData } from "@/lib/curb-cache";
import { getSeattleCurbData } from "@/lib/seattle-curb-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const cityId = parseCityId(request.nextUrl.searchParams.get("city"));
  const started = Date.now();
  const payload = cityId === "seattle" ? await getSeattleCurbData() : await getCurbData();
  const loadMs = Date.now() - started;
  return Response.json(payload, {
    headers: {
      "Cache-Control":
        payload.source === "fallback" ? "no-store" : "public, max-age=60, stale-while-revalidate=300",
      "X-Curb-Source": payload.source,
      "X-Fetched-At": payload.fetchedAt,
      "X-Cache-Age": String(payload.cacheAgeSec),
      "X-Load-Ms": String(loadMs),
      "X-City": cityId,
    },
  });
}
