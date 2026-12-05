# TBS — Travel Buddy Service

[![CI](https://github.com/itjinshan/TBS/actions/workflows/ci.yml/badge.svg)](https://github.com/itjinshan/TBS/actions/workflows/ci.yml)

TBS is a MERN-stack travel-planning application. Users chat through a trip-intake flow, and the app builds out a day-by-day itinerary for their destination. It consists of a React single-page frontend backed by an Express/MongoDB API, which in turn calls the separate [DS-Service](https://github.com/itjinshan/DS-Service) backend for LLM-powered trip planning and destination data.

## What it does

- **User accounts** — registration (gated on email verification), login, password reset, and JWT-based session auth with silent access-token refresh. Login is protected against brute-forcing by both IP-based rate limiting and a per-account lockout after repeated failed attempts. See ["How Auth Works"](#how-auth-works) below.
- **Trip intake** — a real conversation, not a questionnaire: the assistant reacts to what the traveler says, picks up several trip details from one message, takes corrections, answers travel questions in passing, and only asks for what's still missing (one LLM call per turn, via DS-Service).
- **Itinerary generation** — sources real points of interest for the destination (via DS-Service) and arranges them into a geographically-clustered day-by-day itinerary. See ["How Itinerary Generation Works"](#how-itinerary-generation-works) below.
- **Trip storage** — there's no save button. Every itinerary edit is saved automatically: for logged-in users it's written to their account about a second after the last change, so a burst of edits becomes one save. A logged-out visitor's trip is kept in the browser's localStorage, so it survives a reload, and it's moved into their account the first time they log in.

## Architecture

This repo contains two independently run projects:

| Directory | What it is |
|---|---|
| `Node/` | Express API: auth, trip intake/storage, and the integration point with DS-Service |
| `react-frontend/` | React SPA — the user-facing app |

The frontend talks only to the `Node/` backend; the `Node/` backend is the one that calls out to DS-Service. See the root [`CLAUDE.md`](../CLAUDE.md) for how the two services relate.

## Tech stack

- **Backend:** Express, Mongoose, Passport (JWT strategy), bcryptjs, nodemailer, axios
- **Frontend:** React 19, Redux Toolkit, React Router, MUI

## Getting started

Each directory has its own dependencies and must be set up separately.

### Backend (`Node/`)

```bash
cd Node
npm install
```

Create a `.env` file in `Node/` (`Node/.env.example` lists every setting with a comment):

```
PORT=6666
MONGODB_URL=<your MongoDB connection string>
ACCESSSECRETE=<JWT access token secret>
REFRESHSECRETE=<JWT refresh token secret>
RESETSECRET=<password reset token secret>
EMAIL_VERIFY_SECRET=<JWT email-verification token secret>
DEEPSEEK_JWT_SECRET=<shared secret with DS-Service>
GD_MAP_JWT_SECRET=<maps API secret>
DS_SERVICE_BASEURL=<base URL of the DS-Service instance to call>
EMAIL=<nodemailer SendinBlue account email, for verification/welcome/password-reset emails>
EMAILPASS=<nodemailer SendinBlue account password>
# Optional:
REGION_OVERRIDE=<cn | intl: force the visitor region for local testing, see "How Maps Work">
TRUST_PROXY=<number of reverse-proxy hops in front of the API when deployed, usually 1>
FRONTEND_URL=<base URL for links in emails; defaults to http://localhost:3000>
CHATBOT_GUEST_DAILY_LIMIT=<chatbot messages per guest IP per day, default 5>
CHATBOT_USER_DAILY_LIMIT=<chatbot messages per logged-in user per day, default 50>
```

Run the server:

```bash
npm run dev   # auto-restarting dev server
npm start     # single run, no reload
npm test      # unit tests (Node's built-in runner; external services are stubbed)
```

The API listens on `PORT` (default `6666`).

### Frontend (`react-frontend/`)

```bash
cd react-frontend
npm install
npm start
```

Create a `.env.local` file in `react-frontend/` (see `react-frontend/.env.example`):

```
REACT_APP_AMAP_KEY=<Amap JS API key, for maps of destinations in mainland China>
REACT_APP_AMAP_SECURITY_JS_CODE=<Amap security code paired with that key>
REACT_APP_GOOGLE_MAPS_KEY=<optional: Google Maps JS API key, for overseas maps outside mainland China>
REACT_APP_GOOGLE_MAPS_MAP_ID=<optional: Google map ID; defaults to DEMO_MAP_ID>
```

The dev server proxies API requests to `http://localhost:6666` (the `Node/` backend above), so the backend should be running first.

Other available scripts: `npm run build` (production build), `npm test` (test runner; includes `src/i18n/translation.test.js`, which fails if the English and Chinese catalogs drift apart or the code uses a translation key that doesn't exist).

## Deploying

In a deployment, **one TBS server serves both the site and its API**. With `SERVE_FRONTEND=true`, `Node/app.js` serves the built React app (`react-frontend/build`) and answers every page path (`/itinerary`, `/history`, ...) with its `index.html`, so the browser's relative API calls (`/trip/...`, `/auth/...`) reach the same origin: no CORS setup and one service to host. DS-Service runs as a second service that only TBS calls, server to server, plus one MongoDB database for each (e.g. two databases on one MongoDB Atlas free cluster).

**Build and start (TBS):**

```bash
cd Node
npm ci
npm run build:frontend   # installs and builds react-frontend; REACT_APP_* values must be set here, at build time
SERVE_FRONTEND=true npm start
```

**Settings to set on the host** (beyond the ones in `Node/.env.example`):
- `SERVE_FRONTEND=true`
- `TRUST_PROXY=1`, or the number of proxies in front of the server. Without it, every visitor looks like the proxy: the map-region check, the login rate limiter and the chatbot's guest limit all go by the visitor's IP.
- `FRONTEND_URL` set to the site's public address, so links in emails point there
- new secrets, not the development ones
- `DS_SERVICE_BASEURL` set to DS-Service's address

**Health check:** `GET /healthz` returns `200 {"status":"ok"}` when the database is connected, `503` otherwise. Point the host's health check or an uptime monitor at it.

**Caching:** files under `static/` have a content hash in their names and are cached for a year; `index.html` is always revalidated, so a new deploy shows up on the next visit. Responses are gzip-compressed.

**Map keys:** add the production domain to the Amap JS key's allow-list and the Google Maps browser key's website restrictions. The keys are built into the public JavaScript bundle, so these restrictions are what protect them.

**Hosting choice (not made yet):** the product is for mainland China first, so the host has to load quickly from there without an ICP filing (Hong Kong or Singapore). Google Cloud domains are blocked there. The options considered are in `CLAUDE.md` under the job-ready plan's deployment step.

## Continuous integration

Every pull request and every push to `main` runs `.github/workflows/ci.yml` on GitHub Actions, with one job per project in parallel:

- **Backend:** `npm ci`, then `npm test` (Node's built-in test runner).
- **Frontend:** `npm ci`, `npm test` and `npm run build` with `CI=true`, so any ESLint warning fails the build.

All tests stub the outside world (DS-Service, the LLM, Amap, email, MongoDB), so CI needs no secrets and never spends money. `react-frontend/.npmrc` sets `legacy-peer-deps=true`: Create React App 5 and i18next declare conflicting optional TypeScript peers, the app has no TypeScript, and without it `npm ci` refuses to install.

## Project structure

```
Node/
  app.js                  The Express app: middleware, routes, serving the built frontend
  index.js                Entry point: connects MongoDB, starts the server
  APIs/                   Route handlers (auth, trip, DS-Service proxy)
  Config/                 JWT generation, Passport setup
  DB_Models/              Mongoose schemas (User, Trip)
  Emails/                 Transactional email templates
  Services/
    spotSourcing.js       Real spot sourcing via DS-Service
    itineraryPlanner.js   Geographic day-clustering
    nluExtraction.js      DS-Service chat calls (intake conversation, refine-chat extraction)
    ruleBasedExtraction.js  Regex/keyword fallback for the above
    fallbackItinerary.js   Synthetic itinerary, used only if the real path fails
  Validation/             Request validation helpers

react-frontend/
  src/
    actions/          Redux actions
    reducers/          Redux reducers
    components/        UI components
    hooks/              Custom React hooks
```

## How Auth Works

### Registration and email verification

`POST /auth/register` creates the account with `IsVerified: false` and emails a verification link (`Node/Emails/verifyEmail.js`) containing a signed, 24-hour-expiry JWT — it does **not** auto-log the user in. The frontend shows a "check your email" notice instead of closing the modal (`components/auth/RegisterModal.js`).

Clicking the emailed link lands on `/verify-email`, which reads the token from the URL and calls `PUT /auth/verify-email` (`components/auth/VerifyEmail.js`). On success, the account is marked verified and a welcome email fires (`Node/Emails/welcomeEmail.js`). `POST /auth/login` rejects unverified accounts with `403`; the login form surfaces a "Resend verification email" link (`POST /auth/resend-verification`) whenever that specific error comes back.

Accounts that existed before this feature shipped default to `IsVerified: true` (`DB_Models/DB_User.js`), so nothing already registered is locked out retroactively — only new signups go through the gate.

### Brute-force protection

`POST /auth/login` is rate-limited per IP (`express-rate-limit`, 20 requests/15 min) and separately locks out per-account after 5 failed password attempts within that window, returning `423` with a minutes-remaining message until the lock expires. Both counters reset on a successful login.

### Access/refresh tokens

`AccessToken`s expire after 1 hour; `RefreshToken`s expire after 7 days (`Config/jwtgenerator.js`). The frontend's axios response interceptor (`react-frontend/src/utils/axiosInterceptors.js`) catches a `401`, redeems the stored `RefreshToken` via `POST /jwt/refresh` for a fresh token pair, and retries the original request — so a user's session survives past the 1-hour access-token expiry without forcing a re-login. If the refresh token itself is invalid or expired, the user is logged out client-side.

## How Itinerary Generation Works

Trip generation is a two-part pipeline: the conversational intake flow that collects the trip's parameters, and the itinerary-generation step that turns those parameters into a real day-by-day plan.

### 1. Trip intake — a conversation

The intake chat (`Node/APIs/trip.js`'s `/trip/intake`) used to walk a fixed questionnaire: one question per field, in a set order, with canned replies. It now holds a real conversation:

```
Traveler:  我们两个人想去哈尔滨玩三天，一月中旬，预算中等
Assistant: 一月的哈尔滨正是冰雪季，冰雪大世界一定要去！两个人三天、中等预算都记下了。
           大概哪天出发？平时喜欢慢慢逛还是多去几个地方？
```

**One LLM call per turn, the same number as before.** The route sends DS-Service's `POST /nlu/converse` the last 10 chat messages, the trip details known so far, which are still missing and the UI language. The LLM answers with a reply and the details it picked up (`briefUpdates`), so one message can fill several fields, and a correction ("actually four days") replaces the old value. The rules for the conversation live in DS-Service's prompt: short replies, at most two questions, ask about lodging once, answer travel questions briefly, redirect off-topic messages, and say honestly that multi-city trips aren't supported yet.

**The LLM never writes to the trip directly.** DS-Service keeps only known fields with valid values; TBS then applies the product's own limits (up to 14 days and 20 travelers, no start date in the past) and says in the reply when it drops something. Places still go through Amap: arrival/departure points are resolved and repeated back ("出发地：延吉朝阳川国际机场"), and a hotel name becomes a list of candidates on a map, picked in the next message.

**Generate turns on once the four required details are known** (destination, days, start date, travelers). Budget, pace and transport are asked about naturally; if the traveler says "just plan it", or presses Generate without them, they default to mid-range, standard pace and public transit, shown on the Trip Brief chips.

**If the LLM call fails**, the chat doesn't dead-end: the route falls back to `Node/Services/ruleBasedExtraction.js` (regex matchers) and asks a canned question for the next missing detail.

### 2. Itinerary generation — real spot sourcing + geographic clustering

Once the user hits "Generate Itinerary," `Node/APIs/trip.js`'s `/trip/generate` route does two things in sequence:

1. **Source real spots for the destination** (`Node/Services/spotSourcing.js`) — calls DS-Service's `POST /datasourcing/sourcespots`, requesting at least `max(6, duration × 3 × 1.3)` spots — the `× 3` is an average-case estimate (day-sizing is time-based, not a fixed per-day count, so the real number needed varies) and the `× 1.3` pads that estimate so a trip with slower-than-average spots is still likely to have enough to fill every day. DS-Service checks its own MongoDB for spots already sourced for that city before ever asking the LLM, and only tops up the shortfall — repeat requests for a popular city are cheap and don't create duplicate data. See DS-Service's README for the sourcing details.
2. **Arrange the spots into days** (`Node/Services/itineraryPlanner.js`) — real spots come back with real latitude/longitude, so instead of just slicing the list evenly, the spots are ordered into a **greedy nearest-neighbor tour** starting from an anchor point (the traveler's accommodation if it has real coordinates, otherwise the geographic centroid of all the spots). This keeps each day's plan geographically coherent — a day's spots cluster in the same part of the city rather than zigzagging across it. A day-by-day walk over that tour then decides how many spots each day actually holds against a **time budget**, accumulating each spot's own `AverageTimeSpent` plus an estimated travel time between spots (distance via `haversineDistance`, converted to minutes via an assumed speed for the traveler's chosen **transportation mode** — walking, public transit, taxi, or driving, asked during intake and editable as a chip in the Trip Brief panel, defaulting to public transit if unspecified) — so a day of quick, close-together spots naturally fits more than a day with a big museum or long transfers, instead of a flat count. The size of that budget itself comes from the traveler's chosen **vacation pace** — Relaxed, Standard, or Packed, asked during intake and editable as a chip in the Trip Brief panel (with a hover explanation of what each means) — so the same spot pool produces a noticeably lighter or fuller day depending on which one they picked; Standard (~7.5 active hours after a flat meal/rest allowance) matches this feature's original single fixed budget. The same walk also biases toward a **varied category mix per day**: each spot carries a `Category` from DS-Service's fixed vocabulary (museum, food, park, etc.), and if the next spot in tour order would repeat a category already placed that day, the day-builder looks a few spots ahead in the tour for a fresh-category one that still fits the remaining budget and pulls it forward instead — geography and time stay the primary signal, but a day doesn't end up three museums in a row just because they happened to be next to each other on the map.

If spot sourcing fails outright (DS-Service unreachable, or it returns zero spots), `/trip/generate` falls back to `Node/Services/fallbackItinerary.js` — a synthetic itinerary built from a small set of generic placeholder spots ("Old Town Walking Tour," etc.) jittered around the destination's approximate coordinates, so the user still gets *an* itinerary rather than an error page. A partial real result (fewer spots than requested, for an obscure destination) still proceeds with what came back, since the day-arrangement step degrades gracefully on its own rather than needing a full fallback.

**Arrival/departure points anchor the whole trip, not just individual days.** In addition to accommodation, a traveler is asked during intake where they're arriving from and departing from (e.g. "Guangzhou Baiyun Airport," a train station name) — resolved to a real place the same way the accommodation flow works (`Node/APIs/trip.js`'s `resolvePlacePoint()`, backed by `Services/amapPlaces.js`), with a best-effort regex fallback if the real lookup is unreachable. Unlike the hotel search, this lookup isn't limited to the destination city (which only ranks results), since travelers often fly in or out through another city, and the chat repeats back the place it matched ("出发地：延吉朝阳川国际机场。") so a wrong match can be corrected right away. Every generated day now carries a `Route` alongside its `Spots` list: an ordered sequence of waypoints — the arrival point (day 1 only), the accommodation bracketing that day's spots at both ends, each spot in visiting order, and the departure point (last day only) — built by `itineraryPlanner.js`'s `buildRoute()`. An unresolved or never-answered point is simply left out of the route rather than plotted at a fake location. On the Itinerary page itself, the arrival/departure points render as standalone cards bookending the day list (arrival above Day 1, departure below the last day); the fuller day-by-day `Route` (with accommodation bookends) isn't drawn on the map yet — see "Known limitations" below.

**Each spot card shows real photos when they can be found, with prev/next navigation, not a single fixed placeholder.** `Node/Services/spotPhotos.js`'s `findSpotPhotos()` looks up every photo Amap's place search API has for a matched spot (same integration `amapPlaces.js` uses for accommodation lookups), run in parallel across a trip's spots by `itineraryPlanner.js`'s `assignPhotos()` and stored as a `Photos` array on each spot. The photos are just URLs, shown as-is on the Itinerary page — not downloaded or persisted beyond the trip document, so it's a live lookup on every generation rather than a cached asset. On the Itinerary page, `components/itinerary/Itinerary.js`'s `SpotPhotoCarousel` renders the current photo plus prev/next arrow buttons and left/right arrow-key navigation whenever a spot has more than one; a spot whose lookup fails or comes back empty (no Amap key configured, no match found) falls back to a single generic placeholder image, same round-robin assignment as before, just with no navigation controls shown for a single-photo spot. Trips saved before this feature existed still carry the older single `Photo` field, which renders the same way through the carousel, just without multiple photos to page through.

**The Itinerary map centers on the trip's own spots, not the browser's real-world location.** Earlier, the map centered wherever the geolocation API said the browser physically was (and dropped a "you are here" marker there) — for a China-network session, that could be thousands of kilometers from the actual destination, making the itinerary's real spot markers exist but be entirely off-screen. `components/itinerary/Itinerary.js` now calls `AMap.Map#setFitView()` over the itinerary's own markers whenever they're set, and no longer auto-centers or drops a marker on the traveler's real location (the Geolocation control is still present as a manual "locate me" button, just not auto-triggered on load).

**Spots can be swapped from the chat in either language.** On the Itinerary page, a message like "把龙塔换成别的" or "swap day 2's museum" goes through DS-Service's NLU extraction for the day, the target spot and an optional replacement category, then `itineraryPlanner.js`'s `replaceSpotInDay()` swaps in the best-ranked alternative from the city's sourced spots. The target is matched against both the English `Name` and the Chinese `NameZh` (the Chinese UI only shows `NameZh`), an ordinal picks by position ("第一个", "the last one", or "the second museum" among several matches), and when no day is given but the named spot appears only once in the trip, that day is used instead of asking. Replies name spots in the active language. Swapping to a specific place the traveler names ("换成冰雪大世界") isn't supported yet; see the backlog in `CLAUDE.md`.

**Spot cards can be dragged to reorder within a day, or moved into a different day entirely — not just replaced via chat.** Built on `@dnd-kit` (core/sortable/utilities): each spot card gets a small grip handle (not the whole card, so the photo carousel's own click/arrow-key navigation and the similar-attractions row underneath both keep working untouched) that starts a drag, with every day sharing one `DndContext` so a card can cross from one day's list into another's — including an empty day, which stays a valid drop target via its own droppable container even with nothing in it yet. On drop, `Itinerary.js` resolves the exact source/destination day and insertion index and sends it straight to `itineraryPlanner.js`'s `moveSpot()` (via `POST /trip/refine`'s `directMove` payload, the same direct-mutation pattern the similar-attractions carousel's Swap button already uses) — pure array surgery, no chat/NLU involved, with `buildRoute()` recomputed for whichever day (or two, on a cross-day move) actually changed. Per-day marker numbering falls out of array position for free, so it updates automatically. Deliberately doesn't block a destination day's time budget from being exceeded — a drag-and-drop is an explicit traveler override, not an algorithmic suggestion.

### Known limitations

- **Day-sizing is time-budget-, pace-, and transport-mode-aware, but the per-mode speed is a flat heuristic, not real routing.** `itineraryPlanner.js` allocates each day against an active time budget sized by the traveler's chosen pace (Relaxed/Standard/Packed) rather than a flat spot count — it accounts for each spot's own `AverageTimeSpent` and estimates travel time between spots via `haversineDistance` converted through an assumed average speed for the traveler's chosen transport mode (walking/public transit/taxi/driving), so a day of quick, close-together spots naturally fits more than a day with a big museum or long transfers. What it doesn't do yet: use real routing/traffic data — the per-mode speed is a flat heuristic (e.g. public transit assumed ~20 km/h accounting for waits/transfers), not an actual distance-matrix API call, so estimated travel times are approximate.
- **Each day's `Route` (arrival/departure/accommodation waypoints) is computed but not yet drawn on the Itinerary *map*.** The arrival/departure points themselves are visible — they show as standalone cards bookending the spot list (above Day 1, below the last day) — but the map (`components/itinerary/Itinerary.js`) still only plots `Spots`, not the fuller `Route` described above. The route line and distinct arrival/departure/accommodation icons *on the map* are a follow-up piece, tracked in `CLAUDE.md`'s Pending Tasks (which also tracks a route-shape fix: accommodation currently still brackets every day including the first/last, where it should really only anchor the days in between).
- **Spots can occasionally get filed under a neighboring city.** DS-Service resolves each spot's city from the LLM's own response, which is sometimes more geographically precise than the requested destination (e.g. Lisbon's Cristo Rei landmark is technically across the river in Almada) — this doesn't affect what the traveler sees, but can make DS-Service's duplicate-avoidance slightly less effective than it looks. See DS-Service's `CLAUDE.md` for detail.

## Languages

Every screen, server reply and email is in English or Simplified Chinese, never a mix.

- **Which language:** the visitor's own pick from the EN / 中文 switcher, saved in their browser, wins. Without a pick, the visitor's network region decides (`GET /region`, the same lookup the maps use): mainland China gets Chinese, everyone else English. The first render waits up to 1.5s for that answer, so mainland visitors don't see an English flash.
- **Frontend copy** lives in `react-frontend/src/i18n/locales/{en,zh}/translation.json`; **server text and emails** in `Node/Utils/i18n.js`, picked by the request's `Accept-Language` header, which the frontend keeps in sync with the UI language.
- **Data shown to travelers** comes in both languages where possible: spots carry `NameZh`/`StreetAddressZh` from DS-Service, and a trip's destination carries `destinationNames: { en, zh }` from the intake conversation's LLM call, so "哈尔滨" shows as "Harbin" in English.
- Tests in both projects fail if the English and Chinese catalogs drift apart or the code asks for a key that doesn't exist.

## Travel Assistant chatbot

The floating "Need help?" widget (`react-frontend/src/components/llmChat/LLMChatBot.js`) answers free-form travel questions through DS-Service's LLM, in the visitor's language. Every message is a paid LLM call, so usage is capped per day (`Node/APIs/dsservice.js`):

- **Guests** get 5 messages a day per IP address (`CHATBOT_GUEST_DAILY_LIMIT`). After that, the widget asks them to log in, keeps their unsent question in the input box, and opens the login dialog from a button.
- **Logged-in users** get 50 a day (`CHATBOT_USER_DAILY_LIMIT`), and their conversation is saved to their account (`DB_Models/DB_ChatHistory.js`, newest 100 messages).
- **A guest's conversation carries over:** it's kept in the browser, then moved into the account when they log in, the same way a guest's trip is.
- A failed LLM call doesn't use up a message, and questions are limited to 1,000 characters.

Counts are kept in memory, so they reset when the server restarts; that's fine for a single small server, and moves to Redis if it ever runs on more than one.

## How Maps Work

Which map a traveler sees depends on two things: where the trip goes, and where the traveler is browsing from.

| | Trip to mainland China | Trip overseas |
|---|---|---|
| **Visitor in mainland China** | Amap | No map: a "map coming soon" notice, with the full day-by-day spot list |
| **Visitor anywhere else** (including Hong Kong, Macau, Taiwan) | Amap | Google Maps |

- **Where the trip goes:** `react-frontend/src/maps/destination.js` reads the `Country` each spot was sourced with. It falls back to a coarse outline of mainland China for older trips and for accommodation candidates, which carry only coordinates.
- **Where the visitor is:** the frontend calls `GET /region` once per page load. `Node/Utils/region.js` looks the IP up in a bundled, offline GeoLite2 country database (`geoip-country`), so no third-party request is made and nothing is paid. An IP it can't place counts as mainland China, so the default is always the licensed map.
- **Why mainland visitors never get Google Maps:** Google is unreachable there. Maps published in mainland China must also carry an official approval number (审图号), which Amap's do. Amap's licensed overseas layer is a paid enterprise product, so for now mainland visitors planning an overseas trip get the spot list without a map.
- **One drawing interface:** `Itinerary.js` and `AccommodationMap.js` draw through a provider-agnostic view (`src/maps/amapView.js`, `src/maps/googleView.js`), picked by `src/maps/pickMapProvider.js`. Overseas routes on the Google map are dashed straight lines showing the visiting order. Real street routing (`POST /trip/route`) is Amap-only and covers China.

This product includes GeoLite2 data created by MaxMind, available from https://www.maxmind.com.
