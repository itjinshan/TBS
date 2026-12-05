const { t } = require('../Utils/i18n');
const { sendEmail, escapeHtml, frontendUrl } = require('./sendEmail');

// Not called yet: the forgot-password route has its send commented out (see
// CLAUDE.md, Pending Tasks → Bugs, forgot-password flow).
module.exports = function forgotPasswordEmail(Email, resetToken, lang) {
  const link = frontendUrl(`/reset-password?ResetToken=${encodeURIComponent(resetToken)}`);
  const body = `
      <p>${escapeHtml(t(lang, 'emailResetBody'))}</p>
      <h4><a href="${link}">${escapeHtml(t(lang, 'emailResetLink'))}</a></h4>
      <p>${escapeHtml(t(lang, 'emailResetExpiry'))}</p>`;
  return sendEmail(Email, t(lang, 'emailResetSubject'), body, lang);
};
