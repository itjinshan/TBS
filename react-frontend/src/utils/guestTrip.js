// Logged-out visitors' trip, kept in localStorage so it survives a reload or
// a closed tab, and is moved into their account the first time they log in
// (see tripAction.js's autoSaveTrip()/claimGuestTrip()). Storage can be
// unavailable (private mode, blocked site data, full quota), so every access
// is wrapped: losing the guest copy is acceptable, crashing the page is not.
const GUEST_TRIP_KEY = 'tbs.guestTrip';

export const saveGuestTrip = (tripBrief, itinerary) => {
  try {
    // A trip's _id belongs to whichever account saved it — e.g. a trip still
    // on screen right after logout — so never carry it into the guest copy.
    const { _id, ...rest } = itinerary;
    localStorage.setItem(GUEST_TRIP_KEY, JSON.stringify({ tripBrief, itinerary: rest }));
  } catch (err) {
    console.error('Could not store the guest trip:', err);
  }
};

export const loadGuestTrip = () => {
  try {
    const raw = localStorage.getItem(GUEST_TRIP_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
};

export const clearGuestTrip = () => {
  try {
    localStorage.removeItem(GUEST_TRIP_KEY);
  } catch (err) {
    // nothing to clean up
  }
};
