import { useEffect, useState } from 'react';

// One shared load of the Amap JS SDK for the whole app. Every map component
// (Itinerary.js, AccommodationMap.js) calls useAMap(), and React's StrictMode
// mounts each one twice in development. Loading per hook instance meant a
// remount could delete the load callback before the script finished ("Can not
// find callback") and then inject the SDK a second time ("WebGLRender is not
// a constructor"). Caching the promise here means the script is injected once
// and its callback is never removed.
let amapPromise = null;

function loadAMap() {
  if (window.AMap) return Promise.resolve(window.AMap);
  if (amapPromise) return amapPromise;

  const key = process.env.REACT_APP_AMAP_KEY;
  if (!key) {
    return Promise.reject(new Error('REACT_APP_AMAP_KEY is not configured (see react-frontend/.env.local)'));
  }

  amapPromise = new Promise((resolve, reject) => {
    // Required since Amap's 2021 JS API security policy — must be set on
    // window before the script tag below loads.
    window._AMapSecurityConfig = { securityJsCode: process.env.REACT_APP_AMAP_SECURITY_JS_CODE || '' };

    const callbackName = `amapInitCallback_${Date.now()}`;
    window[callbackName] = () => {
      delete window[callbackName];
      resolve(window.AMap);
    };

    // AMap.Polyline is loaded here (not via Itinerary.js's own dynamic
    // AMap.plugin([...]) call) so it's guaranteed available synchronously
    // the moment `loaded` becomes true — Itinerary.js's map-init effect
    // calls updateMarkers() immediately after its own AMap.plugin([...])
    // call, without waiting for that call's async callback, so a plugin
    // only loaded there would race and be undefined on first mount. Real
    // route *paths* are fetched from the backend (POST /trip/route, see
    // Node/Services/amapRouting.js) rather than computed by an AMap JS
    // routing plugin here — this key is JS-API-only and can't authorize
    // those lookups itself (confirmed live: AMap.Driving/Walking/Transfer
    // all failed with INVALID_USER_SCODE against it); Polyline just draws
    // whatever path the backend returns.
    // AMap.Scale/AMap.MapType are preloaded for the same reason: Itinerary.js
    // also requests them through AMap.plugin([...]), but without the preload
    // that callback threw "AMap.MapType is not a constructor" once this hook
    // became the only loader (the static index.html tag was removed).
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${key}&plugin=AMap.Marker,AMap.InfoWindow,AMap.Geolocation,AMap.ControlBar,AMap.Polyline,AMap.Scale,AMap.MapType&callback=${callbackName}`;
    script.async = true;
    script.onerror = () => {
      delete window[callbackName];
      script.remove();
      amapPromise = null; // allow a later mount to retry
      reject(new Error('AMap script failed to load'));
    };
    document.head.appendChild(script);
  });

  return amapPromise;
}

const useAMap = () => {
  const [AMap, setAMap] = useState(window.AMap || null);
  const [loaded, setLoaded] = useState(!!window.AMap);

  useEffect(() => {
    let cancelled = false;
    loadAMap()
      .then((amap) => {
        if (cancelled) return;
        setAMap(amap);
        setLoaded(true);
      })
      .catch((err) => console.error(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  return { AMap, loaded };
};

export default useAMap;
