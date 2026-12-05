// searchPlaces' request parameters, with axios stubbed (no network call).
const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { searchPlaces } = require('../amapPlaces');

let lastParams;
const originalGet = axios.get;
const originalKey = process.env.AMAP_WEB_SERVICE_KEY;

test.before(() => {
    process.env.AMAP_WEB_SERVICE_KEY = 'test-key';
    axios.get = async (url, { params }) => {
        lastParams = params;
        return { data: { status: '1', pois: [{ name: '延吉朝阳川国际机场', address: '朝阳川镇', location: '129.45,42.88', type: '交通设施服务;机场相关;机场' }] } };
    };
});

test.after(() => {
    axios.get = originalGet;
    if (originalKey === undefined) delete process.env.AMAP_WEB_SERVICE_KEY;
    else process.env.AMAP_WEB_SERVICE_KEY = originalKey;
});

test('limits the search to the city by default', async () => {
    await searchPlaces('香格里拉大酒店', 'Shanghai');
    assert.equal(lastParams.city, '上海');
    assert.equal(lastParams.citylimit, true);
});

test('cityLimit: false keeps the city only as a ranking bias', async () => {
    const results = await searchPlaces('延吉机场', '哈尔滨', { cityLimit: false });
    assert.equal(lastParams.city, '哈尔滨');
    assert.equal(lastParams.citylimit, false);
    assert.deepEqual(results[0], {
        Name: '延吉朝阳川国际机场', Address: '朝阳川镇', Latitude: 42.88, Longitude: 129.45, Type: '交通设施服务;机场相关;机场'
    });
});
