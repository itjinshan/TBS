// Language parity guard (see CLAUDE.md, "Language parity"): both catalogs
// must have exactly the same keys, and every key the code asks for must
// exist. A missing key renders as the raw key path, in either language.
import fs from 'fs';
import path from 'path';
import en from './locales/en/translation.json';
import zh from './locales/zh/translation.json';
import { ENUM_OPTION_KEYS } from './enumOptionKeys';

function flatten(obj, prefix = '') {
  return Object.entries(obj).flatMap(([key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return value && typeof value === 'object' ? flatten(value, full) : [full];
  });
}

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.js$/.test(entry.name) && !/\.test\.js$/.test(entry.name) ? [full] : [];
  });
}

const enKeys = new Set(flatten(en));
const zhKeys = new Set(flatten(zh));

test('en and zh have the same keys', () => {
  expect([...enKeys].filter((k) => !zhKeys.has(k))).toEqual([]);
  expect([...zhKeys].filter((k) => !enKeys.has(k))).toEqual([]);
});

test('no translation is empty', () => {
  const empty = (catalog) => flatten(catalog).filter((k) => !k.split('.').reduce((o, p) => o[p], catalog).trim());
  expect(empty(en)).toEqual([]);
  expect(empty(zh)).toEqual([]);
});

test('every literal key passed to t() or stored as a textKey exists', () => {
  const srcDir = path.join(__dirname, '..');
  const missing = [];
  for (const file of sourceFiles(srcDir)) {
    const code = fs.readFileSync(file, 'utf8');
    // t('a.b'), i18n.t("a.b"), and chat messages stored as { textKey: 'a.b' }
    // and translated at render time. Template-literal keys are checked by
    // the tests below instead.
    for (const match of code.matchAll(/(?:\bt\(\s*|\btextKey:\s*)(['"])([A-Za-z0-9_.]+)\1/g)) {
      // A plural key exists as key_one/key_other (i18next count plurals).
      const exists = enKeys.has(match[2]) || (enKeys.has(`${match[2]}_one`) && enKeys.has(`${match[2]}_other`));
      if (!exists) missing.push(`${path.relative(srcDir, file)}: ${match[2]}`);
    }
  }
  expect(missing).toEqual([]);
});

test('every stored trip value has a label', () => {
  const keys = Object.values(ENUM_OPTION_KEYS).flatMap((byValue) => Object.values(byValue));
  expect(keys.filter((k) => !enKeys.has(k))).toEqual([]);
});

test('every homepage card built from a template key has its text', () => {
  const code = fs.readFileSync(path.join(__dirname, '../components/home/Home.js'), 'utf8');
  const missing = [];
  const expectKeys = (prefix, ids, fields) => ids.forEach((id) => fields.forEach((field) => {
    if (!enKeys.has(`${prefix}.${id}.${field}`)) missing.push(`${prefix}.${id}.${field}`);
  }));
  // Destination cards: `{ key: 'bali', image: ... }`; feature cards:
  // `{ key: 'chat', icon: ... }`; steps: HOW_IT_WORKS_STEPS = ['tell', ...].
  const destinations = [...code.matchAll(/key: '(\w+)',\s*image:/g)].map((m) => m[1]);
  const features = [...code.matchAll(/key: '(\w+)', icon:/g)].map((m) => m[1]);
  const steps = [...(code.match(/HOW_IT_WORKS_STEPS = \[([^\]]*)\]/) || ['', ''])[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  expect(destinations.length && features.length && steps.length).toBeTruthy();
  expectKeys('home.destinations', destinations, ['title', 'subtitle']);
  expectKeys('home.why', features, ['title', 'body']);
  expectKeys('home.howItWorks', steps, ['title', 'body']);
  expect(missing).toEqual([]);
});
