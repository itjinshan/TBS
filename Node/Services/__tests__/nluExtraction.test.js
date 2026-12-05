// extractDestination's handling of DS-Service's answer, with axios stubbed
// (no DS-Service or LLM call).
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DEEPSEEK_JWT_SECRET = process.env.DEEPSEEK_JWT_SECRET || 'test-secret';
process.env.DS_SERVICE_BASEURL = 'http://ds-service.test';

const axios = require('axios');
const { extractDestination } = require('../nluExtraction');

let lastBody;
let nextResponse;
const originalPost = axios.post;
test.before(() => {
    axios.post = async (url, body) => {
        lastBody = body;
        return nextResponse();
    };
});
test.after(() => { axios.post = originalPost; });

test('asks for both standard names in the same call and returns them', async () => {
    nextResponse = async () => ({ data: { extracted: { destination: '哈尔滨', destinationEn: 'Harbin', destinationZh: '哈尔滨' } } });
    const found = await extractDestination('我想去哈尔滨');
    assert.deepEqual(lastBody.fields, ['destination', 'destinationEn', 'destinationZh']);
    assert.deepEqual(found, { destination: '哈尔滨', destinationNames: { en: 'Harbin', zh: '哈尔滨' } });
});

test('names are dropped unless both languages came back', async () => {
    nextResponse = async () => ({ data: { extracted: { destination: 'Lisbon', destinationEn: 'Lisbon', destinationZh: null } } });
    assert.deepEqual(await extractDestination('Lisbon please'), { destination: 'Lisbon', destinationNames: null });
});

test('no destination resolves to undefined', async () => {
    nextResponse = async () => ({ data: { extracted: { destination: null, destinationEn: null, destinationZh: null } } });
    assert.equal(await extractDestination('not sure yet'), undefined);
});

test('the regex fallback keeps working, without names', async () => {
    nextResponse = async () => { throw new Error('DS-Service down'); };
    const found = await extractDestination('I want to go to Tokyo');
    assert.equal(found && found.destinationNames, null);
});
