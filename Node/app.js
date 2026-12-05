// The Express app: middleware and routes, without connecting to MongoDB or
// listening on a port (index.js does both), so tests can load it as is.
const path = require('path');
const fs = require('fs');
const express = require('express');
const mongoose = require('mongoose');
const bodyParser = require('body-parser');
const compression = require('compression');

const rootRouter = require('./APIs');
const authRouter = require('./APIs/auth');
const dsserviceRouter = require('./APIs/dsservice');
const tokenRouter = require('./APIs/token');
const tripRouter = require('./APIs/trip');
const regionRouter = require('./APIs/region');

// Path prefixes that belong to the API. Any other GET for a page is the
// React app's (BrowserRouter), so it gets index.html when the app is served
// from here. No page path may start with one of these.
const API_PREFIXES = ['/index', '/auth', '/jwt', '/dsservice', '/trip', '/region', '/healthz'];

const DEFAULT_FRONTEND_BUILD = path.join(__dirname, '..', 'react-frontend', 'build');

function isApiPath(urlPath) {
    return API_PREFIXES.some((prefix) => urlPath === prefix || urlPath.startsWith(prefix + '/'));
}

// In a deployment the built React app (react-frontend/build) is served by
// this same server, so the site and its API share one origin: no CORS, one
// service to host, and the frontend's relative axios URLs work unchanged.
// Off unless SERVE_FRONTEND=true, so local development keeps using the CRA
// dev server on port 3000.
function serveFrontend(app, buildDir) {
    const indexHtml = path.join(buildDir, 'index.html');
    if (!fs.existsSync(indexHtml)) {
        console.error(`SERVE_FRONTEND is set but ${indexHtml} doesn't exist; run the frontend build first.`);
        return;
    }
    // CRA puts a content hash in every file name under static/, so those can
    // be cached for good; everything else (index.html above all) is
    // revalidated, so a new deploy shows up on the next visit.
    app.use(express.static(buildDir, {
        index: false,
        setHeaders: (res, filePath) => {
            const isHashed = filePath.startsWith(path.join(buildDir, 'static') + path.sep);
            res.setHeader('Cache-Control', isHashed ? 'public, max-age=31536000, immutable' : 'no-cache');
        }
    }));
    app.get('*', (req, res, next) => {
        if (isApiPath(req.path) || !req.accepts('html')) return next();
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtml);
    });
}

function createApp(options = {}) {
    const app = express();

    // Behind a reverse proxy (any hosted deployment), req.ip is the proxy's
    // address unless Express is told how many proxy hops to trust. Set
    // TRUST_PROXY to that hop count (usually 1) in deployment; the region
    // lookup (APIs/region.js), the login rate limiter and the chatbot's guest
    // limit all key on req.ip.
    if (process.env.TRUST_PROXY) {
        app.set('trust proxy', Number(process.env.TRUST_PROXY));
    }

    app.use(compression());
    app.use(bodyParser.json());
    app.use(bodyParser.urlencoded({ extended: true }));

    // Sets req.lang from the standard Accept-Language header (the frontend
    // sets it on every axios request, see react-frontend/src/i18n/index.js)
    // so every route can localize its response text via Utils/i18n.js's
    // t(): 'zh' only if the header explicitly starts with it, 'en' otherwise.
    app.use((req, res, next) => {
        const header = req.get('Accept-Language') || '';
        req.lang = header.toLowerCase().startsWith('zh') ? 'zh' : 'en';
        next();
    });

    // For the host's health check and uptime monitors: 200 when the
    // database is connected, 503 otherwise.
    app.get('/healthz', (req, res) => {
        const dbConnected = mongoose.connection.readyState === 1;
        res.status(dbConnected ? 200 : 503).json({ status: dbConnected ? 'ok' : 'degraded', db: dbConnected });
    });

    app.use('/', rootRouter);
    app.use('/auth', authRouter);
    app.use('/jwt', tokenRouter);
    app.use('/dsservice', dsserviceRouter);
    app.use('/trip', tripRouter);
    app.use('/region', regionRouter);

    const shouldServeFrontend = options.serveFrontend !== undefined ? options.serveFrontend : process.env.SERVE_FRONTEND === 'true';
    if (shouldServeFrontend) {
        serveFrontend(app, options.frontendBuildDir || process.env.FRONTEND_BUILD_DIR || DEFAULT_FRONTEND_BUILD);
    }

    return app;
}

module.exports = { createApp, isApiPath };
