// A logged-out visitor's floating-chatbot conversation, kept in
// localStorage so it survives a reload and can be carried into their
// account when they log in (see LLMChatBot.js and Node's POST
// /dsservice/history/claim). Also remembers the day the guest hit the
// free-message limit, so the input stays closed after a reload. Every
// access is wrapped, like utils/guestTrip.js: storage can be unavailable.
const GUEST_CHAT_KEY = 'tbs.guestChat';

// Same day boundary as the server's counter (Node/Services/chatUsage.js).
export const todayUtc = () => new Date().toISOString().slice(0, 10);

export const loadGuestChat = () => {
  try {
    const raw = localStorage.getItem(GUEST_CHAT_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return {
      messages: Array.isArray(parsed && parsed.messages) ? parsed.messages : [],
      limitReachedOn: (parsed && parsed.limitReachedOn) || null
    };
  } catch (err) {
    return { messages: [], limitReachedOn: null };
  }
};

export const saveGuestChat = (guestChat) => {
  try {
    localStorage.setItem(GUEST_CHAT_KEY, JSON.stringify(guestChat));
  } catch (err) {
    console.error('Could not store the guest chat:', err);
  }
};

export const clearGuestChat = () => {
  try {
    localStorage.removeItem(GUEST_CHAT_KEY);
  } catch (err) {
    // nothing to clean up
  }
};
