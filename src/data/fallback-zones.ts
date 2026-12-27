/** Nearby curb-zone types within 80 m of each downtown camera, from the PoC audit. Used if Socrata is unavailable. */
export const FALLBACK_ZONE_TYPES: Record<string, string[]> = {
  "6": [
    "Customer service",
    "Mobile pay",
    "Valet",
    "Paystation",
    "Commercial loading",
    "No parking"
  ],
  "33": [
    "Commercial loading",
    "Paystation",
    "No parking",
    "Customer service",
    "Mobile pay",
    "Valet"
  ],
  "34": [
    "Paystation",
    "Mobile pay",
    "Commercial loading",
    "Customer service"
  ],
  "35": [
    "Customer service",
    "Paystation",
    "ADA",
    "Mobile pay",
    "No parking"
  ],
  "39": [],
  "40": [],
  "50": [
    "Paystation",
    "No parking",
    "Commercial loading",
    "Mobile pay"
  ],
  "51": [
    "Paystation",
    "Valet",
    "Customer service",
    "No parking"
  ],
  "52": [
    "No parking",
    "Paystation",
    "Customer service",
    "Valet",
    "Commercial loading",
    "ADA"
  ],
  "56": [
    "No parking"
  ],
  "94": [],
  "106": [
    "Mobile pay",
    "Valet",
    "Customer service"
  ],
  "107": [
    "No parking",
    "Paystation",
    "Valet",
    "Passenger loading",
    "Mobile pay",
    "ADA",
    "Commercial loading"
  ],
  "108": [
    "ADA",
    "Paystation",
    "Commercial loading",
    "Mobile pay",
    "Customer service"
  ],
  "109": [
    "Mobile pay",
    "Valet",
    "ADA",
    "Paystation"
  ],
  "120": [],
  "121": [],
  "122": [],
  "127": [],
  "129": [
    "Paystation",
    "Passenger loading",
    "Customer service",
    "No parking"
  ],
  "130": [
    "No parking",
    "Commercial loading",
    "Passenger loading",
    "ADA",
    "Paystation",
    "Mobile pay"
  ],
  "131": [
    "Paystation",
    "Mobile pay",
    "Customer service",
    "No parking",
    "Commercial loading",
    "Passenger loading"
  ],
  "132": [
    "Commercial loading",
    "Valet",
    "No parking",
    "Paystation",
    "Mobile pay",
    "ADA",
    "Passenger loading",
    "Customer service"
  ],
  "133": [
    "Paystation",
    "Commercial loading",
    "Customer service",
    "Time limited",
    "ADA",
    "No parking"
  ],
  "134": [
    "Paystation",
    "Time limited",
    "Passenger loading",
    "No parking"
  ],
  "135": [
    "No parking",
    "Customer service",
    "Paystation",
    "Valet"
  ],
  "136": [
    "Paystation",
    "Passenger loading",
    "No parking",
    "Customer service",
    "Valet"
  ],
  "139": [
    "ADA",
    "Paystation",
    "Passenger loading"
  ],
  "143": [
    "No parking"
  ],
  "209": [
    "No parking",
    "Paystation",
    "Mobile pay",
    "Valet"
  ],
  "291": [
    "Paystation",
    "Customer service",
    "No parking",
    "ADA",
    "Commercial loading",
    "Valet"
  ],
  "296": [
    "No parking",
    "Commercial loading",
    "Paystation"
  ],
  "347": [
    "Mobile pay",
    "Paystation",
    "No parking",
    "Commercial loading",
    "Customer service"
  ],
  "348": [
    "Time limited",
    "Commercial loading",
    "Paystation",
    "Customer service",
    "No parking"
  ],
  "349": [
    "Commercial loading",
    "Paystation",
    "Customer service",
    "No parking",
    "Valet"
  ],
  "350": [
    "Valet",
    "No parking",
    "Mobile pay"
  ],
  "351": [
    "Paystation",
    "Mobile pay",
    "Passenger loading",
    "No parking"
  ],
  "352": [
    "Paystation",
    "No parking",
    "Mobile pay"
  ],
  "353": [
    "Paystation",
    "Mobile pay",
    "No parking"
  ],
  "354": [
    "ADA",
    "Paystation",
    "Commercial loading",
    "No parking"
  ],
  "355": [
    "Paystation",
    "ADA",
    "Commercial loading",
    "Valet",
    "Customer service",
    "No parking",
    "Time limited",
    "Passenger loading"
  ],
  "357": [
    "No parking",
    "Customer service",
    "Paystation",
    "Passenger loading",
    "Mobile pay",
    "Commercial loading"
  ],
  "358": [
    "Paystation",
    "No parking",
    "Commercial loading"
  ],
  "528": [],
  "540": [
    "Customer service",
    "Valet",
    "Paystation"
  ],
  "545": [
    "ADA",
    "No parking",
    "Paystation"
  ],
  "555": [
    "Paystation"
  ],
  "559": [
    "No parking",
    "Paystation",
    "ADA",
    "Commercial loading"
  ],
  "560": [
    "Commercial loading",
    "Paystation",
    "Customer service"
  ],
  "561": [
    "Mobile pay",
    "No parking",
    "Valet",
    "Paystation",
    "ADA"
  ],
  "562": [
    "Valet",
    "No parking",
    "Paystation",
    "Mobile pay"
  ],
  "563": [
    "Paystation",
    "Customer service",
    "Mobile pay",
    "No parking"
  ],
  "564": [
    "Paystation",
    "Passenger loading",
    "Customer service",
    "Valet",
    "No parking",
    "Commercial loading"
  ],
  "565": [
    "Paystation",
    "Mobile pay",
    "Customer service"
  ],
  "566": [
    "Commercial loading",
    "Paystation",
    "No parking",
    "Valet"
  ],
  "567": [
    "Commercial loading",
    "Paystation"
  ],
  "582": [
    "No parking",
    "Customer service"
  ],
  "585": [
    "Paystation",
    "ADA",
    "Commercial loading"
  ],
  "588": [],
  "674": [
    "No parking",
    "Mobile pay"
  ],
  "675": [
    "Paystation",
    "Mobile pay",
    "Customer service"
  ],
  "687": [
    "ADA",
    "Customer service",
    "Paystation",
    "No parking",
    "Mobile pay"
  ],
  "691": [],
  "786": [
    "Paystation",
    "No parking",
    "Commercial loading"
  ],
  "791": [
    "Paystation",
    "No parking",
    "Commercial loading",
    "ADA"
  ],
  "1274": [
    "Commercial loading",
    "Customer service",
    "Mobile pay",
    "Unrestricted",
    "No parking"
  ],
  "1294": [
    "Paystation",
    "ADA"
  ],
  "1356": [
    "Paystation",
    "No parking"
  ],
  "1389": [
    "No parking",
    "Valet",
    "Customer service",
    "Mobile pay",
    "Paystation",
    "ADA",
    "Time limited"
  ],
  "1426": [
    "No parking",
    "Paystation",
    "Valet"
  ],
  "1427": [
    "No parking",
    "Paystation",
    "Commercial loading"
  ],
  "1428": [
    "Valet",
    "Paystation",
    "No parking",
    "Commercial loading"
  ],
  "1440": [
    "No parking"
  ],
  "1441": [],
  "1447": [
    "No parking"
  ],
  "1463": [
    "No parking",
    "Paystation",
    "Customer service"
  ],
  "1497": [
    "Paystation",
    "Passenger loading",
    "No parking"
  ],
  "1498": [
    "Paystation"
  ],
  "1504": [
    "No parking",
    "Commercial loading",
    "ADA",
    "Paystation",
    "Passenger loading",
    "Valet",
    "Customer service"
  ],
  "1505": [
    "Mobile pay",
    "Passenger loading"
  ],
  "1520": [
    "Commercial loading",
    "Paystation",
    "ADA",
    "Residential permit"
  ],
  "1532": [
    "Commercial loading"
  ]
};
