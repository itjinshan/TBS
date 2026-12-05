// converse()'s call to DS-Service's /nlu/converse, with axios stubbed (no
// DS-Service or LLM call).
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DEEPSEEK_JWT_SECRET = process.env.DEEPSEEK_JWT_SECRET || 'test-secret';
process.env.DS_SERVICE_BASEURL = 'http://ds-service.test';

const axios = require('axios');
const { converse } = require('../nluExtraction');

let lastUrl;
let lastBody;
let nextResponse;
const originalPost = axios.post;
test.before(() => {
    axios.post = async (url, body) => {
        lastUrl = url;
        lastBody = body;
        return nextResponse();
    };
});
test.after(() => { axios.post = originalPost; });

test('sends the turn with a token and the data source, and returns the answer', async () => {
    const answer = { reply: '好的！', briefUpdates: { duration: 3 }, accommodation: {}, intent: 'info' };
    nextResponse = async () => ({ data: answer });
    const result = await converse({ lang: 'zh', messages: [{ role: 'traveler', content: '三天' }] });
    assert.equal(lastUrl, 'http://ds-service.test/nlu/converse');
    assert.equal(lastBody.ds, 'deepseek');
    assert.equal(typeof lastBody.token, 'string');
    assert.equal(lastBody.lang, 'zh');
    assert.deepEqual(result, answer);
});

test('rejects when DS-Service fails or answers without a reply, so the caller can fall back', async () => {
    nextResponse = async () => { throw new Error('DS-Service down'); };
    await assert.rejects(converse({ lang: 'en', messages: [] }));
    nextResponse = async () => ({ data: { briefUpdates: {} } });
    await assert.rejects(converse({ lang: 'en', messages: [] }), /no reply/);
});
