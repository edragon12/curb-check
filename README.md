# Curb Check

Map-first street parking for downtown Austin, with a Seattle Beta city switcher. Search a destination, check the curb cameras, and see whether a block still fits the stay you planned.

**Live app:** [https://curbcheck.dragoncorp.net](https://curbcheck.dragoncorp.net)

Curb Check opens on the Austin map. The default view shows audited City of Austin traffic cameras with a usable or partial curb view, including South Congress and West 6th. Pick a destination to get ranked blocks, routed walk times, Park ATX zone codes, and a public garage fallback if the curb does not work out.

Use the city switcher, or open `?city=seattle`, for Seattle Beta. Seattle street camera views are not yet street-verified. SDOT paid-occupancy ratios are published snapshots with a timestamp and age, not real-time curb counts.

## Features

- Map-first downtown Austin, South Congress, and West 6th parking
- Seattle Beta for Downtown, Belltown, Pioneer Square, South Lake Union, and Capitol Hill
- City of Austin and SDOT public traffic camera snapshots, cached and labeled with feed freshness
- Stay checker for arrival time, duration, mapped curb rules, and meter hours
- Park ATX zone codes matched to the curb segment, with a copy action
- Routed walking times from the destination to each recommended block
- Public visitor garage fallback, with monthly worker-pass garages behind an optional toggle
- Anonymous Open / Tight / Full check-ins for a specific curb face
- No-login written feedback and a one-tap clear-curb-view rating
- Privacy-friendly usage stats at `GET /api/stats`, including coarse page-view sources

Camera visibility, expected demand, and driver check-ins are shown separately. None of them are live computer-vision spot counts. If a time limit or curb rule is missing, the app says so and asks you to check the sign.

## Data sources

- City of Austin Transportation & Public Works traffic cameras, public domain, via [cctv.austinmobility.io](https://cctv.austinmobility.io/)
- Austin Open Data Portal:
  - Traffic Cameras [`b4k4-adkb`](https://data.austintexas.gov/d/b4k4-adkb)
  - Parking Zones [`2342-grqa`](https://data.austintexas.gov/d/2342-grqa)
  - Parking Spaces [`4px2-4fv9`](https://data.austintexas.gov/d/4px2-4fv9)
- City of Seattle / SDOT, public data:
  - Street cameras from the [SDOT Traveler Information Map](https://web.seattle.gov/travelers/), with snapshots at `seattle.gov/trafficcams/images`
  - Camera inventory cross-check from [SDOT Traffic Cameras](https://services.arcgis.com/ZOyb2t4B0UYuYNYH/ArcGIS/rest/services/SDOT_Traffic_Cameras/FeatureServer/0)
  - Paid Parking (Last 48 Hours) [`jzyn-cn4n`](https://cos-data.seattle.gov/Transportation/Paid-Parking-Last-48-Hours-/jzyn-cn4n)
  - Paid Area Curb Spaces from the City of Seattle ArcGIS open data service
- Walking routes from [OSRM](https://project-osrm.org/)
- Map tiles from [OpenFreeMap](https://openfreemap.org/) and © OpenStreetMap contributors
- Destination search from [Photon](https://photon.komoot.io/), with Nominatim as a fallback
- Satellite imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community

City camera snapshots refresh about every 5 minutes. The app labels retrieved time separately from capture time. Capture time is unknown, cached photos are not live, and total lag may approach about 10 minutes.

## Tech stack

- Next.js 15, React 19, and TypeScript
- MapLibre GL for the map
- Postgres in production, with PGlite for local development
- Tailwind CSS

## Local development

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

No API keys are required. If `DATABASE_URL` is unset, the app uses a local PGlite database in `.pglite/`. Copy [`.env.example`](.env.example) only if you want to point a local run at Postgres.

Grok Build and Vercel both need Postgres in production. Set `DATABASE_URL`, and on Neon also set `DATABASE_URL_UNPOOLED` for migrations. `npm run build` runs `next build` and then applies `migrations/001` through `migrations/008` idempotently. Set `APP_ORIGIN` or `NEXT_PUBLIC_APP_ORIGIN` when the public host is not the platform default.

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

Useful routes:

- `/api/cameras/564/snapshot` — cached JPEG proxy for an audited Austin camera
- `/api/cameras/sea-CMR-0191/snapshot` — cached JPEG proxy for a Seattle SDOT street camera
- `/api/curb` — parking zones and spaces for downtown Austin, South Congress, and West 6th
- `/api/curb?city=seattle` — SDOT paid curb spaces and paid-occupancy snapshots for core Seattle neighborhoods
- `/api/history?cameraId=564` — aggregate check-in, parked, and accuracy history
- `/api/stats` — anonymous daily visitors, searches, camera opens, and check-ins, with Austin and Seattle `byCity` totals, a `city` field on each camera, recent written feedback without contact details, curb-view ratings, and coarse page-view sources (`topSources`, `topSourcesToday`, `topSourcesLast7Days`). Public totals exclude events marked `owner: true`. `ownerExcluded` repeats the `totals` shape for those owner events.
- `/api/events`, `/api/reports`, `/api/feedback`, `/api/camera-view`, and `/api/written-feedback` accept optional boolean `owner`. `owner: true` stores the event and keeps it out of public stats. The iOS app can send the same field. On the web, `?owner=on` sets `localStorage.cc_owner=1` and `?owner=off` clears it.
- `/api/written-feedback` — no-login written product feedback
- `/api/camera-view` — no-login 👍 / 👎 curb-view rating for one camera
- `/api/mcp` — public read-only Streamable HTTP MCP endpoint

## MCP Plugin

Curb Check publishes a no-login, read-only MCP server for Austin and Seattle street parking.

Endpoint: `https://curbcheck.dragoncorp.net/api/mcp`

```json
{
  "mcpServers": {
    "curb-check": {
      "url": "https://curbcheck.dragoncorp.net/api/mcp"
    }
  }
}
```

Tools: `list_cities`, `find_curb_parking`, `get_camera_status`, and `get_parking_rules`. The plugin manifests live at the repo root (`plugin.json`, `mcp.json`) and in `.cursor-plugin/plugin.json`. Agents can follow [`skills/curb-check/SKILL.md`](skills/curb-check/SKILL.md).

Austin results use City of Austin Transportation & Public Works data. Seattle results use City of Seattle / SDOT public data. Seattle curb views are not street-verified, and SDOT paid occupancy is a published snapshot with a timestamp and age.

## Contributing

Issues and pull requests are welcome. A useful next step is adding another city that publishes open traffic cameras and curb rules, such as New York City. Keep new city data public, attributed, and honest about what the cameras can and cannot show.

Please do not add secrets, private datasets, or tracking that stores IP addresses or personal contact details. Page views store only a coarse source: an external referrer hostname, a short sanitized `utm_source` or `ref` value, or `direct`. Full referrer URLs are not kept. Visits that arrive through the old Grok Build link are marked `old-link`, and the original site is kept when the browser supplies it.

## License

[MIT](LICENSE) © 2026 Ellis Dragon

City of Austin source data remains public domain. Seattle camera, occupancy, and curb-space data are City of Seattle / SDOT public data. Map, routing, and search services keep their own terms.
