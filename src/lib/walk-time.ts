import { haversineMeters } from "@/lib/geo";

export const WALK_METERS_PER_MINUTE = 80;
export const WALK_CACHE_TTL_MS = 60 * 60 * 1000;
export const OSRM_TIMEOUT_MS = 3500;
export const MAX_WALK_ORIGINS = 24;
const MAX_REALISTIC_WALK_MPS = 2.5;
const OSRM_BASE = "https://router.project-osrm.org";

export type WalkPoint = { lat: number; lng: number };

export type WalkRoute = {
  distanceMeters: number;
  durationSeconds: number | null;
  minutes: number;
};

type CacheEntry = {
  expiresAt: number;
  route: WalkRoute;
};

const walkCache = new Map<string, CacheEntry>();

export function roundCoord(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function walkCacheKey(from: WalkPoint, to: WalkPoint): string {
  return `${roundCoord(from.lat)},${roundCoord(from.lng)}>${roundCoord(to.lat)},${roundCoord(to.lng)}`;
}

export function isValidCoord(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function walkingMinutesFromRoute(
  distanceMeters: number,
  durationSeconds?: number | null,
): number | null {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return null;
  const realistic = Math.max(1, Math.round(distanceMeters / WALK_METERS_PER_MINUTE));
  if (durationSeconds == null || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return realistic;
  }
  const speedMps = distanceMeters / durationSeconds;
  if (speedMps > MAX_REALISTIC_WALK_MPS) return realistic;
  return Math.max(realistic, Math.max(1, Math.round(durationSeconds / 60)));
}

export function formatWalkMiles(distanceMeters: number): string {
  return (distanceMeters / 1609.344).toFixed(1);
}

export function formatWalkLabel(
  minutes: number,
  distanceMeters: number,
  destinationName: string,
): string {
  return `~${minutes} min walk (${formatWalkMiles(distanceMeters)} mi) to ${destinationName}`;
}

export function readWalkCache(from: WalkPoint, to: WalkPoint, now = Date.now()): WalkRoute | null {
  const key = walkCacheKey(from, to);
  const hit = walkCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= now) {
    walkCache.delete(key);
    return null;
  }
  return hit.route;
}

export function writeWalkCache(from: WalkPoint, to: WalkPoint, route: WalkRoute, now = Date.now()): void {
  walkCache.set(walkCacheKey(from, to), { expiresAt: now + WALK_CACHE_TTL_MS, route });
}

export function clearWalkCache(): void {
  walkCache.clear();
}

function osrmCoord(point: WalkPoint): string {
  return `${roundCoord(point.lng)},${roundCoord(point.lat)}`;
}

async function fetchOsrm(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OSRM_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`OSRM ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export function walkRouteReliable(route: WalkRoute, from: WalkPoint, to: WalkPoint): boolean {
  const straight = haversineMeters(from.lat, from.lng, to.lat, to.lng);
  if (!Number.isFinite(route.distanceMeters) || route.distanceMeters < 0) return false;
  const limit = Math.max(straight * 2.8, straight + 350);
  return route.distanceMeters <= limit;
}

function routeFromOsrm(distanceMeters: unknown, durationSeconds: unknown): WalkRoute | null {
  const distance = typeof distanceMeters === "number" ? distanceMeters : Number(distanceMeters);
  const duration =
    durationSeconds == null ? null : typeof durationSeconds === "number" ? durationSeconds : Number(durationSeconds);
  const minutes = walkingMinutesFromRoute(distance, duration);
  if (minutes == null) return null;
  return {
    distanceMeters: distance,
    durationSeconds: duration != null && Number.isFinite(duration) ? duration : null,
    minutes,
  };
}

export async function lookupWalkRoute(from: WalkPoint, to: WalkPoint): Promise<WalkRoute | null> {
  const cached = readWalkCache(from, to);
  if (cached) return cached;
  const url = `${OSRM_BASE}/route/v1/foot/${osrmCoord(from)};${osrmCoord(to)}?overview=false`;
  const payload = (await fetchOsrm(url)) as {
    code?: string;
    routes?: Array<{ distance?: number; duration?: number }>;
  };
  if (payload.code !== "Ok" || !payload.routes?.[0]) return null;
  const route = routeFromOsrm(payload.routes[0].distance, payload.routes[0].duration);
  if (!route || !walkRouteReliable(route, from, to)) return null;
  writeWalkCache(from, to, route);
  return route;
}

export async function lookupWalkRoutes(origins: WalkPoint[], destination: WalkPoint): Promise<Array<WalkRoute | null>> {
  const results: Array<WalkRoute | null> = origins.map((origin) => readWalkCache(origin, destination));
  const missing = origins
    .map((origin, index) => ({ origin, index }))
    .filter((item) => !results[item.index]);
  if (!missing.length) return results;

  if (missing.length === 1) {
    results[missing[0].index] = await lookupWalkRoute(missing[0].origin, destination);
    return results;
  }

  try {
    const coords = [...missing.map((item) => item.origin), destination].map(osrmCoord).join(";");
    const sources = missing.map((_, index) => index).join(";");
    const destinationIndex = missing.length;
    const url = `${OSRM_BASE}/table/v1/foot/${coords}?sources=${sources}&destinations=${destinationIndex}&annotations=duration,distance`;
    const payload = (await fetchOsrm(url)) as {
      code?: string;
      durations?: Array<Array<number | null>>;
      distances?: Array<Array<number | null>>;
    };
    if (payload.code !== "Ok" || !payload.distances) throw new Error("OSRM table failed");
    missing.forEach((item, row) => {
      const route = routeFromOsrm(payload.distances?.[row]?.[0], payload.durations?.[row]?.[0]);
      const reliable = route && walkRouteReliable(route, item.origin, destination) ? route : null;
      if (reliable) writeWalkCache(item.origin, destination, reliable);
      results[item.index] = reliable;
    });
    return results;
  } catch {
    const fallback = await Promise.all(
      missing.map(async (item) => {
        try {
          return await lookupWalkRoute(item.origin, destination);
        } catch {
          return null;
        }
      }),
    );
    missing.forEach((item, index) => {
      results[item.index] = fallback[index];
    });
    return results;
  }
}
