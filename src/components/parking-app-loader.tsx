"use client";

import dynamic from "next/dynamic";

function MapLoadingScreen() {
  return (
    <div className="app-shell map-loading-screen" role="status" aria-live="polite">
      <div className="map-skeleton" aria-hidden="true">
        <span className="map-skeleton-road horizontal one" />
        <span className="map-skeleton-road horizontal two" />
        <span className="map-skeleton-road vertical one" />
        <span className="map-skeleton-road vertical two" />
        <span className="map-skeleton-pin" />
      </div>
      <div className="map-loading-brand">
        <span className="brand-mark">C</span>
        <div>
          <strong>Curb Check</strong>
          <p>Loading downtown curb map…</p>
        </div>
      </div>
    </div>
  );
}

const ParkingApp = dynamic(
  () => import("@/components/parking-app").then((mod) => mod.ParkingApp),
  {
    ssr: false,
    loading: () => <MapLoadingScreen />,
  },
);

export function ParkingAppLoader() {
  return <ParkingApp />;
}
