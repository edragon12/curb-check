import { CURB_CAMERA_IDS, ratingOf } from "@/data/audit";
import { CAMERA_BY_ID, type Camera } from "@/data/cameras";
import { VISITOR_GARAGES, type VisitorGarage } from "@/data/visitor-garages";
import { blockDescription } from "@/lib/curb-side";
import {
  backupGarageTitle,
  garageEntrance,
  garageVisitFit,
  REASONABLE_BACKUP_METERS,
} from "@/lib/garage-hours";
import { haversineMeters, polylineMidpoint, prettyName } from "@/lib/geo";
import { nearbyCurbCounts } from "@/lib/odds";
import type { CameraReportSummary } from "@/lib/reports";
import { nearbyCameraNote, seattleSegmentTitle } from "@/lib/seattle-label";
import { demandStatus, type DemandLabel } from "@/lib/status";
import {
  arrivalDate,
  curbDirectionsTarget,
  evaluateSeattleStay,
  evaluateStay,
  stayDurationMinutes,
  type StayChoice,
  type StayVerdict,
} from "@/lib/stay";
import type { CurbSpace, CurbZone } from "@/lib/curb";

export type OccupancyEvidence = {
  blockName: string;
  ratioLabel: string;
  freshness: string;
  observedAt: string | null;
  timeLimit: string;
  meters: number;
};

export type BlockRecommendation = {
  rank: 1 | 2 | 3;
  rankLabel: string;
  camera: Camera;
  blockLabel: string;
  meters: number;
  demand: DemandLabel;
  demandDetail: string;
  demandDisclaimer: string;
  visibility: string;
  stay: StayVerdict;
  report: CameraReportSummary | null;
  destLat: number;
  destLng: number;
  destBlockName: string | null;
  destKind: "curb" | "intersection";
  occupancy: OccupancyEvidence | null;
  verifiedFit: boolean;
  cameraNote: string | null;
  rankReason: string;
};

export type GarageBackup = {
  garage: VisitorGarage;
  meters: number;
  hoursNote: string | null;
};

const RANK_LABELS = ["1st choice", "2nd choice", "3rd choice"] as const;

function prettyCameraName(name: string): string {
  return prettyName(name);
}
const NEARBY_METERS = 900;

function demandScore(level: DemandLabel): number {
  if (level === "Unverified") return 0;
  if (level === "Low") return 16;
  if (level === "Moderate") return 6;
  return -8;
}

function stayScore(stay: StayVerdict): number {
  if (stay.kind === "ok") return 28;
  if (stay.kind === "unknown") return 0;
  return -36;
}

function reportScore(report: CameraReportSummary | null): number {
  if (!report) return 0;
  if (report.conflict) return -4;
  if (report.status === "open") return 14;
  if (report.status === "tight") return 2;
  return -16;
}

function stayHoursLabel(choice: StayChoice, now: Date, timeZone: string): string {
  const minutes = stayDurationMinutes(choice, now, timeZone);
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "1-hour" : `${hours}-hour`;
  }
  return `${minutes}-minute`;
}

function rankReason(
  item: { stay: StayVerdict; meters: number; camera: Camera },
  index: number,
  pool: Array<{ meters: number; stay: StayVerdict; camera: Camera }>,
  unverifiedCurb: boolean,
): string {
  const closer = pool.slice(index + 1).find((other) => other.meters + 40 < item.meters);
  if (!closer) return "";
  if (item.stay.kind === "ok" && closer.stay.kind !== "ok") {
    return "Ranked ahead of a closer block because this curb fits the published rules.";
  }
  if (!unverifiedCurb && ratingOf(item.camera.id) === "Usable curb view" && ratingOf(closer.camera.id) !== "Usable curb view") {
    return "Clearer curb camera";
  }
  return "Ranked ahead of a closer block.";
}

function emptyCurbReason(choice: StayChoice, now: Date, timeZone: string, conflictDetails: string[]): string {
  const stay = stayHoursLabel(choice, now, timeZone);
  const joined = conflictDetails.join(" ").toLowerCase();
  if (joined.includes("limited to") || joined.includes("3 hr") || joined.includes("time limit")) {
    return `No nearby curb blocks fit a ${stay} stay here due to shorter posted limits or active restrictions.`;
  }
  if (conflictDetails.length) {
    return `No nearby curb blocks fit a ${stay} stay here due to active restrictions.`;
  }
  return `No nearby curb blocks fit a ${stay} stay here.`;
}

function nearestOccupancy(lat: number, lng: number, zones: CurbZone[], maxMeters = 180): OccupancyEvidence | null {
  let best: OccupancyEvidence | null = null;
  for (const zone of zones) {
    const point = polylineMidpoint(zone.coordinates);
    if (!point) continue;
    const meters = haversineMeters(lat, lng, point.lat, point.lng);
    if (meters > maxMeters) continue;
    if (!best || meters < best.meters) {
      best = {
        blockName: zone.blockName,
        ratioLabel: zone.restrictions,
        freshness: zone.description,
        observedAt: zone.observedAt ?? null,
        timeLimit: zone.timeLimit,
        meters,
      };
    }
  }
  return best;
}

function chooseBackup(
  origin: { lat: number; lng: number },
  arrival: Date,
  departure: Date,
  garages: VisitorGarage[] = VISITOR_GARAGES,
  timeZone = "America/Chicago",
): (GarageBackup & { title: string }) | null {
  const scored = garages.map((garage) => {
    const entrance = garageEntrance(garage);
    const meters = haversineMeters(origin.lat, origin.lng, entrance.lat, entrance.lng);
    const fit = garageVisitFit(garage, arrival, departure, timeZone);
    return { garage, meters, fit };
  });
  const verifiedOpenNearby = scored
    .filter(
      (item) =>
        item.fit.coversVisit &&
        item.fit.hoursVerified &&
        item.meters <= REASONABLE_BACKUP_METERS,
    )
    .sort((a, b) => a.meters - b.meters);
  const nearest = [...scored].sort((a, b) => a.meters - b.meters);
  const best = verifiedOpenNearby[0] ?? nearest[0];
  if (!best) return null;
  return {
    garage: best.garage,
    meters: best.meters,
    hoursNote: best.fit.flag,
    title: backupGarageTitle(best.fit),
  };
}

export function recommendBlocks(options: {
  origin: { lat: number; lng: number };
  zones: CurbZone[];
  spaces: CurbSpace[];
  reports: Record<string, CameraReportSummary>;
  stay: StayChoice;
  now?: Date;
  cameras?: Camera[];
  garages?: VisitorGarage[];
  unverifiedCurb?: boolean;
  cityId?: "austin" | "seattle";
  timezone?: string;
}): {
  blocks: BlockRecommendation[];
  verifiedBlocks: BlockRecommendation[];
  unverifiedBlocks: BlockRecommendation[];
  backup: VisitorGarage | null;
  backupMeters: number | null;
  backupHoursNote: string | null;
  backupTitle: string | null;
  emptyReason: string | null;
} {
  const now = options.now ?? new Date();
  const unverifiedCurb = Boolean(options.unverifiedCurb);
  const cityId = options.cityId ?? (unverifiedCurb ? "seattle" : "austin");
  const timezone = options.timezone ?? (cityId === "seattle" ? "America/Los_Angeles" : "America/Chicago");
  const cameraPool = options.cameras?.length
    ? options.cameras
    : CURB_CAMERA_IDS.map((id) => CAMERA_BY_ID[id]).filter((camera): camera is Camera => Boolean(camera));
  const scored = cameraPool
    .map((camera) => {
      const cameraMeters = haversineMeters(options.origin.lat, options.origin.lng, camera.lat, camera.lng);
      const nearby = nearbyCurbCounts(camera.lat, camera.lng, options.spaces, options.zones, camera.id);
      const demand = demandStatus({
        city: { cityId, timezone, austinStayRules: !unverifiedCurb },
        now,
        meteredSpaces: nearby.meteredSpaces,
        restrictedSpaces: nearby.restrictedSpaces,
        fromLive: nearby.fromLive,
      });
      const occupancy = unverifiedCurb ? nearestOccupancy(camera.lat, camera.lng, options.zones) : null;
      const seattleZone = occupancy
        ? options.zones.find((item) => item.blockName === occupancy.blockName) ?? null
        : null;
      const stay = unverifiedCurb
        ? evaluateSeattleStay({
            zone: seattleZone,
            choice: options.stay,
            now,
            timeZone: timezone,
          })
        : evaluateStay({
            cameraId: camera.id,
            lat: camera.lat,
            lng: camera.lng,
            zones: options.zones,
            choice: options.stay,
            now,
            timeZone: timezone,
          });
      const report = options.reports[camera.id] ?? null;
      const dest = unverifiedCurb
        ? occupancy
          ? (() => {
              const zone = options.zones.find((item) => item.blockName === occupancy.blockName);
              const mid = zone ? polylineMidpoint(zone.coordinates) : null;
              return mid
                ? { lat: mid.lat, lng: mid.lng, blockName: occupancy.blockName, kind: "curb" as const }
                : { lat: camera.lat, lng: camera.lng, blockName: camera.name, kind: "intersection" as const };
            })()
          : { lat: camera.lat, lng: camera.lng, blockName: camera.name, kind: "intersection" as const }
        : curbDirectionsTarget(camera.id, camera.lat, camera.lng, options.zones, stay.zoneName);
      const visibilityBoost = unverifiedCurb ? 4 : ratingOf(camera.id) === "Usable curb view" ? 10 : 4;
      const meters = haversineMeters(options.origin.lat, options.origin.lng, dest.lat, dest.lng);
      const score =
        visibilityBoost +
        stayScore(stay) +
        reportScore(report) +
        demandScore(demand.label) -
        meters / 40;
      return { camera, meters, cameraMeters, demand, stay, report, dest, occupancy, score };
    })
    .sort((a, b) => b.score - a.score || a.meters - b.meters);

  const nearby = scored.filter((item) => item.cameraMeters <= NEARBY_METERS || item.meters <= NEARBY_METERS);
  const nearbyQualifying = nearby.filter((item) => item.stay.kind !== "conflict");
  const fartherQualifying = scored.filter(
    (item) => item.cameraMeters > NEARBY_METERS && item.meters > NEARBY_METERS && item.stay.kind !== "conflict",
  );
  const qualifying = nearbyQualifying.length ? nearbyQualifying : fartherQualifying;
  const verifiedPool = unverifiedCurb ? [] : qualifying.filter((item) => item.stay.kind === "ok");
  const unverifiedPool = qualifying.filter((item) => item.stay.kind === "unknown");
  const pool = (verifiedPool.length ? [...verifiedPool, ...unverifiedPool] : unverifiedPool).slice(0, 3);
  const blocks = pool.map((item, index) => ({
    rank: (index + 1) as 1 | 2 | 3,
    rankLabel: RANK_LABELS[index],
    camera: item.camera,
    blockLabel: unverifiedCurb
      ? item.dest.blockName && item.dest.blockName !== item.camera.name
        ? seattleSegmentTitle(item.dest.blockName)
        : prettyCameraName(item.camera.name)
      : blockDescription(item.camera.id, item.camera.name),
    meters: item.meters,
    demand: item.demand.label,
    demandDetail: item.demand.detail,
    demandDisclaimer: item.demand.disclaimer,
    visibility: unverifiedCurb ? "Not street-verified" : ratingOf(item.camera.id),
    stay: item.stay,
    report: item.report,
    destLat: item.dest.lat,
    destLng: item.dest.lng,
    destBlockName: item.dest.blockName,
    destKind: item.dest.kind,
    occupancy: item.occupancy,
    verifiedFit: item.stay.kind === "ok",
    cameraNote: nearbyCameraNote(prettyCameraName(item.camera.name), item.camera, item.dest, unverifiedCurb),
    rankReason: rankReason(item, index, pool, unverifiedCurb),
  }));

  const arrival = arrivalDate(options.stay, now, timezone);
  const departure = new Date(arrival.getTime() + stayDurationMinutes(options.stay, now, timezone) * 60000);
  const backup = chooseBackup(options.origin, arrival, departure, options.garages ?? VISITOR_GARAGES, timezone);
  const nearbyConflicts = nearby.filter((item) => item.stay.kind === "conflict").map((item) => item.stay.detail);
  const verifiedBlocks = blocks.filter((block) => block.verifiedFit);
  const unverifiedBlocks = blocks.filter((block) => !block.verifiedFit);

  let emptyReason: string | null = null;
  if (blocks.length === 0) {
    emptyReason = unverifiedCurb
      ? nearbyConflicts.length
        ? emptyCurbReason(options.stay, now, timezone, nearbyConflicts)
        : "No nearby Seattle street cameras are mapped for this destination."
      : emptyCurbReason(options.stay, now, timezone, nearbyConflicts);
  } else if (verifiedBlocks.length === 0) {
    emptyReason = unverifiedCurb
      ? "No confirmed street parking fits this stay. Nearby unverified blocks are listed as leads — check posted signs."
      : "No verified matching blocks fit this stay. Nearby unverified candidates are listed — check posted signs.";
  }

  return {
    blocks,
    verifiedBlocks,
    unverifiedBlocks,
    backup: backup?.garage ?? null,
    backupMeters: backup?.meters ?? null,
    backupHoursNote: backup?.hoursNote ?? null,
    backupTitle: backup?.title ?? null,
    emptyReason,
  };
}
