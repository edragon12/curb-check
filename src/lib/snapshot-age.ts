import { formatAge } from "@/lib/chicago-time";

export function snapshotAgeLabel(
  fetchedAt: string | null,
  now: number,
  cacheAgeSec = 0,
): string {
  const lag = "City feed refreshes ~every 5 min (capture time unknown, may lag up to ~10 min)";
  if (!fetchedAt) return `Waiting for snapshot · ${lag}`;
  const ageMs = now - new Date(fetchedAt).getTime();
  const age = Number.isFinite(ageMs) ? ageMs : cacheAgeSec * 1000;
  return `Fetched ${formatAge(age)} · ${lag}`;
}
