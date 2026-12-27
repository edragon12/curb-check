import { AUDIT, auditOf } from "@/data/audit";
import { prettyName } from "@/lib/geo";

export type CompassSide = "N" | "S" | "E" | "W";

const SIDE_WORD: Record<CompassSide, string> = {
  N: "North",
  S: "South",
  E: "East",
  W: "West",
};

const SIDE_SHORT: Record<CompassSide, string> = {
  N: "N",
  S: "S",
  E: "E",
  W: "W",
};

function shortStreet(street: string): string {
  return street
    .replace(/\bStreet\b/gi, "St")
    .replace(/\bAvenue\b/gi, "Ave")
    .replace(/\bBoulevard\b/gi, "Blvd");
}

function cameraStreets(name: string): { first: string; second: string } {
  const [first, second] = name.split("/").map((part) => prettyName(part.trim()));
  return { first: first || prettyName(name), second: second || "" };
}

function streetKey(street: string): string {
  return street
    .toLowerCase()
    .replace(/\b(street|st|avenue|ave|boulevard|blvd)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function crossStreet(cameraName: string, lookingStreet: string | null): string {
  const streets = cameraStreets(cameraName);
  if (!lookingStreet) return streets.second || streets.first;
  const looking = streetKey(lookingStreet);
  if (streetKey(streets.first) === looking) return streets.second || streets.first;
  if (streetKey(streets.second) === looking) return streets.first;
  return streets.second || streets.first;
}

export function visibleCompassSide(cameraId: string): CompassSide | "both" | null {
  const audit = AUDIT[cameraId];
  if (!audit) return null;
  if (audit.visibleCurbs === "Both curbs") return "both";
  if (!audit.lookingDirection) return null;
  const left = audit.visibleCurbs === "Left curb" || audit.visibleCurbs === "Far curb only";
  const right = audit.visibleCurbs === "Right curb";
  if (!left && !right) return null;

  if (audit.lookingDirection === "Northbound") return left ? "W" : "E";
  if (audit.lookingDirection === "Southbound") return left ? "E" : "W";
  if (audit.lookingDirection === "Eastbound") return left ? "N" : "S";
  if (audit.lookingDirection === "Westbound") return left ? "S" : "N";
  return null;
}

export function blockDescription(cameraId: string, cameraName: string): string {
  const audit = auditOf(cameraId);
  const streets = cameraStreets(cameraName);
  const street = audit?.lookingStreet ? shortStreet(audit.lookingStreet) : streets.first;
  const near = crossStreet(cameraName, audit?.lookingStreet ?? null);
  const side = visibleCompassSide(cameraId);
  if (side === "both") return `Both sides of ${street} · near ${near}`;
  if (side) return `${SIDE_WORD[side]} side of ${street} · near ${near}`;
  if (audit?.visibleCurbs && audit.visibleCurbs !== "None") {
    return `${audit.visibleCurbs} on ${street} · near ${near}`;
  }
  return `${street} · near ${near}`;
}

export function curbReportLabel(cameraId: string, cameraName: string): string {
  const audit = auditOf(cameraId);
  const streets = cameraStreets(cameraName);
  const street = audit?.lookingStreet ? shortStreet(audit.lookingStreet) : streets.first;
  const near = crossStreet(cameraName, audit?.lookingStreet ?? null);
  const side = visibleCompassSide(cameraId);
  if (side === "both") return `Both sides of ${street} near ${near}`;
  if (side) return `${SIDE_SHORT[side]} side of ${street} near ${near}`;
  if (audit?.visibleCurbs && audit.visibleCurbs !== "None") {
    return `${audit.visibleCurbs} on ${street} near ${near}`;
  }
  return `${street} near ${near}`;
}

export function curbSideCode(cameraId: string): string {
  const side = visibleCompassSide(cameraId);
  if (side === "both") return "both";
  return side ?? "unknown";
}
