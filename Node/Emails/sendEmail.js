const path = require('path');
const nodemailer = require('nodemailer');
const { t } = require('../Utils/i18n');

// Shared transport, layout and sending for every email template in this
// folder. Templates pass body HTML built from Utils/i18n.js strings in the
// recipient's language (the `req.lang` of the request that triggered the
// email), so a Chinese-mode visitor gets a Chinese email.
const transporter = nodemailer.createTransport({
  service: 'SendinBlue',
  auth: {
    user: process.env.EMAIL,
    pass: process.env.EMAILPASS,
  }
});

const FROM = '"Eazigo" <eazigo@gmail.com>';
const LOGO_PATH = path.join(__dirname, '..', 'Images', 'Eazigo_Logo.jpg');

// Where links in emails point. Set FRONTEND_URL once the frontend is
// deployed; the default is the local dev server.
function frontendUrl(pathAndQuery) {
  const base = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return base + pathAndQuery;
}

// Names come from the registration form, so escape them before they go
// into HTML.
function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function layout(bodyHtml, lang) {
  return `<body>
    <div style="margin: auto; max-width: 500px; font-family: sans-serif;">
      <img src="cid:logo" alt="Eazigo" height="100" width="100" style="display: block; margin: 0 auto;" />
      ${bodyHtml}
      <p>${escapeHtml(t(lang, 'emailSignoff'))}</p>
    </div>
  </body>`;
}

function sendEmail(to, subject, bodyHtml, lang) {
  const mailOptions = {
    from: FROM,
    to,
    subject,
    attachments: [{ filename: 'logo.jpg', path: LOGO_PATH, cid: 'logo' }],
    html: layout(bodyHtml, lang)
  };
  transporter.sendMail(mailOptions, function (error, info) {
    if (error) {
      console.log(error);
    } else {
      console.log('Email sent: ' + JSON.stringify(info));
    }
  });
  return mailOptions;
}

module.exports = { sendEmail, escapeHtml, frontendUrl };
