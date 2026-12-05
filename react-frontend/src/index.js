import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import '@fortawesome/fontawesome-free/css/all.min.css';
import { languageReady } from './i18n';
import App from './App';
import reportWebVitals from './reportWebVitals';
import { store } from './store';
import { logoutUser } from './actions/authAction';
import { restoreGuestTrip, claimGuestTrip, flushTripSave } from './actions/tripAction';
import setupAxiosInterceptors from './utils/axiosInterceptors';

// If the RefreshToken is missing/expired too, log the user out client-side
// instead of leaving them stuck re-hitting a 401 on every request.
setupAxiosInterceptors(() => store.dispatch(logoutUser()));

// Autosave wiring (see tripAction.js's autoSaveTrip()):
// - bring back a logged-out visitor's trip after a reload,
// - move it into the account whenever auth flips to logged in (a login, or
//   Navbar.js restoring a saved session on page load),
// - write any debounced edit right away when the page is hidden or closed.
store.dispatch(restoreGuestTrip());
let wasAuthenticated = store.getState().auth.isAuthenticated;
store.subscribe(() => {
  const { isAuthenticated } = store.getState().auth;
  if (isAuthenticated && !wasAuthenticated) store.dispatch(claimGuestTrip());
  wasAuthenticated = isAuthenticated;
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') store.dispatch(flushTripSave());
});

// Render once the starting language is known (or after a short cap, see
// i18n/index.js), so a mainland visitor doesn't see an English flash.
const root = ReactDOM.createRoot(document.getElementById('root'));
languageReady.then(() => {
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
});

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();
