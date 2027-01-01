"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CITY_OPTIONS,
  cityFromSearch,
  cityUrl,
  getCity,
  type CityId,
} from "@/cities";
import { type Camera } from "@/data/cameras";
import { SEATTLE_CAMERA_BY_ID } from "@/data/seattle-cameras";
import {
  CORE_USABLE_CAMERA_IDS,
  CURB_CAMERA_IDS,
  USABLE_CAMERA_IDS,
  districtLabel,
  feedAvailable,
  nearbyViewTag,
  notesOf,
  ratingOf,
  viewSummary,
} from "@/data/audit";
import { FALLBACK_ZONE_TYPES } from "@/data/fallback-zones";
import { GARAGES, type Garage } from "@/data/garages";
import { type VisitorGarage } from "@/data/visitor-garages";
import { ParkingMap, type MapGarage } from "@/components/parking-map";
import {
  MAP_STYLE_OPTIONS,
  readMapStyle,
  streetViewUrl,
  writeMapStyle,
  type MapStyle,
} from "@/lib/map-style";
import { SnapshotViewer } from "@/components/snapshot-viewer";
import { FeedbackDialog } from "@/components/feedback-dialog";
import { ParkAtxCodeChip } from "@/components/park-atx-code";
import { formatAge, formatFetchedAt } from "@/lib/chicago-time";
import { trackCameraOpen, trackPageView, trackSearch } from "@/lib/track";
import { applyOwnerModeFromUrl, clearOwnerMode, readOwnerMode } from "@/lib/owner-mode";
import {
  REPORT_NOTE_MAX,
  formatCheckInLine,
  reportStatusLabel,
  type CameraReportSummary,
  type ReportStatus,
  type ReportsPayload,
} from "@/lib/reports";
import {
  CURB_COLORS,
  CURB_LABELS,
  type CurbPayload,
  type CurbSpace,
  type CurbZone,
} from "@/lib/curb";
import {
  formatStraightLine,
  haversineMeters,
  polylineMidpoint,
  prettyName,
} from "@/lib/geo";
import type { GeocodePlace } from "@/lib/geocode";
import {
  matchSearchScore,
  mergeLocalAndRemotePlaces,
  placesAreDuplicate,
  searchLocalDestinations,
} from "@/lib/place-search";
import {
  directionsUrl,
  drivingDirectionsUrl,
  walkingDirectionsUrl,
  mapsProviderLabel,
  parkAtxUrl,
  readMapsProvider,
  writeMapsProvider,
  zonePoint,
  type MapsProvider,
} from "@/lib/maps-pref";
import { nearestZoneForSpace } from "@/lib/nearest-zone";
import { nearbyCurbCounts } from "@/lib/odds";
import {
  cameraVisibilityNote,
  demandStatus,
  recommendationHeading,
} from "@/lib/status";
import { blockDescription, curbReportLabel, curbSideCode } from "@/lib/curb-side";
import { recommendBlocks, type BlockRecommendation } from "@/lib/recommend";
import { formatWalkLabel, MAX_WALK_ORIGINS } from "@/lib/walk-time";
import {
  arrivalDate,
  austinSideCaveat,
  curbDirectionsTarget,
  defaultStayChoice,
  directionsFallbackNote,
  evaluateSeattleStay,
  evaluateStay,
  minutesUntilLimit,
  stayDurationMinutes,
  type ArrivalDay,
  type StayChoice,
  type StayHours,
} from "@/lib/stay";
import { readParkedSpot, writeParkedSpot, type ParkedSpot } from "@/lib/parked";
import { feedbackSummary, historyBadge, type CameraHistory } from "@/lib/history";
import { garageStayLabel, garageVisitFit } from "@/lib/garage-hours";
import { garageAlternativeIsStronger, garageStayEstimate } from "@/lib/garage-rates";
import { occupancyFreshness, occupancySourceHealth, newestObservedAt } from "@/lib/occupancy-freshness";
import { nearbyCameraNote, seattleSegmentTitle } from "@/lib/seattle-label";
import { snapshotAgeLabel } from "@/lib/snapshot-age";
import { curbPayInfo, type CurbPayInfo } from "@/lib/curb-pay";
import { SEATTLE_PAYMENT_NOTE, seattlePaymentNote } from "@/lib/seattle-pay";
import { isSeattleParkingHoliday } from "@/lib/holidays";

type CameraFilter = "curb" | "usable" | "all";
type InspectTarget =
  | { kind: "zone"; zone: CurbZone; space?: CurbSpace }
  | null;
type SelectedGarage =
  | { kind: "visitor"; garage: VisitorGarage }
  | { kind: "app"; garage: Garage };

function cameraFilters(cityId: CityId, cameraCount: number): { id: CameraFilter; label: string }[] {
  if (cityId === "seattle") {
    return [{ id: "all", label: `Street cameras (${cameraCount})` }];
  }
  return [
    { id: "curb", label: `Curb Cameras (${CURB_CAMERA_IDS.length})` },
    { id: "usable", label: `Usable (${USABLE_CAMERA_IDS.length})` },
    { id: "all", label: `All Cameras (${cameraCount})` },
  ];
}

function inCityBox(
  lat: number,
  lng: number,
  box: { south: number; north: number; west: number; east: number },
): boolean {
  return lat >= box.south && lat <= box.north && lng >= box.west && lng <= box.east;
}

function nearCity(lat: number, lng: number, city: { center: { lat: number; lng: number }; radiusM: number }): boolean {
  return haversineMeters(lat, lng, city.center.lat, city.center.lng) <= city.radiusM;
}

const ARRIVAL_DAYS: { id: ArrivalDay; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "mon", label: "Mon" },
  { id: "tue", label: "Tue" },
  { id: "wed", label: "Wed" },
  { id: "thu", label: "Thu" },
  { id: "fri", label: "Fri" },
  { id: "sat", label: "Sat" },
  { id: "sun", label: "Sun" },
];

function stayFilterLabel(stay: StayChoice): string {
  const when =
    stay.arrivalMode === "now"
      ? "Now"
      : `${ARRIVAL_DAYS.find((day) => day.id === stay.arrivalDay)?.label ?? stay.arrivalDay} ${stay.arrivalTime}`;
  const length = stay.departureTime ? `to ${stay.departureTime}` : `${stay.durationHours}h`;
  return `${when} · ${length}`;
}

function sideAwareReports(
  reports: Record<string, CameraReportSummary>,
  sides: Record<string, Record<string, CameraReportSummary>>,
): Record<string, CameraReportSummary> {
  const next: Record<string, CameraReportSummary> = { ...reports };
  for (const cameraId of new Set([...Object.keys(reports), ...Object.keys(sides)])) {
    const preferred = sides[cameraId]?.[curbSideCode(cameraId)] ?? sides[cameraId]?.unknown;
    if (preferred) next[cameraId] = preferred;
    else delete next[cameraId];
  }
  return next;
}

function reportForSide(
  cameraId: string,
  side: string,
  reports: Record<string, CameraReportSummary>,
  sides: Record<string, Record<string, CameraReportSummary>>,
): CameraReportSummary | null {
  return sides[cameraId]?.[side] ?? (side === "unknown" ? reports[cameraId] ?? null : null);
}

const EVENT_NOTE =
  "Special events, concerts, holidays, or temporary street closures can override normal demand patterns and curb rules.";

function managerName(mgr: string): string {
  return mgr === "CITY" ? "City of Austin" : mgr;
}

function straightLineLabel(meters: number): string {
  return formatStraightLine(meters);
}

function walkOriginKey(lat: number, lng: number): string {
  return `${lat.toFixed(5)},${lng.toFixed(5)}`;
}

type WalkLabel = {
  minutes: number;
  distanceMeters: number;
};

function parkedStayChoice(parked: ParkedSpot, stay: StayChoice): StayChoice {
  const hours = ([1, 2, 3, 4, 6] as StayHours[]).includes(parked.durationHours as StayHours)
    ? (parked.durationHours as StayHours)
    : 2;
  return { ...stay, durationHours: hours, departureTime: parked.departureTime };
}

function plannedGarageFit(garage: VisitorGarage, stay: StayChoice, now: Date, timeZone = "America/Chicago") {
  const arrival = arrivalDate(stay, now, timeZone);
  const departure = new Date(arrival.getTime() + stayDurationMinutes(stay, now, timeZone) * 60000);
  return garageVisitFit(garage, arrival, departure, timeZone);
}

export function ParkingApp() {
  const [cityId, setCityId] = useState<CityId>(() =>
    typeof window === "undefined" ? "austin" : cityFromSearch(window.location.search),
  );
  const city = getCity(cityId);
  const cityCameras = city.cameras;
  const cityCameraById = city.cameraById;
  const visitorGarages = city.visitorGarages;
  const filters = cameraFilters(cityId, cityCameras.length);
  const [filter, setFilter] = useState<CameraFilter>(() =>
    typeof window === "undefined" ? "curb" : getCity(cityFromSearch(window.location.search)).defaultFilter,
  );
  const [query, setQuery] = useState("");
  const [ownerMode, setOwnerMode] = useState(false);
  const [compactSearch, setCompactSearch] = useState(false);
  const [showCurbs, setShowCurbs] = useState(() =>
    typeof window !== "undefined" && cityFromSearch(window.location.search) === "seattle",
  );
  const [showGarages, setShowGarages] = useState(false);
  const [showAppGarages, setShowAppGarages] = useState(false);
  const [garageDrawer, setGarageDrawer] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackCamera, setFeedbackCamera] = useState<{ id: string; name: string } | null>(null);
  const [viewVotes, setViewVotes] = useState<Record<string, "up" | "down">>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [mapsProvider, setMapsProvider] = useState<MapsProvider>(() =>
    typeof window === "undefined" ? "google" : readMapsProvider(),
  );
  const parkAtxHref =
    typeof window === "undefined" ? "https://www.parkatxapp.com/" : parkAtxUrl();
  const [mapStyle, setMapStyle] = useState<MapStyle>(() =>
    typeof window === "undefined" ? "light" : readMapStyle(),
  );
  const [stay, setStay] = useState<StayChoice>(defaultStayChoice);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [selectedGarageId, setSelectedGarageId] = useState<string | null>(null);
  const [inspect, setInspect] = useState<InspectTarget>(null);
  const [curb, setCurb] = useState<CurbPayload | null>(null);
  const [curbError, setCurbError] = useState<string | null>(null);
  const [serverRank, setServerRank] = useState<{
    key: string;
    heading: { title: string; note: string | null };
    blocks: BlockRecommendation[];
    verifiedBlocks: BlockRecommendation[];
    unverifiedBlocks: BlockRecommendation[];
    backup: VisitorGarage | null;
    backupMeters: number | null;
    backupHoursNote: string | null;
    backupTitle: string | null;
    emptyReason: string | null;
    rulesUnavailable: boolean;
    partial?: boolean;
    queryKey?: string;
  } | null>(null);
  const [rankRetry, setRankRetry] = useState(0);
  const [rankError, setRankError] = useState<string | null>(null);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>(() => {
    const start = typeof window === "undefined" ? getCity("austin") : getCity(cityFromSearch(window.location.search));
    return { lat: start.center.lat, lng: start.center.lng };
  });
  const [flyTo, setFlyTo] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    mode?: "atLeast" | "exact";
  } | null>(null);
  const [fitRequest, setFitRequest] = useState<{ nonce: number; points: Array<{ lat: number; lng: number }> } | null>(null);
  const [userMovedMap, setUserMovedMap] = useState(false);
  const lastFitKey = useRef("");
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [snapshotState, setSnapshotState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [cacheAge, setCacheAge] = useState<number>(0);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [openViewerWhenReady, setOpenViewerWhenReady] = useState(false);
  const snapshotUrlRef = useRef<string | null>(null);
  snapshotUrlRef.current = snapshotUrl;
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [reports, setReports] = useState<Record<string, CameraReportSummary>>({});
  const [reportSides, setReportSides] = useState<Record<string, Record<string, CameraReportSummary>>>({});
  const [reportSide, setReportSide] = useState("unknown");
  const [historyByCamera, setHistoryByCamera] = useState<Record<string, CameraHistory>>({});
  const [parkAlert, setParkAlert] = useState(false);
  const parkAlertFired = useRef(false);
  const viewVoteLock = useRef(new Set<string>());
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [destination, setDestination] = useState<GeocodePlace | null>(null);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [places, setPlaces] = useState<GeocodePlace[]>([]);
  const [placesQuery, setPlacesQuery] = useState("");
  const [placeSearching, setPlaceSearching] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [recsOpen, setRecsOpen] = useState(false);
  const [walkByOrigin, setWalkByOrigin] = useState<Record<string, WalkLabel>>({});
  const [walkPending, setWalkPending] = useState(false);
  const [parked, setParked] = useState<ParkedSpot | null>(null);
  const [parkDraft, setParkDraft] = useState<Omit<ParkedSpot, "parkedAt" | "durationHours" | "departureTime"> | null>(
    null,
  );
  const [feedbackFor, setFeedbackFor] = useState<ParkedSpot | null>(null);
  const [mapStatus, setMapStatus] = useState<"loading" | "ready" | "error">("loading");
  const [hintDismissed, setHintDismissed] = useState(true);
  const [legendOpen, setLegendOpen] = useState(false);

  const visibleCameras = useMemo(() => {
    if (cityId === "seattle") return cityCameras;
    if (filter === "curb") return cityCameras.filter((camera) => CURB_CAMERA_IDS.includes(camera.id));
    if (filter === "usable") return cityCameras.filter((camera) => USABLE_CAMERA_IDS.includes(camera.id));
    return cityCameras;
  }, [filter, cityId, cityCameras]);

  const selectedCamera = selectedCameraId ? cityCameraById[selectedCameraId] : undefined;
  const mapCameras = useMemo(() => {
    if (!selectedCamera) return visibleCameras;
    if (visibleCameras.some((camera) => camera.id === selectedCamera.id)) return visibleCameras;
    return [...visibleCameras, selectedCamera];
  }, [visibleCameras, selectedCamera]);

  const selectedGarage: SelectedGarage | undefined = useMemo(() => {
    if (!selectedGarageId) return undefined;
    const visitor = visitorGarages.find((garage) => garage.id === selectedGarageId);
    if (visitor) return { kind: "visitor", garage: visitor };
    if (selectedGarageId.startsWith("app-")) {
      const app = GARAGES.find((garage) => `app-${garage.id}` === selectedGarageId);
      if (app) return { kind: "app", garage: app };
    }
    return undefined;
  }, [selectedGarageId, visitorGarages]);

  const mapGarages: MapGarage[] = useMemo(() => {
    const visitor = visitorGarages.map((garage) => ({
      id: garage.id,
      name: garage.name,
      lat: garage.entranceLat,
      lng: garage.entranceLng,
    }));
    if (!showAppGarages || !city.features.appGarages) return visitor;
    return [
      ...visitor,
      ...GARAGES.map((garage) => ({
        id: `app-${garage.id}`,
        name: garage.name,
        lat: garage.lat,
        lng: garage.lng,
      })),
    ];
  }, [showAppGarages, visitorGarages, city.features.appGarages]);

  const anchor = useMemo(() => {
    if (destination) return { lat: destination.lat, lng: destination.lng, name: destination.name };
    if (userLocation) return { lat: userLocation.lat, lng: userLocation.lng, name: "your location" };
    return null;
  }, [destination, userLocation]);

  const searchHits = useMemo(() => {
    const needle = query.trim();
    if (needle.length < 2) return { cameras: [], visitor: [], app: [] };
    const cameras = cityCameras.map((camera) => ({
      camera,
      score: matchSearchScore(needle, [camera.id, camera.name, prettyName(camera.name)]),
      meters: anchor ? haversineMeters(anchor.lat, anchor.lng, camera.lat, camera.lng) : null,
    }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || (a.meters ?? 0) - (b.meters ?? 0))
      .slice(0, 6);
    const visitor = visitorGarages.map((garage) => ({
      garage,
      score: matchSearchScore(needle, [garage.name, garage.addr, garage.entrance]),
      meters: anchor ? haversineMeters(anchor.lat, anchor.lng, garage.entranceLat, garage.entranceLng) : null,
    }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || (a.meters ?? 0) - (b.meters ?? 0))
      .slice(0, 4);
    const app = showAppGarages && city.features.appGarages
      ? GARAGES.map((garage) => ({
          garage,
          score: matchSearchScore(needle, [garage.name, garage.addr]),
          meters: anchor ? haversineMeters(anchor.lat, anchor.lng, garage.lat, garage.lng) : null,
        }))
          .filter((item) => item.score > 0)
          .sort((a, b) => b.score - a.score || (a.meters ?? 0) - (b.meters ?? 0))
          .slice(0, 3)
      : [];
    return { cameras, visitor, app };
  }, [query, anchor, showAppGarages, cityCameras, visitorGarages, city.features.appGarages]);

  const localPlaces = useMemo(() => searchLocalDestinations(query, 6, city.destinations), [query, city.destinations]);
  const remotePlaces = useMemo(() => {
    const needle = query.trim();
    if (needle.length < 2) return [];
    if (placesQuery === needle.toLowerCase()) return places;
    return places.filter((place) => matchSearchScore(needle, [place.name, place.label]) > 0);
  }, [places, placesQuery, query]);
  const extraRemotePlaces = useMemo(
    () => remotePlaces.filter((place) => !localPlaces.some((local) => placesAreDuplicate(local, place))),
    [localPlaces, remotePlaces],
  );
  const mergedPlaces = useMemo(
    () => mergeLocalAndRemotePlaces(localPlaces, remotePlaces),
    [localPlaces, remotePlaces],
  );

  const sortedVisitorGarages = useMemo(() => {
    const origin = anchor ?? mapCenter;
    return [...visitorGarages]
      .map((garage) => ({
        garage,
        meters: haversineMeters(origin.lat, origin.lng, garage.entranceLat, garage.entranceLng),
      }))
      .sort((a, b) => a.meters - b.meters);
  }, [anchor, mapCenter, visitorGarages]);

  const sortedAppGarages = useMemo(() => {
    const origin = anchor ?? mapCenter;
    return [...GARAGES]
      .map((garage) => ({
        garage,
        meters: haversineMeters(origin.lat, origin.lng, garage.lat, garage.lng),
      }))
      .sort((a, b) => a.meters - b.meters);
  }, [anchor, mapCenter]);

  const rankKey = anchor
    ? [
        cityId,
        anchor.lat.toFixed(5),
        anchor.lng.toFixed(5),
        stay.arrivalMode,
        stay.arrivalDay,
        stay.arrivalTime,
        stay.durationHours,
        stay.departureTime ?? "",
        Math.floor(nowTick / 30000),
      ].join("|")
    : "";

  const recommendations = useMemo(() => {
    if (!anchor) return null;
    if (serverRank?.key === rankKey) return serverRank;
    if (!curb?.zones.length) return null;
    if (cityId === "seattle" && (curb.source === "fallback" || curb.partial && !curb.zones.length)) return null;
    return recommendBlocks({
      origin: anchor,
      zones: curb.zones,
      spaces: curb.spaces,
      reports: sideAwareReports(reports, reportSides),
      stay,
      now: new Date(nowTick),
      cameras: city.features.auditedCameras ? undefined : cityCameras,
      garages: visitorGarages,
      unverifiedCurb: !city.features.austinStayRules,
      cityId,
      timezone: city.timezone,
    });
  }, [anchor, curb, reports, reportSides, stay, nowTick, city, cityCameras, visitorGarages, cityId, serverRank, rankKey]);

  const cameraDemand = selectedCamera
    ? demandStatus({
        city: {
          cityId,
          timezone: city.timezone,
          austinStayRules: city.features.austinStayRules,
        },
        now: new Date(nowTick),
        ...nearbyCurbCounts(
          selectedCamera.lat,
          selectedCamera.lng,
          curb?.spaces ?? [],
          curb?.zones ?? [],
          selectedCamera.id,
        ),
      })
    : null;

  const visibleMapGarages = useMemo(() => {
    if (showGarages || !recommendations?.backup) return mapGarages;
    return [
      {
        id: recommendations.backup.id,
        name: recommendations.backup.name,
        lat: recommendations.backup.entranceLat,
        lng: recommendations.backup.entranceLng,
      },
    ];
  }, [showGarages, recommendations?.backup, mapGarages]);

  const recommendedRanks = useMemo(() => {
    const ranks: Record<string, 1 | 2 | 3> = {};
    for (const block of recommendations?.blocks ?? []) ranks[block.camera.id] = block.rank;
    return ranks;
  }, [recommendations]);

  const recsHeading = recommendations
    ? serverRank?.key === rankKey
      ? serverRank.heading
      : recommendationHeading({
          seattleBeta: city.beta,
          verifiedCount: recommendations.verifiedBlocks.length,
          candidateCount: recommendations.blocks.length,
          backupMapped: Boolean(recommendations.backup),
        })
    : null;

  const resultsFitKey = useMemo(() => {
    if (!destination || !recommendations) return "";
    const pins = recommendations.blocks
      .map((block) => `${block.rank}:${block.destLat.toFixed(5)},${block.destLng.toFixed(5)}`)
      .join("|");
    const garage = recommendations.backup
      ? `${recommendations.backup.entranceLat.toFixed(5)},${recommendations.backup.entranceLng.toFixed(5)}`
      : "";
    return `${cityId}|${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}|${stay.durationHours}|${stay.arrivalMode}|${pins}|${garage}`;
  }, [destination, recommendations, cityId, stay.durationHours, stay.arrivalMode]);

  useEffect(() => {
    if (!resultsFitKey || !destination || !recommendations) return;
    if (resultsFitKey === lastFitKey.current) return;
    lastFitKey.current = resultsFitKey;
    if (userMovedMap) return;
    const points = [
      { lat: destination.lat, lng: destination.lng },
      ...recommendations.blocks.map((block) => ({ lat: block.destLat, lng: block.destLng })),
    ];
    if (recommendations.backup) {
      points.push({ lat: recommendations.backup.entranceLat, lng: recommendations.backup.entranceLng });
    }
    setFitRequest((current) => ({ nonce: (current?.nonce ?? 0) + 1, points }));
  }, [resultsFitKey, destination, recommendations, userMovedMap]);

  const nearestSeattleZone = useMemo(() => {
    if (!selectedCamera || city.features.austinStayRules) return null;
    let best: CurbZone | null = null;
    let bestMeters = Number.POSITIVE_INFINITY;
    for (const zone of curb?.zones ?? []) {
      const point = polylineMidpoint(zone.coordinates) ?? zonePoint(zone.coordinates);
      if (!point) continue;
      const meters = haversineMeters(selectedCamera.lat, selectedCamera.lng, point.lat, point.lng);
      if (meters < bestMeters) {
        best = zone;
        bestMeters = meters;
      }
    }
    return bestMeters <= 180 ? best : null;
  }, [selectedCamera, city.features.austinStayRules, curb]);

  const cameraStay = selectedCamera
    ? city.features.austinStayRules
      ? !curb && !curbError
        ? {
            kind: "unknown" as const,
            badge: `${stay.durationHours}h fit unverified — check signs`,
            detail: "Austin curb rules are still loading. Check posted signs.",
            costLabel: null,
            zoneName: null,
          }
        : evaluateStay({
            cameraId: selectedCamera.id,
            lat: selectedCamera.lat,
            lng: selectedCamera.lng,
            zones: curb?.zones ?? [],
            choice: stay,
            now: new Date(nowTick),
            timeZone: city.timezone,
          })
      : evaluateSeattleStay({
          zone: nearestSeattleZone,
          choice: stay,
          now: new Date(nowTick),
          timeZone: city.timezone,
        })
    : null;

  const cameraDest = useMemo(() => {
    if (!selectedCamera) return null;
    if (!city.features.austinStayRules) {
      if (nearestSeattleZone) {
        const mid = polylineMidpoint(nearestSeattleZone.coordinates);
        if (mid) return { lat: mid.lat, lng: mid.lng, blockName: nearestSeattleZone.blockName, kind: "curb" as const };
      }
      return { lat: selectedCamera.lat, lng: selectedCamera.lng, blockName: selectedCamera.name, kind: "intersection" as const };
    }
    return curbDirectionsTarget(
      selectedCamera.id,
      selectedCamera.lat,
      selectedCamera.lng,
      curb?.zones ?? [],
      cameraStay?.zoneName,
    );
  }, [selectedCamera, city.features.austinStayRules, curb, cameraStay?.zoneName, nearestSeattleZone]);

  const walkOriginsKey = useMemo(() => {
    if (!destination) return "";
    const keys: string[] = [];
    const seen = new Set<string>();
    const addOrigin = (lat: number, lng: number) => {
      const key = walkOriginKey(lat, lng);
      if (seen.has(key)) return;
      seen.add(key);
      keys.push(`${lat},${lng}`);
    };
    for (const block of recommendations?.blocks ?? []) addOrigin(block.destLat, block.destLng);
    if (recommendations?.backup) {
      addOrigin(recommendations.backup.entranceLat, recommendations.backup.entranceLng);
    }
    if (cameraDest) addOrigin(cameraDest.lat, cameraDest.lng);
    for (const garage of visitorGarages) addOrigin(garage.entranceLat, garage.entranceLng);
    if (showAppGarages && city.features.appGarages) {
      for (const garage of GARAGES) addOrigin(garage.lat, garage.lng);
    }
    return keys.join(";");
  }, [destination, recommendations, cameraDest, showAppGarages, visitorGarages, city.features.appGarages]);

  const cameraPay = selectedCamera
    ? city.features.parkAtx
      ? curbPayInfo({
          cameraId: selectedCamera.id,
          lat: selectedCamera.lat,
          lng: selectedCamera.lng,
          zones: curb?.zones ?? [],
          choice: stay,
          now: new Date(nowTick),
          stay: cameraStay ?? undefined,
          timeZone: city.timezone,
        })
      : {
          badge: nearestSeattleZone
            ? occupancyFreshness({
                observedAt: nearestSeattleZone.observedAt,
                ratioLabel: nearestSeattleZone.restrictions,
                now: nowTick,
              }).primary
            : "Parking rules unverified",
          rateLabel: null,
          timeLimitNote: nearestSeattleZone ? `Time limit ${nearestSeattleZone.timeLimit}` : "Time limit unverified — check sign",
          paid: false,
          mobilePayId: null,
          parkAtxLabel: "",
        }
    : null;

  const nearbyCurbViews = useMemo(() => {
    if (!selectedCamera) return [];
    const origin = destination ?? selectedCamera;
    const pool = city.features.auditedCameras
      ? cityCameras.filter((camera) => CURB_CAMERA_IDS.includes(camera.id) && camera.id !== selectedCamera.id)
      : cityCameras.filter((camera) => camera.id !== selectedCamera.id);
    return pool
      .map((camera) => ({
        camera,
        meters: haversineMeters(origin.lat, origin.lng, camera.lat, camera.lng),
      }))
      .sort((a, b) => a.meters - b.meters)
      .slice(0, 4);
  }, [selectedCamera, destination, city.features.auditedCameras, cityCameras]);

  const nearbyRules = selectedCamera
    ? curb?.spaces.length
      ? [
          ...new Set(
            curb.spaces
              .filter(
                (space) =>
                  haversineMeters(selectedCamera.lat, selectedCamera.lng, space.lat, space.lng) <=
                  80,
              )
              .map((space) => space.parkingType),
          ),
        ]
      : (FALLBACK_ZONE_TYPES[selectedCamera.id] ?? [])
    : [];

  useEffect(() => {
    setParked(readParkedSpot());
    try {
      setHintDismissed(window.localStorage.getItem("curb-check.first-use-hint") === "1");
    } catch {
      setHintDismissed(false);
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 480px)");
    const desktop = window.matchMedia("(min-width: 900px)");
    const sync = () => setCompactSearch(media.matches);
    const syncLegend = () => setLegendOpen(desktop.matches);
    sync();
    syncLegend();
    media.addEventListener("change", sync);
    desktop.addEventListener("change", syncLegend);
    return () => {
      media.removeEventListener("change", sync);
      desktop.removeEventListener("change", syncLegend);
    };
  }, []);

  useEffect(() => {
    setOwnerMode(applyOwnerModeFromUrl());
    trackPageView();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const needle = query.trim();
    if (needle.length < 2) {
      setPlaces([]);
      setPlacesQuery("");
      setPlaceSearching(false);
      setPlaceError(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setPlaceSearching(true);
      fetch(`/api/geocode?q=${encodeURIComponent(needle)}&city=${cityId}`, { signal: controller.signal })
        .then(async (response) => {
          const payload = (await response.json()) as { results?: GeocodePlace[]; error?: string };
          if (controller.signal.aborted) return;
          setPlaces(payload.results ?? []);
          setPlacesQuery(needle.toLowerCase());
          setPlaceError(payload.error ?? null);
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          if (controller.signal.aborted) return;
          setPlaceError("Place search is unavailable right now.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setPlaceSearching(false);
        });
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, cityId]);

  useEffect(() => {
    if (!locationNotice) return;
    const timer = window.setTimeout(() => setLocationNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [locationNotice]);

  useEffect(() => {
    if (!destination || !walkOriginsKey) {
      setWalkByOrigin({});
      setWalkPending(false);
      return;
    }
    setWalkPending(true);

    const origins = walkOriginsKey.split(";").map((pair) => {
      const [latText, lngText] = pair.split(",");
      return { lat: Number(latText), lng: Number(lngText) };
    });

    if (!origins.length) {
      setWalkByOrigin({});
      return;
    }

    const controller = new AbortController();
    const chunks: Array<Array<{ lat: number; lng: number }>> = [];
    for (let index = 0; index < origins.length; index += MAX_WALK_ORIGINS) {
      chunks.push(origins.slice(index, index + MAX_WALK_ORIGINS));
    }

    Promise.all(
      chunks.map(async (chunk) => {
        const originsParam = chunk.map((origin) => `${origin.lat},${origin.lng}`).join(";");
        const response = await fetch(
          `/api/walk-time?toLat=${destination.lat}&toLng=${destination.lng}&origins=${encodeURIComponent(originsParam)}`,
          { signal: controller.signal },
        );
        const payload = (await response.json()) as {
          results?: Array<{ fromLat: number; fromLng: number; ok: boolean; minutes?: number; distanceMeters?: number }>;
        };
        return payload.results ?? [];
      }),
    )
      .then((groups) => {
        if (controller.signal.aborted) return;
        const next: Record<string, WalkLabel> = {};
        for (const result of groups.flat()) {
          if (!result.ok || result.minutes == null || result.distanceMeters == null) continue;
          next[walkOriginKey(result.fromLat, result.fromLng)] = {
            minutes: result.minutes,
            distanceMeters: result.distanceMeters,
          };
        }
        setWalkByOrigin(next);
        setWalkPending(false);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setWalkByOrigin({});
        setWalkPending(false);
      });

    return () => controller.abort();
  }, [destination, walkOriginsKey]);

  useEffect(() => {
    if (!selectedCameraId) return;
    try {
      const stored = window.sessionStorage.getItem(`curb-check.view-vote:${selectedCameraId}`);
      if (stored === "up" || stored === "down") {
        viewVoteLock.current.add(selectedCameraId);
        setViewVotes((current) => (current[selectedCameraId] ? current : { ...current, [selectedCameraId]: stored }));
      }
    } catch {
      // Session storage is optional.
    }
    setReportSide(curbSideCode(selectedCameraId));
    let cancelled = false;
    fetch(`/api/history?cameraId=${encodeURIComponent(selectedCameraId)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: CameraHistory | null) => {
        if (!cancelled && payload) {
          setHistoryByCamera((current) => ({ ...current, [selectedCameraId]: payload }));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [selectedCameraId]);

  useEffect(() => {
    try {
      setParkAlert(window.localStorage.getItem("curb-check.park-alert") === "1");
    } catch {
      setParkAlert(false);
    }
  }, []);

  useEffect(() => {
    if (!parked || parked.kind !== "camera" || !parkAlert) {
      parkAlertFired.current = false;
      return;
    }
    const minutesLeft = minutesUntilLimit(parkedStayChoice(parked, stay), parked.parkedAt, nowTick);
    if (minutesLeft > 15 || minutesLeft <= 0 || parkAlertFired.current) return;
    parkAlertFired.current = true;
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification("Curb Check", {
        body: `About ${minutesLeft} min left in your planned stay at ${parked.label}. This is not your meter or posted time limit.`,
      });
    }
  }, [parked, parkAlert, nowTick, stay]);

  useEffect(() => {
    let cancelled = false;
    async function loadReports() {
      try {
        const response = await fetch("/api/reports", { cache: "no-store" });
        if (!response.ok) return;
        const payload = (await response.json()) as ReportsPayload;
        if (!cancelled) {
          setReports(payload.cameras ?? {});
          setReportSides(payload.sides ?? {});
        }
      } catch {
        // Keep the last community snapshot if a refresh fails.
      }
    }
    loadReports();
    const timer = window.setInterval(loadReports, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  async function submitReport(cameraId: string, status: ReportStatus, note: string, curbSide = reportSide) {
    const camera = cityCameraById[cameraId];
    setReportBusy(true);
    setReportError(null);
    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cameraId,
          status,
          note,
          curbSide,
          blockLabel: camera ? curbReportLabel(cameraId, camera.name) : "",
          clientId: reportClientId(),
          owner: readOwnerMode(),
        }),
      });
      const payload = (await response.json()) as { camera?: CameraReportSummary; error?: string };
      if (!response.ok || !payload.camera) {
        throw new Error(payload.error || "Could not save that check-in");
      }
      setReports((current) => ({ ...current, [cameraId]: payload.camera as CameraReportSummary }));
      setReportSides((current) => ({
        ...current,
        [cameraId]: { ...(current[cameraId] ?? {}), [curbSide]: payload.camera as CameraReportSummary },
      }));
    } catch (error) {
      setReportError(error instanceof Error ? error.message : "Could not save that check-in");
    } finally {
      setReportBusy(false);
    }
  }

  async function submitViewVote(cameraId: string, vote: "up" | "down") {
    if (viewVoteLock.current.has(cameraId) || viewVotes[cameraId]) return;
    viewVoteLock.current.add(cameraId);
    setViewVotes((current) => ({ ...current, [cameraId]: vote }));
    try {
      window.sessionStorage.setItem(`curb-check.view-vote:${cameraId}`, vote);
    } catch {
      // Session storage is optional.
    }
    try {
      const visitor = (() => {
        try {
          return window.localStorage.getItem("curb-check.visitor-id");
        } catch {
          return null;
        }
      })();
      await fetch("/api/camera-view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cameraId,
          vote,
          visitorId: visitor,
          isTest: window.navigator.webdriver === true,
          owner: readOwnerMode(),
        }),
      });
    } catch {
      // The vote already feels saved in this session.
    }
  }

  async function postOutcome(spot: ParkedSpot, kind: "parked" | "feedback", status: string) {
    try {
      await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          status,
          cameraId: spot.kind === "camera" ? spot.id : undefined,
          garageId: spot.kind === "garage" ? spot.id : undefined,
          curbSide: spot.kind === "camera" ? reportSide || curbSideCode(spot.id) : "",
          blockLabel: spot.label,
          owner: readOwnerMode(),
        }),
      });
    } catch {
      // Aggregate history is best-effort; the parked banner still works locally.
    }
  }

  function beginParked(spot: Omit<ParkedSpot, "parkedAt" | "durationHours" | "departureTime">) {
    setParkDraft(spot);
    setSelectedCameraId(null);
    setSelectedGarageId(null);
    setInspect(null);
    setRecsOpen(false);
    setGarageDrawer(false);
    setFlyTo({ lat: spot.lat, lng: spot.lng, zoom: 17, mode: "atLeast" });
  }

  function confirmParked() {
    if (!parkDraft) return;
    const next: ParkedSpot = {
      ...parkDraft,
      parkedAt: Date.now(),
      durationHours: stay.durationHours,
      departureTime: stay.departureTime,
    };
    setParked(next);
    writeParkedSpot(next);
    setFeedbackFor(next);
    setParkDraft(null);
    void postOutcome(next, "parked", "parked");
  }

  function useGpsForParked() {
    if (!navigator.geolocation) {
      setLocationNotice("Location is unavailable in this browser. Drag or tap the parked pin instead.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setParkDraft((current) =>
          current
            ? { ...current, lat: position.coords.latitude, lng: position.coords.longitude }
            : current,
        );
        setFlyTo({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          zoom: 17,
          mode: "atLeast",
        });
      },
      () => {
        setLocationNotice("Location permission is off. Drag or tap the parked pin instead.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
    );
  }

  function clearParked() {
    setParked(null);
    setFeedbackFor(null);
    writeParkedSpot(null);
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (document.querySelector(".snapshot-viewer")) return;
      setAboutOpen(false);
      setSettingsOpen(false);
      setFiltersOpen(false);
      setLayersOpen(false);
      setGarageDrawer(false);
      setRecsOpen(false);
      setInspect(null);
      setSelectedCameraId(null);
      setSelectedGarageId(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function chooseMapsProvider(provider: MapsProvider) {
    setMapsProvider(provider);
    writeMapsProvider(provider);
  }

  useEffect(() => {
    let cancelled = false;
    setCurb(null);
    fetch(`/api/curb?city=${cityId}`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Curb overlay unavailable");
        return (await response.json()) as CurbPayload;
      })
      .then(async (payload) => {
        if (payload.source !== "fallback") return payload;
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        const retry = await fetch(`/api/curb?city=${cityId}`);
        if (!retry.ok) return payload;
        return (await retry.json()) as CurbPayload;
      })
      .then((payload) => {
        if (!cancelled) {
          setCurb(payload);
          setCurbError(
            payload.source === "fallback"
              ? payload.message ?? "Using fallback curb notes."
              : null,
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCurbError(
            cityId === "seattle"
              ? "SDOT paid-occupancy overlay is unavailable. Camera snapshots can still be checked."
              : "Live curb overlay is unavailable. Camera notes still use the PoC curb summary.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [cityId]);

  useEffect(() => {
    if (!anchor || !rankKey) {
      setServerRank(null);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({
      city: cityId,
      lat: String(anchor.lat),
      lng: String(anchor.lng),
      arrivalMode: stay.arrivalMode,
      arrivalDay: stay.arrivalDay,
      arrivalTime: stay.arrivalTime,
      durationHours: String(stay.durationHours),
    });
    if (stay.departureTime) params.set("departureTime", stay.departureTime);
    setRankError(null);
    fetch(`/api/recommend?${params.toString()}`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Ranking unavailable");
        return (await response.json()) as Omit<NonNullable<typeof serverRank>, "key">;
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setServerRank({ ...payload, key: rankKey });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setServerRank(null);
          setRankError("Curb results did not load. Retry this search.");
        }
      });
    return () => controller.abort();
  }, [anchor, rankKey, cityId, stay, rankRetry]);

  useEffect(() => {
    if (!selectedCameraId) {
      setSnapshotOpen(false);
      setSnapshotUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setSnapshotState("idle");
      return;
    }

    let cancelled = false;
    setSnapshotState("loading");
    const refresh = refreshNonce > 0 ? "&refresh=1" : "";
    fetch(`/api/cameras/${selectedCameraId}/snapshot?n=${refreshNonce}${refresh}`)
      .then(async (response) => {
        if (!response.ok) throw new Error("snapshot failed");
        const blob = await response.blob();
        return {
          blob,
          fetchedAt: response.headers.get("X-Fetched-At"),
          cacheAge: Number(response.headers.get("X-Cache-Age") ?? "0"),
        };
      })
      .then(({ blob, fetchedAt: nextFetchedAt, cacheAge: nextCacheAge }) => {
        if (cancelled) return;
        const objectUrl = URL.createObjectURL(blob);
        setSnapshotUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return objectUrl;
        });
        setFetchedAt(nextFetchedAt);
        setCacheAge(nextCacheAge);
        setSnapshotState("ready");
      })
      .catch(() => {
        if (!cancelled) {
          setSnapshotUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return null;
          });
          setSnapshotState("error");
          setSnapshotOpen(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCameraId, refreshNonce]);

  useEffect(() => {
    if (openViewerWhenReady && snapshotState === "ready" && snapshotUrl) {
      setSnapshotOpen(true);
      setOpenViewerWhenReady(false);
    }
  }, [openViewerWhenReady, snapshotState, snapshotUrl]);

  useEffect(() => {
    return () => {
      if (snapshotUrlRef.current) URL.revokeObjectURL(snapshotUrlRef.current);
    };
  }, []);

  function switchCity(nextCityId: CityId) {
    if (nextCityId === cityId) return;
    const nextCity = getCity(nextCityId);
    setCityId(nextCityId);
    setFilter(nextCity.defaultFilter);
    setShowCurbs(nextCityId === "seattle");
    setShowAppGarages(false);
    setQuery("");
    setPlaces([]);
    setPlacesQuery("");
    setDestination(null);
    setSelectedCameraId(null);
    setSelectedGarageId(null);
    setInspect(null);
    setRecsOpen(false);
    setGarageDrawer(false);
    setParked(null);
    setFeedbackFor(null);
    writeParkedSpot(null);
    setLocationNotice(null);
    setUserLocation(null);
    setWalkByOrigin({});
    setCurb(null);
    setCurbError(null);
    setUserMovedMap(false);
    setFitRequest(null);
    lastFitKey.current = "";
    setMapCenter({ lat: nextCity.center.lat, lng: nextCity.center.lng });
    setFlyTo({ lat: nextCity.center.lat, lng: nextCity.center.lng, zoom: nextCity.zoom, mode: "exact" });
    const nextSearch = cityUrl(nextCityId, window.location.search);
    window.history.replaceState(null, "", `${window.location.pathname}${nextSearch}${window.location.hash}`);
  }

  function openCamera(camera: Camera, expandSnapshot = false) {
    trackCameraOpen(camera.id);
    setSelectedGarageId(null);
    setGarageDrawer(false);
    setRecsOpen(false);
    setInspect(null);
    setSelectedCameraId(camera.id);
    setSnapshotOpen(false);
    setOpenViewerWhenReady(expandSnapshot);
    setRefreshNonce(0);
    setFlyTo({ lat: camera.lat, lng: camera.lng, zoom: 17, mode: "atLeast" });
    setQuery("");
  }

  function openVisitorGarage(garage: VisitorGarage) {
    setSelectedCameraId(null);
    setInspect(null);
    setGarageDrawer(false);
    setRecsOpen(false);
    setShowGarages(true);
    setSelectedGarageId(garage.id);
    setFlyTo({ lat: garage.entranceLat, lng: garage.entranceLng, zoom: 17, mode: "atLeast" });
    setQuery("");
  }

  function openAppGarage(garage: Garage) {
    setSelectedCameraId(null);
    setInspect(null);
    setGarageDrawer(false);
    setRecsOpen(false);
    setShowGarages(true);
    setShowAppGarages(true);
    setSelectedGarageId(`app-${garage.id}`);
    setFlyTo({ lat: garage.lat, lng: garage.lng, zoom: 17, mode: "atLeast" });
    setQuery("");
  }

  function closeSelection() {
    setSelectedCameraId(null);
    setSelectedGarageId(null);
    window.setTimeout(() => {
      const search = document.querySelector<HTMLInputElement>('input[aria-label="Where are you headed? Restaurant, address, camera..."]');
      search?.focus();
    }, 0);
  }

  function returnToBlocks() {
    closeSelection();
    setGarageDrawer(false);
    setInspect(null);
    setSnapshotOpen(false);
    setRecsOpen(true);
    if (!userMovedMap) setFitRequest((current) => (current ? { ...current, nonce: current.nonce + 1 } : current));
  }

  function choosePlace(place: GeocodePlace) {
    trackSearch(place.name || query);
    setDestination(place);
    setQuery("");
    setPlaces([]);
    setPlacesQuery("");
    setInspect(null);
    closeSelection();
    setGarageDrawer(false);
    setRecsOpen(true);
    setUserMovedMap(false);
    setFlyTo({ lat: place.lat, lng: place.lng, zoom: 16, mode: "exact" });
  }

  function pickTopSearchResult() {
    if (query.trim().length < 2) return;
    if (localPlaces[0]) {
      choosePlace(localPlaces[0]);
      return;
    }
    if (searchHits.cameras[0]) {
      trackSearch(query);
      openCamera(searchHits.cameras[0].camera);
      return;
    }
    if (searchHits.visitor[0]) {
      trackSearch(searchHits.visitor[0].garage.name || query);
      openVisitorGarage(searchHits.visitor[0].garage);
      return;
    }
    if (searchHits.app[0]) {
      trackSearch(searchHits.app[0].garage.name || query);
      openAppGarage(searchHits.app[0].garage);
      return;
    }
    if (extraRemotePlaces[0]) choosePlace(extraRemotePlaces[0]);
  }

  function clearDestination() {
    setDestination(null);
    if (!userLocation) setRecsOpen(false);
  }

  function locateMe() {
    if (!navigator.geolocation) {
      setLocationNotice("Location is unavailable in this browser. You can still search a destination.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        setUserLocation(point);
        setLocating(false);
        if (nearCity(point.lat, point.lng, city)) {
          setFlyTo({ lat: point.lat, lng: point.lng, zoom: 16, mode: "exact" });
          closeSelection();
          setRecsOpen(true);
          if (!inCityBox(point.lat, point.lng, city.curbBbox)) {
            setLocationNotice("You're outside the mapped curb area. You can still browse cameras.");
          }
        } else {
          setLocationNotice(`You're outside the ${city.name} area. You can still browse the mapped streets.`);
        }
      },
      () => {
        setLocating(false);
        setLocationNotice("Location permission is off. Search a destination to find nearby parking.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 },
    );
  }

  function distanceLabel(lat: number, lng: number) {
    if (!anchor) return null;
    return `${formatStraightLine(haversineMeters(anchor.lat, anchor.lng, lat, lng))} from ${anchor.name}`;
  }

  function walkOrStraightLine(lat: number, lng: number, fallback: string) {
    if (!destination) return fallback;
    const walk = walkByOrigin[walkOriginKey(lat, lng)];
    if (walk) return formatWalkLabel(walk.minutes, walk.distanceMeters, destination.name);
    if (walkPending) return `Calculating walk… · ${fallback}`;
    return fallback;
  }

  const freshnessLabel = snapshotAgeLabel(fetchedAt, nowTick, cacheAge);
  const detailOpen = Boolean(selectedCamera || selectedGarage);
  const recsVisible = Boolean(recsOpen && anchor && !detailOpen && !garageDrawer && !parkDraft);

  return (
    <>
    <div
      className={`app-shell${detailOpen ? " sheet-open" : ""}${inspect ? " inspect-open" : ""}${
        garageDrawer || recsVisible ? " drawer-open" : ""
      }${parked ? " parked-open" : ""}${parkDraft ? " park-draft-open" : ""}`}
      inert={snapshotOpen || undefined}
    >
      <ParkingMap
        cameras={mapCameras}
        initialCenter={city.center}
        initialZoom={city.zoom}
        garages={visibleMapGarages}
        showGarages={showGarages || Boolean(recommendations?.backup)}
        showCurbs={showCurbs}
        zones={curb?.zones ?? []}
        spaces={curb?.spaces ?? []}
        selectedCameraId={selectedCameraId}
        selectedGarageId={selectedGarageId}
        reports={sideAwareReports(reports, reportSides)}
        mapStyle={mapStyle}
        flyTo={flyTo}
        fitRequest={fitRequest}
        resultsOpen={recsVisible || detailOpen}
        onUserPan={() => setUserMovedMap(true)}
        destination={destination}
        userLocation={userLocation}
        parkedPin={parkDraft ?? (parked ? { lat: parked.lat, lng: parked.lng } : null)}
        adjustingParked={Boolean(parkDraft)}
        onParkedPinChange={(lat, lng) =>
          setParkDraft((current) => (current ? { ...current, lat, lng } : current))
        }
        locating={locating}
        sheetOpen={detailOpen}
        layersOpen={layersOpen}
        recommendedRanks={recommendedRanks}
        recommendedPins={(recommendations?.blocks ?? []).map((block) => ({
          rank: block.rank,
          lat: block.destLat,
          lng: block.destLng,
          cameraId: block.camera.id,
          label: block.blockLabel,
        }))}
        clusterCameras={cityId === "seattle"}
        onMapStatus={setMapStatus}
        onMyLocation={locateMe}
        onOpenLayers={() => {
          setLayersOpen((value) => !value);
          setFiltersOpen(false);
        }}
        onSelectCamera={(id) => {
          const camera = cityCameraById[id];
          if (camera) openCamera(camera);
        }}
        onSelectGarage={(id) => {
          const visitor = visitorGarages.find((item) => item.id === id);
          if (visitor) {
            openVisitorGarage(visitor);
            return;
          }
          const app = GARAGES.find((item) => `app-${item.id}` === id);
          if (app) openAppGarage(app);
        }}
        onSelectZone={(zone) => {
          if (window.matchMedia("(max-width: 899px)").matches) {
            setSelectedCameraId(null);
            setSelectedGarageId(null);
            setSnapshotOpen(false);
          }
          setInspect({ kind: "zone", zone });
        }}
        onSelectSpace={(space) => {
          if (window.matchMedia("(max-width: 899px)").matches) {
            setSelectedCameraId(null);
            setSelectedGarageId(null);
            setSnapshotOpen(false);
          }
          const zone = nearestZoneForSpace(space, curb?.zones ?? []);
          setInspect({
            kind: "zone",
            space,
            zone: zone ?? {
              id: space.id,
              blockName: `Parking space ${space.id}`,
              parkingType: space.parkingType,
              hours: "Hours are listed on the parent curb zone when mapped.",
              timeLimit: "See nearby zone",
              spaces: "1",
              restrictions: space.parkingType,
              description: "",
              mobilePayId: "",
              category: space.category,
              coordinates: [],
            },
          });
        }}
        onCenterChange={setMapCenter}
      />

      {mapStatus !== "ready" ? (
        <div className={`map-status${mapStatus === "error" ? " error" : ""}`} role="status">
          {mapStatus === "error"
            ? "Basemap tiles failed to load. Search and the results list still work."
            : "Loading map tiles…"}
        </div>
      ) : null}
      {userMovedMap && recommendations?.blocks.length ? (
        <button
          className="fit-results-btn"
          type="button"
          onClick={() => {
            if (!destination || !recommendations) return;
            const points = [
              { lat: destination.lat, lng: destination.lng },
              ...recommendations.blocks.map((block) => ({ lat: block.destLat, lng: block.destLng })),
            ];
            if (recommendations.backup) {
              points.push({ lat: recommendations.backup.entranceLat, lng: recommendations.backup.entranceLng });
            }
            setUserMovedMap(false);
            setFitRequest((current) => ({ nonce: (current?.nonce ?? 0) + 1, points }));
          }}
        >
          Show all options
        </button>
      ) : null}

      {!hintDismissed && !destination ? (
        <div className="first-use-hint" role="note">
          <p>Find smarter street parking. Search a destination, check street cameras, and compare nearby parking options.</p>
          <p className="hint-safety">Use Curb Check before driving or when safely parked.</p>
          <button
            type="button"
            onClick={() => {
              setHintDismissed(true);
              try {
                window.localStorage.setItem("curb-check.first-use-hint", "1");
              } catch {
                // Storage is optional.
              }
            }}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <aside
        className={`map-legend${legendOpen ? " open" : ""}`}
        aria-label="Map legend"
      >
        <button
          className="legend-toggle"
          type="button"
          aria-expanded={legendOpen}
          onClick={() => setLegendOpen((value) => !value)}
        >
          {legendOpen ? "Hide legend" : "Legend"}
        </button>
        {legendOpen ? (
          <div className="legend-body">
            {city.features.auditedCameras ? (
              <>
                <div className="legend-row"><span className="pin usable legend-pin" aria-hidden="true" /> Usable curb view</div>
                <div className="legend-row"><span className="pin partial legend-pin" aria-hidden="true" /> Partial curb view</div>
                <div className="legend-row"><span className="pin other legend-pin" aria-hidden="true" /> Other camera</div>
              </>
            ) : (
              <div className="legend-row"><span className="pin unverified legend-pin" aria-hidden="true" /> SDOT camera · not street-verified</div>
            )}
            <div className="legend-row"><span className="pin ranked legend-pin" aria-hidden="true">1</span> Ranked recommendation</div>
            <div className="legend-row"><span className="pin dest legend-pin" aria-hidden="true" /> Destination</div>
            <div className="legend-row"><span className="pin garage legend-pin" aria-hidden="true" /> Public garage</div>
            {showCurbs ? <div className="legend-row"><span className="legend-line" aria-hidden="true" /> Mapped curb zone</div> : null}
            <p className="legend-note">{cameraVisibilityNote()} Directions use the mapped curb when that geometry is known. Check signs and the snapshot.</p>
          </div>
        ) : null}
      </aside>

      {curbError ? (
        <div className="data-status" role="status">
          {curbError}
        </div>
      ) : city.beta && curb ? (
        (() => {
          const health = occupancySourceHealth(
            newestObservedAt((curb.zones ?? []).map((zone) => zone.observedAt)),
            nowTick,
          );
          return health.degraded && health.message ? (
            <div className="data-status" role="status">
              {health.message}
            </div>
          ) : null;
        })()
      ) : null}

      <div className={`top-chrome${query.trim().length >= 2 ? " searching" : ""}`}>
        <div className="map-topbar">
          <div className="brand-mark" aria-hidden="true">C</div>
          <label className="city-switch">
            <span className="sr-only">City</span>
            <select
              value={cityId}
              aria-label={city.beta ? "City, Seattle Beta" : "City"}
              onChange={(event) => switchCity(event.target.value === "seattle" ? "seattle" : "austin")}
            >
              {CITY_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            {city.beta ? <span className="beta-badge">Beta</span> : null}
          </label>
          <label className="search-card">
            <span className="sr-only">Curb Check</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                pickTopSearchResult();
              }}
              placeholder={compactSearch ? "Search" : "Where are you headed?"}
              aria-label="Where are you headed? Restaurant, address, camera..."
            />
          </label>
          <button
            className={`filters-btn${filtersOpen ? " active" : ""}`}
            type="button"
            onClick={() => {
              setFiltersOpen((value) => !value);
              setLayersOpen(false);
            }}
            aria-expanded={filtersOpen}
            aria-label={`Filters, ${stayFilterLabel(stay)}`}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
            <span>{stayFilterLabel(stay)}</span>
          </button>
          <button
            className="icon-btn info-btn"
            type="button"
            onClick={() => {
              setSettingsOpen(true);
              setAboutOpen(true);
              setFiltersOpen(false);
              setLayersOpen(false);
            }}
            aria-label="Settings and about"
          >
            i
          </button>
          <button
            className="feedback-btn"
            type="button"
            onClick={() => {
              setFeedbackCamera(
                selectedCamera
                  ? { id: selectedCamera.id, name: prettyName(selectedCamera.name) }
                  : null,
              );
              setFeedbackOpen(true);
              setFiltersOpen(false);
              setLayersOpen(false);
              setSettingsOpen(false);
              setAboutOpen(false);
            }}
          >
            Feedback
          </button>
        </div>
        {query.trim().length >= 2 ? (
          <div className="search-results">
            {localPlaces.length ? <div className="search-group">Places</div> : null}
            {localPlaces.map((place) => (
              <button key={`p-${place.id}`} type="button" onClick={() => choosePlace(place)}>
                {place.name}
                <small>{place.label}</small>
              </button>
            ))}
            {searchHits.cameras.length ? <div className="search-group">Cameras</div> : null}
            {searchHits.cameras.map(({ camera, meters }) => (
              <button
                key={`c-${camera.id}`}
                type="button"
                onClick={() => {
                  trackSearch(query);
                  openCamera(camera);
                }}
              >
                {prettyName(camera.name)}
                <small>
                  Camera {camera.id} · {city.features.auditedCameras ? ratingOf(camera.id) : "Not street-verified"}
                  {meters != null && anchor ? ` · ${straightLineLabel(meters)} from ${anchor.name}` : ""}
                </small>
              </button>
            ))}
            {searchHits.visitor.length ? <div className="search-group">Public visitor garages</div> : null}
            {searchHits.visitor.map(({ garage, meters }) => (
              <button
                key={`v-${garage.id}`}
                type="button"
                onClick={() => {
                  trackSearch(garage.name || query);
                  openVisitorGarage(garage);
                }}
              >
                {garage.name}
                <small>
                  {garage.addr}
                  {meters != null && anchor ? ` · ${straightLineLabel(meters)} from ${anchor.name}` : ""}
                </small>
              </button>
            ))}
            {searchHits.app.length ? <div className="search-group">Worker monthly pass garages</div> : null}
            {searchHits.app.map(({ garage, meters }) => (
              <button
                key={`a-${garage.id}`}
                type="button"
                onClick={() => {
                  trackSearch(garage.name || query);
                  openAppGarage(garage);
                }}
              >
                {garage.name}
                <small>
                  {garage.addr}
                  {meters != null && anchor ? ` · ${straightLineLabel(meters)} from ${anchor.name}` : ""}
                </small>
              </button>
            ))}
            {extraRemotePlaces.length ? (
              <div className="search-group">{localPlaces.length ? "More places" : "Places"}</div>
            ) : null}
            {extraRemotePlaces.map((place) => (
              <button key={`p-${place.id}`} type="button" onClick={() => choosePlace(place)}>
                {place.name}
                <small>{place.label}</small>
              </button>
            ))}
            {placeSearching ? <div className="search-status">Looking up more {city.name} places…</div> : null}
            {placeError && !mergedPlaces.length ? <div className="search-status">{placeError}</div> : null}
            {!placeSearching &&
            !mergedPlaces.length &&
            !searchHits.cameras.length &&
            !searchHits.visitor.length &&
            !searchHits.app.length &&
            !placeError ? (
              <div className="search-status">No {city.name} places, cameras, or garages matched.</div>
            ) : null}
          </div>
        ) : null}
        {destination ? (
          <div className="destination-chip">
            <span>Near {destination.name}</span>
            <div className="destination-chip-actions">
              {anchor && !recsVisible ? (
                <button className="show-blocks" type="button" onClick={returnToBlocks}>
                  Show blocks
                </button>
              ) : null}
              <button type="button" onClick={clearDestination}>
                Clear
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {filtersOpen ? (
        <div className="filters-layer" onClick={() => setFiltersOpen(false)}>
          <div
            className="filters-sheet"
            role="dialog"
            aria-label="Filters"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="filters-head">
              <div>
                <h2>Filters</h2>
              </div>
              <button className="close-btn" type="button" onClick={() => setFiltersOpen(false)} aria-label="Close filters">
                ×
              </button>
            </div>

            <div className="filters-body">
            <section className="filters-section">
              <h3>When & how long</h3>
              <div className="stay-row" aria-label="Arrival time and stay duration">
                <button
                  className={`stay-chip${stay.arrivalMode === "now" ? " active" : ""}`}
                  type="button"
                  onClick={() => setStay((current) => ({ ...current, arrivalMode: "now" }))}
                >
                  Now
                </button>
                <label className="stay-time">
                  <span>Day</span>
                  <select
                    value={stay.arrivalDay}
                    onChange={(event) =>
                      setStay((current) => ({
                        ...current,
                        arrivalMode: "picked",
                        arrivalDay: event.target.value as ArrivalDay,
                      }))
                    }
                  >
                    {ARRIVAL_DAYS.map((day) => (
                      <option key={day.id} value={day.id}>
                        {day.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="stay-time">
                  <span>Arrive</span>
                  <input
                    type="time"
                    value={stay.arrivalTime}
                    onChange={(event) =>
                      setStay((current) => ({
                        ...current,
                        arrivalMode: "picked",
                        arrivalTime: event.target.value || current.arrivalTime,
                      }))
                    }
                  />
                </label>
              </div>
              <div className="segmented" role="group" aria-label="Stay length">
                {([1, 2, 3, 4, 6] as StayHours[]).map((hours) => (
                  <button
                    key={hours}
                    className={`stay-chip${stay.durationHours === hours && !stay.departureTime ? " active" : ""}`}
                    type="button"
                    onClick={() =>
                      setStay((current) => ({
                        ...current,
                        durationHours: hours,
                        departureTime: null,
                      }))
                    }
                  >
                    {hours}h
                  </button>
                ))}
              </div>
              <label className="stay-time depart-field">
                <span>Depart</span>
                <input
                  type="time"
                  value={stay.departureTime ?? ""}
                  onChange={(event) =>
                    setStay((current) => ({
                      ...current,
                      departureTime: event.target.value || null,
                    }))
                  }
                />
              </label>
              <p className="stay-note">
                {city.features.parkAtx
                  ? "Stay length is your planned visit, not a posted curb time limit or Park ATX meter expiration."
                  : "Stay length is your planned visit, not a posted curb time limit. Seattle curb rules are not street-verified."}
              </p>
            </section>

            <section className="filters-section">
              <h3>Map pins</h3>
              <div className="segmented" role="tablist" aria-label="Camera filters">
                {filters.map((item) => (
                  <button
                    key={item.id}
                    className={`pill${filter === item.id ? " active" : ""}`}
                    type="button"
                    onClick={() => setFilter(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <label className="toggle-row">
                <span>Curb rules overlay</span>
                <input
                  type="checkbox"
                  checked={showCurbs}
                  onChange={() => setShowCurbs((value) => !value)}
                />
              </label>
              <label className="toggle-row">
                <span>Public garages</span>
                <input
                  type="checkbox"
                  checked={showGarages}
                  onChange={() => setShowGarages((value) => !value)}
                />
              </label>
            </section>

            <section className="filters-section">
              <h3>Map style</h3>
              <div className="segmented" role="radiogroup" aria-label="Map style">
                {MAP_STYLE_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    className={`map-mode-btn${mapStyle === option.id ? " active" : ""}`}
                    type="button"
                    role="radio"
                    aria-checked={mapStyle === option.id}
                    onClick={() => {
                      setMapStyle(option.id);
                      writeMapStyle(option.id);
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </section>
            </div>

            <button className="filters-done" type="button" onClick={() => setFiltersOpen(false)}>
              Apply / Done
            </button>
          </div>
        </div>
      ) : null}

      {layersOpen ? (
        <div className="layers-pop" role="dialog" aria-label="Map layers">
          <div className="segmented" role="radiogroup" aria-label="Map style">
            {MAP_STYLE_OPTIONS.map((option) => (
              <button
                key={option.id}
                className={`map-mode-btn${mapStyle === option.id ? " active" : ""}`}
                type="button"
                role="radio"
                aria-checked={mapStyle === option.id}
                onClick={() => {
                  setMapStyle(option.id);
                  writeMapStyle(option.id);
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
          <label className="toggle-row">
            <span>Curb rules</span>
            <input type="checkbox" checked={showCurbs} onChange={() => setShowCurbs((value) => !value)} />
          </label>
          <label className="toggle-row">
            <span>Garages</span>
            <input type="checkbox" checked={showGarages} onChange={() => setShowGarages((value) => !value)} />
          </label>
          <button
            className="layers-garage"
            type="button"
            onClick={() => {
              setShowGarages(true);
              setGarageDrawer(true);
              setLayersOpen(false);
              setRecsOpen(false);
              setInspect(null);
              closeSelection();
            }}
          >
            Garage fallback
          </button>
          <div className="layers-legend">
            {city.features.auditedCameras ? (
              <>
                <div className="legend-row"><span className="swatch" style={{ background: "var(--usable)" }} /> Usable curb view</div>
                <div className="legend-row"><span className="swatch" style={{ background: "var(--partial)" }} /> Partial curb view</div>
                {filter === "all" ? (
                  <div className="legend-row"><span className="swatch muted" /> Other cameras</div>
                ) : null}
              </>
            ) : (
              <div className="legend-row"><span className="swatch muted" /> SDOT street camera · not street-verified</div>
            )}
            {showCurbs
              ? (Object.keys(CURB_LABELS) as Array<keyof typeof CURB_LABELS>).map((key) => (
                  <div className="legend-row" key={key}>
                    <span className="swatch" style={{ background: CURB_COLORS[key] }} /> {CURB_LABELS[key]}
                  </div>
                ))
              : null}
            {showGarages ? (
              <div className="legend-row"><span className="swatch" style={{ background: "var(--garage)", borderRadius: 3 }} /> Public visitor garage</div>
            ) : null}
          </div>
        </div>
      ) : null}

      {inspect ? (
        <div className="inspect-card">
          <div className="sheet-head">
            <div>
              <h3>{inspect.zone.parkingType}</h3>
            </div>
            <button className="close-btn" type="button" onClick={() => setInspect(null)} aria-label="Close curb details">
              ×
            </button>
          </div>
          <p className="meta">{city.beta ? seattleSegmentTitle(inspect.zone.blockName) : inspect.zone.blockName}</p>
          {inspect.space ? <p className="meta">Parking space {inspect.space.id}</p> : null}
          <p>Hours: {inspect.zone.hours}</p>
          <p>Time limit: {inspect.zone.timeLimit}</p>
          <p>Mapped spaces: {inspect.zone.spaces}</p>
          <p>Restrictions: {inspect.zone.restrictions}</p>
          {inspect.zone.mobilePayId ? <p>Mobile pay ID: {inspect.zone.mobilePayId}</p> : null}
          {inspect.zone.description ? <p>{inspect.zone.description}</p> : null}
          {city.beta && !isSeattleParkingHoliday(new Date(nowTick), city.timezone) ? (
            <p>{seattlePaymentNote({ feeExempt: false, zoneKnown: Boolean(inspect.zone.blockName) })}</p>
          ) : null}
          {inspect.zone.category === "metered" &&
          (!inspect.space || inspect.space.category === "metered") ? (
            <ActionRow
              lat={
                inspect.space
                  ? inspect.space.lat
                  : polylineMidpoint(inspect.zone.coordinates)?.lat ??
                    zonePoint(inspect.zone.coordinates)?.lat
              }
              lng={
                inspect.space
                  ? inspect.space.lng
                  : polylineMidpoint(inspect.zone.coordinates)?.lng ??
                    zonePoint(inspect.zone.coordinates)?.lng
              }
              label={inspect.zone.blockName}
              mapsProvider={mapsProvider}
              parkAtxHref={parkAtxHref}
              showParkAtx={city.features.parkAtx}
            />
          ) : null}
          <p className="attribution">{city.attribution}</p>
        </div>
      ) : null}

      {selectedCamera && cameraDemand && cameraStay && cameraDest && cameraPay ? (
        <>
          <aside className="sheet" aria-label="Camera details">
            <div className="sheet-handle" />
            <CameraDetails
              camera={selectedCamera}
              demand={cameraDemand}
              stay={cameraStay}
              pay={cameraPay}
              occupancyNote={
                city.beta && nearestSeattleZone
                  ? occupancyFreshness({
                      observedAt: nearestSeattleZone.observedAt,
                      ratioLabel: nearestSeattleZone.restrictions,
                      now: nowTick,
                    }).secondary
                  : null
              }
              destLat={cameraDest.lat}
              destLng={cameraDest.lng}
              destBlockName={cameraDest.blockName}
              destKind={cameraDest.kind}
              nearbyRules={nearbyRules}
              snapshotUrl={snapshotUrl}
              snapshotState={snapshotState}
              freshnessLabel={freshnessLabel}
              fetchedAt={fetchedAt}
              onRefresh={() => setRefreshNonce((value) => value + 1)}
              onExpandSnapshot={() => setSnapshotOpen(true)}
              onClose={closeSelection}
              onBackToBlocks={anchor ? returnToBlocks : undefined}
              mapsProvider={mapsProvider}
              parkAtxHref={parkAtxHref}
              report={reportForSide(selectedCamera.id, reportSide, reports, reportSides)}
              reportSide={reportSide}
              onReportSide={setReportSide}
              history={historyByCamera[selectedCamera.id] ?? null}
              reportBusy={reportBusy}
              reportError={reportError}
              nowTick={nowTick}
              onReport={submitReport}
              distanceLabel={
                destination
                  ? walkOrStraightLine(
                      cameraDest.lat,
                      cameraDest.lng,
                      distanceLabel(selectedCamera.lat, selectedCamera.lng) ?? "",
                    )
                  : distanceLabel(selectedCamera.lat, selectedCamera.lng)
              }
              nearbyCurbViews={nearbyCurbViews}
              nearbyFromDestination={Boolean(destination)}
              onSelectNearby={(camera) => openCamera(camera)}
              onParked={() =>
                beginParked({
                  kind: "camera",
                  id: selectedCamera.id,
                  label: blockDescription(selectedCamera.id, selectedCamera.name),
                  lat: cameraDest.lat,
                  lng: cameraDest.lng,
                })
              }
              viewVote={viewVotes[selectedCamera.id] ?? null}
              onViewVote={(vote) => submitViewVote(selectedCamera.id, vote)}
              onAddNote={() => {
                setFeedbackCamera({ id: selectedCamera.id, name: prettyName(selectedCamera.name) });
                setFeedbackOpen(true);
              }}
            />
          </aside>
          <aside className="side-panel" aria-label="Camera details">
            <CameraDetails
              camera={selectedCamera}
              demand={cameraDemand}
              stay={cameraStay}
              pay={cameraPay}
              occupancyNote={
                city.beta && nearestSeattleZone
                  ? occupancyFreshness({
                      observedAt: nearestSeattleZone.observedAt,
                      ratioLabel: nearestSeattleZone.restrictions,
                      now: nowTick,
                    }).secondary
                  : null
              }
              destLat={cameraDest.lat}
              destLng={cameraDest.lng}
              destBlockName={cameraDest.blockName}
              destKind={cameraDest.kind}
              nearbyRules={nearbyRules}
              snapshotUrl={snapshotUrl}
              snapshotState={snapshotState}
              freshnessLabel={freshnessLabel}
              fetchedAt={fetchedAt}
              onRefresh={() => setRefreshNonce((value) => value + 1)}
              onExpandSnapshot={() => setSnapshotOpen(true)}
              onClose={closeSelection}
              onBackToBlocks={anchor ? returnToBlocks : undefined}
              mapsProvider={mapsProvider}
              parkAtxHref={parkAtxHref}
              report={reportForSide(selectedCamera.id, reportSide, reports, reportSides)}
              reportSide={reportSide}
              onReportSide={setReportSide}
              history={historyByCamera[selectedCamera.id] ?? null}
              reportBusy={reportBusy}
              reportError={reportError}
              nowTick={nowTick}
              onReport={submitReport}
              distanceLabel={
                destination
                  ? walkOrStraightLine(
                      cameraDest.lat,
                      cameraDest.lng,
                      distanceLabel(selectedCamera.lat, selectedCamera.lng) ?? "",
                    )
                  : distanceLabel(selectedCamera.lat, selectedCamera.lng)
              }
              nearbyCurbViews={nearbyCurbViews}
              nearbyFromDestination={Boolean(destination)}
              onSelectNearby={(camera) => openCamera(camera)}
              onParked={() =>
                beginParked({
                  kind: "camera",
                  id: selectedCamera.id,
                  label: blockDescription(selectedCamera.id, selectedCamera.name),
                  lat: cameraDest.lat,
                  lng: cameraDest.lng,
                })
              }
              viewVote={viewVotes[selectedCamera.id] ?? null}
              onViewVote={(vote) => submitViewVote(selectedCamera.id, vote)}
              onAddNote={() => {
                setFeedbackCamera({ id: selectedCamera.id, name: prettyName(selectedCamera.name) });
                setFeedbackOpen(true);
              }}
            />
          </aside>
        </>
      ) : null}

      {selectedGarage ? (
        <>
          <aside className="sheet" aria-label="Garage details">
            <div className="sheet-handle" />
            <GarageDetails
              selected={selectedGarage}
              onClose={closeSelection}
              onBackToBlocks={anchor ? returnToBlocks : undefined}
              mapsProvider={mapsProvider}
              stay={stay}
              nowTick={nowTick}
              onParked={() =>
                beginParked({
                  kind: "garage",
                  id: selectedGarage.kind === "visitor" ? selectedGarage.garage.id : `app-${selectedGarage.garage.id}`,
                  label: selectedGarage.garage.name,
                  lat:
                    selectedGarage.kind === "visitor"
                      ? selectedGarage.garage.entranceLat
                      : selectedGarage.garage.lat,
                  lng:
                    selectedGarage.kind === "visitor"
                      ? selectedGarage.garage.entranceLng
                      : selectedGarage.garage.lng,
                  directionsQuery:
                    selectedGarage.kind === "visitor" ? selectedGarage.garage.directionsQuery : undefined,
                })
              }
            />
          </aside>
          <aside className="side-panel" aria-label="Garage details">
            <GarageDetails
              selected={selectedGarage}
              onClose={closeSelection}
              onBackToBlocks={anchor ? returnToBlocks : undefined}
              mapsProvider={mapsProvider}
              stay={stay}
              nowTick={nowTick}
              onParked={() =>
                beginParked({
                  kind: "garage",
                  id: selectedGarage.kind === "visitor" ? selectedGarage.garage.id : `app-${selectedGarage.garage.id}`,
                  label: selectedGarage.garage.name,
                  lat:
                    selectedGarage.kind === "visitor"
                      ? selectedGarage.garage.entranceLat
                      : selectedGarage.garage.lat,
                  lng:
                    selectedGarage.kind === "visitor"
                      ? selectedGarage.garage.entranceLng
                      : selectedGarage.garage.lng,
                  directionsQuery:
                    selectedGarage.kind === "visitor" ? selectedGarage.garage.directionsQuery : undefined,
                })
              }
            />
          </aside>
        </>
      ) : null}

      {recsVisible && anchor ? (
        <section className="drawer recs-sheet" aria-label={recsHeading?.title ?? "Nearby parking recommendations"}>
          <div className="sheet-handle" />
          <div className="drawer-body">
            <div className="drawer-head">
              <div>
                <h2>{recsHeading?.title ?? "Nearby parking"}</h2>
                {recommendations &&
                !city.beta &&
                recommendations.verifiedBlocks.length === 0 &&
                recommendations.blocks.length > 0 ? null : (
                  <p className="meta">Near {anchor.name}. Ranked for your arrival and stay.</p>
                )}
                {recsHeading?.note ? <p className="disclaimer">{recsHeading.note}</p> : null}
              </div>
              <button className="close-btn" type="button" onClick={() => setRecsOpen(false)} aria-label="Close recommendations">
                ×
              </button>
            </div>
            {recommendations &&
            !city.beta &&
            recommendations.verifiedBlocks.length === 0 &&
            (recommendations.blocks.length > 0 || serverRank?.rulesUnavailable) ? null : (
              <p className="event-note">{EVENT_NOTE}</p>
            )}
            <div className="sr-only" aria-live="polite">
              {!recommendations && !rankError ? "Loading curb results." : ""}
              {rankError ?? ""}
              {serverRank?.rulesUnavailable ? "Curb map unavailable." : ""}
            </div>
            {!recommendations && !rankError ? (
              <p className="disclaimer" role="status">Loading curb rules and occupancy…</p>
            ) : null}
            {!recommendations && sortedVisitorGarages[0] ? (
              <article className="rec-card backup promoted">
                <div className="rank-label">Backup garage</div>
                <h3>{sortedVisitorGarages[0].garage.name}</h3>
                <p className="meta">{sortedVisitorGarages[0].garage.hours}</p>
                <p className="meta">Published hours only. Space is not guaranteed.</p>
              </article>
            ) : null}
            {rankError ? (
              <p className="disclaimer" role="alert">
                {rankError}{" "}
                <button className="secondary-btn" type="button" onClick={() => setRankRetry((value) => value + 1)}>
                  Retry
                </button>
              </p>
            ) : null}
            {serverRank?.key === rankKey && serverRank.rulesUnavailable ? (
              <p className="disclaimer" role="status">
                {serverRank.emptyReason}{" "}
                <button className="secondary-btn" type="button" onClick={() => setRankRetry((value) => value + 1)}>
                  Retry
                </button>
              </p>
            ) : null}
            {recommendations?.emptyReason && recommendations.emptyReason !== recsHeading?.note ? (
              <p className="disclaimer">{recommendations.emptyReason}</p>
            ) : null}
            {recommendations?.backup &&
            (serverRank?.rulesUnavailable ||
              (recommendations.verifiedBlocks.length === 0 && recommendations.blocks.length > 0) ||
              garageAlternativeIsStronger({
              streetMeters: recommendations.blocks.map((block) => block.meters),
              streetVerified: recommendations.blocks.map((block) => block.verifiedFit),
              garageMeters: recommendations.backupMeters,
              garageCoversVisit: garageVisitFit(
                recommendations.backup,
                arrivalDate(stay, new Date(nowTick), city.timezone),
                new Date(arrivalDate(stay, new Date(nowTick), city.timezone).getTime() + stayDurationMinutes(stay, new Date(nowTick), city.timezone) * 60000),
                city.timezone,
              ).coversVisit,
            })) ? (
              <article className="rec-card backup promoted">
                <div className="rank-label">
                  {recommendations.verifiedBlocks.length === 0 ? "Backup garage" : "Closer garage alternative"}
                </div>
                <h3>{recommendations.backup.name}</h3>
                <p className="meta">
                  {walkOrStraightLine(
                    recommendations.backup.entranceLat,
                    recommendations.backup.entranceLng,
                    recommendations.backupMeters != null ? straightLineLabel(recommendations.backupMeters) : "",
                  )}
                  {" · "}
                  {garageStayEstimate(recommendations.backup, stay, new Date(nowTick), city.timezone).label}
                </p>
                <p className="meta">Published hours cover this visit. Space is not guaranteed.</p>
                <div className="rec-actions">
                  <a
                    className="directions"
                    href={drivingDirectionsUrl(
                      mapsProvider,
                      recommendations.backup.entranceLat,
                      recommendations.backup.entranceLng,
                      recommendations.backup.name,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Directions
                  </a>
                  <button className="secondary-btn" type="button" onClick={() => openVisitorGarage(recommendations.backup as VisitorGarage)}>
                    Garage details
                  </button>
                </div>
              </article>
            ) : null}
            {(recommendations?.blocks ?? []).map((block) => {
              const pay = city.features.parkAtx
                ? curbPayInfo({
                    cameraId: block.camera.id,
                    lat: block.camera.lat,
                    lng: block.camera.lng,
                    zones: curb?.zones ?? [],
                    choice: stay,
                    now: new Date(nowTick),
                    stay: block.stay,
                    timeZone: city.timezone,
                  })
                : null;
              const district = city.features.auditedCameras
                ? districtLabel(block.camera.id)
                : city.beta
                  ? "Seattle Beta"
                  : city.name;
              return (
              <article
                className={`rec-card${block.verifiedFit ? "" : " unverified"}`}
                key={block.camera.id}
                onClick={() => setFlyTo({ lat: block.destLat, lng: block.destLng, zoom: 17, mode: "atLeast" })}
              >
                <div className="rank-label">{block.rankLabel}</div>
                <h3>{block.blockLabel}</h3>
                <p className="meta">
                  {walkOrStraightLine(block.destLat, block.destLng, straightLineLabel(block.meters))}
                </p>
                <p className="meta">
                  {block.cameraNote ?? `Camera: ${prettyName(block.camera.name)}`} · {district}
                </p>
                {directionsFallbackNote(block.destKind) ? <p className="meta">{directionsFallbackNote(block.destKind)}</p> : null}
                {block.rankReason ? <p className="meta">{block.rankReason}</p> : null}
                <div className="decision-row">
                  <span className={`evidence-chip stay-${block.stay.kind}`}>{block.stay.badge}</span>
                  <span className={`evidence-chip demand-${block.demand}`}>Demand: {block.demand}</span>
                  {block.stay.costLabel ? <span className="evidence-chip">{block.stay.costLabel}</span> : null}
                  {pay && !block.stay.costLabel ? (
                    <span className={`evidence-chip${pay.badge.startsWith("Restricted") ? " conflict" : ""}`}>{pay.badge}</span>
                  ) : null}
                </div>
                <p className="meta compact-meta">
                  Camera: {block.visibility}
                  {block.report ? ` · ${formatCheckInLine(block.report, nowTick, formatAge)}` : " · No check-in in 20 min"}
                  {block.occupancy
                    ? ` · ${occupancyFreshness({
                        observedAt: block.occupancy.observedAt,
                        ratioLabel: block.occupancy.ratioLabel,
                        now: nowTick,
                      }).primary}`
                    : city.beta
                      ? " · No recent occupancy observation"
                      : ""}
                </p>
                {block.occupancy ? (
                  <p className="meta occupancy-historical">
                    {occupancyFreshness({
                      observedAt: block.occupancy.observedAt,
                      ratioLabel: block.occupancy.ratioLabel,
                      now: nowTick,
                    }).secondary}
                  </p>
                ) : null}
                <div className="rec-actions">
                  <a
                    className="directions"
                    href={drivingDirectionsUrl(mapsProvider, block.destLat, block.destLng, block.blockLabel)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => event.stopPropagation()}
                  >
                    Directions
                  </a>
                  <button
                    className="secondary-btn"
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      openCamera(block.camera, true);
                    }}
                  >
                    View camera
                  </button>
                  <button
                    className="secondary-btn"
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      beginParked({
                        kind: "camera",
                        id: block.camera.id,
                        label: block.blockLabel,
                        lat: block.destLat,
                        lng: block.destLng,
                      });
                    }}
                  >
                    I parked
                  </button>
                </div>
              </article>
              );
            })}
            {recommendations?.backup &&
            !(
              serverRank?.rulesUnavailable ||
              (recommendations.verifiedBlocks.length === 0 && recommendations.blocks.length > 0) ||
              garageAlternativeIsStronger({
                streetMeters: recommendations.blocks.map((block) => block.meters),
                streetVerified: recommendations.blocks.map((block) => block.verifiedFit),
                garageMeters: recommendations.backupMeters,
                garageCoversVisit: garageVisitFit(
                  recommendations.backup,
                  arrivalDate(stay, new Date(nowTick), city.timezone),
                  new Date(
                    arrivalDate(stay, new Date(nowTick), city.timezone).getTime() +
                      stayDurationMinutes(stay, new Date(nowTick), city.timezone) * 60000,
                  ),
                  city.timezone,
                ).coversVisit,
              })
            ) ? (
              <article className="rec-card backup">
                <div className="rank-label">Backup</div>
                <h3>{recommendations.backupTitle ?? "Backup garage"}</h3>
                <p>
                  <strong>{recommendations.backup.name}</strong>
                </p>
                <p className="meta">
                  {recommendations.backup.addr}
                  {recommendations.backupMeters != null
                    ? ` · ${walkOrStraightLine(
                        recommendations.backup.entranceLat,
                        recommendations.backup.entranceLng,
                        straightLineLabel(recommendations.backupMeters),
                      )}`
                    : ""}
                </p>
                <p className="meta">{recommendations.backup.hours}</p>
                <p className="meta">
                  {garageStayEstimate(recommendations.backup, stay, new Date(nowTick), city.timezone).label}
                  {" · "}
                  {recommendations.backupHoursNote ??
                    (/unverified/i.test(recommendations.backup.hours)
                      ? "Hours unverified — check the official garage page before driving. Space is not guaranteed."
                      : "Published hours cover this visit. Space is not guaranteed.")}
                  {" "}
                  <a href={recommendations.backup.sourceUrl} target="_blank" rel="noreferrer">
                    {recommendations.backup.sourceLabel}
                  </a>
                </p>
                <div className="rec-actions">
                  <a
                    className="directions"
                    href={drivingDirectionsUrl(
                      mapsProvider,
                      recommendations.backup.entranceLat,
                      recommendations.backup.entranceLng,
                      recommendations.backup.name,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Directions
                  </a>
                  <button
                    className="secondary-btn"
                    type="button"
                    onClick={() => openVisitorGarage(recommendations.backup as VisitorGarage)}
                  >
                    Garage details
                  </button>
                  <button
                    className="secondary-btn"
                    type="button"
                    onClick={() =>
                      beginParked({
                        kind: "garage",
                        id: recommendations.backup!.id,
                        label: recommendations.backup!.name,
                        lat: recommendations.backup!.entranceLat,
                        lng: recommendations.backup!.entranceLng,
                        directionsQuery: recommendations.backup!.directionsQuery,
                      })
                    }
                  >
                    I parked
                  </button>
                </div>
              </article>
            ) : null}
          </div>
        </section>
      ) : null}

      {garageDrawer ? (
        <section className="drawer" aria-label="Garage fallback">
          <div className="sheet-handle" />
          <div className="drawer-body">
            <div className="drawer-head">
              <div>
                <h2>Public visitor garages</h2>
                <p className="meta">
                  {anchor
                    ? `Sorted by distance from ${anchor.name}.`
                    : "Sorted by distance from the current map center."}{" "}
                  Live occupancy unconfirmed.
                </p>
              </div>
              <button className="close-btn" type="button" onClick={() => setGarageDrawer(false)} aria-label="Close garage list">
                ×
              </button>
            </div>
            <div className="disclaimer">
              {city.features.austinStayRules
                ? "These are verified public visitor garages. Rates and hours come from the official sources on each card. Availability is unconfirmed."
                : "These public backup garages use published entrance addresses. Hours and rates stay unverified until checked. Availability is unconfirmed."}
            </div>
            {sortedVisitorGarages.map(({ garage, meters }) => (
              <button
                key={garage.id}
                className="garage-card"
                type="button"
                onClick={() => {
                  setGarageDrawer(false);
                  openVisitorGarage(garage);
                }}
              >
                <strong>{garage.name}</strong>
                <span className="meta">
                  {garage.addr} ·{" "}
                  {walkOrStraightLine(
                    garage.entranceLat,
                    garage.entranceLng,
                    `${straightLineLabel(meters)}${anchor ? ` from ${anchor.name}` : ""}`,
                  )}{" "}
                  · Availability unconfirmed
                  {` · ${garageStayLabel(plannedGarageFit(garage, stay, new Date(nowTick), city.timezone)) ?? "Check hours before driving"}`}
                </span>
              </button>
            ))}
            {city.features.appGarages ? (
            <label className="app-toggle">
              <input
                type="checkbox"
                checked={showAppGarages}
                onChange={(event) => setShowAppGarages(event.target.checked)}
              />
              Show downtown worker monthly pass garages (APP)
            </label>
            ) : null}
            {showAppGarages && city.features.appGarages
              ? sortedAppGarages.map(({ garage, meters }) => (
                  <button
                    key={`app-${garage.id}`}
                    className="garage-card"
                    type="button"
                    onClick={() => {
                      setGarageDrawer(false);
                      openAppGarage(garage);
                    }}
                  >
                    <strong>{garage.name}</strong>
                    <span className="meta">
                      {garage.addr} ·{" "}
                      {walkOrStraightLine(
                        garage.lat,
                        garage.lng,
                        `${straightLineLabel(meters)}${anchor ? ` from ${anchor.name}` : ""}`,
                      )}{" "}
                      · ${garage.cost}/month worker pass
                    </span>
                  </button>
                ))
              : null}
          </div>
        </section>
      ) : null}

      {parkDraft ? (
        <div className="park-confirm" role="dialog" aria-label="Confirm parked location">
          <strong>Confirm where you parked</strong>
          <p>Drag or tap the pin on the map, or use your live GPS. The default pin is the selected block or garage entrance.</p>
          <div className="park-confirm-actions">
            <button className="park-confirm-save" type="button" onClick={confirmParked}>
              Save parked location
            </button>
            <button className="park-confirm-gps" type="button" onClick={useGpsForParked}>
              Use my GPS
            </button>
            <button className="park-confirm-cancel" type="button" onClick={() => setParkDraft(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {parked && !parkDraft ? (
        <div
          className={`parked-banner${
            parked.kind === "camera" &&
            parkAlert &&
            minutesUntilLimit(parkedStayChoice(parked, stay), parked.parkedAt, nowTick) <= 15
              ? " alert-soon"
              : ""
          }`}
        >
          <div>
            <strong>Parked at {parked.label}</strong>
            <p>
              {nowTick - parked.parkedAt < 10000
                ? "Parked just now"
                : `${formatAge(nowTick - parked.parkedAt).replace(" ago", "")} elapsed`}
              {parked.kind === "camera"
                ? ` · ${minutesUntilLimit(parkedStayChoice(parked, stay), parked.parkedAt, nowTick)} min left in your planned stay`
                : ""}
              {parked.kind === "camera" &&
              minutesUntilLimit(parkedStayChoice(parked, stay), parked.parkedAt, nowTick) <= 15
                ? " · 15 min warning"
                : ""}
            </p>
          </div>
          {parked.kind === "camera" ? (
            <div className="park-alert-toggle">
              <label>
                <input
                  type="checkbox"
                  checked={parkAlert}
                  onChange={(event) => {
                    const next = event.target.checked;
                    setParkAlert(next);
                    parkAlertFired.current = false;
                    try {
                      window.localStorage.setItem("curb-check.park-alert", next ? "1" : "0");
                    } catch {
                      // The in-app countdown still works if storage is blocked.
                    }
                    if (next && typeof Notification !== "undefined" && Notification.permission === "default") {
                      void Notification.requestPermission();
                    }
                  }}
                />
                Remind me 15 minutes before my planned departure
              </label>
              <p className="park-alert-note">Requires this page to remain open</p>
              <p className="park-alert-note">
                {city.features.parkAtx
                  ? "Based on your planned stay—not your Park ATX meter or posted sign limit."
                  : "Based on your planned stay—not a posted sign time limit."}
              </p>
            </div>
          ) : null}
          <div className="parked-actions">
            <a
              className="directions"
              href={walkingDirectionsUrl(mapsProvider, parked.lat, parked.lng)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Walk back to car
            </a>
            <button className="secondary-btn" type="button" onClick={clearParked}>
              Clear parked spot
            </button>
          </div>
          {feedbackFor ? (
            <div className="feedback-row">
              <span>Did Curb Check&apos;s info match?</span>
              {(
                [
                  ["accurate", "Yes, accurate"],
                  ["tighter", "Tighter than expected"],
                  ["wrong", "Wrong / closed"],
                ] as const
              ).map(([status, label]) => (
                <button
                  key={status}
                  className="stay-chip"
                  type="button"
                  onClick={() => {
                    void postOutcome(feedbackFor, "feedback", status);
                    setFeedbackFor(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {feedbackOpen ? (
        <FeedbackDialog
          city={cityId}
          cameraId={feedbackCamera?.id ?? null}
          cameraName={feedbackCamera?.name ?? null}
          onClose={() => {
            setFeedbackOpen(false);
            setFeedbackCamera(null);
          }}
        />
      ) : null}

      {settingsOpen || aboutOpen ? (
        <div
          className="modal"
          onClick={() => {
            setSettingsOpen(false);
            setAboutOpen(false);
          }}
        >
          <div className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="sheet-head">
              <div>
                <h2>Settings & info</h2>
              </div>
              <button
                className="close-btn"
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setAboutOpen(false);
                }}
                aria-label="Close settings and about"
              >
                ×
              </button>
            </div>
            <p>Directions buttons open the maps app you pick here. This choice is saved on this device.</p>
            <div className="choice-row" role="radiogroup" aria-label="Preferred maps app">
              {(["apple", "google"] as MapsProvider[]).map((provider) => (
                <button
                  key={provider}
                  className={`choice-btn${mapsProvider === provider ? " active" : ""}`}
                  type="button"
                  role="radio"
                  aria-checked={mapsProvider === provider}
                  onClick={() => chooseMapsProvider(provider)}
                >
                  {mapsProviderLabel(provider)}
                </button>
              ))}
            </div>
            {cityId === "austin" ? (
              <>
                <p>
                  Curb Check helps drivers try downtown Austin street blocks first, then a verified public visitor garage if the curb does not work out.
                </p>
                <ul>
                  <li>Camera snapshots come from City of Austin Transportation & Public Works. The city feed refreshes about every 5 minutes, and this app caches each image for about 4.5 minutes. Capture time is unknown and may lag up to about 10 minutes.</li>
                  <li>All {cityCameras.length} cameras were audited, including South Congress and West 6th. The default map shows the {CURB_CAMERA_IDS.length} usable and partial curb views, with green and amber view cones where the camera bearing is known.</li>
                  <li>South Congress meters run Mon–Sat 8am–midnight and Sunday 1pm–midnight, Park ATX app only. Downtown and West 6th meters run Mon–Tue 8am–6pm, Wed–Fri 8am–midnight, and Sat 11am–midnight, with Sunday free.</li>
                  <li>Expected demand is an estimate from Austin day and time patterns and nearby curb type. Camera visibility and driver check-ins are shown separately. None of these are live computer-vision counts.</li>
                  <li>Curb-rule fit uses mapped Austin parking zones for the arrival time and stay you pick. If the rules are missing or unclear, the app says to check the signs.</li>
                  <li>Driver check-ins are community Open / Tight / Full reports for a specific curb face from the last 20 minutes. Privacy-safe aggregate history is kept without names, accounts, or raw IP addresses.</li>
                  <li>Page views store a coarse source only: an external site hostname, a short campaign tag, direct, or old-link when the visit came through the earlier Grok Build address. Full links are not kept.</li>
                  <li>The default garage fallback is a curated set of public visitor garages. Affordable Parking Program pins are monthly worker passes and stay off unless you turn them on.</li>
                  <li>Satellite view uses Esri World Imagery with Esri street and place labels. Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community.</li>
                </ul>
                <p>
                  Sources:{" "}
                  <a href="https://cctv.austinmobility.io/" target="_blank" rel="noreferrer">traffic cameras</a>
                  {", "}
                  <a href="https://data.austintexas.gov/d/2342-grqa" target="_blank" rel="noreferrer">parking zones</a>
                  {", "}
                  <a href="https://data.austintexas.gov/d/4px2-4fv9" target="_blank" rel="noreferrer">parking spaces</a>
                  {", and "}
                  <a href="https://www.austintexas.gov/transportation-public-works/locations/city-owned-parking-garages" target="_blank" rel="noreferrer">city-owned parking garages</a>.
                </p>
              </>
            ) : (
              <>
                <p>
                  Seattle is in beta. Street camera views are not yet street-verified, and curb rules still need a posted-sign check.
                </p>
                <ul>
                  <li>Camera snapshots come from SDOT street cameras on the Traveler Information Map. WSDOT highway cameras are excluded. This app caches each image for about 4.5 minutes. Capture time is unknown.</li>
                  <li>{cityCameras.length} core-neighborhood SDOT cameras currently have a verified live JPEG snapshot.</li>
                  <li>Paid-block occupancy comes from SDOT Paid Parking snapshots. The app shows paidoccupancy / parkingspacecount with the dataset timestamp and age. That ratio is not a real-time curb count.</li>
                  <li>{SEATTLE_PAYMENT_NOTE}</li>
                  <li>Public garage fallback uses curated entrance addresses. Garage hours stay marked unverified until checked.</li>
                  <li>Driver check-ins are community Open / Tight / Full reports for a specific curb face from the last 20 minutes.</li>
                  <li>Page views store a coarse source only: an external site hostname, a short campaign tag, direct, or old-link when the visit came through the earlier Grok Build address. Full links are not kept.</li>
                  <li>Satellite view uses Esri World Imagery with Esri street and place labels. Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community.</li>
                </ul>
                <p>
                  Sources:{" "}
                  <a href="https://web.seattle.gov/travelers/" target="_blank" rel="noreferrer">SDOT Travelers cameras</a>
                  {", "}
                  <a href="https://cos-data.seattle.gov/Transportation/Paid-Parking-Last-48-Hours-/jzyn-cn4n" target="_blank" rel="noreferrer">paid parking occupancy</a>
                  {", and "}
                  <a href="https://data-seattlecitygis.opendata.arcgis.com/" target="_blank" rel="noreferrer">SDOT paid curb spaces</a>.
                </p>
              </>
            )}
            {ownerMode ? (
              <p className="owner-mode-note">
                Owner mode: your visits aren&apos;t counted.{" "}
                <button
                  className="owner-mode-off"
                  type="button"
                  onClick={() => {
                    clearOwnerMode();
                    setOwnerMode(false);
                  }}
                >
                  Turn off
                </button>
              </p>
            ) : null}
            <p className="attribution">{city.attribution}</p>
            {curbError ? <p>{curbError}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
    {snapshotOpen && selectedCamera ? (
      <SnapshotViewer
        src={snapshotUrl}
        cameraName={prettyName(selectedCamera.name)}
        freshnessLabel={freshnessLabel}
        fetchedAtLabel={fetchedAt ? `${formatFetchedAt(fetchedAt, city.timezone)} ${city.timeLabel}` : null}
        loadingLabel={city.snapshotLoadingLabel}
        refreshing={snapshotState === "loading"}
        error={snapshotState === "error"}
        curbBadge={cameraPay?.badge ?? "Parking rules unverified"}
        occupancyNote={
          city.beta && nearestSeattleZone
            ? occupancyFreshness({
                observedAt: nearestSeattleZone.observedAt,
                ratioLabel: nearestSeattleZone.restrictions,
                now: nowTick,
              }).secondary
            : null
        }
        parkAtxCode={cameraPay?.mobilePayId ?? null}
        parkAtxLabel={cameraPay?.parkAtxLabel ?? ""}
        showParkAtx={city.features.parkAtx && Boolean(cameraPay?.paid)}
        parkAtxHref={parkAtxHref}
        onRefresh={() => setRefreshNonce((value) => value + 1)}
        onClose={() => setSnapshotOpen(false)}
      />
      ) : null}
      {locationNotice ? <div className="location-notice">{locationNotice}</div> : null}
    </>
  );
}

function CameraDetails({
  camera,
  demand,
  stay,
  pay,
  occupancyNote,
  destLat,
  destLng,
  destBlockName,
  destKind,
  nearbyRules,
  snapshotUrl,
  snapshotState,
  freshnessLabel,
  fetchedAt,
  onRefresh,
  onExpandSnapshot,
  onClose,
  onBackToBlocks,
  mapsProvider,
  parkAtxHref,
  report,
  reportSide,
  onReportSide,
  history,
  reportBusy,
  reportError,
  nowTick,
  onReport,
  distanceLabel,
  nearbyCurbViews,
  nearbyFromDestination,
  onSelectNearby,
  onParked,
  viewVote,
  onViewVote,
  onAddNote,
}: {
  camera: Camera;
  demand: ReturnType<typeof demandStatus>;
  stay: ReturnType<typeof evaluateStay>;
  pay: CurbPayInfo;
  occupancyNote?: string | null;
  destLat: number;
  destLng: number;
  destBlockName?: string | null;
  destKind?: "curb" | "intersection";
  nearbyRules: string[];
  snapshotUrl: string | null;
  snapshotState: "idle" | "loading" | "ready" | "error";
  freshnessLabel: string;
  fetchedAt: string | null;
  onRefresh: () => void;
  onExpandSnapshot: () => void;
  onClose: () => void;
  onBackToBlocks?: () => void;
  mapsProvider: MapsProvider;
  parkAtxHref: string;
  report: CameraReportSummary | null;
  reportSide: string;
  onReportSide: (side: string) => void;
  history: CameraHistory | null;
  reportBusy: boolean;
  reportError: string | null;
  nowTick: number;
  onReport: (cameraId: string, status: ReportStatus, note: string, curbSide?: string) => Promise<void>;
  distanceLabel: string | null;
  nearbyCurbViews: { camera: Camera; meters: number }[];
  nearbyFromDestination: boolean;
  onSelectNearby: (camera: Camera) => void;
  onParked: () => void;
  viewVote: "up" | "down" | null;
  onViewVote: (vote: "up" | "down") => void;
  onAddNote: () => void;
}) {
  const city = getCity(camera.id.startsWith("sea-") ? "seattle" : "austin");
  const seattleCamera = SEATTLE_CAMERA_BY_ID[camera.id];
  const looking = city.features.auditedCameras ? viewSummary(camera.id) : null;
  const feedOk = city.features.auditedCameras ? feedAvailable(camera.id) : true;
  const curbLabel = city.features.auditedCameras
    ? curbReportLabel(camera.id, camera.name)
    : prettyName(camera.name);
  const bothCurbs = city.features.auditedCameras && curbSideCode(camera.id) === "both";
  const coreLocation = (CORE_USABLE_CAMERA_IDS as readonly string[]).includes(camera.id);
  const sideCaveat = austinSideCaveat(stay.detail);
  const cameraSeparationNote = nearbyCameraNote(
    prettyName(camera.name),
    camera,
    { lat: destLat, lng: destLng },
    !city.features.auditedCameras,
  );
  return (
    <div className="sheet-body">
      {onBackToBlocks ? (
        <button className="back-to-blocks" type="button" onClick={onBackToBlocks}>
          ← Back to blocks
        </button>
      ) : null}
      <div className="sheet-head">
        <div>
          <h2>{prettyName(camera.name)}</h2>
          <p className="meta">
            Camera {camera.id} · {seattleCamera?.district ?? districtLabel(camera.id)}
            {city.beta ? " · Seattle Beta" : ""}
            {distanceLabel ? ` · ${distanceLabel}` : ""}
            {city.features.auditedCameras ? ` · ${blockDescription(camera.id, camera.name)}` : ""}
          </p>
          <p className={`curb-status-badge${pay.badge.startsWith("Restricted") || pay.badge.startsWith("No recent") ? " unverified" : pay.badge.startsWith("Parking rules unverified") ? " unverified" : " paid"}`}>
            {pay.badge}
          </p>
          {occupancyNote ? <p className="meta occupancy-historical">{occupancyNote}</p> : null}
          {coreLocation ? (
            <p className="history-badge">
              {historyBadge(history)}
            </p>
          ) : null}
        </div>
        <button className="close-btn" type="button" onClick={onClose} aria-label="Close camera details">
          ×
        </button>
      </div>

      <div className="verdict-row">
        <div className={`verdict-card demand-${demand.label}`}>
          <div className="verdict-label">Expected demand</div>
          <strong>{demand.label}</strong>
          <p>{demand.confidence === "estimate" ? "Estimate, not live computer vision." : "SDOT paid occupancy is separate and not real-time."}</p>
        </div>
        <div className={`verdict-card stay-${stay.kind}`}>
          <div className="verdict-label">Curb rule fit</div>
          <strong>{stay.badge}</strong>
          <p>{stay.costLabel ?? "Check posted signs. Temporary exceptions remain unknown."}</p>
          {sideCaveat ? <p>{sideCaveat}</p> : null}
        </div>
      </div>
      {destBlockName ? (
        <p className="meta">
          Parking curb: {city.beta ? seattleSegmentTitle(destBlockName) : destBlockName}
          {directionsFallbackNote(destKind) ? ` · ${directionsFallbackNote(destKind)}` : ""}
        </p>
      ) : directionsFallbackNote(destKind) ? (
        <p className="meta">{directionsFallbackNote(destKind)}</p>
      ) : null}
      {cameraSeparationNote ? <p className="meta">{cameraSeparationNote}</p> : null}
      {city.beta
        ? (() => {
            const note = seattlePaymentNote({
              feeExempt: isSeattleParkingHoliday(new Date(nowTick), city.timezone),
              zoneKnown: Boolean(destBlockName),
            });
            return note ? <p className="meta">{note}</p> : null;
          })()
        : null}
      {sideCaveat && destBlockName ? (
        <p className="meta">Selected curb {destBlockName}. Opposite curb stays separate — check signs.</p>
      ) : null}

      <div className="evidence-row">
        <span className="evidence-chip">
          Camera visibility: {city.features.auditedCameras ? ratingOf(camera.id) : "Not street-verified"}
        </span>
        <span className={`evidence-chip${report?.conflict ? " conflict" : ""}`}>
          Recent check-ins: {report ? formatCheckInLine(report, nowTick, formatAge) : "None in 20 min"}
        </span>
      </div>
      <p className="view-line">
        {city.features.auditedCameras
          ? `Visible curb: ${blockDescription(camera.id, camera.name)}`
          : "Curb view not street-verified. Check the snapshot and posted signs."}
      </p>
      {looking ? <p className="view-line">{looking}</p> : null}
      {!feedOk ? <p className="feed-unavailable">Feed unavailable</p> : null}

      <div className="snapshot-frame">
        {snapshotUrl ? (
          <button
            className="snapshot-open"
            type="button"
            onClick={onExpandSnapshot}
            aria-label="Expand camera snapshot"
          >
            {/* Blob URLs from the cached snapshot proxy are not compatible with next/image. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={snapshotUrl} alt={`Cached snapshot from camera ${camera.id} at ${prettyName(camera.name)}. Capture time unavailable.`} />
            <span className="snapshot-zoom-hint">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
                <path d="M16 16.5 20.5 21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              Zoom
            </span>
          </button>
        ) : null}
        {snapshotState === "loading" && !snapshotUrl ? (
          <div className="snapshot-loading">{city.snapshotLoadingLabel}</div>
        ) : null}
        {snapshotState === "error" || (!feedOk && !snapshotUrl && snapshotState !== "loading") ? (
          <div className="snapshot-fallback">
            <p>
              {feedOk
                ? "This camera snapshot is delayed, missing, or failed. Capture time unavailable."
                : "Feed unavailable. Capture time unavailable."}
            </p>
            <button className="secondary-btn" type="button" onClick={onRefresh}>
              Retry snapshot
            </button>
            <p>Check a nearby curb camera or the backup garage.</p>
          </div>
        ) : null}
      </div>
      <ActionRow
        lat={destLat}
        lng={destLng}
        label={destBlockName ?? prettyName(camera.name)}
        mapsProvider={mapsProvider}
        parkAtxHref={parkAtxHref}
        showParkAtx={city.features.parkAtx}
        payChip={city.features.parkAtx && pay.paid ? <ParkAtxCodeChip code={pay.mobilePayId} label={pay.parkAtxLabel} /> : null}
      />
      {city.features.parkAtx && pay.paid ? (
        <p className="park-atx-tip">Tip: City of Austin offers two 15-min free Park ATX codes (FREE15ATX1, FREE15ATX2).</p>
      ) : null}
      <div className="curb-view-rating">
        <span>Clear curb view?</span>
        <div className="curb-view-actions">
          <button
            className={`view-vote${viewVote === "up" ? " active" : ""}`}
            type="button"
            aria-pressed={viewVote === "up"}
            aria-label="Yes, clear curb view"
            disabled={Boolean(viewVote)}
            onClick={() => onViewVote("up")}
          >
            👍
          </button>
          <button
            className={`view-vote${viewVote === "down" ? " active" : ""}`}
            type="button"
            aria-pressed={viewVote === "down"}
            aria-label="No, unclear curb view"
            disabled={Boolean(viewVote)}
            onClick={() => onViewVote("down")}
          >
            👎
          </button>
          <button className="text-btn" type="button" onClick={onAddNote}>
            Add note
          </button>
        </div>
      </div>
      <div className="freshness">
        <span>
          {freshnessLabel}
          {fetchedAt ? (
            <>
              <br />
              Retrieved {formatFetchedAt(fetchedAt, city.timezone)} {city.timeLabel}
            </>
          ) : null}
        </span>
        <button className="text-btn" type="button" onClick={onRefresh}>
          Refresh
        </button>
      </div>

      <button className="parked-btn" type="button" onClick={onParked}>
        I parked here
      </button>

      {bothCurbs ? (
        <div className="side-picker" role="group" aria-label="Curb side for check-ins">
          {(
            [
              ["n", "North curb"],
              ["s", "South curb"],
              ["both", "Both curbs"],
            ] as const
          ).map(([side, label]) => (
            <button
              key={side}
              className={`stay-chip${reportSide === side ? " active" : ""}`}
              type="button"
              onClick={() => onReportSide(side)}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      <DriverCheckIn
        cameraId={camera.id}
        curbLabel={
          reportSide === "n"
            ? "North curb"
            : reportSide === "s"
              ? "South curb"
              : reportSide === "both"
                ? "Both curbs"
                : curbLabel
        }
        curbSide={reportSide}
        report={report}
        busy={reportBusy}
        error={reportError}
        nowTick={nowTick}
        onReport={onReport}
      />

      {nearbyCurbViews.length ? (
        <div className="nearby-strip">
          <div className="section-label">
            Nearby curb views{nearbyFromDestination ? " · from destination" : ""}
          </div>
          <div className="nearby-scroll" role="list">
            {nearbyCurbViews.map(({ camera: nearby, meters }) => {
              const kind = city.features.auditedCameras
                ? ratingOf(nearby.id) === "Usable curb view"
                  ? "usable"
                  : "partial"
                : "other";
              return (
                <button
                  key={nearby.id}
                  className="nearby-card"
                  type="button"
                  role="listitem"
                  onClick={() => onSelectNearby(nearby)}
                >
                  <span className={`nearby-dot ${kind}`} aria-hidden="true" />
                  <strong>{prettyName(nearby.name)}</strong>
                  <span className="nearby-distance">{straightLineLabel(meters)}</span>
                  <small>{city.features.auditedCameras ? nearbyViewTag(nearby.id) : "Not street-verified"}</small>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <details className="details-drawer">
        <summary>Details & sources</summary>
        <div className="note-card">
          <div className="section-label">Camera visibility</div>
          <p>{city.features.auditedCameras ? ratingOf(camera.id) : "Not street-verified"}</p>
          {looking ? <p>{looking}</p> : null}
          {!feedOk ? <p className="feed-unavailable">Feed unavailable</p> : null}
          <p>{city.features.auditedCameras ? notesOf(camera.id) : "Seattle Beta: this SDOT street camera has not been audited for curb visibility."}</p>
        </div>
        <div className="note-card">
          <div className="section-label">Expected demand factors</div>
          <p>
            {demand.clockLabel}. {demand.detail}
          </p>
          <p>{demand.disclaimer}</p>
          <p>{stay.detail}</p>
        </div>
        <div className="note-card">
          <div className="section-label">Real-trip history</div>
          {history && (history.checkInCount > 0 || history.parkedCount > 0 || history.feedbackCount > 0) ? (
            <>
              <p>Driver check-ins (Open / Tight / Full): {history.checkInCount}</p>
              <p>Parked confirmations (I parked): {history.parkedCount}</p>
              <p>Accuracy feedback: {feedbackSummary(history)}</p>
              <p>
                Typical check-in for {history.windowLabel}:{" "}
                {history.typicalStatus ? reportStatusLabel(history.typicalStatus as ReportStatus) : "Not enough reports yet."}
              </p>
            </>
          ) : (
            <p>No real-trip history yet — tap &apos;I parked&apos; to log</p>
          )}
        </div>
        <div className="note-card">
          <div className="section-label">Recent driver check-ins</div>
          {report ? (
            <ul className="checkin-history">
              {report.entries.map((entry, index) => (
                <li key={`${entry.createdAt}-${entry.status}`} className={index === 0 ? "fresh" : ""}>
                  {reportStatusLabel(entry.status)} ({formatAge(nowTick - new Date(entry.createdAt).getTime())})
                  {entry.note ? ` · “${entry.note}”` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p>No driver check-ins in the last 20 minutes.</p>
          )}
        </div>
        <div className="rule-card">
          <div className="section-label">Nearby curb rules</div>
          <div className="chip-wrap">
            {nearbyRules.length ? (
              nearbyRules.map((rule) => (
                <span className="mini-chip" key={rule}>
                  {rule}
                </span>
              ))
            ) : (
              <span className="mini-chip">No curb zones mapped within 80 m</span>
            )}
          </div>
        </div>
        <a
          className="street-view-link"
          href={streetViewUrl(camera.lat, camera.lng)}
          target="_blank"
          rel="noopener noreferrer"
        >
          Street View
        </a>
        <p className="event-note">{EVENT_NOTE}</p>
        <p className="attribution">{city.attribution}</p>
      </details>
    </div>
  );
}

function GarageDetails({
  selected,
  onClose,
  onBackToBlocks,
  mapsProvider,
  stay,
  nowTick,
  onParked,
}: {
  selected: SelectedGarage;
  onClose: () => void;
  onBackToBlocks?: () => void;
  mapsProvider: MapsProvider;
  stay: StayChoice;
  nowTick: number;
  onParked: () => void;
}) {
  if (selected.kind === "visitor") {
    const garage = selected.garage;
    const hoursFit = plannedGarageFit(
      garage,
      stay,
      new Date(nowTick),
      garage.id.startsWith("sea-") ? "America/Los_Angeles" : "America/Chicago",
    );
    return (
      <div className="sheet-body">
        {onBackToBlocks ? (
          <button className="back-to-blocks" type="button" onClick={onBackToBlocks}>
            ← Back to blocks
          </button>
        ) : null}
        <div className="sheet-head">
          <div>
            <h2>{garage.name}</h2>
            <p className="meta">{garage.addr}</p>
          </div>
          <button className="close-btn" type="button" onClick={onClose} aria-label="Close garage details">
            ×
          </button>
        </div>
        <div className="note-card">
          <p>Space is not guaranteed. Live occupancy is unconfirmed.</p>
          <p>Entrance: {garage.entrance}</p>
          <p>Hours: {garage.hours}</p>
          {garageStayLabel(hoursFit) ? <p>{garageStayLabel(hoursFit)}</p> : null}
          <p>Rates: {garage.rates}</p>
          <p>
            Source:{" "}
            <a href={garage.sourceUrl} target="_blank" rel="noopener noreferrer">
              {garage.sourceLabel}
            </a>
          </p>
        </div>
        <div className="dir-row single">
          <a
            className="directions"
            href={drivingDirectionsUrl(mapsProvider, garage.entranceLat, garage.entranceLng, garage.name)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Directions
          </a>
        </div>
        <button className="parked-btn" type="button" onClick={onParked}>
          I parked here
        </button>
        <p className="attribution">
          {garage.id.startsWith("sea-")
            ? "City of Seattle / SDOT (public data)"
            : "City of Austin Transportation & Public Works (Public Domain)"}
        </p>
      </div>
    );
  }

  const garage = selected.garage;
  return (
    <div className="sheet-body">
      {onBackToBlocks ? (
        <button className="back-to-blocks" type="button" onClick={onBackToBlocks}>
          ← Back to blocks
        </button>
      ) : null}
      <div className="sheet-head">
        <div>
          <h2>{garage.name}</h2>
          <p className="meta">{garage.addr}</p>
        </div>
        <button className="close-btn" type="button" onClick={onClose} aria-label="Close garage details">
          ×
        </button>
      </div>
      <div className="note-card">
        <p>
          ${garage.cost}/month program pass for eligible downtown workers. This is not a public evening or hourly rate.
        </p>
        <p>Access hours: {garage.hours}</p>
        <p>Manager: {managerName(garage.mgr)}</p>
        <p>Austin has no public live garage-occupancy API.</p>
      </div>
      <ActionRow
        lat={garage.lat}
        lng={garage.lng}
        label={garage.name}
        mapsProvider={mapsProvider}
      />
      <button className="parked-btn" type="button" onClick={onParked}>
        I parked here
      </button>
      <p className="attribution">City of Austin Transportation & Public Works (Public Domain)</p>
    </div>
  );
}

function reportClientId(): string {
  const key = "curb-check.client-id";
  try {
    const existing = window.localStorage.getItem(key);
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
    const created = `c${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`.slice(0, 24);
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    return `c${Date.now().toString(36)}fallback`;
  }
}

function DriverCheckIn({
  cameraId,
  curbLabel,
  curbSide,
  report,
  busy,
  error,
  nowTick,
  onReport,
}: {
  cameraId: string;
  curbLabel: string;
  curbSide: string;
  report: CameraReportSummary | null;
  busy: boolean;
  error: string | null;
  nowTick: number;
  onReport: (cameraId: string, status: ReportStatus, note: string, curbSide?: string) => Promise<void>;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");

  return (
    <div className="checkin-card">
      <div className="section-label">Report curb: {curbLabel}</div>
      {report ? (
        <p className={`checkin-status${report.conflict ? " conflict" : ""}`}>
          {formatCheckInLine(report, nowTick, formatAge)}
        </p>
      ) : (
        <p className="checkin-status muted">No driver check-ins in the last 20 minutes.</p>
      )}
      {report?.entries[0] ? (
        <p className="checkin-fresh">Freshest: {reportStatusLabel(report.entries[0].status)}</p>
      ) : null}
      {report?.note ? <p className="checkin-note">“{report.note}”</p> : null}
      <div className="checkin-row" role="group" aria-label={`Report curb ${curbLabel}`}>
        {(
          [
            ["open", "Open"],
            ["tight", "Tight"],
            ["full", "Full"],
          ] as Array<[ReportStatus, string]>
        ).map(([status, label]) => (
          <button
            key={status}
            className={`checkin-btn ${status}${report?.status === status && !report.conflict ? " active" : ""}`}
            type="button"
            disabled={busy}
            onClick={() => onReport(cameraId, status, note, curbSide)}
          >
            {label}
          </button>
        ))}
      </div>
      {noteOpen ? (
        <label className="checkin-note-field">
          <span>Optional note</span>
          <input
            value={note}
            maxLength={REPORT_NOTE_MAX}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Short note, up to 80 characters"
          />
        </label>
      ) : (
        <button className="text-btn checkin-note-toggle" type="button" onClick={() => setNoteOpen(true)}>
          Add a short note
        </button>
      )}
      {error ? <p className="checkin-error">{error}</p> : null}
    </div>
  );
}

function ActionRow({
  lat,
  lng,
  label,
  mapsProvider,
  parkAtxHref,
  showParkAtx = false,
  payChip = null,
}: {
  lat?: number;
  lng?: number;
  label: string;
  mapsProvider: MapsProvider;
  parkAtxHref?: string;
  showParkAtx?: boolean;
  payChip?: ReactNode;
}) {
  const canDirect = typeof lat === "number" && typeof lng === "number";
  return (
    <div className="park-atx-actions">
      <div className={`dir-row${showParkAtx ? " with-park" : " single"}`}>
        {canDirect ? (
          <a
            className="directions"
            href={directionsUrl(mapsProvider, lat, lng, label)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Directions
          </a>
        ) : null}
        {showParkAtx && parkAtxHref ? (
          <a className="park-atx" href={parkAtxHref} target="_blank" rel="noopener noreferrer">
            Park ATX
          </a>
        ) : null}
      </div>
      {payChip}
    </div>
  );
}
