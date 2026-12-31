import { cameraCityId, getCity, isKnownCameraId, type CityId } from "@/cities";
import { CURB_CAMERA_IDS, auditOf, notesOf, ratingOf } from "@/data/audit";
import type { Camera } from "@/data/cameras";
import { SEATTLE_CAMERA_BY_ID } from "@/data/seattle-cameras";
import { loadCameraHistory } from "@/lib/camera-history";
import { getCurbData } from "@/lib/curb-cache";
import { curbPayInfo } from "@/lib/curb-pay";
import type { CurbZone } from "@/lib/curb";
import { geocodeCity } from "@/lib/geocode";
import { haversineMeters, polylineMidpoint, prettyName } from "@/lib/geo";
import { feedbackSummary, historyBadge, type CameraHistory } from "@/lib/history";
import { searchLocalDestinations } from "@/lib/place-search";
import { recommendBlocks } from "@/lib/recommend";
import { listReports } from "@/lib/reports-store";
import { reportStatusLabel, type CameraReportSummary } from "@/lib/reports";
import { getSeattleCurbData } from "@/lib/seattle-curb-cache";
import { defaultStayChoice, matchBlockZones, meterScheduleForCamera, type StayHours } from "@/lib/stay";
import { occupancyFreshness } from "@/lib/occupancy-freshness";
import { SEATTLE_PAYMENT_NOTE } from "@/lib/seattle-pay";
import { demandStatus, recommendationHeading } from "@/lib/status";
import { nearbyCurbCounts } from "@/lib/odds";
import { formatWalkLabel, lookupWalkRoutes } from "@/lib/walk-time";

export const PARK_ATX_FREE_CODES = ["FREE15ATX1", "FREE15ATX2"] as const;
export { publicAppOrigin, PUBLIC_APP_ORIGIN } from "@/lib/app-origin";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export type McpToolResult = {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: Record<string, unknown>;
  isError?: boolean;
};

type JsonSchema = Record<string, unknown>;

export type McpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  annotations: typeof READ_ONLY;
};

export const MCP_TOOLS: McpTool[] = [
  {
    name: "list_cities",
    title: "List cities",
    description:
      "List Curb Check cities (Austin and Seattle Beta), coverage areas, live camera counts, and official data attribution.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "find_curb_parking",
    title: "Find curb parking",
    description:
      "Find ranked curb parking near a destination or coordinates in Austin or Seattle. Returns walk times, camera snapshot URLs, Austin curb rules and Park ATX codes, or Seattle SDOT paid-occupancy snapshots with timestamp and age, plus backup garages and recent community check-ins.",
    inputSchema: {
      type: "object",
      properties: {
        city: { type: "string", enum: ["austin", "seattle"], description: "City to search. Defaults to austin." },
        query: { type: "string", description: "Destination, address, or place name, such as Perry's Steakhouse or Pike Place Market." },
        lat: { type: "number", description: "Destination latitude. Use with lon when no query is given." },
        lon: { type: "number", description: "Destination longitude. Use with lat when no query is given." },
        durationHours: { type: "integer", enum: [1, 2, 3, 4, 6], description: "Planned stay length in hours. Defaults to 2." },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "get_camera_status",
    title: "Get camera status",
    description:
      "Get one Curb Check camera: live snapshot URL, curb-view status and notes, nearby curb rules or Seattle paid-occupancy snapshot, and recent non-test check-in and accuracy history.",
    inputSchema: {
      type: "object",
      properties: {
        cameraId: {
          type: "string",
          description: "Austin numeric camera id such as 564, or a Seattle id such as sea-CMR-0191.",
        },
        city: { type: "string", enum: ["austin", "seattle"], description: "Optional city hint. The camera id selects the city." },
      },
      required: ["cameraId"],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "get_parking_rules",
    title: "Get parking rules",
    description:
      "Get city-level and area or zone curb rules for Austin or Seattle, including meter hours, Park ATX codes, SDOT paid-parking notes, and official open-data attribution.",
    inputSchema: {
      type: "object",
      properties: {
        city: { type: "string", enum: ["austin", "seattle"], description: "City whose rules to return. Defaults to austin." },
        query: { type: "string", description: "Optional area, zone, street, or destination used to narrow the rules." },
        cameraId: { type: "string", description: "Optional camera id whose nearby curb rules should be returned." },
        lat: { type: "number", description: "Optional latitude used to find nearby curb zones." },
        lon: { type: "number", description: "Optional longitude used to find nearby curb zones." },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
];

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toolError(message: string): McpToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
    structuredContent: { error: message },
  };
}

function toolOk(text: string, structuredContent: Record<string, unknown>): McpToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent,
    isError: false,
  };
}

function requestedCity(raw: string): CityId | { error: string } {
  if (!raw) return "austin";
  const value = raw.trim().toLowerCase();
  if (value === "austin" || value === "seattle") return value;
  return { error: 'city must be "austin" or "seattle".' };
}

export function snapshotUrl(origin: string, cameraId: string): string {
  return `${origin.replace(/\/$/, "")}/api/cameras/${encodeURIComponent(cameraId)}/snapshot`;
}

function cityCoverage(cityId: CityId): string {
  if (cityId === "seattle") {
    return "Downtown, Belltown, Pioneer Square, South Lake Union, and Capitol Hill";
  }
  return "Downtown Austin, South Congress, and West 6th";
}

async function loadCityCurb(cityId: CityId) {
  return cityId === "seattle" ? getSeattleCurbData() : getCurbData();
}

function nearestZone(lat: number, lng: number, zones: CurbZone[], maxMeters = 180): CurbZone | null {
  let best: CurbZone | null = null;
  let bestDist = maxMeters;
  for (const zone of zones) {
    const mid = polylineMidpoint(zone.coordinates);
    if (!mid) continue;
    const dist = haversineMeters(lat, lng, mid.lat, mid.lng);
    if (dist < bestDist) {
      bestDist = dist;
      best = zone;
    }
  }
  return best;
}

function checkInSummary(report: CameraReportSummary | null): Record<string, unknown> | null {
  if (!report) return null;
  return {
    status: report.status,
    label: reportStatusLabel(report.status),
    count: report.count,
    latestAt: report.latestAt,
    note: report.note,
    conflict: report.conflict,
    windowMinutes: 20,
  };
}

function historySummary(history: CameraHistory): Record<string, unknown> {
  return {
    ...history,
    badge: historyBadge(history),
    accuracy: feedbackSummary(history),
  };
}

async function resolveDestination(
  cityId: CityId,
  args: Record<string, unknown>,
): Promise<{ name: string; label: string; lat: number; lng: number; source: string } | { error: string }> {
  const lat = asNumber(args.lat);
  const lon = asNumber(args.lon);
  if (lat != null || lon != null) {
    if (lat == null || lon == null || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return { error: "Provide both lat and lon as valid coordinates." };
    }
    return { name: "Dropped pin", label: `${lat}, ${lon}`, lat, lng: lon, source: "coordinates" };
  }

  const query = asString(args.query);
  if (query.length < 2) return { error: "Provide a destination query, or both lat and lon." };
  if (query.length > 120) return { error: "Destination query is too long." };

  const city = getCity(cityId);
  const local = searchLocalDestinations(query, 1, city.destinations)[0];
  if (local) {
    return { name: local.name, label: local.label, lat: local.lat, lng: local.lng, source: "local" };
  }

  try {
    const remote = await geocodeCity(query, cityId);
    const place = remote[0];
    if (!place) return { error: `No ${city.name} place matched "${query}".` };
    return { name: place.name, label: place.label, lat: place.lat, lng: place.lng, source: "geocode" };
  } catch {
    return { error: "Place search is unavailable right now." };
  }
}

function stayChoice(args: Record<string, unknown>) {
  const stay = defaultStayChoice();
  const hours = asNumber(args.durationHours);
  if (hours === 1 || hours === 2 || hours === 3 || hours === 4 || hours === 6) {
    stay.durationHours = hours as StayHours;
  }
  return stay;
}

function seattleZonePayload(zone: CurbZone | null): Record<string, unknown> | null {
  if (!zone) return null;
  return {
    blockName: zone.blockName,
    timeLimit: zone.timeLimit,
    spaces: zone.spaces,
    occupancy: zone.restrictions,
    freshness: zone.description,
    hours: zone.hours,
  };
}

async function listCities(): Promise<McpToolResult> {
  const cities = (["austin", "seattle"] as const).map((id) => {
    const city = getCity(id);
    return {
      id: city.id,
      name: city.name,
      beta: city.beta,
      coverage: cityCoverage(city.id),
      timezone: city.timezone,
      cameraCount: city.cameras.length,
      attribution: city.attribution,
    };
  });
  const text = cities
    .map(
      (city) =>
        `${city.name}${city.beta ? " (Beta)" : ""}: ${city.coverage}. ${city.cameraCount} live cameras. ${city.attribution}.`,
    )
    .join("\n");
  return toolOk(text, { cities });
}

async function findCurbParking(args: Record<string, unknown>, origin: string): Promise<McpToolResult> {
  const cityChoice = requestedCity(asString(args.city));
  if (typeof cityChoice !== "string") return toolError(cityChoice.error);
  const cityId = cityChoice;
  const city = getCity(cityId);
  const destination = await resolveDestination(cityId, args);
  if ("error" in destination) return toolError(destination.error);

  const [curb, reports] = await Promise.all([loadCityCurb(cityId), listReports().catch(() => null)]);
  const stay = stayChoice(args);
  const cameras = city.features.auditedCameras
    ? CURB_CAMERA_IDS.map((id) => city.cameraById[id]).filter((camera): camera is Camera => Boolean(camera))
    : city.cameras;
  const ranked = recommendBlocks({
    origin: { lat: destination.lat, lng: destination.lng },
    zones: curb.zones,
    spaces: curb.spaces,
    reports: reports?.cameras ?? {},
    stay,
    cameras,
    garages: city.visitorGarages,
    unverifiedCurb: !city.features.austinStayRules,
    cityId,
    timezone: city.timezone,
  });
  const heading = recommendationHeading({
    seattleBeta: city.beta,
    verifiedCount: ranked.verifiedBlocks.length,
    candidateCount: ranked.blocks.length,
  });

  const walkRoutes = await lookupWalkRoutes(
    ranked.blocks.map((block) => ({ lat: block.destLat, lng: block.destLng })),
    { lat: destination.lat, lng: destination.lng },
  ).catch(() => ranked.blocks.map(() => null));

  const blocks = await Promise.all(
    ranked.blocks.map(async (block, index) => {
      const history = await loadCameraHistory(block.camera.id).catch(() => null);
      const walk = walkRoutes[index];
      const pay = city.features.parkAtx
        ? curbPayInfo({
            cameraId: block.camera.id,
            lat: block.camera.lat,
            lng: block.camera.lng,
            zones: curb.zones,
            choice: stay,
            stay: block.stay,
          })
        : null;
      const seattleZone = cityId === "seattle" ? nearestZone(block.camera.lat, block.camera.lng, curb.zones) : null;
      const report = reports?.cameras[block.camera.id] ?? block.report;
      return {
        rank: block.rank,
        rankLabel: block.rankLabel,
        blockLabel: block.blockLabel,
        cameraId: block.camera.id,
        cameraName: prettyName(block.camera.name),
        snapshotUrl: snapshotUrl(origin, block.camera.id),
        visibility: block.visibility,
        notes: city.features.auditedCameras
          ? notesOf(block.camera.id)
          : "Seattle Beta: this SDOT street camera has not been audited for curb visibility.",
        walkMinutes: walk?.minutes ?? null,
        walkMeters: walk?.distanceMeters ?? null,
        walkLabel: walk ? formatWalkLabel(walk.minutes, walk.distanceMeters, destination.name) : null,
        straightLineMeters: Math.round(block.meters),
        stay: {
          kind: block.stay.kind,
          badge: block.stay.badge,
          detail: block.stay.detail,
        },
        demand: {
          label: block.demand,
          detail: block.demandDetail,
          disclaimer: block.demandDisclaimer,
        },
        verifiedFit: block.verifiedFit,
        parkAtx: pay
          ? {
              zoneCode: pay.mobilePayId,
              label: pay.parkAtxLabel,
              freePromoCodes: [...PARK_ATX_FREE_CODES],
              badge: pay.badge,
            }
          : null,
        paymentNote: cityId === "seattle" ? SEATTLE_PAYMENT_NOTE : null,
        seattleOccupancy: block.occupancy
          ? {
              blockName: block.occupancy.blockName,
              occupancy: block.occupancy.ratioLabel,
              observedAt: block.occupancy.observedAt,
              timeLimit: block.occupancy.timeLimit,
              freshness: occupancyFreshness({
                observedAt: block.occupancy.observedAt,
                ratioLabel: block.occupancy.ratioLabel,
              }),
            }
          : seattleZonePayload(seattleZone),
        cameraNote: block.cameraNote,
        parkingWaypoint: { lat: block.destLat, lng: block.destLng },
        rankReason: block.rankReason,
        recentCheckIn: checkInSummary(report),
        history: history ? historySummary(history) : null,
      };
    }),
  );

  const garages = [...city.visitorGarages]
    .map((garage) => ({
      id: garage.id,
      name: garage.name,
      address: garage.addr,
      entrance: garage.entrance,
      hours: garage.hours,
      rates: garage.rates,
      meters: Math.round(haversineMeters(destination.lat, destination.lng, garage.entranceLat, garage.entranceLng)),
      recommendedBackup: ranked.backup?.id === garage.id,
      hoursNote: ranked.backup?.id === garage.id ? ranked.backupHoursNote : null,
    }))
    .sort((a, b) => a.meters - b.meters)
    .slice(0, 3);

  const lines = [
    `${city.name}${city.beta ? " Beta" : ""} curb parking near ${destination.name}.`,
    heading.title,
    heading.note,
    ranked.emptyReason,
    ...blocks.map((block) => {
      const walk = block.walkLabel ?? `${block.straightLineMeters} m straight-line`;
      const rules = block.parkAtx
        ? `${block.parkAtx.badge}. ${block.parkAtx.label}. Free Park ATX codes: ${PARK_ATX_FREE_CODES.join(", ")}.`
        : cityId === "seattle"
          ? `${SEATTLE_PAYMENT_NOTE} ${
              block.seattleOccupancy
                ? `${String(block.seattleOccupancy.occupancy ?? "")}. ${
                    block.seattleOccupancy.freshness && typeof block.seattleOccupancy.freshness === "object"
                      ? `${String((block.seattleOccupancy.freshness as { primary?: string }).primary ?? "")}. ${String((block.seattleOccupancy.freshness as { secondary?: string | null }).secondary ?? "")}`
                      : String(block.seattleOccupancy.freshness ?? "")
                  }`
                : block.stay.detail
            }`
        : block.seattleOccupancy
          ? `${String(block.seattleOccupancy.occupancy ?? "")}. ${
              block.seattleOccupancy.freshness && typeof block.seattleOccupancy.freshness === "object"
                ? `${String((block.seattleOccupancy.freshness as { primary?: string }).primary ?? "")}. ${String((block.seattleOccupancy.freshness as { secondary?: string | null }).secondary ?? "")}`
                : String(block.seattleOccupancy.freshness ?? "")
            }`
          : block.stay.detail;
      const checkIn = block.recentCheckIn
        ? ` Recent check-in: ${block.recentCheckIn.label} (${block.recentCheckIn.count} in 20 min).`
        : " No recent community check-in.";
      return `${block.rankLabel}: ${block.blockLabel}. Camera ${block.cameraId}. ${walk}. Rule fit: ${block.stay.badge}. Demand: ${block.demand.label}. ${rules}${checkIn} Snapshot: ${block.snapshotUrl}`;
    }),
    garages.length
      ? `Backup garages: ${garages.map((garage) => `${garage.name} (${garage.meters} m, ${garage.hours})`).join("; ")}.`
      : null,
    city.attribution,
  ].filter((line): line is string => Boolean(line));

  return toolOk(lines.join("\n"), {
    city: cityId,
    beta: city.beta,
    destination,
    stayHours: stay.durationHours,
    heading,
    curbSource: curb.source,
    curbMessage: curb.message ?? null,
    blocks,
    backupGarages: garages,
    attribution: city.attribution,
    paymentNote: cityId === "seattle" ? SEATTLE_PAYMENT_NOTE : null,
    disclaimer:
      cityId === "seattle"
        ? "Seattle curb views are not street-verified. SDOT paid occupancy is a published snapshot, not a real-time curb count."
        : "Camera views and curb rules are aids. Check posted signs. None of these are live computer-vision spot counts.",
  });
}

async function getCameraStatus(args: Record<string, unknown>, origin: string): Promise<McpToolResult> {
  const cameraId = asString(args.cameraId);
  if (!cameraId || !isKnownCameraId(cameraId)) return toolError("Unknown camera id.");
  const cityId = cameraCityId(cameraId);
  const hinted = asString(args.city);
  if (hinted) {
    const cityChoice = requestedCity(hinted);
    if (typeof cityChoice !== "string") return toolError(cityChoice.error);
    if (cityChoice !== cityId) return toolError(`Camera ${cameraId} belongs to ${cityId}.`);
  }
  const city = getCity(cityId);
  const camera = city.cameraById[cameraId];
  if (!camera) return toolError("Unknown camera id.");

  const [curb, reports, history] = await Promise.all([
    loadCityCurb(cityId),
    listReports().catch(() => null),
    loadCameraHistory(cameraId).catch(() => null),
  ]);
  const stay = defaultStayChoice();
  const pay = city.features.parkAtx
    ? curbPayInfo({
        cameraId: camera.id,
        lat: camera.lat,
        lng: camera.lng,
        zones: curb.zones,
        choice: stay,
      })
    : null;
  const matched = city.features.austinStayRules
    ? matchBlockZones(camera.id, camera.lat, camera.lng, curb.zones)
    : null;
  const seattleZone = cityId === "seattle" ? nearestZone(camera.lat, camera.lng, curb.zones) : null;
  const seattleCamera = SEATTLE_CAMERA_BY_ID[camera.id];
  const report = reports?.cameras[camera.id] ?? null;
  const nearby = nearbyCurbCounts(camera.lat, camera.lng, curb.spaces, curb.zones, camera.id);
  const demand = demandStatus({
    city: { cityId, timezone: city.timezone, austinStayRules: city.features.austinStayRules },
    now: new Date(),
    meteredSpaces: nearby.meteredSpaces,
    restrictedSpaces: nearby.restrictedSpaces,
    fromLive: nearby.fromLive,
  });
  const visibility = city.features.auditedCameras ? ratingOf(camera.id) : "Not street-verified";
  const notes = city.features.auditedCameras
    ? notesOf(camera.id)
    : "Seattle Beta: this SDOT street camera has not been audited for curb visibility.";

  const structured = {
    city: cityId,
    beta: city.beta,
    camera: {
      id: camera.id,
      name: prettyName(camera.name),
      lat: camera.lat,
      lng: camera.lng,
      district: seattleCamera?.district ?? auditOf(camera.id)?.district ?? null,
      snapshotUrl: snapshotUrl(origin, camera.id),
      visibility,
      notes,
      looking: city.features.auditedCameras ? auditOf(camera.id)?.visibleCurbs ?? null : null,
    },
    parkAtx: pay
      ? {
          zoneCode: pay.mobilePayId,
          label: pay.parkAtxLabel,
          freePromoCodes: [...PARK_ATX_FREE_CODES],
          badge: pay.badge,
        }
      : null,
    paymentNote: cityId === "seattle" ? SEATTLE_PAYMENT_NOTE : null,
    curbZones: matched
      ? matched.parkable.slice(0, 4).map((zone) => ({
          blockName: zone.blockName,
          parkingType: zone.parkingType,
          hours: zone.hours,
          timeLimit: zone.timeLimit,
          mobilePayId: zone.mobilePayId || null,
        }))
      : [],
    seattleOccupancy: seattleZone
      ? {
          ...seattleZonePayload(seattleZone),
          freshness: occupancyFreshness({
            observedAt: seattleZone.observedAt,
            ratioLabel: seattleZone.restrictions,
          }),
        }
      : null,
    demand: {
      label: demand.label,
      detail: demand.detail,
      disclaimer: demand.disclaimer,
      confidence: demand.confidence,
    },
    recentCheckIn: checkInSummary(report),
    history: history ? historySummary(history) : null,
    attribution: city.attribution,
  };

  const ruleLine = pay
    ? `${pay.badge}. ${pay.parkAtxLabel}. Free Park ATX codes: ${PARK_ATX_FREE_CODES.join(", ")}.`
    : seattleZone
      ? `${SEATTLE_PAYMENT_NOTE} ${seattleZone.restrictions}. ${seattleZone.description}`
      : cityId === "seattle"
        ? SEATTLE_PAYMENT_NOTE
        : "Curb rules unverified. Check posted signs.";
  const text = [
    `${prettyName(camera.name)} (${camera.id}) in ${city.name}${city.beta ? " Beta" : ""}.`,
    `Curb view: ${visibility}. ${notes}`,
    `Expected demand: ${demand.label}. ${demand.disclaimer}`,
    ruleLine,
    history ? `${historyBadge(history)}. ${feedbackSummary(history)}` : "Check-in history unavailable.",
    report ? `Recent check-in: ${reportStatusLabel(report.status)}.` : "No recent community check-in.",
    `Snapshot: ${snapshotUrl(origin, camera.id)}`,
    city.attribution,
  ].join("\n");

  return toolOk(text, structured);
}

async function getParkingRules(args: Record<string, unknown>): Promise<McpToolResult> {
  const cityChoice = requestedCity(asString(args.city));
  if (typeof cityChoice !== "string") return toolError(cityChoice.error);
  const cityId = cityChoice;
  const city = getCity(cityId);
  const curb = await loadCityCurb(cityId);
  const cameraId = asString(args.cameraId);
  if (cameraId && (!isKnownCameraId(cameraId) || cameraCityId(cameraId) !== cityId)) {
    return toolError("Unknown camera id for this city.");
  }

  let focus: { lat: number; lng: number; label: string } | null = null;
  if (cameraId) {
    const camera = city.cameraById[cameraId];
    if (camera) focus = { lat: camera.lat, lng: camera.lng, label: prettyName(camera.name) };
  } else if (asNumber(args.lat) != null || asNumber(args.lon) != null || asString(args.query)) {
    const destination = await resolveDestination(cityId, args);
    if ("error" in destination) return toolError(destination.error);
    focus = { lat: destination.lat, lng: destination.lng, label: destination.name };
  }

  const query = asString(args.query).toLowerCase();
  let zones = curb.zones;
  if (focus) {
    zones = curb.zones
      .map((zone) => {
        const mid = polylineMidpoint(zone.coordinates);
        const meters = mid ? haversineMeters(focus!.lat, focus!.lng, mid.lat, mid.lng) : Number.POSITIVE_INFINITY;
        return { zone, meters };
      })
      .filter((item) => item.meters <= 250)
      .sort((a, b) => a.meters - b.meters)
      .slice(0, 8)
      .map((item) => item.zone);
  } else if (query) {
    zones = curb.zones.filter((zone) =>
      `${zone.blockName} ${zone.parkingType} ${zone.mobilePayId}`.toLowerCase().includes(query),
    ).slice(0, 8);
  } else {
    zones = [];
  }

  const cityRules =
    cityId === "austin"
      ? {
          downtownMeterHours: meterScheduleForCamera("564").hours,
          southCongressMeterHours: meterScheduleForCamera("435").hours,
          parkAtxFreePromoCodes: [...PARK_ATX_FREE_CODES],
          note: "Park ATX zone codes come from the matched curb segment. If a time limit or rule is missing, check the posted sign.",
        }
      : {
          beta: true,
          note: "Seattle curb views are not street-verified. SDOT paid occupancy is a published snapshot with a timestamp and age, not a real-time curb count. Paid hours are unverified; check posted signs.",
          paymentNote: SEATTLE_PAYMENT_NOTE,
          occupancySource: curb.message ?? null,
        };

  const zonePayload = zones.map((zone) => ({
    id: zone.id,
    blockName: zone.blockName,
    parkingType: zone.parkingType,
    hours: zone.hours,
    timeLimit: zone.timeLimit,
    spaces: zone.spaces,
    restrictions: zone.restrictions,
    description: zone.description,
    mobilePayId: zone.mobilePayId || null,
    category: zone.category,
  }));

  const text = [
    cityId === "austin"
      ? `Austin curb rules. Downtown meters: ${meterScheduleForCamera("564").hours}. South Congress meters: ${meterScheduleForCamera("435").hours}. Free Park ATX codes: ${PARK_ATX_FREE_CODES.join(", ")}.`
      : `Seattle Beta paid-parking notes. ${cityRules && "note" in cityRules ? cityRules.note : ""} ${SEATTLE_PAYMENT_NOTE} ${curb.message ?? ""}`.trim(),
    focus ? `Nearby rules for ${focus.label}:` : query ? `Zones matching "${asString(args.query)}":` : "City-level rules only. Pass a query, cameraId, or coordinates for zone details.",
    ...zonePayload.map((zone) =>
      cityId === "austin"
        ? `${zone.blockName}: ${zone.parkingType}, ${zone.hours}, limit ${zone.timeLimit}${zone.mobilePayId ? `, Park ATX #${zone.mobilePayId}` : ""}.`
        : `${zone.blockName}: ${zone.restrictions}. ${zone.description}`,
    ),
    city.attribution,
  ].join("\n");

  return toolOk(text, {
    city: cityId,
    beta: city.beta,
    attribution: city.attribution,
    curbSource: curb.source,
    cityRules,
    paymentNote: cityId === "seattle" ? SEATTLE_PAYMENT_NOTE : null,
    focus,
    zones: zonePayload,
  });
}

export async function callMcpTool(
  name: string,
  rawArgs: unknown,
  origin: string,
): Promise<McpToolResult> {
  const args = asRecord(rawArgs);
  if (name === "list_cities") return listCities();
  if (name === "find_curb_parking") return findCurbParking(args, origin);
  if (name === "get_camera_status") return getCameraStatus(args, origin);
  if (name === "get_parking_rules") return getParkingRules(args);
  return toolError(`Unknown tool: ${name}`);
}
