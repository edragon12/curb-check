import { FALLBACK_ZONE_TYPES } from "@/data/fallback-zones";
import { categorizeCurb, type CurbSpace, type CurbZone } from "@/lib/curb";
import { haversineMeters, NEARBY_RADIUS_M } from "@/lib/geo";

export function nearbyCurbCounts(
  lat: number,
  lng: number,
  spaces: CurbSpace[],
  zones: CurbZone[],
  cameraId: string,
): {
  meteredSpaces: number;
  restrictedSpaces: number;
  nearbySpaces: number;
  zoneTypes: string[];
  fromLive: boolean;
} {
  if (spaces.length) {
    const nearby = spaces.filter(
      (space) => haversineMeters(lat, lng, space.lat, space.lng) <= NEARBY_RADIUS_M,
    );
    const meteredSpaces = nearby.filter((space) => space.category === "metered").length;
    const restrictedSpaces = nearby.filter(
      (space) => space.category === "noparking" || space.category === "valet" || space.category === "loading",
    ).length;
    const zoneTypes = [
      ...new Set(
        zones
          .filter((zone) =>
            zone.coordinates.some((line) =>
              line.some(([zoneLng, zoneLat]) => haversineMeters(lat, lng, zoneLat, zoneLng) <= NEARBY_RADIUS_M),
            ),
          )
          .map((zone) => zone.parkingType),
      ),
    ];
    return {
      meteredSpaces,
      restrictedSpaces,
      nearbySpaces: nearby.length,
      zoneTypes,
      fromLive: true,
    };
  }

  const fallback = FALLBACK_ZONE_TYPES[cameraId] ?? [];
  const meteredSpaces = fallback.filter((type) => categorizeCurb(type) === "metered").length * 4;
  const restrictedSpaces = fallback.filter((type) => {
    const category = categorizeCurb(type);
    return category === "noparking" || category === "valet" || category === "loading";
  }).length * 2;
  return {
    meteredSpaces,
    restrictedSpaces,
    nearbySpaces: meteredSpaces + restrictedSpaces,
    zoneTypes: fallback,
    fromLive: false,
  };
}
