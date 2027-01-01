import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { auditOf, CURB_CAMERA_IDS } from "../src/data/audit";
import { CAMERA_BY_ID } from "../src/data/cameras";
import waypointFixture from "../src/data/austin-waypoint-fixture.json";
import { seattlePaymentNote } from "../src/lib/seattle-pay";
import { visibleCompassSide } from "../src/lib/curb-side";
import { VISITOR_GARAGE_BY_ID } from "../src/data/visitor-garages";
import type { CurbSpace, CurbZone } from "../src/lib/curb";
import {
  BACKUP_HOURS_UNVERIFIED,
  backupGarageTitle,
  garageStayLabel,
  garageVisitFit,
} from "../src/lib/garage-hours";
import { formatStraightLine, haversineMeters, polylineMidpoint } from "../src/lib/geo";
import { drivingDirectionsUrl, walkingDirectionsUrl } from "../src/lib/maps-pref";
import { recommendBlocks } from "../src/lib/recommend";
import {
  curbDirectionsTarget,
  directionsFallbackNote,
  austinSideCaveat,
  evaluateStay,
  matchBlockZones,
  arrivalDate,
  stayDurationMinutes,
  defaultStayChoice,
  type StayChoice,
  type StayHours,
} from "../src/lib/stay";
import { occupancyFreshness, occupancySourceHealth, occupancySourceSnapshot } from "../src/lib/occupancy-freshness";
import { garageAlternativeIsStronger, garageStayEstimate } from "../src/lib/garage-rates";
import { SEATTLE_PAYMENT_NOTE } from "../src/lib/seattle-pay";
import { getSeattleCurbData } from "../src/lib/seattle-curb-cache";
import { nearbyCameraNote, occupancySummary, seattleSegmentTitle } from "../src/lib/seattle-label";
import { evaluateSeattleStay } from "../src/lib/stay";
import { demandStatus, recommendationHeading, unverifiedFitBadge } from "../src/lib/status";
import { HOLIDAY_DEMAND_DETAIL, isAustinMeterHoliday, isSeattleParkingHoliday } from "../src/lib/holidays";
import { rankCityParking } from "../src/lib/rank-parking";
import { snapshotAgeLabel } from "../src/lib/snapshot-age";
import { feedbackSummary } from "../src/lib/history";
import { curbPayInfo, matchedMobilePayId } from "../src/lib/curb-pay";
import {
  formatWalkLabel,
  roundCoord,
  walkCacheKey,
  walkRouteReliable,
  walkingMinutesFromRoute,
} from "../src/lib/walk-time";
import { LOCAL_DESTINATIONS } from "../src/data/destinations";
import {
  clearGeocodeCache,
  geocodeAustin,
  inAustinSearchBbox,
  parseNominatimResults,
  parsePhotonResults,
} from "../src/lib/geocode";
import { searchLocalDestinations } from "../src/lib/place-search";
import { cityFromSearch, cityUrl, getCity, parseCityId } from "../src/cities";
import { SEATTLE_CAMERAS, SEATTLE_CAMERA_IDS } from "../src/data/seattle-cameras";
import { SEATTLE_DESTINATIONS } from "../src/data/seattle-destinations";
import { SEATTLE_VISITOR_GARAGES } from "../src/data/seattle-garages";
import { parseCameraId, snapshotUpstreamUrl } from "../src/lib/snapshot-cache";
import {
  formatOccupancyFreshness,
  formatOccupancyRatio,
  latestOccupancyByElement,
  occupancyRatio,
  parseOccupancyRow,
  parseSdotPoint,
} from "../src/lib/seattle-occupancy";
import {
  chicagoDateRange,
  isBotUserAgent,
  rollupUsageStats,
  resolveUsageCity,
  sanitizeSearchQuery,
  sanitizeVisitorId,
  usageCityFromCameraId,
} from "../src/lib/usage";
import { handleMcpPayload, parseMcpBody } from "../src/lib/mcp-protocol";
import { MCP_TOOLS, PARK_ATX_FREE_CODES, callMcpTool, snapshotUrl } from "../src/lib/mcp-tools";
import { GROK_APP_ORIGIN, VERCEL_APP_ORIGIN, publicAppOrigin } from "../src/lib/app-origin";
import { requiresPersistentDatabase } from "../src/lib/db";
import { NextRequest } from "next/server";
import {
  honeypotFilled,
  isCameraViewVote,
  isWrittenFeedbackCategory,
  parseCity,
  resolveFeedbackCamera,
  sanitizeFeedbackContact,
  sanitizeFeedbackMessage,
} from "../src/lib/product-feedback";
import { writtenFeedbackRateLimited } from "../src/lib/product-feedback-store";
import { sql } from "../src/lib/db";
import { POST as postWrittenFeedback } from "../src/app/api/written-feedback/route";
import { POST as postCameraView } from "../src/app/api/camera-view/route";
import { GET as getStats } from "../src/app/api/stats/route";
import { clientKeyFromRequest, hashVisitorIp } from "../src/lib/reports-store";
import { POST as postUsageEvent } from "../src/app/api/events/route";
import { POST as postReport } from "../src/app/api/reports/route";
import { hashVisitorId } from "../src/lib/usage-store";
import { oldHostRedirectUrl } from "../src/lib/old-host-redirect";
import { coarseVisitSource, sanitizeReferrerHost, sanitizeSourceTag } from "../src/lib/usage-source";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/curb-six.json", import.meta.url), "utf8")) as {
  zones: CurbZone[];
  spaces: CurbSpace[];
};

const NOW = new Date("2027-01-06T18:00:00-06:00"); // Wednesday, not a meter holiday

function stay(partial: Partial<StayChoice> & { durationHours?: StayHours }): StayChoice {
  return {
    arrivalMode: "picked",
    arrivalDay: "wed",
    arrivalTime: "14:00",
    durationHours: 2,
    departureTime: null,
    ...partial,
  };
}

function verdict(cameraId: string, choice: StayChoice, now = NOW) {
  const camera = CAMERA_BY_ID[cameraId];
  assert.ok(camera, `missing camera ${cameraId}`);
  return evaluateStay({
    cameraId,
    lat: camera.lat,
    lng: camera.lng,
    zones: fixture.zones,
    choice,
    now,
  });
}

function matchedNames(cameraId: string): string[] {
  const camera = CAMERA_BY_ID[cameraId];
  assert.ok(camera, `missing camera ${cameraId}`);
  const matched = matchBlockZones(cameraId, camera.lat, camera.lng, fixture.zones);
  return [...new Set(matched.zones.concat(matched.parkable, matched.restrictions).map((zone) => zone.blockName))];
}

let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`ok  ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`fail  ${name}`);
    console.error(error);
  }
}

check("missing time limits return Unknown, never OK", () => {
  for (const cameraId of ["1389", "435"]) {
    const result = verdict(cameraId, stay({ durationHours: 2 }));
    assert.equal(result.kind, "unknown", `${cameraId} kind ${result.kind} ${result.badge} ${result.detail}`);
    assert.equal(result.badge, "2h fit unverified — check signs");
    assert.match(result.detail, /Time limit unverified/);
    assert.doesNotMatch(result.badge, /^OK/);
  }
});

check("#132 matches LAVACA ST 501 WC only, not 601 WC", () => {
  const names = matchedNames("132");
  assert.deepEqual(names, ["LAVACA ST 501 WC"]);
  assert.ok(!names.includes("LAVACA ST 601 WC"));
  const fridayEvening = verdict(
    "132",
    stay({ arrivalDay: "fri", arrivalTime: "19:00", durationHours: 2 }),
    new Date("2027-01-08T12:00:00-06:00"),
  );
  assert.equal(fridayEvening.kind, "ok", fridayEvening.detail);
  assert.equal(fridayEvening.zoneName, "LAVACA ST 501 WC");
  assert.match(fridayEvening.badge, /Fits published rules/);
  assert.match(fridayEvening.costLabel ?? "", /\$4/);
  const wednesdayLong = verdict("132", stay({ durationHours: 4 }));
  assert.equal(wednesdayLong.kind, "conflict", wednesdayLong.detail);
  assert.match(wednesdayLong.detail, /3 hr/);
  assert.doesNotMatch(wednesdayLong.detail, /601 WC/);
  assert.doesNotMatch(wednesdayLong.detail, /Valet/i);
});

check("#6 matches W 3RD ST 300 only, not LAVACA ST 301 EC", () => {
  const names = matchedNames("6");
  assert.ok(names.includes("W 3RD ST 300 NC"));
  assert.ok(names.includes("W 3RD ST 300 SC"));
  assert.ok(!names.includes("LAVACA ST 301 EC"));
  const twoHour = verdict("6", stay({ durationHours: 2 }));
  assert.equal(twoHour.kind, "unknown", twoHour.detail);
  assert.equal(twoHour.badge, "2h fit unverified — check signs");
  assert.match(twoHour.detail, /W 3RD ST 300 SC/);
  assert.match(twoHour.detail, /unverified|Not listed/i);
  assert.doesNotMatch(twoHour.badge, /^OK/);
  const fourHour = verdict("6", stay({ durationHours: 4 }));
  assert.equal(fourHour.kind, "unknown", fourHour.detail);
  assert.equal(fourHour.badge, "4h fit unverified — check signs");
  assert.doesNotMatch(fourHour.badge, /^OK/);
});

check("7th and Colorado does not claim OK while a matched curb time limit is unverified", () => {
  const result = verdict("564", stay({ durationHours: 2 }));
  assert.equal(result.kind, "unknown", result.detail);
  assert.equal(result.badge, "2h fit unverified — check signs");
  assert.match(result.detail, /W 7TH ST 200 SC/);
  assert.match(result.detail, /time limit unverified/i);
  assert.match(result.detail, /Verified side: W 7TH ST 200 NC/);
  assert.match(result.detail, /Unknown side: W 7TH ST 200 SC/);
  assert.doesNotMatch(result.detail, /Unknown side: W 7TH ST 200 SC; W 7TH ST 200 SC/);
  assert.equal(
    austinSideCaveat(result.detail),
    "Verified side: W 7TH ST 200 NC 10 hr. Unknown side: W 7TH ST 200 SC — check signs.",
  );
  assert.doesNotMatch(result.badge, /^OK/);
});

check("summary and detail share one demand status function", () => {
  const austin = demandStatus({
    city: { cityId: "austin", timezone: "America/Chicago", austinStayRules: true },
    now: NOW,
    meteredSpaces: 8,
    restrictedSpaces: 1,
    fromLive: true,
  });
  assert.ok(["Low", "Moderate", "High"].includes(austin.label));
  assert.equal(austin.confidence, "estimate");
  const seattle = demandStatus({
    city: { cityId: "seattle", timezone: "America/Los_Angeles", austinStayRules: false },
    now: NOW,
    meteredSpaces: 9,
    restrictedSpaces: 0,
    fromLive: true,
  });
  assert.equal(seattle.label, "Unverified");
  assert.equal(seattle.confidence, "unverified");
  assert.match(seattle.detail, /not a live curb count|not estimated/i);
  assert.doesNotMatch(seattle.label, /Moderate|Low|High/);
});

check("recommendation headings distinguish verified fits from Seattle Beta candidates", () => {
  assert.equal(
    recommendationHeading({ seattleBeta: false, verifiedCount: 2, candidateCount: 2 }).title,
    "Blocks that fit this stay",
  );
  assert.equal(
    recommendationHeading({ seattleBeta: false, verifiedCount: 0, candidateCount: 3 }).title,
    "No verified blocks fit this stay",
  );
  assert.equal(
    recommendationHeading({ seattleBeta: true, verifiedCount: 0, candidateCount: 3 }).title,
    "Nearby blocks to check",
  );
  assert.equal(unverifiedFitBadge(stay({ durationHours: 2 }), NOW), "2h fit unverified — check signs");
  const noVerified = recommendationHeading({
    seattleBeta: false,
    verifiedCount: 0,
    candidateCount: 3,
    backupMapped: true,
  });
  assert.equal(noVerified.note, "Start with the backup garage; nearby blocks are unverified for this stay, so check posted signs.");
  assert.equal((noVerified.note ?? "").split(/(?<=\.)\s+/).filter(Boolean).length, 1);
  assert.doesNotMatch(noVerified.note ?? "", /No verified matching blocks/);
});

check("Austin and Seattle holiday demand does not use weekday office-peak copy", () => {
  const austinHoliday = new Date("2027-01-01T08:18:00-06:00");
  assert.equal(isAustinMeterHoliday(austinHoliday), true);
  assert.equal(isAustinMeterHoliday(new Date("2027-01-18T08:18:00-06:00")), false);
  const austin = demandStatus({
    city: { cityId: "austin", timezone: "America/Chicago", austinStayRules: true },
    now: austinHoliday,
    meteredSpaces: 20,
    restrictedSpaces: 1,
    fromLive: true,
  });
  assert.equal(austin.label, "Low");
  assert.equal(austin.detail, HOLIDAY_DEMAND_DETAIL);
  assert.doesNotMatch(austin.detail, /Weekday morning peak/);

  const seattleHoliday = new Date("2027-01-01T08:18:00-08:00");
  assert.equal(isSeattleParkingHoliday(seattleHoliday), true);
  assert.equal(isSeattleParkingHoliday(new Date("2027-07-05T12:00:00-07:00")), true);
  assert.equal(isSeattleParkingHoliday(new Date("2027-01-06T12:00:00-08:00")), false);
  const seattle = demandStatus({
    city: { cityId: "seattle", timezone: "America/Los_Angeles", austinStayRules: false },
    now: seattleHoliday,
    meteredSpaces: 9,
    restrictedSpaces: 0,
    fromLive: true,
  });
  assert.equal(seattle.label, "Unverified");
  assert.match(seattle.detail, /Holiday: office demand likely low/);
  assert.match(seattle.detail, /not a live curb count/);
  assert.doesNotMatch(seattle.detail, /Weekday morning peak/);
});

check("overnight departure uses city-local time and rolls to the next day", () => {
  const overnight = stay({
    arrivalMode: "picked",
    arrivalDay: "wed",
    arrivalTime: "22:00",
    durationHours: 2,
    departureTime: "01:00",
  });
  assert.equal(stayDurationMinutes(overnight, NOW, "America/Chicago"), 180);
  const seattleNow = new Date("2027-01-06T18:00:00-08:00");
  const seattleArrival = arrivalDate(
    stay({ arrivalMode: "picked", arrivalDay: "wed", arrivalTime: "14:00" }),
    seattleNow,
    "America/Los_Angeles",
  );
  const seattleClock = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    hourCycle: "h23",
  }).format(seattleArrival);
  assert.equal(seattleClock, "14");
});

check("Seattle segment titles use short title case", () => {
  assert.equal(
    seattleSegmentTitle("1ST AVE BETWEEN STEWART ST AND VIRGINIA ST · NE side"),
    "1st Ave · Stewart–Virginia · NE side",
  );
  assert.equal(
    occupancySummary(
      "SDOT paid occupancy 4/9 (44%)",
      "SDOT paid-occupancy snapshot as of Dec 30, 7:59 PM PT (15h ago). This is not a real-time curb count.",
    ),
    "SDOT paid occupancy 4/9 (44%) · Dec 30, 7:59 PM PT (15h ago) · not a live curb count",
  );
});

check("stale SDOT occupancy stays historical and is not treated as current vacancy", () => {
  const stale = occupancyFreshness({
    observedAt: "2026-12-30T19:59:00.000",
    ratioLabel: "SDOT paid occupancy 0/3 (0%)",
    now: Date.parse("2026-12-31T20:00:00Z"),
  });
  assert.equal(stale.status, "stale");
  assert.equal(stale.primary, "Occupancy unknown");
  assert.match(stale.secondary ?? "", /0\/3/);
  assert.match(stale.secondary ?? "", /historical paid occupancy, not current vacancy/);
  assert.doesNotMatch(stale.primary, /available|open spaces/i);
  const recent = occupancyFreshness({
    observedAt: "2026-12-31T11:59:00.000",
    ratioLabel: "SDOT paid occupancy 4/9 (44%)",
    now: Date.parse("2026-12-31T20:30:00Z"),
  });
  assert.equal(recent.status, "recent");
  const health = occupancySourceHealth("2026-12-29T19:59:00.000", Date.parse("2026-12-31T20:00:00Z"));
  assert.equal(health.degraded, true);
});

check("known Seattle 120-minute limits conflict with a 4-hour stay", () => {
  const zone = {
    id: "sea-1",
    blockName: "1ST AVE BETWEEN STEWART ST AND VIRGINIA ST · NE side",
    parkingType: "Paid Parking",
    hours: "Paid hours unverified — check posted signs",
    timeLimit: "120 min",
    spaces: "9",
    restrictions: "SDOT paid occupancy 4/9 (44%)",
    description: "snapshot",
    mobilePayId: "",
    category: "metered" as const,
    coordinates: [[[-122.3413, 47.6102], [-122.3411, 47.6104]]] as [number, number][][],
    observedAt: "2026-12-30T19:59:00.000",
  };
  const twoHour = evaluateSeattleStay({
    zone,
    choice: stay({ durationHours: 2 }),
    now: new Date("2026-12-31T20:00:00Z"),
    timeZone: "America/Los_Angeles",
  });
  assert.equal(twoHour.kind, "unknown");
  assert.match(twoHour.detail, /120 min/);
  const fourHour = evaluateSeattleStay({
    zone,
    choice: stay({ durationHours: 4 }),
    now: new Date("2026-12-31T20:00:00Z"),
    timeZone: "America/Los_Angeles",
  });
  assert.equal(fourHour.kind, "conflict");
  assert.match(fourHour.detail, /120 min/);
});

check("recommendation waypoints stay separate from camera locations", () => {
  const camera = {
    id: "sea-CMR-0444",
    name: "Alaskan Way & Elliott Way",
    lat: 47.608724,
    lng: -122.342892,
    dist: 467,
  };
  const zone = {
    id: "sea-western",
    blockName: "WESTERN AVE BETWEEN PIKE ST AND PINE ST · SW side",
    parkingType: "Paid Parking",
    hours: "Paid hours unverified — check posted signs",
    timeLimit: "120 min",
    spaces: "3",
    restrictions: "SDOT paid occupancy 1/3 (33%)",
    description: "snapshot",
    mobilePayId: "",
    category: "metered" as const,
    coordinates: [[[-122.3418, 47.6094], [-122.3416, 47.6096]]] as [number, number][][],
    observedAt: "2026-12-30T19:59:00.000",
  };
  const result = recommendBlocks({
    origin: { lat: 47.6093968, lng: -122.3414102 },
    zones: [zone],
    spaces: [],
    reports: {},
    stay: stay({ durationHours: 2 }),
    now: new Date("2026-12-31T20:00:00Z"),
    cameras: [camera],
    unverifiedCurb: true,
    cityId: "seattle",
    timezone: "America/Los_Angeles",
  });
  assert.equal(result.blocks.length, 1);
  const block = result.blocks[0];
  assert.ok(block);
  assert.notEqual(block.destLat, camera.lat);
  assert.notEqual(block.destLng, camera.lng);
  assert.match(block.blockLabel, /Western Ave/);
  assert.match(block.cameraNote ?? "", /Nearby camera: Alaskan Way & Elliott Way/);
  assert.match(block.cameraNote ?? "", /not street-verified/);
  assert.match(block.cameraNote ?? "", /not street-verified/);
  assert.ok(
    nearbyCameraNote("Alaskan Way & Elliott Way", camera, { lat: block.destLat, lng: block.destLng }),
  );
});

check("Austin navigation waypoints match source curb geometry", () => {
  const zones = waypointFixture as CurbZone[];
  const expected = [
    { cameraId: "132", blockName: "LAVACA ST 501 WC", lat: 30.268494137315276, lng: -97.74539506700128 },
    { cameraId: "1497", blockName: "SAN ANTONIO ST 301 WC", lat: 30.26681949127569, lng: -97.74839509200038 },
    { cameraId: "351", blockName: "W 6TH ST 300 SC", lat: 30.268882440282443, lng: -97.74602720214513 },
  ];
  for (const item of expected) {
    const camera = CAMERA_BY_ID[item.cameraId];
    assert.ok(camera);
    const target = curbDirectionsTarget(item.cameraId, camera.lat, camera.lng, zones, item.blockName);
    assert.equal(target.kind, "curb");
    assert.equal(target.blockName, item.blockName);
    assert.ok(Math.abs(target.lat - item.lat) < 1e-9, `${item.blockName} lat`);
    assert.ok(Math.abs(target.lng - item.lng) < 1e-9, `${item.blockName} lng`);
    assert.notEqual(target.lat, camera.lat);
    assert.notEqual(target.lng, camera.lng);
  }
  const fallback = curbDirectionsTarget("132", CAMERA_BY_ID["132"].lat, CAMERA_BY_ID["132"].lng, [], null);
  assert.equal(fallback.kind, "intersection");
  assert.equal(directionsFallbackNote("intersection"), "Directions to nearby intersection — check the curb.");
});

check("Seattle ranking skips intersection-only camera fallbacks", () => {
  const camera = {
    id: "sea-CMR-T01",
    name: "1st Ave & Stewart",
    lat: 47.6104741,
    lng: -122.3414476,
    dist: 120,
  };
  const result = recommendBlocks({
    origin: { lat: 47.6093968, lng: -122.3414102 },
    zones: [],
    spaces: [],
    reports: {},
    stay: stay({ durationHours: 2 }),
    now: new Date("2027-01-06T18:00:00Z"),
    cameras: [camera],
    unverifiedCurb: true,
    cityId: "seattle",
    timezone: "America/Los_Angeles",
  });
  assert.equal(result.blocks.length, 0);
  assert.ok(result.backup);
});

check("holiday meter fee stays separate from a free-curb claim", () => {
  const holiday = evaluateStay({
    cameraId: "132",
    lat: CAMERA_BY_ID["132"].lat,
    lng: CAMERA_BY_ID["132"].lng,
    zones: fixture.zones,
    choice: stay({ arrivalMode: "now", durationHours: 2 }),
    now: new Date("2027-01-01T10:00:00-06:00"),
    timeZone: "America/Chicago",
  });
  assert.equal(holiday.kind, "ok", holiday.detail);
  assert.equal(holiday.costLabel, "Metered curb — no meter fee for selected visit (holiday)");
  assert.match(holiday.detail, /meters are not enforced on this holiday/);
  assert.match(holiday.detail, /Time limits and posted signs/);
  const weekday = verdict("132", stay({ durationHours: 2 }));
  assert.notEqual(weekday.costLabel, "Metered curb — no meter fee for selected visit (holiday)");
  const overnight = evaluateStay({
    cameraId: "132",
    lat: CAMERA_BY_ID["132"].lat,
    lng: CAMERA_BY_ID["132"].lng,
    zones: fixture.zones,
    choice: stay({ arrivalMode: "picked", arrivalDay: "thu", arrivalTime: "23:00", durationHours: 2 }),
    now: new Date("2026-12-31T12:00:00-06:00"),
    timeZone: "America/Chicago",
  });
  assert.notEqual(overnight.costLabel, "Metered curb — no meter fee for selected visit (holiday)");
});

check("Seattle payment guidance stays compact and hides on fee-exempt holidays", () => {
  assert.equal(seattlePaymentNote({ feeExempt: true, zoneKnown: true }), null);
  assert.equal(seattlePaymentNote({ feeExempt: false, zoneKnown: false }), "Check posted signs / payment app.");
  assert.match(seattlePaymentNote({ feeExempt: false, zoneKnown: true }) ?? "", /PayByPhone/);
  assert.doesNotMatch(seattlePaymentNote({ feeExempt: false, zoneKnown: true }) ?? "", /Park ATX/);
});

check("future or missing occupancy stays unknown", () => {
  const future = occupancyFreshness({
    observedAt: "2027-01-02T12:00:00.000",
    ratioLabel: "SDOT paid occupancy 1/4 (25%)",
    now: Date.parse("2027-01-01T20:00:00Z"),
  });
  assert.equal(future.status, "missing");
  assert.equal(future.primary, "Occupancy unknown");
  const missing = occupancyFreshness({ observedAt: null, now: Date.parse("2027-01-01T20:00:00Z") });
  assert.equal(missing.primary, "Occupancy unknown");
});

check("snapshot labels never call a cached photo live", () => {
  const label = snapshotAgeLabel("2027-01-06T18:00:00.000Z", Date.parse("2027-01-06T18:02:00.000Z"));
  assert.match(label, /Retrieved/);
  assert.match(label, /Capture time unavailable/);
  assert.equal((label.match(/Capture time unavailable/g) || []).length, 1);
  assert.match(label, /cached photo, not a live view/);
  assert.doesNotMatch(label, /\blive snapshot\b/i);
});

check("exact 4 hrs exceeds a 3 hr limit", () => {
  const result = verdict("132", stay({ durationHours: 4 }));
  assert.equal(result.kind, "conflict");
  assert.match(result.detail, /4h stay/);
});

check("conflict blocks are excluded from recommendations", () => {
  const origin = CAMERA_BY_ID["132"];
  const fourHour = recommendBlocks({
    origin,
    zones: fixture.zones,
    spaces: fixture.spaces,
    reports: {},
    stay: stay({ durationHours: 4 }),
    now: NOW,
  });
  assert.ok(fourHour.blocks.length < 3 || fourHour.blocks.every((block) => block.stay.kind !== "conflict"));
  assert.ok(fourHour.blocks.every((block) => block.stay.kind !== "conflict"));
  assert.ok(!fourHour.blocks.some((block) => block.camera.id === "132"));

  const conflictZones = [
    ...fixture.zones.map((zone) => ({
      ...zone,
      parkingType: "Bus Stop",
      category: "noparking" as const,
      timeLimit: "All Day",
      hours: "Mon-Sun: All Day",
      spaces: "—",
    })),
    ...CURB_CAMERA_IDS.flatMap((cameraId) => {
      const camera = CAMERA_BY_ID[cameraId];
      const audit = auditOf(cameraId);
      if (!camera || !audit?.lookingStreet) return [];
      const street = audit.lookingStreet
        .replace(/\bStreet\b/gi, "ST")
        .replace(/\bAvenue\b/gi, "AVE")
        .toUpperCase();
      const side = visibleCompassSide(cameraId);
      const faces = side === "both" || !side ? ["NC", "SC", "EC", "WC"] : [`${side}C`];
      const names = audit.targetBlockNames.length ? audit.targetBlockNames : faces.map((face) => `${street} 100 ${face}`);
      return names.map((blockName, index) => ({
        id: `conflict-${cameraId}-${index}`,
        blockName,
        parkingType: "Bus Stop",
        hours: "Mon-Sun: All Day",
        timeLimit: "All Day",
        spaces: "—",
        restrictions: "",
        description: "",
        mobilePayId: "",
        category: "noparking" as const,
        coordinates: [[[camera.lng, camera.lat]]] as [number, number][][],
      }));
    }),
  ];
  const none = recommendBlocks({
    origin,
    zones: conflictZones,
    spaces: fixture.spaces,
    reports: {},
    stay: stay({ durationHours: 4 }),
    now: NOW,
  });
  assert.equal(none.blocks.length, 0);
  assert.ok(none.emptyReason);
  assert.match(none.emptyReason ?? "", /No nearby curb blocks fit a 4-hour stay/);
  assert.ok(none.backup);
});

check("garage entrance routing, walking mode, and Capitol after-hours", () => {
  const capitol = VISITOR_GARAGE_BY_ID.capitol;
  assert.equal(capitol.entranceLat, 30.273216);
  assert.equal(capitol.entranceLng, -97.737549);
  const walkGoogle = walkingDirectionsUrl("google", capitol.entranceLat, capitol.entranceLng);
  const walkApple = walkingDirectionsUrl("apple", capitol.entranceLat, capitol.entranceLng);
  const driveGoogle = drivingDirectionsUrl("google", capitol.entranceLat, capitol.entranceLng, capitol.name);
  const driveApple = drivingDirectionsUrl("apple", capitol.entranceLat, capitol.entranceLng, capitol.name);
  assert.match(walkGoogle, /travelmode=walking/);
  assert.match(walkApple, /dirflg=w/);
  assert.match(driveGoogle, /travelmode=driving/);
  assert.match(driveApple, /dirflg=d/);
  assert.match(walkGoogle, /30\.273216/);
  assert.match(driveGoogle, /-97\.737549/);

  const weekdayAfternoon = garageVisitFit(
    capitol,
    new Date("2027-01-06T14:00:00-06:00"),
    new Date("2027-01-06T16:00:00-06:00"),
  );
  assert.equal(weekdayAfternoon.coversVisit, true);
  const afterClose = garageVisitFit(
    capitol,
    new Date("2027-01-08T19:00:00-06:00"),
    new Date("2027-01-08T21:00:00-06:00"),
  );
  assert.equal(afterClose.coversVisit, false);
  assert.equal(afterClose.flag, "Closes 6:30 PM — doesn't cover your departure");
  const weekend = garageVisitFit(
    capitol,
    new Date("2027-01-09T14:00:00-06:00"),
    new Date("2027-01-09T16:00:00-06:00"),
  );
  assert.equal(weekend.flag, "Weekend hours unverified — check before driving");

  const eveningBackup = recommendBlocks({
    origin: CAMERA_BY_ID["564"],
    zones: fixture.zones,
    spaces: fixture.spaces,
    reports: {},
    stay: stay({ arrivalDay: "fri", arrivalTime: "19:00", durationHours: 2 }),
    now: new Date("2027-01-08T12:00:00-06:00"),
  });
  assert.ok(eveningBackup.backup);
  assert.notEqual(eveningBackup.backup?.id, "capitol");
  assert.ok(eveningBackup.backup?.id === "seaholm" || eveningBackup.backup?.id === "acc-5th");
});

check("straight-line labels keep the words at every distance", () => {
  assert.equal(formatStraightLine(320), "~320 m straight-line");
  assert.equal(formatStraightLine(1609.344), "1.0 mi straight-line");
  assert.match(formatStraightLine(1287), /straight-line/);
  assert.doesNotMatch(formatStraightLine(1287), /\baway\b/);
  assert.doesNotMatch(formatStraightLine(320), /\bwalk/i);
});

check("unreliable walk routes fall back instead of inventing a long detour", () => {
  const from = { lat: 47.6104741, lng: -122.3414476 };
  const to = { lat: 47.6093968, lng: -122.3414102 };
  assert.equal(
    walkRouteReliable({ distanceMeters: 140, durationSeconds: 110, minutes: 2 }, from, to),
    true,
  );
  assert.equal(
    walkRouteReliable({ distanceMeters: 3610.6, durationSeconds: 2700, minutes: 45 }, from, to),
    false,
  );
});

check("walk times use realistic pace when OSRM duration looks like driving", () => {
  assert.equal(walkingMinutesFromRoute(480, 40), 6);
  assert.equal(walkingMinutesFromRoute(943, 102.9), 12);
  assert.equal(walkingMinutesFromRoute(40, 8), 1);
  assert.equal(formatWalkLabel(6, 482.8, "Four Seasons Hotel Austin"), "~6 min walk (0.3 mi) to Four Seasons Hotel Austin");
  assert.equal(roundCoord(30.2677123), 30.2677);
  assert.equal(
    walkCacheKey({ lat: 30.2677123, lng: -97.7426123 }, { lat: 30.2649123, lng: -97.7469123 }),
    "30.2677,-97.7426>30.2649,-97.7469",
  );
  assert.doesNotMatch(formatWalkLabel(6, 482.8, "Four Seasons Hotel Austin"), /straight-line/);
});

check("Austin sampled navigation uses canonical curb waypoints, not camera coordinates", () => {
  const samples = [
    { cameraId: "132", lat: 30.268494137315276, lng: -97.74539506700128, blockName: "LAVACA ST 501 WC" },
    { cameraId: "564", lat: 30.269543121901588, lng: -97.74422836019494, blockName: "W 7TH ST 200 NC" },
    { cameraId: "351", lat: 30.268882440282443, lng: -97.74602720214513, blockName: "W 6TH ST 300 SC" },
  ] as const;
  for (const sample of samples) {
    const camera = CAMERA_BY_ID[sample.cameraId];
    assert.ok(camera);
    const stayResult = verdict(sample.cameraId, stay({ durationHours: 2 }));
    const target = curbDirectionsTarget(sample.cameraId, camera.lat, camera.lng, fixture.zones, stayResult.zoneName);
    assert.equal(target.kind, "curb");
    assert.equal(target.blockName, sample.blockName);
    assert.equal(target.lat, sample.lat);
    assert.equal(target.lng, sample.lng);
    assert.notEqual(target.lat, camera.lat);
    assert.notEqual(target.lng, camera.lng);
  }
  const sanAntonio = {
    id: "sea-skip",
    blockName: "SAN ANTONIO ST 301 WC",
    parkingType: "Paystation",
    hours: "Mon-Sat: 8am-6pm",
    timeLimit: "3 hr",
    spaces: "4",
    restrictions: "",
    description: "",
    mobilePayId: "",
    category: "metered" as const,
    coordinates: [[[-97.7485, 30.2667], [-97.7483, 30.26694]]] as [number, number][][],
  };
  const camera = CAMERA_BY_ID["1497"];
  assert.ok(camera);
  const target = curbDirectionsTarget("1497", camera.lat, camera.lng, [sanAntonio], "SAN ANTONIO ST 301 WC");
  const midpoint = polylineMidpoint(sanAntonio.coordinates);
  assert.ok(midpoint);
  assert.equal(target.kind, "curb");
  assert.equal(target.lat, midpoint.lat);
  assert.equal(target.lng, midpoint.lng);
  assert.ok(haversineMeters(camera.lat, camera.lng, target.lat, target.lng) > 8);
  const fallback = curbDirectionsTarget("1497", camera.lat, camera.lng, [], null);
  assert.equal(fallback.kind, "intersection");
  assert.equal(directionsFallbackNote(fallback.kind), "Directions to nearby intersection — check the curb.");
});

check("garage estimates and stronger alternatives stay within published rates", () => {
  const pike = SEATTLE_VISITOR_GARAGES.find((garage) => garage.id === "sea-pike-place");
  assert.ok(pike);
  const twoHour = garageStayEstimate(pike, stay({ durationHours: 2 }), new Date("2026-12-31T21:00:00Z"), "America/Los_Angeles");
  assert.equal(twoHour.amount, 16);
  const fourHour = garageStayEstimate(pike, stay({ durationHours: 4 }), new Date("2026-12-31T21:00:00Z"), "America/Los_Angeles");
  assert.equal(fourHour.amount, 32);
  const seaholm = VISITOR_GARAGE_BY_ID.seaholm;
  assert.ok(seaholm);
  assert.equal(garageStayEstimate(seaholm, stay({ durationHours: 2 }), new Date("2026-12-31T21:00:00Z")).label, "See rates");
  assert.equal(
    garageAlternativeIsStronger({
      streetMeters: [1100, 1200, 1300],
      streetVerified: [false, false, false],
      garageMeters: 85,
      garageCoversVisit: true,
    }),
    true,
  );
  assert.equal(
    garageAlternativeIsStronger({
      streetMeters: [180, 220, 300],
      streetVerified: [true, true, true],
      garageMeters: 500,
      garageCoversVisit: true,
    }),
    false,
  );
  const overnight = garageVisitFit(
    pike,
    new Date("2026-12-31T23:30:00-08:00"),
    new Date("2027-01-01T01:30:00-08:00"),
    "America/Los_Angeles",
  );
  assert.equal(overnight.coversVisit, true);
  const afterClose = garageVisitFit(
    pike,
    new Date("2027-01-01T01:30:00-08:00"),
    new Date("2027-01-01T03:00:00-08:00"),
    "America/Los_Angeles",
  );
  assert.equal(afterClose.coversVisit, false);
});

check("Seattle source health counts stale occupancy without implying vacancy", () => {
  const snapshot = occupancySourceSnapshot(
    [
      { observedAt: "2026-12-30T19:59:00.000" },
      { observedAt: "2026-12-30T19:59:00.000" },
      { observedAt: null },
    ],
    { fetchedAt: "2026-12-31T20:00:00.000Z", source: "live", now: Date.parse("2026-12-31T20:00:00Z") },
  );
  assert.equal(snapshot.recordCount, 3);
  assert.equal(snapshot.staleCount, 3);
  assert.equal(snapshot.staleProportion, 1);
  assert.equal(snapshot.newestObservedAt, "2026-12-30T19:59:00.000");
});

check("curb Directions use driving mode and the matched segment midpoint", () => {
  const cases = [
    { cameraId: "132", blockName: "LAVACA ST 501 WC" },
    { cameraId: "564", blockName: "W 7TH ST 200 NC" },
    { cameraId: "6", blockName: "W 3RD ST 300 NC" },
    { cameraId: "124", blockName: "S CONGRESS AVE 1404 WC" },
  ] as const;

  for (const item of cases) {
    const camera = CAMERA_BY_ID[item.cameraId];
    assert.ok(camera, `missing camera ${item.cameraId}`);
    const stayResult = verdict(item.cameraId, stay({ durationHours: 2 }));
    const target = curbDirectionsTarget(
      item.cameraId,
      camera.lat,
      camera.lng,
      fixture.zones,
      stayResult.zoneName,
    );
    assert.equal(target.blockName, item.blockName, `${item.cameraId} targeted ${target.blockName}`);
    const zone = matchBlockZones(item.cameraId, camera.lat, camera.lng, fixture.zones).parkable.find(
      (candidate) => candidate.blockName === item.blockName,
    );
    assert.ok(zone, `missing parkable zone ${item.blockName}`);
    const midpoint = polylineMidpoint(zone.coordinates);
    assert.ok(midpoint);
    assert.equal(target.lat, midpoint.lat);
    assert.equal(target.lng, midpoint.lng);
    assert.ok(
      haversineMeters(camera.lat, camera.lng, target.lat, target.lng) > 8,
      `${item.cameraId} still targeted the intersection camera`,
    );

    const google = drivingDirectionsUrl("google", target.lat, target.lng, item.blockName);
    const apple = drivingDirectionsUrl("apple", target.lat, target.lng, item.blockName);
    assert.equal(
      google,
      `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=driving`,
    );
    assert.equal(apple, `https://maps.apple.com/?daddr=${target.lat},${target.lng}&dirflg=d`);
  }

  const camera = CAMERA_BY_ID["132"];
  const fallback = curbDirectionsTarget("132", camera.lat, camera.lng, [], null);
  assert.equal(fallback.lat, camera.lat);
  assert.equal(fallback.lng, camera.lng);
  assert.equal(fallback.blockName, null);
  assert.equal(fallback.kind, "intersection");

  const walkGoogle = walkingDirectionsUrl("google", camera.lat, camera.lng);
  const walkApple = walkingDirectionsUrl("apple", camera.lat, camera.lng);
  assert.match(walkGoogle, /travelmode=walking/);
  assert.match(walkApple, /dirflg=w/);
});

check("backup garage suitability wording follows verified hours", () => {
  const weekdayArrival = new Date("2027-01-06T14:00:00-06:00");
  const weekdayDeparture = new Date("2027-01-06T16:00:00-06:00");
  const eveningArrival = new Date("2027-01-08T19:00:00-06:00");
  const eveningDeparture = new Date("2027-01-08T21:00:00-06:00");

  const seaholmFit = garageVisitFit(VISITOR_GARAGE_BY_ID.seaholm, weekdayArrival, weekdayDeparture);
  assert.equal(backupGarageTitle(seaholmFit), "Nearest suitable public visitor garage");
  assert.equal(garageStayLabel(seaholmFit), "Open for your stay");

  const capitolFit = garageVisitFit(VISITOR_GARAGE_BY_ID.capitol, weekdayArrival, weekdayDeparture);
  assert.equal(backupGarageTitle(capitolFit), "Nearest suitable public visitor garage");

  for (const id of ["city-hall", "central-library", "acc-2nd", "otc"] as const) {
    const fit = garageVisitFit(VISITOR_GARAGE_BY_ID[id], weekdayArrival, weekdayDeparture);
    assert.equal(fit.hoursVerified, false, id);
    assert.equal(fit.coversVisit, false, id);
    assert.equal(backupGarageTitle(fit), BACKUP_HOURS_UNVERIFIED);
    assert.equal(garageStayLabel(fit), BACKUP_HOURS_UNVERIFIED);
    assert.doesNotMatch(backupGarageTitle(fit), /suitable|open/i);
  }

  const capitolEvening = garageVisitFit(VISITOR_GARAGE_BY_ID.capitol, eveningArrival, eveningDeparture);
  assert.equal(capitolEvening.coversVisit, false);
  assert.doesNotMatch(backupGarageTitle(capitolEvening), /suitable|open for your stay/i);

  const weekdayBackup = recommendBlocks({
    origin: CAMERA_BY_ID["132"],
    zones: fixture.zones,
    spaces: fixture.spaces,
    reports: {},
    stay: stay({ durationHours: 2 }),
    now: NOW,
  });
  assert.ok(weekdayBackup.backup);
  assert.ok(weekdayBackup.backupTitle);
  if (weekdayBackup.backup && ["seaholm", "acc-5th", "capitol"].includes(weekdayBackup.backup.id)) {
    assert.equal(weekdayBackup.backupTitle, "Nearest suitable public visitor garage");
  } else {
    assert.equal(weekdayBackup.backupTitle, BACKUP_HOURS_UNVERIFIED);
    assert.doesNotMatch(weekdayBackup.backupTitle ?? "", /suitable|open/i);
  }

  const eveningBackup = recommendBlocks({
    origin: CAMERA_BY_ID["564"],
    zones: fixture.zones,
    spaces: fixture.spaces,
    reports: {},
    stay: stay({ arrivalDay: "fri", arrivalTime: "19:00", durationHours: 2 }),
    now: new Date("2027-01-08T12:00:00-06:00"),
  });
  assert.ok(eveningBackup.backup);
  assert.ok(eveningBackup.backup?.id === "seaholm" || eveningBackup.backup?.id === "acc-5th");
  assert.equal(eveningBackup.backupTitle, "Nearest suitable public visitor garage");
});

check("matched segment mobilePayId is returned without borrowing nearby codes", () => {
  const expected: Record<string, string | null> = {
    "564": "39135",
    "1389": "39153",
    "132": "39165",
    "6": "39200",
    "435": "40013",
    "124": null,
  };
  for (const [cameraId, code] of Object.entries(expected)) {
    const camera = CAMERA_BY_ID[cameraId];
    assert.ok(camera, `missing camera ${cameraId}`);
    const matched = matchedMobilePayId(cameraId, camera.lat, camera.lng, fixture.zones);
    assert.equal(matched, code, `${cameraId} mobilePayId ${matched}`);
  }

  const camera124 = CAMERA_BY_ID["124"];
  const nearbyBorrowed = fixture.zones
    .filter((zone) => zone.blockName === "S CONGRESS AVE 1500 WC" || zone.blockName === "S CONGRESS AVE 1404 EC")
    .map((zone) => zone.mobilePayId)
    .filter(Boolean);
  assert.ok(nearbyBorrowed.includes("40010"));
  assert.ok(nearbyBorrowed.includes("40007"));
  assert.equal(matchedMobilePayId("124", camera124.lat, camera124.lng, fixture.zones), null);

  const paid = curbPayInfo({
    cameraId: "132",
    lat: CAMERA_BY_ID["132"].lat,
    lng: CAMERA_BY_ID["132"].lng,
    zones: fixture.zones,
    choice: stay({ durationHours: 2 }),
    now: NOW,
  });
  assert.match(paid.badge, /Paid public parking/);
  assert.match(paid.badge, /Metered · \$4 est\./);
  const unverified = curbPayInfo({
    cameraId: "1389",
    lat: CAMERA_BY_ID["1389"].lat,
    lng: CAMERA_BY_ID["1389"].lng,
    zones: fixture.zones,
    choice: stay({ durationHours: 2 }),
    now: NOW,
  });
  assert.match(unverified.badge, /Paid public parking/);
  assert.match(unverified.badge, /Time limit unverified — check sign/);
  const missing = curbPayInfo({
    cameraId: "124",
    lat: camera124.lat,
    lng: camera124.lng,
    zones: fixture.zones,
    choice: stay({ durationHours: 2 }),
    now: NOW,
  });
  assert.equal(missing.mobilePayId, null);
  assert.equal(missing.parkAtxLabel, "Park ATX code: check posted sign");

  const fourHour = curbPayInfo({
    cameraId: "132",
    lat: CAMERA_BY_ID["132"].lat,
    lng: CAMERA_BY_ID["132"].lng,
    zones: fixture.zones,
    choice: stay({ durationHours: 4 }),
    now: NOW,
  });
  assert.match(fourHour.badge, /Paid public parking/);
  assert.doesNotMatch(fourHour.badge, /Restricted/);

  const lavaca = fixture.zones.find((zone) => zone.blockName === "LAVACA ST 501 WC" && /paystation/i.test(zone.parkingType));
  assert.ok(lavaca, "missing LAVACA ST 501 WC paystation");
  const restricted = curbPayInfo({
    cameraId: "132",
    lat: CAMERA_BY_ID["132"].lat,
    lng: CAMERA_BY_ID["132"].lng,
    zones: [
      ...fixture.zones,
      {
        ...lavaca,
        id: "restrict-132-bus",
        parkingType: "Bus Stop",
        category: "noparking",
        timeLimit: "All Day",
        hours: "Mon-Sun: All Day",
        spaces: "—",
        mobilePayId: "99999",
      },
    ],
    choice: stay({ durationHours: 2 }),
    now: NOW,
  });
  assert.equal(restricted.badge, "Restricted — check signs");
  assert.equal(restricted.mobilePayId, "39165");

  const mixed = curbPayInfo({
    cameraId: "564",
    lat: CAMERA_BY_ID["564"].lat,
    lng: CAMERA_BY_ID["564"].lng,
    zones: fixture.zones.map((zone) =>
      zone.blockName === "W 7TH ST 200 SC" ? { ...zone, mobilePayId: "39999" } : zone,
    ),
    choice: stay({ durationHours: 2 }),
    now: NOW,
  });
  assert.equal(mixed.mobilePayId, null);
  assert.equal(mixed.parkAtxLabel, "Park ATX code: check posted sign");
});

check("tiny feedback samples stay honest", () => {
  assert.equal(
    feedbackSummary({
      checkInCount: 0,
      parkedCount: 2,
      feedbackCount: 2,
      feedbackMatched: 2,
      feedbackTighter: 0,
      feedbackWrong: 0,
      typicalStatus: null,
      windowLabel: "Fri around 19:00 CT",
    }),
    "2 feedback responses; both reported a match",
  );
});

check("local destination index covers popular Austin places", () => {
  assert.ok(LOCAL_DESTINATIONS.length >= 40 && LOCAL_DESTINATIONS.length <= 50);
  for (const destination of LOCAL_DESTINATIONS) {
    assert.ok(Number.isFinite(destination.lat) && Number.isFinite(destination.lng), destination.id);
    assert.ok(inAustinSearchBbox(destination.lat, destination.lng), destination.id);
  }
});

check("fuzzy local matching finds casual Austin names", () => {
  assert.equal(searchLocalDestinations("perrys")[0]?.name, "Perry's Steakhouse");
  assert.equal(searchLocalDestinations("four seas")[0]?.name, "Four Seasons Hotel Austin");
  assert.equal(searchLocalDestinations("clarks")[0]?.name, "Clark's Oyster Bar");
  assert.equal(searchLocalDestinations("home sl")[0]?.name, "Home Slice Pizza");
  assert.equal(searchLocalDestinations("capitol")[0]?.name, "Texas State Capitol");
  assert.equal(searchLocalDestinations("city hall")[0]?.name, "Austin City Hall");
});

check("Photon parsing keeps Austin bbox results and drops distant hits", () => {
  const parsed = parsePhotonResults(
    {
      features: [
        {
          geometry: { coordinates: [-97.7435164, 30.2694661] },
          properties: {
            osm_id: 11,
            osm_type: "N",
            name: "Perry's Steakhouse",
            street: "West 7th Street",
            city: "Austin",
            state: "Texas",
          },
        },
        {
          geometry: { coordinates: [-96.797, 32.7767] },
          properties: {
            osm_id: 12,
            osm_type: "N",
            name: "Perry's Steakhouse Dallas",
            city: "Dallas",
            state: "Texas",
          },
        },
        {
          geometry: { coordinates: [-97.7435164, 30.2694661] },
          properties: {
            osm_id: 13,
            osm_type: "W",
            name: "Perry's Steakhouse",
            city: "Austin",
            state: "Texas",
          },
        },
      ],
    },
    "perrys",
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.name, "Perry's Steakhouse");
  assert.ok(inAustinSearchBbox(parsed[0]!.lat, parsed[0]!.lng));
  assert.equal(inAustinSearchBbox(32.7767, -96.797), false);
});

check("Nominatim ranking prefers downtown Austin over distant namesakes", () => {
  const ranked = parseNominatimResults(
    [
      {
        place_id: 1,
        name: "Four Seasons",
        display_name: "Four Seasons, Sprinkle Corner, Austin, Texas",
        lat: "30.3755495",
        lon: "-97.6651202",
      },
      {
        place_id: 2,
        name: "Four Seasons Hotel Austin",
        display_name: "Four Seasons Hotel Austin, San Jacinto Boulevard, Austin, Texas",
        lat: "30.2616127",
        lon: "-97.7419368",
      },
    ],
    "Four Seasons",
  );
  assert.equal(ranked[0]?.name, "Four Seasons Hotel Austin");
});

async function checkAsync(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`ok  ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`fail  ${name}`);
    console.error(error);
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function runAsyncChecks() {
await checkAsync("geocode uses Photon Austin results without Nominatim", async () => {
  clearGeocodeCache();
  const calls: string[] = [];
  const results = await geocodeAustin("Four Seasons", {
    skipNominatimQueue: true,
    fetchImpl: async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("photon.komoot.io")) {
        return jsonResponse({
          features: [
            {
              geometry: { coordinates: [-97.7419368, 30.2616127] },
              properties: {
                osm_id: 21,
                osm_type: "W",
                name: "Four Seasons Hotel Austin",
                city: "Austin",
                state: "Texas",
              },
            },
          ],
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  });
  assert.equal(results[0]?.name, "Four Seasons Hotel Austin");
  assert.equal(calls.length, 1);
  assert.match(calls[0] ?? "", /photon\.komoot\.io/);
});

await checkAsync("geocode falls back to Nominatim when Photon fails or has no Austin hits", async () => {
  clearGeocodeCache();
  const nominatimHit = [
    {
      place_id: 99,
      name: "Four Seasons Hotel Austin",
      display_name: "Four Seasons Hotel Austin, San Jacinto Boulevard, Austin, Texas",
      lat: "30.2616127",
      lon: "-97.7419368",
    },
  ];

  const failedPhoton = await geocodeAustin("four seasons hotel", {
    skipNominatimQueue: true,
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes("photon.komoot.io")) return jsonResponse({ error: "nope" }, 503);
      if (url.includes("nominatim.openstreetmap.org")) return jsonResponse(nominatimHit);
      throw new Error(`unexpected fetch ${url}`);
    },
  });
  assert.equal(failedPhoton[0]?.name, "Four Seasons Hotel Austin");

  clearGeocodeCache();
  const emptyPhoton = await geocodeAustin("four seasons downtown", {
    skipNominatimQueue: true,
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes("photon.komoot.io")) {
        return jsonResponse({
          features: [
            {
              geometry: { coordinates: [-96.797, 32.7767] },
              properties: { osm_id: 44, osm_type: "N", name: "Four Seasons Dallas", city: "Dallas", state: "Texas" },
            },
          ],
        });
      }
      if (url.includes("nominatim.openstreetmap.org")) return jsonResponse(nominatimHit);
      throw new Error(`unexpected fetch ${url}`);
    },
  });
  assert.equal(emptyPhoton[0]?.name, "Four Seasons Hotel Austin");

  clearGeocodeCache();
  const timedOut = await geocodeAustin("four seasons rainey", {
    skipNominatimQueue: true,
    photonTimeoutMs: 20,
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes("photon.komoot.io")) {
        throw Object.assign(new Error("aborted"), { name: "AbortError" });
      }
      if (url.includes("nominatim.openstreetmap.org")) return jsonResponse(nominatimHit);
      throw new Error(`unexpected fetch ${url}`);
    },
  });
  assert.equal(timedOut[0]?.name, "Four Seasons Hotel Austin");
});

check("usage tracking sanitizes queries, visitor ids, and bot agents", () => {
  assert.equal(sanitizeSearchQuery("  City   Hall\n"), "City Hall");
  assert.equal(sanitizeSearchQuery("x".repeat(120)).length, 80);
  assert.equal(sanitizeVisitorId("not a valid id"), null);
  assert.equal(sanitizeVisitorId("visitor-1234"), "visitor-1234");
  assert.equal(isBotUserAgent("Mozilla/5.0"), false);
  assert.equal(isBotUserAgent("Googlebot/2.1"), true);
  assert.equal(isBotUserAgent("HeadlessChrome/120.0"), true);
  assert.equal(isBotUserAgent(""), true);
});

check("old Grok host redirects page visits and leaves APIs and other hosts alone", () => {
  const page = {
    method: "GET",
    accept: "text/html",
    fetchDest: "document",
    fetchMode: "navigate",
    vercel: false,
    publishedGrokApp: false,
  };
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      pathname: "/",
      search: "?city=seattle",
      host: "curb-check.apps.grok.bot",
      forwardedHost: null,
    }),
    "https://curbcheck.dragoncorp.net/?city=seattle&via=old-link",
  );
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      pathname: "/",
      search: "?city=seattle&utm_source=reddit",
      host: "curb-check.apps.grok.bot",
      forwardedHost: "curb-check.apps.grok.bot",
    }),
    "https://curbcheck.dragoncorp.net/?city=seattle&utm_source=reddit&via=old-link",
  );
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      pathname: "/api/stats",
      search: "",
      host: "curb-check.apps.grok.bot",
      forwardedHost: null,
    }),
    null,
  );
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      pathname: "/api/mcp",
      search: "",
      host: "curb-check.apps.grok.bot",
      forwardedHost: null,
    }),
    null,
  );
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      pathname: "/",
      search: "?city=seattle",
      host: "curbcheck.dragoncorp.net",
      forwardedHost: null,
    }),
    null,
  );
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      pathname: "/",
      search: "",
      host: "curb-check-git-preview.vercel.app",
      forwardedHost: null,
      vercel: true,
    }),
    null,
  );
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      pathname: "/",
      search: "",
      host: "127.0.0.1:3000",
      forwardedHost: null,
    }),
    null,
  );
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      pathname: "/",
      search: "",
      host: "localhost:3000",
      forwardedHost: null,
    }),
    null,
  );
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      method: "GET",
      accept: "application/json",
      fetchDest: null,
      fetchMode: null,
      pathname: "/",
      search: "",
      host: "curb-check.apps.grok.bot",
      forwardedHost: null,
    }),
    null,
  );
  const redirected = oldHostRedirectUrl({
    ...page,
    pathname: "/",
    search: "?via=old-link",
    host: "curbcheck.dragoncorp.net",
    forwardedHost: null,
  });
  assert.equal(redirected, null);
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      pathname: "/",
      search: "?city=seattle",
      host: "internal.grok.local",
      forwardedHost: null,
      publishedGrokApp: true,
      publicOrigin: "https://curb-check.apps.grok.bot",
    }),
    "https://curbcheck.dragoncorp.net/?city=seattle&via=old-link",
  );
  assert.equal(
    oldHostRedirectUrl({
      ...page,
      pathname: "/",
      search: "?city=seattle",
      host: "internal.grok.local",
      forwardedHost: null,
      publishedGrokApp: true,
      vercel: true,
    }),
    null,
  );
});

check("visit sources keep only a coarse hostname or tag", () => {
  assert.equal(sanitizeReferrerHost("https://www.reddit.com/r/austin/comments/abc?utm=1"), "www.reddit.com");
  assert.equal(sanitizeReferrerHost("https://curbcheck.dragoncorp.net/?city=seattle"), null);
  assert.equal(sanitizeReferrerHost("https://curb-check.apps.grok.bot/"), null);
  assert.equal(sanitizeReferrerHost("https://203.0.113.10/path"), null);
  assert.equal(sanitizeSourceTag(" Reddit "), "reddit");
  assert.equal(sanitizeSourceTag("https://evil.example/path"), null);
  assert.equal(sanitizeSourceTag("x".repeat(80))?.length, 32);
  assert.equal(
    coarseVisitSource({
      referrer: "https://t.co/abc?x=1",
      utmSource: "",
      ref: "",
      via: "",
    }),
    "t.co",
  );
  assert.equal(coarseVisitSource({ referrer: "", utmSource: "", ref: "", via: "" }), "direct");
  assert.equal(
    coarseVisitSource({
      referrer: "https://www.reddit.com/r/seattle",
      via: "old-link",
    }),
    "old-link/www.reddit.com",
  );
  assert.equal(
    coarseVisitSource({
      referrer: "https://curb-check.apps.grok.bot/?city=seattle",
    }),
    "old-link",
  );
  assert.equal(
    coarseVisitSource({
      referrer: "https://x.com/launch",
      utmSource: "newsletter",
      via: "old-link",
    }),
    "old-link/newsletter",
  );
  assert.equal(coarseVisitSource({ referrer: "not a url", utmSource: "<script>" }), "direct");
});

check("city switcher defaults to Austin and accepts Seattle", () => {
  assert.equal(parseCityId(null), "austin");
  assert.equal(parseCityId("austin"), "austin");
  assert.equal(parseCityId("seattle"), "seattle");
  assert.equal(parseCityId("nyc"), "austin");
  assert.equal(cityFromSearch(""), "austin");
  assert.equal(cityFromSearch("?city=seattle"), "seattle");
  assert.equal(cityUrl("seattle"), "?city=seattle");
  assert.equal(cityUrl("austin", "?city=seattle"), "");
  assert.equal(getCity("austin").cameras.length, 85);
  assert.equal(getCity("seattle").beta, true);
  assert.equal(getCity("seattle").timezone, "America/Los_Angeles");
});

check("Seattle camera ids stay separate from Austin numeric ids", () => {
  assert.ok(SEATTLE_CAMERAS.length >= 100);
  assert.equal(SEATTLE_CAMERA_IDS.has("564"), false);
  assert.equal(parseCameraId("564"), "564");
  const sample = SEATTLE_CAMERAS[0];
  assert.ok(sample);
  assert.equal(parseCameraId(sample.id), sample.id);
  assert.equal(parseCameraId("sea-CMR-9999"), null);
  assert.equal(parseCameraId("sea-CMR-T01"), "sea-CMR-T01");
  assert.equal(SEATTLE_CAMERAS.every((camera) => parseCameraId(camera.id) === camera.id), true);
  assert.match(snapshotUpstreamUrl(sample.id) ?? "", /^https:\/\/www\.seattle\.gov\/trafficcams\/images\//);
  assert.match(snapshotUpstreamUrl("sea-CMR-T01") ?? "", /SDOT_Portable_1\.jpg$/);
  assert.equal(snapshotUpstreamUrl("564"), "https://cctv.austinmobility.io/image/564.jpg");
});

check("Seattle occupancy parsing keeps the paid ratio and timestamp", () => {
  const row = parseOccupancyRow({
    occupancydatetime: "2026-12-26T19:59:00.000",
    paidoccupancy: "2",
    blockfacename: "E PIKE ST BETWEEN HARVARD AVE AND BROADWAY",
    sideofstreet: "S",
    sourceelementkey: "59958",
    parkingtimelimitcategory: "120",
    parkingspacecount: "4",
    paidparkingarea: "Pike-Pine",
    parkingcategory: "Paid Parking",
    location: "POINT(-122.3214466 47.61400239)",
  });
  assert.ok(row);
  assert.equal(row.paidOccupancy, 2);
  assert.equal(row.spaceCount, 4);
  assert.equal(occupancyRatio(row.paidOccupancy, row.spaceCount), 0.5);
  assert.equal(formatOccupancyRatio(2, 4), "SDOT paid occupancy 2/4 (50%)");
  assert.match(formatOccupancyFreshness(row.observedAt, Date.parse("2026-12-27T20:00:00Z")), /not a real-time curb count/);
  assert.doesNotMatch(formatOccupancyFreshness(row.observedAt), /real-time occupancy|live occupancy/i);
  const point = parseSdotPoint("POINT(-122.3214466 47.61400239)");
  assert.equal(point?.lat, 47.61400239);
  assert.equal(point?.lng, -122.3214466);
  const latest = latestOccupancyByElement([
    {
      occupancydatetime: "2026-12-26T18:59:00.000",
      paidoccupancy: "1",
      blockfacename: "E PIKE ST BETWEEN HARVARD AVE AND BROADWAY",
      sourceelementkey: "59958",
      parkingspacecount: "4",
      location: "POINT(-122.3214466 47.61400239)",
    },
    {
      occupancydatetime: "2026-12-26T19:59:00.000",
      paidoccupancy: "2",
      blockfacename: "E PIKE ST BETWEEN HARVARD AVE AND BROADWAY",
      sourceelementkey: "59958",
      parkingspacecount: "4",
      location: "POINT(-122.3214466 47.61400239)",
    },
  ]);
  assert.equal(latest.length, 1);
  assert.equal(latest[0]?.paidOccupancy, 2);
});

check("Seattle destination index and garage hours stay honest", () => {
  assert.ok(SEATTLE_DESTINATIONS.some((destination) => destination.name === "Pike Place Market"));
  assert.ok(SEATTLE_DESTINATIONS.some((destination) => destination.name === "Space Needle"));
  assert.equal(searchLocalDestinations("pike place", 6, SEATTLE_DESTINATIONS)[0]?.name, "Pike Place Market");
  assert.equal(searchLocalDestinations("needle", 6, SEATTLE_DESTINATIONS)[0]?.name, "Space Needle");
  assert.ok(SEATTLE_VISITOR_GARAGES.length >= 5);
  for (const garage of SEATTLE_VISITOR_GARAGES) {
    assert.ok(Number.isFinite(garage.entranceLat) && Number.isFinite(garage.entranceLng), garage.id);
  }
  assert.match(SEATTLE_VISITOR_GARAGES.find((garage) => garage.id === "sea-pike-place")?.hours ?? "", /5:00 AM/);
  assert.match(SEATTLE_VISITOR_GARAGES.find((garage) => garage.id === "sea-union-station")?.hours ?? "", /unverified/i);
});

check("stats rollup counts Chicago days, unique visitors, searches, and core cameras", () => {
  const today = "2026-12-27";
  const stats = rollupUsageStats({
    today,
    generatedAt: "2026-12-27T09:00:00.000Z",
    events: [
      { eventType: "page_view", visitorId: "a", query: "", cameraId: null, localDate: "2026-12-27" },
      { eventType: "page_view", visitorId: "a", query: "", cameraId: null, localDate: "2026-12-27" },
      { eventType: "page_view", visitorId: "b", query: "", cameraId: null, localDate: "2026-12-26" },
      { eventType: "search", visitorId: "a", query: "Austin City Hall", cameraId: null, localDate: "2026-12-27" },
      { eventType: "search", visitorId: "b", query: "Austin City Hall", cameraId: null, localDate: "2026-12-20" },
      { eventType: "search", visitorId: "c", query: "Rainey Street", cameraId: null, localDate: "2026-11-01" },
      { eventType: "camera_open", visitorId: "a", query: "", cameraId: "564", localDate: "2026-12-27" },
      { eventType: "camera_open", visitorId: "b", query: "", cameraId: "6", localDate: "2026-12-26" },
      { eventType: "camera_open", visitorId: "b", query: "", cameraId: "559", localDate: "2026-12-26" },
    ],
    history: [
      { cameraId: "564", kind: "report", status: "open", count: 2 },
      { cameraId: "564", kind: "parked", status: "parked", count: 1 },
      { cameraId: "564", kind: "feedback", status: "accurate", count: 1 },
      { cameraId: "564", kind: "feedback", status: "wrong", count: 1 },
      { cameraId: null, kind: "parked", status: "parked", count: 3 },
    ],
  });

  assert.equal(stats.timezone, "America/Chicago");
  assert.equal(stats.generatedAt, "2026-12-27T09:00:00.000Z");
  assert.equal(stats.totals.pageViews, 3);
  assert.equal(stats.totals.uniqueVisitors, 3);
  assert.equal(stats.totals.searches, 3);
  assert.equal(stats.totals.cameraOpens, 3);
  assert.equal(stats.totals.checkIns, 2);
  assert.equal(stats.totals.parked, 4);
  assert.equal(stats.totals.feedback, 2);
  assert.equal(stats.totals.feedbackMatched, 1);
  assert.equal(stats.totals.feedbackWrong, 1);
  assert.deepEqual(stats.today, {
    date: today,
    pageViews: 2,
    uniqueVisitors: 1,
    searches: 1,
    cameraOpens: 1,
  });
  assert.equal(stats.last7Days.pageViews, 3);
  assert.equal(stats.last7Days.uniqueVisitors, 2);
  assert.equal(stats.last30Days.searches, 2);
  assert.equal(stats.daily.length, 14);
  assert.equal(stats.daily[0]?.date, "2026-12-14");
  assert.equal(stats.daily[13]?.date, today);
  assert.deepEqual(stats.topSearches, [
    { query: "Austin City Hall", count: 2 },
  ]);
  const camera564 = stats.cameras.find((camera) => camera.cameraId === "564");
  assert.equal(camera564?.name, "7TH ST / COLORADO ST");
  assert.equal(camera564?.city, "austin");
  assert.equal(camera564?.cameraOpens, 1);
  assert.equal(camera564?.checkInCount, 2);
  assert.equal(camera564?.parkedCount, 1);
  assert.equal(camera564?.feedbackCount, 2);
  assert.equal(camera564?.feedbackMatched, 1);
  assert.equal(camera564?.feedbackWrong, 1);
  assert.equal(camera564?.viewUp, 0);
  assert.equal(camera564?.viewDown, 0);
  assert.equal(stats.totals.writtenFeedback, 0);
  assert.equal(stats.totals.cameraViewUp, 0);
  assert.equal(stats.totals.cameraViewDown, 0);
  assert.equal(stats.writtenFeedbackCount, 0);
  assert.deepEqual(stats.writtenFeedback, []);
  assert.equal(stats.byCity.austin.totals.writtenFeedback, 0);
  assert.equal(stats.byCity.seattle.totals.cameraViewUp, 0);
  assert.equal(stats.cameras.find((camera) => camera.cameraId === "6")?.cameraOpens, 1);
  assert.equal(stats.cameras.find((camera) => camera.cameraId === "559")?.city, "austin");
  assert.equal(stats.cameras.find((camera) => camera.cameraId === "559")?.cameraOpens, 1);
  assert.ok(stats.cameras.some((camera) => camera.city === "seattle"));
  assert.equal(stats.cameras.filter((camera) => camera.city === "austin").length, getCity("austin").cameras.length);
  assert.equal(stats.cameras.filter((camera) => camera.city === "seattle").length, SEATTLE_CAMERAS.length);
  assert.equal(stats.byCity.austin.cameraCount, getCity("austin").cameras.length);
  assert.equal(stats.byCity.seattle.cameraCount, SEATTLE_CAMERAS.length);
  assert.equal(stats.byCity.austin.activeCameras, 3);
  assert.equal(stats.byCity.seattle.activeCameras, 0);
  assert.equal(stats.byCity.austin.totals.cameraOpens, 3);
  assert.equal(stats.byCity.austin.totals.checkIns, 2);
  assert.equal(stats.byCity.austin.totals.parked, 1);
  assert.equal(stats.byCity.seattle.totals.cameraOpens, 0);
  assert.equal(stats.totals.parked, 4);
  assert.deepEqual(chicagoDateRange(today, 3), ["2026-12-25", "2026-12-26", "2026-12-27"]);
});

check("stats byCity infers Seattle from stored city and sea- camera ids", () => {
  const today = "2026-12-27";
  const stats = rollupUsageStats({
    today,
    generatedAt: "2026-12-27T09:00:00.000Z",
    events: [
      { eventType: "page_view", visitorId: "sea", query: "", cameraId: null, localDate: today, city: "seattle" },
      { eventType: "search", visitorId: "sea", query: "Pike Place Market", cameraId: null, localDate: today, city: "seattle" },
      { eventType: "camera_open", visitorId: "sea", query: "", cameraId: "sea-CMR-0016", localDate: today },
      { eventType: "page_view", visitorId: "old", query: "", cameraId: null, localDate: today },
    ],
    history: [
      { cameraId: "sea-CMR-0016", kind: "report", status: "open", count: 1 },
      { cameraId: "564", kind: "parked", status: "parked", count: 1 },
    ],
  });
  assert.equal(stats.totals.pageViews, 2);
  assert.equal(stats.byCity.seattle.totals.pageViews, 1);
  assert.equal(stats.byCity.seattle.totals.searches, 1);
  assert.equal(stats.byCity.seattle.totals.cameraOpens, 1);
  assert.equal(stats.byCity.seattle.totals.checkIns, 1);
  assert.equal(stats.byCity.seattle.activeCameras, 1);
  assert.equal(stats.byCity.austin.totals.parked, 1);
  assert.equal(stats.byCity.austin.totals.pageViews, 0);
  const seattleCamera = stats.cameras.find((camera) => camera.cameraId === "sea-CMR-0016");
  assert.equal(seattleCamera?.city, "seattle");
  assert.equal(seattleCamera?.cameraOpens, 1);
  assert.equal(seattleCamera?.checkInCount, 1);
  assert.equal(usageCityFromCameraId("sea-CMR-T01"), "seattle");
  assert.equal(usageCityFromCameraId("564"), "austin");
  assert.equal(resolveUsageCity({ cameraId: "sea-CMR-0191" }), "seattle");
  assert.equal(resolveUsageCity({ referer: "https://curbcheck.dragoncorp.net/?city=seattle" }), "seattle");
  assert.equal(resolveUsageCity({ referer: "https://curbcheck.dragoncorp.net/" }), "austin");
});

check("written feedback validation keeps categories, length, and camera context honest", () => {
  assert.equal(parseCity("austin"), "austin");
  assert.equal(parseCity("seattle"), "seattle");
  assert.equal(parseCity("nyc"), null);
  assert.equal(isWrittenFeedbackCategory("General"), true);
  assert.equal(isWrittenFeedbackCategory("Idea"), true);
  assert.equal(isWrittenFeedbackCategory("Bug"), true);
  assert.equal(isWrittenFeedbackCategory("Missing area"), true);
  assert.equal(isWrittenFeedbackCategory("other"), false);
  assert.equal(sanitizeFeedbackMessage("  ok  "), null);
  assert.equal(sanitizeFeedbackMessage("Map is missing Rainey"), "Map is missing Rainey");
  assert.equal(sanitizeFeedbackMessage("x".repeat(1001))?.length, 1000);
  assert.equal(sanitizeFeedbackContact("  @ellis  "), "@ellis");
  assert.equal(sanitizeFeedbackContact("   "), null);
  assert.equal(honeypotFilled(""), false);
  assert.equal(honeypotFilled("https://spam.example"), true);
  assert.equal(isCameraViewVote("up"), true);
  assert.equal(isCameraViewVote("down"), true);
  assert.equal(isCameraViewVote("maybe"), false);
  assert.equal(writtenFeedbackRateLimited(2), false);
  assert.equal(writtenFeedbackRateLimited(3), true);
  assert.equal(resolveFeedbackCamera("564", "austin").cameraId, "564");
  assert.match(resolveFeedbackCamera("564", "austin").cameraName ?? "", /7th/i);
  assert.deepEqual(resolveFeedbackCamera("564", "seattle"), { cameraId: null, cameraName: null });
  assert.deepEqual(resolveFeedbackCamera("sea-CMR-0016", "austin"), { cameraId: null, cameraName: null });
  assert.equal(resolveFeedbackCamera("sea-CMR-0016", "seattle").cameraId, "sea-CMR-0016");
  assert.deepEqual(resolveFeedbackCamera("", "austin"), { cameraId: null, cameraName: null });
});

check("stats rollup adds written feedback and curb-view ratings without dropping existing fields", () => {
  const today = "2026-12-27";
  const stats = rollupUsageStats({
    today,
    generatedAt: "2026-12-27T09:00:00.000Z",
    events: [
      { eventType: "camera_open", visitorId: "a", query: "", cameraId: "564", localDate: today },
      { eventType: "camera_open", visitorId: "sea", query: "", cameraId: "sea-CMR-0016", localDate: today, city: "seattle" },
    ],
    history: [{ cameraId: "564", kind: "feedback", status: "accurate", count: 1 }],
    writtenFeedback: [
      {
        id: "fb-2",
        createdAt: "2026-12-27T10:00:00.000Z",
        city: "seattle",
        cameraId: "sea-CMR-0016",
        cameraName: "Pike",
        category: "Bug",
        message: "Snapshot looks stale",
        hasContact: false,
      },
      {
        id: "fb-1",
        createdAt: "2026-12-27T09:00:00.000Z",
        city: "austin",
        cameraId: "564",
        cameraName: "7th St / Colorado St",
        category: "Idea",
        message: "Show meter hours sooner",
        hasContact: true,
      },
    ],
    writtenFeedbackCount: 2,
    writtenByCity: { austin: 1, seattle: 1 },
    viewVotes: [
      { cameraId: "564", vote: "up", count: 3 },
      { cameraId: "564", vote: "down", count: 1 },
      { cameraId: "sea-CMR-0016", vote: "down", count: 2 },
    ],
  });

  assert.equal(stats.totals.pageViews, 0);
  assert.equal(stats.totals.feedback, 1);
  assert.equal(stats.totals.writtenFeedback, 2);
  assert.equal(stats.totals.cameraViewUp, 3);
  assert.equal(stats.totals.cameraViewDown, 3);
  assert.equal(stats.writtenFeedbackCount, 2);
  assert.equal(stats.writtenFeedback[0]?.id, "fb-2");
  assert.equal(stats.writtenFeedback[0]?.hasContact, false);
  assert.equal(stats.writtenFeedback[1]?.hasContact, true);
  assert.equal("contact" in (stats.writtenFeedback[1] ?? {}), false);
  assert.equal(stats.byCity.austin.totals.writtenFeedback, 1);
  assert.equal(stats.byCity.austin.totals.cameraViewUp, 3);
  assert.equal(stats.byCity.austin.totals.cameraViewDown, 1);
  assert.equal(stats.byCity.seattle.totals.writtenFeedback, 1);
  assert.equal(stats.byCity.seattle.totals.cameraViewDown, 2);
  assert.equal(stats.cameras.find((camera) => camera.cameraId === "564")?.viewUp, 3);
  assert.equal(stats.cameras.find((camera) => camera.cameraId === "564")?.viewDown, 1);
  assert.equal(stats.cameras.find((camera) => camera.cameraId === "sea-CMR-0016")?.viewDown, 2);
  assert.ok(stats.today);
  assert.ok(stats.last7Days);
  assert.ok(stats.last30Days);
  assert.ok(Array.isArray(stats.daily));
  assert.ok(Array.isArray(stats.topSearches));
  assert.ok(Array.isArray(stats.topSources));
  assert.ok(Array.isArray(stats.topSourcesToday));
  assert.ok(Array.isArray(stats.topSourcesLast7Days));
  assert.ok(stats.byCity.austin);
  assert.ok(stats.byCity.seattle);
});

check("stats rollup adds coarse page-view sources without changing existing totals", () => {
  const today = "2026-12-27";
  const stats = rollupUsageStats({
    today,
    generatedAt: "2026-12-27T09:00:00.000Z",
    events: [
      { eventType: "page_view", visitorId: "a", query: "", cameraId: null, localDate: today, source: "old-link/reddit.com" },
      { eventType: "page_view", visitorId: "b", query: "", cameraId: null, localDate: today, source: "direct" },
      { eventType: "page_view", visitorId: "c", query: "", cameraId: null, localDate: "2026-12-26", source: "t.co" },
      { eventType: "page_view", visitorId: "d", query: "", cameraId: null, localDate: "2026-12-01", source: null },
      { eventType: "search", visitorId: "a", query: "City Hall", cameraId: null, localDate: today, source: "direct" },
    ],
    history: [],
  });
  assert.equal(stats.totals.pageViews, 4);
  assert.deepEqual(stats.topSourcesToday, [
    { source: "direct", count: 1 },
    { source: "old-link/reddit.com", count: 1 },
  ]);
  assert.deepEqual(stats.topSourcesLast7Days, [
    { source: "direct", count: 1 },
    { source: "old-link/reddit.com", count: 1 },
    { source: "t.co", count: 1 },
  ]);
  assert.equal(stats.topSources.some((row) => row.source === "unknown" && row.count === 1), true);
});

check("MCP tools stay read-only and cover Austin and Seattle parking", () => {
  assert.deepEqual(
    MCP_TOOLS.map((tool) => tool.name),
    ["list_cities", "find_curb_parking", "get_camera_status", "get_parking_rules"],
  );
  for (const tool of MCP_TOOLS) {
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.annotations.destructiveHint, false);
    assert.equal(tool.annotations.idempotentHint, true);
    assert.equal(tool.annotations.openWorldHint, false);
    assert.equal(tool.inputSchema.type, "object");
  }
  assert.deepEqual([...PARK_ATX_FREE_CODES], ["FREE15ATX1", "FREE15ATX2"]);
  assert.equal(
    snapshotUrl("https://curbcheck.dragoncorp.net", "sea-CMR-0191"),
    "https://curbcheck.dragoncorp.net/api/cameras/sea-CMR-0191/snapshot",
  );
  const plugin = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8")) as {
    name: string;
    version: string;
    license: string;
    homepage: string;
  };
  const cursorPlugin = JSON.parse(readFileSync(new URL("../.cursor-plugin/plugin.json", import.meta.url), "utf8")) as {
    homepage: string;
    logo: string;
  };
  const mcp = JSON.parse(readFileSync(new URL("../mcp.json", import.meta.url), "utf8")) as {
    mcpServers: { "curb-check": { url: string; type: string } };
  };
  assert.equal(plugin.name, "curb-check");
  assert.equal(plugin.version, "1.0.0");
  assert.equal(plugin.license, "MIT");
  assert.equal(plugin.homepage, "https://curbcheck.dragoncorp.net");
  assert.equal(cursorPlugin.homepage, "https://curbcheck.dragoncorp.net");
  assert.equal(cursorPlugin.logo, "public/logo.svg");
  assert.equal(mcp.mcpServers["curb-check"].url, "https://curbcheck.dragoncorp.net/api/mcp");
  assert.equal(mcp.mcpServers["curb-check"].type, "streamable-http");
  assert.equal(readFileSync(new URL("../public/logo.svg", import.meta.url), "utf8").includes('width="512"'), true);
  const logoPng = readFileSync(new URL("../public/logo-512.png", import.meta.url));
  assert.equal(logoPng.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), true);
  assert.equal(logoPng.readUInt32BE(16), 512);
  assert.equal(logoPng.readUInt32BE(20), 512);
});

check("public origin and database guard stay correct for Grok Build and Vercel", () => {
  const previous = {
    APP_ORIGIN: process.env.APP_ORIGIN,
    NEXT_PUBLIC_APP_ORIGIN: process.env.NEXT_PUBLIC_APP_ORIGIN,
    VERCEL: process.env.VERCEL,
    CURSOR_APP_ID: process.env.CURSOR_APP_ID,
  };
  try {
    delete process.env.APP_ORIGIN;
    delete process.env.NEXT_PUBLIC_APP_ORIGIN;
    delete process.env.VERCEL;
    delete process.env.CURSOR_APP_ID;
    assert.equal(publicAppOrigin(), GROK_APP_ORIGIN);
    assert.equal(requiresPersistentDatabase(), false);

    process.env.VERCEL = "1";
    assert.equal(publicAppOrigin(), VERCEL_APP_ORIGIN);
    assert.equal(requiresPersistentDatabase(), true);

    process.env.NEXT_PUBLIC_APP_ORIGIN = "https://preview.example/";
    assert.equal(publicAppOrigin(), "https://preview.example");

    process.env.APP_ORIGIN = "https://curbcheck.dragoncorp.net/";
    assert.equal(publicAppOrigin(), "https://curbcheck.dragoncorp.net");

    delete process.env.VERCEL;
    process.env.CURSOR_APP_ID = "app_123";
    delete process.env.APP_ORIGIN;
    delete process.env.NEXT_PUBLIC_APP_ORIGIN;
    assert.equal(publicAppOrigin(), GROK_APP_ORIGIN);
    assert.equal(requiresPersistentDatabase(), true);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }

  const migrations = [
    "001_create_driver_reports.sql",
    "002_curb_side_and_history.sql",
    "003_history_is_test.sql",
    "004_usage_events.sql",
    "005_usage_city.sql",
    "006_product_feedback.sql",
    "007_usage_source.sql",
    "008_usage_owner.sql",
  ];
  for (const file of migrations) {
    assert.equal(readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8").length > 0, true, file);
  }
  const migrate = readFileSync(new URL("./migrate.mjs", import.meta.url), "utf8");
  assert.match(migrate, /DATABASE_URL_UNPOOLED/);
  assert.match(migrate, /unpooled \|\| pooled/);
  assert.match(migrate, /schema_migrations/);
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    scripts: { build: string };
  };
  assert.equal(pkg.scripts.build, "next build --turbopack && node scripts/migrate.mjs");
});

check("client keys hash visitor IPs and never keep the raw address", () => {
  const previousSalt = process.env.IP_HASH_SALT;
  try {
    delete process.env.IP_HASH_SALT;
    const ip = "203.0.113.9";
    const expected = `ip:${createHash("sha256").update(`curb-check-ip-v1:${ip}`).digest("hex")}`;
    const key = clientKeyFromRequest({
      clientId: null,
      forwardedFor: `${ip}, 10.0.0.1`,
      realIp: "198.51.100.4",
    });
    assert.equal(key, expected);
    assert.equal(key.includes(ip), false);
    assert.equal(hashVisitorIp(ip), expected);
    assert.match(key, /^ip:[0-9a-f]{64}$/);

    process.env.IP_HASH_SALT = "custom-salt";
    const salted = clientKeyFromRequest({ clientId: "", forwardedFor: null, realIp: ip });
    assert.equal(salted, `ip:${createHash("sha256").update(`custom-salt:${ip}`).digest("hex")}`);
    assert.notEqual(salted, expected);
    assert.equal(salted.includes(ip), false);
  } finally {
    if (previousSalt == null) delete process.env.IP_HASH_SALT;
    else process.env.IP_HASH_SALT = previousSalt;
  }
});

await checkAsync("MCP initialize, tools/list, and list_cities stay stateless JSON-RPC", async () => {
  const origin = "https://curbcheck.dragoncorp.net";
  const initialized = await handleMcpPayload(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1.0.0" } },
    },
    origin,
  );
  assert.equal(initialized.status, 200);
  const initBody = initialized.body as { result: { protocolVersion: string; serverInfo: { name: string } } };
  assert.equal(initBody.result.protocolVersion, "2025-03-26");
  assert.equal(initBody.result.serverInfo.name, "curb-check");

  const notified = await handleMcpPayload({ jsonrpc: "2.0", method: "notifications/initialized" }, origin);
  assert.equal(notified.status, 202);
  assert.equal(notified.body, null);

  const listed = await handleMcpPayload({ jsonrpc: "2.0", id: 2, method: "tools/list" }, origin);
  const listBody = listed.body as { result: { tools: Array<{ name: string }> } };
  assert.deepEqual(
    listBody.result.tools.map((tool) => tool.name),
    ["list_cities", "find_curb_parking", "get_camera_status", "get_parking_rules"],
  );

  const cities = await callMcpTool("list_cities", {}, origin);
  assert.equal(cities.isError, false);
  assert.match(cities.content[0]?.text ?? "", /Austin/);
  assert.match(cities.content[0]?.text ?? "", /Seattle/);
  assert.match(cities.content[0]?.text ?? "", /City of Austin Transportation & Public Works/);
  assert.match(cities.content[0]?.text ?? "", /City of Seattle \/ SDOT/);
  const cityRows = cities.structuredContent.cities as Array<{ id: string; cameraCount: number }>;
  assert.equal(cityRows[0]?.id, "austin");
  assert.ok((cityRows[0]?.cameraCount ?? 0) > 0);
  assert.equal(cityRows[1]?.id, "seattle");
  assert.ok((cityRows[1]?.cameraCount ?? 0) > 0);

  const parsed = parseMcpBody("{");
  assert.equal(parsed.ok, false);
});

await checkAsync("UI ranking endpoint and MCP share Perry's stay results", async () => {
  const origin = "https://curbcheck.dragoncorp.net";
  const destination = LOCAL_DESTINATIONS.find((place) => place.id === "perrys");
  assert.ok(destination);
  const choice = defaultStayChoice();
  let ranked = await rankCityParking({
    cityId: "austin",
    origin: { lat: destination.lat, lng: destination.lng },
    stay: choice,
  });
  if (ranked.rulesUnavailable) {
    ranked = await rankCityParking({
      cityId: "austin",
      origin: { lat: destination.lat, lng: destination.lng },
      stay: choice,
    });
  }
  const mcp = await callMcpTool(
    "find_curb_parking",
    { city: "austin", query: "Perrys Steakhouse Austin", durationHours: 2 },
    origin,
  );
  assert.equal(mcp.isError, false);
  const mcpBlocks = mcp.structuredContent.blocks as Array<{
    blockLabel: string;
    verifiedFit: boolean;
    stay: { badge: string };
    demand: { detail: string };
  }>;
  assert.equal(
    mcp.structuredContent.heading && (mcp.structuredContent.heading as { title: string }).title,
    ranked.heading.title,
  );
  if (ranked.rulesUnavailable) {
    assert.equal(ranked.blocks.length, 0);
    assert.equal(mcpBlocks.length, 0);
    assert.match(ranked.heading.title, /Curb rules unavailable/);
    return;
  }
  assert.ok(ranked.curb.zones.length > 0);
  assert.deepEqual(
    mcpBlocks.map((block) => [block.blockLabel, block.verifiedFit, block.stay.badge]),
    ranked.blocks.map((block) => [block.blockLabel, block.verifiedFit, block.stay.badge]),
  );
  if (ranked.verifiedBlocks.length === 0 && ranked.blocks.length > 0) {
    assert.equal(ranked.emptyReason, null);
    assert.match(ranked.heading.note ?? "", /check posted signs/);
    const text = mcp.content[0]?.text ?? "";
    assert.equal((text.match(/No verified/g) ?? []).length, 1);
  }
});

await checkAsync("Seattle responses never mention Park ATX and use SDOT payment guidance", async () => {
  const origin = "https://curbcheck.dragoncorp.net";
  assert.doesNotMatch(SEATTLE_PAYMENT_NOTE, /Park ATX/i);
  assert.match(SEATTLE_PAYMENT_NOTE, /pay station/i);
  assert.match(SEATTLE_PAYMENT_NOTE, /PayByPhone/);
  assert.match(SEATTLE_PAYMENT_NOTE, /Mobile Payment Zone Number/);

  const curb = await getSeattleCurbData();
  const curbText = JSON.stringify(curb);
  assert.equal(curb.paymentNote, SEATTLE_PAYMENT_NOTE);
  assert.doesNotMatch(curbText, /Park ATX/i);

  const seattleCalls = await Promise.all([
    callMcpTool("find_curb_parking", { city: "seattle", query: "Pike Place Market", durationHours: 4 }, origin),
    callMcpTool("get_camera_status", { cameraId: "sea-CMR-0444", city: "seattle" }, origin),
    callMcpTool("get_parking_rules", { city: "seattle", query: "Pike Place Market" }, origin),
    callMcpTool("list_cities", {}, origin),
  ]);
  for (const result of seattleCalls) {
    assert.equal(result.isError, false);
    const payload = JSON.stringify(result);
    if (result.structuredContent.city === "seattle" || result.structuredContent.paymentNote) {
      assert.doesNotMatch(payload, /Park ATX/i);
    }
    if (result.structuredContent.city === "seattle") {
      assert.equal(result.structuredContent.paymentNote, SEATTLE_PAYMENT_NOTE);
      assert.match(result.content[0]?.text ?? "", /PayByPhone/);
    }
  }
  const cities = seattleCalls[3];
  const seattleCity = (cities.structuredContent.cities as Array<{ id: string }>).find((city) => city.id === "seattle");
  assert.ok(seattleCity);
  assert.doesNotMatch(JSON.stringify(seattleCity), /Park ATX/i);
});

function jsonRequest(url: string, body: unknown, headers?: Record<string, string>): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function statsRequest(authorization?: string): NextRequest {
  return new NextRequest("http://127.0.0.1/api/stats", {
    headers: authorization ? { authorization } : undefined,
  });
}

await checkAsync("written feedback API validates, persists, rate-limits, and ignores honeypot spam", async () => {
  const visitorId = `testfb${Date.now().toString(36)}`;
  const clientKey = `c:${visitorId}`;
  try {
    const missing = await postWrittenFeedback(
      jsonRequest("http://127.0.0.1/api/written-feedback", { city: "austin", category: "General", message: "no" }),
    );
    assert.equal(missing.status, 400);

    const badCity = await postWrittenFeedback(
      jsonRequest("http://127.0.0.1/api/written-feedback", {
        city: "nyc",
        message: "Need a clearer curb note",
        visitorId,
      }),
    );
    assert.equal(badCity.status, 400);

    const badCamera = await postWrittenFeedback(
      jsonRequest("http://127.0.0.1/api/written-feedback", {
        city: "austin",
        cameraId: "sea-CMR-0016",
        message: "This camera is in the wrong city",
        visitorId,
      }),
    );
    assert.equal(badCamera.status, 400);

    const honeypot = await postWrittenFeedback(
      jsonRequest("http://127.0.0.1/api/written-feedback", {
        city: "austin",
        message: "Looks like a bot filled the hidden field",
        visitorId,
        website: "https://spam.example",
      }),
    );
    assert.equal(honeypot.status, 200);
    const honeypotRows = await sql<{ count: string | number }>(
      "select count(*)::int as count from written_feedback where client_key = $1",
      [clientKey],
    );
    assert.equal(Number(honeypotRows[0]?.count) || 0, 0);

    const saved = await postWrittenFeedback(
      jsonRequest("http://127.0.0.1/api/written-feedback", {
        city: "austin",
        cameraId: "564",
        category: "Idea",
        message: "Show meter hours on the camera card",
        contact: "driver@example.com",
        visitorId,
      }),
    );
    assert.equal(saved.status, 200);
    assert.equal(saved.headers.get("Cache-Control"), "no-store");
    const savedBody = (await saved.json()) as { ok?: boolean; id?: string; createdAt?: string };
    assert.equal(savedBody.ok, true);
    assert.ok(savedBody.id);
    assert.match(savedBody.createdAt ?? "", /^\d{4}-\d{2}-\d{2}T/);

    const rows = await sql<{
      id: string;
      city: string;
      camera_id: string | null;
      camera_name: string | null;
      category: string;
      message: string;
      contact: string | null;
      is_test: boolean;
    }>(
      `select id, city, camera_id, camera_name, category, message, contact, is_test
       from written_feedback where id = $1`,
      [savedBody.id],
    );
    assert.equal(rows[0]?.city, "austin");
    assert.equal(rows[0]?.camera_id, "564");
    assert.ok(rows[0]?.camera_name);
    assert.equal(rows[0]?.category, "Idea");
    assert.equal(rows[0]?.message, "Show meter hours on the camera card");
    assert.equal(rows[0]?.contact, "driver@example.com");
    assert.equal(rows[0]?.is_test, false);

    for (const message of ["Second note about search", "Third note about filters"]) {
      const extra = await postWrittenFeedback(
        jsonRequest("http://127.0.0.1/api/written-feedback", {
          city: "austin",
          message,
          visitorId,
        }),
      );
      assert.equal(extra.status, 200);
    }
    const limited = await postWrittenFeedback(
      jsonRequest("http://127.0.0.1/api/written-feedback", {
        city: "austin",
        message: "Fourth note should wait",
        visitorId,
      }),
    );
    assert.equal(limited.status, 429);

    const testVisitor = `${visitorId}t`;
    const testSave = await postWrittenFeedback(
      jsonRequest("http://127.0.0.1/api/written-feedback", {
        city: "seattle",
        message: "Automation note that stats should hide",
        visitorId: testVisitor,
        isTest: true,
      }),
    );
    assert.equal(testSave.status, 200);
  } finally {
    await sql("delete from written_feedback where client_key = $1 or client_key = $2", [
      clientKey,
      `c:${visitorId}t`,
    ]);
  }
});

await checkAsync("camera view ratings persist once per visitor and camera", async () => {
  const visitorId = `testvw${Date.now().toString(36)}`;
  const clientKey = `c:${visitorId}`;
  try {
    const badVote = await postCameraView(
      jsonRequest("http://127.0.0.1/api/camera-view", { cameraId: "564", vote: "maybe", visitorId }),
    );
    assert.equal(badVote.status, 400);

    const unknown = await postCameraView(
      jsonRequest("http://127.0.0.1/api/camera-view", { cameraId: "missing", vote: "up", visitorId }),
    );
    assert.equal(unknown.status, 400);

    const first = await postCameraView(
      jsonRequest("http://127.0.0.1/api/camera-view", { cameraId: "564", vote: "up", visitorId }),
    );
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("Cache-Control"), "no-store");
    const firstBody = (await first.json()) as { recorded?: boolean; vote?: string; id?: string };
    assert.equal(firstBody.recorded, true);
    assert.equal(firstBody.vote, "up");

    const second = await postCameraView(
      jsonRequest("http://127.0.0.1/api/camera-view", { cameraId: "564", vote: "down", visitorId }),
    );
    const secondBody = (await second.json()) as { recorded?: boolean; vote?: string; id?: string };
    assert.equal(second.status, 200);
    assert.equal(secondBody.recorded, false);
    assert.equal(secondBody.vote, "up");
    assert.equal(secondBody.id, firstBody.id);

    const rows = await sql<{ vote: string; count: string | number }>(
      "select vote, count(*)::int as count from camera_view_votes where client_key = $1 group by vote",
      [clientKey],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.vote, "up");
    assert.equal(Number(rows[0]?.count) || 0, 1);
  } finally {
    await sql("delete from camera_view_votes where client_key = $1", [clientKey]);
  }
});

await checkAsync("GET /api/stats keeps existing fields and adds feedback counts", async () => {
  const visitorId = `testst${Date.now().toString(36)}`;
  const clientKey = `c:${visitorId}`;
  const testVisitor = `${visitorId}t`;
  try {
    const before = await getStats(statsRequest());
    assert.equal(before.status, 200);
    assert.equal(before.headers.get("Cache-Control"), "no-store");
    type StatsPayload = {
      totals: Record<string, number>;
      today: unknown;
      last7Days: unknown;
      last30Days: unknown;
      daily: unknown;
      topSearches: unknown;
      cameras: Array<{ cameraId: string; viewUp: number; viewDown: number }>;
      byCity: { austin: { totals: Record<string, number> }; seattle: { totals: Record<string, number> } };
      writtenFeedback: Array<{
        id: string;
        createdAt: string;
        city: string;
        cameraId: string | null;
        cameraName: string | null;
        category: string;
        message: string;
        hasContact: boolean;
        contact?: string | null;
      }>;
      writtenFeedbackCount: number;
    };
    const baseline = (await before.json()) as StatsPayload;
    for (const key of ["totals", "today", "last7Days", "last30Days", "daily", "topSearches", "cameras", "byCity"]) {
      assert.ok(key in baseline, key);
    }
    assert.equal(typeof baseline.totals.pageViews, "number");
    assert.equal(typeof baseline.totals.checkIns, "number");
    assert.ok(Array.isArray(baseline.cameras));
    assert.ok(baseline.byCity.austin);
    assert.ok(baseline.byCity.seattle);
    assert.ok(Array.isArray((baseline as StatsPayload & { topSources?: unknown }).topSources));

    const saved = await postWrittenFeedback(
      jsonRequest("http://127.0.0.1/api/written-feedback", {
        city: "austin",
        cameraId: "564",
        category: "General",
        message: "Stats should include this local note",
        contact: "hq@example.com",
        visitorId,
      }),
    );
    assert.equal(saved.status, 200);
    const savedBody = (await saved.json()) as { id: string };

    const hidden = await postWrittenFeedback(
      jsonRequest("http://127.0.0.1/api/written-feedback", {
        city: "austin",
        message: "Hidden automation note",
        visitorId: testVisitor,
        isTest: true,
      }),
    );
    assert.equal(hidden.status, 200);

    const vote = await postCameraView(
      jsonRequest("http://127.0.0.1/api/camera-view", { cameraId: "564", vote: "down", visitorId }),
    );
    assert.equal(vote.status, 200);
    const hiddenVote = await postCameraView(
      jsonRequest("http://127.0.0.1/api/camera-view", {
        cameraId: "564",
        vote: "up",
        visitorId: testVisitor,
        isTest: true,
      }),
    );
    assert.equal(hiddenVote.status, 200);

    const after = await getStats(statsRequest());
    const stats = (await after.json()) as StatsPayload;
    assert.equal(stats.writtenFeedbackCount, baseline.writtenFeedbackCount + 1);
    assert.equal(stats.totals.writtenFeedback, baseline.totals.writtenFeedback + 1);
    assert.equal(stats.totals.cameraViewDown, baseline.totals.cameraViewDown + 1);
    assert.equal(stats.byCity.austin.totals.writtenFeedback, baseline.byCity.austin.totals.writtenFeedback + 1);
    assert.equal(stats.byCity.austin.totals.cameraViewDown, baseline.byCity.austin.totals.cameraViewDown + 1);
    const item = stats.writtenFeedback.find((entry) => entry.id === savedBody.id);
    assert.ok(item);
    assert.equal(item?.city, "austin");
    assert.equal(item?.cameraId, "564");
    assert.equal(item?.category, "General");
    assert.equal(item?.message, "Stats should include this local note");
    assert.equal(item?.hasContact, true);
    assert.equal("contact" in (item ?? {}), false);
    assert.equal(JSON.stringify(stats).includes("hq@example.com"), false);
    assert.match(item?.createdAt ?? "", /^\d{4}-\d{2}-\d{2}T/);

    const previousToken = process.env.STATS_ADMIN_TOKEN;
    process.env.STATS_ADMIN_TOKEN = "stats-admin-test-token";
    try {
      const denied = await getStats(statsRequest("Bearer wrong-token"));
      const deniedStats = (await denied.json()) as StatsPayload;
      const deniedItem = deniedStats.writtenFeedback.find((entry) => entry.id === savedBody.id);
      assert.equal("contact" in (deniedItem ?? {}), false);

      const allowed = await getStats(statsRequest("Bearer stats-admin-test-token"));
      const allowedStats = (await allowed.json()) as StatsPayload;
      const allowedItem = allowedStats.writtenFeedback.find((entry) => entry.id === savedBody.id);
      assert.equal(allowedItem?.hasContact, true);
      assert.equal(allowedItem?.contact, "hq@example.com");
    } finally {
      if (previousToken == null) delete process.env.STATS_ADMIN_TOKEN;
      else process.env.STATS_ADMIN_TOKEN = previousToken;
    }
    assert.equal(
      stats.writtenFeedback.some((entry) => entry.message === "Hidden automation note"),
      false,
    );
    const camera = stats.cameras.find((entry) => entry.cameraId === "564");
    assert.equal(camera?.viewDown, (baseline.cameras.find((entry) => entry.cameraId === "564")?.viewDown ?? 0) + 1);
    assert.equal(camera?.viewUp, baseline.cameras.find((entry) => entry.cameraId === "564")?.viewUp ?? 0);
  } finally {
    await sql("delete from written_feedback where client_key = $1 or client_key = $2", [
      clientKey,
      `c:${testVisitor}`,
    ]);
    await sql("delete from camera_view_votes where client_key = $1 or client_key = $2", [
      clientKey,
      `c:${testVisitor}`,
    ]);
  }
});

await checkAsync("camera view ratings store a hashed IP when no visitor id is sent", async () => {
  const ip = "203.0.113.77";
  const clientKey = hashVisitorIp(ip);
  try {
    const vote = await postCameraView(
      jsonRequest(
        "http://127.0.0.1/api/camera-view",
        { cameraId: "564", vote: "up", isTest: true },
        { "x-forwarded-for": ip },
      ),
    );
    assert.equal(vote.status, 200);
    const rows = await sql<{ client_key: string }>(
      "select client_key from camera_view_votes where client_key = $1 or client_key = $2",
      [clientKey, `ip:${ip}`],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.client_key, clientKey);
    assert.equal(rows[0]?.client_key.includes(ip), false);
  } finally {
    await sql("delete from camera_view_votes where client_key = $1 or client_key = $2", [clientKey, `ip:${ip}`]);
  }
});

await checkAsync("owner events stay stored and are excluded from public usage stats", async () => {
  const visitorId = `testown${Date.now().toString(36)}`;
  const hashed = hashVisitorId(visitorId);
  const clientKey = `c:${visitorId}`;
  try {
    const before = (await (await getStats(statsRequest())).json()) as {
      totals: { pageViews: number; checkIns: number; writtenFeedback: number; cameraViewUp: number };
      ownerExcluded: { pageViews: number; checkIns: number; writtenFeedback: number; cameraViewUp: number };
    };
    assert.equal(typeof before.ownerExcluded.pageViews, "number");

    const pageView = await postUsageEvent(
      new NextRequest("http://127.0.0.1/api/events", {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0" },
        body: JSON.stringify({ type: "page_view", visitorId, owner: true }),
      }),
    );
    assert.equal(pageView.status, 200);
    const stored = await sql<{ owner: boolean }>("select owner from usage_events where visitor_id = $1", [hashed]);
    assert.equal(stored[0]?.owner, true);

    const report = await postReport(
      jsonRequest("http://127.0.0.1/api/reports", {
        cameraId: "564",
        status: "open",
        clientId: visitorId,
        owner: true,
      }),
    );
    assert.equal(report.status === 200 || report.status === 201, true);

    const written = await postWrittenFeedback(
      jsonRequest("http://127.0.0.1/api/written-feedback", {
        city: "austin",
        message: "Owner note should stay out of public stats",
        visitorId,
        owner: true,
      }),
    );
    assert.equal(written.status, 200);

    const vote = await postCameraView(
      jsonRequest("http://127.0.0.1/api/camera-view", {
        cameraId: "6",
        vote: "up",
        visitorId,
        owner: true,
      }),
    );
    assert.equal(vote.status, 200);

    const after = (await (await getStats(statsRequest())).json()) as typeof before & {
      writtenFeedback: Array<{ message: string }>;
    };
    assert.equal(after.totals.pageViews, before.totals.pageViews);
    assert.equal(after.totals.checkIns, before.totals.checkIns);
    assert.equal(after.totals.writtenFeedback, before.totals.writtenFeedback);
    assert.equal(after.totals.cameraViewUp, before.totals.cameraViewUp);
    assert.equal(after.ownerExcluded.pageViews, before.ownerExcluded.pageViews + 1);
    assert.equal(after.ownerExcluded.checkIns, before.ownerExcluded.checkIns + 1);
    assert.equal(after.ownerExcluded.writtenFeedback, before.ownerExcluded.writtenFeedback + 1);
    assert.equal(after.ownerExcluded.cameraViewUp, before.ownerExcluded.cameraViewUp + 1);
    assert.equal(
      after.writtenFeedback.some((item) => item.message === "Owner note should stay out of public stats"),
      false,
    );
    const kept = await sql<{ count: string | number }>(
      "select count(*)::int as count from usage_events where visitor_id = $1",
      [hashed],
    );
    assert.equal(Number(kept[0]?.count) || 0, 1);
  } finally {
    await sql("delete from usage_events where visitor_id = $1", [hashed]);
    await sql("delete from parking_history where camera_id = $1 and owner = true and kind = $2", ["564", "report"]);
    await sql("delete from driver_reports where client_key = $1", [clientKey]);
    await sql("delete from written_feedback where client_key = $1", [clientKey]);
    await sql("delete from camera_view_votes where client_key = $1", [clientKey]);
  }
});

await checkAsync("page views store a coarse source and never a full referrer URL", async () => {
  const visitorId = `testsrc${Date.now().toString(36)}`;
  const hashed = hashVisitorId(visitorId);
  try {
    const response = await postUsageEvent(
      new NextRequest("http://127.0.0.1/api/events", {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0" },
        body: JSON.stringify({
          type: "page_view",
          visitorId,
          isTest: true,
          referrer: "https://www.reddit.com/r/austin/comments/xyz?foo=bar",
          via: "old-link",
        }),
      }),
    );
    assert.equal(response.status, 200);
    const rows = await sql<{ source: string | null }>(
      "select source from usage_events where visitor_id = $1",
      [hashed],
    );
    assert.equal(rows[0]?.source, "old-link/www.reddit.com");
    assert.equal(JSON.stringify(rows).includes("/r/austin"), false);
    assert.equal(JSON.stringify(rows).includes("foo=bar"), false);
  } finally {
    await sql("delete from usage_events where visitor_id = $1", [hashed]);
  }
});

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nall trust checks passed");
process.exit(0);
}

void runAsyncChecks();
