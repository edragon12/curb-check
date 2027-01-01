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
  const rulesUnavailable = city.features.austinStayRules && curb.zones.length === 0;
  const ranked = recommendBlocks({
    origin: options.origin,
    zones: rulesUnavailable ? [] : curb.zones,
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
    const emptyReason =
      "Curb rules could not be loaded, so stay fit is unverified. Check posted signs before parking on the street.";
    return {
      ...ranked,
      blocks: [],
      verifiedBlocks: [],
      unverifiedBlocks: [],
      emptyReason,
      heading: {
        title: "Curb rules unavailable",
        note: emptyReason,
      },
      curbSource: curb.source,
      rulesUnavailable: true,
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
    curb,
    reports,
  };
}
