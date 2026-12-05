const { t } = require('../Utils/i18n');
const { sendEmail, escapeHtml } = require('./sendEmail');

module.exports = function welcomeEmail(FirstName, LastName, Email, lang) {
  const body = `
      <h1>${escapeHtml(t(lang, 'emailWelcomeHeading'))}</h1>
      <h4>${escapeHtml(t(lang, 'emailWelcomeGreeting', FirstName, LastName))}</h4>
      <p>${escapeHtml(t(lang, 'emailWelcomeBody'))}</p>`;
  return sendEmail(Email, t(lang, 'emailWelcomeSubject'), body, lang);
};
