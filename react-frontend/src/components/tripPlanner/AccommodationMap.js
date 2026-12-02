import React, { useEffect, useRef } from 'react';
import useAMap from '../../hooks/useAmap';
import { createAmapView } from '../../maps/amapView';
import './AccommodationMap.css';

// Inline map for the lodging-flow accommodation confirm/suggest stages (see
// CLAUDE.md, "Planned: Lodging Flow", item #6). Renders a marker per
// candidate/suggestion; tapping one picks it, same as typing its name in chat.
const AccommodationMap = ({ locations, onSelect }) => {
  const { AMap, loaded } = useAMap();
  const mapView = useRef(null); // see maps/amapView.js
  const markersRef = useRef([]);

  useEffect(() => {
    if (!loaded || !AMap) return;

    mapView.current = createAmapView(AMap, 'accommodation-map-container', { zoom: 13 });

    return () => {
      if (mapView.current) {
        mapView.current.destroy();
        mapView.current = null;
      }
    };
  }, [loaded, AMap]);

  useEffect(() => {
    if (!mapView.current) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = [];

    const validLocations = (locations || []).filter(
      (loc) => typeof loc.Latitude === 'number' && typeof loc.Longitude === 'number'
    );
    if (!validLocations.length) return;

    validLocations.forEach((loc) => {
      markersRef.current.push(mapView.current.addMarker({
        position: [loc.Longitude, loc.Latitude],
        title: loc.Name,
        popupHtml: `<div style="padding: 5px;"><h4 style="margin: 0 0 5px 0;">${loc.Name}</h4><p style="margin: 0;">${loc.Address || ''}</p></div>`,
        onClick: () => onSelect(loc)
      }));
    });

    if (validLocations.length === 1) {
      mapView.current.centerOn([validLocations[0].Longitude, validLocations[0].Latitude], 15);
    } else {
      mapView.current.fitTo(markersRef.current);
    }
  }, [locations, loaded, onSelect]);

  return (
    <div className="accommodation-map">
      {!loaded ? (
        <div className="accommodation-map-loading">Loading map…</div>
      ) : (
        <div id="accommodation-map-container" style={{ width: '100%', height: '100%' }} />
      )}
    </div>
  );
};

export default AccommodationMap;
