import { useEffect, useState } from 'react';

const useAMap = () => {
  const [AMap, setAMap] = useState(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (window.AMap) {
      setAMap(window.AMap);
      setLoaded(true);
      return;
    }

    const key = process.env.REACT_APP_AMAP_KEY;
    if (!key) {
      console.error('REACT_APP_AMAP_KEY is not configured (see react-frontend/.env.local)');
      return;
    }

    // Required since Amap's 2021 JS API security policy — must be set on
    // window before the script tag below loads.
    window._AMapSecurityConfig = { securityJsCode: process.env.REACT_APP_AMAP_SECURITY_JS_CODE || '' };

    const callbackName = `amapInitCallback_${Date.now()}`;
    window[callbackName] = () => {
      setAMap(window.AMap);
      setLoaded(true);
      delete window[callbackName];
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
    // AMap.Scale/AMap.MapType are preloaded here for the same reason:
    // Itinerary.js also requests them through AMap.plugin([...]), but without
    // the preload that callback threw "AMap.MapType is not a constructor"
    // once this hook became the only loader (the static index.html tag was
    // removed).
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${key}&plugin=AMap.Marker,AMap.InfoWindow,AMap.Geolocation,AMap.ControlBar,AMap.Polyline,AMap.Scale,AMap.MapType&callback=${callbackName}`;
    script.async = true;
    script.onerror = () => {
      console.error('AMap script failed to load');
      delete window[callbackName];
    };
    document.head.appendChild(script);

    return () => {
      if (window[callbackName]) {
        delete window[callbackName];
      }
    };
  }, []);

  return { AMap, loaded };
};

export default useAMap;