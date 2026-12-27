# Curb Check

Map-first street parking for downtown Austin and South Congress. Search a destination, check the curb cameras, and see whether a block still fits the stay you planned.

**Live app:** [https://curb-check.apps.grok.bot](https://curb-check.apps.grok.bot)

Curb Check opens on the map. The default view shows audited City of Austin traffic cameras with a usable or partial curb view, including South Congress and West 6th. Pick a destination to get ranked blocks, routed walk times, Park ATX zone codes, and a public garage fallback if the curb does not work out.

## Features

- Map-first downtown Austin, South Congress, and West 6th parking
- City of Austin public traffic camera snapshots, cached and labeled with feed freshness
- Stay checker for arrival time, duration, mapped curb rules, and meter hours
- Park ATX zone codes matched to the curb segment, with a copy action
- Routed walking times from the destination to each recommended block
- Public visitor garage fallback, with monthly worker-pass garages behind an optional toggle
- Anonymous Open / Tight / Full check-ins for a specific curb face
- Privacy-friendly usage stats at `GET /api/stats`

Camera visibility, expected demand, and driver check-ins are shown separately. None of them are live computer-vision spot counts. If a time limit or curb rule is missing, the app says so and asks you to check the sign.

## Data sources

- City of Austin Transportation & Public Works traffic cameras, public domain, via [cctv.austinmobility.io](https://cctv.austinmobility.io/)
- Austin Open Data Portal:
  - Traffic Cameras [`b4k4-adkb`](https://data.austintexas.gov/d/b4k4-adkb)
  - Parking Zones [`2342-grqa`](https://data.austintexas.gov/d/2342-grqa)
  - Parking Spaces [`4px2-4fv9`](https://data.austintexas.gov/d/4px2-4fv9)
- Walking routes from [OSRM](https://project-osrm.org/)
- Map tiles from [OpenFreeMap](https://openfreemap.org/) and © OpenStreetMap contributors
- Destination search from [Photon](https://photon.komoot.io/), with Nominatim as a fallback
- Satellite imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community

City camera snapshots refresh about every 5 minutes. Capture time is unknown, and total lag may approach about 10 minutes.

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

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

Useful routes:

- `/api/cameras/564/snapshot` — cached JPEG proxy for an audited camera
- `/api/curb` — parking zones and spaces for downtown, South Congress, and West 6th
- `/api/history?cameraId=564` — aggregate check-in, parked, and accuracy history
- `/api/stats` — anonymous daily visitors, searches, camera opens, and check-ins

## Contributing

Issues and pull requests are welcome. A useful next step is adding another city that publishes open traffic cameras and curb rules, such as Seattle or New York City. Keep new city data public, attributed, and honest about what the cameras can and cannot show.

Please do not add secrets, private datasets, or tracking that stores IP addresses or personal contact details.

## License

[MIT](LICENSE) © 2026 Ellis Dragon

City of Austin source data remains public domain. Map, routing, and search services keep their own terms.
