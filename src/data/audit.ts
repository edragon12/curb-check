import rawAudit from "./downtown-cameras-audit.json";

export type AuditRating =
  | "Usable curb view"
  | "Partial curb view"
  | "Intersection only"
  | "Blocked / unclear"
  | "Not audited";

export type AuditRecord = {
  id: string;
  district: string;
  rating: AuditRating;
  lookingStreet: string | null;
  lookingDirection: string | null;
  bearingDeg: number | null;
  visibleCurbs: string;
  targetBlockNames: string[];
  notes: string;
  httpOk: boolean;
  auditedAt: string;
};

type RawAudit = {
  id: string;
  district?: string;
  rating: string;
  looking_street: string | null;
  looking_direction: string | null;
  bearing_deg: number | null;
  visible_curbs: string;
  target_block_names?: string[];
  notes: string;
  http_ok: boolean;
  audited_at: string;
};

export const AUDIT: Record<string, AuditRecord> = Object.fromEntries(
  (rawAudit as RawAudit[]).map((row) => [
    row.id,
    {
      id: row.id,
      district: row.district?.trim() || "Downtown",
      rating: row.rating as AuditRating,
      lookingStreet: row.looking_street,
      lookingDirection: row.looking_direction,
      bearingDeg: typeof row.bearing_deg === "number" ? row.bearing_deg : null,
      visibleCurbs: row.visible_curbs,
      targetBlockNames: Array.isArray(row.target_block_names) ? row.target_block_names : [],
      notes: row.notes,
      httpOk: row.http_ok,
      auditedAt: row.audited_at,
    },
  ]),
);

export const USABLE_CAMERA_IDS = Object.values(AUDIT)
  .filter((value) => value.rating === "Usable curb view")
  .map((value) => value.id);

export const PARTIAL_CAMERA_IDS = Object.values(AUDIT)
  .filter((value) => value.rating === "Partial curb view")
  .map((value) => value.id);

export const CURB_CAMERA_IDS = [...USABLE_CAMERA_IDS, ...PARTIAL_CAMERA_IDS];

export const CORE_USABLE_CAMERA_IDS = ["564", "1389", "132", "6", "435", "124"] as const;

export function districtLabel(id: string): "Downtown" | "South Congress" | "West 6th" {
  const district = AUDIT[id]?.district ?? "Downtown";
  if (/south congress/i.test(district)) return "South Congress";
  if (/west 6th/i.test(district)) return "West 6th";
  return "Downtown";
}

export function auditOf(id: string): AuditRecord | undefined {
  return AUDIT[id];
}

export function ratingOf(id: string): AuditRating {
  return AUDIT[id]?.rating ?? "Not audited";
}

export function notesOf(id: string): string {
  return AUDIT[id]?.notes ?? "This camera is outside the camera audit.";
}

export function feedAvailable(id: string): boolean {
  return AUDIT[id]?.httpOk !== false;
}

function shortStreet(street: string): string {
  return street
    .replace(/\bStreet\b/g, "St")
    .replace(/\bAvenue\b/g, "Ave")
    .replace(/\bBoulevard\b/g, "Blvd");
}

export function viewSummary(id: string): string | null {
  const audit = AUDIT[id];
  if (!audit) return null;
  const street = audit.lookingStreet ? shortStreet(audit.lookingStreet) : null;
  let look: string | null = null;
  if (audit.lookingDirection && street) {
    if (audit.lookingDirection === "Northbound") look = `Looking north up ${street}`;
    else if (audit.lookingDirection === "Southbound") look = `Looking south down ${street}`;
    else if (audit.lookingDirection === "Eastbound") look = `Looking east on ${street}`;
    else if (audit.lookingDirection === "Westbound") look = `Looking west down ${street}`;
    else look = `Looking ${audit.lookingDirection.toLowerCase()} on ${street}`;
  } else if (street) {
    look = `Looking toward ${street}`;
  }

  const curb =
    audit.visibleCurbs && audit.visibleCurbs !== "None"
      ? audit.visibleCurbs === "Far curb only"
        ? "Far curb only"
        : `${audit.visibleCurbs} visible`
      : null;

  if (look && curb) return `${look} · ${curb}`;
  return look ?? curb;
}

export function nearbyViewTag(id: string): string {
  const audit = AUDIT[id];
  if (!audit) return "Curb view";
  const parts = [
    audit.lookingDirection,
    audit.visibleCurbs && audit.visibleCurbs !== "None" ? audit.visibleCurbs : null,
  ].filter((part): part is string => Boolean(part));
  return parts.join(" · ") || "Curb view";
}

export function hasViewCone(id: string): boolean {
  const audit = AUDIT[id];
  if (!audit || typeof audit.bearingDeg !== "number") return false;
  return audit.rating === "Usable curb view" || audit.rating === "Partial curb view";
}
