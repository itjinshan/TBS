// Which map a visitor sees for a trip:
//
//   destination in mainland China         -> 'amap'   (everyone)
//   overseas, visitor in mainland China   -> 'none'   ("map coming soon")
//   overseas, visitor anywhere else       -> 'google'
//
// Mainland visitors never get Google: it's unreachable there, and maps shown
// publicly in mainland China must carry an approval number (审图号), which
// Amap's do. Amap's licensed overseas layer is a paid enterprise product, so
// until then mainland visitors planning an overseas trip get the spot list
// without a map.
//
// Also 'none' when Google isn't configured (no REACT_APP_GOOGLE_MAPS_KEY).
// null while the visitor's region is still being looked up and the
// destination alone can't decide.
export function pickMapProvider({ destinationInChina, userRegion, googleConfigured }) {
  if (destinationInChina) return 'amap';
  if (!userRegion) return null;
  if (userRegion === 'cn') return 'none';
  return googleConfigured ? 'google' : 'none';
}
