import React from 'react';
import { useTranslation } from 'react-i18next';
import { setLanguagePick } from '../../i18n';
import './LanguageSwitcher.css';

const LANGUAGES = [
  { code: 'en', label: 'EN' },
  { code: 'zh', label: '中文' }
];

// The visitor's explicit language choice. A click is saved as their pick and
// wins over the IP-region default from then on (see src/i18n/index.js).
const LanguageSwitcher = () => {
  const { i18n } = useTranslation();

  return (
    <div className="language-switcher">
      {LANGUAGES.map((lang) => (
        <button
          key={lang.code}
          type="button"
          className={`language-option ${i18n.resolvedLanguage === lang.code ? 'active' : ''}`}
          onClick={() => setLanguagePick(lang.code)}
        >
          {lang.label}
        </button>
      ))}
    </div>
  );
};

export default LanguageSwitcher;
