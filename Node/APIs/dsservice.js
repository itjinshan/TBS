var express = require('express');
var axios = require('axios');
var router = express.Router();
var generateAccessToken = require('../Config/jwtgenerator');
var passport = require('passport');
var { t } = require('../Utils/i18n');
var chatUsage = require('../Services/chatUsage');
var ChatHistory = require('../DB_Models/DB_ChatHistory');
require('../Config/passport')(passport);

// DS-Service's /deepseek/plantrip passes the query straight to the LLM, so
// the reply language is pinned here to match the visitor's language.
var REPLY_LANGUAGE_INSTRUCTION = {
    en: 'Reply in English.',
    zh: '请用简体中文回答。'
};

// A failed DS-Service call is logged here and answered with a translated
// message. Never send the axios error itself: its serialized config
// carries the request body, including the DS-Service token.
function respondServiceError(req, res, err) {
    console.error('DS-Service call failed:', err.message);
    res.status(502).json({ message: t(req.lang, 'chatServiceError') });
}

// Daily allowances for the floating chatbot. Every message is a paid LLM
// call, so guests get a few before being asked to log in, and logged-in
// users have a ceiling too (see Services/chatUsage.js).
var GUEST_DAILY_LIMIT = Number(process.env.CHATBOT_GUEST_DAILY_LIMIT) || 5;
var USER_DAILY_LIMIT = Number(process.env.CHATBOT_USER_DAILY_LIMIT) || 50;
// Longer questions cost more tokens and aren't needed for travel help.
var MAX_QUERY_LENGTH = 1000;
// How many guest messages a login can carry over (see /history/claim).
var MAX_CLAIMED_MESSAGES = 2 * GUEST_DAILY_LIMIT + 2;

// The chat works logged in or not. A valid Bearer token sets req.user; no
// token means a guest. A token that's present but invalid (usually expired)
// gets a 401 rather than silently counting as a guest, so the frontend's
// axios interceptor refreshes it and retries.
function optionalAuth(req, res, next) {
    if (!req.headers.authorization) {
        req.user = null;
        return next();
    }
    passport.authenticate('jwt', { session: false }, function (err, user) {
        if (err || !user) return res.status(401).json({ message: t(req.lang, 'refreshTokenInvalid') });
        req.user = user;
        next();
    })(req, res, next);
}

function usageKey(req) {
    return req.user ? 'user:' + req.user.id : 'guest:' + req.ip;
}

// Appends messages to a user's chat history, keeping only the newest
// ChatHistory.MAX_MESSAGES.
function appendHistory(userId, messages) {
    return ChatHistory.findOneAndUpdate(
        { Owner: userId },
        { $push: { Messages: { $each: messages, $slice: -ChatHistory.MAX_MESSAGES } } },
        { upsert: true, new: true }
    );
}

// The floating "Need help?" chatbot. Guests get GUEST_DAILY_LIMIT messages
// a day per IP, then a 429 with code CHAT_LOGIN_REQUIRED; logged-in users
// get USER_DAILY_LIMIT (code CHAT_DAILY_LIMIT) and their conversation is
// saved. `remaining` in the reply drives the widget's "messages left" note.
router.post('/', optionalAuth, async (req, res) => {
    var query = typeof req.body.query === 'string' ? req.body.query.trim() : '';
    if (!query) {
        return res.status(400).json({ message: t(req.lang, 'chatInvalidQuery') });
    }
    if (query.length > MAX_QUERY_LENGTH) {
        return res.status(400).json({ message: t(req.lang, 'chatQueryTooLong', MAX_QUERY_LENGTH) });
    }

    var key = usageKey(req);
    var usage = chatUsage.tryConsume(key, req.user ? USER_DAILY_LIMIT : GUEST_DAILY_LIMIT);
    if (!usage.allowed) {
        return res.status(429).json(req.user
            ? { code: 'CHAT_DAILY_LIMIT', message: t(req.lang, 'chatDailyLimit') }
            : { code: 'CHAT_LOGIN_REQUIRED', message: t(req.lang, 'chatLoginRequired') });
    }

    var tripParams = {
        token: generateAccessToken('', 'deepseek'),
        query: query + '\n\n' + REPLY_LANGUAGE_INSTRUCTION[req.lang === 'zh' ? 'zh' : 'en']
    };
    var response;
    try {
        response = await axios.post(process.env.DS_SERVICE_BASEURL + '/deepseek/plantrip', tripParams);
    } catch (err) {
        chatUsage.refund(key);
        return respondServiceError(req, res, err);
    }

    var content = response.data && response.data.content;
    if (req.user && content) {
        try {
            await appendHistory(req.user.id, [
                { Sender: 'user', Text: query },
                { Sender: 'bot', Text: content }
            ]);
        } catch (err) {
            // The answer still goes back; only the saved copy is missing.
            console.error('Saving chat history failed:', err.message);
        }
    }
    res.json(Object.assign({}, response.data, { remaining: usage.remaining }));
});

function toClientMessages(doc) {
    return (doc ? doc.Messages : []).map(function (m) {
        return { sender: m.Sender, text: m.Text };
    });
}

// A logged-in user's saved conversation, oldest first.
router.get('/history', passport.authenticate('jwt', { session: false }), (req, res) => {
    ChatHistory.findOne({ Owner: req.user.id })
        .then(function (doc) { res.json({ messages: toClientMessages(doc) }); })
        .catch(function (err) {
            console.error('Loading chat history failed:', err.message);
            res.status(500).json({ message: t(req.lang, 'chatHistoryError') });
        });
});

// Called once right after login with the conversation the visitor had as a
// guest (kept in their browser), so it carries over into their account.
// Only well-formed text messages are kept, capped in count and length.
router.post('/history/claim', passport.authenticate('jwt', { session: false }), (req, res) => {
    var incoming = Array.isArray(req.body.messages) ? req.body.messages : [];
    var messages = incoming
        .filter(function (m) {
            return m && (m.sender === 'user' || m.sender === 'bot')
                && typeof m.text === 'string' && m.text.trim();
        })
        .slice(-MAX_CLAIMED_MESSAGES)
        .map(function (m) {
            return { Sender: m.sender, Text: m.text.slice(0, m.sender === 'user' ? MAX_QUERY_LENGTH : 8000) };
        });

    var saved = messages.length
        ? appendHistory(req.user.id, messages)
        : ChatHistory.findOne({ Owner: req.user.id });
    saved
        .then(function (doc) { res.json({ messages: toClientMessages(doc) }); })
        .catch(function (err) {
            console.error('Claiming guest chat failed:', err.message);
            res.status(500).json({ message: t(req.lang, 'chatHistoryError') });
        });
});

router.post('/plantrip', async (req, res) => {
    let accessToken = generateAccessToken('', 'deepseek');
    let tripParams = {
        token: accessToken,
        destination: req.body.destination,
        duration: req.body.duration,
        totalTravelers: req.body.totalTravelers,
        budget: req.body.budget,
        date: req.body.date
    };
    try {
        const response = 
            await axios.post(
                process.env.DS_SERVICE_BASEURL + '/deepseek/plantrip', 
                tripParams,
            );
        res.json(response.data);
    } catch (err) {
        respondServiceError(req, res, err);
    }
});

module.exports = router;