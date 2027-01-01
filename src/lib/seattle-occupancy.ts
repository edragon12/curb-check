import { formatAge } from "@/lib/chicago-time";
import type { CurbCategory, CurbSpace, CurbZone } from "@/lib/curb";

export const SEATTLE_PAID_AREAS = [
  "Commercial Core",
  "Belltown",
  "Pioneer Square",
  "South Lake Union",
  "Pike-Pine",
  "Denny Triangle",
  "Capitol Hill",
  "Chinatown/ID",
  "Uptown",
] as const;

export type SeattleOccupancyRow = {
  occupancydatetime?: unknown;
  paidoccupancy?: unknown;
  blockfacename?: unknown;
  sideofstreet?: unknown;
  sourceelementkey?: unknown;
  parkingtimelimitcategory?: unknown;
  parkingspacecount?: unknown;
  paidparkingarea?: unknown;
  paidparkingsubarea?: unknown;
  parkingcategory?: unknown;
  location?: unknown;
};

export type SeattleOccupancy = {
  elementKey: string;
  blockName: string;
  side: string;
  area: string;
  subarea: string;
  category: string;
  timeLimitMinutes: number | null;
  spaceCount: number | null;
  paidOccupancy: number | null;
  observedAt: string;
  lat: number | null;
  lng: number | null;
};

export type SeattleCurbSpaceRecord = {
  elementKey: string;
  paidArea: string;
  side: string;
  blockId: string;
  timeLimit: string;
  spaceType: string;
  category: string;
  path: [number, number][];
};

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseSdotPoint(location: unknown): { lat: number; lng: number } | null {
  const text = asText(location);
  const match = text.match(/POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)/i);
  if (!match) return null;
  const lng = Number(match[1]);
  const lat = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

/** SDOT occupancy timestamps are Seattle local clock values without an offset. */
export function seattleLocalToDate(stamp: string): Date | null {
  const match = stamp.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? "0");
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset = seattleOffsetMs(new Date(utcGuess));
  return new Date(utcGuess - offset);
}

function seattleOffsetMs(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"), read("second"));
  return asUtc - date.getTime();
}

export function formatSeattleStamp(stamp: string): string {
  const date = seattleLocalToDate(stamp);
  if (!date) return stamp;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function occupancyRatio(paid: number | null, spaces: number | null): number | null {
  if (paid == null || spaces == null || spaces <= 0 || paid < 0) return null;
  return paid / spaces;
}

export function formatOccupancyRatio(paid: number | null, spaces: number | null): string {
  const ratio = occupancyRatio(paid, spaces);
  if (ratio == null || paid == null || spaces == null) return "SDOT paid occupancy unavailable";
  const pct = Math.round(ratio * 100);
  return `SDOT paid occupancy ${paid}/${spaces} (${pct}%)`;
}

export function formatOccupancyFreshness(stamp: string, now = Date.now()): string {
  const date = seattleLocalToDate(stamp);
  if (!date) return "SDOT occupancy timestamp unavailable";
  const age = formatAge(now - date.getTime());
  return `SDOT paid-occupancy snapshot as of ${formatSeattleStamp(stamp)} PT (${age}). This is not a real-time curb count.`;
}

export function parseOccupancyRow(row: SeattleOccupancyRow): SeattleOccupancy | null {
  const elementKey = asText(row.sourceelementkey);
  const observedAt = asText(row.occupancydatetime);
  const blockName = asText(row.blockfacename);
  if (!elementKey || !observedAt || !blockName) return null;
  const point = parseSdotPoint(row.location);
  return {
    elementKey,
    blockName,
    side: asText(row.sideofstreet),
    area: asText(row.paidparkingarea),
    subarea: asText(row.paidparkingsubarea),
    category: asText(row.parkingcategory) || "Paid Parking",
    timeLimitMinutes: asNumber(row.parkingtimelimitcategory),
    spaceCount: asNumber(row.parkingspacecount),
    paidOccupancy: asNumber(row.paidoccupancy),
    observedAt,
    lat: point?.lat ?? null,
    lng: point?.lng ?? null,
  };
}

export function latestOccupancyByElement(rows: SeattleOccupancyRow[]): SeattleOccupancy[] {
  const latest = new Map<string, SeattleOccupancy>();
  for (const row of rows) {
    const parsed = parseOccupancyRow(row);
    if (!parsed) continue;
    const current = latest.get(parsed.elementKey);
    if (!current || parsed.observedAt > current.observedAt) latest.set(parsed.elementKey, parsed);
  }
  return [...latest.values()];
}

function shortLine(lat: number, lng: number): [number, number][] {
  return [
    [lng - 0.00008, lat],
    [lng + 0.00008, lat],
  ];
}

function timeLimitLabel(minutes: number | null, fallback = ""): string {
  if (minutes != null && minutes > 0) return `${minutes} min`;
  const trimmed = fallback.trim();
  if (trimmed && trimmed !== "0") return /^\d+$/.test(trimmed) ? `${trimmed} min` : trimmed;
  return "Not listed";
}

function categoryFor(spaceType: string, parkingCategory: string): CurbCategory {
  const value = `${spaceType} ${parkingCategory}`.toLowerCase();
  if (value.includes("paid") || value.includes("pay")) return "metered";
  return "other";
}

export function occupancyToZone(occupancy: SeattleOccupancy, paths?: [number, number][][]): CurbZone {
  const coordinates =
    paths && paths.length
      ? paths
      : occupancy.lat != null && occupancy.lng != null
        ? [shortLine(occupancy.lat, occupancy.lng)]
        : [];
  const freshness = formatOccupancyFreshness(occupancy.observedAt);
  return {
    id: `sea-${occupancy.elementKey}`,
    blockName: occupancy.side ? `${occupancy.blockName} · ${occupancy.side} side` : occupancy.blockName,
    parkingType: occupancy.category || "Paid Parking",
    hours: "Paid hours unverified — check posted signs",
    timeLimit: timeLimitLabel(occupancy.timeLimitMinutes),
    spaces: occupancy.spaceCount == null ? "Not listed" : String(occupancy.spaceCount),
    restrictions: formatOccupancyRatio(occupancy.paidOccupancy, occupancy.spaceCount),
    description: `${freshness} Seattle curb views are not street-verified.`,
    mobilePayId: "",
    category: categoryFor("", occupancy.category),
    coordinates,
    observedAt: occupancy.observedAt,
  };
}

export function occupancyToSpace(occupancy: SeattleOccupancy): CurbSpace | null {
  if (occupancy.lat == null || occupancy.lng == null) return null;
  return {
    id: `sea-${occupancy.elementKey}`,
    parkingType: occupancy.category || "Paid Parking",
    category: "metered",
    lat: occupancy.lat,
    lng: occupancy.lng,
  };
}

export function curbSpacesToZones(
  spaces: SeattleCurbSpaceRecord[],
  occupancyByKey: Map<string, SeattleOccupancy>,
): { zones: CurbZone[]; points: CurbSpace[] } {
  const grouped = new Map<string, SeattleCurbSpaceRecord[]>();
  for (const space of spaces) {
    if (!space.elementKey || space.path.length < 2) continue;
    const list = grouped.get(space.elementKey) ?? [];
    list.push(space);
    grouped.set(space.elementKey, list);
  }

  const zones: CurbZone[] = [];
  const points: CurbSpace[] = [];
  const seen = new Set<string>();

  for (const [elementKey, group] of grouped) {
    const occupancy = occupancyByKey.get(elementKey);
    const first = group[0];
    const paths = group.map((space) => space.path);
    const mid = paths[0]?.[Math.floor((paths[0]?.length ?? 1) / 2)];
    if (occupancy) {
      zones.push(occupancyToZone(occupancy, paths));
      const point = occupancyToSpace(occupancy);
      if (point) points.push(point);
      else if (mid) {
        points.push({
          id: `sea-${elementKey}`,
          parkingType: occupancy.category || "Paid Parking",
          category: "metered",
          lat: mid[1],
          lng: mid[0],
        });
      }
    } else {
      zones.push({
        id: `sea-${elementKey}`,
        blockName: `${first.paidArea || "Seattle"} paid curb block ${first.blockId || elementKey} · ${first.side || "side unverified"}`,
        parkingType: first.spaceType || "Paid Parking",
        hours: "Paid hours unverified — check posted signs",
        timeLimit: timeLimitLabel(null, first.timeLimit),
        spaces: String(group.length),
        restrictions: "SDOT paid occupancy not in the latest published snapshot for this block",
        description: "Seattle curb views are not street-verified. Check posted signs.",
        mobilePayId: "",
        category: categoryFor(first.spaceType, first.category),
        coordinates: paths,
      });
      if (mid) {
        points.push({
          id: `sea-${elementKey}`,
          parkingType: first.spaceType || "Paid Parking",
          category: "metered",
          lat: mid[1],
          lng: mid[0],
        });
      }
    }
    seen.add(elementKey);
  }

  for (const occupancy of occupancyByKey.values()) {
    if (seen.has(occupancy.elementKey)) continue;
    const zone = occupancyToZone(occupancy);
    if (!zone.coordinates.length) continue;
    zones.push(zone);
    const point = occupancyToSpace(occupancy);
    if (point) points.push(point);
  }

  return { zones, points };
}
