import React, { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import useMapView from '../../maps/useMapView';
import useUserRegion from '../../hooks/useUserRegion';
import { pickMapProvider } from '../../maps/pickMapProvider';
import { isChinaDestination } from '../../maps/destination';
import { isGoogleMapsConfigured } from '../../maps/loadGoogleMaps';
import { placeLabel, placeAddress } from '../../i18n/placeLabel';
import './AccommodationMap.css';

const MAP_CONTAINER_ID = 'accommodation-map-container';

// Inline map for the lodging-flow accommodation confirm/suggest stages (see
// CLAUDE.md, "Planned: Lodging Flow", item #6). Renders a marker per
// candidate/suggestion; tapping one picks it, same as typing its name in chat.
// Drawn with Amap or Google, or replaced by a notice, by the same rules as
// the Itinerary map (see maps/pickMapProvider.js) — candidates carry only a
// position, so that's what decides whether the destination is in China.
const AccommodationMap = ({ locations, onSelect }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const markersRef = useRef([]);

  const validLocations = useMemo(
    () => (locations || []).filter(
      (loc) => typeof loc.Latitude === 'number' && typeof loc.Longitude === 'number'
    ),
    [locations]
  );

  const userRegion = useUserRegion();
  const provider = pickMapProvider({
    destinationInChina: isChinaDestination({ positions: validLocations.map((loc) => [loc.Longitude, loc.Latitude]) }),
    userRegion,
    googleConfigured: isGoogleMapsConfigured()
  });
  const mapView = useMapView(MAP_CONTAINER_ID, provider, { zoom: 13 });

  // A new view starts empty; drop the previous view's marker handles.
  useEffect(() => {
    markersRef.current = [];
  }, [mapView]);

  useEffect(() => {
    if (!mapView) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = [];

    if (!validLocations.length) return;

    validLocations.forEach((loc) => {
      markersRef.current.push(mapView.addMarker({
        position: [loc.Longitude, loc.Latitude],
        title: placeLabel(loc, lang),
        popupHtml: `<div style="padding: 5px;"><h4 style="margin: 0 0 5px 0;">${placeLabel(loc, lang)}</h4><p style="margin: 0;">${placeAddress(loc, lang)}</p></div>`,
        onClick: () => onSelect(loc)
      }));
    });

    if (validLocations.length === 1) {
      mapView.centerOn([validLocations[0].Longitude, validLocations[0].Latitude], 15);
    } else {
      mapView.fitTo(markersRef.current);
    }
  }, [mapView, validLocations, onSelect, lang]);

  if (provider === 'none') {
    return (
      <div className="accommodation-map">
        <div className="accommodation-map-loading">{t('itinerary.mapUnavailable.title')}</div>
      </div>
    );
  }

  return (
    <div className="accommodation-map">
      {provider && <div id={MAP_CONTAINER_ID} style={{ width: '100%', height: '100%' }} />}
      {!mapView && <div className="accommodation-map-loading">{t('itinerary.loadingMap')}</div>}
    </div>
  );
};

export default AccommodationMap;
