var geoip = require('geoip-country');

// Which network region a request comes from, for picking a map provider
// (see react-frontend/src/maps/pickMapProvider.js):
//   'cn'   — mainland China. Only licensed (审图号-approved) maps may be shown
//            there, so these users only ever get Amap.
//   'intl' — everywhere else, including Hong Kong, Macau and Taiwan, which
//            the IP database reports as their own country codes.
//
// Looked up offline from a bundled GeoLite2 country database
// (geoip-country), so no request leaves the server and nothing is paid.
//
// An IP the database can't place (localhost, a private network, a brand new
// range) counts as 'cn': when in doubt, show only the licensed map.
// REGION_OVERRIDE ('cn' | 'intl') forces the answer, for local development
// where every request comes from 127.0.0.1.
var MAINLAND_CHINA = 'CN';

function regionForIp(ip) {
    var override = process.env.REGION_OVERRIDE;
    if (override === 'cn' || override === 'intl') return override;

    var match = ip ? geoip.lookup(ip) : null;
    if (!match || !match.country) return 'cn';
    return match.country === MAINLAND_CHINA ? 'cn' : 'intl';
}

module.exports = { regionForIp: regionForIp };
