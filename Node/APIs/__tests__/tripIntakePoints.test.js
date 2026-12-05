// /trip/intake's arrival/departure handling, with DS-Service NLU and Amap
// stubbed (no network or LLM call). The router is mounted on a bare Express
// app; `req.lang` is set the way index.js's middleware sets it.
const test = require('node:test');
const assert = require('node:assert/strict');

// trip.js pulls in the passport/JWT config at require time.
for (const name of ['ACCESSSECRETE', 'REFRESHSECRETE', 'RESETSECRET', 'DEEPSEEK_JWT_SECRET']) {
    process.env[name] = process.env[name] || 'test-secret';
}

const express = require('express');
const axios = require('axios');
const nluExtraction = require('../../Services/nluExtraction');
const amapPlaces = require('../../Services/amapPlaces');
const tripRouter = require('../trip');

const yanjiAirport = { Name: '延吉朝阳川国际机场', Address: '朝阳川镇', Latitude: 42.88, Longitude: 129.45, Type: '交通设施服务;机场相关;机场' };
const harbinAirport = { Name: '哈尔滨太平国际机场', Address: '道里区', Latitude: 45.62, Longitude: 126.25, Type: '交通设施服务;机场相关;机场' };

let server;
let baseUrl;
let searchCalls;
let nextExtraction;
let searchResults;
const originals = {};

test.before(async () => {
    originals.extractOtherPrefs = nluExtraction.extractOtherPrefs;
    originals.searchPlaces = amapPlaces.searchPlaces;
    nluExtraction.extractOtherPrefs = async () => Object.assign({}, nextExtraction);
    amapPlaces.searchPlaces = async (query, city, options) => {
        searchCalls.push({ query, city, options });
        return searchResults;
    };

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
    nluExtraction.extractOtherPrefs = originals.extractOtherPrefs;
    amapPlaces.searchPlaces = originals.searchPlaces;
    server.close();
});

test.beforeEach(() => {
    searchCalls = [];
});

// A Harbin trip that has answered everything up to the departure point.
const briefAwaitingDeparture = () => ({
    intakeStage: 'other_prefs',
    destination: '哈尔滨',
    duration: 3,
    startDate: '2027-01-10',
    numOfTravelers: 2,
    budget: 'mid-range',
    pace: 'relaxed',
    transportMode: 'driving',
    accommodationChoice: 'has_place',
    arrivalPoint: harbinAirport
});

async function intake(message, tripBrief, lang) {
    const res = await fetch(`${baseUrl}/trip/intake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': lang },
        body: JSON.stringify({ message, tripBrief })
    });
    return { status: res.status, body: await res.json() };
}

test('a departure point in another city is searched with the destination only as a bias', async () => {
    nextExtraction = { departurePoint: '延吉机场' };
    searchResults = [yanjiAirport];

    const { status, body } = await intake('延吉机场', briefAwaitingDeparture(), 'zh');

    assert.equal(status, 200);
    assert.deepEqual(searchCalls, [{ query: '延吉机场', city: '哈尔滨', options: { cityLimit: false } }]);
    assert.equal(body.extractedFields.departurePoint.Name, '延吉朝阳川国际机场');
});

test('the resolved point is repeated back in the reply, in Chinese', async () => {
    nextExtraction = { departurePoint: '延吉机场' };
    searchResults = [yanjiAirport];

    const { body } = await intake('延吉机场', briefAwaitingDeparture(), 'zh');

    assert.equal(body.stage, 'ready');
    assert.ok(body.reply.startsWith('出发地：延吉朝阳川国际机场。如果不对，直接告诉我正确的地点。'), body.reply);
});

test('the resolved point is repeated back in the reply, in English', async () => {
    nextExtraction = { departurePoint: 'Yanji airport' };
    searchResults = [yanjiAirport];

    const { body } = await intake('Yanji airport', briefAwaitingDeparture(), 'en');

    assert.ok(body.reply.startsWith("Departing from: 延吉朝阳川国际机场. If that's not right, just tell me the correct place."), body.reply);
});

test('a point Amap cannot find is kept as typed and says so', async () => {
    nextExtraction = { departurePoint: '某个小站' };
    searchResults = [];

    const { body } = await intake('某个小站', briefAwaitingDeparture(), 'zh');

    assert.equal(body.extractedFields.departurePoint.Latitude, null);
    assert.ok(body.reply.startsWith('出发地：“某个小站”（地图上没找到这个地点，先按你输入的记下）。'), body.reply);
});

test('a correction after the last question is resolved too, not stored as raw text', async () => {
    nextExtraction = { departurePoint: '延吉机场' };
    searchResults = [yanjiAirport];
    const brief = Object.assign(briefAwaitingDeparture(), { intakeStage: 'ready', departurePoint: harbinAirport });

    const { body } = await intake('出发地是延吉机场', brief, 'zh');

    assert.equal(body.stage, 'ready');
    assert.equal(body.extractedFields.departurePoint.Name, '延吉朝阳川国际机场');
    assert.ok(body.reply.startsWith('出发地：延吉朝阳川国际机场。'), body.reply);
});

test('a turn that answers no point keeps the plain reply', async () => {
    nextExtraction = { pace: 'packed' };

    const brief = Object.assign(briefAwaitingDeparture(), { intakeStage: 'ready', departurePoint: harbinAirport });
    const { body } = await intake('节奏紧凑一点', brief, 'zh');

    assert.deepEqual(searchCalls, []);
    assert.equal(body.reply, '我已经掌握了所有需要的信息——准备好后点击生成行程！');
});

test('the English name from the NLU call makes the point bilingual, and the echo follows the language', async () => {
    nextExtraction = { departurePoint: '延吉机场', departurePointEn: 'Yanji Chaoyangchuan International Airport' };
    searchResults = [yanjiAirport];

    const zh = await intake('延吉机场', briefAwaitingDeparture(), 'zh');
    const point = zh.body.extractedFields.departurePoint;
    assert.equal(point.Name, 'Yanji Chaoyangchuan International Airport');
    assert.equal(point.NameZh, '延吉朝阳川国际机场');
    assert.equal(zh.body.extractedFields.departurePointEn, undefined, 'helper field not stored on the brief');
    assert.ok(zh.body.reply.startsWith('出发地：延吉朝阳川国际机场。'), zh.body.reply);

    const en = await intake('Yanji airport', briefAwaitingDeparture(), 'en');
    assert.ok(en.body.reply.startsWith('Departing from: Yanji Chaoyangchuan International Airport.'), en.body.reply);
});

test('a Chinese "same as arrival" answer reuses the arrival point without a search', async () => {
    nextExtraction = { departurePoint: '同一个机场' };
    const { body } = await intake('同一个机场', briefAwaitingDeparture(), 'zh');
    assert.deepEqual(searchCalls, []);
    assert.equal(body.extractedFields.departurePoint.Name, harbinAirport.Name);
});

test('hotel search results are listed in English with one translation call, and picking by the Chinese name works', async (t) => {
    const translateCalls = [];
    t.mock.method(axios, 'post', async (url, body) => {
        translateCalls.push(body.names);
        return { data: { names: ['Shangri-La Harbin'] } };
    });
    searchResults = [{ Name: '哈尔滨香格里拉大酒店', Address: '友谊路555号', Latitude: 45.77, Longitude: 126.62, Type: '住宿服务;宾馆酒店' }];
    const brief = { intakeStage: 'accommodation_confirm', destination: '哈尔滨', accommodationChoice: 'has_place' };

    const listed = await intake('香格里拉', brief, 'en');
    assert.deepEqual(translateCalls, [['哈尔滨香格里拉大酒店']]);
    assert.match(listed.body.reply, /1\. Shangri-La Harbin/);
    const candidates = listed.body.extractedFields.accommodationCandidates;
    assert.equal(candidates[0].NameZh, '哈尔滨香格里拉大酒店');

    const picked = await intake('哈尔滨香格里拉大酒店', Object.assign({}, brief, { accommodationCandidates: candidates }), 'en');
    assert.equal(picked.body.extractedFields.accommodation.Name, 'Shangri-La Harbin');
    assert.match(picked.body.reply, /Shangri-La Harbin/);
});
