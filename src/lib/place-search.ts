import { LOCAL_DESTINATIONS, type LocalDestination } from "@/data/destinations";
import { haversineMeters } from "@/lib/geo";
import type { GeocodePlace } from "@/lib/geocode";

export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[''`´]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function compactSearchText(value: string): string {
  return normalizeSearchText(value).replace(/\s+/g, "");
}

export function searchTokens(value: string): string[] {
  const normalized = normalizeSearchText(value);
  return normalized ? normalized.split(" ") : [];
}

export function matchSearchScore(query: string, fields: Array<string | null | undefined>): number {
  const queryNorm = normalizeSearchText(query);
  const queryCompact = compactSearchText(query);
  if (queryCompact.length < 2) return 0;
  const queryTokens = searchTokens(query);
  let best = 0;

  for (const field of fields) {
    if (!field) continue;
    const fieldNorm = normalizeSearchText(field);
    const fieldCompact = compactSearchText(field);
    if (!fieldCompact) continue;

    if (fieldNorm === queryNorm || fieldCompact === queryCompact) {
      best = Math.max(best, 100);
      continue;
    }
    if (fieldNorm.startsWith(queryNorm) || fieldCompact.startsWith(queryCompact)) {
      best = Math.max(best, 90);
      continue;
    }
    if (fieldNorm.includes(queryNorm) || fieldCompact.includes(queryCompact)) {
      best = Math.max(best, 75);
      continue;
    }

    const fieldTokens = searchTokens(field);
    const tokensMatch =
      queryTokens.length > 0 &&
      queryTokens.every((queryToken) =>
        fieldTokens.some(
          (fieldToken) =>
            fieldToken.startsWith(queryToken) ||
            (fieldToken.length >= 3 && queryToken.startsWith(fieldToken)),
        ),
      );
    if (tokensMatch) best = Math.max(best, 70);
  }

  return best;
}

export function destinationToPlace(destination: LocalDestination): GeocodePlace {
  return {
    id: `local-${destination.id}`,
    name: destination.name,
    label: destination.label,
    lat: destination.lat,
    lng: destination.lng,
  };
}

export function searchLocalDestinations(
  query: string,
  limit = 6,
  destinations: LocalDestination[] = LOCAL_DESTINATIONS,
): GeocodePlace[] {
  const needle = query.trim();
  if (compactSearchText(needle).length < 2) return [];

  return destinations.map((destination) => ({
    destination,
    score: matchSearchScore(needle, [destination.name, destination.label, ...destination.aliases]),
  }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.destination.name.localeCompare(b.destination.name))
    .slice(0, limit)
    .map((item) => destinationToPlace(item.destination));
}

export function placesAreDuplicate(a: GeocodePlace, b: GeocodePlace): boolean {
  const nameA = compactSearchText(a.name);
  const nameB = compactSearchText(b.name);
  const meters = haversineMeters(a.lat, a.lng, b.lat, b.lng);
  if (meters <= 35) return true;
  if (meters > 140) return false;
  if (!nameA || !nameB) return false;
  return nameA === nameB || nameA.includes(nameB) || nameB.includes(nameA);
}

export function mergeLocalAndRemotePlaces(local: GeocodePlace[], remote: GeocodePlace[]): GeocodePlace[] {
  const merged = [...local];
  for (const place of remote) {
    if (merged.some((existing) => placesAreDuplicate(existing, place))) continue;
    merged.push(place);
  }
  return merged;
}
