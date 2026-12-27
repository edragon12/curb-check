const CHICAGO = "America/Chicago";

export type ChicagoClock = {
  weekday: string;
  weekdayIndex: number;
  hour: number;
  minute: number;
  isoDate: string;
  label: string;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function chicagoClock(date = new Date()): ChicagoClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CHICAGO,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  const weekday = read("weekday");
  const hour = Number(read("hour"));
  const minute = Number(read("minute"));
  const month = read("month");
  const day = read("day");
  const year = read("year");
  const weekdayIndex = Math.max(0, WEEKDAYS.indexOf(weekday));

  const timeLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: CHICAGO,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);

  return {
    weekday,
    weekdayIndex,
    hour,
    minute,
    isoDate: `${year}-${month}-${day}`,
    label: `${timeLabel} CT`,
  };
}

export function zonedClock(timeZone: string, date = new Date()): ChicagoClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  const weekday = read("weekday");
  const hour = Number(read("hour"));
  const minute = Number(read("minute"));
  const month = read("month");
  const day = read("day");
  const year = read("year");
  const weekdayIndex = Math.max(0, WEEKDAYS.indexOf(weekday));
  const suffix = timeZone === "America/Los_Angeles" ? "PT" : "CT";

  const timeLabel = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);

  return {
    weekday,
    weekdayIndex,
    hour,
    minute,
    isoDate: `${year}-${month}-${day}`,
    label: `${timeLabel} ${suffix}`,
  };
}

export function seattleClock(date = new Date()): ChicagoClock {
  return zonedClock("America/Los_Angeles", date);
}

export function formatAge(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return `${hours}h ago`;
}

export function formatFetchedAt(iso: string, timeZone = CHICAGO): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "unknown time";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}
