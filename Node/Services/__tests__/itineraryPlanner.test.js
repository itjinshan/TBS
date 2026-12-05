// Unit tests for the chat-swap target lookup. Run with `npm test`.
// spotSourcing (DS-Service) and spotPhotos (Amap) are stubbed below, so
// nothing here makes a network call.
const test = require('node:test');
const assert = require('node:assert/strict');

const spotSourcing = require('../spotSourcing');
const spotPhotos = require('../spotPhotos');
const {
    findTargetSpotIndex,
    inferDayNumberForSpot,
    replaceSpotInDay
} = require('../itineraryPlanner');

const spot = (Name, NameZh, extra) => Object.assign(
    { Name, NameZh, City: 'Harbin', Latitude: 45.75, Longitude: 126.63, Category: 'landmark', Rating: 80 },
    extra
);

const longTower = spot('Dragon Tower', '龙塔', { Category: 'landmark' });
const stSophia = spot('Saint Sophia Cathedral', '圣索菲亚大教堂', { Category: 'historical' });
const centralStreet = spot('Central Street', '中央大街', { Category: 'shopping' });
const provincialMuseum = spot('Heilongjiang Provincial Museum', '黑龙江省博物馆', { Category: 'museum' });
const cityMuseum = spot('Harbin City Museum', '哈尔滨市博物馆', { Category: 'museum' });

const itinerary = () => ({
    destination: '哈尔滨',
    days: [
        { DayNumber: 1, Spots: [longTower, stSophia, centralStreet] },
        { DayNumber: 2, Spots: [provincialMuseum, cityMuseum] }
    ]
});

test('matches a spot by its Chinese name, as shown on the zh cards', () => {
    assert.equal(findTargetSpotIndex([stSophia, longTower], '龙塔'), 1);
});

test('matches a Chinese name embedded in a longer hint', () => {
    assert.equal(findTargetSpotIndex([stSophia, longTower], '第一天的龙塔'), 1);
    assert.equal(findTargetSpotIndex([stSophia, longTower], '第一天的第一个龙塔'), 1);
});

test('still matches English names, case-insensitively and partially', () => {
    assert.equal(findTargetSpotIndex([longTower, stSophia], 'cathedral'), 1);
    assert.equal(findTargetSpotIndex([longTower, stSophia], 'dragon tower'), 0);
});

test('an ordinal alone picks by position in the day', () => {
    const day = [longTower, stSophia, centralStreet];
    assert.equal(findTargetSpotIndex(day, '第一个'), 0);
    assert.equal(findTargetSpotIndex(day, '第2个'), 1);
    assert.equal(findTargetSpotIndex(day, '第三站'), 2);
    assert.equal(findTargetSpotIndex(day, '最后一个'), 2);
    assert.equal(findTargetSpotIndex(day, 'the first one'), 0);
    assert.equal(findTargetSpotIndex(day, 'the 2nd spot'), 1);
    assert.equal(findTargetSpotIndex(day, 'the last one'), 2);
});

test('an out-of-range ordinal does not guess', () => {
    assert.equal(findTargetSpotIndex([longTower, stSophia], '第五个'), -1);
});

test('a day ordinal is not read as a spot ordinal', () => {
    assert.equal(findTargetSpotIndex([longTower, stSophia], '第二天'), -1);
    assert.equal(findTargetSpotIndex([longTower, stSophia], 'the second day'), -1);
});

test('an ordinal picks among several name matches', () => {
    const day = [provincialMuseum, cityMuseum];
    assert.equal(findTargetSpotIndex(day, '第二个博物馆'), 1);
    assert.equal(findTargetSpotIndex(day, 'the second museum'), 1);
    assert.equal(findTargetSpotIndex(day, '博物馆'), 0);
});

test('falls back to a category match, and to -1 with no match', () => {
    assert.equal(findTargetSpotIndex([longTower, centralStreet], 'something for shopping'), 1);
    assert.equal(findTargetSpotIndex([longTower, stSophia], '冰雪大世界'), -1);
});

test('no hint resolves only a single-spot day', () => {
    assert.equal(findTargetSpotIndex([longTower], null), 0);
    assert.equal(findTargetSpotIndex([longTower, stSophia], null), -1);
});

test('infers the day when the named spot is unique across the trip', () => {
    assert.equal(inferDayNumberForSpot(itinerary(), '龙塔'), 1);
    assert.equal(inferDayNumberForSpot(itinerary(), 'Saint Sophia'), 1);
    assert.equal(inferDayNumberForSpot(itinerary(), '哈尔滨市博物馆'), 2);
});

test('does not infer a day when the match is ambiguous or missing', () => {
    assert.equal(inferDayNumberForSpot(itinerary(), '博物馆'), null);
    assert.equal(inferDayNumberForSpot(itinerary(), '第一个'), null);
    assert.equal(inferDayNumberForSpot(itinerary(), '冰雪大世界'), null);
    assert.equal(inferDayNumberForSpot(itinerary(), null), null);
});

test.describe('replaceSpotInDay', () => {
    const replacement = spot('Harbin Ice and Snow World', '哈尔滨冰雪大世界', { Category: 'landmark', Rating: 95, Latitude: 45.79, Longitude: 126.58 });
    const originals = {};

    test.before(() => {
        originals.sourceSpots = spotSourcing.sourceSpots;
        originals.findSpotPhotos = spotPhotos.findSpotPhotos;
        spotSourcing.sourceSpots = async () => [replacement];
        spotPhotos.findSpotPhotos = async () => ['https://example.test/photo.jpg'];
    });

    test.after(() => {
        spotSourcing.sourceSpots = originals.sourceSpots;
        spotPhotos.findSpotPhotos = originals.findSpotPhotos;
    });

    test('swaps a spot named in Chinese and replies with Chinese names', async () => {
        const result = await replaceSpotInDay(itinerary(), 1, '龙塔', null, 'zh');
        assert.equal(result.ok, true);
        assert.equal(result.itinerary.days[0].Spots[0].Name, 'Harbin Ice and Snow World');
        assert.equal(result.reply, '已将第 1 天的“龙塔”替换为“哈尔滨冰雪大世界”。');
    });

    test('replies with English names in English mode', async () => {
        const result = await replaceSpotInDay(itinerary(), 1, 'dragon tower', null, 'en');
        assert.equal(result.reply, 'Swapped Dragon Tower for Harbin Ice and Snow World on day 1.');
    });

    test('reports a spot it cannot find instead of swapping', async () => {
        const result = await replaceSpotInDay(itinerary(), 1, '冰雪大世界', null, 'zh');
        assert.equal(result.ok, false);
        assert.equal(result.reply, '不太确定你说的是第 1 天的哪个地点，能再具体描述一下吗？');
    });
});
