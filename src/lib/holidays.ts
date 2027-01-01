import { zonedClock } from "@/lib/chicago-time";

export const HOLIDAY_DEMAND_DETAIL = "Holiday: office demand likely low; events may change this";

function nthWeekday(year: number, monthIndex: number, weekday: number, n: number): number {
  const first = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const offset = (weekday - first + 7) % 7;
  return 1 + offset + (n - 1) * 7;
}

function lastWeekday(year: number, monthIndex: number, weekday: number): number {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const lastWeekdayIndex = new Date(Date.UTC(year, monthIndex, lastDay)).getUTCDay();
  const delta = (lastWeekdayIndex - weekday + 7) % 7;
  return lastDay - delta;
}

function clockParts(date: Date, timeZone: string) {
  const clock = zonedClock(timeZone, date);
  const [year, month, day] = clock.isoDate.split("-").map(Number);
  return { clock, year, month, day };
}

/** City of Austin meter holidays from City Code § 12-3-9. Weekend dates are not moved. */
export function isAustinMeterHoliday(date: Date, timeZone = "America/Chicago"): boolean {
  if (timeZone !== "America/Chicago") return false;
  const { clock, year, month, day } = clockParts(date, timeZone);
  if (!year || !month || !day) return false;
  if ((month === 1 && day === 1) || (month === 7 && day === 4) || (month === 12 && day === 25)) return true;
  if (month === 9 && clock.weekdayIndex === 1 && day === nthWeekday(year, 8, 1, 1)) return true;
  if (month === 11 && clock.weekdayIndex === 4 && day === nthWeekday(year, 10, 4, 4)) return true;
  return false;
}

function seattleNamedHoliday(year: number, month: number, day: number, weekdayIndex: number): boolean {
  if ((month === 1 && day === 1) || (month === 6 && day === 19) || (month === 7 && day === 4)) return true;
  if ((month === 11 && day === 11) || (month === 12 && day === 25)) return true;
  if (month === 1 && weekdayIndex === 1 && day === nthWeekday(year, 0, 1, 3)) return true;
  if (month === 2 && weekdayIndex === 1 && day === nthWeekday(year, 1, 1, 3)) return true;
  if (month === 5 && weekdayIndex === 1 && day === lastWeekday(year, 4, 1)) return true;
  if (month === 9 && weekdayIndex === 1 && day === nthWeekday(year, 8, 1, 1)) return true;
  if (month === 10 && weekdayIndex === 1 && day === nthWeekday(year, 9, 1, 2)) return true;
  if (month === 11 && weekdayIndex === 4 && day === nthWeekday(year, 10, 4, 4)) return true;
  return false;
}

function seattleObservedMonday(date: Date, timeZone: string): boolean {
  const previous = new Date(date.getTime() - 24 * 60 * 60 * 1000);
  const { clock, year, month, day } = clockParts(previous, timeZone);
  if (!year || !month || !day || clock.weekdayIndex !== 0) return false;
  return (
    (month === 1 && day === 1) ||
    (month === 6 && day === 19) ||
    (month === 7 && day === 4) ||
    (month === 11 && day === 11) ||
    (month === 12 && day === 25)
  );
}

/** Seattle legal parking holidays from SMC 11.14.277, including the Monday after a Sunday holiday. Sundays alone are not treated as office holidays. */
export function isSeattleParkingHoliday(date: Date, timeZone = "America/Los_Angeles"): boolean {
  if (timeZone !== "America/Los_Angeles") return false;
  const { clock, year, month, day } = clockParts(date, timeZone);
  if (!year || !month || !day) return false;
  if (seattleNamedHoliday(year, month, day, clock.weekdayIndex)) return true;
  return clock.weekdayIndex === 1 && seattleObservedMonday(date, timeZone);
}
