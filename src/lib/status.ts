import { expectedDemand, type DemandLevel } from "@/lib/demand";
import { zonedClock } from "@/lib/chicago-time";
import { HOLIDAY_DEMAND_DETAIL, isAustinMeterHoliday, isSeattleParkingHoliday } from "@/lib/holidays";
import type { StayChoice, StayVerdict } from "@/lib/stay";
import { stayDurationMinutes } from "@/lib/stay";

export type DemandLabel = DemandLevel | "Unverified";

export type DemandStatus = {
  label: DemandLabel;
  detail: string;
  disclaimer: string;
  confidence: "estimate" | "unverified";
  clockLabel: string;
};

export type CityStatusInput = {
  cityId: "austin" | "seattle";
  timezone: string;
  austinStayRules: boolean;
};

export function stayDurationLabel(choice: StayChoice, now = new Date(), timeZone = "America/Chicago"): string {
  const minutes = stayDurationMinutes(choice, now, timeZone);
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes} min`;
}

export function unverifiedFitBadge(choice: StayChoice, now = new Date(), timeZone = "America/Chicago"): string {
  return `${stayDurationLabel(choice, now, timeZone)} fit unverified — check signs`;
}

export function demandStatus(options: {
  city: CityStatusInput;
  now?: Date;
  meteredSpaces?: number;
  restrictedSpaces?: number;
  fromLive?: boolean;
}): DemandStatus {
  const now = options.now ?? new Date();
  const clock = zonedClock(options.city.timezone, now);
  if (!options.city.austinStayRules) {
    const holiday = isSeattleParkingHoliday(now, options.city.timezone);
    return {
      label: "Unverified",
      detail: holiday
        ? `${HOLIDAY_DEMAND_DETAIL}. Seattle demand is not estimated from a local model. SDOT paid occupancy is a separate published snapshot, not a live curb count.`
        : "Seattle demand is not estimated from a local model. SDOT paid occupancy is a separate published snapshot, not a live curb count.",
      disclaimer:
        "Do not treat camera visibility, a clear snapshot, or paid occupancy as guaranteed open spaces. Check posted signs.",
      confidence: "unverified",
      clockLabel: clock.label,
    };
  }

  if (isAustinMeterHoliday(now, options.city.timezone)) {
    return {
      label: "Low",
      detail: HOLIDAY_DEMAND_DETAIL,
      disclaimer:
        "Expected demand is an estimate from Austin day and time patterns and nearby curb type. It is not live computer vision.",
      confidence: "estimate",
      clockLabel: clock.label,
    };
  }

  const estimate = expectedDemand({
    now,
    timeZone: options.city.timezone,
    meteredSpaces: options.meteredSpaces,
    restrictedSpaces: options.restrictedSpaces,
    fromLive: options.fromLive,
  });
  return {
    label: estimate.level,
    detail: estimate.detail,
    disclaimer: estimate.disclaimer,
    confidence: "estimate",
    clockLabel: estimate.clock.label,
  };
}

export function recommendationHeading(options: {
  seattleBeta: boolean;
  verifiedCount: number;
  candidateCount: number;
  backupMapped?: boolean;
}): { title: string; note: string | null } {
  if (options.seattleBeta) {
    return {
      title: options.candidateCount ? "Nearby blocks to check" : "No nearby blocks to check",
      note: "Seattle Beta: curb views and rules are not street-verified. These are nearby cameras and mapped paid blocks, not confirmed fits.",
    };
  }
  if (options.verifiedCount > 0) {
    return {
      title: "Blocks that fit this stay",
      note: options.candidateCount > options.verifiedCount
        ? "Some nearby blocks have unverified time limits. Those are listed separately — check signs."
        : null,
    };
  }
  if (options.candidateCount > 0) {
    return {
      title: "No verified blocks fit this stay",
      note: options.backupMapped
        ? "Start with the backup garage; nearby blocks are unverified for this stay, so check posted signs."
        : "Nearby blocks are unverified for this stay, so check posted signs.",
    };
  }
  return {
    title: "No curb block fits this stay",
    note: null,
  };
}

export function stayFitSummary(stay: StayVerdict): string {
  if (stay.kind === "ok") return stay.badge;
  if (stay.kind === "conflict") return stay.badge;
  return stay.badge;
}

export function cameraVisibilityNote(): string {
  return "Camera visibility is not parking availability.";
}
