export type Garage = {
  id: number;
  name: string;
  addr: string;
  cost: number;
  hours: string;
  mgr: string;
  lat: number;
  lng: number;
  dist: number;
};

/** City of Austin Affordable Parking Program garages from the PoC audit. */
export const GARAGES: Garage[] = [
  {
    "id": 31,
    "name": "Indeed Tower Garage",
    "addr": "200 W. 6th St",
    "cost": 65,
    "hours": "Mon. - Fri. 3 p.m. - 4 a.m. / All Day Sat. - Sun.",
    "mgr": "ABM Parking",
    "lat": 30.26908,
    "lng": -97.74439,
    "dist": 93
  },
  {
    "id": 16,
    "name": "600 Congress Garage",
    "addr": "600 Congress Ave.",
    "cost": 40,
    "hours": "Mon. – Fri. 3 p.m. – 7 a.m. / All Day Sat. - Sun.",
    "mgr": "Premier Parking",
    "lat": 30.26857,
    "lng": -97.74315,
    "dist": 99
  },
  {
    "id": 17,
    "name": "816 Colorado Garage",
    "addr": "816 Colorado St.",
    "cost": 60,
    "hours": "Mon. – Fri. 4 p.m. – 7 a.m. / All Day Sat. - Sun.",
    "mgr": "Peak Parking",
    "lat": 30.27098,
    "lng": -97.74342,
    "dist": 176
  },
  {
    "id": 13,
    "name": "300 West Sixth Garage",
    "addr": "300 W. Sixth St.",
    "cost": 74,
    "hours": "Mon. – Fri. 4 p.m. – 7 a.m. / All Day Sat. - Sun.",
    "mgr": "Metropolis",
    "lat": 30.2694,
    "lng": -97.74545,
    "dist": 187
  },
  {
    "id": 27,
    "name": "Perry Brooks",
    "addr": "720 Brazos St.",
    "cost": 60,
    "hours": "Mon. – Fri. 3 p.m. – 7 a.m. / All Day Sat. - Sun. (except holidays and special events)",
    "mgr": "Peak Parking",
    "lat": 30.26911,
    "lng": -97.74124,
    "dist": 219
  },
  {
    "id": 7,
    "name": "515 Congress",
    "addr": "515 Congress Ave.",
    "cost": 40,
    "hours": "Mon. – Fri. 5 p.m. – 7 a.m. / All Day Sat. - Sun.",
    "mgr": "Reef Parking",
    "lat": 30.26757,
    "lng": -97.74247,
    "dist": 227
  },
  {
    "id": 12,
    "name": "Littlefield Garage",
    "addr": "508 Brazos St.",
    "cost": 40,
    "hours": "Mon. - Fri. 3 p.m. – 3 a.m. / All Day Sat. - Sun.",
    "mgr": "Next Level Valet",
    "lat": 30.2674,
    "lng": -97.74193,
    "dist": 268
  },
  {
    "id": 14,
    "name": "501 Congress Garage",
    "addr": "112 E. Fifth St.",
    "cost": 55,
    "hours": "Mon. – Fri. 3:30 p.m. – 7 a.m. / All Day Sat. - Sun.",
    "mgr": "Metropolis",
    "lat": 30.26709,
    "lng": -97.74205,
    "dist": 292
  },
  {
    "id": 8,
    "name": "Austin Centre Garage",
    "addr": "701 Brazos St.",
    "cost": 60,
    "hours": "Mon. – Fri. 3 p.m. – 7 a.m / All Day Sat. - Sun.",
    "mgr": "Peak Parking",
    "lat": 30.26889,
    "lng": -97.74046,
    "dist": 297
  },
  {
    "id": 23,
    "name": "405 Colorado Street Garage",
    "addr": "405 Colorado Street, Austin TX 78701",
    "cost": 65,
    "hours": "Mon. - Fri. 3 p.m. - 7 a.m. / All Day Sat. - Sun.",
    "mgr": "Brandywine Realty Trust",
    "lat": 30.26675,
    "lng": -97.74448,
    "dist": 309
  },
  {
    "id": 15,
    "name": "Frost Garage",
    "addr": "401 Congress Ave.",
    "cost": 74,
    "hours": "Mon. – Fri. 4 p.m. – 7 a.m. / All Day Sat. - Sun.",
    "mgr": "Metropolis",
    "lat": 30.26646,
    "lng": -97.74268,
    "dist": 337
  },
  {
    "id": 21,
    "name": "Capitol Garage",
    "addr": "206 E. Ninth St.",
    "cost": 35,
    "hours": "4 p.m. – 5 a.m. Mon. – Fri. / All Day Sat. - Sun.",
    "mgr": "ABM Parking",
    "lat": 30.27063,
    "lng": -97.73976,
    "dist": 384
  },
  {
    "id": 18,
    "name": "301 Congress Garage",
    "addr": "328 Brazos St.",
    "cost": 50,
    "hours": "Mon. – Fri. 4 p.m. – 6 a.m. / All Day Sat. - Sun.",
    "mgr": "Seven One Seven Parking",
    "lat": 30.26563,
    "lng": -97.74268,
    "dist": 427
  },
  {
    "id": 4,
    "name": "State of Texas Garage N",
    "addr": "300 San Antonio St.",
    "cost": 65,
    "hours": "Mon. - Sun. 4 p.m. – 3 a.m.",
    "mgr": "HBA Parking",
    "lat": 30.26711,
    "lng": -97.74871,
    "dist": 561
  },
  {
    "id": 1,
    "name": "City Hall Garage",
    "addr": "301 W. Second St.",
    "cost": 50,
    "hours": "Mon. – Fri. 1:30 p.m. – 5 a.m. / Sat. - Sun. 6 a.m. - 5 a.m. (except holidays)",
    "mgr": "CITY",
    "lat": 30.26477,
    "lng": -97.7472,
    "dist": 625
  },
  {
    "id": 19,
    "name": "101 Colorado Garage",
    "addr": "140 West Cesar Chavez St",
    "cost": 60,
    "hours": "Mon. – Fri. 4 p.m. – 5 a.m. / All Day Sat. - Sun.",
    "mgr": "ABM Parking",
    "lat": 30.26398,
    "lng": -97.74551,
    "dist": 633
  },
  {
    "id": 9,
    "name": "Austin Convention Center Garage @ 2nd Street",
    "addr": "201 E. Second St.",
    "cost": 50,
    "hours": "Mon. - Sun. 4 p.m. – 5 a.m. (except holidays)",
    "mgr": "CITY",
    "lat": 30.26361,
    "lng": -97.74244,
    "dist": 652
  },
  {
    "id": 20,
    "name": "500 W. Second Street Garage",
    "addr": "500 W. Second St.",
    "cost": 35,
    "hours": "Mon. – Fri. 4 p.m. – 5 a.m. / All Day Sat. - Sun.",
    "mgr": "ABM Parking",
    "lat": 30.26595,
    "lng": -97.74916,
    "dist": 665
  },
  {
    "id": 10,
    "name": "Austin Convention Center Garage @ 5th Street",
    "addr": "601 E. Fifth St.",
    "cost": 50,
    "hours": "Mon. - Sun. 4 p.m. – 5 a.m. (except holidays)",
    "mgr": "CITY",
    "lat": 30.26503,
    "lng": -97.73722,
    "dist": 775
  },
  {
    "id": 3,
    "name": "Waller Creek Center Garage",
    "addr": "625 E. 10th St.",
    "cost": 50,
    "hours": "Mon. - Sun. 4:45 p.m. - 5:15 a.m.",
    "mgr": "CITY",
    "lat": 30.26969,
    "lng": -97.73482,
    "dist": 835
  },
  {
    "id": 30,
    "name": "Symphony Square",
    "addr": "1111 Red River Street",
    "cost": 60,
    "hours": "Mon. - Sun. 24 hours",
    "mgr": "Peak Parking",
    "lat": 30.27199,
    "lng": -97.73492,
    "dist": 873
  },
  {
    "id": 11,
    "name": "Seaholm Garage",
    "addr": "211 Walter Seaholm Dr",
    "cost": 75,
    "hours": "Mon. - Sun. 24 hours",
    "mgr": "Metropolis",
    "lat": 30.26754,
    "lng": -97.75272,
    "dist": 909
  },
  {
    "id": 6,
    "name": "901 E. 6th St. Garage",
    "addr": "901 E. 6th St",
    "cost": 40,
    "hours": "Mon. - Fri. 4 p.m. - 5 a.m. / All Day Sat. - Sun.",
    "mgr": "Premier Parking",
    "lat": 30.26511,
    "lng": -97.7333,
    "dist": 1089
  },
  {
    "id": 32,
    "name": "Camden Rainey",
    "addr": "799 Driskill St",
    "cost": 75,
    "hours": "Mon. - Sun. 24 hours",
    "mgr": "Metropolis",
    "lat": 30.26067,
    "lng": -97.73769,
    "dist": 1119
  },
  {
    "id": 33,
    "name": "Alto",
    "addr": "924 E. Seventh St.",
    "cost": 60,
    "hours": "Mon. - Sun. 24 hours",
    "mgr": "Metropolis",
    "lat": 30.26643,
    "lng": -97.73217,
    "dist": 1137
  },
  {
    "id": 2,
    "name": "One Texas Center Garage",
    "addr": "505 Barton Springs Rd.",
    "cost": 40,
    "hours": "Mon. – Fri. 2 p.m. – 5 a.m. / Sat. - Sun. 6 a.m. - 5 a.m. (except holidays)",
    "mgr": "CITY",
    "lat": 30.25744,
    "lng": -97.74926,
    "dist": 1440
  },
  {
    "id": 28,
    "name": "Hartland Plaza Underground",
    "addr": "533 Campbell St.",
    "cost": 60,
    "hours": "Mon. – Fri. 3 p.m. – 7 a.m. / All Day Sat. - Sun.",
    "mgr": "Peak Parking",
    "lat": 30.27553,
    "lng": -97.76504,
    "dist": 2178
  },
  {
    "id": 26,
    "name": "Hartland Plaza",
    "addr": "1759 W. Sixth St.",
    "cost": 60,
    "hours": "Mon. – Fri. 3 p.m. – 7 a.m. / All Day Sat. - Sun.",
    "mgr": "Peak Parking",
    "lat": 30.2761,
    "lng": -97.76588,
    "dist": 2275
  },
  {
    "id": 25,
    "name": "1600 South First Willa Garage",
    "addr": "1600 South First Street",
    "cost": 50,
    "hours": "Mon. – Fri. 4 p.m. – 5 a.m. / All Day Sat. - Sun.",
    "mgr": "Peak Parking",
    "lat": 30.24884,
    "lng": -97.75573,
    "dist": 2571
  }
];
