/** Congress Avenue and 6th Street, the downtown overview center. */
export const DOWNTOWN_CENTER = { lat: 30.2677, lng: -97.7426 } as const;
export const DOWNTOWN_ZOOM = 15;
export const AUSTIN_RADIUS_M = 40000;

export const DOWNTOWN_BBOX = {
  south: 30.26,
  north: 30.278,
  west: -97.752,
  east: -97.734,
} as const;

/** Parking-zone and space fetch box covering downtown, South Congress, and West 6th. */
export const CURB_BBOX = {
  south: 30.242,
  north: 30.28,
  west: -97.762,
  east: -97.734,
} as const;

export const NEARBY_RADIUS_M = 80;

export function haversineMeters(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * sinLng * sinLng;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1609.344).toFixed(1)} mi`;
}

export function formatStraightLine(meters: number): string {
  if (meters < 1000) return `~${Math.round(meters)} m straight-line`;
  return `${(meters / 1609.344).toFixed(1)} mi straight-line`;
}

/** Midpoint along the longest LineString of a curb-zone polyline. Coordinates are [lng, lat]. */
export function polylineMidpoint(
  coordinates: [number, number][][],
): { lat: number; lng: number } | null {
  let bestLine: [number, number][] | null = null;
  let bestLength = -1;
  for (const line of coordinates) {
    if (!line.length) continue;
    let length = 0;
    for (let i = 1; i < line.length; i += 1) {
      length += haversineMeters(line[i - 1][1], line[i - 1][0], line[i][1], line[i][0]);
    }
    if (length > bestLength) {
      bestLength = length;
      bestLine = line;
    }
  }
  if (!bestLine) return null;
  if (bestLine.length === 1 || bestLength <= 0) {
    return { lat: bestLine[0][1], lng: bestLine[0][0] };
  }
  const halfway = bestLength / 2;
  let walked = 0;
  for (let i = 1; i < bestLine.length; i += 1) {
    const [lng1, lat1] = bestLine[i - 1];
    const [lng2, lat2] = bestLine[i];
    const segment = haversineMeters(lat1, lng1, lat2, lng2);
    if (walked + segment >= halfway) {
      const t = segment === 0 ? 0 : (halfway - walked) / segment;
      return { lat: lat1 + (lat2 - lat1) * t, lng: lng1 + (lng2 - lng1) * t };
    }
    walked += segment;
  }
  const last = bestLine[bestLine.length - 1];
  return { lat: last[1], lng: last[0] };
}

export function prettyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b([a-z])/g, (letter) => letter.toUpperCase())
    .replace(/\bSt\b/g, "St")
    .replace(/\bAve\b/g, "Ave")
    .replace(/\bBlvd\b/g, "Blvd")
    .replace(/\bOmni\b/g, "Omni")
    .replace(/\bIh\b/g, "IH")
    .replace(/\bSvrd\b/g, "Svrd");
}

export function inDowntownBox(lat: number, lng: number): boolean {
  return (
    lat >= DOWNTOWN_BBOX.south &&
    lat <= DOWNTOWN_BBOX.north &&
    lng >= DOWNTOWN_BBOX.west &&
    lng <= DOWNTOWN_BBOX.east
  );
}

export function inCurbBox(lat: number, lng: number): boolean {
  return (
    lat >= CURB_BBOX.south &&
    lat <= CURB_BBOX.north &&
    lng >= CURB_BBOX.west &&
    lng <= CURB_BBOX.east
  );
}

export function nearAustin(lat: number, lng: number): boolean {
  return haversineMeters(lat, lng, DOWNTOWN_CENTER.lat, DOWNTOWN_CENTER.lng) <= AUSTIN_RADIUS_M;
}
