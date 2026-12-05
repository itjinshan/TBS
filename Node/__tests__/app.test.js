// app.js: the health check and serving the built React app from the same
// server (SERVE_FRONTEND), with a throwaway build folder. No MongoDB: the
// health check reports it as not connected.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const name of ['ACCESSSECRETE', 'REFRESHSECRETE', 'RESETSECRET', 'DEEPSEEK_JWT_SECRET']) {
    process.env[name] = process.env[name] || 'test-secret';
}

const { createApp, isApiPath } = require('../app');

const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tbs-build-'));
fs.mkdirSync(path.join(buildDir, 'static', 'js'), { recursive: true });
fs.writeFileSync(path.join(buildDir, 'index.html'), '<!doctype html><title>Eazigo</title>');
fs.writeFileSync(path.join(buildDir, 'static', 'js', 'main.abc123.js'), 'console.log("app");'.repeat(200));
fs.writeFileSync(path.join(buildDir, 'favicon.ico'), 'icon');

const servers = [];
async function start(options) {
    const server = await new Promise((resolve) => {
        const s = createApp(options).listen(0, () => resolve(s));
    });
    servers.push(server);
    return `http://127.0.0.1:${server.address().port}`;
}

test.after(() => {
    servers.forEach((s) => s.close());
    fs.rmSync(buildDir, { recursive: true, force: true });
});

const html = { headers: { Accept: 'text/html' } };

test('page paths get the React app, never cached, so a new deploy shows up', async () => {
    const base = await start({ serveFrontend: true, frontendBuildDir: buildDir });
    for (const page of ['/', '/itinerary', '/history', '/verify-email?token=x']) {
        const res = await fetch(base + page, html);
        assert.equal(res.status, 200, page);
        assert.match(await res.text(), /<title>Eazigo<\/title>/, page);
        assert.equal(res.headers.get('cache-control'), 'no-cache', page);
    }
});

test('hashed build files are cached for good and compressed; other files are revalidated', async () => {
    const base = await start({ serveFrontend: true, frontendBuildDir: buildDir });
    const js = await fetch(base + '/static/js/main.abc123.js', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(js.status, 200);
    assert.equal(js.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(js.headers.get('content-encoding'), 'gzip');

    const icon = await fetch(base + '/favicon.ico');
    assert.equal(icon.headers.get('cache-control'), 'no-cache');
});

test('API paths are never answered with the React app', async () => {
    const base = await start({ serveFrontend: true, frontendBuildDir: buildDir });
    const region = await fetch(base + '/region', html);
    assert.match(region.headers.get('content-type'), /json/);

    const trip = await fetch(base + '/trip/abc', html);
    assert.equal(trip.status, 401, 'reaches the API route, which needs a login');

    const missingApi = await fetch(base + '/auth/nope', html);
    assert.doesNotMatch(await missingApi.text(), /Eazigo<\/title>/);
});

test('the health check reports the database state', async () => {
    const base = await start({ serveFrontend: false });
    const res = await fetch(base + '/healthz');
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { status: 'degraded', db: false });
});

test('without SERVE_FRONTEND, pages are left to the CRA dev server', async () => {
    const base = await start({ serveFrontend: false });
    assert.equal((await fetch(base + '/itinerary', html)).status, 404);
});

test('isApiPath matches whole path segments only', () => {
    assert.equal(isApiPath('/trip'), true);
    assert.equal(isApiPath('/trip/intake'), true);
    assert.equal(isApiPath('/tripx'), false);
    assert.equal(isApiPath('/history'), false);
    assert.equal(isApiPath('/'), false);
});
