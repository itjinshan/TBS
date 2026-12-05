// Email templates, with nodemailer's transport stubbed: nothing is sent.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const nodemailer = require('nodemailer');

const sent = [];
const originalCreateTransport = nodemailer.createTransport;
nodemailer.createTransport = () => ({ sendMail: (options, callback) => { sent.push(options); callback(null, {}); } });
const verifyEmail = require('../verifyEmail');
const welcomeEmail = require('../welcomeEmail');
const forgotPasswordEmail = require('../forgotPasswordEmail');
nodemailer.createTransport = originalCreateTransport;

test.beforeEach(() => { sent.length = 0; });

test('the verification email is in Chinese for a zh request', () => {
    verifyEmail('小明', 'xm@example.com', 'tok.en', 'zh');
    const mail = sent[0];
    assert.equal(mail.to, 'xm@example.com');
    assert.equal(mail.subject, '请验证你的 Eazigo 账号');
    assert.match(mail.html, /小明，欢迎加入 Eazigo！/);
    assert.match(mail.html, /验证我的邮箱/);
    assert.match(mail.html, /Eazigo 团队/);
    assert.doesNotMatch(mail.html, /Welcome|Verify|expires/);
});

test('the verification email is in English for an en request', () => {
    verifyEmail('Sam', 'sam@example.com', 'tok', 'en');
    assert.equal(sent[0].subject, 'Verify your Eazigo account');
    assert.match(sent[0].html, /Welcome to Eazigo, Sam!/);
});

test('links use FRONTEND_URL when it is set', () => {
    process.env.FRONTEND_URL = 'https://eazigo.example/';
    try {
        verifyEmail('Sam', 'sam@example.com', 'a+b', 'en');
        assert.match(sent[0].html, /href="https:\/\/eazigo\.example\/verify-email\?VerificationToken=a%2Bb"/);
    } finally {
        delete process.env.FRONTEND_URL;
    }
});

test('names are escaped before they go into the HTML', () => {
    welcomeEmail('<b>Sam</b>', 'Lee', 'sam@example.com', 'en');
    assert.match(sent[0].html, /Dear &lt;b&gt;Sam&lt;\/b&gt; Lee,/);
    assert.doesNotMatch(sent[0].html, /<b>Sam/);
});

test('the welcome and reset emails follow the language too', () => {
    welcomeEmail('小明', '王', 'xm@example.com', 'zh');
    forgotPasswordEmail('xm@example.com', 'tok', 'zh');
    assert.equal(sent[0].subject, '欢迎加入 Eazigo');
    assert.match(sent[0].html, /小明，你好！/);
    assert.equal(sent[1].subject, '重置你的 Eazigo 密码');
    assert.match(sent[1].html, /重置我的密码/);
});

test('the logo attachment points at a file that exists', () => {
    verifyEmail('Sam', 'sam@example.com', 'tok', 'en');
    assert.ok(fs.existsSync(sent[0].attachments[0].path), sent[0].attachments[0].path);
});
