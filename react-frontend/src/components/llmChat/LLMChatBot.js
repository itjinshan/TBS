import React, { useState, useRef, useEffect } from 'react';
import { useSelector, useDispatch, connect } from "react-redux";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { getLLMChat, resetLLMResponse } from "../../actions/dsAction";
import './LLMChatBot.css';

const LLMChatBot = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: 1,
      // Canned bot lines keep a translation key, not text, so they follow a
      // language switch made after they were added.
      textKey: "chatBot.greeting",
      sender: 'bot'
    }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef(null);
  const chatContainerRef = useRef(null);
  const { hasNewResponse, llmResponse, llmError, llmErrorMessage } = useSelector((state) => state.llm);

  useEffect(() => {
    if (hasNewResponse) {
      const botMessage = {
        id: messages.length + 1,
        ...(llmResponse.data?.content ? { text: llmResponse.data.content } : { textKey: "chatBot.failed" }),
        sender: 'bot'
      };
      setMessages(prev => [...prev, botMessage]);
      setIsLoading(false);
      dispatch(resetLLMResponse());
    }
  }, [hasNewResponse, llmResponse, llmError, llmErrorMessage, messages]);

  const scrollToBottom = () => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [messages, isOpen]);

  const handleSendMessage = (e) => {
    e.preventDefault();
    if (!inputValue.trim()) return;

    // Add user message
    const userMessage = {
      id: messages.length + 1,
      text: inputValue,
      sender: 'user'
    };
    const userQuery = {
      id: messages.length + 1,
      query: inputValue
    };
    dispatch(getLLMChat(userQuery));
    setMessages(prev => [...prev, userMessage]);
    setInputValue('');
    setIsLoading(true);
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

  return (
    <div className={`floating-chat-container ${isOpen ? 'open' : ''}`} ref={chatContainerRef}>
      {isOpen ? (
        <div className="chat-box">
          <div className="chat-header">
            <h3>{t("chatBot.title")}</h3>
            <button className="close-chat" onClick={toggleChat} aria-label={t("common.close")}>×</button>
          </div>
          
          <div className="chat-messages">
            {messages.map((message) => (
              <div key={message.id} className={`message ${message.sender}`}>
                <div className="message-content">
                  {message.textKey ? t(message.textKey) : message.text}
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
            {isLoading && (
              <div className="message bot">
                <div className="message-content typing">
                  <span className="dot">.</span>
                  <span className="dot">.</span>
                  <span className="dot">.</span>
                </div>
              </div>
            )}
          </div>
          
          <form onSubmit={handleSendMessage} className="chat-input-form">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={t("chatBot.placeholder")}
              disabled={isLoading}
            />
            <button type="submit" disabled={isLoading}>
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