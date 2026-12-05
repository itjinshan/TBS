import React, { useState, useRef, useEffect } from 'react';
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { sendChatMessage, fetchChatHistory, claimGuestChat } from "../../actions/dsAction";
import { loadGuestChat, saveGuestChat, clearGuestChat, todayUtc } from "../../utils/guestChat";
import { openLogin } from "../../utils/openLogin";
import './LLMChatBot.css';

// Canned bot lines keep a translation key, not text, so they follow a
// language switch made after they were added. The greeting is always shown
// first and is never saved.
const GREETING = { id: 'greeting', textKey: "chatBot.greeting", sender: 'bot' };

let nextMessageId = 1;
const withId = (message) => ({ ...message, id: nextMessageId++ });

// Only real text messages are stored or carried into an account; canned
// lines (failures) are display-only.
const toStored = (messages) =>
  messages.filter((m) => m.text).map(({ sender, text }) => ({ sender, text }));

// The floating "Need help?" chatbot. Every message is a paid LLM call, so
// the server allows a guest a few messages a day, then asks them to log in
// (429, code CHAT_LOGIN_REQUIRED); a logged-in user has a higher daily
// ceiling (CHAT_DAILY_LIMIT) and their conversation is saved. A guest's
// conversation is kept in localStorage and moved into their account when
// they log in (see Node/APIs/dsservice.js).
const LLMChatBot = () => {
  const { t } = useTranslation();
  const isAuthenticated = useSelector((state) => state.auth.isAuthenticated);
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  // Messages left today, from the last reply; null until the first one.
  const [remaining, setRemaining] = useState(null);
  // null, 'login' (guest used today's free messages) or 'daily' (a
  // logged-in user hit the daily ceiling).
  const [limit, setLimit] = useState(null);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef(null);
  const chatContainerRef = useRef(null);

  // Load the right conversation for who's here: a guest's from this
  // browser, or the account's from the server. On login, the guest's
  // conversation is claimed into the account first, then cleared here.
  useEffect(() => {
    let cancelled = false;
    const guest = loadGuestChat();

    if (!isAuthenticated) {
      setMessages(guest.messages.map(withId));
      setLimit(guest.limitReachedOn === todayUtc() ? 'login' : null);
      setRemaining(null);
      return undefined;
    }

    setLimit(null);
    setRemaining(null);
    const load = guest.messages.length ? claimGuestChat(guest.messages) : fetchChatHistory();
    load
      .then((history) => {
        clearGuestChat();
        if (!cancelled) setMessages(history.map(withId));
      })
      .catch(() => {
        // Keep the guest copy for the next try; the account can still chat.
        if (!cancelled) setMessages(guest.messages.map(withId));
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // Saved on each guest send/reply rather than from an effect on
  // `messages`: on logout an effect would run once with the account's
  // messages still in state and copy them into guest storage.
  const persistGuest = (nextMessages, limitReachedOn) => {
    saveGuestChat({ messages: toStored(nextMessages), limitReachedOn });
  };

  useEffect(() => {
    if (isOpen && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isOpen, limit]);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    const query = inputValue.trim();
    if (!query || isLoading || limit) return;

    const afterQuestion = [...messages, withId({ text: query, sender: 'user' })];
    setMessages(afterQuestion);
    setInputValue('');
    setIsLoading(true);

    try {
      const data = await sendChatMessage(query);
      const reply = withId(data && data.content
        ? { text: data.content, sender: 'bot' }
        : { textKey: "chatBot.failed", sender: 'bot' });
      const next = [...afterQuestion, reply];
      setMessages(next);
      if (data && typeof data.remaining === 'number') setRemaining(data.remaining);
      if (!isAuthenticated) persistGuest(next, null);
    } catch (err) {
      const status = err.response && err.response.status;
      const body = (err.response && err.response.data) || {};
      if (status === 429 && (body.code === 'CHAT_LOGIN_REQUIRED' || body.code === 'CHAT_DAILY_LIMIT')) {
        // Not answered, so take the question back out of the conversation
        // and leave it in the input, ready to send after logging in.
        setMessages(messages);
        setInputValue(query);
        setRemaining(0);
        if (body.code === 'CHAT_LOGIN_REQUIRED') {
          setLimit('login');
          persistGuest(messages, todayUtc());
        } else {
          setLimit('daily');
        }
      } else {
        // The server's message is already in the visitor's language.
        const failure = typeof body.message === 'string'
          ? { text: body.message, sender: 'bot' }
          : { textKey: "chatBot.failed", sender: 'bot' };
        setMessages([...afterQuestion, withId(failure)]);
        if (!isAuthenticated) persistGuest(afterQuestion, null);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const toggleChat = () => {
    setIsOpen(!isOpen);
  };

  // Close chat when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (chatContainerRef.current && !chatContainerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleLoginClick = () => {
    setIsOpen(false);
    openLogin();
  };

  return (
    <div className={`floating-chat-container ${isOpen ? 'open' : ''}`} ref={chatContainerRef}>
      {isOpen ? (
        <div className="chat-box">
          <div className="chat-header">
            <h3>{t("chatBot.title")}</h3>
            <button className="close-chat" onClick={toggleChat} aria-label={t("common.close")}>×</button>
          </div>

          <div className="chat-messages">
            {[GREETING, ...messages].map((message) => (
              <div key={message.id} className={`message ${message.sender}`}>
                <div className="message-content">
                  {message.textKey ? t(message.textKey) : message.text}
                </div>
              </div>
            ))}
            {isLoading && (
              <div className="message bot">
                <div className="message-content typing">
                  <span className="dot">.</span>
                  <span className="dot">.</span>
                  <span className="dot">.</span>
                </div>
              </div>
            )}
            {limit === 'login' && (
              <div className="chat-limit-notice">
                <p>{t("chatBot.loginRequired")}</p>
                <button type="button" onClick={handleLoginClick}>{t("chatBot.logIn")}</button>
              </div>
            )}
            {limit === 'daily' && (
              <div className="chat-limit-notice">
                <p>{t("chatBot.dailyLimit")}</p>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {!isAuthenticated && !limit && remaining !== null && remaining > 0 && (
            <div className="chat-remaining">{t("chatBot.guestRemaining", { count: remaining })}</div>
          )}

          <form onSubmit={handleSendMessage} className="chat-input-form">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={t("chatBot.placeholder")}
              disabled={isLoading || Boolean(limit)}
              maxLength={1000}
            />
            <button type="submit" disabled={isLoading || Boolean(limit)}>
              {t("chatBot.send")}
            </button>
          </form>
        </div>
      ) : (
        <button className="chat-button" onClick={toggleChat}>
          {`💬 ${t("chatBot.open")}`}
        </button>
      )}
    </div>
  );
};

export default LLMChatBot;
