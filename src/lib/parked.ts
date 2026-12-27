export type ParkedSpot = {
  kind: "camera" | "garage";
  id: string;
  label: string;
  lat: number;
  lng: number;
  directionsQuery?: string;
  parkedAt: number;
  durationHours: number;
  departureTime: string | null;
};

export const PARKED_KEY = "curb-check.parked-spot";

export function readParkedSpot(): ParkedSpot | null {
  try {
    const raw = window.localStorage.getItem(PARKED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ParkedSpot & { durationPlus?: boolean };
    if (!parsed || (parsed.kind !== "camera" && parsed.kind !== "garage")) return null;
    if (!parsed.id || !parsed.label || !Number.isFinite(parsed.lat) || !Number.isFinite(parsed.lng)) return null;
    if (!Number.isFinite(parsed.parkedAt)) return null;
    return {
      kind: parsed.kind,
      id: parsed.id,
      label: parsed.label,
      lat: parsed.lat,
      lng: parsed.lng,
      directionsQuery: parsed.directionsQuery,
      parkedAt: parsed.parkedAt,
      durationHours: Number.isFinite(parsed.durationHours) ? parsed.durationHours : 2,
      departureTime: typeof parsed.departureTime === "string" ? parsed.departureTime : null,
    };
  } catch {
    return null;
  }
}

export function writeParkedSpot(spot: ParkedSpot | null) {
  try {
    if (!spot) window.localStorage.removeItem(PARKED_KEY);
    else window.localStorage.setItem(PARKED_KEY, JSON.stringify(spot));
  } catch {
    // Private mode can block localStorage; the banner still works for this session if state is kept.
  }
}
