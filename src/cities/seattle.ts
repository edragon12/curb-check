import { SEATTLE_CAMERAS } from "@/data/seattle-cameras";
import { SEATTLE_DESTINATIONS } from "@/data/seattle-destinations";
import { SEATTLE_VISITOR_GARAGES } from "@/data/seattle-garages";
import type { Camera } from "@/data/cameras";
import type { CityAdapter } from "@/cities/types";

const cameras: Camera[] = SEATTLE_CAMERAS.map((camera) => ({
  id: camera.id,
  name: camera.name,
  lat: camera.lat,
  lng: camera.lng,
  dist: camera.dist,
}));

export const seattleCity: CityAdapter = {
  id: "seattle",
  name: "Seattle",
  switcherLabel: "Seattle",
  beta: true,
  timezone: "America/Los_Angeles",
  timeLabel: "PT",
  center: { lat: 47.6101, lng: -122.337 },
  zoom: 14.4,
  radiusM: 25000,
  curbBbox: {
    south: 47.59,
    north: 47.635,
    west: -122.36,
    east: -122.3,
  },
  searchBbox: {
    west: -122.42,
    south: 47.55,
    east: -122.25,
    north: 47.68,
  },
  photonBias: { lat: 47.6101, lng: -122.337 },
  nominatimViewbox: "-122.45,47.70,-122.22,47.52",
  queryHint: "Seattle, WA",
  attribution: "City of Seattle / SDOT (public data)",
  snapshotLoadingLabel: "Loading cached SDOT snapshot…",
  cameras,
  cameraById: Object.fromEntries(cameras.map((camera) => [camera.id, camera])),
  visitorGarages: SEATTLE_VISITOR_GARAGES,
  destinations: SEATTLE_DESTINATIONS,
  features: {
    parkAtx: false,
    austinStayRules: false,
    auditedCameras: false,
    appGarages: false,
  },
  defaultFilter: "all",
};
