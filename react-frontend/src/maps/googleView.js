// Google Maps implementation of the map-view interface documented at the top
// of maps/amapView.js. Used for overseas destinations when the visitor is
// outside mainland China (see maps/pickMapProvider.js).
//
// Positions stay [lng, lat] at the interface, as with Amap, and are converted
// to Google's { lat, lng } here.

const toLatLng = ([lng, lat]) => ({ lat, lng });

// AdvancedMarkerElement requires a map ID. Google's DEMO_MAP_ID works for
// development; a real map ID from the Cloud console can replace it.
const DEFAULT_MAP_ID = 'DEMO_MAP_ID';

// Zoom used when there's only one marker to fit, matching
// AccommodationMap.js's single-candidate zoom.
const SINGLE_MARKER_ZOOM = 15;

export function createGoogleView(maps, containerId, { zoom = 13 } = {}) {
  const map = new maps.Map(document.getElementById(containerId), {
    zoom,
    center: { lat: 0, lng: 0 }, // replaced by fitTo()/centerOn() once markers exist
    mapId: process.env.REACT_APP_GOOGLE_MAPS_MAP_ID || DEFAULT_MAP_ID,
    streetViewControl: false,
    fullscreenControl: false
  });
  // One popup shared by every marker, so opening one closes the last.
  const infoWindow = new maps.InfoWindow();

  return {
    addMarker({ position, title, html, anchor = 'center', popupHtml, onClick }) {
      let content;
      if (html) {
        content = document.createElement('div');
        content.innerHTML = html;
        // Google anchors custom content at its bottom-center. Shift it down
        // by half its height when the content's center should sit on the
        // point (round badges), matching amapView's 'center' anchor.
        if (anchor === 'center') content.style.transform = 'translateY(50%)';
      }
      const marker = new maps.marker.AdvancedMarkerElement({
        map,
        position: toLatLng(position),
        title,
        ...(content ? { content } : {})
      });
      marker.addListener('click', () => {
        if (popupHtml) {
          infoWindow.setContent(popupHtml);
          infoWindow.open({ map, anchor: marker });
        }
        if (onClick) onClick();
      });
      return {
        remove: () => { marker.map = null; },
        position
      };
    },

    addPolyline({ path, color, weight = 6, outlineColor, showDirection = false, dashed = false }) {
      const latLngPath = path.map(toLatLng);
      const lines = [];
      // Google polylines have no built-in outline, so draw a wider line in
      // the outline color underneath (the same cased-line effect amapView
      // gets from Amap's isOutline option).
      if (outlineColor && !dashed) {
        lines.push(new maps.Polyline({
          map,
          path: latLngPath,
          strokeColor: outlineColor,
          strokeWeight: weight + 4,
          strokeOpacity: 1
        }));
      }
      const icons = [];
      if (dashed) {
        icons.push({
          icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: color, scale: weight / 2 },
          offset: '0',
          repeat: `${weight * 3}px`
        });
      }
      if (showDirection) {
        icons.push({
          icon: { path: maps.SymbolPath.FORWARD_OPEN_ARROW, strokeColor: '#ffffff', scale: 2 },
          offset: '50%',
          repeat: '80px'
        });
      }
      lines.push(new maps.Polyline({
        map,
        path: latLngPath,
        strokeColor: color,
        strokeWeight: weight,
        // A dashed line is drawn entirely by its repeated dash icon.
        strokeOpacity: dashed ? 0 : 1,
        icons
      }));
      return { remove: () => lines.forEach((line) => line.setMap(null)) };
    },

    fitTo(markerHandles) {
      if (!markerHandles.length) return;
      if (markerHandles.length === 1) {
        map.setCenter(toLatLng(markerHandles[0].position));
        map.setZoom(SINGLE_MARKER_ZOOM);
        return;
      }
      const bounds = new maps.LatLngBounds();
      markerHandles.forEach((handle) => bounds.extend(toLatLng(handle.position)));
      map.fitBounds(bounds, 48);
    },

    centerOn(position, zoomLevel) {
      map.setCenter(toLatLng(position));
      map.setZoom(zoomLevel);
    },

    // Google Maps has no destroy(); closing the popup is all that's needed,
    // since the container element itself unmounts with the component.
    destroy() {
      infoWindow.close();
    }
  };
}
