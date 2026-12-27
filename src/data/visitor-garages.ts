export type VisitorGarage = {
  id: string;
  name: string;
  addr: string;
  lat: number;
  lng: number;
  entranceLat: number;
  entranceLng: number;
  entrance: string;
  directionsQuery: string;
  hours: string;
  rates: string;
  notes: string;
  sourceLabel: string;
  sourceUrl: string;
};

export const VISITOR_GARAGES: VisitorGarage[] = [
  {
    id: "city-hall",
    name: "Austin City Hall Garage",
    addr: "301 W. 2nd St., Austin, TX 78701",
    lat: 30.2649,
    lng: -97.747,
    entranceLat: 30.264898,
    entranceLng: -97.74761,
    entrance: "Guadalupe St only. Exits on Lavaca or Guadalupe.",
    directionsQuery: "Austin City Hall Garage entrance on Guadalupe Street, Austin, TX",
    hours: "Hours unverified from the city garage page. See posted garage hours.",
    rates: "0–30 min Free · 31–60 min $6 · +$3/30 min · $35 daily max",
    notes: "Live occupancy unconfirmed.",
    sourceLabel: "City of Austin city-owned parking garages",
    sourceUrl: "https://www.austintexas.gov/transportation-public-works/locations/city-owned-parking-garages",
  },
  {
    id: "central-library",
    name: "Austin Central Library Garage",
    addr: "710 W. Cesar Chavez St., Austin, TX 78701",
    lat: 30.2656,
    lng: -97.7517,
    entranceLat: 30.26558,
    entranceLng: -97.75208,
    entrance: "West Ave. 140 public spaces.",
    directionsQuery: "Austin Central Library Garage entrance on West Avenue, Austin, TX",
    hours: "Hours unverified from the city garage page. See posted garage hours.",
    rates: "1st hr Free · 1–2 hrs $5 · 2–4 hrs $9 · 4–7 hrs $11 · 7–10 hrs $13 · 10–12 hrs $15 · $30 max",
    notes: "Live occupancy unconfirmed.",
    sourceLabel: "City of Austin city-owned parking garages",
    sourceUrl: "https://www.austintexas.gov/transportation-public-works/locations/city-owned-parking-garages",
  },
  {
    id: "seaholm",
    name: "Seaholm Garage",
    addr: "222 West Ave., Austin, TX 78701",
    lat: 30.2665,
    lng: -97.7524,
    entranceLat: 30.266886,
    entranceLng: -97.75211,
    entrance: "Walter Seaholm Dr. 505 spaces, open 24/7.",
    directionsQuery: "Seaholm Garage entrance on Walter Seaholm Drive, Austin, TX",
    hours: "Open 24/7.",
    rates: "0–20 min $4 · 20–40 min $6 · 40–60 min $9 · $33 max",
    notes: "Live occupancy unconfirmed.",
    sourceLabel: "City of Austin city-owned parking garages",
    sourceUrl: "https://www.austintexas.gov/transportation-public-works/locations/city-owned-parking-garages",
  },
  {
    id: "acc-2nd",
    name: "Austin Convention Center Garage — 2nd St",
    addr: "201 E. 2nd St., Austin, TX 78701",
    lat: 30.2644,
    lng: -97.7414,
    entranceLat: 30.2644,
    entranceLng: -97.74205,
    entrance: "Brazos St or San Jacinto Blvd. No entrance on 2nd St. 1,000 spaces. 6'9\" clearance. Cashless.",
    directionsQuery: "Austin Convention Center Garage entrance on Brazos Street, Austin, TX",
    hours: "Hours unverified from the convention center parking page. See posted garage hours.",
    rates: "0–10 min Free · 10m–2h $5 · 2–9h $10 · 9–12h $15 · $48 max. Fri–Sat 4pm–1am entry: $15 flat until 11am.",
    notes: "Live occupancy unconfirmed.",
    sourceLabel: "Austin Convention Center parking",
    sourceUrl: "https://www.austinconventioncenter.com/directions-and-parking/",
  },
  {
    id: "acc-5th",
    name: "Austin Convention Center Garage — 5th St",
    addr: "601 E. 5th St., Austin, TX 78701",
    lat: 30.2659,
    lng: -97.7374,
    entranceLat: 30.2659,
    entranceLng: -97.7374,
    entrance: "601 E. 5th St. 685 spaces, open 24/7. Cashless.",
    directionsQuery: "Austin Convention Center Garage entrance at 601 E 5th St, Austin, TX",
    hours: "Open 24/7.",
    rates: "0–10 min Free · 10m–2h $5 · 2–9h $10 · 9–12h $15 · $48 max. Fri–Sat 4pm–1am entry: $15 flat until 11am.",
    notes: "Live occupancy unconfirmed.",
    sourceLabel: "Austin Convention Center parking",
    sourceUrl: "https://www.austinconventioncenter.com/directions-and-parking/",
  },
  {
    id: "capitol",
    name: "Capitol Visitors Parking Garage",
    addr: "1201 San Jacinto Blvd., Austin, TX 78701",
    lat: 30.2735,
    lng: -97.7376,
    entranceLat: 30.273216,
    entranceLng: -97.737549,
    entrance: "E. 12th St and E. 13th St. Exit south on San Jacinto.",
    directionsQuery: "Capitol Visitors Parking Garage entrance on East 12th Street, Austin, TX",
    hours: "Mon–Fri 7:00 AM–6:30 PM. No overnight. Weekend hours vary.",
    rates: "Weekday: 0–2 hrs Free · +$1/30 min · $12 daily max",
    notes: "Live occupancy unconfirmed.",
    sourceLabel: "Texas State Preservation Board",
    sourceUrl: "https://www.tspb.texas.gov/plan/parking/parking.html",
  },
  {
    id: "otc",
    name: "One Texas Center (OTC) Garage",
    addr: "505 Barton Springs Rd., Austin, TX 78704",
    lat: 30.2588,
    lng: -97.7495,
    entranceLat: 30.25863,
    entranceLng: -97.749264,
    entrance: "505 Barton Springs Rd.",
    directionsQuery: "One Texas Center Garage, 505 Barton Springs Rd, Austin, TX",
    hours: "Weekday daytime and nightly rates differ. Full open hours unverified.",
    rates: "Mon–Fri 5am–5pm: 0–45 min Free, 46–60 min $5, +$2.50/30 min, $35 max. Nightly Mon–Sun 5pm–5am: $15 flat.",
    notes: "Live occupancy unconfirmed.",
    sourceLabel: "City of Austin city-owned parking garages",
    sourceUrl: "https://www.austintexas.gov/transportation-public-works/locations/city-owned-parking-garages",
  },
  {
    id: "i35-lot",
    name: "City of Austin I-35 Parking Lot",
    addr: "Under I-35 between E. 6th & E. 8th St",
    lat: 30.2673,
    lng: -97.7347,
    entranceLat: 30.267178,
    entranceLng: -97.734092,
    entrance: "Under I-35 between E. 6th and E. 8th St. Park ATX mobile pay only.",
    directionsQuery: "City of Austin I-35 parking lot at East 7th Street, Austin, TX",
    hours: "Enforced Mon–Sat 7pm–3am. Free Sunday.",
    rates: "$2/hr · $7/night Mon–Thu · $8/night Fri–Sat · Free Sun",
    notes: "Live occupancy unconfirmed.",
    sourceLabel: "City of Austin paid parking",
    sourceUrl: "https://www.austintexas.gov/paidparking",
  },
];

export const VISITOR_GARAGE_BY_ID: Record<string, VisitorGarage> = Object.fromEntries(
  VISITOR_GARAGES.map((garage) => [garage.id, garage]),
);
