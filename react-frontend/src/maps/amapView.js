// Amap implementation of the map-view interface the map components draw
// through (Itinerary.js, AccommodationMap.js), so they never call a provider
// SDK directly and another provider can sit behind the same calls:
//
//   view.addMarker({ position, title, html, anchor, popupHtml, onClick })
//     -> { remove() }
//   view.addPolyline({ path, color, weight, outlineColor, showDirection })
//     -> { remove() }
//   view.fitTo(markerHandles)
//   view.centerOn(position, zoom)
//   view.destroy()
//
// Positions are [lng, lat] pairs everywhere, matching Amap's own convention
// and the marker data the components already build.
//
// `html` replaces the default pin with custom content; `anchor` says which
// point of that content sits on the coordinate ('center' for round badges,
// 'bottom' for emoji pins). `popupHtml` opens in an info window on click.

const ANCHORS = { center: 'center', bottom: 'bottom-center' };

// Same offset the components used before this file existed: the info window
// opens a little above the clicked point so it doesn't cover the marker.
const POPUP_OFFSET_Y = -30;

export function createAmapView(AMap, containerId, { zoom = 13, controls = false } = {}) {
  const map = new AMap.Map(containerId, { viewMode: '2D', zoom });

  if (controls) {
    AMap.plugin(['AMap.ControlBar', 'AMap.Scale', 'AMap.Geolocation', 'AMap.MapType'], () => {
      // Geolocation is a manual "locate me" button only. It used to fire on
      // load and center the map on the browser's real location, which has
      // nothing to do with the trip (a session routed through mainland
      // China would center a Ghent or Beijing itinerary on Kunming). The map
      // is fit to the itinerary's own markers instead (see fitTo()).
      map.addControl(new AMap.Geolocation({
        enableHighAccuracy: true,
        timeout: 10000,
        position: { bottom: '10%', right: '5%' }
      }));
      map.addControl(new AMap.ControlBar({
        showZoomBar: true,
        showControlButton: true,
        position: { top: '3%', right: '5%' }
      }));
      // Layer switching (standard / satellite, roads overlay).
      map.addControl(new AMap.MapType({
        defaultType: 0,
        showTraffic: false,
        showRoad: true,
        position: { top: '15%', right: '5%' }
      }));
    });
  }

  return {
    addMarker({ position, title, html, anchor = 'center', popupHtml, onClick }) {
      const marker = new AMap.Marker({
        position,
        title,
        map,
        ...(html ? { content: html, anchor: ANCHORS[anchor] || ANCHORS.center } : {})
      });
      const infoWindow = popupHtml
        ? new AMap.InfoWindow({ content: popupHtml, offset: new AMap.Pixel(0, POPUP_OFFSET_Y) })
        : null;
      marker.on('click', () => {
        if (infoWindow) infoWindow.open(map, position);
        if (onClick) onClick();
      });
      return { remove: () => marker.setMap(null), native: marker };
    },

    addPolyline({ path, color, weight = 6, outlineColor, showDirection = false }) {
      const polyline = new AMap.Polyline({
        path,
        strokeColor: color,
        strokeWeight: weight,
        strokeStyle: 'solid',
        ...(outlineColor ? { isOutline: true, outlineColor, borderWeight: 3 } : {}),
        showDir: showDirection,
        map
      });
      return { remove: () => polyline.setMap(null) };
    },

    fitTo(markerHandles) {
      if (markerHandles.length) map.setFitView(markerHandles.map((h) => h.native));
    },

    centerOn(position, zoomLevel) {
      map.setZoomAndCenter(zoomLevel, position);
    },

    destroy() {
      map.destroy();
    }
  };
}
