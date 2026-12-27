export type MapStyle = "light" | "dark" | "satellite";

export const MAP_STYLE_KEY = "curb-check.map-style";

export const MAP_STYLE_OPTIONS: { id: MapStyle; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "satellite", label: "Satellite" },
];

export function isMapStyle(value: string | null): value is MapStyle {
  return value === "light" || value === "dark" || value === "satellite";
}

export function readMapStyle(): MapStyle {
  try {
    const stored = window.localStorage.getItem(MAP_STYLE_KEY);
    if (isMapStyle(stored)) return stored;
  } catch {
    // Private mode can block localStorage.
  }
  return "light";
}

export function writeMapStyle(style: MapStyle) {
  try {
    window.localStorage.setItem(MAP_STYLE_KEY, style);
  } catch {
    // Ignore storage failures; the in-memory choice still applies.
  }
}

export function streetViewUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;
}
