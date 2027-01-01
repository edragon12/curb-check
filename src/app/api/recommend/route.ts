import { NextRequest } from "next/server";
import { parseCityId } from "@/cities";
import { rankCityParking } from "@/lib/rank-parking";
import { defaultStayChoice, type ArrivalDay, type StayHours } from "@/lib/stay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STAY_HOURS = new Set([1, 2, 3, 4, 6]);
const ARRIVAL_DAYS = new Set(["today", "tomorrow", "sun", "mon", "tue", "wed", "thu", "fri", "sat"]);

function readNumber(raw: string | null): number | null {
  if (raw == null || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const cityId = parseCityId(params.get("city"));
  const lat = readNumber(params.get("lat"));
  const lng = readNumber(params.get("lng"));
  if (lat == null || lng == null || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return Response.json({ error: "Provide lat and lng." }, { status: 400 });
  }

  const stay = defaultStayChoice();
  const hours = readNumber(params.get("durationHours"));
  if (hours != null && STAY_HOURS.has(hours)) stay.durationHours = hours as StayHours;
  const arrivalMode = params.get("arrivalMode");
  if (arrivalMode === "picked" || arrivalMode === "now") stay.arrivalMode = arrivalMode;
  const arrivalDay = params.get("arrivalDay");
  if (arrivalDay && ARRIVAL_DAYS.has(arrivalDay)) stay.arrivalDay = arrivalDay as ArrivalDay;
  const arrivalTime = params.get("arrivalTime");
  if (arrivalTime && /^\d{2}:\d{2}$/.test(arrivalTime)) stay.arrivalTime = arrivalTime;
  const departureTime = params.get("departureTime");
  if (departureTime && /^\d{2}:\d{2}$/.test(departureTime)) stay.departureTime = departureTime;

  const started = Date.now();
  const requestId = crypto.randomUUID();
  const ranked = await rankCityParking({
    cityId,
    origin: { lat, lng },
    stay,
  });
  const rankMs = Date.now() - started;

  return Response.json(
    {
      heading: ranked.heading,
      blocks: ranked.blocks,
      verifiedBlocks: ranked.verifiedBlocks,
      unverifiedBlocks: ranked.unverifiedBlocks,
      backup: ranked.backup,
      backupMeters: ranked.backupMeters,
      backupHoursNote: ranked.backupHoursNote,
      backupTitle: ranked.backupTitle,
      emptyReason: ranked.emptyReason,
      curbSource: ranked.curbSource,
      rulesUnavailable: ranked.rulesUnavailable,
      partial: ranked.partial,
      queryKey: ranked.queryKey,
      requestId,
      rankMs,
      curbFetchedAt: ranked.curb.fetchedAt,
      curbCacheAgeSec: ranked.curb.cacheAgeSec,
      newestObservedAt: ranked.curb.newestObservedAt ?? ranked.curb.health?.newestObservedAt ?? null,
      lastIngestAt: ranked.curb.lastIngestAt ?? null,
    },
    {
      headers: {
        "Cache-Control": "no-store",
        "X-Request-Id": requestId,
        "X-Rank-Ms": String(rankMs),
        "X-Curb-Source": ranked.curbSource,
        "X-City": cityId,
      },
    },
  );
}
