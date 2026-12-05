var express = require('express');
var axios = require('axios');
var router = express.Router();
var generateAccessToken = require('../Config/jwtgenerator');
var { t } = require('../Utils/i18n');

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

// only for testing purpose, remove after testing
router.post('/', async (req, res) => {
    if (req.body.query) {
        let accessToken = generateAccessToken('', 'deepseek');
        let tripParams = {
            token: accessToken,
            query: req.body.query + '\n\n' + REPLY_LANGUAGE_INSTRUCTION[req.lang === 'zh' ? 'zh' : 'en']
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
    } else {
        res.status(400).json({ message: t(req.lang, 'chatInvalidQuery') });
    }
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