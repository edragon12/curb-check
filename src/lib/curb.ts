export type CurbCategory =
  | "metered"
  | "valet"
  | "loading"
  | "ada"
  | "noparking"
  | "other";

export type CurbZone = {
  id: string;
  blockName: string;
  parkingType: string;
  hours: string;
  timeLimit: string;
  spaces: string;
  restrictions: string;
  description: string;
  mobilePayId: string;
  category: CurbCategory;
  coordinates: [number, number][][];
  observedAt?: string;
};

export type CurbSpace = {
  id: string;
  parkingType: string;
  category: CurbCategory;
  lat: number;
  lng: number;
};

export type CurbPayload = {
  source: "live" | "stale" | "fallback";
  fetchedAt: string;
  cacheAgeSec: number;
  zones: CurbZone[];
  spaces: CurbSpace[];
  message?: string;
  paymentNote?: string;
  partial?: boolean;
  lastIngestAt?: string | null;
  newestObservedAt?: string | null;
  health?: {
    fetchedAt: string | null;
    newestObservedAt: string | null;
    source: string | null;
    recordCount: number;
    staleCount: number;
    staleProportion: number;
  };
};

export const CURB_COLORS: Record<CurbCategory, string> = {
  metered: "#2B6CB0",
  valet: "#7C3AED",
  loading: "#D97706",
  ada: "#0F766E",
  noparking: "#C2410C",
  other: "#78716C",
};

export const CURB_LABELS: Record<CurbCategory, string> = {
  metered: "Metered / paid",
  valet: "Valet",
  loading: "Loading / service",
  ada: "ADA",
  noparking: "No parking",
  other: "Other",
};

export function categorizeCurb(type: string): CurbCategory {
  const value = type.toLowerCase();
  if (value.includes("ada")) return "ada";
  if (value.includes("valet")) return "valet";
  if (
    value.includes("no parking") ||
    value.includes("police") ||
    value.includes("bus stop") ||
    value.includes("bicycle")
  ) {
    return "noparking";
  }
  if (
    value.includes("loading") ||
    value.includes("commercial") ||
    value.includes("customer service") ||
    value.includes("pedicab") ||
    value.includes("special reserved")
  ) {
    return "loading";
  }
  if (
    value.includes("paystation") ||
    value.includes("mobile pay") ||
    value.includes("time limited") ||
    value.includes("unrestricted") ||
    value.includes("residential")
  ) {
    return "metered";
  }
  return "other";
}

export function isMeteredType(type: string): boolean {
  const category = categorizeCurb(type);
  return category === "metered";
}

type GeoJsonGeometry =
  | { type: "Point"; coordinates: [number, number] }
  | { type: "LineString"; coordinates: [number, number][] }
  | { type: "MultiLineString"; coordinates: [number, number][][] };

function asLines(geometry: GeoJsonGeometry | undefined): [number, number][][] {
  if (!geometry) return [];
  if (geometry.type === "LineString") return [geometry.coordinates];
  if (geometry.type === "MultiLineString") return geometry.coordinates;
  return [];
}

export function parseZone(raw: Record<string, unknown>): CurbZone | null {
  const geometry = raw._geometry as GeoJsonGeometry | undefined;
  const coordinates = asLines(geometry);
  if (!coordinates.length) return null;
  const parkingType = String(raw.parking_type ?? "Other");
  return {
    id: String(raw.parking_zone_id ?? raw.objectid ?? ""),
    blockName: String(raw.block_name ?? "Unknown block"),
    parkingType,
    hours: String(raw.hours_of_operation ?? "Hours not listed"),
    timeLimit: String(raw.time_limit ?? "Not listed"),
    spaces: String(raw.parking_spaces ?? "—"),
    restrictions: String(raw.all_restriction_types ?? parkingType),
    description: String(raw.zone_description ?? ""),
    mobilePayId: String(raw.mobile_pay_id ?? ""),
    category: categorizeCurb(parkingType),
    coordinates,
  };
}

export function parseSpace(raw: Record<string, unknown>): CurbSpace | null {
  const geometry = raw._geometry as GeoJsonGeometry | undefined;
  if (!geometry || geometry.type !== "Point") return null;
  const [lng, lat] = geometry.coordinates;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const parkingType = String(raw.parking_space_type ?? "Other");
  return {
    id: String(raw.parking_space_id ?? raw.objectid ?? ""),
    parkingType,
    category: categorizeCurb(parkingType),
    lat,
    lng,
  };
}
