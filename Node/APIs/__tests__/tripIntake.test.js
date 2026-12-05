// /trip/intake, the conversational trip intake, with DS-Service's
// /nlu/converse, Amap and DS-Service's other calls stubbed (no network or
// LLM call). Each test scripts what the LLM "answers" for one turn and
// checks what the route makes of it. The router is mounted on a bare
// Express app; `req.lang` is set the way index.js's middleware sets it.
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
const shangriLa = { Name: '哈尔滨香格里拉大酒店', Address: '友谊路555号', Latitude: 45.77, Longitude: 126.62, Type: '住宿服务;宾馆酒店' };

let server;
let baseUrl;
let converseCalls;
let nextTurn;
let searchCalls;
let searchResults;
const originals = {};

// What the LLM answers this turn; anything left out is empty.
function llmAnswers(turn) {
    nextTurn = async () => Object.assign({ reply: 'LLM reply', briefUpdates: {}, accommodation: { status: null, name: null, pickedIndex: null }, intent: 'info' }, turn);
}

test.before(async () => {
    originals.converse = nluExtraction.converse;
    originals.searchPlaces = amapPlaces.searchPlaces;
    nluExtraction.converse = async (request) => {
        converseCalls.push(request);
        return nextTurn();
    };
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
    nluExtraction.converse = originals.converse;
    amapPlaces.searchPlaces = originals.searchPlaces;
    server.close();
});

test.beforeEach(() => {
    converseCalls = [];
    searchCalls = [];
    searchResults = [];
});

async function intake(message, tripBrief, lang, history) {
    const res = await fetch(`${baseUrl}/trip/intake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': lang || 'en' },
        body: JSON.stringify({ message, tripBrief: tripBrief || {}, history })
    });
    return { status: res.status, body: await res.json() };
}

// A Harbin trip with every required detail and an arrival point.
const harbinBrief = () => ({
    destination: '哈尔滨',
    destinationNames: { en: 'Harbin', zh: '哈尔滨' },
    duration: 3,
    startDate: '2099-01-10',
    numOfTravelers: 2,
    arrivalPoint: harbinAirport
});

test('several details in one message are all recorded, and the reply is the LLM\'s', async () => {
    llmAnswers({
        reply: '一月的哈尔滨正是冰雪季！大概哪天出发？',
        briefUpdates: { destination: '哈尔滨', destinationEn: 'Harbin', destinationZh: '哈尔滨', duration: 3, numOfTravelers: 2, budget: 'mid-range' }
    });
    const { status, body } = await intake('我们两个人想去哈尔滨玩三天，预算中等', {}, 'zh');

    assert.equal(status, 200);
    assert.equal(body.reply, '一月的哈尔滨正是冰雪季！大概哪天出发？');
    assert.deepEqual(body.extractedFields, {
        destination: '哈尔滨',
        destinationNames: { en: 'Harbin', zh: '哈尔滨' },
        duration: 3,
        numOfTravelers: 2,
        budget: 'mid-range'
    });
    assert.equal(body.ready, false, 'start date still missing');
    assert.equal(converseCalls.length, 1, 'one LLM call per turn');
});

test('the conversation call gets the recent chat, the brief, what is missing and the language', async () => {
    llmAnswers({});
    const history = [
        { sender: 'user', text: 'Harbin please' },
        { sender: 'bot', text: 'Lovely! How many days?' },
        { sender: 'system', text: 'ignored' },
        { sender: 'user', text: '   ' }
    ];
    await intake('3 days', { destination: 'Harbin', budget: 'luxury', arrivalPoint: harbinAirport }, 'en', history);

    const request = converseCalls[0];
    assert.equal(request.lang, 'en');
    assert.deepEqual(request.messages, [
        { role: 'traveler', content: 'Harbin please' },
        { role: 'assistant', content: 'Lovely! How many days?' },
        { role: 'traveler', content: '3 days' }
    ]);
    assert.deepEqual(request.brief, { destination: 'Harbin', budget: 'luxury', arrivalPoint: harbinAirport.Name });
    assert.deepEqual(request.missing, {
        required: ['duration', 'startDate', 'numOfTravelers'],
        optional: ['pace', 'transportMode', 'departurePoint', 'accommodation']
    });
    assert.deepEqual(request.accommodation, { status: null, name: null });
});

test('only the last ten chat messages are sent, each capped in length', async () => {
    llmAnswers({});
    const history = Array.from({ length: 14 }, (_, i) => ({ sender: i % 2 ? 'bot' : 'user', text: `message ${i} ` + 'x'.repeat(2500) }));
    await intake('ok', {}, 'en', history);

    const messages = converseCalls[0].messages;
    assert.equal(messages.length, 11);
    assert.match(messages[0].content, /^message 4 /);
    assert.ok(messages.every((m) => m.content.length <= 2000));
});

test('ready once destination, days, start date and travelers are known', async () => {
    llmAnswers({ reply: 'All set — press Generate whenever you like.', briefUpdates: { numOfTravelers: 2 } });
    const brief = harbinBrief();
    delete brief.numOfTravelers;
    const { body } = await intake('two of us', brief, 'en');
    assert.equal(body.ready, true);
    assert.equal(body.extractedFields.budget, undefined, 'no defaults unless the traveler asks to go ahead');
});

test('"just plan it" fills the skipped optional details with the defaults', async () => {
    llmAnswers({ reply: 'On it!', intent: 'ready' });
    const { body } = await intake('just plan it', Object.assign(harbinBrief(), { pace: 'packed' }), 'en');
    assert.equal(body.ready, true);
    assert.equal(body.extractedFields.budget, 'mid-range');
    assert.equal(body.extractedFields.transportMode, 'public_transit');
    assert.equal(body.extractedFields.pace, undefined, 'a detail the traveler gave is kept');
});

test('"just plan it" with a required detail missing adds no defaults', async () => {
    llmAnswers({ reply: 'Happy to — how many days?', intent: 'ready' });
    const { body } = await intake('just plan it', { destination: 'Harbin' }, 'en');
    assert.equal(body.ready, false);
    assert.deepEqual(body.extractedFields, {});
});

test('the same destination repeated without its names keeps the names already on the brief', async () => {
    llmAnswers({ briefUpdates: { destination: '哈尔滨', duration: 4 } });
    const { body } = await intake('哈尔滨，四天', harbinBrief(), 'zh');
    assert.deepEqual(body.extractedFields, { duration: 4 });
});

test('a correction replaces the old value', async () => {
    llmAnswers({ reply: 'Changed to 4 days.', briefUpdates: { duration: 4 }, intent: 'correction' });
    const { body } = await intake('actually make it 4 days', harbinBrief(), 'en');
    assert.equal(body.extractedFields.duration, 4);
});

test('a trip longer than 14 days or a past start date is not recorded, and the reply says so', async () => {
    llmAnswers({ reply: 'Sounds great!', briefUpdates: { duration: 20, startDate: '2020-01-01', numOfTravelers: 2 } });
    const { body } = await intake('20 days from Jan 1 2020, two of us', { destination: 'Harbin' }, 'en');
    assert.deepEqual(body.extractedFields, { numOfTravelers: 2 });
    assert.match(body.reply, /^Sounds great!\n\nFor now I can plan trips of up to 14 days/);
    assert.match(body.reply, /That start date has already passed/);

    const zh = await intake('玩20天', { destination: '哈尔滨' }, 'zh');
    assert.match(zh.body.reply, /目前最多能规划14天的行程/);
});

test('values outside the product limits are dropped', async () => {
    llmAnswers({ briefUpdates: { numOfTravelers: 40, pace: 'extreme', transportMode: 'driving' } });
    const { body } = await intake('40 of us, driving', { destination: 'Harbin' }, 'en');
    assert.deepEqual(body.extractedFields, { transportMode: 'driving' });
});

test('an off-topic turn records nothing; a multi-city turn records no destination', async () => {
    llmAnswers({ reply: 'I can only help plan trips.', briefUpdates: { duration: 3 }, intent: 'off_topic' });
    let res = await intake('who won the football?', {}, 'en');
    assert.deepEqual(res.body.extractedFields, {});

    llmAnswers({ reply: '多城市行程还在开发中，先从哪个城市开始？', briefUpdates: { destination: '漠河', duration: 6 }, intent: 'multi_city' });
    res = await intake('漠河、哈尔滨、延吉', {}, 'zh');
    assert.deepEqual(res.body.extractedFields, { duration: 6 });
});

test('a departure point in another city is searched with the destination only as a bias, and repeated back after the reply', async () => {
    llmAnswers({ reply: '好的。', briefUpdates: { departurePoint: '延吉机场', departurePointEn: 'Yanji Chaoyangchuan International Airport' } });
    searchResults = [yanjiAirport];
    const { body } = await intake('从延吉机场走', harbinBrief(), 'zh');

    assert.deepEqual(searchCalls, [{ query: '延吉机场', city: '哈尔滨', options: { cityLimit: false } }]);
    const point = body.extractedFields.departurePoint;
    assert.equal(point.Name, 'Yanji Chaoyangchuan International Airport');
    assert.equal(point.NameZh, '延吉朝阳川国际机场');
    assert.equal(body.extractedFields.departurePointEn, undefined, 'helper field not stored on the brief');
    assert.equal(body.reply, '好的。\n\n出发地：延吉朝阳川国际机场。如果不对，直接告诉我正确的地点。');

    const en = await intake('leaving from Yanji airport', harbinBrief(), 'en');
    assert.match(en.body.reply, /\n\nDeparting from: Yanji Chaoyangchuan International Airport\. If that's not right/);
});

test('a point Amap cannot find is kept as typed and says so', async () => {
    llmAnswers({ reply: '好的。', briefUpdates: { arrivalPoint: '某个小站' } });
    const brief = harbinBrief();
    delete brief.arrivalPoint;
    const { body } = await intake('某个小站', brief, 'zh');
    assert.equal(body.extractedFields.arrivalPoint.Latitude, null);
    assert.match(body.reply, /到达地：“某个小站”（地图上没找到这个地点，先按你输入的记下）。/);
});

test('"same airport" reuses the arrival point without a search', async () => {
    llmAnswers({ reply: '好的。', briefUpdates: { departurePoint: '同一个机场' } });
    const { body } = await intake('同一个机场', harbinBrief(), 'zh');
    assert.deepEqual(searchCalls, []);
    assert.equal(body.extractedFields.departurePoint.Name, harbinAirport.Name);
});

test('a named hotel is looked up and listed after the reply, then picked by the next turn\'s pickedIndex', async (t) => {
    const translateCalls = [];
    t.mock.method(axios, 'post', async (url, body) => {
        translateCalls.push(body.names);
        return { data: { names: ['Shangri-La Harbin'] } };
    });
    searchResults = [shangriLa];
    llmAnswers({ reply: 'Nice pick!', accommodation: { status: 'booked', name: '香格里拉', pickedIndex: null } });

    const listed = await intake("We've booked the Shangri-La", harbinBrief(), 'en');
    assert.deepEqual(translateCalls, [['哈尔滨香格里拉大酒店']]);
    assert.match(listed.body.reply, /^Nice pick!\n\nHere's what I found for "香格里拉"/);
    assert.match(listed.body.reply, /1\. Shangri-La Harbin/);
    assert.equal(listed.body.extractedFields.accommodationChoice, 'has_place_booked');
    const candidates = listed.body.extractedFields.accommodationCandidates;
    assert.equal(candidates[0].NameZh, '哈尔滨香格里拉大酒店');

    llmAnswers({ reply: 'Great, Shangri-La it is.', accommodation: { status: 'booked', name: null, pickedIndex: 1 } });
    const brief = Object.assign(harbinBrief(), listed.body.extractedFields);
    const picked = await intake('the first one', brief, 'en');
    assert.deepEqual(converseCalls[1].candidates, [{ name: 'Shangri-La Harbin', address: '友谊路555号' }]);
    assert.equal(picked.body.extractedFields.accommodation.Name, 'Shangri-La Harbin');
    assert.equal(picked.body.extractedFields.accommodation.Source, 'user-provided');
    assert.equal(picked.body.extractedFields.accommodationCandidates, null, 'the map closes');
});

test('an answer like "3 days" is not read as candidate 3 while hotel candidates are on screen', async () => {
    llmAnswers({ reply: 'Changed to 3 days.', briefUpdates: { duration: 3 } });
    const brief = Object.assign(harbinBrief(), { accommodationCandidates: [shangriLa, shangriLa, shangriLa] });
    const { body } = await intake('3 days', brief, 'en');
    assert.equal(body.extractedFields.accommodation, undefined);
});

test('"not booked yet" leaves lodging to the post-generation step', async () => {
    llmAnswers({ reply: "No problem, I'll suggest hotels once the plan is ready.", accommodation: { status: 'none', name: null, pickedIndex: null } });
    const { body } = await intake('not yet', harbinBrief(), 'en');
    assert.equal(body.extractedFields.accommodationChoice, 'no_place');
    assert.deepEqual(searchCalls, []);

    llmAnswers({});
    await intake('ok', Object.assign(harbinBrief(), body.extractedFields), 'en');
    assert.equal(converseCalls[1].accommodation.status, 'none');
    assert.ok(!converseCalls[1].missing.optional.includes('accommodation'), 'not asked about again');
});

test('when the conversation call fails, rule-based extraction and a canned question keep the chat going', async () => {
    nextTurn = async () => { throw new Error('DS-Service down'); };
    const { status, body } = await intake('3 days in Tokyo', {}, 'en');
    assert.equal(status, 200);
    assert.equal(body.extractedFields.destination, 'Tokyo');
    assert.equal(body.extractedFields.duration, 3);
    assert.equal(body.reply, 'When are you planning to start the trip?');

    const zh = await intake('随便', harbinBrief(), 'zh');
    assert.equal(zh.body.reply, '我已经掌握了所有需要的信息——准备好后点击生成行程！');
});

test('when the conversation call fails, a hotel can still be picked by number', async () => {
    nextTurn = async () => { throw new Error('DS-Service down'); };
    const brief = Object.assign(harbinBrief(), { accommodationCandidates: [shangriLa] });
    const { body } = await intake('1', brief, 'en');
    assert.equal(body.extractedFields.accommodation.Name, shangriLa.Name);
});

test('an empty message is rejected without any call', async () => {
    const { status, body } = await intake('   ', {}, 'zh');
    assert.equal(status, 400);
    assert.equal(body.message, '请先输入内容。');
    assert.equal(converseCalls.length, 0);
});
