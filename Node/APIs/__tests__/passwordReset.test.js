// Forgot/reset/create password, end to end through the routes, with the
// User model's lookups replaced by an in-memory user and nodemailer's
// transport stubbed (no database, no email sent).
const test = require('node:test');
const assert = require('node:assert/strict');

for (const name of ['ACCESSSECRETE', 'REFRESHSECRETE', 'RESETSECRET', 'EMAIL_VERIFY_SECRET', 'DEEPSEEK_JWT_SECRET']) {
    process.env[name] = process.env[name] || 'test-secret';
}

const nodemailer = require('nodemailer');
const sent = [];
const originalCreateTransport = nodemailer.createTransport;
nodemailer.createTransport = () => ({ sendMail: (options, callback) => { sent.push(options); callback(null, {}); } });

const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../../DB_Models/DB_User');
const authRouter = require('../auth');
nodemailer.createTransport = originalCreateTransport;

let user;
let clientIp = 0;
let server;
let baseUrl;
const originals = { findOne: User.findOne, findById: User.findById };

function makeUser() {
    return {
        _id: '64b000000000000000000001',
        Email: 'qa@example.com',
        Password: 'old-hash',
        ResetToken: 'token',
        saves: 0,
        save() { this.saves += 1; return Promise.resolve(this); }
    };
}

test.before(async () => {
    User.findOne = (query) => Promise.resolve(query.Email === user.Email ? user : null);
    User.findById = (id) => Promise.resolve(String(id) === user._id ? user : null);
    const app = express();
    // One trusted proxy hop, so each test can act as its own client IP via
    // X-Forwarded-For and stay under the forgot-password rate limit.
    app.set('trust proxy', 1);
    app.use(express.json());
    app.use((req, res, next) => {
        req.lang = (req.headers['accept-language'] || '').startsWith('zh') ? 'zh' : 'en';
        next();
    });
    app.use('/auth', authRouter);
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
    User.findOne = originals.findOne;
    User.findById = originals.findById;
    server.close();
});

test.beforeEach(() => {
    user = makeUser();
    sent.length = 0;
    clientIp += 1;
});

async function put(path, body, lang = 'en') {
    const res = await fetch(baseUrl + path, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': lang, 'X-Forwarded-For': `10.0.0.${clientIp}` },
        body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
}

function tokenFromEmail(mail) {
    return decodeURIComponent(mail.html.match(/ResetToken=([^"]+)"/)[1]);
}

test('forgot-password stores a token and emails the link in the visitor language', async () => {
    const { status, body } = await put('/auth/forgot-password', { Email: 'qa@example.com' }, 'zh');
    assert.equal(status, 200);
    assert.equal(body.forgetStatus, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'qa@example.com');
    assert.equal(sent[0].subject, '重置你的 Eazigo 密码');
    assert.equal(tokenFromEmail(sent[0]), user.ResetToken);
});

test('an unknown email gets the same answer and no email', async () => {
    const known = await put('/auth/forgot-password', { Email: 'qa@example.com' });
    sent.length = 0;
    const unknown = await put('/auth/forgot-password', { Email: 'nobody@example.com' });
    assert.deepEqual(unknown.body, known.body);
    assert.equal(unknown.status, known.status);
    assert.equal(sent.length, 0);
});

test('the emailed link resets the password once', async () => {
    await put('/auth/forgot-password', { Email: 'qa@example.com' });
    const token = tokenFromEmail(sent[0]);

    const first = await put('/auth/reset-password', { Password: 'NewPass123', Password2: 'NewPass123', ResetToken: token });
    assert.equal(first.body.resetStatus, true, first.body.statusmsg);
    assert.ok(await bcrypt.compare('NewPass123', user.Password));
    assert.equal(user.ResetToken, '');

    const again = await put('/auth/reset-password', { Password: 'Other123', Password2: 'Other123', ResetToken: token });
    assert.equal(again.body.resetStatus, false);
    assert.ok(await bcrypt.compare('NewPass123', user.Password));
});

test('a token that was replaced by a newer request no longer works', async () => {
    await put('/auth/forgot-password', { Email: 'qa@example.com' });
    const older = tokenFromEmail(sent[0]);
    await new Promise((resolve) => setTimeout(resolve, 1100)); // new iat, so a different JWT
    await put('/auth/forgot-password', { Email: 'qa@example.com' });
    const { body } = await put('/auth/reset-password', { Password: 'NewPass123', Password2: 'NewPass123', ResetToken: older });
    assert.equal(body.resetStatus, false);
});

test('a forged or missing token is refused in the visitor language', async () => {
    const forged = await put('/auth/reset-password', { Password: 'NewPass123', Password2: 'NewPass123', ResetToken: 'abc.def.ghi' }, 'zh');
    assert.equal(forged.body.resetStatus, false);
    assert.equal(forged.body.statusmsg, '重置链接已过期或已使用，请重新申请。');
    assert.equal(user.Password, 'old-hash');
});

test('create-password uses the same single-use token check', async () => {
    await put('/auth/forgot-password', { Email: 'qa@example.com' });
    const { body } = await put('/auth/create-password', { Password: 'NewPass123', Password2: 'NewPass123', ResetToken: tokenFromEmail(sent[0]) });
    assert.equal(body.createStatus, true, body.statusmsg);
    assert.equal(user.ResetToken, '');
});

test('reset-link requests are rate limited per client, with a translated message', async () => {
    for (let i = 0; i < 5; i++) {
        assert.equal((await put('/auth/forgot-password', { Email: 'nobody@example.com' })).status, 200);
    }
    const blocked = await put('/auth/forgot-password', { Email: 'qa@example.com' }, 'zh');
    assert.equal(blocked.status, 429);
    assert.deepEqual(blocked.body, { statusmsg: '重置请求过于频繁，请几分钟后再试。', forgetStatus: false });
    assert.equal(sent.length, 0);
});
