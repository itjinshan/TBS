import React, { useState, useEffect, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import useAMap from '../../hooks/useAmap';
import PropTypes from "prop-types";
import { connect } from "react-redux";
import withRouter from "../../utils/withRouter";
import { sendRefinementMessage, fetchSimilarSpots, sendDirectSwap, sendDirectMove } from "../../actions/tripAction";
import ItineraryChatPanel from './ItineraryChatPanel';
import { dayColor } from './dayColors';
import { DndContext, useDroppable, useSensor, useSensors, PointerSensor, closestCenter, pointerWithin } from '@dnd-kit/core';
import { SortableContext, useSortable, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import './Itinerary.css';
// fallback photos, keyed by the placeholder `Photo` value the backend
// assigns when a real per-spot photo lookup (Services/spotPhotos.js) found
// nothing, or when the fallback itinerary generator ran instead
import HawaiiWall from "../../images/hawaii-wall.jpg";
import KyotoWall from "../../images/Kyoto-wall.jpg";
import NYWall from "../../images/ny-wall.jpg";
import ShanghaiWall from "../../images/Shanghai-wall.jpg";

// Kept in sync with ItineraryChatPanel.css's .itin-chat-panel.open/.collapsed
// widths — the container below is shrunk by exactly this much so the two
// never overlap or gap.
const CHAT_PANEL_WIDTH = 380;
const CHAT_PANEL_COLLAPSED_WIDTH = 56;

const PLACEHOLDER_PHOTOS = {
  hawaii: HawaiiWall,
  kyoto: KyotoWall,
  ny: NYWall,
  shanghai: ShanghaiWall
};

// A single photo value is either a live Amap photo URL or one of the
// placeholder keys above — resolve whichever it is, defaulting to the
// Hawaii placeholder if it's neither (e.g. missing on an older saved trip).
function resolveSpotPhoto(photo) {
  if (!photo) return HawaiiWall;
  if (/^https?:\/\//.test(photo)) return photo;
  return PLACEHOLDER_PHOTOS[photo] || HawaiiWall;
}

// spot.Photos (plural) is the current field — an array of live Amap URLs or
// placeholder keys (Services/spotPhotos.js's findSpotPhotos()). spot.Photo
// (singular) only remains on trips saved before Photos existed — wrapped
// into a one-item list here so both shapes render through the same
// carousel below (see CLAUDE.md, "Multiple photos per spot").
function spotPhotoList(spot) {
  const raw = (spot.Photos && spot.Photos.length) ? spot.Photos : [spot.Photo];
  return raw.map(resolveSpotPhoto);
}

// A spot card's photo, with prev/next arrow-key and click navigation when
// there's more than one. Keyed by spot.Name in the parent .map (below), so
// swapping a spot for a different one remounts this with a fresh index
// rather than carrying over a stale position.
function SpotPhotoCarousel({ photos, alt }) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const hasMultiple = photos.length > 1;

  const go = (delta) => setIndex((i) => (i + delta + photos.length) % photos.length);

  const handleKeyDown = (e) => {
    if (!hasMultiple) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
  };

  return (
    <div
      className="spot-photo-carousel"
      tabIndex={hasMultiple ? 0 : undefined}
      onKeyDown={handleKeyDown}
    >
      <img src={photos[index]} alt={alt} />
      {hasMultiple && (
        <>
          <button
            type="button"
            className="spot-photo-nav spot-photo-nav-prev"
            onClick={() => go(-1)}
            aria-label={t('itinerary.photoPrev')}
          >
            ‹
          </button>
          <button
            type="button"
            className="spot-photo-nav spot-photo-nav-next"
            onClick={() => go(1)}
            aria-label={t('itinerary.photoNext')}
          >
            ›
          </button>
          <span className="spot-photo-count">
            {t('itinerary.photoCount', { current: index + 1, total: photos.length })}
          </span>
        </>
      )}
    </div>
  );
}

// Prefers the Chinese counterpart when one exists and the site is currently
// in Chinese, falling back to the English value otherwise — same
// graceful-degradation contract the backend fields themselves follow (see
// DS-Service's DestinationSpot.SpotNameZh), since older spots/trips
// predating this field simply won't have a Zh value.
function localized(isZh, zhValue, enValue) {
  return (isZh && zhValue) || enValue;
}

// Drag-and-drop ids (see CLAUDE.md, "Drag-and-drop reordering of spot
// cards") — a spot card's id encodes which day it's currently in, not just
// its name, since the same dnd-kit id needs to stay stable across a
// cross-day move (the card's key changes day without changing identity)
// and the '::' separator can't collide with a real spot name. Day
// containers get their own id so a day with zero spots (or a drop past the
// last card) still has somewhere droppable to land on.
function spotDragId(dayNumber, spotName) {
  return `${dayNumber}::${spotName}`;
}
function dayContainerId(dayNumber) {
  return `day-container-${dayNumber}`;
}
function parseSpotDragId(id) {
  const [dayNumberStr, ...nameParts] = String(id).split('::');
  return { dayNumber: Number(dayNumberStr), spotName: nameParts.join('::') };
}

// Wraps one spot-card-block as a sortable drag source — only the small
// grip handle (not the whole card) carries the drag listeners, so the
// photo carousel's arrow/click navigation and the similar-spots row's own
// click handlers underneath keep working untouched (see CLAUDE.md: this
// was a deliberate choice over whole-card dragging). `children` is the
// existing spot-card-block content, rendered as-is around the handle.
function SortableSpotCard({ id, children }) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1
  };

  return (
    <div ref={setNodeRef} style={style} className="spot-card-block">
      <button
        type="button"
        className="spot-drag-handle"
        aria-label={t('itinerary.dragHandle')}
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>
      {children}
    </div>
  );
}

// A day's spot-card list, droppable even when empty (dropping past the
// last card, or into a day with no spots yet, both land here rather than
// needing an existing card to drop onto) — see CLAUDE.md: wraps the
// existing SortableContext of per-spot ids inside one outer droppable zone
// per day.
function DroppableDaySpots({ dayNumber, itemIds, children }) {
  const { setNodeRef, isOver } = useDroppable({ id: dayContainerId(dayNumber) });
  return (
    <SortableContext id={dayContainerId(dayNumber)} items={itemIds} strategy={verticalListSortingStrategy}>
      <div ref={setNodeRef} className={`spot-cards${isOver ? ' spot-cards-drag-over' : ''}`}>
        {children}
      </div>
    </SortableContext>
  );
}

// Spot-only fallback for a day with no Route at all — e.g.
// fallbackItinerary.js's output, which predates the Route field and never
// sets one. Same marker shape this file used for every day before route
// markers existed.
function daySpotsToMarkers(day, isZh) {
  return day.Spots.map((spot, index) => ({
    id: `${day.DayNumber}-spot-${spot.Name}`,
    type: 'spot',
    position: [spot.Longitude, spot.Latitude],
    title: localized(isZh, spot.NameZh, spot.Name),
    content: localized(isZh, spot.StreetAddressZh, spot.StreetAddress),
    dayNumber: day.DayNumber,
    order: index + 1
  }));
}

function toWaypointMarker(stop, dayNumber, order, isZh) {
  return {
    id: `${stop.Type}-${stop.Name}-${stop.Latitude}-${stop.Longitude}`,
    type: stop.Type, // 'arrival' | 'accommodation' | 'spot' | 'departure'
    position: [stop.Longitude, stop.Latitude],
    title: localized(isZh, stop.NameZh, stop.Name),
    content: localized(isZh, stop.AddressZh, stop.Address),
    dayNumber,
    order // 1-based visit order among dayNumber's spot stops; undefined for non-spot types
  };
}

// Builds one marker per unique waypoint across the whole itinerary — fed
// from each day's Route (arrival/accommodation/spot/departure, in true
// visiting order — see itineraryPlanner.js's buildRoute()), not just
// Spots, per CLAUDE.md's "Reflect the itinerary's full route..." backlog
// item. Accommodation can appear verbatim in more than one day's Route
// array (the same hotel bookends both day N's end and day N+1's start) —
// deduped to one marker per unique waypoint so a multi-day trip doesn't
// stack duplicate pins on the same hotel; the day-by-day polylines built
// alongside this (see updateMarkers()) still connect through the shared
// point correctly, since each day's line is built independently from that
// day's own Route array, not from this deduped list.
function routeToMarkers(itinerary, isZh) {
  if (!itinerary) return [];
  const seen = new Set();
  const markers = [];
  itinerary.days.forEach((day) => {
    const stops = day.Route && day.Route.length ? day.Route : null;
    if (!stops) {
      markers.push(...daySpotsToMarkers(day, isZh));
      return;
    }
    let spotOrder = 0;
    stops.forEach((stop) => {
      if (typeof stop.Latitude !== 'number' || typeof stop.Longitude !== 'number') return;
      if (stop.Type === 'spot') spotOrder += 1;
      const marker = toWaypointMarker(stop, day.DayNumber, stop.Type === 'spot' ? spotOrder : undefined, isZh);
      if (seen.has(marker.id)) return;
      seen.add(marker.id);
      markers.push(marker);
    });
  });
  return markers;
}

// Custom marker content (in place of AMap's default pin) so
// arrival/accommodation/departure waypoints read as visually distinct from
// regular spot stops (which get their own per-day colored/numbered badge —
// see dayColors.js).
const WAYPOINT_ICONS = { arrival: '✈️', accommodation: '🏨', departure: '🛫' };

// Mirrors itineraryPlanner.js's DEFAULT_TRANSPORT_MODE — an itinerary from
// before the transportMode field flowed through to the client (or the
// fallback-itinerary path, which doesn't collect it) falls back the same way
// the backend's own day-arrangement math already does.
const DEFAULT_TRANSPORT_MODE = 'public_transit';

// Real navigation path for one leg (a pair of consecutive Route stops),
// fetched from the backend rather than computed by an AMap JS routing
// plugin client-side — the frontend's Amap key is JS-API-only (see
// useAmap.js) and can't authorize AMap.Driving/Walking/Transfer's lookups
// itself (confirmed live: all three failed with INVALID_USER_SCODE against
// it), so POST /trip/route proxies the same request through the backend's
// AMAP_WEB_SERVICE_KEY instead (Node/Services/amapRouting.js). Resolves
// null (never throws) on any failure, mirroring findSpotPhoto()'s
// null-on-failure contract — a leg that can't be routed just doesn't draw,
// same as an unresolved spot photo just shows a placeholder.
function fetchRoutePath(origin, destination, transportMode, city) {
  return axios
    .post('/trip/route', { origin, destination, transportMode, city })
    .then((res) => res.data.path || null)
    .catch(() => null);
}

// Candidates with no real coordinates (the unverified fallback pair — see
// APIs/trip.js's fallbackSuggestions()) aren't plottable; same "leave it
// out of the map, not the chat list" pattern buildRoute() already uses for
// unverified route bookends server-side.
function accommodationCandidatesToMarkers(candidates) {
  return (candidates || [])
    .filter((c) => typeof c.Latitude === 'number' && typeof c.Longitude === 'number')
    .map((c) => ({
      id: `accommodation-${c.Name}`,
      type: 'accommodation-candidate',
      position: [c.Longitude, c.Latitude],
      title: c.Name,
      content: c.Address,
      raw: c
    }));
}

const Itinerary = ({ auth }) => {
  const { t, i18n } = useTranslation();
  const isZh = i18n.resolvedLanguage === 'zh'; // matches LanguageSwitcher.js's own active-language check
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { itinerary, refinementStage, accommodationCandidates, isSavingTrip, tripSaveError, similarSpotsBySpot, isRefining } = useSelector((state) => state.trip);

  // AMap hook
  const { AMap, loaded } = useAMap();

  // Panel resizing state
  const [splitRatio, setSplitRatio] = useState(50);
  const [isDragging, setIsDragging] = useState(false);
  const containerRef = useRef(null);
  const dividerRef = useRef(null);
  const startX = useRef(0);
  const startRatio = useRef(50);

  // Map references
  const mapInstance = useRef(null);
  const markersRef = useRef([]);
  const routesRef = useRef([]);
  const routeRequestIdRef = useRef(0);
  const geolocationRef = useRef(null);

  const [markers, setMarkers] = useState(() => routeToMarkers(itinerary, isZh));
  const [chatOpen, setChatOpen] = useState(true);

  // Which candidate's detail is open in the right-panel overlay below (see
  // "Right Panel" JSX) — null when nothing's selected. Holds everything the
  // Swap button needs (the candidate itself, the spot it would replace, and
  // which day) rather than re-deriving it from a card's position at click
  // time, so the overlay stays correct even if the underlying lists change.
  const [selectedCandidate, setSelectedCandidate] = useState(null);

  // Keyed off a flat day-number+name signature rather than the itinerary
  // object reference itself, so an unrelated itinerary update (e.g. picking
  // an accommodation, which never touches Spots) doesn't trigger a
  // redundant refetch — only an actual change to which spots are in the
  // trip does (initial load included, since spotSignature starts non-empty
  // whenever a generated/loaded itinerary already has days).
  const spotSignature = (itinerary?.days || [])
    .map((day) => day.DayNumber + ':' + day.Spots.map((s) => s.Name).join(','))
    .join('|');

  useEffect(() => {
    if (itinerary) dispatch(fetchSimilarSpots());
    setSelectedCandidate(null); // the open candidate's spot may no longer exist after this change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotSignature]);

  const handleSwap = () => {
    if (!selectedCandidate) return;
    dispatch(sendDirectSwap(selectedCandidate.dayNumber, selectedCandidate.originalSpot.Name, selectedCandidate.candidate))
      .then(() => setSelectedCandidate(null));
  };

  // A small activation distance (rather than firing on the first pixel of
  // movement) keeps a plain click on the drag handle from being swallowed
  // as a zero-distance drag — not that the handle has a click action today,
  // but matches the standard dnd-kit sensor setup regardless.
  const dragSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  // Resolve the drop target from the pointer itself, not the dragged card's
  // center. The grip handle sits at the card's top-left, so the card's center
  // trails about half a card below the pointer, and closestCenter alone would
  // drop onto the bottom edge of a day's last card into the next day.
  // - Pointer over a card: that card wins.
  // - Pointer in a gap between a day's cards: pick the nearest card in that
  //   same day, so a gap drop doesn't jump to the end of the list.
  // - Pointer below a day's last card, or in an empty day: the day's
  //   container, which handleDragEnd treats as "append to the end".
  // - Pointer outside every day: plain closestCenter.
  const dragCollisionDetection = (args) => {
    const pointerHits = pointerWithin(args);
    const cardHits = pointerHits.filter((hit) => !String(hit.id).startsWith('day-container-'));
    if (cardHits.length) return cardHits;
    if (pointerHits.length) {
      const dayPrefix = `${String(pointerHits[0].id).replace('day-container-', '')}::`;
      const sameDayCards = args.droppableContainers.filter((c) => String(c.id).startsWith(dayPrefix));
      const lastCardBottom = Math.max(...sameDayCards.map((c) => args.droppableRects.get(c.id)?.bottom ?? -Infinity));
      if (!sameDayCards.length || args.pointerCoordinates.y > lastCardBottom) return pointerHits;
      return closestCenter({ ...args, droppableContainers: sameDayCards });
    }
    return closestCenter(args);
  };

  // See CLAUDE.md, "Drag-and-drop reordering of spot cards" — resolves the
  // drop target to a destination day + insertion index, then sends it the
  // same way handleSwap sends a carousel pick: a direct, position-precise
  // mutation, no chat/NLU involved. `over` can be either another spot card
  // (insert relative to it) or a day's own container id (append to the end
  // of that day, including an empty one) — see DroppableDaySpots/
  // SortableSpotCard above for where both ids come from.
  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over) return;

    const { dayNumber: sourceDayNumber, spotName } = parseSpotDragId(active.id);
    const sourceDay = itinerary.days.find((d) => d.DayNumber === sourceDayNumber);
    if (!sourceDay) return;

    const overIsContainer = String(over.id).startsWith('day-container-');
    const destDayNumber = overIsContainer
      ? Number(String(over.id).replace('day-container-', ''))
      : parseSpotDragId(over.id).dayNumber;
    const destDay = itinerary.days.find((d) => d.DayNumber === destDayNumber);
    if (!destDay) return;

    let destIndex;
    if (sourceDayNumber === destDayNumber) {
      // Same-list reorder: let arrayMove resolve the post-removal index the
      // same way dnd-kit's own sortable animation already previewed it,
      // rather than naively reusing the target's pre-removal index (which
      // would land one short after removing the dragged item shifts
      // everything after it up by one).
      const ids = sourceDay.Spots.map((s) => spotDragId(sourceDayNumber, s.Name));
      const fromIndex = ids.indexOf(active.id);
      const toIndex = overIsContainer ? ids.length - 1 : ids.indexOf(over.id);
      if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return;
      destIndex = arrayMove(ids, fromIndex, toIndex).indexOf(active.id);
    } else {
      // Cross-day move: source and destination are different arrays, so no
      // shift-after-removal correction is needed — insert before the target
      // card, or after it when the pointer is on its lower half (otherwise a
      // day's last card could never be appended after, since its list has no
      // free space below it), or at the end for a container-level (empty-day)
      // drop.
      destIndex = overIsContainer
        ? destDay.Spots.length
        : destDay.Spots.findIndex((s) => s.Name === parseSpotDragId(over.id).spotName);
      if (destIndex === -1) {
        destIndex = destDay.Spots.length;
      } else if (!overIsContainer && event.activatorEvent && over.rect) {
        const pointerY = event.activatorEvent.clientY + event.delta.y;
        if (pointerY > over.rect.top + over.rect.height / 2) destIndex += 1;
      }
    }

    dispatch(sendDirectMove(sourceDayNumber, spotName, destDayNumber, destIndex));
  };

  // Keeps the map's markers in sync with `itinerary` itself, not just the
  // mount-time snapshot above — needed now that POST /trip/refine (via the
  // Itinerary-page chat panel) can mutate `itinerary` in place while this
  // page stays mounted. Without this, a post-swap itinerary would update
  // the day-list cards (read directly from the itinerary selector) but
  // leave stale map pins. Also merges in accommodation-candidate markers,
  // alongside (not replacing) the spot markers, while the refinement chat
  // is presenting them — the traveler picks a hotel relative to where the
  // spots actually are, so showing both together is the point.
  useEffect(() => {
    const showCandidates = refinementStage === 'pick_accommodation';
    setMarkers([
      ...routeToMarkers(itinerary, isZh),
      ...(showCandidates ? accommodationCandidatesToMarkers(accommodationCandidates) : [])
    ]);
  }, [itinerary, refinementStage, accommodationCandidates, isZh]);

  // Initialize map when AMap is loaded
  useEffect(() => {
    if (!loaded || !AMap) return;

    mapInstance.current = new AMap.Map('amap-container', {
      viewMode: '2D',
      zoom: 9, // Start with closer zoom for location
    });

    // Load required plugins
    AMap.plugin([
      'AMap.ControlBar',
      'AMap.Scale',
      'AMap.Geolocation',
      'AMap.MapType' // For layer switching
    ], () => {
      // Geolocation is added as a control only — a "locate me" button the
      // traveler can click, not auto-triggered on load. It used to fire
      // automatically here and both center the map and drop a "you are
      // here" marker at the browser's real-world location, which had
      // nothing to do with the trip's destination (e.g. an automated
      // session physically routed through mainland China would center a
      // Ghent or Beijing itinerary on Kunming instead). The map is now
      // centered/fit to the itinerary's own spot markers instead — see
      // updateMarkers()'s setFitView() call.
      geolocationRef.current = new AMap.Geolocation({
        enableHighAccuracy: true,
        timeout: 10000,
        position: {
          bottom: '10%',
          right: '5%'
        }
      });
      mapInstance.current.addControl(geolocationRef.current);

      // Add ControlBar
      mapInstance.current.addControl(new AMap.ControlBar({
        showZoomBar: true,
        showControlButton: true,
        position: {
          top: '3%',
          right: '5%'
        }
      }));

      // Add MapType control (replaces LayerSwitcher)
      mapInstance.current.addControl(new AMap.MapType({
        defaultType: 0,
        showTraffic: false,
        showRoad: true,
        position: {
          top: '15%',
          right: '5%'
        }
      }));
    });

    // Initial markers
    updateMarkers(markers);

    return () => {
      if (mapInstance.current) {
        mapInstance.current.destroy();
      }
    };
  }, [loaded, AMap]);

  // Update markers when data changes
  useEffect(() => {
    if (mapInstance.current) {
      updateMarkers(markers);
    }
  }, [markers]);

  const updateMarkers = (newMarkers) => {
    // Clear existing markers
    markersRef.current.forEach(marker => marker.setMap(null));
    markersRef.current = [];

    // Add new markers with InfoWindows
    newMarkers.forEach(markerData => {
      // arrival/accommodation/departure get a custom emoji marker in place
      // of AMap's default pin, so they read as visually distinct from
      // regular spot stops on the route — see WAYPOINT_ICONS above. A spot
      // stop instead gets a colored, numbered badge (per-day color, visit
      // order within that day) — see DAY_COLORS/dayColor() above.
      const icon = WAYPOINT_ICONS[markerData.type];
      const isDaySpot = markerData.type === 'spot' && markerData.dayNumber != null && markerData.order != null;
      const badgeContent = isDaySpot
        ? `<div style="width:26px;height:26px;border-radius:50%;background:${dayColor(markerData.dayNumber)};border:2px solid #ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;color:#ffffff;font-size:12px;font-weight:700;font-family:system-ui,-apple-system,sans-serif;">${markerData.order}</div>`
        : null;
      const marker = new AMap.Marker({
        position: markerData.position,
        title: markerData.title,
        map: mapInstance.current,
        ...(icon ? {
          content: `<div style="font-size:22px;line-height:1;">${icon}</div>`,
          offset: new AMap.Pixel(-11, -22)
        } : badgeContent ? {
          content: badgeContent,
          offset: new AMap.Pixel(-13, -13)
        } : {})
      });

      // Create InfoWindow
      const isAccommodationCandidate = markerData.type === 'accommodation-candidate';
      // Non-color-dependent identity for the badge above — spells out the
      // exact day/stop on click, since the badge's hue alone isn't a
      // reliable identity channel for 14 possible days (see DAY_COLORS).
      const dayStopLabel = isDaySpot
        ? `<p style="margin:0 0 4px;font-size:12px;color:#666;">${t('itinerary.mapDayStop', { day: markerData.dayNumber, stop: markerData.order })}</p>`
        : '';
      const infoWindow = new AMap.InfoWindow({
        content: `
          <div style="padding: 5px;">
            <h3 style="margin: 0 0 5px 0;">${isAccommodationCandidate ? '🏨 ' : ''}${markerData.title}</h3>
            ${dayStopLabel}
            <p style="margin: 0;">${markerData.content}</p>
            ${isAccommodationCandidate ? '<p style="margin:4px 0 0;font-size:12px;color:#666;">Click marker to choose this hotel</p>' : ''}
          </div>
        `,
        offset: new AMap.Pixel(0, -30)
      });

      // Add click event to show InfoWindow — an accommodation-candidate
      // marker also picks it, same as typing its name in the refinement
      // chat (see ItineraryChatPanel.js / AccommodationMap.js's onSelect
      // for the intake-flow equivalent of this interaction).
      marker.on('click', () => {
        infoWindow.open(mapInstance.current, markerData.position);
        if (isAccommodationCandidate) {
          dispatch(sendRefinementMessage(markerData.raw.Name));
        }
      });

      markersRef.current.push(marker);
    });

    // Draw each day's real navigation route, one leg per pair of consecutive
    // Route stops (itinerary.days[].Route, see itineraryPlanner.js's
    // buildRoute()) — not the flattened/deduped `newMarkers` list above,
    // since flattening loses which day each point belongs to. Each leg's
    // path comes from the backend (POST /trip/route, see fetchRoutePath()
    // above) — real streets/turns/transit lines for the trip's chosen
    // transportMode, not a straight line. A day with fewer than two
    // verified points can't form a route and is skipped (e.g. no
    // accommodation/arrival/departure known and zero spots) — same "just
    // show what's there" degradation the route data itself already
    // follows. A leg whose lookup fails is just left undrawn rather than
    // falling back to a straight line — same best-effort spirit as
    // spotPhotos.js resolving null on failure instead of throwing. Route
    // lines stay uniformly styled (not per-day colors) even though markers
    // now are (see DAY_COLORS above) — coloring the lines to match is a
    // reasonable future follow-up, not done here to keep this change
    // scoped to markers, which is what was asked for.
    routesRef.current.forEach(line => line.setMap(null));
    routesRef.current = [];
    // Guards against a slower-to-resolve fetch from a previous
    // updateMarkers() call landing after this one already cleared
    // routesRef above — its polyline would draw but never get cleaned up
    // until the *next* update. Each call claims a new id; a leg's fetch
    // only draws if its call is still the latest by the time it resolves.
    const requestId = ++routeRequestIdRef.current;
    const transportMode = itinerary.transportMode || DEFAULT_TRANSPORT_MODE;
    itinerary.days.forEach(day => {
      const points = (day.Route || [])
        .filter(stop => typeof stop.Latitude === 'number' && typeof stop.Longitude === 'number')
        .map(stop => [stop.Longitude, stop.Latitude]);
      for (let i = 0; i < points.length - 1; i++) {
        fetchRoutePath(points[i], points[i + 1], transportMode, itinerary.destination).then(path => {
          if (!path || routeRequestIdRef.current !== requestId || !mapInstance.current) return;
          // A lighter, more saturated hot pink than the previous deep
          // magenta — still nothing Amap's own road/park/water styling
          // uses, but brighter/punchier at a glance — plus a thicker white
          // "halo" outline (isOutline/outlineColor/borderWeight, the same
          // cased-line technique Google/Apple Maps use for route lines) so
          // it stays legible over any base-map color underneath it.
          const polyline = new AMap.Polyline({
            path,
            strokeColor: '#FF2D95',
            strokeWeight: 6,
            strokeStyle: 'solid',
            isOutline: true,
            outlineColor: '#ffffff',
            borderWeight: 3,
            showDir: true,
            map: mapInstance.current
          });
          routesRef.current.push(polyline);
        });
      }
    });

    // Fit the viewport to the itinerary's own markers rather than leaving
    // the map at its initial default center — see the note on the removed
    // geolocation auto-center above. Routes aren't included here (they
    // resolve asynchronously, after this runs), but every route runs
    // between two markers already in this list, so fitting to markers
    // alone keeps the whole route in view in practice.
    if (markersRef.current.length) {
      mapInstance.current.setFitView(markersRef.current);
    }
  };

  // Add new random marker
  const addRandomMarker = () => {
    const cities = [
      { name: "Guangzhou", position: [113.2644, 23.1291], desc: "Southern city" },
      { name: "Shenzhen", position: [114.0579, 22.5431], desc: "Tech hub" },
      { name: "Chengdu", position: [104.0665, 30.5728], desc: "Panda hometown" }
    ];
    const randomCity = cities[Math.floor(Math.random() * cities.length)];

    setMarkers(prev => [
      ...prev,
      {
        id: Date.now(),
        position: randomCity.position,
        title: randomCity.name,
        content: randomCity.desc
      }
    ]);
  };

  // Get current location
  const getCurrentLocation = () => {
    if (geolocationRef.current) {
      geolocationRef.current.getCurrentPosition((status, result) => {
        if (status === 'complete') {
          const position = [result.position.lng, result.position.lat];
          setMarkers(prev => [
            ...prev,
            {
              id: Date.now(),
              position: position,
              title: "Your Location",
              content: "You are here!"
            }
          ]);
          mapInstance.current.setCenter(position);
        } else {
          console.error('Geolocation error:', result);
        }
      });
    }
  };

  const handleMouseDown = (e) => {
    setIsDragging(true);
    startX.current = e.clientX;
    startRatio.current = splitRatio;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none'; // Prevent text selection during drag
  };

  const handleMouseMove = (e) => {
    if (!isDragging || !containerRef.current) return;

    const containerRect = containerRef.current.getBoundingClientRect();
    const containerWidth = containerRect.width;
    const deltaX = e.clientX - startX.current;
    const deltaRatio = (deltaX / containerWidth) * 100;

    // Calculate new ratio based on starting position
    let newRatio = startRatio.current + deltaRatio;

    // Constrain between 25% and 75%
    newRatio = Math.max(25, Math.min(75, newRatio));

    setSplitRatio(newRatio);
  };

  const handleMouseUp = () => {
    setIsDragging(false);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  };

  useEffect(() => {
    const handleGlobalMouseUp = () => {
      if (isDragging) {
        handleMouseUp();
      }
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleGlobalMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, [isDragging]);

  if (!itinerary) {
    return (
      <div className="itinerary-empty">
        <h2>{t('itinerary.noTrip.title')}</h2>
        <p>{t('itinerary.noTrip.subtitle')}</p>
        <button onClick={() => navigate('/')}>{t('itinerary.noTrip.planTrip')}</button>
      </div>
    );
  }

  return (
    <div className="itinerary-page">
    <div
      className="container"
      ref={containerRef}
      style={{ width: `calc(100vw - ${chatOpen ? CHAT_PANEL_WIDTH : CHAT_PANEL_COLLAPSED_WIDTH}px)` }}
    >
      {/* Left Panel - Day-by-day itinerary */}
      <div className="left-panel" style={{ width: `${splitRatio}%` }}>
        <div className="day-list">
          <div className="destination-header">
            <h2 className="destination-heading">{itinerary.destination}</h2>
            {auth?.isAuthenticated && (
              <span className="save-status">
                {isSavingTrip
                  ? t('itinerary.saveTrip.saving')
                  : tripSaveError
                  ? t('itinerary.saveTrip.error')
                  : itinerary._id
                  ? t('itinerary.saveTrip.saved')
                  : null}
              </span>
            )}
          </div>
          {itinerary.arrivalPoint?.Name && (
            <div className="waypoint-card">
              <span className="waypoint-icon" aria-hidden="true">✈️</span>
              <div className="waypoint-info">
                <span className="waypoint-label">{t('itinerary.arrivingVia')}</span>
                <span className="waypoint-name">{itinerary.arrivalPoint.Name}</span>
              </div>
            </div>
          )}
          {/* Drag-and-drop reordering/moving of spot cards — see CLAUDE.md,
              "Drag-and-drop reordering of spot cards". One DndContext spans
              every day so a card can be dragged into a different day's
              list, not just reordered within its own; each day is its own
              droppable/SortableContext (DroppableDaySpots) so an empty day
              still has somewhere to receive a drop. */}
          <DndContext sensors={dragSensors} collisionDetection={dragCollisionDetection} onDragEnd={handleDragEnd}>
            {itinerary.days.map((day) => (
              <div key={day.DayNumber} className="day-block">
                <h3>{t('itinerary.day', { number: day.DayNumber })}</h3>
                <DroppableDaySpots
                  dayNumber={day.DayNumber}
                  itemIds={day.Spots.map((spot) => spotDragId(day.DayNumber, spot.Name))}
                >
                  {/* index+1 here matches the map marker's visit-order badge
                      (see updateMarkers()/daySpotsToMarkers() above) — buildRoute()
                      (Node/Services/itineraryPlanner.js) pushes each day's spot
                      Route stops in day.Spots array order, unchanged, so the
                      two never drift apart. */}
                  {day.Spots.map((spot, index) => (
                    <SortableSpotCard key={spot.Name} id={spotDragId(day.DayNumber, spot.Name)}>
                      <div className="spot-card">
                        <SpotPhotoCarousel photos={spotPhotoList(spot)} alt={localized(isZh, spot.NameZh, spot.Name)} />
                        <div className="spot-info">
                          <div className="spot-title-row">
                            <span
                              className="spot-order-badge"
                              style={{ backgroundColor: dayColor(day.DayNumber) }}
                              aria-hidden="true"
                            >
                              {index + 1}
                            </span>
                            <h4>{localized(isZh, spot.NameZh, spot.Name)}</h4>
                          </div>
                          <p className="spot-address">{localized(isZh, spot.StreetAddressZh, spot.StreetAddress)}</p>
                          <div className="spot-meta">
                            <span>{localized(isZh, spot.BestTimeToVisitInDay?.DescriptionZh, spot.BestTimeToVisitInDay?.Description)}</span>
                            <span>{localized(isZh, spot.AverageTimeSpent?.DescriptionZh, spot.AverageTimeSpent?.Description)}</span>
                            <span className="spot-rating">{spot.Rating}/100</span>
                          </div>
                        </div>
                      </div>
                      {/* Always-visible "similar attractions" row — see
                          CLAUDE.md, "Per-spot similar attractions carousel
                          with expand-to-swap". Candidates come from
                          similarSpotsBySpot (POST /trip/similar-spots, fired
                          once per itinerary-spot-composition change above),
                          keyed by spot.Name the same way the backend response
                          is keyed. Clicking a card opens its detail in the
                          map-side panel rather than inline here — see
                          "Right Panel" below — instead of growing the list. */}
                      {(similarSpotsBySpot[spot.Name] || []).length > 0 && (
                        <div className="similar-spots-row">
                          {similarSpotsBySpot[spot.Name].map((candidate) => (
                            <button
                              type="button"
                              key={candidate.Name}
                              className="similar-spot-card"
                              onClick={() => setSelectedCandidate({ candidate, originalSpot: spot, dayNumber: day.DayNumber })}
                            >
                              <img src={resolveSpotPhoto((candidate.Photos && candidate.Photos[0]) || null)} alt={candidate.Name} />
                              <span className="similar-spot-name">{localized(isZh, candidate.NameZh, candidate.Name)}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </SortableSpotCard>
                  ))}
                </DroppableDaySpots>
              </div>
            ))}
          </DndContext>
          {itinerary.departurePoint?.Name && (
            <div className="waypoint-card">
              <span className="waypoint-icon" aria-hidden="true">🛫</span>
              <div className="waypoint-info">
                <span className="waypoint-label">{t('itinerary.departingFrom')}</span>
                <span className="waypoint-name">{itinerary.departurePoint.Name}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Resizable Divider */}
      <div
        ref={dividerRef}
        className="divider"
        onMouseDown={handleMouseDown}
        style={{ left: `${splitRatio}%` }}
      />

      {/* Right Panel - AMap with Controls */}
      <div className="right-panel" style={{ width: `${100 - splitRatio}%` }}>
        {!loaded ? (
          <div className="map-loading">
            {t('itinerary.loadingMap')}
          </div>
        ) : (
          <>
            <div id="amap-container" style={{ width: '100%', height: '100%' }} />
          </>
        )}
        {/* Similar-attractions candidate detail — reuses the map panel's
            own real estate (see CLAUDE.md, "Per-spot similar attractions
            carousel with expand-to-swap") rather than expanding inline in
            the spot list, which would get congested with cards stacking up
            between day-list entries. */}
        {selectedCandidate && (
          <div className="similar-spot-detail-panel">
            <button
              type="button"
              className="similar-spot-detail-close"
              onClick={() => setSelectedCandidate(null)}
              aria-label={t('itinerary.similarSpots.close')}
            >
              ×
            </button>
            <SpotPhotoCarousel
              photos={spotPhotoList(selectedCandidate.candidate)}
              alt={localized(isZh, selectedCandidate.candidate.NameZh, selectedCandidate.candidate.Name)}
            />
            <div className="similar-spot-detail-info">
              <h4>{localized(isZh, selectedCandidate.candidate.NameZh, selectedCandidate.candidate.Name)}</h4>
              <p className="spot-address">
                {localized(isZh, selectedCandidate.candidate.StreetAddressZh, selectedCandidate.candidate.StreetAddress)}
              </p>
              <div className="spot-meta">
                <span>{localized(isZh, selectedCandidate.candidate.AverageTimeSpent?.DescriptionZh, selectedCandidate.candidate.AverageTimeSpent?.Description)}</span>
                <span className="spot-rating">{selectedCandidate.candidate.Rating}/100</span>
              </div>
              <button
                type="button"
                className="similar-spot-swap-button"
                onClick={handleSwap}
                disabled={isRefining}
              >
                {isRefining ? t('itinerary.similarSpots.swapping') : t('itinerary.similarSpots.swap')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
    <ItineraryChatPanel open={chatOpen} onToggle={() => setChatOpen((o) => !o)} />
    </div>
  );
};

Itinerary.propTypes = {
  auth: PropTypes.object.isRequired,
  errors: PropTypes.object.isRequired
};

const mapStateToProps = state => ({
  auth: state.auth,
  errors: state.errors
});

export default connect(
  mapStateToProps
)(withRouter(Itinerary));