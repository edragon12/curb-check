import { categorizeCurb, type CurbZone } from "@/lib/curb";
import { zonedClock } from "@/lib/chicago-time";
import { haversineMeters, polylineMidpoint } from "@/lib/geo";
import { auditOf } from "@/data/audit";
import { visibleCompassSide, type CompassSide } from "@/lib/curb-side";

export type StayHours = 1 | 2 | 3 | 4 | 6;

export type StayVerdictKind = "ok" | "conflict" | "unknown";

export type StayVerdict = {
  kind: StayVerdictKind;
  badge: string;
  detail: string;
  costLabel: string | null;
  zoneName: string | null;
};

export type ArrivalDay = "today" | "tomorrow" | "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export type StayChoice = {
  arrivalMode: "now" | "picked";
  arrivalDay: ArrivalDay;
  arrivalTime: string;
  durationHours: StayHours;
  departureTime: string | null;
};

const ARRIVAL_DAY_INDEX: Record<Exclude<ArrivalDay, "today" | "tomorrow">, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

const METER_RATES = [2, 2, 3, 3.5, 4, 4.5, 5, 5];
const DAY_INDEX: Record<string, number> = {
  sun: 0,
  mon: 1,
  tu: 2,
  tue: 2,
  tues: 2,
  wed: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  fr: 5,
  fri: 5,
  sat: 6,
};

const DAY_PREFIX =
  /^(sun|mon|tu|tue|tues|wed|thu|thur|thurs|fr|fri|sat)(?:\s*-\s*(sun|mon|tu|tue|tues|wed|thu|thur|thurs|fr|fri|sat))?\s*:\s*/i;

type DayWindow = {
  days: Set<number>;
  ranges: Array<{ start: number; end: number }>;
};

const DEFAULT_TIME_ZONE = "America/Chicago";

function cityClock(date: Date, timeZone = DEFAULT_TIME_ZONE) {
  return zonedClock(timeZone, date);
}

function durationLabel(choice: StayChoice, now = new Date(), timeZone = DEFAULT_TIME_ZONE): string {
  const minutes = stayDurationMinutes(choice, now, timeZone);
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes} min`;
}

export function stayDurationMinutes(choice: StayChoice, now = new Date(), timeZone = DEFAULT_TIME_ZONE): number {
  if (choice.departureTime) {
    const start = arrivalDate(choice, now, timeZone);
    const startClock = cityClock(start, timeZone);
    const [hourText, minuteText] = choice.departureTime.split(":");
    const hour = Number(hourText);
    const minute = Number(minuteText);
    if (Number.isFinite(hour) && Number.isFinite(minute)) {
      let end = zonedLocalDate(startClock.isoDate, hour, minute, timeZone);
      if (end.getTime() <= start.getTime()) {
        end = zonedLocalDate(addIsoDays(startClock.isoDate, 1), hour, minute, timeZone);
      }
      return Math.max(15, Math.round((end.getTime() - start.getTime()) / 60000));
    }
  }
  return choice.durationHours * 60;
}

function parseClockToken(raw: string): number | null {
  const value = raw.trim().toUpperCase().replace(/\./g, "").replace(/\s+/g, "");
  if (value === "MIDNIGHT" || value === "MID" || value === "12MID" || value === "12:00MID" || value === "12AM") {
    return 0;
  }
  if (value === "NOON" || value === "12PM") return 12 * 60;
  const match = value.match(/^(\d{1,2})(?::(\d{2}))?(AM|PM|MID)$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  const meridiem = match[3];
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute > 59) return null;
  if (meridiem === "MID") return hour === 12 && minute === 0 ? 0 : null;
  if (meridiem === "AM") {
    if (hour === 12) hour = 0;
  } else if (hour !== 12) {
    hour += 12;
  }
  if (hour > 23) return null;
  return hour * 60 + minute;
}

function normalizeHours(hours: string): string {
  return hours
    .replace(/_/g, "-")
    .replace(/\bTu\b/gi, "Tue")
    .replace(/\bFr\b/gi, "Fri")
    .replace(/12:00\s*MID/gi, "12MID")
    .replace(/\bMidnight\b/gi, "12MID")
    .replace(/\bMid\b/gi, "12MID")
    .replace(
      /\b(Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)\s*-\s*(?=\d)/gi,
      "$1: ",
    )
    .replace(/\b(Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)\s+(?=\d)/gi, "$1: ")
    .replace(
      /((?:AM|PM|MID))\s+(?=(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)\b)/gi,
      "$1, ",
    );
}

function parseDays(raw: string): Set<number> | null {
  const token = raw.trim().toLowerCase().replace(/\./g, "");
  if (!token) return null;
  const range = token.split("-").map((part) => part.trim());
  if (range.length === 1) {
    const day = DAY_INDEX[range[0]];
    return day == null ? null : new Set([day]);
  }
  if (range.length !== 2) return null;
  const start = DAY_INDEX[range[0]];
  const end = DAY_INDEX[range[1]];
  if (start == null || end == null) return null;
  const days = new Set<number>();
  let cursor = start;
  for (let i = 0; i < 7; i += 1) {
    days.add(cursor);
    if (cursor === end) return days;
    cursor = (cursor + 1) % 7;
  }
  return null;
}

function parseBareClock(raw: string, meridiem: "AM" | "PM"): number | null {
  const value = raw.trim().toUpperCase().replace(/\./g, "").replace(/\s+/g, "");
  if (!/^\d{1,2}(?::\d{2})?$/.test(value)) return null;
  return parseClockToken(`${value}${meridiem}`);
}

function parseRange(raw: string): { start: number; end: number } | null {
  const value = raw.trim();
  if (/^all day$/i.test(value)) return { start: 0, end: 24 * 60 };
  const parts = value.split("-").map((part) => part.trim());
  if (parts.length !== 2) return null;
  let start = parseClockToken(parts[0]);
  let end = parseClockToken(parts[1]);
  if (start == null && /(?:PM|MID)\b/i.test(parts[1])) start = parseBareClock(parts[0], "PM");
  if (end == null && /\bAM\b/i.test(parts[0])) end = parseBareClock(parts[1], "AM");
  if (start == null || end == null) return null;
  if (end === 0 && start > 0) end = 24 * 60;
  return { start, end };
}

export function parseZoneHours(hours: string): DayWindow[] | null {
  const text = normalizeHours(hours.trim());
  if (!text || /^hours not listed$/i.test(text) || /^not listed$/i.test(text)) return null;
  const windows: DayWindow[] = [];
  let lastDays: Set<number> | null = null;
  for (const segment of text.split(",")) {
    const piece = segment.trim();
    if (!piece) continue;
    const prefix = piece.match(DAY_PREFIX);
    let days: Set<number> | null = null;
    let rest = piece;
    if (prefix) {
      days = parseDays(prefix[0].replace(/:\s*$/, "").trim());
      rest = piece.slice(prefix[0].length);
    } else if (lastDays && /^\d/.test(piece)) {
      days = lastDays;
    } else {
      return null;
    }
    if (!days) return null;
    const ranges: Array<{ start: number; end: number }> = [];
    for (const rangeText of rest.split("&")) {
      const cleaned = rangeText.trim().replace(DAY_PREFIX, "");
      const range = parseRange(cleaned);
      if (!range) return null;
      ranges.push(range);
    }
    if (!ranges.length) return null;
    windows.push({ days, ranges });
    lastDays = days;
  }
  return windows.length ? windows : null;
}

function coveredDays(windows: DayWindow[]): Set<number> {
  const days = new Set<number>();
  for (const window of windows) {
    for (const day of window.days) days.add(day);
  }
  return days;
}

function weekdayResolvable(windows: DayWindow[], weekdayIndex: number): boolean {
  const covered = coveredDays(windows);
  if (covered.has(weekdayIndex)) return true;
  // Downtown meter strings often omit Sunday, when City meters are free.
  return weekdayIndex === 0 && [1, 2, 3, 4, 5, 6].every((day) => covered.has(day));
}

function nthWeekday(year: number, monthIndex: number, weekday: number, n: number): number {
  const first = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const offset = (weekday - first + 7) % 7;
  return 1 + offset + (n - 1) * 7;
}

function isCityMeterHoliday(date: Date, timeZone = DEFAULT_TIME_ZONE): boolean {
  if (timeZone !== "America/Chicago") return false;
  const clock = cityClock(date, timeZone);
  const [year, month, day] = clock.isoDate.split("-").map(Number);
  if (!year || !month || !day) return false;
  if ((month === 1 && day === 1) || (month === 7 && day === 4) || (month === 12 && day === 25)) return true;
  if (month === 9 && clock.weekdayIndex === 1 && day === nthWeekday(year, 8, 1, 1)) return true;
  if (month === 11 && clock.weekdayIndex === 4 && day === nthWeekday(year, 10, 4, 4)) return true;
  return false;
}

function inWindows(windows: DayWindow[], weekdayIndex: number, minutes: number): boolean {
  for (const window of windows) {
    if (!window.days.has(weekdayIndex)) {
      const previous = (weekdayIndex + 6) % 7;
      if (!window.days.has(previous)) continue;
      if (window.ranges.some((range) => range.end <= range.start && minutes < range.end)) return true;
      continue;
    }
    for (const range of window.ranges) {
      if (range.end > range.start) {
        if (minutes >= range.start && minutes < range.end) return true;
      } else if (minutes >= range.start || minutes < range.end) {
        return true;
      }
    }
  }
  return false;
}

function parseTimeLimitMinutes(limit: string): number | "all-day" | null {
  const value = limit.trim().toLowerCase();
  if (!value || value === "not listed" || value === "—" || value === "-") return null;
  if (value === "all day") return "all-day";
  const hours = value.match(/^(\d+(?:\.\d+)?)\s*hr/);
  if (hours) return Math.round(Number(hours[1]) * 60);
  const minutes = value.match(/^(\d+)\s*min/);
  if (minutes) return Number(minutes[1]);
  return null;
}

function zoneSide(blockName: string): CompassSide | null {
  const match = blockName.trim().toUpperCase().match(/\b([NSEW])C$/);
  return match ? (match[1] as CompassSide) : null;
}

function streetKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b(street|st|avenue|ave|boulevard|blvd)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function zoneOnLookingStreet(blockName: string, lookingStreet: string | null): boolean {
  if (!lookingStreet) return true;
  const zoneStreet = streetKey(blockName.replace(/\s+\d+\s+[NSEW]C$/i, ""));
  const looking = streetKey(lookingStreet);
  return Boolean(looking) && (zoneStreet === looking || zoneStreet.endsWith(` ${looking}`) || zoneStreet.includes(looking));
}

function zoneDistance(zone: CurbZone, lat: number, lng: number): number {
  let best = Infinity;
  for (const line of zone.coordinates) {
    for (const [zoneLng, zoneLat] of line) {
      best = Math.min(best, haversineMeters(lat, lng, zoneLat, zoneLng));
    }
  }
  return best;
}

function isPaidMeter(zone: CurbZone): boolean {
  const type = zone.parkingType.toLowerCase();
  return type.includes("paystation") || type.includes("mobile pay");
}

export type MeterSchedule = {
  district: "south-congress" | "downtown";
  label: string;
  hours: string;
  paymentNote: string;
  source: string;
};

const DOWNTOWN_METER_HOURS = "Mon-Tue: 8AM-6PM, Wed-Fri: 8AM-12MID, Sat: 11AM-12MID";
const SOUTH_CONGRESS_METER_HOURS = "Mon-Sat: 8AM-12MID, Sun: 1PM-12MID";

export function meterScheduleForCamera(cameraId: string): MeterSchedule {
  const district = auditOf(cameraId)?.district ?? "";
  if (/south congress/i.test(district)) {
    return {
      district: "south-congress",
      label: "South Congress",
      hours: SOUTH_CONGRESS_METER_HOURS,
      paymentNote: "Park ATX app only",
      source: "austintexas.gov/paidparking",
    };
  }
  return {
    district: "downtown",
    label: "Downtown",
    hours: DOWNTOWN_METER_HOURS,
    paymentNote: "Paystation or Park ATX",
    source: "austintexas.gov/paidparking",
  };
}

function meterCost(paidMinutes: number): number {
  if (paidMinutes <= 0) return 0;
  const hours = Math.ceil(paidMinutes / 60);
  let total = 0;
  for (let i = 0; i < hours; i += 1) {
    total += METER_RATES[Math.min(i, METER_RATES.length - 1)];
  }
  return total;
}

function formatMoney(amount: number): string {
  return amount % 1 === 0 ? `$${amount}` : `$${amount.toFixed(2)}`;
}

function addIsoDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

function zonedLocalDate(isoDate: string, hour: number, minute: number, timeZone = DEFAULT_TIME_ZONE): Date {
  let guess = Date.parse(`${isoDate}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);
  for (let i = 0; i < 4; i += 1) {
    const clock = cityClock(new Date(guess), timeZone);
    const dayDelta =
      clock.isoDate === isoDate ? 0 : clock.isoDate < isoDate ? 1 : -1;
    const minuteDelta = hour * 60 + minute - (clock.hour * 60 + clock.minute) + dayDelta * 24 * 60;
    if (minuteDelta === 0 && clock.isoDate === isoDate) return new Date(guess);
    guess += minuteDelta * 60 * 1000;
  }
  return new Date(guess);
}

function arrivalDayOffset(choice: StayChoice, weekdayIndex: number): number {
  if (choice.arrivalDay === "tomorrow") return 1;
  if (choice.arrivalDay === "today" || !choice.arrivalDay) return 0;
  const target = ARRIVAL_DAY_INDEX[choice.arrivalDay];
  return (target - weekdayIndex + 7) % 7;
}

export function arrivalDate(choice: StayChoice, now = new Date(), timeZone = DEFAULT_TIME_ZONE): Date {
  if (choice.arrivalMode === "now") return now;
  const clock = cityClock(now, timeZone);
  const [hourText, minuteText] = choice.arrivalTime.split(":");
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return now;
  const isoDate = addIsoDays(clock.isoDate, arrivalDayOffset(choice, clock.weekdayIndex));
  return zonedLocalDate(isoDate, hour, minute, timeZone);
}

function unknown(detail: string, zoneName: string | null = null, badge = "Fit unverified — check signs"): StayVerdict {
  return {
    kind: "unknown",
    badge,
    detail,
    costLabel: null,
    zoneName,
  };
}

function conflict(
  detail: string,
  zoneName: string | null,
  choice: StayChoice,
  now = new Date(),
  timeZone = DEFAULT_TIME_ZONE,
): StayVerdict {
  return {
    kind: "conflict",
    badge: "Time limit / restriction conflict",
    detail: `${detail} Checked for a ${durationLabel(choice, now, timeZone)} stay.`,
    costLabel: null,
    zoneName,
  };
}

function unverifiedFitBadge(choice: StayChoice, now: Date, timeZone: string): string {
  return `${durationLabel(choice, now, timeZone)} fit unverified — check signs`;
}

function spaceCount(zone: CurbZone): number | null {
  const value = zone.spaces.trim().toLowerCase();
  if (!value || value === "—" || value === "-" || value === "none" || value === "null" || value === "not listed") {
    return null;
  }
  const count = Number(value);
  return Number.isFinite(count) ? count : null;
}

function isCornerClearance(zone: CurbZone): boolean {
  const spaces = spaceCount(zone);
  if (spaces != null && spaces > 0) return false;
  const type = zone.parkingType.toLowerCase();
  return type.includes("no parking") || type.includes("bicycle");
}

function isParkableMeter(zone: CurbZone): boolean {
  const spaces = spaceCount(zone);
  if (spaces == null || spaces < 2) return false;
  const type = zone.parkingType.toLowerCase();
  return type.includes("paystation") || type.includes("mobile pay") || type.includes("time limited") || type.includes("unrestricted");
}

function isFaceRestriction(zone: CurbZone): boolean {
  if (isCornerClearance(zone) || isParkableMeter(zone)) return false;
  const category = zone.category || categorizeCurb(zone.parkingType);
  return category === "noparking" || category === "valet" || category === "loading" || category === "ada";
}

function zoneCentroid(zone: CurbZone): { lat: number; lng: number } | null {
  let lat = 0;
  let lng = 0;
  let count = 0;
  for (const line of zone.coordinates) {
    for (const [zoneLng, zoneLat] of line) {
      lat += zoneLat;
      lng += zoneLng;
      count += 1;
    }
  }
  if (!count) return null;
  return { lat: lat / count, lng: lng / count };
}

function cameraBearing(cameraId: string): number | null {
  const audit = auditOf(cameraId);
  if (!audit) return null;
  if (typeof audit.bearingDeg === "number") return audit.bearingDeg;
  if (audit.lookingDirection === "Northbound") return 0;
  if (audit.lookingDirection === "Eastbound") return 90;
  if (audit.lookingDirection === "Southbound") return 180;
  if (audit.lookingDirection === "Westbound") return 270;
  return null;
}

function inViewingDirection(cameraId: string, lat: number, lng: number, zone: CurbZone): boolean {
  const bearing = cameraBearing(cameraId);
  if (bearing == null) return true;
  const center = zoneCentroid(zone);
  if (!center) return true;
  const rad = (bearing * Math.PI) / 180;
  const northM = (center.lat - lat) * 111320;
  const eastM = (center.lng - lng) * 111320 * Math.cos((lat * Math.PI) / 180);
  const aheadM = northM * Math.cos(rad) + eastM * Math.sin(rad);
  return aheadM >= -8;
}

function zoneAllowedForCamera(cameraId: string, blockName: string): boolean {
  const targets = auditOf(cameraId)?.targetBlockNames ?? [];
  if (!targets.length) return true;
  return targets.includes(blockName);
}

function faceTip(restrictions: CurbZone[], clearances: CurbZone[]): string {
  const labels = [...restrictions, ...clearances]
    .map((zone) => zone.parkingType)
    .filter((value, index, list) => list.indexOf(value) === index)
    .slice(0, 2);
  if (!labels.length) return "";
  return `${labels.join(" / ")} nearby — check curb sign`;
}

export type BlockMatch = {
  zones: CurbZone[];
  parkable: CurbZone[];
  restrictions: CurbZone[];
  clearances: CurbZone[];
  tip: string;
  ambiguous: boolean;
  reason: string;
};

function matchFace(zones: CurbZone[]): BlockMatch {
  const clearances = zones.filter(isCornerClearance);
  const parkable = zones.filter(isParkableMeter);
  const restrictions = zones.filter(isFaceRestriction);
  const tip = faceTip(restrictions, clearances);
  if (parkable.length || restrictions.length) {
    return {
      zones: parkable.length ? parkable : restrictions,
      parkable,
      restrictions,
      clearances,
      tip,
      ambiguous: false,
      reason: "",
    };
  }
  return {
    zones: [],
    parkable: [],
    restrictions: [],
    clearances,
    tip,
    ambiguous: true,
    reason: "No parkable curb zone is mapped on this street and curb face.",
  };
}

export function matchBlockZones(
  cameraId: string,
  lat: number,
  lng: number,
  zones: CurbZone[],
): BlockMatch {
  const nearby = zones
    .filter((zone) => zoneAllowedForCamera(cameraId, zone.blockName))
    .map((zone) => ({ zone, meters: zoneDistance(zone, lat, lng) }))
    .filter((item) => item.meters <= 70)
    .sort((a, b) => a.meters - b.meters);
  if (!nearby.length) {
    return {
      zones: [],
      parkable: [],
      restrictions: [],
      clearances: [],
      tip: "",
      ambiguous: true,
      reason: "No Austin parking zone is mapped within 70 m of this camera.",
    };
  }

  const side = visibleCompassSide(cameraId);
  const lookingStreet = auditOf(cameraId)?.lookingStreet ?? null;
  const streetZones = nearby
    .filter((item) => zoneOnLookingStreet(item.zone.blockName, lookingStreet))
    .map((item) => item.zone);
  const viewZones = streetZones.filter((zone) => inViewingDirection(cameraId, lat, lng, zone));
  if (!viewZones.length) {
    return {
      zones: [],
      parkable: [],
      restrictions: [],
      clearances: [],
      tip: "",
      ambiguous: true,
      reason: lookingStreet
        ? `No mapped curb segment on ${lookingStreet} sits in this camera's viewing direction.`
        : "No mapped curb segment sits in this camera's viewing direction.",
    };
  }

  if (side === "both") {
    const faces = (["N", "S", "E", "W"] as CompassSide[])
      .map((face) => viewZones.filter((zone) => zoneSide(zone.blockName) === face))
      .filter((faceZones) => faceZones.length);
    const matchedFaces = faces.map(matchFace).filter((face) => !face.ambiguous);
    if (!matchedFaces.length) {
      return {
        zones: [],
        parkable: [],
        restrictions: [],
        clearances: [],
        tip: "",
        ambiguous: true,
        reason: lookingStreet
          ? `No parkable curb zone is mapped on ${lookingStreet} in the camera view.`
          : "No parkable curb zone is mapped on this street and curb face.",
      };
    }
    const parkable = matchedFaces.flatMap((face) => face.parkable);
    const restrictions = matchedFaces.flatMap((face) => face.restrictions);
    const clearances = matchedFaces.flatMap((face) => face.clearances);
    return {
      zones: parkable.length ? parkable : restrictions,
      parkable,
      restrictions,
      clearances,
      tip: faceTip(restrictions, clearances),
      ambiguous: false,
      reason: "",
    };
  }

  const faced = side
    ? viewZones.filter((zone) => zoneSide(zone.blockName) === side)
    : viewZones;
  if (!faced.length) {
    return {
      zones: [],
      parkable: [],
      restrictions: [],
      clearances: [],
      tip: "",
      ambiguous: true,
      reason: side
        ? `No mapped zone is labeled for the ${side} curb this camera sees.`
        : lookingStreet
          ? `No mapped zone on ${lookingStreet} is within 70 m of this camera.`
          : "No parkable curb zone is mapped on this street and curb face.",
    };
  }
  return matchFace(faced);
}

export function curbDirectionsTarget(
  cameraId: string,
  lat: number,
  lng: number,
  zones: CurbZone[],
  preferredBlockName?: string | null,
): { lat: number; lng: number; blockName: string | null; kind: "curb" | "intersection" } {
  const matched = matchBlockZones(cameraId, lat, lng, zones);
  const pool = matched.parkable.length ? matched.parkable : matched.zones;
  const preferred = preferredBlockName
    ? pool.find((zone) => zone.blockName === preferredBlockName)
    : undefined;
  const zone = preferred ?? pool[0];
  if (!zone) return { lat, lng, blockName: null, kind: "intersection" };
  const midpoint = polylineMidpoint(zone.coordinates);
  if (!midpoint) return { lat, lng, blockName: zone.blockName, kind: "intersection" };
  return { lat: midpoint.lat, lng: midpoint.lng, blockName: zone.blockName, kind: "curb" };
}

export function directionsFallbackNote(kind: "curb" | "intersection" | null | undefined): string | null {
  if (kind === "intersection") return "Directions to nearby intersection — check the curb.";
  return null;
}

export function hasBlockingRestriction(options: {
  cameraId: string;
  lat: number;
  lng: number;
  zones: CurbZone[];
  choice: StayChoice;
  now?: Date;
  timeZone?: string;
}): boolean {
  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const matched = matchBlockZones(options.cameraId, options.lat, options.lng, options.zones);
  if (matched.ambiguous || !matched.zones.length) return false;
  const start = arrivalDate(options.choice, now, timeZone);
  const stayMinutes = stayDurationMinutes(options.choice, now, timeZone);
  return Boolean(
    matched.restrictions.find((zone) => {
      if (!restrictionActiveDuringStay(zone, start, stayMinutes, timeZone)) return false;
      const type = zone.parkingType.toLowerCase();
      const hardStop = type.includes("valet") || type.includes("bus stop") || type.includes("no parking");
      return hardStop || !matched.parkable.length;
    }),
  );
}

export function evaluateStay(options: {
  cameraId: string;
  lat: number;
  lng: number;
  zones: CurbZone[];
  choice: StayChoice;
  now?: Date;
  timeZone?: string;
}): StayVerdict {
  const choice = options.choice;
  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const matched = matchBlockZones(options.cameraId, options.lat, options.lng, options.zones);
  if (matched.ambiguous || !matched.zones.length) {
    return unknown(
      matched.reason || "Curb rules for this block could not be resolved cleanly.",
      null,
      unverifiedFitBadge(choice, now, timeZone),
    );
  }

  const start = arrivalDate(choice, now, timeZone);
  const stayMinutes = stayDurationMinutes(choice, now, timeZone);
  const blockingRestriction = matched.restrictions.find((zone) => {
    if (!restrictionActiveDuringStay(zone, start, stayMinutes, timeZone)) return false;
    const type = zone.parkingType.toLowerCase();
    const hardStop = type.includes("valet") || type.includes("bus stop") || type.includes("no parking");
    return hardStop || !matched.parkable.length;
  });
  if (blockingRestriction) {
    const parkableNote = matched.parkable[0]
      ? ` ${matched.parkable[0].blockName} has ${matched.parkable[0].spaces} mapped spaces.`
      : "";
    return conflict(
      `${blockingRestriction.parkingType} on ${blockingRestriction.blockName}.${parkableNote}`,
      blockingRestriction.blockName,
      choice,
      now,
      timeZone,
    );
  }

  const verifiedParkable = matched.parkable.filter((zone) => {
    const limit = parseTimeLimitMinutes(zone.timeLimit);
    return limit === "all-day" || typeof limit === "number";
  });
  const unverifiedParkable = matched.parkable.filter((zone) => !verifiedParkable.includes(zone));
  const fitting = verifiedParkable.filter((zone) => {
    const limit = parseTimeLimitMinutes(zone.timeLimit);
    return limit === "all-day" || (typeof limit === "number" && stayMinutes <= limit);
  });
  const zone = fitting[0] ?? verifiedParkable[0] ?? matched.parkable[0] ?? matched.zones[0];
  if (zone.parkingType.toLowerCase().includes("residential")) {
    return unknown(
      `${zone.blockName} is mapped as residential permit parking.`,
      zone.blockName,
      unverifiedFitBadge(choice, now, timeZone),
    );
  }
  if (!isParkableMeter(zone)) {
    return unknown(
      `Mapped curb type “${zone.parkingType}” is not a clear visitor parking rule.`,
      zone.blockName,
      unverifiedFitBadge(choice, now, timeZone),
    );
  }

  const schedule = meterScheduleForCamera(options.cameraId);
  const scheduleWindows = parseZoneHours(schedule.hours);
  const zoneWindows = parseZoneHours(zone.hours);
  const windows = zoneWindows ?? (isPaidMeter(zone) ? scheduleWindows : null);
  if (!windows || !scheduleWindows) {
    return unknown(
      `Hours for ${zone.blockName} are missing or could not be read cleanly.`,
      zone.blockName,
      unverifiedFitBadge(choice, now, timeZone),
    );
  }

  const sampleStep = 15;
  let paidMinutes = 0;
  let enforcedMinutes = 0;
  let holiday = false;
  for (let offset = 0; offset < stayMinutes; offset += sampleStep) {
    const sample = new Date(start.getTime() + offset * 60 * 1000);
    const clock = cityClock(sample, timeZone);
    if (!weekdayResolvable(windows, clock.weekdayIndex)) {
      return unknown(
        `Hours for ${zone.blockName} do not clearly cover ${clock.weekday}, so the stay cannot be confirmed.`,
        zone.blockName,
        unverifiedFitBadge(choice, now, timeZone),
      );
    }
    if (isPaidMeter(zone) && !weekdayResolvable(scheduleWindows, clock.weekdayIndex)) {
      return unknown(
        `${schedule.label} meter hours do not clearly cover ${clock.weekday}, so the stay cannot be confirmed.`,
        zone.blockName,
        unverifiedFitBadge(choice, now, timeZone),
      );
    }
    const minutes = clock.hour * 60 + clock.minute;
    const meterHoliday = isPaidMeter(zone) && isCityMeterHoliday(sample, timeZone);
    if (meterHoliday) holiday = true;
    if (!meterHoliday && inWindows(windows, clock.weekdayIndex, minutes)) {
      enforcedMinutes += sampleStep;
    }
    if (
      !meterHoliday &&
      isPaidMeter(zone) &&
      inWindows(scheduleWindows, clock.weekdayIndex, minutes) &&
      inWindows(windows, clock.weekdayIndex, minutes)
    ) {
      paidMinutes += sampleStep;
    }
  }

  const faceNote = curbFaceNote(matched.parkable, matched.restrictions, unverifiedParkable);
  const sideNote = austinSideNote(matched.parkable, unverifiedParkable);
  const cost = meterCost(paidMinutes);
  const rateNote =
    paidMinutes > 0
      ? `Metered (${formatMoney(cost)} est. for ${durationLabel(choice, now, timeZone)})`
      : enforcedMinutes === 0 || holiday
        ? "Metered (free for this arrival window)"
        : "Metered";

  const exceptionNote =
    " Temporary closures, event restrictions, and unlisted holiday exceptions are unknown — check posted signs.";

  if (unverifiedParkable.length) {
    return unknown(
      `${rateNote} · Time limit unverified — check posted sign. ${zone.parkingType} on ${zone.blockName}.${sideNote}${faceNote}${exceptionNote}`,
      zone.blockName,
      unverifiedFitBadge(choice, now, timeZone),
    );
  }

  if (!fitting.length) {
    if (verifiedParkable.length) {
      const limitZone = verifiedParkable[0];
      return conflict(
        `${limitZone.blockName} is limited to ${limitZone.timeLimit}, which is shorter than this stay.${faceNote}`,
        limitZone.blockName,
        choice,
        now,
        timeZone,
      );
    }
    return unknown(
      `${rateNote} · Time limit unverified — check posted sign. ${zone.parkingType} on ${zone.blockName}.${faceNote}`,
      zone.blockName,
      unverifiedFitBadge(choice, now, timeZone),
    );
  }

  const limit = parseTimeLimitMinutes(zone.timeLimit);
  const badge =
    stayMinutes % 60 === 0
      ? `Fits published rules · ${stayMinutes / 60}h`
      : `Fits published rules · ${stayMinutes} min`;
  const limitText =
    limit === "all-day"
      ? `${zone.spaces} spaces, all day`
      : `${zone.spaces} spaces, ${typeof limit === "number" ? `${Math.round(limit / 60)}h` : zone.timeLimit} limit`;
  const softRestrictions = matched.restrictions.filter((item) => {
    const type = item.parkingType.toLowerCase();
    return !type.includes("valet") && !type.includes("bus stop") && !type.includes("no parking");
  });
  const tipSource = matched.tip || faceTip(softRestrictions, matched.clearances);
  const tip = `${tipSource ? ` · ${tipSource}` : ""}${faceNote}`;
  if (paidMinutes === 0) {
    const paidMeter = isPaidMeter(zone);
    return {
      kind: "ok",
      badge,
      detail: holiday
        ? `City of Austin meters are not enforced on this holiday. Time limits and posted signs on ${zone.blockName} still apply.${sideNote}${tip}${exceptionNote}`
        : enforcedMinutes === 0
          ? `Free street parking on ${zone.blockName} for this arrival window. Confirm posted signs.${sideNote}${tip}${exceptionNote}`
          : `${zone.parkingType} (${limitText}) on ${zone.blockName} allows this stay.${sideNote}${tip}${exceptionNote}`,
      costLabel: paidMeter || zone.parkingType.toLowerCase().includes("unrestricted") || enforcedMinutes === 0
        ? "Free street parking"
        : "No meter charge listed",
      zoneName: zone.blockName,
    };
  }

  return {
    kind: "ok",
    badge,
    detail:
      schedule.district === "south-congress"
        ? `${zone.parkingType} (${limitText}) on ${zone.blockName}. South Congress meters run Mon–Sat 8am–midnight and Sunday 1pm–midnight, Park ATX app only.${sideNote}${tip}${exceptionNote}`
        : `${zone.parkingType} (${limitText}) on ${zone.blockName}. Downtown meters run Mon–Tue 8am–6pm, Wed–Fri 8am–midnight, and Sat 11am–midnight, with Sunday free.${sideNote}${tip}${exceptionNote}`,
    costLabel: `${formatMoney(cost)} estimated meter`,
    zoneName: zone.blockName,
  };
}

function austinSideNote(parkable: CurbZone[], unverified: CurbZone[]): string {
  const verified = parkable.filter((zone) => {
    const limit = parseTimeLimitMinutes(zone.timeLimit);
    return limit === "all-day" || typeof limit === "number";
  });
  if (!verified.length || !unverified.length) return "";
  const verifiedText = [...new Set(verified.map((zone) => `${zone.blockName} ${zone.timeLimit}`))]
    .slice(0, 2)
    .join("; ");
  const unknownText = [...new Set(unverified.map((zone) => zone.blockName))].slice(0, 2).join("; ");
  return ` · Verified side: ${verifiedText}. Unknown side: ${unknownText} — check signs.`;
}

export function austinSideCaveat(detail: string): string | null {
  const match = detail.match(/Verified side: .+?\. Unknown side: .+? — check signs\./);
  return match?.[0] ?? null;
}

function curbFaceNote(parkable: CurbZone[], restrictions: CurbZone[], unverified: CurbZone[]): string {
  const notes: string[] = [];
  for (const zone of parkable) {
    const limit = parseTimeLimitMinutes(zone.timeLimit);
    if (limit == null) notes.push(`${zone.blockName} time limit unverified`);
    else if (typeof limit === "number") notes.push(`${zone.blockName} ${zone.parkingType} ${zone.timeLimit}`);
  }
  for (const zone of restrictions) {
    notes.push(`${zone.blockName} ${zone.parkingType}${zone.timeLimit && zone.timeLimit !== "Not listed" ? ` ${zone.timeLimit}` : ""}`);
  }
  const unique = [...new Set(notes)];
  if (!unique.length && !unverified.length) return "";
  return unique.length ? ` · ${unique.slice(0, 4).join("; ")}` : "";
}

function restrictionActiveDuringStay(
  zone: CurbZone,
  start: Date,
  stayMinutes: number,
  timeZone = DEFAULT_TIME_ZONE,
): boolean {
  const windows = parseZoneHours(zone.hours);
  if (!windows) return true;
  for (let offset = 0; offset < stayMinutes; offset += 15) {
    const sample = new Date(start.getTime() + offset * 60 * 1000);
    const clock = cityClock(sample, timeZone);
    if (!weekdayResolvable(windows, clock.weekdayIndex)) return true;
    if (inWindows(windows, clock.weekdayIndex, clock.hour * 60 + clock.minute)) {
      const limit = parseTimeLimitMinutes(zone.timeLimit);
      if (limit === "all-day" || limit == null || stayMinutes > limit) return true;
    }
  }
  return false;
}

export function parsePublishedTimeLimitMinutes(limit: string): number | "all-day" | null {
  return parseTimeLimitMinutes(limit);
}

export function evaluateSeattleStay(options: {
  zone: CurbZone | null;
  choice: StayChoice;
  now?: Date;
  timeZone?: string;
}): StayVerdict {
  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? "America/Los_Angeles";
  const zone = options.zone;
  if (!zone) {
    return unknown(
      "Seattle curb views are not street-verified. Check posted signs.",
      null,
      unverifiedFitBadge(options.choice, now, timeZone),
    );
  }
  const stayMinutes = stayDurationMinutes(options.choice, now, timeZone);
  const limit = parseTimeLimitMinutes(zone.timeLimit);
  const association =
    "This published SDOT limit is tied to the mapped paid block. The nearby camera view of that curb is not street-verified.";
  if (typeof limit === "number" && stayMinutes > limit) {
    return conflict(
      `Published SDOT time limit on ${zone.blockName} is ${limit} min, shorter than this stay. ${association}`,
      zone.blockName,
      options.choice,
      now,
      timeZone,
    );
  }
  const limitNote =
    typeof limit === "number"
      ? `Published SDOT time limit ${limit} min. Stay length is within that published limit, but paid hours and the camera view remain unverified.`
      : "Published SDOT time limit is unverified — check posted signs.";
  return unknown(
    `${limitNote} Mapped segment ${zone.blockName}. ${association}`,
    zone.blockName,
    unverifiedFitBadge(options.choice, now, timeZone),
  );
}

export function stayChoiceLabel(choice: StayChoice): string {
  const duration = choice.departureTime
    ? `until ${choice.departureTime}`
    : choice.durationHours === 1
      ? "1 hr"
      : `${choice.durationHours} hrs`;
  if (choice.arrivalMode === "now") return `Now · ${duration}`;
  const day =
    choice.arrivalDay === "today"
      ? "Today"
      : choice.arrivalDay === "tomorrow"
        ? "Tomorrow"
        : choice.arrivalDay.slice(0, 1).toUpperCase() + choice.arrivalDay.slice(1);
  return `${day} ${choice.arrivalTime} · ${duration}`;
}

export function defaultStayChoice(): StayChoice {
  return {
    arrivalMode: "now",
    arrivalDay: "today",
    arrivalTime: "18:00",
    durationHours: 2,
    departureTime: null,
  };
}

export function minutesUntilLimit(choice: StayChoice, parkedAt: number, now: number, timeZone = DEFAULT_TIME_ZONE): number {
  const limitMs = stayDurationMinutes(choice, new Date(parkedAt), timeZone) * 60 * 1000;
  return Math.max(0, Math.round((parkedAt + limitMs - now) / 60000));
}
