"use client";

import { useEffect, useRef, useState } from "react";
import {
  GeoJSONSource,
  LngLatBounds,
  Map,
  Marker,
  setWorkerUrl,
  type MapLayerMouseEvent,
  type StyleSpecification,
} from "maplibre-gl";

setWorkerUrl(
  process.env.NODE_ENV === "development"
    ? "/maplibre/maplibre-gl-worker-dev.mjs"
    : "/maplibre/maplibre-gl-worker.mjs",
);
import { AUDIT, hasViewCone, ratingOf } from "@/data/audit";
import type { Camera } from "@/data/cameras";
export type MapGarage = {
  id: string;
  name: string;
  lat: number;
  lng: number;
};
import { CURB_COLORS, type CurbSpace, type CurbZone } from "@/lib/curb";
import { DOWNTOWN_CENTER, DOWNTOWN_ZOOM } from "@/lib/geo";
import type { MapStyle } from "@/lib/map-style";
import { reportStatusLabel, type CameraReportSummary } from "@/lib/reports";
import { viewConeRing } from "@/lib/view-cone";

export type { MapStyle };

type ParkingMapProps = {
  cameras: Camera[];
  garages: MapGarage[];
  showGarages: boolean;
  showCurbs: boolean;
  zones: CurbZone[];
  spaces: CurbSpace[];
  selectedCameraId: string | null;
  selectedGarageId: string | null;
  reports: Record<string, CameraReportSummary>;
  mapStyle: MapStyle;
  flyTo: { lat: number; lng: number; zoom?: number; mode?: "atLeast" | "exact" } | null;
  fitRequest?: { nonce: number; points: Array<{ lat: number; lng: number }> } | null;
  resultsOpen?: boolean;
  onUserPan?: () => void;
  initialCenter?: { lat: number; lng: number };
  initialZoom?: number;
  destination: { lat: number; lng: number; name: string } | null;
  userLocation: { lat: number; lng: number } | null;
  parkedPin: { lat: number; lng: number } | null;
  adjustingParked: boolean;
  locating: boolean;
  sheetOpen: boolean;
  layersOpen: boolean;
  recommendedRanks?: Record<string, 1 | 2 | 3>;
  recommendedPins?: Array<{
    rank: 1 | 2 | 3;
    lat: number;
    lng: number;
    cameraId: string;
    label: string;
  }>;
  clusterCameras?: boolean;
  onMyLocation: () => void;
  onOpenLayers: () => void;
  onParkedPinChange?: (lat: number, lng: number) => void;
  onSelectCamera: (id: string) => void;
  onSelectGarage: (id: string) => void;
  onSelectZone: (zone: CurbZone) => void;
  onSelectSpace: (space: CurbSpace) => void;
  onCenterChange: (center: { lat: number; lng: number }) => void;
  onMapStatus?: (status: "loading" | "ready" | "error") => void;
};

const STYLE_URL = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
} as const;

const ESRI_ATTRIBUTION =
  "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community";

const SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    satellite: {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: ESRI_ATTRIBUTION,
    },
    transportation: {
      type: "raster",
      tiles: [
        "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Esri",
    },
    places: {
      type: "raster",
      tiles: [
        "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Esri",
    },
  },
  layers: [
    { id: "satellite", type: "raster", source: "satellite" },
    { id: "transportation", type: "raster", source: "transportation" },
    { id: "places", type: "raster", source: "places" },
  ],
};

function styleFor(mapStyle: MapStyle): string | StyleSpecification {
  return mapStyle === "satellite" ? SATELLITE_STYLE : STYLE_URL[mapStyle];
}

function cameraKind(id: string): string {
  if (id.startsWith("sea-")) return "unverified";
  const rating = ratingOf(id);
  if (rating === "Usable curb view") return "usable";
  if (rating === "Partial curb view") return "partial";
  return "other";
}

function pinElement(
  kind: string,
  selected: boolean,
  title: string,
  reportStatus?: CameraReportSummary["status"],
  rank?: 1 | 2 | 3,
) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "map-pin-btn";
  el.title = title;
  el.setAttribute("aria-label", title);
  const reportClass = reportStatus ? ` reported ${reportStatus}` : "";
  const rankClass = rank ? ` ranked rank-${rank}` : "";
  const label = rank ? String(rank) : "";
  el.innerHTML = `<span class="pin ${kind}${selected ? " selected" : ""}${reportClass}${rankClass}">${label}${
    reportStatus ? `<span class="pin-badge ${reportStatus}"></span>` : ""
  }</span>`;
  return el;
}

function clusterElement(count: number, title: string) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "map-pin-btn";
  el.title = title;
  el.setAttribute("aria-label", title);
  el.innerHTML = `<span class="pin cluster">${count}</span>`;
  return el;
}

function clusterCamerasByGrid(
  cameras: Camera[],
  zoom: number,
  keepIds: Set<string>,
): { singles: Camera[]; clusters: Array<{ lat: number; lng: number; cameras: Camera[] }> } {
  if (zoom >= 15.4) return { singles: cameras, clusters: [] };
  const cell = zoom < 14.2 ? 0.012 : 0.007;
  const groups: Record<string, Camera[]> = {};
  const singles: Camera[] = [];
  for (const camera of cameras) {
    if (keepIds.has(camera.id)) {
      singles.push(camera);
      continue;
    }
    const key = `${Math.round(camera.lat / cell)}:${Math.round(camera.lng / cell)}`;
    const list = groups[key] ?? [];
    list.push(camera);
    groups[key] = list;
  }
  const clusters: Array<{ lat: number; lng: number; cameras: Camera[] }> = [];
  for (const group of Object.values(groups)) {
    if (group.length === 1) {
      singles.push(group[0]!);
      continue;
    }
    clusters.push({
      lat: group.reduce((sum, camera) => sum + camera.lat, 0) / group.length,
      lng: group.reduce((sum, camera) => sum + camera.lng, 0) / group.length,
      cameras: group,
    });
  }
  return { singles, clusters };
}

function zonesToGeoJson(zones: CurbZone[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: zones.flatMap((zone) =>
      zone.coordinates.map((line, index) => ({
        type: "Feature" as const,
        id: `${zone.id}-${index}`,
        properties: {
          zoneId: zone.id,
          color: CURB_COLORS[zone.category],
        },
        geometry: {
          type: "LineString" as const,
          coordinates: line,
        },
      })),
    ),
  };
}

function spacesToGeoJson(spaces: CurbSpace[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: spaces.map((space) => ({
      type: "Feature" as const,
      id: space.id,
      properties: {
        spaceId: space.id,
        color: CURB_COLORS[space.category],
      },
      geometry: {
        type: "Point" as const,
        coordinates: [space.lng, space.lat],
      },
    })),
  };
}

function conesToGeoJson(
  cameras: Camera[],
  selectedCameraId: string | null,
): GeoJSON.FeatureCollection {
  const features = cameras.flatMap((camera) => {
    if (!hasViewCone(camera.id)) return [];
    const audit = AUDIT[camera.id];
    if (!audit || typeof audit.bearingDeg !== "number") return [];
    return [
      {
        type: "Feature" as const,
        id: camera.id,
        properties: {
          cameraId: camera.id,
          kind: audit.rating === "Usable curb view" ? "usable" : "partial",
          selected: selectedCameraId === camera.id,
        },
        geometry: {
          type: "Polygon" as const,
          coordinates: [viewConeRing(camera.lat, camera.lng, audit.bearingDeg)],
        },
      },
    ];
  });
  features.sort((a, b) => Number(a.properties.selected) - Number(b.properties.selected));
  return { type: "FeatureCollection", features };
}

function ensureConeLayers(map: Map) {
  if (!map.getSource("view-cones")) {
    map.addSource("view-cones", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  const beforeId = map.getLayer("curb-zones-casing") ? "curb-zones-casing" : undefined;
  if (!map.getLayer("view-cones-fill")) {
    map.addLayer(
      {
        id: "view-cones-fill",
        type: "fill",
        source: "view-cones",
        paint: {
          "fill-color": ["match", ["get", "kind"], "usable", "#1b7a4e", "#c4891a"],
          "fill-opacity": ["case", ["boolean", ["get", "selected"], false], 0.52, 0.34],
        },
      },
      beforeId,
    );
  }
  if (!map.getLayer("view-cones-casing")) {
    map.addLayer(
      {
        id: "view-cones-casing",
        type: "line",
        source: "view-cones",
        paint: {
          "line-color": "#fffaf3",
          "line-width": ["case", ["boolean", ["get", "selected"], false], 4, 2.4],
          "line-opacity": 0.82,
        },
      },
      beforeId,
    );
  }
  if (!map.getLayer("view-cones-line")) {
    map.addLayer(
      {
        id: "view-cones-line",
        type: "line",
        source: "view-cones",
        paint: {
          "line-color": ["match", ["get", "kind"], "usable", "#0f5132", "#8a5a00"],
          "line-width": ["case", ["boolean", ["get", "selected"], false], 2.4, 1.6],
          "line-opacity": 0.95,
        },
      },
      beforeId,
    );
  }
}

function ensureCurbLayers(map: Map) {
  ensureConeLayers(map);
  if (!map.getSource("curb-zones")) {
    map.addSource("curb-zones", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!map.getSource("curb-spaces")) {
    map.addSource("curb-spaces", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!map.getLayer("curb-zones-casing")) {
    map.addLayer({
      id: "curb-zones-casing",
      type: "line",
      source: "curb-zones",
      layout: { visibility: "none" },
      paint: {
        "line-color": "#fffaf3",
        "line-width": 8,
        "line-opacity": 0.95,
      },
    });
  }
  if (!map.getLayer("curb-zones-line")) {
    map.addLayer({
      id: "curb-zones-line",
      type: "line",
      source: "curb-zones",
      layout: { visibility: "none" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": 4,
        "line-opacity": 0.95,
      },
    });
  }
  if (!map.getLayer("curb-spaces-circle")) {
    map.addLayer({
      id: "curb-spaces-circle",
      type: "circle",
      source: "curb-spaces",
      layout: { visibility: "none" },
      paint: {
        "circle-color": ["get", "color"],
        "circle-radius": 5,
        "circle-stroke-width": 2,
        "circle-stroke-color": "#fffaf3",
      },
    });
  }
}

function applyCurbVisibility(map: Map, showCurbs: boolean) {
  const visibility = showCurbs ? "visible" : "none";
  if (map.getLayer("curb-zones-casing")) {
    map.setLayoutProperty("curb-zones-casing", "visibility", visibility);
  }
  if (map.getLayer("curb-zones-line")) {
    map.setLayoutProperty("curb-zones-line", "visibility", visibility);
  }
  if (map.getLayer("curb-spaces-circle")) {
    map.setLayoutProperty("curb-spaces-circle", "visibility", visibility);
  }
}

export function ParkingMap({
  cameras,
  garages,
  showGarages,
  showCurbs,
  zones,
  spaces,
  selectedCameraId,
  selectedGarageId,
  reports,
  mapStyle,
  flyTo,
  fitRequest = null,
  resultsOpen = false,
  onUserPan,
  initialCenter,
  initialZoom,
  destination,
  userLocation,
  parkedPin,
  adjustingParked,
  locating,
  sheetOpen,
  layersOpen,
  recommendedRanks = {},
  recommendedPins = [],
  clusterCameras = false,
  onMyLocation,
  onOpenLayers,
  onParkedPinChange,
  onSelectCamera,
  onSelectGarage,
  onSelectZone,
  onSelectSpace,
  onCenterChange,
  onMapStatus,
}: ParkingMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const initialStyleRef = useRef(mapStyle);
  const initialCenterRef = useRef(initialCenter ?? DOWNTOWN_CENTER);
  const initialZoomRef = useRef(initialZoom ?? DOWNTOWN_ZOOM);
  const markersRef = useRef<Marker[]>([]);
  const zonesRef = useRef(zones);
  const spacesRef = useRef(spaces);
  const showCurbsRef = useRef(showCurbs);
  const camerasRef = useRef(cameras);
  const selectedCameraIdRef = useRef(selectedCameraId);
  const adjustingParkedRef = useRef(adjustingParked);
  const callbacksRef = useRef({
    onSelectCamera,
    onSelectGarage,
    onSelectZone,
    onSelectSpace,
    onCenterChange,
    onParkedPinChange,
    onMapStatus,
    onUserPan,
  });

  zonesRef.current = zones;
  spacesRef.current = spaces;
  showCurbsRef.current = showCurbs;
  camerasRef.current = cameras;
  selectedCameraIdRef.current = selectedCameraId;
  adjustingParkedRef.current = adjustingParked;
  callbacksRef.current = {
    onSelectCamera,
    onSelectGarage,
    onSelectZone,
    onSelectSpace,
    onCenterChange,
    onParkedPinChange,
    onMapStatus,
    onUserPan,
  };
  const [zoomTick, setZoomTick] = useState(0);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let map: Map;
    try {
      map = new Map({
        container: containerRef.current,
        style: styleFor(initialStyleRef.current),
        center: [initialCenterRef.current.lng, initialCenterRef.current.lat],
        zoom: initialZoomRef.current,
        minZoom: 13,
        maxZoom: 20,
        attributionControl: { compact: true },
        scrollZoom: true,
        touchZoomRotate: true,
        doubleClickZoom: true,
        keyboard: true,
        dragPan: true,
      });
    } catch {
      callbacksRef.current.onMapStatus?.("error");
      return;
    }
    map.scrollZoom.enable();
    map.touchZoomRotate.enable();
    map.doubleClickZoom.enable();
    map.keyboard.enable();
    mapRef.current = map;
    containerRef.current.dataset.zoom = map.getZoom().toFixed(2);
    containerRef.current.dataset.mapStyle = initialStyleRef.current;
    callbacksRef.current.onMapStatus?.("loading");
    map.on("zoom", () => {
      if (containerRef.current) containerRef.current.dataset.zoom = map.getZoom().toFixed(2);
    });
    map.on("zoomend", () => {
      setZoomTick((value) => value + 1);
    });
    const markReady = () => {
      if (map.loaded() || map.isStyleLoaded()) callbacksRef.current.onMapStatus?.("ready");
    };
    map.on("load", markReady);
    map.on("idle", markReady);
    map.on("error", () => {
      if (!map.loaded()) callbacksRef.current.onMapStatus?.("error");
    });
    map.on("dragstart", (event) => {
      if (event.originalEvent) callbacksRef.current.onUserPan?.();
    });

    const onKeyZoom = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (document.querySelector(".snapshot-viewer")) return;
      if (document.activeElement === map.getCanvas()) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        map.easeTo({ zoom: map.getZoom() + 1, duration: 220 });
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        map.easeTo({ zoom: map.getZoom() - 1, duration: 220 });
      }
    };
    window.addEventListener("keydown", onKeyZoom);

    const syncCurbs = () => {
      try {
        ensureCurbLayers(map);
        const zoneSource = map.getSource("curb-zones") as GeoJSONSource | undefined;
        const spaceSource = map.getSource("curb-spaces") as GeoJSONSource | undefined;
        const coneSource = map.getSource("view-cones") as GeoJSONSource | undefined;
        const cones = conesToGeoJson(camerasRef.current, selectedCameraIdRef.current);
        zoneSource?.setData(zonesToGeoJson(zonesRef.current));
        spaceSource?.setData(spacesToGeoJson(spacesRef.current));
        coneSource?.setData(cones);
        applyCurbVisibility(map, showCurbsRef.current);
        if (containerRef.current) containerRef.current.dataset.coneCount = String(cones.features.length);
      } catch {
        map.once("idle", syncCurbs);
      }
    };

    map.on("load", syncCurbs);
    map.on("style.load", syncCurbs);
    map.on("idle", () => {
      if (
        !map.getLayer("curb-zones-line") ||
        !map.getLayer("curb-zones-casing") ||
        !map.getLayer("curb-spaces-circle") ||
        !map.getLayer("view-cones-fill")
      ) {
        syncCurbs();
        return;
      }
      applyCurbVisibility(map, showCurbsRef.current);
    });
    map.on("moveend", () => {
      const center = map.getCenter();
      callbacksRef.current.onCenterChange({ lat: center.lat, lng: center.lng });
    });
    map.on("click", (event) => {
      if (!adjustingParkedRef.current) return;
      callbacksRef.current.onParkedPinChange?.(event.lngLat.lat, event.lngLat.lng);
    });
    map.on("click", "curb-zones-line", (event: MapLayerMouseEvent) => {
      if (adjustingParkedRef.current) {
        callbacksRef.current.onParkedPinChange?.(event.lngLat.lat, event.lngLat.lng);
        return;
      }
      const zoneId = event.features?.[0]?.properties?.zoneId as string | undefined;
      const zone = zonesRef.current.find((item) => item.id === zoneId);
      if (zone) callbacksRef.current.onSelectZone(zone);
    });
    map.on("click", "curb-spaces-circle", (event: MapLayerMouseEvent) => {
      const spaceId = String(event.features?.[0]?.properties?.spaceId ?? "");
      const space = spacesRef.current.find((item) => item.id === spaceId);
      if (space) callbacksRef.current.onSelectSpace(space);
    });
    map.on("mouseenter", "curb-zones-line", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "curb-zones-line", () => {
      map.getCanvas().style.cursor = "";
    });
    map.on("mouseenter", "curb-spaces-circle", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "curb-spaces-circle", () => {
      map.getCanvas().style.cursor = "";
    });

    return () => {
      window.removeEventListener("keydown", onKeyZoom);
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  const styleReadyRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!styleReadyRef.current) {
      styleReadyRef.current = true;
      return;
    }
    const restore = () => {
      try {
        ensureCurbLayers(map);
        const zoneSource = map.getSource("curb-zones") as GeoJSONSource | undefined;
        const spaceSource = map.getSource("curb-spaces") as GeoJSONSource | undefined;
        const coneSource = map.getSource("view-cones") as GeoJSONSource | undefined;
        const cones = conesToGeoJson(camerasRef.current, selectedCameraIdRef.current);
        zoneSource?.setData(zonesToGeoJson(zonesRef.current));
        spaceSource?.setData(spacesToGeoJson(spacesRef.current));
        coneSource?.setData(cones);
        applyCurbVisibility(map, showCurbsRef.current);
        if (containerRef.current) containerRef.current.dataset.coneCount = String(cones.features.length);
      } catch {
        map.once("idle", restore);
      }
    };
    map.once("style.load", restore);
    map.setStyle(styleFor(mapStyle));
    if (containerRef.current) containerRef.current.dataset.mapStyle = mapStyle;
  }, [mapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const apply = () => {
      try {
        ensureCurbLayers(map);
        const zoneSource = map.getSource("curb-zones") as GeoJSONSource | undefined;
        const spaceSource = map.getSource("curb-spaces") as GeoJSONSource | undefined;
        const coneSource = map.getSource("view-cones") as GeoJSONSource | undefined;
        const cones = conesToGeoJson(camerasRef.current, selectedCameraIdRef.current);
        zoneSource?.setData(zonesToGeoJson(zones));
        spaceSource?.setData(spacesToGeoJson(spaces));
        coneSource?.setData(cones);
        applyCurbVisibility(map, showCurbs);
        if (containerRef.current) containerRef.current.dataset.coneCount = String(cones.features.length);
      } catch {
        map.once("idle", apply);
      }
    };

    apply();
    map.once("style.load", apply);
    map.once("idle", apply);
  }, [showCurbs, zones, spaces, mapStyle, cameras, selectedCameraId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = [];

    if (destination) {
      const dest = pinElement("dest", true, destination.name);
      markersRef.current.push(
        new Marker({ element: dest, anchor: "center" })
          .setLngLat([destination.lng, destination.lat])
          .addTo(map),
      );
    }

    if (userLocation) {
      const me = pinElement("me", false, "Your location");
      markersRef.current.push(
        new Marker({ element: me, anchor: "center" })
          .setLngLat([userLocation.lng, userLocation.lat])
          .addTo(map),
      );
    }

    if (parkedPin) {
      const parkedEl = pinElement("parked", true, "Parked car");
      const marker = new Marker({
        element: parkedEl,
        anchor: "center",
        draggable: adjustingParked,
      })
        .setLngLat([parkedPin.lng, parkedPin.lat])
        .addTo(map);
      if (adjustingParked) {
        marker.on("dragend", () => {
          const point = marker.getLngLat();
          callbacksRef.current.onParkedPinChange?.(point.lat, point.lng);
        });
      }
      markersRef.current.push(marker);
    }

    const keepIds = new Set<string>([
      ...Object.keys(recommendedRanks),
      ...(selectedCameraId ? [selectedCameraId] : []),
    ]);
    const grouped = clusterCameras
      ? clusterCamerasByGrid(cameras, map.getZoom(), keepIds)
      : { singles: cameras, clusters: [] };

    for (const cluster of grouped.clusters) {
      const title = `${cluster.cameras.length} street cameras`;
      const el = clusterElement(cluster.cameras.length, title);
      el.addEventListener("click", (event) => {
        event.stopPropagation();
        map.easeTo({
          center: [cluster.lng, cluster.lat],
          zoom: Math.min(map.getZoom() + 1.6, 17),
          duration: 280,
        });
      });
      markersRef.current.push(
        new Marker({ element: el, anchor: "center" })
          .setLngLat([cluster.lng, cluster.lat])
          .addTo(map),
      );
    }

    for (const camera of grouped.singles) {
      const report = reports[camera.id];
      const rank = recommendedPins.length ? undefined : recommendedRanks[camera.id];
      const title = [
        rank ? `Recommendation ${rank}` : null,
        camera.name,
        camera.id.startsWith("sea-") ? "Not street-verified" : null,
        report
          ? `Driver report: ${report.conflict ? "Conflicting check-ins" : reportStatusLabel(report.status)}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ");
      const el = pinElement(
        cameraKind(camera.id),
        selectedCameraId === camera.id,
        title,
        report?.status,
        rank,
      );
      el.addEventListener("click", (event) => {
        event.stopPropagation();
        if (adjustingParkedRef.current) {
          callbacksRef.current.onParkedPinChange?.(camera.lat, camera.lng);
          return;
        }
        onSelectCamera(camera.id);
      });
      markersRef.current.push(
        new Marker({ element: el, anchor: "center" })
          .setLngLat([camera.lng, camera.lat])
          .addTo(map),
      );
    }

    for (const pin of recommendedPins) {
      const title = `Recommendation ${pin.rank} · ${pin.label}`;
      const el = pinElement("usable", selectedCameraId === pin.cameraId, title, undefined, pin.rank);
      el.addEventListener("click", (event) => {
        event.stopPropagation();
        if (adjustingParkedRef.current) {
          callbacksRef.current.onParkedPinChange?.(pin.lat, pin.lng);
          return;
        }
        onSelectCamera(pin.cameraId);
      });
      markersRef.current.push(
        new Marker({ element: el, anchor: "center" })
          .setLngLat([pin.lng, pin.lat])
          .addTo(map),
      );
    }

    if (showGarages) {
      for (const garage of garages) {
        const el = pinElement("garage", selectedGarageId === garage.id, garage.name);
        el.addEventListener("click", (event) => {
          event.stopPropagation();
          if (adjustingParkedRef.current) {
            callbacksRef.current.onParkedPinChange?.(garage.lat, garage.lng);
            return;
          }
          onSelectGarage(garage.id);
        });
        markersRef.current.push(
          new Marker({ element: el, anchor: "center" })
            .setLngLat([garage.lng, garage.lat])
            .addTo(map),
        );
      }
    }
  }, [
    cameras,
    garages,
    showGarages,
    selectedCameraId,
    selectedGarageId,
    reports,
    destination,
    userLocation,
    parkedPin,
    adjustingParked,
    onSelectCamera,
    onSelectGarage,
    recommendedRanks,
    recommendedPins,
    clusterCameras,
    zoomTick,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTo) return;
    const mobile = window.innerWidth < 900;
    const requested = flyTo.zoom ?? map.getZoom();
    const zoom = flyTo.mode === "exact" ? requested : Math.max(map.getZoom(), requested);
    map.flyTo({
      center: [flyTo.lng, flyTo.lat],
      zoom,
      offset: mobile && sheetOpen ? [0, -140] : [0, 0],
      duration: 700,
      essential: true,
    });
  }, [flyTo, sheetOpen]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitRequest?.points.length) return;
    const bounds = fitRequest.points.reduce(
      (next, point) => next.extend([point.lng, point.lat]),
      new LngLatBounds([fitRequest.points[0].lng, fitRequest.points[0].lat], [fitRequest.points[0].lng, fitRequest.points[0].lat]),
    );
    let frame = 0;
    let attempts = 0;
    const pinClearance = 28;

    const panelBox = () => {
      const panel = [...document.querySelectorAll<HTMLElement>(".recs-sheet, .details-drawer, .drawer, .sheet")].find((el) => {
        const style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        return style.display !== "none" && box.width > 0 && box.height > 0;
      });
      return panel?.getBoundingClientRect() ?? null;
    };

    const fit = () => {
      const mobile = window.innerWidth < 900;
      const box = panelBox();
      if ((resultsOpen || sheetOpen) && !box && attempts <= 30) return false;
      map.resize();
      map.stop();
      if (mobile) {
        const sheetHeight = box ? Math.ceil(window.innerHeight - box.top) : 0;
        map.fitBounds(bounds, {
          padding: {
            top: 112 + pinClearance,
            bottom: (sheetHeight > 0 ? sheetHeight : 72) + pinClearance,
            left: 36 + pinClearance,
            right: 36 + pinClearance,
          },
          maxZoom: 16,
          duration: 700,
        });
        return true;
      }
      const panelWidth = box && (resultsOpen || sheetOpen) ? Math.ceil(window.innerWidth - box.left) : 48;
      const legend = document.querySelector<HTMLElement>(".map-legend");
      const legendBox = legend && getComputedStyle(legend).display !== "none" ? legend.getBoundingClientRect() : null;
      const legendHeight = legendBox && legendBox.height > 0 ? Math.ceil(window.innerHeight - legendBox.top) : 48;
      map.fitBounds(bounds, {
        padding: {
          top: 96 + pinClearance,
          bottom: legendHeight + pinClearance,
          left: 48 + pinClearance,
          right: panelWidth + pinClearance,
        },
        maxZoom: 16,
        duration: 700,
      });
      return true;
    };

    const schedule = () => {
      if (fit()) return;
      if (attempts > 30) {
        fit();
        return;
      }
      attempts += 1;
      frame = window.requestAnimationFrame(schedule);
    };
    schedule();

    const onResize = () => {
      attempts = 0;
      map.resize();
      window.requestAnimationFrame(() => {
        map.resize();
        schedule();
      });
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, [fitRequest, resultsOpen, sheetOpen]);

  function zoomBy(delta: number) {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: map.getZoom() + delta, duration: 220 });
  }

  return (
    <>
      <div ref={containerRef} className="map-root" />
      <div className="zoom-stack" role="group" aria-label="Map controls">
        <button
          className={`zoom-btn locate${userLocation ? " active" : ""}`}
          type="button"
          onClick={onMyLocation}
          aria-label="My Location"
          aria-pressed={Boolean(userLocation)}
          disabled={locating}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <circle cx="12" cy="12" r="3.2" fill="currentColor" />
            <path
              d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <circle cx="12" cy="12" r="7.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </button>
        <button className="zoom-btn" type="button" onClick={() => zoomBy(1)} aria-label="Zoom in">
          +
        </button>
        <button className="zoom-btn" type="button" onClick={() => zoomBy(-1)} aria-label="Zoom out">
          −
        </button>
        <button
          className={`zoom-btn layers${layersOpen ? " active" : ""}`}
          type="button"
          onClick={onOpenLayers}
          aria-label="Map layers"
          aria-pressed={layersOpen}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path
              d="M12 4.5 20 9l-8 4.5L4 9l8-4.5Zm0 7.2L20 16.2 12 20.7 4 16.2 12 11.7Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </>
  );
}
