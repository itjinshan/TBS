var axios = require('axios');
var generateAccessToken = require('../Config/jwtgenerator');

// Place names (arrival/departure points, hotels) in both UI languages, the
// same shape spots already use: `Name`/`Address` for English (or the only
// name known) and `NameZh`/`AddressZh` for Chinese. Amap only returns
// Chinese, so an Amap result keeps its official Chinese name as NameZh and
// gets its English name either from the NLU call that parsed the
// traveler's answer (arrival/departure) or from one batched DS-Service
// /nlu/translate-names call (hotel search results).

var CHINESE = /[一-鿿]/;

function hasChinese(text) {
    return typeof text === 'string' && CHINESE.test(text);
}

// An Amap (or Amap-shaped) place made bilingual. `nameEn` is its English
// name when known; without one, Name stays the Chinese name so there's
// always something to show.
function bilingualPlace(place, nameEn) {
    if (!place || !hasChinese(place.Name)) return place;
    return Object.assign({}, place, {
        Name: nameEn || place.Name,
        NameZh: place.Name,
        AddressZh: hasChinese(place.Address) ? place.Address : place.AddressZh
    });
}

// The name/address to show or say in `lang`.
function placeLabel(place, lang) {
    if (!place) return '';
    return (lang === 'zh' && place.NameZh) || place.Name || place.NameZh || '';
}

function placeAddress(place, lang) {
    if (!place) return '';
    return (lang === 'zh' && place.AddressZh) || place.Address || place.AddressZh || '';
}

// Whether `text` names this place in either language.
function matchesPlaceName(place, text) {
    var lower = (text || '').trim().toLowerCase();
    if (!lower || !place) return false;
    return [place.Name, place.NameZh].some(function (name) {
        return name && lower === name.trim().toLowerCase();
    });
}

// One DS-Service call for a batch of names. Resolves to an array of the
// same length; an entry is null when it couldn't be translated (or the call
// failed), so callers keep the original name.
function translateNames(names, target) {
    if (!names.length) return Promise.resolve([]);
    return axios.post(process.env.DS_SERVICE_BASEURL + '/nlu/translate-names', {
        token: generateAccessToken('', 'deepseek'),
        ds: 'deepseek',
        names: names,
        target: target
    }).then(function (res) {
        var translated = (res.data && res.data.names) || [];
        return names.map(function (_, i) { return typeof translated[i] === 'string' ? translated[i] : null; });
    }).catch(function (err) {
        console.error('Name translation failed, keeping original names:', err.message);
        return names.map(function () { return null; });
    });
}

// Makes Amap search results bilingual with one translation call for all of
// their Chinese names. Results without a Chinese name (or the unverified
// fallback for a typed non-Chinese name) pass through unchanged and cost
// nothing.
function withEnglishNames(places) {
    var needing = places.filter(function (p) { return hasChinese(p.Name); });
    if (!needing.length) return Promise.resolve(places);
    return translateNames(needing.map(function (p) { return p.Name; }), 'en').then(function (english) {
        var byName = new Map(needing.map(function (p, i) { return [p.Name, english[i]]; }));
        return places.map(function (p) { return hasChinese(p.Name) ? bilingualPlace(p, byName.get(p.Name)) : p; });
    });
}

module.exports = { hasChinese, bilingualPlace, placeLabel, placeAddress, matchesPlaceName, translateNames, withEnglishNames };
