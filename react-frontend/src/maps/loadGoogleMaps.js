// One shared load of the Google Maps JS API, same pattern as
// hooks/useAmap.js's loadAMap(): the script is injected once per page and
// its callback is never removed early.
//
// Needs REACT_APP_GOOGLE_MAPS_KEY. Without it, pickMapProvider() never
// chooses Google (see isGoogleMapsConfigured), so this isn't called.
let googlePromise = null;

export const isGoogleMapsConfigured = () => !!process.env.REACT_APP_GOOGLE_MAPS_KEY;

export function loadGoogleMaps() {
  if (window.google && window.google.maps && window.google.maps.marker) {
    return Promise.resolve(window.google.maps);
  }
  if (googlePromise) return googlePromise;

  const key = process.env.REACT_APP_GOOGLE_MAPS_KEY;
  if (!key) {
    return Promise.reject(new Error('REACT_APP_GOOGLE_MAPS_KEY is not configured (see react-frontend/.env.local)'));
  }

  googlePromise = new Promise((resolve, reject) => {
    const callbackName = `googleMapsInitCallback_${Date.now()}`;
    window[callbackName] = () => {
      delete window[callbackName];
      resolve(window.google.maps);
    };

    // `marker` provides AdvancedMarkerElement, which takes arbitrary HTML
    // content — needed for the numbered day badges and emoji waypoint pins.
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${key}&v=weekly&loading=async&libraries=marker&callback=${callbackName}`;
    script.async = true;
    script.onerror = () => {
      delete window[callbackName];
      script.remove();
      googlePromise = null; // allow a later mount to retry
      reject(new Error('Google Maps script failed to load'));
    };
    document.head.appendChild(script);
  });

  return googlePromise;
}
