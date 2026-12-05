import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import axios from 'axios';
import { fetchUserRegion } from '../hooks/useUserRegion';

import en from './locales/en/translation.json';
import zh from './locales/zh/translation.json';

// Which language the UI starts in (see CLAUDE.md, "Language parity"):
//   1. the visitor's own pick from the language switcher, if they made one;
//   2. otherwise their network region from GET /region: mainland China
//      ('cn', also the answer when the lookup fails) -> Chinese, anywhere
//      else -> English.
// Only an explicit click saves a pick (setLanguagePick below). i18next's
// browser detector used to save whatever it guessed under 'tbs_language',
// which made a browser-language guess look like a pick on the next visit,
// so that key is ignored and cleared.
const PICK_KEY = 'tbs.languagePick';
const LEGACY_DETECTOR_KEY = 'tbs_language';
const SUPPORTED = ['en', 'zh'];

function readPick() {
  try {
    localStorage.removeItem(LEGACY_DETECTOR_KEY);
    const pick = localStorage.getItem(PICK_KEY);
    return SUPPORTED.includes(pick) ? pick : null;
  } catch (err) {
    return null;
  }
}

export function languageForRegion(region) {
  return region === 'intl' ? 'en' : 'zh';
}

// Called by LanguageSwitcher: switches now and remembers the choice.
export function setLanguagePick(lang) {
  try {
    localStorage.setItem(PICK_KEY, lang);
  } catch (err) {
    // Private mode or blocked storage: the switch still applies this visit.
  }
  return i18n.changeLanguage(lang);
}

// Keeps the backend in sync: the Node backend's server-generated text (chat
// replies, emails, error messages, ...) follows this standard header (see
// Node/index.js's language middleware and Node/Utils/i18n.js). Registered
// before init so the first language is sent too.
i18n.on('languageChanged', (lng) => {
  axios.defaults.headers.common['Accept-Language'] = lng;
});

const pick = readPick();

i18n
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      zh: { translation: zh }
    },
    // Without a pick, start in Chinese (the 'cn' default) until the region
    // lookup below answers; index.js waits for it before the first render.
    lng: pick || 'zh',
    fallbackLng: 'en',
    supportedLngs: SUPPORTED,
    interpolation: {
      escapeValue: false
    }
  });

// Resolves once the starting language is settled. index.js renders after
// this or after REGION_WAIT_MS, whichever is first, so a slow /region
// doesn't hold the page blank; a late answer still switches the language
// unless the visitor has picked one by then.
const REGION_WAIT_MS = 1500;
const regionLanguage = pick
  ? Promise.resolve(pick)
  : fetchUserRegion().then((region) => {
      const lang = languageForRegion(region);
      if (!readPick() && i18n.language !== lang) return i18n.changeLanguage(lang).then(() => lang);
      return lang;
    });

export const languageReady = Promise.race([
  regionLanguage,
  new Promise((resolve) => setTimeout(resolve, REGION_WAIT_MS))
]);

export default i18n;
