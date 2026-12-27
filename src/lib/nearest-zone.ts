import type { CurbSpace, CurbZone } from "@/lib/curb";
import { haversineMeters } from "@/lib/geo";

export function nearestZoneForSpace(
  space: CurbSpace,
  zones: CurbZone[],
  maxMeters = 45,
): CurbZone | null {
  let bestMatch: CurbZone | null = null;
  let bestMatchDist = maxMeters;
  let bestAny: CurbZone | null = null;
  let bestAnyDist = maxMeters;

  for (const zone of zones) {
    for (const line of zone.coordinates) {
      for (const [lng, lat] of line) {
        const dist = haversineMeters(space.lat, space.lng, lat, lng);
        if (dist < bestAnyDist) {
          bestAnyDist = dist;
          bestAny = zone;
        }
        if (zone.category === space.category && dist < bestMatchDist) {
          bestMatchDist = dist;
          bestMatch = zone;
        }
      }
    }
  }

  return bestMatch ?? bestAny;
}
