export type Camera = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  dist: number;
};

/** Audited Austin traffic cameras used by Curb Check, including South Congress and West 6th. */
export const CAMERAS: Camera[] = [
  {
    "id": "564",
    "name": "7TH ST / COLORADO ST",
    "lat": 30.26935,
    "lng": -97.74377,
    "dist": 27
  },
  {
    "id": "559",
    "name": "8TH ST / COLORADO ST",
    "lat": 30.27027,
    "lng": -97.74342,
    "dist": 97
  },
  {
    "id": "1389",
    "name": "6TH ST / COLORADO ST",
    "lat": 30.26842,
    "lng": -97.74412,
    "dist": 125
  },
  {
    "id": "133",
    "name": "6TH ST / CONGRESS AVE",
    "lat": 30.26807,
    "lng": -97.74281,
    "dist": 162
  },
  {
    "id": "132",
    "name": "6TH ST / LAVACA ST",
    "lat": 30.26877,
    "lng": -97.74508,
    "dist": 180
  },
  {
    "id": "560",
    "name": "COLORADO ST / 9TH ST",
    "lat": 30.27124,
    "lng": -97.74306,
    "dist": 209
  },
  {
    "id": "562",
    "name": "5TH ST / COLORADO ST",
    "lat": 30.26748,
    "lng": -97.74447,
    "dist": 233
  },
  {
    "id": "354",
    "name": "5TH ST / CONGRESS AVE",
    "lat": 30.26712,
    "lng": -97.74317,
    "dist": 256
  },
  {
    "id": "585",
    "name": "GUADALUPE ST / 8TH ST",
    "lat": 30.27087,
    "lng": -97.74559,
    "dist": 259
  },
  {
    "id": "353",
    "name": "5TH ST / LAVACA ST",
    "lat": 30.2678,
    "lng": -97.74554,
    "dist": 265
  },
  {
    "id": "351",
    "name": "6TH ST / GUADALUPE ST",
    "lat": 30.26902,
    "lng": -97.74626,
    "dist": 269
  },
  {
    "id": "33",
    "name": "SAN JACINTO BLVD / 7TH ST (OMNI - SOUTHWEST)",
    "lat": 30.26869,
    "lng": -97.74069,
    "dist": 281
  },
  {
    "id": "1294",
    "name": "GUADALUPE ST / 9TH ST",
    "lat": 30.27182,
    "lng": -97.74523,
    "dist": 316
  },
  {
    "id": "567",
    "name": "COLORADO ST / 10TH ST",
    "lat": 30.27217,
    "lng": -97.74274,
    "dist": 317
  },
  {
    "id": "34",
    "name": "SAN JACINTO BLVD / 7TH ST (OMNI - SOUTHEAST)",
    "lat": 30.2686,
    "lng": -97.74023,
    "dist": 326
  },
  {
    "id": "35",
    "name": "SAN JACINTO BLVD / 7TH ST (OMNI - NORTH)",
    "lat": 30.26917,
    "lng": -97.74004,
    "dist": 333
  },
  {
    "id": "352",
    "name": "5TH ST / GUADALUPE ST",
    "lat": 30.26809,
    "lng": -97.74663,
    "dist": 334
  },
  {
    "id": "135",
    "name": "5TH ST / BRAZOS ST",
    "lat": 30.26676,
    "lng": -97.74184,
    "dist": 335
  },
  {
    "id": "561",
    "name": "COLORADO ST / 4TH ST",
    "lat": 30.26657,
    "lng": -97.74481,
    "dist": 339
  },
  {
    "id": "131",
    "name": "7TH ST / SAN JACINTO BLVD",
    "lat": 30.26829,
    "lng": -97.74004,
    "dist": 355
  },
  {
    "id": "130",
    "name": "LAVACA ST / 4TH ST",
    "lat": 30.26688,
    "lng": -97.74587,
    "dist": 362
  },
  {
    "id": "687",
    "name": "8TH ST / SAN JACINTO BLVD",
    "lat": 30.26924,
    "lng": -97.73969,
    "dist": 366
  },
  {
    "id": "355",
    "name": "6TH ST / SAN JACINTO BLVD",
    "lat": 30.2674,
    "lng": -97.74037,
    "dist": 374
  },
  {
    "id": "139",
    "name": "GUADALUPE ST / 4TH ST",
    "lat": 30.26718,
    "lng": -97.74696,
    "dist": 414
  },
  {
    "id": "127",
    "name": "CONGRESS AVE / 11TH ST",
    "lat": 30.27275,
    "lng": -97.7411,
    "dist": 438
  },
  {
    "id": "566",
    "name": "COLORADO ST / 3RD ST",
    "lat": 30.2656,
    "lng": -97.74515,
    "dist": 451
  },
  {
    "id": "6",
    "name": "LAVACA ST / 3RD ST",
    "lat": 30.26606,
    "lng": -97.74603,
    "dist": 467
  },
  {
    "id": "349",
    "name": "6TH ST / NUECES ST",
    "lat": 30.26963,
    "lng": -97.74842,
    "dist": 473
  },
  {
    "id": "1498",
    "name": "4TH ST / SAN ANTONIO ST",
    "lat": 30.26746,
    "lng": -97.74807,
    "dist": 489
  },
  {
    "id": "291",
    "name": "BRAZOS ST / 3RD ST",
    "lat": 30.26488,
    "lng": -97.74251,
    "dist": 512
  },
  {
    "id": "350",
    "name": "5TH ST / NUECES ST",
    "lat": 30.26868,
    "lng": -97.74878,
    "dist": 513
  },
  {
    "id": "52",
    "name": "CONGRESS AVE / 2ND ST (AUSTONIAN - NORTHWEST)",
    "lat": 30.26492,
    "lng": -97.74489,
    "dist": 515
  },
  {
    "id": "136",
    "name": "5TH ST / TRINITY ST",
    "lat": 30.26613,
    "lng": -97.73968,
    "dist": 517
  },
  {
    "id": "51",
    "name": "CONGRESS AVE / 2ND ST (AUSTONIAN - SOUTHWEST)",
    "lat": 30.26459,
    "lng": -97.74489,
    "dist": 551
  },
  {
    "id": "563",
    "name": "COLORADO ST / 2ND ST",
    "lat": 30.26468,
    "lng": -97.74551,
    "dist": 559
  },
  {
    "id": "109",
    "name": "CONGRESS AVE / 2ND ST",
    "lat": 30.26432,
    "lng": -97.74419,
    "dist": 569
  },
  {
    "id": "1497",
    "name": "3RD ST / SAN ANTONIO ST",
    "lat": 30.26654,
    "lng": -97.74843,
    "dist": 570
  },
  {
    "id": "540",
    "name": "LAVACA ST / 2ND ST",
    "lat": 30.265,
    "lng": -97.74659,
    "dist": 572
  },
  {
    "id": "108",
    "name": "GUADALUPE ST / 2ND ST",
    "lat": 30.26529,
    "lng": -97.74767,
    "dist": 608
  },
  {
    "id": "555",
    "name": "12TH ST / GUADALUPE ST",
    "lat": 30.27485,
    "lng": -97.74412,
    "dist": 609
  },
  {
    "id": "1504",
    "name": "5TH ST / NECHES ST",
    "lat": 30.26584,
    "lng": -97.73859,
    "dist": 616
  },
  {
    "id": "1428",
    "name": "100 BLK NECHES ST",
    "lat": 30.26528,
    "lng": -97.73884,
    "dist": 640
  },
  {
    "id": "691",
    "name": "12TH ST / SAN JACINTO BLVD",
    "lat": 30.2732,
    "lng": -97.73824,
    "dist": 659
  },
  {
    "id": "107",
    "name": "SAN JACINTO BLVD / 2ND ST",
    "lat": 30.26364,
    "lng": -97.74179,
    "dist": 661
  },
  {
    "id": "565",
    "name": "CESAR CHAVEZ ST / COLORADO ST",
    "lat": 30.26376,
    "lng": -97.74586,
    "dist": 667
  },
  {
    "id": "106",
    "name": "CESAR CHAVEZ ST / LAVACA ST",
    "lat": 30.26407,
    "lng": -97.74694,
    "dist": 678
  },
  {
    "id": "1426",
    "name": "200 BLK TRINITY ST",
    "lat": 30.26387,
    "lng": -97.7405,
    "dist": 679
  },
  {
    "id": "296",
    "name": "7TH ST / RED RIVER ST",
    "lat": 30.2674,
    "lng": -97.73682,
    "dist": 679
  },
  {
    "id": "134",
    "name": "6TH ST / RED RIVER ST",
    "lat": 30.26648,
    "lng": -97.73719,
    "dist": 688
  },
  {
    "id": "348",
    "name": "6TH ST / WEST AVE",
    "lat": 30.2703,
    "lng": -97.75059,
    "dist": 688
  },
  {
    "id": "50",
    "name": "CESAR CHAVEZ ST / BRAZOS ST (BRAZOS GARAGE)",
    "lat": 30.26309,
    "lng": -97.74307,
    "dist": 702
  },
  {
    "id": "347",
    "name": "5TH ST / WEST AVE",
    "lat": 30.26931,
    "lng": -97.75095,
    "dist": 716
  },
  {
    "id": "357",
    "name": "5TH ST / RED RIVER ST",
    "lat": 30.26553,
    "lng": -97.73749,
    "dist": 720
  },
  {
    "id": "129",
    "name": "RED RIVER ST / 10TH ST",
    "lat": 30.27023,
    "lng": -97.73577,
    "dist": 748
  },
  {
    "id": "675",
    "name": "CESAR CHAVEZ ST / SAN ANTONIO ST",
    "lat": 30.26466,
    "lng": -97.74912,
    "dist": 754
  },
  {
    "id": "786",
    "name": "CESAR CHAVEZ ST / SAN JACINTO BLVD",
    "lat": 30.26269,
    "lng": -97.7421,
    "dist": 758
  },
  {
    "id": "209",
    "name": "RED RIVER ST / 4TH ST",
    "lat": 30.26463,
    "lng": -97.73784,
    "dist": 760
  },
  {
    "id": "1427",
    "name": "100 BLK TRINITY ST",
    "lat": 30.26273,
    "lng": -97.74092,
    "dist": 782
  },
  {
    "id": "1520",
    "name": "12TH ST / RIO GRANDE ST",
    "lat": 30.27576,
    "lng": -97.74736,
    "dist": 799
  },
  {
    "id": "1505",
    "name": "CESAR CHAVEZ ST / NUECES ST",
    "lat": 30.26498,
    "lng": -97.75022,
    "dist": 811
  },
  {
    "id": "791",
    "name": "CESAR CHAVEZ ST / TRINITY ST",
    "lat": 30.2624,
    "lng": -97.74107,
    "dist": 813
  },
  {
    "id": "1463",
    "name": "600 BLK E 10TH ST",
    "lat": 30.26993,
    "lng": -97.73475,
    "dist": 842
  },
  {
    "id": "39",
    "name": "CESAR CHAVEZ ST / SAN JACINTO BLVD (FOUR SEASONS - WEST)",
    "lat": 30.26181,
    "lng": -97.74283,
    "dist": 847
  },
  {
    "id": "1532",
    "name": "4TH ST / SABINE ST",
    "lat": 30.26436,
    "lng": -97.73679,
    "dist": 854
  },
  {
    "id": "40",
    "name": "CESAR CHAVEZ ST / SAN JACINTO BLVD (FOUR SEASONS - EAST)",
    "lat": 30.26168,
    "lng": -97.7424,
    "dist": 864
  },
  {
    "id": "545",
    "name": "12TH ST / RED RIVER ST",
    "lat": 30.27232,
    "lng": -97.73505,
    "dist": 874
  },
  {
    "id": "143",
    "name": "7TH ST / 35 SVRD",
    "lat": 30.26682,
    "lng": -97.73467,
    "dist": 896
  },
  {
    "id": "358",
    "name": "6TH ST / 35 SVRD",
    "lat": 30.26588,
    "lng": -97.735,
    "dist": 905
  },
  {
    "id": "120",
    "name": "15TH ST / CONGRESS AVE",
    "lat": 30.27692,
    "lng": -97.73949,
    "dist": 920
  },
  {
    "id": "528",
    "name": "15TH ST / LAVACA ST",
    "lat": 30.27761,
    "lng": -97.74193,
    "dist": 925
  },
  {
    "id": "56",
    "name": "GUADALUPE ST / 15TH ST",
    "lat": 30.2779,
    "lng": -97.743,
    "dist": 946
  },
  {
    "id": "1441",
    "name": "4TH ST / 35 SVRD (SB)",
    "lat": 30.26403,
    "lng": -97.73572,
    "dist": 956
  },
  {
    "id": "582",
    "name": "CESAR CHAVEZ ST / RED RIVER ST",
    "lat": 30.26178,
    "lng": -97.73879,
    "dist": 960
  },
  {
    "id": "1447",
    "name": "15TH ST / SAN JACINTO BLVD",
    "lat": 30.27623,
    "lng": -97.73711,
    "dist": 977
  },
  {
    "id": "1356",
    "name": "IH 35 SVRD / 6TH ST",
    "lat": 30.26564,
    "lng": -97.7342,
    "dist": 986
  },
  {
    "id": "121",
    "name": "15TH ST / TRINITY ST",
    "lat": 30.27594,
    "lng": -97.73603,
    "dist": 1022
  },
  {
    "id": "1440",
    "name": "IH 35 SVRD / 4TH ST (NB)",
    "lat": 30.2638,
    "lng": -97.73483,
    "dist": 1040
  },
  {
    "id": "122",
    "name": "15TH ST / RED RIVER ST",
    "lat": 30.27562,
    "lng": -97.73485,
    "dist": 1081
  },
  {
    "id": "588",
    "name": "CESAR CHAVEZ ST / 35 SVRD",
    "lat": 30.26123,
    "lng": -97.73676,
    "dist": 1115
  },
  {
    "id": "94",
    "name": "LAMAR BLVD / 12TH ST",
    "lat": 30.2769,
    "lng": -97.7514,
    "dist": 1127
  },
  {
    "id": "674",
    "name": "CESAR CHAVEZ ST / 35 SVRD",
    "lat": 30.261,
    "lng": -97.73579,
    "dist": 1193
  },
  {
    "id": "1274",
    "name": "CESAR CHAVEZ ST / SAN MARCOS ST",
    "lat": 30.26059,
    "lng": -97.73461,
    "dist": 1299
  },
  {
    "id": "345",
    "name": "6TH ST / BLANCO ST",
    "lat": 30.272749,
    "lng": -97.757126,
    "dist": 1504
  },
  {
    "id": "124",
    "name": "CONGRESS AVE / ELIZABETH ST",
    "lat": 30.248924,
    "lng": -97.749939,
    "dist": 2204
  },
  {
    "id": "435",
    "name": "CONGRESS AVE / ANNIE ST",
    "lat": 30.246094,
    "lng": -97.750969,
    "dist": 2533
  }
];

export const CAMERA_BY_ID: Record<string, Camera> = Object.fromEntries(
  CAMERAS.map((camera) => [camera.id, camera]),
);

export const CAMERA_IDS = new Set(CAMERAS.map((camera) => camera.id));
