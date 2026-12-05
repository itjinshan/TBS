var axios = require('axios');
var generateAccessToken = require('../Config/jwtgenerator');
var ruleBasedExtraction = require('./ruleBasedExtraction');

function callExtract(message, fields, context) {
    var accessToken = generateAccessToken('', 'deepseek');
    return axios.post(process.env.DS_SERVICE_BASEURL + '/nlu/extract', {
        token: accessToken,
        ds: 'deepseek',
        message: message,
        fields: fields,
        context: context
    }).then(function (res) {
        return res.data.extracted || {};
    });
}

function isPresent(value) {
    return value !== null && value !== undefined;
}

// Real field extraction via DS-Service's POST /nlu/extract (see CLAUDE.md,
// "Planned: Real Trip-Generation Data", action item #4). Each function below
// falls back internally to the matching Services/ruleBasedExtraction.js
// function on any failure (network error, timeout, non-2xx, malformed JSON)
// — always resolves, never rejects, so APIs/trip.js's call sites don't need
// their own try/catch. Mirrors the existing lookupAccommodationCandidates/
// suggestAccommodations fallback pattern already in trip.js.
//
// Unlike the old synchronous regex functions, these return Promises.

// `context` disambiguates what's being confirmed — unlike the old regex,
// the LLM has no other way to know what a bare "yes"/"no" is answering.
function extractYesNo(message, context) {
    return callExtract(message, ['yesno'], context).then(function (extracted) {
        return isPresent(extracted.yesno) ? extracted.yesno : undefined;
    }).catch(function (err) {
        console.error('NLU yes/no extraction failed, falling back to regex:', err.message);
        return ruleBasedExtraction.extractYesNo(message);
    });
}

// Parses a free-text itinerary-edit instruction (e.g. "swap day 2's museum
// for something more outdoorsy") into which day, which existing spot
// (a name/description hint, not necessarily an exact match), and what
// category of replacement the traveler wants. No rule-based fallback here —
// there's no regex equivalent for this shape of extraction — a DS-Service
// failure just resolves to {}, letting the caller re-ask instead of guessing.
function extractSpotSwap(message, context) {
    return callExtract(message, ['dayNumber', 'targetSpotHint', 'replacementCategory'], context).then(function (extracted) {
        var result = {};
        if (isPresent(extracted.dayNumber)) result.dayNumber = Number(extracted.dayNumber);
        if (isPresent(extracted.targetSpotHint)) result.targetSpotHint = extracted.targetSpotHint;
        if (isPresent(extracted.replacementCategory)) result.replacementCategory = extracted.replacementCategory;
        return result;
    }).catch(function (err) {
        console.error('NLU spot-swap extraction failed:', err.message);
        return {};
    });
}

// One trip-intake chat turn via DS-Service's POST /nlu/converse: the
// assistant's reply plus the trip details the traveler gave, from one LLM
// call (see DS-Service's API Contract). `request` is the body without the
// token or data source. Unlike the functions above this one rejects on any
// failure: APIs/trip.js's /intake owns the fallback (a canned question for
// the next missing detail, rule-based extraction, no further LLM call).
function converse(request) {
    var accessToken = generateAccessToken('', 'deepseek');
    return axios.post(process.env.DS_SERVICE_BASEURL + '/nlu/converse', Object.assign({
        token: accessToken,
        ds: 'deepseek'
    }, request)).then(function (res) {
        if (!res.data || typeof res.data.reply !== 'string') throw new Error('DS-Service converse returned no reply');
        return res.data;
    });
}

module.exports = { extractYesNo, extractSpotSwap, converse };
