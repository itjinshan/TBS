var express = require('express');
var router = express.Router();

var regionForIp = require('../Utils/region').regionForIp;

// The caller's network region ('cn' | 'intl'), fetched once by the frontend
// on first load to pick a map provider — see Utils/region.js. Behind a
// reverse proxy, req.ip is only the client's address when TRUST_PROXY is set
// (see index.js).
router.get('/', function (req, res) {
    res.json({ region: regionForIp(req.ip) });
});

module.exports = router;
