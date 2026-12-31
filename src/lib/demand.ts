import { zonedClock, type ChicagoClock } from "@/lib/chicago-time";

export type DemandLevel = "Low" | "Moderate" | "High";

export type DemandEstimate = {
  level: DemandLevel;
  detail: string;
  clock: ChicagoClock;
  disclaimer: string;
};

function raise(level: DemandLevel): DemandLevel {
  if (level === "Low") return "Moderate";
  return "High";
}

function lower(level: DemandLevel): DemandLevel {
  if (level === "High") return "Moderate";
  return "Low";
}

export function expectedDemand(options: {
  now?: Date;
  timeZone?: string;
  meteredSpaces?: number;
  restrictedSpaces?: number;
  fromLive?: boolean;
}): DemandEstimate {
  const clock = zonedClock(options.timeZone ?? "America/Chicago", options.now);
  const hour = clock.hour + clock.minute / 60;
  const weekend = clock.weekdayIndex === 0 || clock.weekdayIndex === 6;
  let level: DemandLevel = "Moderate";
  let detail = "Downtown curb demand is usually moderate at this hour.";

  if (hour < 6) {
    level = "Low";
    detail = "Overnight downtown, street demand is usually light.";
  } else if (clock.weekdayIndex === 0) {
    if (hour < 11) {
      level = "Low";
      detail = "Sunday morning, downtown curb demand is usually light.";
    } else if (hour < 18) {
      level = "Moderate";
      detail = "Sunday daytime, visitor demand is usually moderate.";
    } else {
      level = "High";
      detail = "Sunday evening, downtown curb demand usually rises.";
    }
  } else if (weekend) {
    if (hour < 11) {
      level = "Low";
      detail = "Saturday morning, curb turnover is usually easier.";
    } else if (hour < 17) {
      level = "Moderate";
      detail = "Saturday daytime, visitor demand is usually moderate.";
    } else if (hour < 23) {
      level = "High";
      detail = "Saturday evening, downtown curb demand is usually high.";
    } else {
      level = "Moderate";
      detail = "Late Saturday, some curb demand starts to ease.";
    }
  } else if (hour < 8) {
    level = "Moderate";
    detail = "Early weekday, commuters are still arriving.";
  } else if (hour < 10) {
    level = "High";
    detail = "Weekday morning peak, meters usually fill as offices open.";
  } else if (hour < 16) {
    level = "Moderate";
    detail = "Weekday midday, paid curb stays busy but turns over.";
  } else if (hour < 23) {
    level = "High";
    detail =
      clock.weekdayIndex === 5
        ? "Friday evening, downtown curb demand is typically at its tightest."
        : "Weekday evening, restaurant and event demand usually rises.";
  } else {
    level = "Low";
    detail = "Late night, some curb demand starts to ease.";
  }

  const metered = options.meteredSpaces ?? 0;
  const restricted = options.restrictedSpaces ?? 0;
  if (options.fromLive && metered === 0 && restricted > 0) {
    level = raise(level);
    detail += " Nearby mapped curb is mostly restricted, so legal street parking is harder to find.";
  } else if (options.fromLive && metered >= 12 && level !== "Low") {
    level = lower(level);
    detail += " This block has a larger mapped meter inventory nearby.";
  }

  return {
    level,
    detail,
    clock,
    disclaimer:
      "Expected demand is an estimate from Austin day and time patterns and nearby curb type. It is not live computer vision.",
  };
}
