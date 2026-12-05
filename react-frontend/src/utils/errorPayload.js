import i18n from '../i18n';

// The payload an action dispatches for a failed request: the server's own
// JSON body when there is one (already in the request's language, see
// Node/Utils/i18n.js), otherwise a translated generic message. A network
// failure has no response, and a proxy or gateway error can answer with a
// plain-text or HTML body, which is no use to show the traveler either way.
export default function errorPayload(err) {
  const data = err && err.response && err.response.data;
  if (data && typeof data === 'object') return data;
  return { message: i18n.t('errors.generic') };
}
