import { useEffect, useState } from 'react';
import { loadAMap } from '../hooks/useAmap';
import { createAmapView } from './amapView';
import { loadGoogleMaps } from './loadGoogleMaps';
import { createGoogleView } from './googleView';

// Creates a map view (see the interface in maps/amapView.js) in the element
// with `containerId` once the provider's SDK has loaded, and destroys it on
// unmount or when the provider changes. Returns null until it's ready, and
// always for provider 'none' or null (see maps/pickMapProvider.js). The
// container element must be rendered whenever provider is 'amap' or 'google'.
//
// `options` is read only when the view is created.
const useMapView = (containerId, provider, options) => {
  const [view, setView] = useState(null);

  useEffect(() => {
    if (provider !== 'amap' && provider !== 'google') return undefined;

    let cancelled = false;
    let created = null;
    const ready = provider === 'amap'
      ? loadAMap().then((AMap) => createAmapView(AMap, containerId, options))
      : loadGoogleMaps().then((maps) => createGoogleView(maps, containerId, options));

    ready
      .then((newView) => {
        if (cancelled) {
          newView.destroy();
          return;
        }
        created = newView;
        setView(newView);
      })
      .catch((err) => console.error(err.message));

    return () => {
      cancelled = true;
      if (created) created.destroy();
      setView(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerId, provider]);

  return view;
};

export default useMapView;
