import { getCity, type CityId } from "@/cities";
import { CURB_CAMERA_IDS } from "@/data/audit";
import type { Camera } from "@/data/cameras";
import { getCurbData } from "@/lib/curb-cache";
import type { CurbPayload } from "@/lib/curb";
import { recommendBlocks, type BlockRecommendation } from "@/lib/recommend";
import { listReports } from "@/lib/reports-store";
import { getSeattleCurbData } from "@/lib/seattle-curb-cache";
import { recommendationHeading } from "@/lib/status";
import type { StayChoice } from "@/lib/stay";
import type { VisitorGarage } from "@/data/visitor-garages";

export type RankedParking = {
  blocks: BlockRecommendation[];
  verifiedBlocks: BlockRecommendation[];
  unverifiedBlocks: BlockRecommendation[];
  backup: VisitorGarage | null;
  backupMeters: number | null;
  backupHoursNote: string | null;
  backupTitle: string | null;
  emptyReason: string | null;
  heading: { title: string; note: string | null };
  curbSource: CurbPayload["source"];
  rulesUnavailable: boolean;
  partial: boolean;
  queryKey: string;
};

export async function loadCityCurb(cityId: CityId): Promise<CurbPayload> {
  return cityId === "seattle" ? getSeattleCurbData() : getCurbData();
}

export async function rankCityParking(options: {
  cityId: CityId;
  origin: { lat: number; lng: number };
  stay: StayChoice;
  now?: Date;
}): Promise<RankedParking & { curb: CurbPayload; reports: Awaited<ReturnType<typeof listReports>> | null }> {
  const city = getCity(options.cityId);
  const [curb, reports] = await Promise.all([loadCityCurb(options.cityId), listReports().catch(() => null)]);
  const cameras = city.features.auditedCameras
    ? CURB_CAMERA_IDS.map((id) => city.cameraById[id]).filter((camera): camera is Camera => Boolean(camera))
    : city.cameras;
  const mappedZones = curb.zones.filter((zone) => zone.coordinates.some((line) => line.length >= 2));
  const rulesUnavailable = curb.zones.length === 0 || mappedZones.length === 0;
  const queryKey = [
    options.cityId,
    options.origin.lat.toFixed(5),
    options.origin.lng.toFixed(5),
    options.stay.arrivalMode,
    options.stay.arrivalDay,
    options.stay.arrivalTime,
    options.stay.durationHours,
    options.stay.departureTime ?? "",
  ].join("|");
  const ranked = recommendBlocks({
    origin: options.origin,
    zones: rulesUnavailable ? [] : mappedZones,
    spaces: rulesUnavailable ? [] : curb.spaces,
    reports: reports?.cameras ?? {},
    stay: options.stay,
    now: options.now,
    cameras,
    garages: city.visitorGarages,
    unverifiedCurb: !city.features.austinStayRules,
    cityId: options.cityId,
    timezone: city.timezone,
  });

  if (rulesUnavailable) {
    const emptyReason = city.features.austinStayRules
      ? "Curb rules could not be loaded. Check posted signs. Retry when the curb map is available."
      : "Mapped curb segments are unavailable. Nearby intersections are not parking spots. Retry, or use the garage.";
    return {
      ...ranked,
      blocks: [],
      verifiedBlocks: [],
      unverifiedBlocks: [],
      emptyReason,
      heading: {
        title: city.features.austinStayRules ? "Curb rules unavailable" : "Curb map unavailable",
        note: emptyReason,
      },
      curbSource: curb.source,
      rulesUnavailable: true,
      partial: true,
      queryKey,
      curb,
      reports,
    };
  }

  const heading = recommendationHeading({
    seattleBeta: city.beta,
    verifiedCount: ranked.verifiedBlocks.length,
    candidateCount: ranked.blocks.length,
    backupMapped: Boolean(ranked.backup),
  });

  return {
    ...ranked,
    heading,
    curbSource: curb.source,
    rulesUnavailable: false,
    partial: Boolean(curb.partial),
    queryKey,
    curb,
    reports,
  };
}
