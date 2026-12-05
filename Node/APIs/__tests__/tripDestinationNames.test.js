// The destination's names through /trip/generate, with spot sourcing
// stubbed (no DS-Service, LLM or Amap call). Intake's side is covered in
// tripIntake.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');

for (const name of ['ACCESSSECRETE', 'REFRESHSECRETE', 'RESETSECRET', 'DEEPSEEK_JWT_SECRET']) {
    process.env[name] = process.env[name] || 'test-secret';
}

const express = require('express');
const spotSourcing = require('../../Services/spotSourcing');
const tripRouter = require('../trip');

let server;
let baseUrl;
const originals = {};

test.before(async () => {
    originals.sourceSpots = spotSourcing.sourceSpots;
    spotSourcing.sourceSpots = async () => [];

    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.lang = (req.headers['accept-language'] || '').startsWith('zh') ? 'zh' : 'en';
        next();
    });
    app.use('/trip', tripRouter);
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
    spotSourcing.sourceSpots = originals.sourceSpots;
    server.close();
});

async function post(path, body, lang) {
    const res = await fetch(baseUrl + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': lang },
        body: JSON.stringify(body)
    });
    return res.json();
}

test('generate passes the names through to the itinerary', async () => {
    const itinerary = await post('/trip/generate', {
        tripBrief: { destination: 'Harbin', destinationNames: { en: 'Harbin', zh: '哈尔滨' }, duration: 1 }
    }, 'zh');
    assert.deepEqual(itinerary.destinationNames, { en: 'Harbin', zh: '哈尔滨' });
    assert.match(itinerary.days[0].Spots[0].NameZh, /（哈尔滨）$/);
    assert.match(itinerary.days[0].Spots[0].Name, /\(Harbin\)$/);
});
