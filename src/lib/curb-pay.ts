import type { CurbZone } from "@/lib/curb";
import {
  evaluateStay,
  hasBlockingRestriction,
  matchBlockZones,
  type StayChoice,
  type StayVerdict,
} from "@/lib/stay";

export type CurbPayInfo = {
  badge: string;
  rateLabel: string | null;
  timeLimitNote: string | null;
  paid: boolean;
  mobilePayId: string | null;
  parkAtxLabel: string;
};

const TIME_LIMIT_NOTE = "Time limit unverified — check sign";
const PARK_ATX_MISSING = "Park ATX code: check posted sign";

export function normalizeMobilePayId(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed || trimmed === "—" || trimmed === "-" || /^not listed$/i.test(trimmed) || /^null$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function isPaidPublicZone(zone: CurbZone): boolean {
  const type = zone.parkingType.toLowerCase();
  return type.includes("paystation") || type.includes("mobile pay");
}

function timeLimitUnlisted(limit: string): boolean {
  const value = limit.trim().toLowerCase();
  return !value || value === "not listed" || value === "—" || value === "-";
}

function rateLabelFromStay(stay: StayVerdict): string | null {
  if (stay.costLabel === "Free street parking") return "Free right now";
  if (stay.costLabel?.includes("no meter fee")) return "No meter fee (holiday)";
  const cost = stay.costLabel?.match(/\$[\d.]+/);
  if (cost) return `Metered · ${cost[0]} est.`;
  const detailCost = stay.detail.match(/Metered \(\$([\d.]+) est/);
  if (detailCost) return `Metered · $${detailCost[1]} est.`;
  if (/free for this arrival window/i.test(stay.detail) || /Metered \(free/i.test(stay.detail)) {
    return "Free right now";
  }
  if (/^Metered\b/i.test(stay.detail) || /\bMetered\b/.test(stay.costLabel ?? "")) return "Metered";
  return null;
}

export function matchedMobilePayId(
  cameraId: string,
  lat: number,
  lng: number,
  zones: CurbZone[],
): string | null {
  const matched = matchBlockZones(cameraId, lat, lng, zones);
  const paidZones = matched.parkable.filter(isPaidPublicZone);
  if (!paidZones.length) return null;
  const ids = paidZones.map((zone) => normalizeMobilePayId(zone.mobilePayId));
  if (ids.some((value) => value == null)) return null;
  const unique = [...new Set(ids.filter((value): value is string => Boolean(value)))];
  return unique.length === 1 ? unique[0] : null;
}

export function curbPayInfo(options: {
  cameraId: string;
  lat: number;
  lng: number;
  zones: CurbZone[];
  choice: StayChoice;
  now?: Date;
  stay?: StayVerdict;
  timeZone?: string;
}): CurbPayInfo {
  const now = options.now ?? new Date();
  const matched = matchBlockZones(options.cameraId, options.lat, options.lng, options.zones);
  const stay =
    options.stay ??
    evaluateStay({
      cameraId: options.cameraId,
      lat: options.lat,
      lng: options.lng,
      zones: options.zones,
      choice: options.choice,
      now,
      timeZone: options.timeZone,
    });
  const paidZones = matched.parkable.filter(isPaidPublicZone);
  const paid = paidZones.length > 0;
  const mobilePayId = matchedMobilePayId(options.cameraId, options.lat, options.lng, options.zones);
  const unlisted = paidZones.some((zone) => timeLimitUnlisted(zone.timeLimit));
  const timeLimitNote = paid && unlisted ? TIME_LIMIT_NOTE : null;
  const rateLabel = paid ? rateLabelFromStay(stay) : null;

  let badge = "Parking rules unverified";
  if (!matched.parkable.length) {
    badge = "Parking rules unverified";
  } else if (
    hasBlockingRestriction({
      cameraId: options.cameraId,
      lat: options.lat,
      lng: options.lng,
      zones: options.zones,
      choice: options.choice,
      now,
      timeZone: options.timeZone,
    })
  ) {
    badge = "Restricted — check signs";
  } else if (paid) {
    badge = ["Paid public parking", rateLabel, timeLimitNote].filter(Boolean).join(" · ");
  }

  return {
    badge,
    rateLabel,
    timeLimitNote,
    paid,
    mobilePayId,
    parkAtxLabel: mobilePayId ? `Park ATX #${mobilePayId}` : PARK_ATX_MISSING,
  };
}
