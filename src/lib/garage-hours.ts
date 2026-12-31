import { zonedClock } from "@/lib/chicago-time";
import type { VisitorGarage } from "@/data/visitor-garages";

export type GarageVisitFit = {
  coversVisit: boolean;
  preferAsBackup: boolean;
  hoursVerified: boolean;
  flag: string | null;
};

export const BACKUP_HOURS_UNVERIFIED = "Backup garage (hours unverified — check before driving)";
export const REASONABLE_BACKUP_METERS = 1600;

type GarageSchedule = {
  openMinutes: number;
  closeMinutes: number;
  overnightClose: boolean;
  note?: string;
};

const SEATTLE_SCHEDULES: Record<string, GarageSchedule> = {
  "sea-pike-place": { openMinutes: 5 * 60, closeMinutes: 2 * 60, overnightClose: true },
  "sea-pacific-place": { openMinutes: 5 * 60, closeMinutes: 2 * 60, overnightClose: true },
  "sea-scc-arch": { openMinutes: 5 * 60 + 30, closeMinutes: 24 * 60, overnightClose: false },
  "sea-scc-summit": { openMinutes: 5 * 60 + 30, closeMinutes: 24 * 60, overnightClose: false },
  "sea-freeway-park": { openMinutes: 5 * 60 + 30, closeMinutes: 20 * 60, overnightClose: false },
  "sea-lumen": {
    openMinutes: 6 * 60,
    closeMinutes: 18 * 60,
    overnightClose: false,
    note: "Non-event published hours. Event-day hours differ — check before driving.",
  },
};

export function garageHoursVerified(garage: VisitorGarage): boolean {
  return (
    garage.id === "seaholm" ||
    garage.id === "acc-5th" ||
    garage.id === "capitol" ||
    Boolean(SEATTLE_SCHEDULES[garage.id])
  );
}

export function backupGarageTitle(fit: GarageVisitFit): string {
  if (fit.coversVisit && fit.hoursVerified) return "Nearest suitable public visitor garage";
  if (!fit.hoursVerified) return BACKUP_HOURS_UNVERIFIED;
  return "Backup garage — check hours before driving";
}

export function garageStayLabel(fit: GarageVisitFit): string | null {
  if (fit.coversVisit && fit.hoursVerified) return "Open for your stay";
  if (!fit.hoursVerified) return BACKUP_HOURS_UNVERIFIED;
  return fit.flag;
}

function minutesOf(date: Date, timeZone: string): number {
  const clock = zonedClock(timeZone, date);
  return clock.hour * 60 + clock.minute;
}

function sameLocalDay(a: Date, b: Date, timeZone: string): boolean {
  return zonedClock(timeZone, a).isoDate === zonedClock(timeZone, b).isoDate;
}

export function garageVisitFit(
  garage: VisitorGarage,
  arrival: Date,
  departure: Date,
  timeZone = "America/Chicago",
): GarageVisitFit {
  const hoursVerified = garageHoursVerified(garage);

  if (garage.id === "seaholm" || garage.id === "acc-5th") {
    return { coversVisit: true, preferAsBackup: true, hoursVerified, flag: null };
  }

  if (garage.id === "capitol") {
    const arrivalClock = zonedClock(timeZone, arrival);
    const departureClock = zonedClock(timeZone, departure);
    const weekend = arrivalClock.weekdayIndex === 0 || arrivalClock.weekdayIndex === 6
      || departureClock.weekdayIndex === 0 || departureClock.weekdayIndex === 6;
    if (weekend) {
      return {
        coversVisit: false,
        preferAsBackup: false,
        hoursVerified,
        flag: "Weekend hours unverified — check before driving",
      };
    }
    if (!sameLocalDay(arrival, departure, timeZone)) {
      return {
        coversVisit: false,
        preferAsBackup: false,
        hoursVerified,
        flag: "No overnight parking — doesn't cover your departure",
      };
    }
    const open = 7 * 60;
    const close = 18 * 60 + 30;
    if (minutesOf(arrival, timeZone) < open) {
      return {
        coversVisit: false,
        preferAsBackup: false,
        hoursVerified,
        flag: "Opens 7:00 AM — doesn't cover your arrival",
      };
    }
    if (minutesOf(departure, timeZone) > close || minutesOf(arrival, timeZone) >= close) {
      return {
        coversVisit: false,
        preferAsBackup: false,
        hoursVerified,
        flag: "Closes 6:30 PM — doesn't cover your departure",
      };
    }
    return { coversVisit: true, preferAsBackup: true, hoursVerified, flag: null };
  }

  if (garage.id === "i35-lot") {
    return {
      coversVisit: false,
      preferAsBackup: false,
      hoursVerified: false,
      flag: "Evening enforcement only — check hours before driving",
    };
  }

  const schedule = SEATTLE_SCHEDULES[garage.id];
  if (schedule) {
    const coversVisit = visitCoveredBySchedule(arrival, departure, schedule, timeZone);
    return {
      coversVisit,
      preferAsBackup: coversVisit,
      hoursVerified: true,
      flag: coversVisit
        ? schedule.note ?? null
        : "Published hours do not cover this visit — check before driving",
    };
  }

  return {
    coversVisit: false,
    preferAsBackup: false,
    hoursVerified: false,
    flag: "Hours unverified — check before driving",
  };
}

function visitCoveredBySchedule(
  arrival: Date,
  departure: Date,
  schedule: GarageSchedule,
  timeZone: string,
): boolean {
  const points = [arrival, departure];
  return points.every((point) => {
    const minutes = minutesOf(point, timeZone);
    if (schedule.overnightClose) {
      return minutes >= schedule.openMinutes || minutes < schedule.closeMinutes;
    }
    if (schedule.closeMinutes >= 24 * 60) {
      return minutes >= schedule.openMinutes;
    }
    return minutes >= schedule.openMinutes && minutes < schedule.closeMinutes;
  });
}

export function garageEntrance(garage: VisitorGarage): { lat: number; lng: number } {
  return { lat: garage.entranceLat, lng: garage.entranceLng };
}
