import { createGoogleView } from './googleView';

// A stand-in for the google.maps namespace that records what the view does.
const makeFakeMaps = () => {
  const calls = { markers: [], polylines: [], bounds: [], map: null };
  class Map {
    constructor(el, opts) { this.el = el; this.opts = opts; calls.map = this; this.center = null; this.zoom = opts.zoom; this.fitted = null; }
    setCenter(c) { this.center = c; }
    setZoom(z) { this.zoom = z; }
    fitBounds(b, padding) { this.fitted = { points: b.points, padding }; }
  }
  class InfoWindow {
    setContent(c) { this.content = c; }
    open(opts) { this.openedOn = opts.anchor; }
    close() { this.closed = true; }
  }
  class AdvancedMarkerElement {
    constructor(opts) { Object.assign(this, opts); this.listeners = {}; calls.markers.push(this); }
    addListener(name, fn) { this.listeners[name] = fn; }
  }
  class Polyline {
    constructor(opts) { Object.assign(this, opts); calls.polylines.push(this); }
    setMap(m) { this.map = m; }
  }
  class LatLngBounds {
    constructor() { this.points = []; calls.bounds.push(this); }
    extend(p) { this.points.push(p); }
  }
  return {
    calls,
    maps: { Map, InfoWindow, Polyline, LatLngBounds, marker: { AdvancedMarkerElement }, SymbolPath: { FORWARD_OPEN_ARROW: 'arrow' } }
  };
};

beforeEach(() => {
  document.body.innerHTML = '<div id="map"></div>';
});

test('markers convert [lng, lat] to Google lat/lng and open their popup on click', () => {
  const { maps, calls } = makeFakeMaps();
  const view = createGoogleView(maps, 'map');
  const onClick = jest.fn();

  const handle = view.addMarker({ position: [-9.14, 38.72], title: 'Lisbon', popupHtml: '<b>Lisbon</b>', onClick });
  const marker = calls.markers[0];
  expect(marker.position).toEqual({ lat: 38.72, lng: -9.14 });
  expect(calls.map.opts.mapId).toBe('DEMO_MAP_ID');

  marker.listeners.click();
  expect(onClick).toHaveBeenCalled();

  handle.remove();
  expect(marker.map).toBeNull();
});

test('custom HTML is centered on the point for anchor "center", bottom for "bottom"', () => {
  const { maps, calls } = makeFakeMaps();
  const view = createGoogleView(maps, 'map');
  view.addMarker({ position: [0, 0], html: '<span>1</span>', anchor: 'center' });
  view.addMarker({ position: [0, 0], html: '<span>✈️</span>', anchor: 'bottom' });
  expect(calls.markers[0].content.style.transform).toBe('translateY(50%)');
  expect(calls.markers[1].content.style.transform).toBe('');
});

test('fitTo fits all markers, or centers and zooms on a single one', () => {
  const { maps, calls } = makeFakeMaps();
  const view = createGoogleView(maps, 'map');
  const a = view.addMarker({ position: [2.35, 48.86] });
  const b = view.addMarker({ position: [2.29, 48.86] });

  view.fitTo([a, b]);
  expect(calls.map.fitted.points).toEqual([{ lat: 48.86, lng: 2.35 }, { lat: 48.86, lng: 2.29 }]);

  view.fitTo([a]);
  expect(calls.map.center).toEqual({ lat: 48.86, lng: 2.35 });
  expect(calls.map.zoom).toBe(15);
});

test('an outlined polyline draws a wider line underneath; a dashed one hides its stroke', () => {
  const { maps, calls } = makeFakeMaps();
  const view = createGoogleView(maps, 'map');

  const outlined = view.addPolyline({ path: [[0, 0], [1, 1]], color: '#f00', weight: 6, outlineColor: '#fff' });
  expect(calls.polylines).toHaveLength(2);
  expect(calls.polylines[0].strokeWeight).toBe(10);
  expect(calls.polylines[1].path).toEqual([{ lat: 0, lng: 0 }, { lat: 1, lng: 1 }]);

  view.addPolyline({ path: [[0, 0], [1, 1]], color: '#f00', weight: 4, dashed: true });
  expect(calls.polylines[2].strokeOpacity).toBe(0);
  expect(calls.polylines[2].icons).toHaveLength(1);

  outlined.remove();
  expect(calls.polylines[0].map).toBeNull();
  expect(calls.polylines[1].map).toBeNull();
});
