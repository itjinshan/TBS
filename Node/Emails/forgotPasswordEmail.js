const { t } = require('../Utils/i18n');
const { sendEmail, escapeHtml, frontendUrl } = require('./sendEmail');

// Sent by APIs/auth.js's PUT /forgot-password. The link opens the frontend's
// /reset-password page, which posts the token back to PUT /reset-password.
module.exports = function forgotPasswordEmail(Email, resetToken, lang) {
  const link = frontendUrl(`/reset-password?ResetToken=${encodeURIComponent(resetToken)}`);
  const body = `
      <p>${escapeHtml(t(lang, 'emailResetBody'))}</p>
      <h4><a href="${link}">${escapeHtml(t(lang, 'emailResetLink'))}</a></h4>
      <p>${escapeHtml(t(lang, 'emailResetExpiry'))}</p>`;
  return sendEmail(Email, t(lang, 'emailResetSubject'), body, lang);
};
