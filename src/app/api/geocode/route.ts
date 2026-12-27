import { NextRequest } from "next/server";
import { parseCityId } from "@/cities";
import { geocodeCity } from "@/lib/geocode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q") ?? "";
  const cityId = parseCityId(request.nextUrl.searchParams.get("city"));
  if (query.trim().length < 2) {
    return Response.json({ results: [] });
  }
  if (query.trim().length > 80) {
    return Response.json({ error: "Search is too long.", results: [] }, { status: 400 });
  }

  try {
    const results = await geocodeCity(query, cityId);
    return Response.json(
      { results },
      {
        headers: {
          "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
        },
      },
    );
  } catch {
    return Response.json(
      { results: [], error: "Place search is unavailable right now." },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
