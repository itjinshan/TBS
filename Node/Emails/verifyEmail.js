const { t } = require('../Utils/i18n');
const { sendEmail, escapeHtml, frontendUrl } = require('./sendEmail');

module.exports = function verifyEmail(FirstName, Email, verificationToken, lang) {
  const link = frontendUrl(`/verify-email?VerificationToken=${encodeURIComponent(verificationToken)}`);
  const body = `
      <h1>${escapeHtml(t(lang, 'emailVerifyHeading', FirstName))}</h1>
      <p>${escapeHtml(t(lang, 'emailVerifyBody'))}</p>
      <h4><a href="${link}">${escapeHtml(t(lang, 'emailVerifyLink'))}</a></h4>
      <p>${escapeHtml(t(lang, 'emailVerifyExpiry'))}</p>`;
  return sendEmail(Email, t(lang, 'emailVerifySubject'), body, lang);
};
