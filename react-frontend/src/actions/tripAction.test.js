import { configureStore } from '@reduxjs/toolkit';
import axios from 'axios';
import tripReducer from '../reducers/tripReducer';
import {
  autoSaveTrip,
  flushTripSave,
  claimGuestTrip,
  restoreGuestTrip,
  AUTOSAVE_DEBOUNCE_MS
} from './tripAction';
import { UPDATE_ITINERARY } from './types';

// `defaults` and a resolving `get` are there for i18n/index.js, which sets
// the Accept-Language header and looks up GET /region when it loads.
jest.mock('axios', () => ({
  post: jest.fn(),
  put: jest.fn(),
  get: jest.fn(() => Promise.resolve({ data: {} })),
  defaults: { headers: { common: {} } }
}));

const authReducer = (state = { isAuthenticated: false }, action) =>
  action.type === 'TEST_SET_AUTH' ? { isAuthenticated: action.payload } : state;

const itinerary = (name) => ({ destination: 'Shanghai', days: [{ DayNumber: 1, Spots: [{ Name: name }] }] });

const makeStore = ({ loggedIn, trip }) => {
  const store = configureStore({ reducer: { trip: tripReducer, auth: authReducer } });
  store.dispatch({ type: 'TEST_SET_AUTH', payload: loggedIn });
  if (trip) store.dispatch({ type: UPDATE_ITINERARY, payload: trip });
  return store;
};

// Lets queued promise callbacks (axios mocks, .then chains) run.
const settle = () => new Promise((resolve) => jest.requireActual('timers').setImmediate(resolve));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  localStorage.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

test('a burst of edits becomes one save after the debounce wait', async () => {
  axios.post.mockResolvedValue({ data: { _id: 'trip1' } });
  const store = makeStore({ loggedIn: true, trip: itinerary('A') });

  store.dispatch(autoSaveTrip());
  store.dispatch({ type: UPDATE_ITINERARY, payload: itinerary('B') });
  store.dispatch(autoSaveTrip());
  store.dispatch({ type: UPDATE_ITINERARY, payload: itinerary('C') });
  store.dispatch(autoSaveTrip());

  expect(store.getState().trip.isSavingTrip).toBe(true);
  jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS - 1);
  expect(axios.post).not.toHaveBeenCalled();

  jest.advanceTimersByTime(1);
  await settle();
  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.post.mock.calls[0][1].days[0].Spots[0].Name).toBe('C');
  expect(store.getState().trip.itinerary._id).toBe('trip1');
  expect(store.getState().trip.isSavingTrip).toBe(false);
});

test('an edit made while the first save is running PUTs afterwards instead of POSTing a duplicate', async () => {
  let finishPost;
  axios.post.mockReturnValue(new Promise((resolve) => { finishPost = resolve; }));
  axios.put.mockResolvedValue({ data: {} });
  const store = makeStore({ loggedIn: true, trip: itinerary('A') });

  store.dispatch(autoSaveTrip());
  jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
  store.dispatch({ type: UPDATE_ITINERARY, payload: itinerary('B') });
  store.dispatch(autoSaveTrip());
  jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);

  finishPost({ data: { _id: 'trip1' } });
  await settle();
  await settle();

  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.put).toHaveBeenCalledTimes(1);
  expect(axios.put.mock.calls[0][0]).toBe('/trip/trip1');
  expect(axios.put.mock.calls[0][1].days[0].Spots[0].Name).toBe('B');
});

test('flushTripSave writes a pending edit without waiting for the debounce', async () => {
  axios.put.mockResolvedValue({ data: {} });
  const store = makeStore({ loggedIn: true, trip: { ...itinerary('A') } });
  store.dispatch({ type: 'SET_ITINERARY_ID', payload: 'trip1' });

  store.dispatch(autoSaveTrip());
  const flushed = store.dispatch(flushTripSave());
  await settle();
  await flushed;

  expect(axios.put).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
  expect(axios.put).toHaveBeenCalledTimes(1);
});

test('a logged-out visitor\'s trip goes to localStorage, not the API', () => {
  const store = makeStore({ loggedIn: false, trip: itinerary('A') });

  store.dispatch(autoSaveTrip());
  jest.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);

  expect(axios.post).not.toHaveBeenCalled();
  expect(axios.put).not.toHaveBeenCalled();
  const stored = JSON.parse(localStorage.getItem('tbs.guestTrip'));
  expect(stored.itinerary.days[0].Spots[0].Name).toBe('A');
  expect(stored.itinerary._id).toBeUndefined();
});

test('the guest trip is restored on load, then moved into the account on login', async () => {
  localStorage.setItem('tbs.guestTrip', JSON.stringify({ tripBrief: { budget: 'mid-range' }, itinerary: itinerary('A') }));
  axios.post.mockResolvedValue({ data: { _id: 'trip9' } });
  const store = makeStore({ loggedIn: false });

  store.dispatch(restoreGuestTrip());
  expect(store.getState().trip.itinerary.days[0].Spots[0].Name).toBe('A');

  store.dispatch({ type: 'TEST_SET_AUTH', payload: true });
  await store.dispatch(claimGuestTrip());

  expect(axios.post).toHaveBeenCalledWith('/trip', expect.objectContaining({ budget: 'mid-range', destination: 'Shanghai' }));
  expect(localStorage.getItem('tbs.guestTrip')).toBeNull();
  expect(store.getState().trip.itinerary._id).toBe('trip9');
});

test('a failed claim keeps the guest copy for the next login', async () => {
  localStorage.setItem('tbs.guestTrip', JSON.stringify({ tripBrief: {}, itinerary: itinerary('A') }));
  axios.post.mockRejectedValue(new Error('network down'));
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const store = makeStore({ loggedIn: true });

  await store.dispatch(claimGuestTrip());

  expect(localStorage.getItem('tbs.guestTrip')).not.toBeNull();
  console.error.mockRestore();
});
