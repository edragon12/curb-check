import type { LocalDestination } from "@/data/destinations";
import type { Camera } from "@/data/cameras";
import type { VisitorGarage } from "@/data/visitor-garages";

export type CityId = "austin" | "seattle";

export type GeoBbox = {
  south: number;
  north: number;
  west: number;
  east: number;
};

export type CityFeatures = {
  parkAtx: boolean;
  austinStayRules: boolean;
  auditedCameras: boolean;
  appGarages: boolean;
};

export type CityAdapter = {
  id: CityId;
  name: string;
  switcherLabel: string;
  beta: boolean;
  timezone: string;
  timeLabel: "CT" | "PT";
  center: { lat: number; lng: number };
  zoom: number;
  radiusM: number;
  curbBbox: GeoBbox;
  searchBbox: GeoBbox;
  photonBias: { lat: number; lng: number };
  nominatimViewbox: string;
  queryHint: string;
  attribution: string;
  snapshotLoadingLabel: string;
  cameras: Camera[];
  cameraById: Record<string, Camera>;
  visitorGarages: VisitorGarage[];
  destinations: LocalDestination[];
  features: CityFeatures;
  defaultFilter: "curb" | "all";
};
