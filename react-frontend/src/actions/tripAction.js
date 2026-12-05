import errorPayload from "../utils/errorPayload";
import {
    ADD_TRIP_MESSAGE,
    MERGE_TRIP_BRIEF,
    SET_ITINERARY_LOADING,
    SET_ITINERARY,
    TRIP_ERRORS,
    RESET_TRIP,
    ADD_REFINEMENT_MESSAGE,
    SET_REFINEMENT_STAGE,
    SET_REFINEMENT_LOADING,
    REFINEMENT_ERRORS,
    RESET_REFINEMENT,
    UPDATE_ITINERARY,
    SET_ACCOMMODATION_CANDIDATES,
    SET_MY_TRIPS_LOADING,
    SET_MY_TRIPS,
    MY_TRIPS_ERRORS,
    SET_ITINERARY_ID,
    SET_TRIP_SAVING,
    TRIP_SAVE_ERROR,
    SET_SIMILAR_SPOTS
} from "./types";
import axios from "axios";
import { saveGuestTrip, loadGuestTrip, clearGuestTrip } from "../utils/guestTrip";
import { missingDefaults, INTAKE_HISTORY_LIMIT } from "../components/tripPlanner/intakeFields";

// Send one intake chat turn: adds the user's message immediately, then merges
// the trip details the backend picked up and adds its reply. The recent chat
// goes along so the assistant can follow the conversation; the backend is
// stateless, like the rest of /trip.
export const sendIntakeMessage = (message) => (dispatch, getState) => {
    const history = getState().trip.messages
        .slice(-INTAKE_HISTORY_LIMIT)
        .map(({ sender, text }) => ({ sender, text }));
    dispatch({ type: ADD_TRIP_MESSAGE, payload: { text: message, sender: "user" } });

    const { tripBrief } = getState().trip;

    axios
        .post("/trip/intake", { message, tripBrief, history })
        .then(res => {
            const { reply, extractedFields } = res.data;
            if (extractedFields && Object.keys(extractedFields).length) {
                dispatch({ type: MERGE_TRIP_BRIEF, payload: extractedFields });
            }
            dispatch({ type: ADD_TRIP_MESSAGE, payload: { text: reply, sender: "bot" } });
        })
        .catch(err => {
            dispatch({
                type: TRIP_ERRORS,
                payload: errorPayload(err)
            });
        });
};

export const updateTripBriefField = (field, value) => ({
    type: MERGE_TRIP_BRIEF,
    payload: { [field]: value }
});

export const generateItinerary = () => (dispatch, getState) => {
    // Optional details the traveler skipped get the defaults, on the brief
    // (so the chips and the saved trip show them), not just in this request.
    const defaults = missingDefaults(getState().trip.tripBrief);
    if (Object.keys(defaults).length) {
        dispatch({ type: MERGE_TRIP_BRIEF, payload: defaults });
    }
    const { tripBrief } = getState().trip;
    // Clear any leftover refinement conversation from a previously
    // generated itinerary — otherwise a stale chat could carry over onto a
    // brand new trip if the user regenerates without ever navigating away.
    dispatch({ type: RESET_REFINEMENT });
    dispatch({ type: SET_ITINERARY_LOADING, payload: true });

    return axios
        .post("/trip/generate", { tripBrief })
        .then(res => {
            dispatch({ type: SET_ITINERARY, payload: res.data });
            dispatch(autoSaveTrip());
            return res.data;
        })
        .catch(err => {
            dispatch({
                type: TRIP_ERRORS,
                payload: errorPayload(err)
            });
            dispatch({ type: SET_ITINERARY_LOADING, payload: false });
            throw err;
        });
};

// Request body for POST /trip and PUT /trip/:id.
const buildTripPayload = (tripBrief, itinerary) => ({
    destination: itinerary.destination,
    destinationNames: itinerary.destinationNames || null,
    numOfTravelers: tripBrief.numOfTravelers,
    budget: tripBrief.budget,
    pace: tripBrief.pace,
    transportMode: tripBrief.transportMode,
    preferences: tripBrief.preferences,
    // itinerary.accommodation, not tripBrief.accommodation — the
    // no-place path never sets accommodation on tripBrief at all
    // anymore (see CLAUDE.md's resolved accommodation-timing bug);
    // a post-generation pick via the refinement chat only ever
    // lands on itinerary.accommodation (see itineraryPlanner.js's
    // applyAccommodation()), which is the authoritative post-edit
    // state here, same as itinerary.days already is below.
    accommodation: itinerary.accommodation,
    arrivalPoint: tripBrief.arrivalPoint,
    departurePoint: tripBrief.departurePoint,
    livingPreference: tripBrief.livingPreference,
    days: itinerary.days,
    startDate: tripBrief.startDate
});

// How long autoSaveTrip() waits after the last edit before writing, so a
// burst of edits (e.g. several drag-and-drops in a row) becomes one request.
export const AUTOSAVE_DEBOUNCE_MS = 1000;

let saveTimer = null;
let saveInFlight = null; // the running save's promise, if any
let saveQueued = false; // another edit landed while a save was running

// Writes the current itinerary now: POSTs once to create the trip (the first
// save after a fresh generation, when `itinerary._id` doesn't exist yet),
// then PUTs to /trip/:id after that (see tripReducer.js's SET_ITINERARY_ID/
// UPDATE_ITINERARY, which carry `_id` forward across refine-chat edits).
// Only one save runs at a time: an edit made mid-save queues exactly one
// follow-up save, so an older request can never land after a newer one, and
// a second edit can't POST a duplicate trip before the first POST returns
// its _id.
const runTripSave = () => (dispatch, getState) => {
    if (saveInFlight) {
        saveQueued = true;
        return saveInFlight;
    }

    const { tripBrief, itinerary } = getState().trip;
    const { isAuthenticated } = getState().auth;
    if (!isAuthenticated || !itinerary) {
        dispatch({ type: SET_TRIP_SAVING, payload: false });
        return Promise.resolve();
    }

    const payload = buildTripPayload(tripBrief, itinerary);
    const request = itinerary._id
        ? axios.put(`/trip/${itinerary._id}`, payload)
        : axios.post("/trip", payload);

    saveInFlight = request
        .then(res => {
            if (!itinerary._id) {
                dispatch({ type: SET_ITINERARY_ID, payload: res.data._id });
            }
            dispatch({ type: TRIP_SAVE_ERROR, payload: null });
        })
        .catch(err => {
            dispatch({
                type: TRIP_SAVE_ERROR,
                payload: errorPayload(err)
            });
        })
        .then(() => {
            saveInFlight = null;
            if (saveQueued) {
                saveQueued = false;
                return dispatch(runTripSave());
            }
            dispatch({ type: SET_TRIP_SAVING, payload: false });
        });
    return saveInFlight;
};

// Persists the current itinerary in the background after every edit — there
// is no manual "Save Trip" button. Logged-in travelers get a debounced write
// to the DB (see AUTOSAVE_DEBOUNCE_MS and runTripSave() above). Logged-out
// visitors get an immediate localStorage copy instead (utils/guestTrip.js),
// which claimGuestTrip() moves into their account once they log in.
export const autoSaveTrip = () => (dispatch, getState) => {
    const { tripBrief, itinerary } = getState().trip;
    const { isAuthenticated } = getState().auth;
    if (!itinerary) return;

    if (!isAuthenticated) {
        saveGuestTrip(tripBrief, itinerary);
        return;
    }

    dispatch({ type: SET_TRIP_SAVING, payload: true });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        saveTimer = null;
        dispatch(runTripSave());
    }, AUTOSAVE_DEBOUNCE_MS);
};

// Skips the debounce wait and writes any pending edit now. Used before
// logout (the save needs the token that logout is about to clear) and when
// the page is being hidden or closed. Resolves once every pending or
// running save has finished.
export const flushTripSave = () => (dispatch) => {
    if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
        return dispatch(runTripSave());
    }
    return saveInFlight || Promise.resolve();
};

// Moves a logged-out visitor's trip (utils/guestTrip.js) into their account
// once they're logged in — called whenever auth flips to logged in, including
// a page load that restores an existing session. Creates a new trip from the
// stored copy; if that same trip is still the one on screen, it picks up the
// new _id so later edits PUT to it instead of creating another one.
export const claimGuestTrip = () => (dispatch, getState) => {
    const guestTrip = loadGuestTrip();
    if (!guestTrip || !guestTrip.itinerary) return Promise.resolve();

    return axios
        .post("/trip", buildTripPayload(guestTrip.tripBrief || {}, guestTrip.itinerary))
        .then(res => {
            clearGuestTrip();
            const { itinerary } = getState().trip;
            if (itinerary && !itinerary._id) {
                dispatch({ type: SET_ITINERARY_ID, payload: res.data._id });
            }
        })
        .catch(err => {
            // Keep the guest copy so the next login can try again.
            console.error('Could not move the guest trip into the account:', err);
        });
};

// Restores a logged-out visitor's trip into the store on page load, so a
// reload or a reopened tab shows the same plan instead of an empty page.
export const restoreGuestTrip = () => (dispatch, getState) => {
    const guestTrip = loadGuestTrip();
    if (!guestTrip || !guestTrip.itinerary || getState().trip.itinerary) return;
    dispatch({ type: MERGE_TRIP_BRIEF, payload: guestTrip.tripBrief || {} });
    dispatch({ type: SET_ITINERARY, payload: guestTrip.itinerary });
};

// Opens the Itinerary page's refinement conversation — a static, local-only
// opening turn (the "confirm" half of the confirm-then-modify flow) needing
// no backend round-trip; only the traveler's yes/no answer hits the server.
export const startRefinementConversation = () => (dispatch) => {
    dispatch({ type: ADD_REFINEMENT_MESSAGE, payload: { textKey: 'itinerary.chat.opening', sender: 'bot' } });
    dispatch({ type: SET_REFINEMENT_STAGE, payload: 'confirm' });
};

// One turn of the post-generation refinement chat. Same shape as
// sendIntakeMessage above, but against the separate refinement state (see
// tripReducer.js) and POST /trip/refine, which is fully stateless like
// /trip/intake — the client resends the current itinerary and stage every
// turn rather than the backend addressing a saved trip.
export const sendRefinementMessage = (message) => (dispatch, getState) => {
    dispatch({ type: ADD_REFINEMENT_MESSAGE, payload: { text: message, sender: 'user' } });
    dispatch({ type: SET_REFINEMENT_LOADING, payload: true });

    const { itinerary, refinementStage, accommodationCandidates } = getState().trip;

    return axios
        // accommodationCandidates is resent the same way itinerary/
        // refinementStage are — /trip/refine is fully stateless, so the
        // client must resend whatever candidate list REFINE_STAGES.
        // PICK_ACCOMMODATION last presented (same pattern /trip/intake
        // already uses for its own accommodationCandidates).
        .post('/trip/refine', { message, itinerary, refinementStage, accommodationCandidates })
        .then(res => {
            const { reply, stage, itinerary: updatedItinerary, accommodationCandidates: newCandidates } = res.data;
            if (updatedItinerary) {
                dispatch({ type: UPDATE_ITINERARY, payload: updatedItinerary });
                dispatch(autoSaveTrip());
            }
            // Cleared automatically once the flow moves past picking — the
            // server only includes accommodationCandidates in its response
            // while presenting/re-prompting the list.
            dispatch({ type: SET_ACCOMMODATION_CANDIDATES, payload: newCandidates || [] });
            dispatch({ type: ADD_REFINEMENT_MESSAGE, payload: { text: reply, sender: 'bot' } });
            dispatch({ type: SET_REFINEMENT_STAGE, payload: stage });
            dispatch({ type: SET_REFINEMENT_LOADING, payload: false });
        })
        .catch(err => {
            dispatch({
                type: REFINEMENT_ERRORS,
                payload: errorPayload(err)
            });
            dispatch({ type: SET_REFINEMENT_LOADING, payload: false });
        });
};

// One-shot lookup for the Itinerary page's per-spot "similar attractions"
// carousel (POST /trip/similar-spots) — fired once the itinerary is
// available, not part of the refinement chat's stateless stage machine
// above. Silently no-ops the UI (empty candidate lists) on failure rather
// than surfacing a refinementError, since this is a secondary/decorative
// feature — the itinerary itself is already usable without it. A client
// timeout slightly longer than the backend's own SIMILAR_SPOTS_TIMEOUT_MS
// budget is defense in depth on top of that server-side race — belt and
// suspenders against a slow network/proxy hop, not the primary safeguard.
export const fetchSimilarSpots = () => (dispatch, getState) => {
    const { itinerary } = getState().trip;
    if (!itinerary) return;

    return axios
        .post('/trip/similar-spots', { itinerary }, { timeout: 15000 })
        .then(res => {
            dispatch({ type: SET_SIMILAR_SPOTS, payload: res.data.candidatesBySpot || {} });
        })
        .catch(err => {
            console.error('Similar-spots lookup failed:', err);
        });
};

// Applies a traveler's explicit pick from the carousel — the replacement is
// already fully known (one of fetchSimilarSpots' own candidates, photos
// included), so this bypasses sendRefinementMessage's NLU-driven chat
// parsing entirely, sending `directSwap` instead of a `message`. Still goes
// through the same refinement chat log (bot reply appended) and the same
// POST /trip/refine endpoint — just a second, more discoverable entry point
// onto the shared swap flow, same as sendRefinementMessage.
export const sendDirectSwap = (dayNumber, targetSpotName, replacement) => (dispatch, getState) => {
    dispatch({ type: SET_REFINEMENT_LOADING, payload: true });

    const { itinerary, refinementStage, accommodationCandidates } = getState().trip;

    return axios
        .post('/trip/refine', { itinerary, refinementStage, accommodationCandidates, directSwap: { dayNumber, targetSpotName, replacement } })
        .then(res => {
            const { reply, stage, itinerary: updatedItinerary } = res.data;
            if (updatedItinerary) {
                dispatch({ type: UPDATE_ITINERARY, payload: updatedItinerary });
                dispatch(autoSaveTrip());
            }
            dispatch({ type: ADD_REFINEMENT_MESSAGE, payload: { text: reply, sender: 'bot' } });
            dispatch({ type: SET_REFINEMENT_STAGE, payload: stage });
            dispatch({ type: SET_REFINEMENT_LOADING, payload: false });
        })
        .catch(err => {
            dispatch({
                type: REFINEMENT_ERRORS,
                payload: errorPayload(err)
            });
            dispatch({ type: SET_REFINEMENT_LOADING, payload: false });
        });
};

// Applies a traveler's drag-and-drop reorder/move from the Itinerary page —
// the UI already knows the exact source day/spot and destination day/index
// from the drag gesture itself, so this sends `directMove` instead of a
// chat `message`, same bypass-NLU pattern sendDirectSwap already uses for
// the similar-attractions carousel's Swap button. Still goes through the
// same refinement chat log and POST /trip/refine endpoint.
export const sendDirectMove = (sourceDayNumber, spotName, destDayNumber, destIndex) => (dispatch, getState) => {
    dispatch({ type: SET_REFINEMENT_LOADING, payload: true });

    const { itinerary, refinementStage, accommodationCandidates } = getState().trip;

    return axios
        .post('/trip/refine', { itinerary, refinementStage, accommodationCandidates, directMove: { sourceDayNumber, spotName, destDayNumber, destIndex } })
        .then(res => {
            const { reply, stage, itinerary: updatedItinerary } = res.data;
            if (updatedItinerary) {
                dispatch({ type: UPDATE_ITINERARY, payload: updatedItinerary });
                dispatch(autoSaveTrip());
            }
            dispatch({ type: ADD_REFINEMENT_MESSAGE, payload: { text: reply, sender: 'bot' } });
            dispatch({ type: SET_REFINEMENT_STAGE, payload: stage });
            dispatch({ type: SET_REFINEMENT_LOADING, payload: false });
        })
        .catch(err => {
            dispatch({
                type: REFINEMENT_ERRORS,
                payload: errorPayload(err)
            });
            dispatch({ type: SET_REFINEMENT_LOADING, payload: false });
        });
};

export const resetTrip = () => ({ type: RESET_TRIP });

// Loads an already-saved trip (from the profile page's trip history) into
// the same `itinerary` state a fresh /trip/generate call would populate, so
// the Itinerary page can render it unchanged. GET /trip/:id returns the raw
// Mongo document (capitalized top-level fields, matching DB_Trip.js);
// /trip/generate's response uses lowercase top-level keys instead (nested
// Day/Spot/Accommodation/PlacePoint shapes already match either way, since
// itineraryPlanner.js builds those directly from the same schema shapes) —
// this maps between the two. `_id` is carried through so autoSaveTrip()
// knows to PUT (update) rather than POST (create) if this trip is edited.
export const loadTripById = (tripId) => (dispatch) => {
    dispatch({ type: RESET_REFINEMENT });
    dispatch({ type: SET_ITINERARY_LOADING, payload: true });

    return axios
        .get(`/trip/${tripId}`)
        .then(res => {
            const trip = res.data;
            const mapped = {
                _id: trip._id,
                destination: trip.Destination,
                destinationNames: trip.DestinationNames && trip.DestinationNames.En && trip.DestinationNames.Zh
                    ? { en: trip.DestinationNames.En, zh: trip.DestinationNames.Zh }
                    : null,
                days: trip.Days,
                accommodation: trip.Accommodation || null,
                arrivalPoint: trip.ArrivalPoint || null,
                departurePoint: trip.DeparturePoint || null,
                budget: trip.Budget || null,
                transportMode: trip.TransportMode || null
            };
            dispatch({ type: SET_ITINERARY, payload: mapped });
            return mapped;
        })
        .catch(err => {
            dispatch({
                type: TRIP_ERRORS,
                payload: errorPayload(err)
            });
            dispatch({ type: SET_ITINERARY_LOADING, payload: false });
            throw err;
        });
};

// Fetches the logged-in traveler's saved trips for the profile page's
// history section, already split into past/upcoming by the backend.
export const getMyTrips = () => (dispatch) => {
    dispatch({ type: SET_MY_TRIPS_LOADING, payload: true });

    return axios
        .get('/trip/mine')
        .then(res => {
            dispatch({ type: SET_MY_TRIPS, payload: res.data });
        })
        .catch(err => {
            dispatch({
                type: MY_TRIPS_ERRORS,
                payload: errorPayload(err)
            });
        });
};
