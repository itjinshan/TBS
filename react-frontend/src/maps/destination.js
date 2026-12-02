// Is a trip's destination in mainland China? Decides whether its map is
// drawn with Amap (see maps/pickMapProvider.js).
//
// The spots' own Country field (sourced with each spot by DS-Service) is the
// primary signal. Coordinates are the fallback, for trips saved before spots
// carried a country and for accommodation candidates during intake, which
// have only a position.

const CHINA_COUNTRY_NAMES = new Set([
  'china',
  'mainland china',
  "people's republic of china",
  'prc',
  'cn',
  '中国',
  '中华人民共和国'
]);

// A coarse outline of mainland China's land border and coast, as [lng, lat].
// Only accurate to tens of kilometres, which is enough to tell a trip to
// Shanghai from one to Seoul, Hanoi, Almaty or Vladivostok, the nearest
// cities outside it. Hainan is included; Taiwan is not.
const MAINLAND_OUTLINE = [
  [73.5, 39.5], [74.9, 37.2], [77.8, 35.5], [79.0, 32.5], [81.0, 30.2],
  [85.0, 28.3], [88.9, 27.3], [92.0, 26.9], [97.4, 28.2], [97.5, 24.0],
  [99.5, 22.1], [101.2, 21.2], [102.2, 22.4], [105.3, 23.1], [106.7, 22.0],
  [108.0, 21.5], [108.6, 19.0], [109.5, 18.1], [111.0, 19.6], [110.5, 21.0],
  [113.5, 22.0], [117.0, 23.4], [119.0, 25.0], [119.9, 26.5], [121.0, 28.0],
  [122.0, 29.9], [122.0, 31.0], [121.9, 31.9], [120.9, 33.3], [119.5, 35.0],
  [120.4, 36.0], [122.7, 37.4], [121.0, 37.8], [121.5, 38.8], [124.2, 39.8],
  [126.0, 41.0], [128.1, 41.4], [130.6, 42.4], [131.3, 43.0], [131.0, 44.8],
  [133.0, 45.3], [134.7, 48.3], [130.7, 48.9], [127.5, 49.8], [125.0, 52.5],
  [121.5, 53.3], [119.8, 50.0], [117.8, 49.5], [116.0, 46.4], [111.9, 43.7],
  [106.0, 42.0], [100.0, 42.6], [96.5, 42.7], [95.3, 44.3], [90.9, 46.9],
  [88.0, 48.6], [87.3, 49.1], [85.5, 47.1], [82.6, 45.2], [80.1, 44.9],
  [80.8, 43.2], [79.9, 42.4], [76.2, 40.4]
];

// Hong Kong and Macau sit inside the outline above but aren't mainland
// (their maps don't fall under mainland map licensing). The Hong Kong outline
// follows the Shenzhen River, so central Shenzhen stays mainland.
const HONG_KONG_OUTLINE = [
  [113.82, 22.13], [114.45, 22.13], [114.45, 22.42], [114.25, 22.56],
  [114.10, 22.535], [114.03, 22.51], [113.93, 22.48], [113.82, 22.38]
];
const MACAU_OUTLINE = [[113.52, 22.10], [113.60, 22.10], [113.60, 22.22], [113.52, 22.22]];

// Ray casting: count how many outline edges a ray from the point crosses.
function insidePolygon([lng, lat], outline) {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = outline[i];
    const [xj, yj] = outline[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function isInMainlandChina(position) {
  return insidePolygon(position, MAINLAND_OUTLINE)
    && !insidePolygon(position, HONG_KONG_OUTLINE)
    && !insidePolygon(position, MACAU_OUTLINE);
}

// Majority vote, so one oddly filed spot (DS-Service sometimes files a
// landmark under a neighbouring area) doesn't flip the whole trip.
// `countries`: spot Country strings (missing ones are skipped).
// `positions`: [lng, lat] pairs, used only when no spot has a country.
export function isChinaDestination({ countries = [], positions = [] }) {
  const known = countries.filter((c) => typeof c === 'string' && c.trim());
  if (known.length) {
    const inChina = known.filter((c) => CHINA_COUNTRY_NAMES.has(c.trim().toLowerCase())).length;
    return inChina * 2 > known.length;
  }
  if (positions.length) {
    const inChina = positions.filter(isInMainlandChina).length;
    return inChina * 2 > positions.length;
  }
  // Nothing to go on: assume China, the product's home market, which also
  // means the licensed map.
  return true;
}

// Convenience for a generated or saved itinerary.
export function isChinaItinerary(itinerary) {
  const spots = (itinerary?.days || []).flatMap((day) => day.Spots || []);
  return isChinaDestination({
    countries: spots.map((spot) => spot.Country),
    positions: spots
      .filter((spot) => typeof spot.Latitude === 'number' && typeof spot.Longitude === 'number')
      .map((spot) => [spot.Longitude, spot.Latitude])
  });
}
