import { NextRequest } from "next/server";
import {
  isValidCoord,
  lookupWalkRoute,
  lookupWalkRoutes,
  MAX_WALK_ORIGINS,
  type WalkPoint,
} from "@/lib/walk-time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseNumber(value: string | null): number | null {
  if (value == null || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parsePoint(latValue: string | null, lngValue: string | null): WalkPoint | null {
  const lat = parseNumber(latValue);
  const lng = parseNumber(lngValue);
  if (lat == null || lng == null || !isValidCoord(lat, lng)) return null;
  return { lat, lng };
}

function parseOrigins(raw: string | null): WalkPoint[] | null {
  if (!raw) return null;
  const parts = raw.split(";").map((part) => part.trim()).filter(Boolean);
  if (!parts.length || parts.length > MAX_WALK_ORIGINS) return null;
  const origins: WalkPoint[] = [];
  for (const part of parts) {
    const [latText, lngText] = part.split(",");
    const point = parsePoint(latText ?? null, lngText ?? null);
    if (!point) return null;
    origins.push(point);
  }
  return origins;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const destination = parsePoint(params.get("toLat"), params.get("toLng"));
  if (!destination) {
    return Response.json({ error: "Destination coordinates are required." }, { status: 400 });
  }

  const originsParam = params.get("origins");
  if (originsParam != null) {
    const origins = parseOrigins(originsParam);
    if (!origins) {
      return Response.json({ error: "Origins must be 1 to 24 valid lat,lng pairs." }, { status: 400 });
    }
    try {
      const routes = await lookupWalkRoutes(origins, destination);
      return Response.json({
        results: origins.map((origin, index) => {
          const route = routes[index];
          return route
            ? {
                fromLat: origin.lat,
                fromLng: origin.lng,
                ok: true,
                minutes: route.minutes,
                distanceMeters: route.distanceMeters,
              }
            : { fromLat: origin.lat, fromLng: origin.lng, ok: false };
        }),
      });
    } catch {
      return Response.json({
        results: origins.map((origin) => ({ fromLat: origin.lat, fromLng: origin.lng, ok: false })),
      });
    }
  }

  const origin = parsePoint(params.get("fromLat"), params.get("fromLng"));
  if (!origin) {
    return Response.json({ error: "Origin coordinates are required." }, { status: 400 });
  }

  try {
    const route = await lookupWalkRoute(origin, destination);
    if (!route) return Response.json({ ok: false });
    return Response.json({
      ok: true,
      minutes: route.minutes,
      distanceMeters: route.distanceMeters,
    });
  } catch {
    return Response.json({ ok: false });
  }
}
