import { formatAge } from "@/lib/chicago-time";

export function snapshotAgeLabel(
  fetchedAt: string | null,
  now: number,
  cacheAgeSec = 0,
): string {
  const lag = "Capture time unknown. City feed refreshes about every 5 min and may lag up to about 10 min. This is a cached photo, not a live view.";
  if (!fetchedAt) return `Waiting for snapshot · retrieved time unknown · ${lag}`;
  const ageMs = now - new Date(fetchedAt).getTime();
  const age = Number.isFinite(ageMs) ? ageMs : cacheAgeSec * 1000;
  const stale = age > 10 * 60 * 1000 ? " Snapshot may be stale." : "";
  return `Retrieved ${formatAge(age)}. Capture time unknown.${stale} ${lag}`;
}

export function snapshotFreshnessState(
  fetchedAt: string | null,
  now: number,
  error: boolean,
): "missing" | "stale" | "unknown-capture" | "error" {
  if (error) return "error";
  if (!fetchedAt) return "missing";
  const ageMs = now - new Date(fetchedAt).getTime();
  if (Number.isFinite(ageMs) && ageMs > 10 * 60 * 1000) return "stale";
  return "unknown-capture";
}
