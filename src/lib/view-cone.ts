const EARTH_M = 6371000;

export const VIEW_CONE_SPREAD_DEG = 45;
export const VIEW_CONE_REACH_M = 62;

export function offsetLngLat(
  lat: number,
  lng: number,
  bearingDeg: number,
  meters: number,
): [number, number] {
  const angular = meters / EARTH_M;
  const bearing = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lng1 = (lng * Math.PI) / 180;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    );
  return [(((lng2 * 180) / Math.PI + 540) % 360) - 180, (lat2 * 180) / Math.PI];
}

export function viewConeRing(
  lat: number,
  lng: number,
  bearingDeg: number,
  spreadDeg = VIEW_CONE_SPREAD_DEG,
  reachM = VIEW_CONE_REACH_M,
  steps = 16,
): [number, number][] {
  const start = bearingDeg - spreadDeg / 2;
  const ring: [number, number][] = [[lng, lat]];
  for (let i = 0; i <= steps; i += 1) {
    ring.push(offsetLngLat(lat, lng, start + (spreadDeg * i) / steps, reachM));
  }
  ring.push([lng, lat]);
  return ring;
}
