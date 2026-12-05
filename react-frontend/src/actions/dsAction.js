import axios from "axios";

// The floating "Need help?" chatbot (components/llmChat/LLMChatBot.js).
// These return promises rather than going through Redux: the conversation
// is the widget's own state, and it needs each reply's status (a 429 means
// the daily allowance is used up) to decide what to show.

// One message. Resolves with { content, remaining }; rejects with the axios
// error, whose response carries { code, message } for a 429.
export const sendChatMessage = (query) =>
    axios.post("/dsservice", { query }).then((res) => res.data);

// A logged-in user's saved conversation: [{ sender, text }], oldest first.
export const fetchChatHistory = () =>
    axios.get("/dsservice/history").then((res) => res.data.messages || []);

// Moves a guest's conversation into the account that just logged in, and
// resolves with the account's full history afterwards.
export const claimGuestChat = (messages) =>
    axios.post("/dsservice/history/claim", { messages }).then((res) => res.data.messages || []);
