export type MapsProvider = "apple" | "google";

export const MAPS_PREF_KEY = "curb-check.maps-provider";

export function isApplePlatform(userAgent = "", platform = "", maxTouchPoints = 0): boolean {
  if (/iPhone|iPad|iPod|Macintosh|Mac OS X/i.test(userAgent)) return true;
  if (platform === "MacIntel" && maxTouchPoints > 1) return true;
  return platform === "MacIntel" || platform === "MacPPC";
}

export function isIOS(userAgent = "", platform = "", maxTouchPoints = 0): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  return platform === "MacIntel" && maxTouchPoints > 1;
}

export function isAndroid(userAgent = ""): boolean {
  return /Android/i.test(userAgent);
}

export function defaultMapsProvider(
  userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent,
  platform = typeof navigator === "undefined" ? "" : navigator.platform,
  maxTouchPoints = typeof navigator === "undefined" ? 0 : navigator.maxTouchPoints,
): MapsProvider {
  return isApplePlatform(userAgent, platform, maxTouchPoints) ? "apple" : "google";
}

export function readMapsProvider(): MapsProvider {
  try {
    const stored = window.localStorage.getItem(MAPS_PREF_KEY);
    if (stored === "apple" || stored === "google") return stored;
  } catch {
    // Private mode can block localStorage; fall through to the platform default.
  }
  return defaultMapsProvider();
}

export function writeMapsProvider(provider: MapsProvider) {
  try {
    window.localStorage.setItem(MAPS_PREF_KEY, provider);
  } catch {
    // Ignore storage failures; the in-memory choice still applies for this session.
  }
}

export function mapsProviderLabel(provider: MapsProvider): string {
  return provider === "apple" ? "Apple Maps" : "Google Maps";
}

export function directionsUrl(
  provider: MapsProvider,
  lat: number,
  lng: number,
  label?: string,
): string {
  return drivingDirectionsUrl(provider, lat, lng, label);
}

export function walkingDirectionsUrl(provider: MapsProvider, lat: number, lng: number): string {
  const dest = `${lat},${lng}`;
  if (provider === "apple") {
    return `https://maps.apple.com/?daddr=${dest}&dirflg=w`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=walking`;
}

export function drivingDirectionsUrl(
  provider: MapsProvider,
  lat: number,
  lng: number,
  label?: string,
): string {
  void label;
  const dest = `${lat},${lng}`;
  if (provider === "apple") {
    return `https://maps.apple.com/?daddr=${dest}&dirflg=d`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
}

export function directionsQueryUrl(provider: MapsProvider, query: string): string {
  if (provider === "apple") {
    return `https://maps.apple.com/?daddr=${encodeURIComponent(query)}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`;
}

export function parkAtxUrl(
  userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent,
  platform = typeof navigator === "undefined" ? "" : navigator.platform,
  maxTouchPoints = typeof navigator === "undefined" ? 0 : navigator.maxTouchPoints,
): string {
  if (isIOS(userAgent, platform, maxTouchPoints)) {
    return "https://apps.apple.com/us/app/park-atx/id599321309";
  }
  if (isAndroid(userAgent)) {
    return "https://play.google.com/store/apps/details?id=com.parkgenius.ParkGenius";
  }
  return "https://www.parkatxapp.com/";
}

export function zonePoint(
  coordinates: [number, number][][],
  space?: { lat: number; lng: number },
): { lat: number; lng: number } | null {
  if (space) return { lat: space.lat, lng: space.lng };
  const first = coordinates[0]?.[0];
  if (!first) return null;
  return { lat: first[1], lng: first[0] };
}
