"use client";

import dynamic from "next/dynamic";

const ParkingApp = dynamic(
  () => import("@/components/parking-app").then((mod) => mod.ParkingApp),
  {
    ssr: false,
    loading: () => (
      <div className="app-shell" style={{ display: "grid", placeItems: "center" }}>
        <p>Loading downtown curb map…</p>
      </div>
    ),
  },
);

export function ParkingAppLoader() {
  return <ParkingApp />;
}
