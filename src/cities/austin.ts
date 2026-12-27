import { LOCAL_DESTINATIONS } from "@/data/destinations";
import { CAMERA_BY_ID, CAMERAS } from "@/data/cameras";
import { VISITOR_GARAGES } from "@/data/visitor-garages";
import { CURB_BBOX, DOWNTOWN_CENTER, DOWNTOWN_ZOOM } from "@/lib/geo";
import type { CityAdapter } from "@/cities/types";

export const austinCity: CityAdapter = {
  id: "austin",
  name: "Austin",
  switcherLabel: "Austin",
  beta: false,
  timezone: "America/Chicago",
  timeLabel: "CT",
  center: { lat: DOWNTOWN_CENTER.lat, lng: DOWNTOWN_CENTER.lng },
  zoom: DOWNTOWN_ZOOM,
  radiusM: 40000,
  curbBbox: CURB_BBOX,
  searchBbox: {
    west: -97.86,
    south: 30.18,
    east: -97.64,
    north: 30.38,
  },
  photonBias: { lat: 30.2672, lng: -97.7431 },
  nominatimViewbox: "-97.95,30.52,-97.55,30.12",
  queryHint: "Austin, TX",
  attribution: "City of Austin Transportation & Public Works (Public Domain)",
  snapshotLoadingLabel: "Loading cached City of Austin snapshot…",
  cameras: CAMERAS,
  cameraById: CAMERA_BY_ID,
  visitorGarages: VISITOR_GARAGES,
  destinations: LOCAL_DESTINATIONS,
  features: {
    parkAtx: true,
    austinStayRules: true,
    auditedCameras: true,
    appGarages: true,
  },
  defaultFilter: "curb",
};
