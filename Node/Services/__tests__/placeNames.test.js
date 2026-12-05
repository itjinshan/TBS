// Bilingual place names, with axios stubbed (no DS-Service or LLM call).
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DEEPSEEK_JWT_SECRET = process.env.DEEPSEEK_JWT_SECRET || 'test-secret';
process.env.DS_SERVICE_BASEURL = 'http://ds-service.test';

const axios = require('axios');
const { bilingualPlace, placeLabel, placeAddress, matchesPlaceName, withEnglishNames } = require('../placeNames');

const amapAirport = { Name: '延吉朝阳川国际机场', Address: '朝阳川镇', Latitude: 42.88, Longitude: 129.45 };

test('an Amap place keeps its Chinese name as NameZh and takes the English name', () => {
    const place = bilingualPlace(amapAirport, 'Yanji Chaoyangchuan International Airport');
    assert.equal(place.Name, 'Yanji Chaoyangchuan International Airport');
    assert.equal(place.NameZh, '延吉朝阳川国际机场');
    assert.equal(place.AddressZh, '朝阳川镇');
    assert.equal(placeLabel(place, 'en'), 'Yanji Chaoyangchuan International Airport');
    assert.equal(placeLabel(place, 'zh'), '延吉朝阳川国际机场');
    assert.equal(placeAddress(place, 'zh'), '朝阳川镇');
});

test('without an English name, the Chinese name is still shown in both languages', () => {
    const place = bilingualPlace(amapAirport, null);
    assert.equal(place.Name, '延吉朝阳川国际机场');
    assert.equal(placeLabel(place, 'en'), '延吉朝阳川国际机场');
});

test('a place with no Chinese name passes through unchanged', () => {
    const hotel = { Name: 'Hotel Avenida Palace', Address: 'Rua 1º de Dezembro 123' };
    assert.equal(bilingualPlace(hotel, 'ignored'), hotel);
});

test('matching by name accepts either language', () => {
    const place = bilingualPlace(amapAirport, 'Yanji Airport');
    assert.ok(matchesPlaceName(place, 'yanji airport'));
    assert.ok(matchesPlaceName(place, '延吉朝阳川国际机场'));
    assert.ok(!matchesPlaceName(place, 'Harbin Airport'));
});

test('hotel results get English names from one batched call', async (t) => {
    const calls = [];
    t.mock.method(axios, 'post', async (url, body) => {
        calls.push({ url, body });
        return { data: { names: ['Shangri-La Harbin', null] } };
    });
    const results = await withEnglishNames([
        { Name: '哈尔滨香格里拉大酒店', Address: '友谊路555号' },
        { Name: '某某宾馆', Address: '中央大街' },
        { Name: 'Holiday Inn Express', Address: 'Main St' }
    ]);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/nlu\/translate-names$/);
    assert.deepEqual(calls[0].body.names, ['哈尔滨香格里拉大酒店', '某某宾馆']);
    assert.equal(calls[0].body.target, 'en');
    assert.deepEqual(results.map((r) => [r.Name, r.NameZh]), [
        ['Shangri-La Harbin', '哈尔滨香格里拉大酒店'],
        ['某某宾馆', '某某宾馆'],
        ['Holiday Inn Express', undefined]
    ]);
});

test('no Chinese names means no translation call; a failed call keeps the originals', async (t) => {
    const post = t.mock.method(axios, 'post', async () => { throw new Error('down'); });
    const english = [{ Name: 'Holiday Inn Express' }];
    assert.deepEqual(await withEnglishNames(english), english);
    assert.equal(post.mock.callCount(), 0);

    const results = await withEnglishNames([{ Name: '哈尔滨香格里拉大酒店' }]);
    assert.equal(post.mock.callCount(), 1);
    assert.equal(results[0].Name, '哈尔滨香格里拉大酒店');
    assert.equal(results[0].NameZh, '哈尔滨香格里拉大酒店');
});
