import { zonedClock } from "@/lib/chicago-time";
import type { VisitorGarage } from "@/data/visitor-garages";
import { arrivalDate, stayDurationMinutes, type StayChoice } from "@/lib/stay";

export type GarageCostEstimate = {
  label: string;
  amount: number | null;
  basis: string;
};

function minutesOf(date: Date, timeZone: string): number {
  const clock = zonedClock(timeZone, date);
  return clock.hour * 60 + clock.minute;
}

function weekdayIndex(date: Date, timeZone: string): number {
  return zonedClock(timeZone, date).weekdayIndex;
}

function bandCost(hours: number, bands: Array<{ maxHours: number; amount: number }>): number | null {
  const band = bands.find((item) => hours <= item.maxHours);
  return band ? band.amount : null;
}

export function garageStayEstimate(
  garage: VisitorGarage,
  choice: StayChoice,
  now = new Date(),
  timeZone = "America/Chicago",
): GarageCostEstimate {
  const arrival = arrivalDate(choice, now, timeZone);
  const minutes = stayDurationMinutes(choice, now, timeZone);
  const departure = new Date(arrival.getTime() + minutes * 60000);
  const hours = minutes / 60;
  const arrivalMin = minutesOf(arrival, timeZone);
  const departureMin = minutesOf(departure, timeZone);
  const sameDay = zonedClock(timeZone, arrival).isoDate === zonedClock(timeZone, departure).isoDate;

  if (garage.id === "sea-pike-place") {
    const eveningArrival = arrivalMin >= 17 * 60;
    const leavesByClose = departureMin < 2 * 60 || (sameDay && departureMin > arrivalMin);
    if (eveningArrival && leavesByClose && (sameDay || departureMin < 2 * 60)) {
      return { label: "Est. $10 evening", amount: 10, basis: "Published evening rate after 5 PM if the car leaves by 2 AM." };
    }
    if (eveningArrival || (!sameDay && departureMin >= 2 * 60) || (arrivalMin < 17 * 60 && !sameDay)) {
      return { label: "See rates", amount: null, basis: "This stay crosses a published evening, overnight, or closing boundary. Check the operator rate." };
    }
    const amount = bandCost(hours, [
      { maxHours: 1, amount: 8 },
      { maxHours: 2, amount: 16 },
      { maxHours: 3, amount: 24 },
      { maxHours: 4, amount: 32 },
      { maxHours: 10, amount: 36 },
      { maxHours: 24, amount: 40 },
    ]);
    return amount == null
      ? { label: "See rates", amount: null, basis: "Published rate bands do not cover this stay cleanly." }
      : { label: `Est. $${amount}`, amount, basis: "Published Pike Place Market hourly band for this stay length. Not a live price." };
  }

  if (garage.id === "sea-pacific-place") {
    const day = weekdayIndex(arrival, timeZone);
    if (day === 6 && hours <= 12) return { label: "Est. $13 Saturday", amount: 13, basis: "Published Saturday rate, 12 hour maximum." };
    if (day === 0 && hours <= 12) return { label: "Est. $11 Sunday", amount: 11, basis: "Published Sunday rate, 12 hour maximum." };
    if (arrivalMin >= 17 * 60 && departureMin < 2 * 60) {
      return { label: "Est. $9 evening", amount: 9, basis: "Published weekday evening rate after 5 PM if out before 2 AM." };
    }
    const amount = bandCost(hours, [
      { maxHours: 1, amount: 8 },
      { maxHours: 2, amount: 11 },
      { maxHours: 3, amount: 14 },
      { maxHours: 4, amount: 17 },
    ]);
    return amount == null
      ? { label: "See rates", amount: null, basis: "Longer Pacific Place stays use the published maximums. Check the operator page." }
      : { label: `Est. $${amount}`, amount, basis: "Published Pacific Place hourly band. Not a live price." };
  }

  if (garage.id === "sea-scc-arch" || garage.id === "sea-scc-summit" || garage.id === "sea-freeway-park") {
    const freeway = garage.id === "sea-freeway-park";
    if (!freeway && arrivalMin >= 17 * 60 && departureMin <= 24 * 60 && sameDay) {
      return { label: "Est. $9 evening", amount: 9, basis: "Published evening rate for entry after 5 PM until midnight." };
    }
    const amount = bandCost(hours, freeway
      ? [
          { maxHours: 0.5, amount: 7 },
          { maxHours: 1, amount: 9 },
          { maxHours: 2, amount: 10 },
          { maxHours: 4, amount: 19 },
        ]
      : [
          { maxHours: 0.5, amount: 8 },
          { maxHours: 1, amount: 10 },
          { maxHours: 2, amount: 11 },
          { maxHours: 4, amount: 20 },
        ]);
    return amount == null
      ? { label: "See rates", amount: null, basis: "Published Convention Center bands stop at 4 hours on this card. Check the operator page." }
      : { label: `Est. $${amount}`, amount, basis: "Published Seattle Convention Center rate band. Not a live price." };
  }

  if (garage.id === "seaholm") {
    if (minutes <= 20) return { label: "Est. $4", amount: 4, basis: "Published Seaholm rate for 0–20 min." };
    if (minutes <= 40) return { label: "Est. $6", amount: 6, basis: "Published Seaholm rate for 20–40 min." };
    if (minutes <= 60) return { label: "Est. $9", amount: 9, basis: "Published Seaholm rate for 40–60 min." };
    return { label: "See rates", amount: null, basis: "Published Seaholm schedule lists a $33 max, but not the hourly steps after 60 min." };
  }

  return { label: "See rates", amount: null, basis: "Rate rules for this stay are not fully listed here." };
}

export function garageAlternativeIsStronger(options: {
  streetMeters: number[];
  streetVerified: boolean[];
  garageMeters: number | null;
  garageCoversVisit: boolean;
}): boolean {
  if (options.garageMeters == null || !options.garageCoversVisit || !options.streetMeters.length) return false;
  const nearestStreet = Math.min(...options.streetMeters);
  const allUnverified = options.streetVerified.every((fit) => !fit);
  const streetFar = nearestStreet >= 700;
  const garageMuchCloser = options.garageMeters + 400 < nearestStreet;
  return allUnverified && (streetFar || garageMuchCloser);
}
