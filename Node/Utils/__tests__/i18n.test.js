// Language parity guard for server text (see CLAUDE.md, "Language parity"):
// en and zh define the same keys with the same shape, and every key the code
// passes to t() exists.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { t } = require('../i18n');

const source = fs.readFileSync(path.join(__dirname, '../i18n.js'), 'utf8');
// Each language block is a flat object literal; read its keys and whether
// each one is a function (takes parameters) or a plain string.
function keysOf(lang) {
    const start = source.indexOf(`\n    ${lang}: {`);
    assert.notEqual(start, -1, `no ${lang} block`);
    const block = source.slice(start, source.indexOf('\n    }', start));
    return new Map([...block.matchAll(/^\s{8}(\w+):\s*(\(|")/gm)].map((m) => [m[1], m[2] === '(']));
}

function codeFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return ['node_modules', '__tests__'].includes(entry.name) ? [] : codeFiles(full);
        return entry.name.endsWith('.js') ? [full] : [];
    });
}

const en = keysOf('en');
const zh = keysOf('zh');

test('en and zh define the same keys', () => {
    assert.ok(en.size > 50, `only read ${en.size} en keys`);
    assert.deepEqual([...en.keys()].filter((k) => !zh.has(k)), []);
    assert.deepEqual([...zh.keys()].filter((k) => !en.has(k)), []);
});

test('a key is a template (function) in both languages or in neither', () => {
    assert.deepEqual([...en.keys()].filter((k) => zh.has(k) && en.get(k) !== zh.get(k)), []);
});

test('every literal key passed to t() exists', () => {
    const root = path.join(__dirname, '../..');
    const missing = [];
    for (const file of codeFiles(root)) {
        const code = fs.readFileSync(file, 'utf8');
        for (const match of code.matchAll(/\bt\(\s*[\w.]+\s*,\s*(['"])(\w+)\1/g)) {
            if (!en.has(match[2])) missing.push(`${path.relative(root, file)}: ${match[2]}`);
        }
    }
    assert.deepEqual(missing, []);
});

test('t() answers in the requested language and falls back to English', () => {
    assert.equal(t('zh', 'emailVerifyLink'), '验证我的邮箱');
    assert.equal(t('en', 'emailVerifyLink'), 'Verify my email');
    assert.equal(t(undefined, 'emailVerifyLink'), 'Verify my email');
});
