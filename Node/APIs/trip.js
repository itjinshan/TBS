var express = require('express');
var router = express.Router();
var passport = require('passport');
require('../Config/passport')(passport);
var axios = require('axios');
var Trip = require('../DB_Models/DB_Trip');
var User = require('../DB_Models/DB_User');
var { generateFallbackItinerary } = require('../Services/fallbackItinerary');
var {
    arrangeIntoDays,
    replaceSpotInDay,
    inferDayNumberForSpot,
    applyAccommodation,
    sortAccommodationsByProximity,
    SPOTS_PER_DAY,
    SPOT_REQUEST_BUFFER_MULTIPLIER,
    rankReplacementCandidates,
    attachPhotos,
    applyChosenReplacement,
    moveSpot
} = require('../Services/itineraryPlanner');
var spotSourcing = require('../Services/spotSourcing');
var nluExtraction = require('../Services/nluExtraction');
var ruleBasedExtraction = require('../Services/ruleBasedExtraction');
var placeNames = require('../Services/placeNames');
var amapPlaces = require('../Services/amapPlaces');
var amapRouting = require('../Services/amapRouting');
var spotPhotos = require('../Services/spotPhotos');
var generateAccessToken = require('../Config/jwtgenerator');
var { t } = require('../Utils/i18n');

// Trip intake (POST /intake). Generation needs the required details; the
// optional ones are asked about naturally, and default (INTAKE_DEFAULTS) if
// the traveler says "just plan it". Agreed with the user on 2026-12-05.
var INTAKE_REQUIRED_FIELDS = ['destination', 'duration', 'startDate', 'numOfTravelers'];
var INTAKE_OPTIONAL_FIELDS = ['budget', 'pace', 'transportMode', 'arrivalPoint', 'departurePoint'];
var INTAKE_DEFAULTS = { budget: 'mid-range', pace: 'standard', transportMode: 'public_transit' };
var INTAKE_ENUMS = {
    budget: ['budget', 'mid-range', 'luxury'],
    pace: ['relaxed', 'standard', 'packed'],
    transportMode: ['walking', 'public_transit', 'taxi', 'driving']
};
// The same limits /generate applies (it clamps duration to 14).
var MAX_TRIP_DAYS = 14;
var MAX_TRAVELERS = 20;
// What /nlu/converse sees of the chat: the last few messages, each capped.
var INTAKE_HISTORY_LIMIT = 10;
var INTAKE_MAX_MESSAGE_LENGTH = 2000;
var INTAKE_MAX_CANDIDATES = 10;

// How many alternative spots the Itinerary page's per-spot "similar
// attractions" carousel shows under each spot card (see POST
// /trip/similar-spots below).
var SIMILAR_SPOTS_CAROUSEL_TOPN = 3;

// The pool size /trip/similar-spots requests — deliberately smaller than
// itineraryPlanner.js's REPLACEMENT_OVERFETCH_MIN_COUNT (40), which the
// chat-based single-spot swap still uses unchanged. That swap is an
// explicit, one-off traveler action, so a rare LLM top-up (DS-Service's
// sourcespots is DB-first-then-LLM-top-up) is an acceptable wait. This
// lookup instead fires automatically on every Itinerary page load — a much
// higher-frequency, lower-value trigger — so it targets a count close to
// what /trip/generate itself already just requested for this exact
// destination (duration * SPOTS_PER_DAY * SPOT_REQUEST_BUFFER_MULTIPLIER),
// which is normally already sourced into Mongo by the time this runs,
// making this a DB-only hit rather than a fresh LLM call. Confirmed in
// testing: requesting the full 40 here could force a 40-spot top-up
// generation taking minutes, for a feature that's supposed to be a cheap,
// decorative enhancement.
var SIMILAR_SPOTS_POOL_MIN_COUNT = 20;

// Upper bound on how long /trip/similar-spots waits on DS-Service's spot
// pool before giving up and responding with empty candidate lists rather
// than hanging the request indefinitely — see SIMILAR_SPOTS_POOL_MIN_COUNT
// above for why a top-up is possible (if rare) here. Deliberately NOT
// applied to spotSourcing.sourceSpots() itself (used unchanged by
// /trip/generate and the chat-based swap, both of which legitimately need
// to wait out a real sourcing/top-up call) — this is a route-local budget
// for this one secondary/decorative feature only.
var SIMILAR_SPOTS_TIMEOUT_MS = 12000;

// Conversation stages for the Itinerary page's post-generation refinement
// chatbot (POST /trip/refine, below). Still a fixed stage machine; moving
// it onto the conversational pattern /intake uses is a planned follow-up.
var REFINE_STAGES = { CONFIRM: 'confirm', EDITING: 'editing', PICK_ACCOMMODATION: 'pick_accommodation', DONE: 'done' };

// The questions /intake falls back to when the conversation call fails,
// one per required detail (text in Utils/i18n.js).
var INTAKE_FALLBACK_QUESTION_KEYS = {
    destination: 'whereHeaded',
    duration: 'questionDuration',
    startDate: 'questionStartDate',
    numOfTravelers: 'questionNumOfTravelers'
};

// Real place lookup via Amap (see CLAUDE.md, "Planned: Lodging Flow", action
// item #2). Falls back to a single unverified candidate — today's prior
// placeholder behavior — if the API call fails or turns up nothing, so the
// stage machine keeps moving even without a working key/connection. Shared
// by the accommodation confirm flow (which shows every candidate for the
// traveler to pick from) and resolvePlacePoint below (which just takes the
// top match, no confirm step).
function lookupPlaceCandidates(query, city, lang, searchOptions) {
    return amapPlaces.searchPlaces(query, city, searchOptions)
        .then(function (candidates) {
            return candidates.length ? candidates : [fallbackCandidate(query, lang)];
        })
        .catch(function (err) {
            console.error('Place lookup failed:', err.message);
            return [fallbackCandidate(query, lang)];
        });
}

function fallbackCandidate(query, lang) {
    return { Name: query.trim(), Address: t(lang, 'addressNotVerified'), Latitude: null, Longitude: null };
}

// Query text → the Amap POI "type" substring a matching real place should
// carry. Amap's `type` field is a semicolon-separated Chinese category path
// (e.g. "交通设施服务;机场相关;机场" for an airport) — matching against it
// directly, rather than the numeric typecode, keeps this readable without a
// lookup table of Amap's category codes. Covers the two transit-hub cases an
// arrival/departure answer actually names; anything else falls through to
// today's untyped top-match behavior.
var EXPECTED_PLACE_TYPES = [
    { namePattern: /airport|机场/i, typeMatch: /机场/ },
    { namePattern: /train station|railway station|高铁站|火车站/i, typeMatch: /火车站/ }
];

// Picks the best candidate for a resolvePlacePoint query, preferring one
// whose Amap POI type matches the kind of place the query text names over
// blindly trusting candidates[0] (Amap's own fuzzy-match ranking). See
// CLAUDE.md Bugs: a translated (not transliterated) query like "Shanghai
// Pudong Airport" has near-zero token overlap with the airport's Chinese
// name, so Amap's fuzzy match can rank a same-named hotel first instead —
// this catches that case whenever the real airport/station still shows up
// somewhere in the candidate list, even if not ranked first. Falls back to
// candidates[0] when the query doesn't name a recognizable transit-hub type,
// or none of the candidates match it (e.g. the graceful unverified fallback,
// which carries no Type at all).
function pickBestCandidate(query, candidates) {
    var expected = EXPECTED_PLACE_TYPES.find(function (entry) { return entry.namePattern.test(query); });
    if (!expected) return candidates[0];

    var match = candidates.find(function (c) { return c.Type && expected.typeMatch.test(c.Type); });
    return match || candidates[0];
}

// Resolves a freeform place name (e.g. an NLU-extracted arrivalPoint/
// departurePoint) to a single best-match real-world point, with no
// traveler-facing confirm step — lower stakes than picking a hotel to stay
// at, this is just for anchoring the itinerary's route and plotting it on
// the map, so the top type-aware Amap match (or the graceful unverified
// fallback) is good enough. The destination only biases the search rather
// than limiting it: travelers often arrive from or leave through another
// city, and a city-limited search for "延吉机场" on a Harbin trip used to
// return Harbin's airport without any sign it was the wrong place (see
// describeResolvedPoints below for how the result is shown back).
// `nameEn` (the place's English name from the NLU call) makes the result
// bilingual; see Services/placeNames.js.
function resolvePlacePoint(name, city, lang, nameEn) {
    return lookupPlaceCandidates(name, city, lang, { cityLimit: false }).then(function (candidates) {
        return placeNames.bilingualPlace(pickBestCandidate(name, candidates), nameEn);
    });
}

// True when a departurePoint answer is meant to echo the arrival point
// rather than name a distinct place — either the LLM already substituted
// the arrival point's exact name (DS-Service's /nlu/converse prompt asks
// for that), or the traveler's raw text is a short referential
// phrase ("same", "same airport", "same place") that never named anything
// concrete for Amap to search on. Guards the resolvePlacePointFields
// short-circuit below (see CLAUDE.md Bugs: "same airport" fuzzy-matched to
// an unrelated restaurant instead of being recognized as the arrival point).
function isSamePlaceAnswer(departureText, arrivalPoint) {
    var normalized = departureText.trim().toLowerCase();
    if (placeNames.matchesPlaceName(arrivalPoint, departureText)) return true;
    return /^(the )?same( (place|airport|station|spot|one|point))?$/.test(normalized)
        || /^(还是|也是)?(同一个|一样的?|相同的?|同样的?)(机场|车站|火车站|高铁站|地方|地点)?$/.test(normalized);
}

// /intake gets arrivalPoint/departurePoint (if the message gave them) as raw
// place-name strings — this resolves them to real points in place, in
// parallel. Fields the traveler didn't just mention are left untouched.
//
// departurePoint gets one extra check first: a referential answer meaning
// "same as arrival" is resolved by reusing the already-resolved
// arrivalPoint object directly rather than re-running it through Amap's
// place-text-search, which has no way to know "same airport" refers back to
// a place already named earlier in the conversation and can fuzzy-match it
// to an unrelated real place instead (see CLAUDE.md Bugs).
function resolvePlacePointFields(otherPrefFields, destination, existingArrivalPoint, lang) {
    var resolutions = ['arrivalPoint', 'departurePoint']
        .filter(function (field) { return typeof otherPrefFields[field] === 'string' && otherPrefFields[field].trim(); })
        .map(function (field) {
            if (field === 'departurePoint' && existingArrivalPoint && isSamePlaceAnswer(otherPrefFields[field], existingArrivalPoint)) {
                otherPrefFields[field] = existingArrivalPoint;
                return Promise.resolve();
            }
            return resolvePlacePoint(otherPrefFields[field], destination, lang, otherPrefFields[field + 'En']).then(function (point) {
                otherPrefFields[field] = point;
            });
        });
    return Promise.all(resolutions).then(function () {
        delete otherPrefFields.arrivalPointEn;
        delete otherPrefFields.departurePointEn;
        return otherPrefFields;
    });
}

// One line per arrival/departure point resolved this turn, saying what it
// was matched to, so a wrong match is visible in the chat right away
// instead of only in the Trip Brief. A point with no coordinates is the
// unverified fallback (no Amap match) and says so. Returns '' when neither
// point was answered this turn.
function describeResolvedPoints(otherPrefFields, lang) {
    return ['arrivalPoint', 'departurePoint']
        .filter(function (field) { return otherPrefFields[field] && typeof otherPrefFields[field] === 'object'; })
        .map(function (field) {
            var point = otherPrefFields[field];
            var key = typeof point.Latitude === 'number' ? 'pointResolved' : 'pointNotOnMap';
            return t(lang, key, t(lang, field === 'arrivalPoint' ? 'arrivalPointLabel' : 'departurePointLabel'), placeNames.placeLabel(point, lang));
        })
        .join(' ');
}

// Picks an item out of a candidate/suggestion list by name (substring match)
// or by its 1-based position in the list, as presented to the user in chat.
function pickFromList(list, message) {
    var text = (message || '').trim();
    var lowerText = text.toLowerCase();
    var byPosition = list[parseInt(text, 10) - 1];
    if (byPosition) return byPosition;
    return list.find(function (item) {
        return [item.Name, item.NameZh].some(function (name) { return name && lowerText.includes(name.toLowerCase()); });
    });
}

// The destination's name in the reply language: `destinationNames[lang]`
// when intake got both names (see checkBriefUpdates),
// otherwise the name as the traveler typed it.
function destinationLabel(brief, lang) {
    var names = brief && brief.destinationNames;
    var localized = names && names[lang === 'zh' ? 'zh' : 'en'];
    return localized || (brief && brief.destination);
}

function fallbackSuggestions(tripBrief, lang) {
    var destination = destinationLabel(tripBrief, lang) || t(lang, 'fallbackDestination');
    return [
        { Name: t(lang, 'suggestedStay', 1, destination), Address: t(lang, 'addressPending'), Latitude: null, Longitude: null },
        { Name: t(lang, 'suggestedStay', 2, destination), Address: t(lang, 'addressPending'), Latitude: null, Longitude: null }
    ];
}

// Real suggestions via DS-Service's POST /datasourcing/sourceaccommodations.
// No longer called during intake (see CLAUDE.md's resolved accommodation-
// timing bug) — now called post-generation, from /refine's
// REFINE_STAGES.PICK_ACCOMMODATION flow (settleAccommodation() below), with
// a `{ destination, budget }`-shaped pseudo-brief built from the itinerary
// object rather than a real tripBrief — this function only ever reads those
// two fields, so it works unmodified. Falls back to a placeholder pair if
// DS-Service is unreachable or returns nothing, so the stage machine keeps
// moving either way.
function suggestAccommodations(tripBrief, lang) {
    var accessToken = generateAccessToken('', 'deepseek');
    return axios.post(process.env.DS_SERVICE_BASEURL + '/datasourcing/sourceaccommodations', {
        token: accessToken,
        ds: 'deepseek',
        city: tripBrief.destination,
        budget: tripBrief.budget
    }).then(function (res) {
        var accommodations = res.data.accommodations || [];
        if (!accommodations.length) {
            return fallbackSuggestions(tripBrief, lang);
        }
        return accommodations.map(function (a) {
            return { Name: a.Name, NameZh: a.NameZh, Address: a.Address, AddressZh: a.AddressZh, Latitude: a.Latitude, Longitude: a.Longitude };
        });
    }).catch(function (err) {
        console.error('Accommodation suggestion lookup failed:', err.message);
        return fallbackSuggestions(tripBrief, lang);
    });
}

// Sources hotel candidates near the itinerary's actual spots — not a
// city-wide search — once the traveler has confirmed they're happy with the
// generated plan (POST /refine's REFINE_STAGES.CONFIRM "no" branch).
// DS-Service's /datasourcing/sourceaccommodations still only accepts
// city+budget (no location-biasing parameter — a documented future
// enhancement on DS-Service's side), so this reuses suggestAccommodations()
// as-is and sorts the result TBS-side by distance to the spot centroid
// instead — the same over-fetch/client-side-filter precedent this codebase
// already used for spot-swap replacement sourcing (see itineraryPlanner.js's
// findReplacementSpots). A single TBS-side change, no DS-Service contract
// change, no cross-repo dependency.
function settleAccommodation(itinerary, lang) {
    var allSpots = (itinerary.days || []).reduce(function (acc, day) {
        return acc.concat(day.Spots || []);
    }, []);
    var budget = itinerary.budget || 'mid-range'; // matches DB_Trip.js's Budget schema default
    return suggestAccommodations({ destination: itinerary.destination, budget: budget }, lang)
        .then(function (candidates) {
            var sorted = sortAccommodationsByProximity(candidates, allSpots);
            var listing = sorted.map(function (c, i) {
                return (i + 1) + '. ' + placeNames.placeLabel(c, lang) + '\n' + placeNames.placeAddress(c, lang);
            }).join('\n\n');
            var reply = t(lang, 'accommodationSettleIntro') + '\n\n' +
                listing +
                '\n\n' + t(lang, 'accommodationSettleOutro');
            return { reply: reply, candidates: sorted };
        });
}

// Turns a hotel name the traveler gave into a candidate list to pick from
// (Amap matches, plus budget-tier alternatives when the place is only "in
// mind", not booked). The listing is added to the chat reply and the
// candidates go on the brief, which shows them on the map; the next turn's
// pick comes back as /nlu/converse's `pickedIndex`. The alternatives are
// LLM-sourced (DS-Service), so they're fetched once per intake and carried
// on the brief rather than re-fetched on every search.
function presentAccommodationCandidates(query, tripBrief, accommodationChoice, lang) {
    var wantsAlternatives = accommodationChoice === 'has_place_in_mind';
    var alreadyFetched = tripBrief.accommodationAlternativesFetched;
    var alternativesPromise = wantsAlternatives && !alreadyFetched
        ? suggestAccommodations({ destination: tripBrief.destination, budget: tripBrief.budget || 'mid-range' }, lang)
        : Promise.resolve(tripBrief.accommodationAlternatives || []);

    // Amap's matches only have Chinese names; one translation call gives
    // them English names too (Services/placeNames.js).
    var matchesPromise = lookupPlaceCandidates(query, tripBrief.destination, lang).then(placeNames.withEnglishNames);
    return Promise.all([matchesPromise, alternativesPromise]).then(function (results) {
        var matches = results[0];
        var alternatives = results[1];
        var matchedNames = matches.map(function (c) { return c.Name.toLowerCase(); });
        var newAlternatives = alternatives.filter(function (a) { return !matchedNames.includes(a.Name.toLowerCase()); });
        var candidates = matches.concat(newAlternatives).slice(0, INTAKE_MAX_CANDIDATES);

        var listing = candidates.map(function (c, i) {
            return (i + 1) + '. ' + placeNames.placeLabel(c, lang) + '\n' + placeNames.placeAddress(c, lang);
        }).join('\n\n');
        var intro = matches.length > 1
            ? t(lang, 'accommodationListingSimilar')
            : t(lang, 'accommodationListingConfirm', query.trim());
        if (wantsAlternatives && newAlternatives.length) {
            intro += '\n\n' + t(lang, 'accommodationListingAlternativesIntro');
        }
        return {
            text: intro + '\n\n' + listing + '\n\n' + t(lang, 'accommodationListingOutro'),
            fields: {
                accommodationChoice: accommodationChoice,
                accommodationCandidates: candidates,
                accommodationAlternatives: alternatives,
                accommodationAlternativesFetched: wantsAlternatives ? true : alreadyFetched
            }
        };
    });
}

function isFilled(value) {
    return value !== undefined && value !== null && value !== '';
}

function missingFields(brief, fields) {
    return fields.filter(function (field) { return !isFilled(brief[field]); });
}

var ACCOMMODATION_STATUS_BY_CHOICE = { has_place_booked: 'booked', has_place_in_mind: 'in_mind', no_place: 'none' };
var ACCOMMODATION_CHOICE_BY_STATUS = { booked: 'has_place_booked', in_mind: 'has_place_in_mind', none: 'no_place' };

// The chat so far as /nlu/converse expects it: the last few messages the
// client sent (`history`, oldest first, without the current one), then the
// current message. The trip state the LLM sees is the server's own: the
// brief, what's missing and the lodging status.
function buildConverseRequest(message, history, tripBrief, candidates, lang) {
    var messages = (Array.isArray(history) ? history : [])
        .filter(function (m) { return m && (m.sender === 'user' || m.sender === 'bot') && typeof m.text === 'string' && m.text.trim(); })
        .slice(-INTAKE_HISTORY_LIMIT)
        .map(function (m) { return { role: m.sender === 'user' ? 'traveler' : 'assistant', content: m.text.trim().slice(0, INTAKE_MAX_MESSAGE_LENGTH) }; });
    messages.push({ role: 'traveler', content: message.slice(0, INTAKE_MAX_MESSAGE_LENGTH) });

    var brief = {};
    ['destination', 'duration', 'startDate', 'numOfTravelers', 'budget', 'pace', 'transportMode'].forEach(function (field) {
        if (isFilled(tripBrief[field])) brief[field] = tripBrief[field];
    });
    if (tripBrief.destinationNames) {
        brief.destinationEn = tripBrief.destinationNames.en;
        brief.destinationZh = tripBrief.destinationNames.zh;
    }
    ['arrivalPoint', 'departurePoint'].forEach(function (field) {
        var label = placeNames.placeLabel(tripBrief[field], lang);
        if (label) brief[field] = label;
    });

    var optional = missingFields(tripBrief, INTAKE_OPTIONAL_FIELDS);
    if (!tripBrief.accommodationChoice && !tripBrief.accommodation) optional.push('accommodation');

    return {
        lang: lang === 'zh' ? 'zh' : 'en',
        messages: messages,
        brief: brief,
        missing: { required: missingFields(tripBrief, INTAKE_REQUIRED_FIELDS), optional: optional },
        accommodation: {
            status: tripBrief.accommodation ? 'booked' : (ACCOMMODATION_STATUS_BY_CHOICE[tripBrief.accommodationChoice] || null),
            name: tripBrief.accommodation ? placeNames.placeLabel(tripBrief.accommodation, lang) : null
        },
        candidates: candidates.slice(0, INTAKE_MAX_CANDIDATES).map(function (c) {
            return { name: placeNames.placeLabel(c, lang), address: placeNames.placeAddress(c, lang) || '' };
        })
    };
}

// Used when /nlu/converse fails: rule-based extraction (no LLM call) in the
// same shape the LLM would have answered, with no reply of its own, so the
// rest of the turn runs unchanged and ends with a canned question.
function fallbackTurn(message) {
    var updates = ruleBasedExtraction.extractOtherPrefs(message);
    var destination = ruleBasedExtraction.extractDestination(message);
    if (destination) updates.destination = destination;
    return { reply: null, briefUpdates: updates, accommodation: {}, intent: 'info', isFallback: true };
}

function todayIso() {
    return new Date().toISOString().slice(0, 10);
}

// DS-Service already keeps only known fields with valid values; this applies
// the product's own limits on top (trip length, group size, no start date in
// the past) and says so in the reply when it drops one, so a value the
// traveler gave never silently disappears. arrivalPoint/departurePoint come
// back separately: they still need an Amap lookup.
function checkBriefUpdates(raw, intent) {
    var fields = {};
    var points = {};
    var notes = [];
    if (!raw || typeof raw !== 'object' || intent === 'off_topic') return { fields: fields, points: points, notes: notes };

    if (intent !== 'multi_city' && typeof raw.destination === 'string' && raw.destination.trim()) {
        fields.destination = raw.destination.trim();
        var en = typeof raw.destinationEn === 'string' && raw.destinationEn.trim();
        var zh = typeof raw.destinationZh === 'string' && raw.destinationZh.trim();
        fields.destinationNames = en && zh ? { en: en, zh: zh } : null;
    }

    var duration = Number(raw.duration);
    if (Number.isInteger(duration) && duration >= 1) {
        if (duration <= MAX_TRIP_DAYS) fields.duration = duration;
        else notes.push(['tripTooLong', MAX_TRIP_DAYS]);
    }
    var travelers = Number(raw.numOfTravelers);
    if (Number.isInteger(travelers) && travelers >= 1 && travelers <= MAX_TRAVELERS) fields.numOfTravelers = travelers;

    if (typeof raw.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.startDate)) {
        if (raw.startDate >= todayIso()) fields.startDate = raw.startDate;
        else notes.push(['startDateInPast']);
    }

    Object.keys(INTAKE_ENUMS).forEach(function (field) {
        if (INTAKE_ENUMS[field].includes(raw[field])) fields[field] = raw[field];
    });

    ['arrivalPoint', 'arrivalPointEn', 'departurePoint', 'departurePointEn'].forEach(function (field) {
        if (typeof raw[field] === 'string' && raw[field].trim()) points[field] = raw[field].trim();
    });
    return { fields: fields, points: points, notes: notes };
}

// What the turn means for lodging. A pick from the candidates on screen
// wins; then "not booked" (suggestions come after generation, on the
// Itinerary page); then a named place, which starts an Amap search. The
// number-or-name pickFromList match is only used when the LLM call failed:
// with the LLM it would misread an answer like "3 days" as candidate 3.
function resolveAccommodationTurn(turn, message, tripBrief, candidates, lang) {
    var accommodation = turn.accommodation || {};
    var picked = null;
    if (candidates.length) {
        if (accommodation.pickedIndex) picked = candidates[accommodation.pickedIndex - 1] || null;
        if (!picked && turn.isFallback) picked = pickFromList(candidates, message) || null;
    }
    if (picked) {
        return Promise.resolve({
            text: '',
            fields: {
                accommodation: Object.assign({}, picked, { Source: 'user-provided' }),
                accommodationChoice: tripBrief.accommodationChoice || 'has_place_booked',
                accommodationCandidates: null
            }
        });
    }
    if (accommodation.status === 'none') {
        return Promise.resolve({ text: '', fields: { accommodationChoice: 'no_place', accommodationCandidates: null } });
    }
    var choice = ACCOMMODATION_CHOICE_BY_STATUS[accommodation.status] || null;
    if (accommodation.name) {
        var briefForSearch = Object.assign({}, tripBrief, turn.destinationUpdate || {});
        return presentAccommodationCandidates(accommodation.name, briefForSearch, choice || tripBrief.accommodationChoice || 'has_place_booked', lang);
    }
    return Promise.resolve({ text: '', fields: choice ? { accommodationChoice: choice } : {} });
}

// The reply for a turn without one from the LLM: the question for the next
// missing required detail, or the ready line.
function fallbackReply(brief, lang) {
    var missing = missingFields(brief, INTAKE_REQUIRED_FIELDS);
    return missing.length ? t(lang, INTAKE_FALLBACK_QUESTION_KEYS[missing[0]]) : t(lang, 'readyToGenerate');
}

// Trip intake: one conversational turn. DS-Service's /nlu/converse writes
// the reply and picks up the trip details from the conversation; this route
// checks those details against the product's limits, resolves places with
// Amap, adds what was matched to the reply, and reports whether the brief
// has what generation needs (`ready`). Stateless like the rest of /trip: the
// client sends the brief and the recent chat each turn. See CLAUDE.md,
// "Job-ready plan", step 1, for the design.
router.post('/intake', function (req, res) {
    var lang = req.lang;
    var message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
    if (!message) return res.status(400).json({ message: t(lang, 'intakeEmptyMessage') });
    var tripBrief = req.body.tripBrief && typeof req.body.tripBrief === 'object' ? req.body.tripBrief : {};
    var candidates = Array.isArray(tripBrief.accommodationCandidates) ? tripBrief.accommodationCandidates : [];

    nluExtraction.converse(buildConverseRequest(message, req.body.history, tripBrief, candidates, lang))
        .catch(function (err) {
            console.error('Intake conversation failed, falling back to a canned question:', err.message);
            return fallbackTurn(message);
        })
        .then(function (turn) {
            var checked = checkBriefUpdates(turn.briefUpdates, turn.intent);
            var fields = checked.fields;
            // The same destination repeated without both names would
            // otherwise wipe the names intake already has.
            if (fields.destination === tripBrief.destination && !fields.destinationNames) {
                delete fields.destination;
                delete fields.destinationNames;
            }
            turn.destinationUpdate = fields.destination ? { destination: fields.destination } : null;
            var destination = fields.destination || tripBrief.destination;

            return Promise.all([
                resolvePlacePointFields(checked.points, destination, tripBrief.arrivalPoint, lang),
                resolveAccommodationTurn(turn, message, tripBrief, candidates, lang)
            ]).then(function (results) {
                var points = results[0];
                var lodging = results[1];
                Object.assign(fields, points, lodging.fields);
                var merged = Object.assign({}, tripBrief, fields);
                var ready = missingFields(merged, INTAKE_REQUIRED_FIELDS).length === 0;

                // "Just plan it": the optional details the traveler skipped
                // get the defaults, shown on the brief's chips.
                if (turn.intent === 'ready' && ready) {
                    Object.keys(INTAKE_DEFAULTS).forEach(function (field) {
                        if (!isFilled(merged[field])) fields[field] = INTAKE_DEFAULTS[field];
                    });
                }

                var parts = [turn.reply || fallbackReply(merged, lang)];
                var resolved = describeResolvedPoints(points, lang);
                if (resolved) parts.push(t(lang, 'resolvedPointsNote', resolved));
                checked.notes.forEach(function (note) { parts.push(t.apply(null, [lang].concat(note))); });
                if (lodging.text) parts.push(lodging.text);

                res.json({ reply: parts.join('\n\n'), extractedFields: fields, ready: ready });
            });
        })
        .catch(function (err) {
            console.error('Trip intake error:', err);
            res.status(502).json({ message: t(lang, 'intakeGenericError') });
        });
});

// Real itinerary generation via Services/spotSourcing.js (DS-Service) +
// Services/itineraryPlanner.js (geographic day clustering) — see CLAUDE.md,
// "Planned: Real Trip-Generation Data". Falls back to
// Services/fallbackItinerary.js only on a DS-Service network/HTTP error or
// zero spots returned — a partial real result (fewer spots than requested
// for an obscure city) still proceeds, since the planner already degrades
// gracefully rather than crashing.
router.post('/generate', function (req, res) {
    var tripBrief = req.body.tripBrief;
    if (!tripBrief || !tripBrief.destination) {
        return res.status(400).json({ message: t(req.lang, 'missingDestination') });
    }

    var duration = Math.max(1, Math.min(14, Number(tripBrief.duration) || 3));
    // Padded since day-sizing is now time-based, not a hard per-day count —
    // see SPOT_REQUEST_BUFFER_MULTIPLIER in itineraryPlanner.js.
    var minSpots = Math.max(6, Math.ceil(duration * SPOTS_PER_DAY * SPOT_REQUEST_BUFFER_MULTIPLIER));

    spotSourcing.sourceSpots(tripBrief.destination, minSpots)
        .then(function (spots) {
            if (!spots.length) {
                return res.json(generateFallbackItinerary(tripBrief, req.lang));
            }
            return arrangeIntoDays(spots, duration, tripBrief.accommodation, tripBrief.pace, tripBrief.transportMode, tripBrief.arrivalPoint, tripBrief.departurePoint)
                .then(function (days) {
                    res.json({
                        destination: tripBrief.destination,
                        destinationNames: tripBrief.destinationNames || null,
                        days: days,
                        accommodation: tripBrief.accommodation || null,
                        arrivalPoint: tripBrief.arrivalPoint || null,
                        departurePoint: tripBrief.departurePoint || null,
                        budget: tripBrief.budget || null,
                        // Itinerary.js's map uses this to pick which AMap routing
                        // plugin (Driving/Walking/Transfer) draws each day's real
                        // navigation route — see CLAUDE.md's route-drawing item.
                        transportMode: tripBrief.transportMode || null
                    });
                });
        })
        .catch(function (err) {
            console.error('Real itinerary generation failed, falling back:', err.message);
            res.json(generateFallbackItinerary(tripBrief, req.lang));
        });
});

// Targeted edits to an already-generated itinerary, from the Itinerary
// page's persistent refinement chatbot — see CLAUDE.md, "Redesign the
// Itinerary page around a persistent chatbot". Fully stateless, same
// pattern as /intake and /generate: the client resends the full itinerary
// object every turn (the same shape /generate returns) rather than this
// route addressing a saved Mongo `_id` — nothing here touches the DB, so
// DB_Trip.js's Days/Spots sub-schemas being `{ _id: false }` never comes
// into play. Persistence stays the existing separate, explicit saveTrip()
// action, which naturally picks up whatever edits happened first.
router.post('/refine', function (req, res) {
    var message = req.body.message || '';
    var itinerary = req.body.itinerary;
    var stage = req.body.refinementStage || REFINE_STAGES.CONFIRM;

    if (!itinerary || !Array.isArray(itinerary.days)) {
        return res.status(400).json({ message: t(req.lang, 'missingItinerary') });
    }

    function respond(reply, nextStage, updatedItinerary, extra) {
        var payload = { reply: reply, stage: nextStage };
        if (updatedItinerary) payload.itinerary = updatedItinerary;
        if (extra) Object.assign(payload, extra);
        res.json(payload);
    }
    function respondError(err) {
        console.error('Trip refine error:', err);
        res.status(502).json({ message: t(req.lang, 'refineGenericError') });
    }

    // The Itinerary page's per-spot "similar attractions" carousel (POST
    // /trip/similar-spots below) already knows exactly which candidate the
    // traveler clicked — no NLU guessing needed, so it sends the chosen
    // replacement directly instead of a chat `message`. Checked ahead of the
    // stage switch below, not inside it, since this is a standalone UI
    // action available regardless of where the chat conversation currently
    // sits (e.g. before the traveler has ever answered the initial "want to
    // change anything?" prompt) — same itinerary-mutation path as the
    // chat-driven swap (applyChosenReplacement shares replaceSpotInDay's
    // splice/route-recompute step), just a second, more discoverable entry
    // point onto it. Always leaves the conversation in EDITING afterward so
    // a follow-up chat message continues naturally from there.
    if (req.body.directSwap) {
        var directSwap = req.body.directSwap;
        var directResult = applyChosenReplacement(itinerary, directSwap.dayNumber, directSwap.targetSpotName, directSwap.replacement, req.lang);
        if (!directResult.ok) {
            return respond(directResult.reply, REFINE_STAGES.EDITING);
        }
        return respond(directResult.reply + t(req.lang, 'refineAnythingElseSuffix'), REFINE_STAGES.EDITING, directResult.itinerary);
    }

    // Same standalone-action pattern as directSwap above, for the Itinerary
    // page's drag-and-drop reorder/move (see CLAUDE.md, "Drag-and-drop
    // reordering of spot cards") — the UI already knows the exact source
    // day/spot and destination day/index from the drag gesture itself, so
    // this goes straight to moveSpot's array surgery, no NLU/chat parsing.
    if (req.body.directMove) {
        var directMove = req.body.directMove;
        var moveResult = moveSpot(itinerary, directMove.sourceDayNumber, directMove.spotName, directMove.destDayNumber, directMove.destIndex, req.lang);
        if (!moveResult.ok) {
            return respond(moveResult.reply, REFINE_STAGES.EDITING);
        }
        return respond(moveResult.reply + t(req.lang, 'refineAnythingElseSuffix'), REFINE_STAGES.EDITING, moveResult.itinerary);
    }

    switch (stage) {
        case REFINE_STAGES.CONFIRM: {
            nluExtraction.extractYesNo(message, 'whether the traveler wants to change anything about the generated itinerary')
                .then(function (choice) {
                    if (choice === 'yes') {
                        respond(t(req.lang, 'refineWhatToChange'), REFINE_STAGES.EDITING);
                    } else if (choice === 'no') {
                        // itinerary.accommodation is falsy only on the
                        // no-place intake path (see CLAUDE.md's resolved
                        // accommodation-timing bug) — a real user-provided
                        // pick is always a truthy object here (possibly with
                        // null Lat/Lng if the Amap lookup failed, but still
                        // truthy), so this never overrides an
                        // already-booked/in-mind place.
                        if (!itinerary.accommodation) {
                            return settleAccommodation(itinerary, req.lang).then(function (result) {
                                respond(result.reply, REFINE_STAGES.PICK_ACCOMMODATION, null, { accommodationCandidates: result.candidates });
                            });
                        }
                        respond(t(req.lang, 'refineEnjoyTrip'), REFINE_STAGES.DONE);
                    } else {
                        respond(t(req.lang, 'refineConfirmChangeAnything'), REFINE_STAGES.CONFIRM);
                    }
                })
                .catch(respondError);
            break;
        }

        case REFINE_STAGES.PICK_ACCOMMODATION: {
            // Separate from EDITING's spot-swap parsing below — this is a
            // plain pickFromList match against the candidate list just
            // presented, same mechanism (and same statelessness workaround:
            // the client must resend accommodationCandidates every turn,
            // the way /trip/intake gets them back on the trip brief).
            var candidates = req.body.accommodationCandidates || [];
            var picked = pickFromList(candidates, message);

            if (!picked) {
                respond(
                    t(req.lang, 'refinePickAccommodation'),
                    REFINE_STAGES.PICK_ACCOMMODATION,
                    null,
                    { accommodationCandidates: candidates }
                );
                break;
            }

            var updatedItinerary = applyAccommodation(itinerary, Object.assign({}, picked, { Source: 'suggested' }));
            respond(
                t(req.lang, 'refineGreatChoice', placeNames.placeLabel(picked, req.lang)),
                REFINE_STAGES.EDITING,
                updatedItinerary
            );
            break;
        }

        case REFINE_STAGES.EDITING:
        case REFINE_STAGES.DONE: {
            // Any message once past the initial confirm — including one sent
            // after previously answering "no" — is treated as an edit
            // instruction; a traveler changing their mind later is the same
            // operation "yes" up front would have led to.
            nluExtraction.extractSpotSwap(message, 'identifying which day, which existing spot, and what kind of replacement the traveler wants for their itinerary')
                .then(function (swap) {
                    // No day given: if the named spot is unique across the
                    // whole trip, that already says which day it's on.
                    var dayNumber = swap.dayNumber || inferDayNumberForSpot(itinerary, swap.targetSpotHint);
                    if (!dayNumber) {
                        return respond(t(req.lang, 'refineWhichDayWhatChange'), REFINE_STAGES.EDITING);
                    }
                    return replaceSpotInDay(itinerary, dayNumber, swap.targetSpotHint, swap.replacementCategory, req.lang)
                        .then(function (result) {
                            if (!result.ok) {
                                return respond(result.reply, REFINE_STAGES.EDITING);
                            }
                            respond(result.reply + t(req.lang, 'refineAnythingElseSuffix'), REFINE_STAGES.EDITING, result.itinerary);
                        });
                })
                .catch(respondError);
            break;
        }

        default:
            respond(t(req.lang, 'refineWantToChangeAnything'), REFINE_STAGES.CONFIRM);
    }
});

// Powers the Itinerary page's per-spot "similar attractions" carousel: for
// every spot currently in the itinerary, returns up to
// SIMILAR_SPOTS_CAROUSEL_TOPN ranked alternatives from the same city's
// already-sourced spot pool (see itineraryPlanner.js's
// rankReplacementCandidates). Fetches that pool exactly once — not once per
// spot — since every spot in a trip shares the same destination; ranking
// itself is then an in-memory, no-network step per spot. Unauthenticated,
// same as /intake, /generate, /refine — the Itinerary page works without
// login.
router.post('/similar-spots', function (req, res) {
    var itinerary = req.body.itinerary;
    if (!itinerary || !Array.isArray(itinerary.days)) {
        return res.status(400).json({ message: t(req.lang, 'missingItinerary') });
    }

    var allSpots = itinerary.days.reduce(function (acc, day) {
        return acc.concat(day.Spots || []);
    }, []);
    var usedNames = new Set(allSpots.map(function (s) { return s.Name.toLowerCase(); }));

    // Races the pool fetch against SIMILAR_SPOTS_TIMEOUT_MS — if DS-Service
    // needs an LLM top-up (slow) rather than a DB-only hit (fast, the
    // common case right after /trip/generate sourced this same
    // destination), this gives up and renders with no candidates rather
    // than leaving the Itinerary page's carousel row hanging indefinitely.
    var timeoutPool = new Promise(function (resolve) {
        setTimeout(function () { resolve([]); }, SIMILAR_SPOTS_TIMEOUT_MS);
    });

    Promise.race([spotSourcing.sourceSpots(itinerary.destination, SIMILAR_SPOTS_POOL_MIN_COUNT), timeoutPool])
        .then(function (pool) {
            var rankedBySpot = allSpots.map(function (spot) {
                return rankReplacementCandidates(pool, usedNames, spot, SIMILAR_SPOTS_CAROUSEL_TOPN);
            });

            // The same candidate frequently comes up for more than one spot
            // in the itinerary (same city pool) — photo lookups are deduped
            // by name here rather than fetched once per occurrence.
            var byName = new Map();
            rankedBySpot.forEach(function (candidates) {
                candidates.forEach(function (candidate) { byName.set(candidate.Name, candidate); });
            });

            return attachPhotos(Array.from(byName.values())).then(function (withPhotos) {
                var photosByName = new Map(withPhotos.map(function (spot) { return [spot.Name, spot]; }));
                var candidatesBySpot = {};
                allSpots.forEach(function (spot, i) {
                    candidatesBySpot[spot.Name] = rankedBySpot[i].map(function (candidate) {
                        return photosByName.get(candidate.Name) || candidate;
                    });
                });
                res.json({ candidatesBySpot: candidatesBySpot });
            });
        })
        .catch(function (err) {
            console.error('Similar-spots lookup failed:', err);
            res.status(502).json({ message: t(req.lang, 'similarSpotsError') });
        });
});

// Real navigation route for one leg of the Itinerary map (a pair of
// consecutive stops in a day's Route array) — see Itinerary.js's
// updateMarkers(), which calls this once per leg rather than sending the
// whole day at once, matching the per-leg shape Services/amapRouting.js's
// underlying Amap REST calls need anyway. Unauthenticated, same as
// /intake, /generate, /refine — the Itinerary page works without login.
router.post('/route', function (req, res) {
    var origin = req.body.origin;
    var destination = req.body.destination;
    if (!Array.isArray(origin) || !Array.isArray(destination)) {
        return res.status(400).json({ message: t(req.lang, 'missingOriginDestination') });
    }

    amapRouting.getRoutePath(origin, destination, req.body.transportMode, req.body.city)
        .then(function (path) { res.json({ path: path || null }); })
        .catch(function () { res.json({ path: null }); });
});

// destinationNames is `{ en, zh }` on the wire and `{ En, Zh }` in Mongo,
// like every other DB field (PascalCase). Missing or partial names store as
// null so the UI falls back to Destination as typed.
function toDestinationNamesDoc(names) {
    return names && names.en && names.zh ? { En: names.en, Zh: names.zh } : null;
}

function fromDestinationNamesDoc(doc) {
    return doc && doc.En && doc.Zh ? { en: doc.En, zh: doc.Zh } : null;
}

// Creates a trip on first save, then is also the auto-save target for every
// later edit made on the Itinerary page (see tripAction.js's
// autoSaveTrip()) — the frontend POSTs here once (no `_id` yet) and PUTs to
// /:id (below) on every subsequent change, so there's no manual "Save Trip"
// button/action anymore.
router.post('/', passport.authenticate('jwt', { session: false }), function (req, res) {
    var body = req.body;

    spotPhotos.findSpotPhoto(body.destination, body.destination).then(function (coverPhoto) {
        var trip = new Trip({
            Owner: req.user.id,
            Destination: body.destination,
            DestinationNames: toDestinationNamesDoc(body.destinationNames),
            Duration: body.days ? body.days.length : 0,
            NumOfTravelers: body.numOfTravelers,
            Budget: body.budget,
            Pace: body.pace,
            TransportMode: body.transportMode,
            Preferences: body.preferences,
            Accommodation: body.accommodation,
            ArrivalPoint: body.arrivalPoint,
            DeparturePoint: body.departurePoint,
            LivingPreference: body.livingPreference,
            Days: body.days,
            StartDate: body.startDate,
            CoverPhoto: coverPhoto
        });

        return trip.save().then(function (saved) {
            req.user.TripHistory.push({ TripID: saved._id });
            return req.user.save().then(function () { res.json(saved); });
        });
    }).catch(function (err) {
        console.log(err);
        res.status(400).json({ message: t(req.lang, 'failedToSaveTrip') });
    });
});

// Updates an already-saved trip in place — the auto-save target for every
// edit after the initial POST above (refine-chat swaps, accommodation
// picks, ...). Ownership-checked the same way GET /:id is. Doesn't
// re-derive CoverPhoto — the destination a trip was created for doesn't
// change via these edits, so the original lookup still applies.
router.put('/:id', passport.authenticate('jwt', { session: false }), function (req, res) {
    var body = req.body;
    Trip.findOneAndUpdate(
        { _id: req.params.id, Owner: req.user.id },
        {
            Destination: body.destination,
            DestinationNames: toDestinationNamesDoc(body.destinationNames),
            Duration: body.days ? body.days.length : 0,
            NumOfTravelers: body.numOfTravelers,
            Budget: body.budget,
            Pace: body.pace,
            TransportMode: body.transportMode,
            Preferences: body.preferences,
            Accommodation: body.accommodation,
            ArrivalPoint: body.arrivalPoint,
            DeparturePoint: body.departurePoint,
            LivingPreference: body.livingPreference,
            Days: body.days,
            StartDate: body.startDate
        },
        { new: true }
    )
        .then(function (trip) {
            if (!trip) return res.status(404).json({ message: t(req.lang, 'tripNotFound') });
            res.json(trip);
        })
        .catch(function (err) {
            console.log(err);
            res.status(400).json({ message: t(req.lang, 'failedToUpdateTrip') });
        });
});

// List the logged-in traveler's saved trips, split into past/upcoming —
// backs the profile page's trip history (see TBS's CLAUDE.md's "Pending
// Tasks", "Build a profile management page"). Registered before GET /:id so
// the literal path "mine" isn't swallowed by that route's :id param.
// Deliberately lean (no Days/Spots) — the profile page only needs enough to
// render a trip card; the full document is fetched on demand via GET /:id
// when a traveler clicks into one.
router.get('/mine', passport.authenticate('jwt', { session: false }), function (req, res) {
    User.findById(req.user.id)
        .populate('TripHistory.TripID', 'Destination DestinationNames NumOfTravelers Budget StartDate CreatedAt Duration CoverPhoto')
        .then(function (user) {
            var now = new Date();
            var past = [];
            var upcoming = [];
            user.TripHistory.forEach(function (entry) {
                var trip = entry.TripID;
                if (!trip) return; // trip was deleted after being added to history
                var summary = {
                    id: trip._id,
                    destination: trip.Destination,
                    destinationNames: fromDestinationNamesDoc(trip.DestinationNames),
                    numOfTravelers: trip.NumOfTravelers,
                    budget: trip.Budget,
                    startDate: trip.StartDate,
                    createdAt: trip.CreatedAt,
                    duration: trip.Duration,
                    coverPhoto: trip.CoverPhoto
                };
                // No StartDate yet (asked during intake, but optional) reads
                // as "not yet happened" rather than a bucket of its own.
                if (trip.StartDate && trip.StartDate < now) {
                    past.push(summary);
                } else {
                    upcoming.push(summary);
                }
            });
            res.json({ past: past, upcoming: upcoming });
        })
        .catch(function (err) {
            console.log(err);
            res.status(400).json({ message: t(req.lang, 'failedToLoadHistory') });
        });
});

router.get('/:id', passport.authenticate('jwt', { session: false }), function (req, res) {
    Trip.findOne({ _id: req.params.id, Owner: req.user.id })
        .then(function (trip) {
            if (!trip) return res.status(404).json({ message: t(req.lang, 'tripNotFound') });
            res.json(trip);
        })
        .catch(function (err) {
            console.log(err);
            res.status(400).json({ message: t(req.lang, 'invalidTripId') });
        });
});

module.exports = router;
