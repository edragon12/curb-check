import { austinCity } from "@/cities/austin";
import { seattleCity } from "@/cities/seattle";
import type { CityAdapter, CityId } from "@/cities/types";
import { CAMERA_IDS } from "@/data/cameras";
import { SEATTLE_CAMERA_IDS } from "@/data/seattle-cameras";
import { SEATTLE_VISITOR_GARAGE_BY_ID } from "@/data/seattle-garages";
import { VISITOR_GARAGE_BY_ID } from "@/data/visitor-garages";

export type { CityAdapter, CityId } from "@/cities/types";
export { austinCity } from "@/cities/austin";
export { seattleCity } from "@/cities/seattle";

export const DEFAULT_CITY_ID: CityId = "austin";

export const CITIES: Record<CityId, CityAdapter> = {
  austin: austinCity,
  seattle: seattleCity,
};

export const CITY_OPTIONS: { id: CityId; label: string }[] = [
  { id: "austin", label: "Austin" },
  { id: "seattle", label: "Seattle Beta" },
];

export function parseCityId(raw: string | null | undefined): CityId {
  return raw?.trim().toLowerCase() === "seattle" ? "seattle" : "austin";
}

export function getCity(id: CityId | string | null | undefined): CityAdapter {
  return CITIES[parseCityId(typeof id === "string" ? id : id ?? DEFAULT_CITY_ID)];
}

export function cityFromSearch(search: string): CityId {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return parseCityId(params.get("city"));
}

export function cityUrl(cityId: CityId, currentSearch = ""): string {
  const params = new URLSearchParams(currentSearch.startsWith("?") ? currentSearch.slice(1) : currentSearch);
  if (cityId === "austin") params.delete("city");
  else params.set("city", cityId);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function isKnownCameraId(cameraId: string): boolean {
  return CAMERA_IDS.has(cameraId) || SEATTLE_CAMERA_IDS.has(cameraId);
}

export function isKnownVisitorGarageId(garageId: string): boolean {
  return Boolean(VISITOR_GARAGE_BY_ID[garageId] || SEATTLE_VISITOR_GARAGE_BY_ID[garageId]);
}

export function cameraCityId(cameraId: string): CityId {
  return SEATTLE_CAMERA_IDS.has(cameraId) ? "seattle" : "austin";
}
