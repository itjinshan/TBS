// /dsservice and /token/refresh error text, with axios stubbed (no call to
// DS-Service or the LLM, and no database access on these paths).
const test = require('node:test');
const assert = require('node:assert/strict');

for (const name of ['ACCESSSECRETE', 'REFRESHSECRETE', 'DEEPSEEK_JWT_SECRET']) {
    process.env[name] = process.env[name] || 'test-secret';
}
process.env.DS_SERVICE_BASEURL = 'http://ds-service.test';

const express = require('express');
const axios = require('axios');
const dsserviceRouter = require('../dsservice');
const tokenRouter = require('../token');

let server;
let baseUrl;
let lastPost;
let nextPost;
const originalPost = axios.post;

test.before(async () => {
    axios.post = async (url, body) => {
        lastPost = { url, body };
        return nextPost(url, body);
    };
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
        req.lang = (req.headers['accept-language'] || '').startsWith('zh') ? 'zh' : 'en';
        next();
    });
    app.use('/dsservice', dsserviceRouter);
    app.use('/token', tokenRouter);
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
    axios.post = originalPost;
    server.close();
});

async function post(path, body, lang) {
    const res = await fetch(baseUrl + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': lang },
        body: JSON.stringify(body)
    });
    return { status: res.status, text: await res.text() };
}

test('a failed DS-Service call returns a translated message, never the axios error', async () => {
    nextPost = async (url, body) => {
        const err = new Error('connect ECONNREFUSED');
        err.config = { url, data: JSON.stringify(body) };
        err.toJSON = () => ({ message: err.message, config: err.config });
        throw err;
    };
    const { status, text } = await post('/dsservice', { query: '哈尔滨三日游' }, 'zh');
    assert.equal(status, 502);
    assert.deepEqual(JSON.parse(text), { message: '旅行助手暂时无法使用，请稍后再试。' });
    assert.doesNotMatch(text, /token|ECONNREFUSED|ds-service\.test/);
});

test('the chat query asks DS-Service for a reply in the visitor language', async () => {
    nextPost = async () => ({ data: { role: 'assistant', content: 'ok' } });
    await post('/dsservice', { query: '哈尔滨三日游' }, 'zh');
    assert.equal(lastPost.body.query, '哈尔滨三日游\n\n请用简体中文回答。');
    await post('/dsservice', { query: 'Three days in Harbin' }, 'en');
    assert.equal(lastPost.body.query, 'Three days in Harbin\n\nReply in English.');
});

test('an empty chat query is rejected in the visitor language', async () => {
    const { status, text } = await post('/dsservice', {}, 'zh');
    assert.equal(status, 400);
    assert.equal(JSON.parse(text).message, '请先输入你的问题。');
});

test('token refresh errors are translated', async () => {
    const missing = await post('/token/refresh', {}, 'zh');
    assert.equal(missing.status, 400);
    assert.equal(JSON.parse(missing.text).message, '登录状态缺少刷新令牌，请重新登录。');

    const invalid = await post('/token/refresh', { RefreshToken: 'not-a-jwt' }, 'en');
    assert.equal(invalid.status, 401);
    assert.equal(JSON.parse(invalid.text).message, 'Your session has expired. Please log in again.');
});
