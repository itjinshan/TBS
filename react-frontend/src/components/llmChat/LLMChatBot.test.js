import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import LLMChatBot from './LLMChatBot';
import { sendChatMessage, fetchChatHistory, claimGuestChat } from '../../actions/dsAction';
import { OPEN_LOGIN_EVENT } from '../../utils/openLogin';
import '../../i18n';
import i18n from '../../i18n';

jest.mock('../../actions/dsAction', () => ({
  sendChatMessage: jest.fn(),
  fetchChatHistory: jest.fn(),
  claimGuestChat: jest.fn()
}));

// A store whose only state is auth.isAuthenticated, which the widget reads.
const authReducer = (state = { auth: { isAuthenticated: false } }, action) =>
  action.type === 'SET_AUTH' ? { auth: { isAuthenticated: action.value } } : state;

function renderChat(store = createStore(authReducer)) {
  render(<Provider store={store}><LLMChatBot /></Provider>);
  fireEvent.click(screen.getByRole('button', { name: /Need help/ }));
  return store;
}

function send(text) {
  fireEvent.change(screen.getByPlaceholderText('Type your message…'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
}

function limitError(code) {
  const err = new Error('429');
  err.response = { status: 429, data: { code, message: 'limit' } };
  return err;
}

// jsdom doesn't implement scrolling.
beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
});

beforeEach(async () => {
  localStorage.clear();
  // An explicit pick, so i18n/index.js's region lookup (which fails in
  // jsdom and so means mainland China) doesn't switch to Chinese mid-test.
  localStorage.setItem('tbs.languagePick', 'en');
  jest.clearAllMocks();
  await i18n.changeLanguage('en');
});

test('a guest chats, sees how many free messages are left, and the chat is kept in this browser', async () => {
  sendChatMessage.mockResolvedValue({ content: 'Go in January.', remaining: 2 });
  renderChat();
  send('When is Harbin best?');

  expect(await screen.findByText('Go in January.')).toBeInTheDocument();
  expect(screen.getByText('2 free messages left today. Log in for more.')).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem('tbs.guestChat')).messages).toEqual([
    { sender: 'user', text: 'When is Harbin best?' },
    { sender: 'bot', text: 'Go in January.' }
  ]);
});

test('when the free messages run out, the guest is asked to log in and the question waits in the input', async () => {
  sendChatMessage.mockRejectedValue(limitError('CHAT_LOGIN_REQUIRED'));
  renderChat();
  send('One more question');

  expect(await screen.findByText(/used today's free messages/)).toBeInTheDocument();
  expect(screen.getByPlaceholderText('Type your message…')).toHaveValue('One more question');
  expect(screen.getByPlaceholderText('Type your message…')).toBeDisabled();
  expect(screen.queryByText('One more question', { selector: '.message-content' })).toBeNull();

  const opened = jest.fn();
  window.addEventListener(OPEN_LOGIN_EVENT, opened);
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(opened).toHaveBeenCalledTimes(1);
  window.removeEventListener(OPEN_LOGIN_EVENT, opened);
});

test('the limit is remembered after a reload the same day', async () => {
  localStorage.setItem('tbs.guestChat', JSON.stringify({
    messages: [{ sender: 'user', text: 'hi' }, { sender: 'bot', text: 'hello' }],
    limitReachedOn: new Date().toISOString().slice(0, 10)
  }));
  renderChat();
  expect(screen.getByText('hello')).toBeInTheDocument();
  expect(screen.getByText(/used today's free messages/)).toBeInTheDocument();
});

test('logging in carries the guest conversation into the account and clears the browser copy', async () => {
  localStorage.setItem('tbs.guestChat', JSON.stringify({
    messages: [{ sender: 'user', text: 'Harbin in winter?' }, { sender: 'bot', text: 'Bring a warm coat.' }],
    limitReachedOn: new Date().toISOString().slice(0, 10)
  }));
  claimGuestChat.mockResolvedValue([
    { sender: 'user', text: 'Earlier question' },
    { sender: 'bot', text: 'Earlier answer' },
    { sender: 'user', text: 'Harbin in winter?' },
    { sender: 'bot', text: 'Bring a warm coat.' }
  ]);
  const store = renderChat();

  await act(async () => { store.dispatch({ type: 'SET_AUTH', value: true }); });

  expect(claimGuestChat).toHaveBeenCalledWith([
    { sender: 'user', text: 'Harbin in winter?' },
    { sender: 'bot', text: 'Bring a warm coat.' }
  ]);
  expect(await screen.findByText('Earlier answer')).toBeInTheDocument();
  expect(localStorage.getItem('tbs.guestChat')).toBeNull();
  expect(screen.getByPlaceholderText('Type your message…')).not.toBeDisabled();
});

test('a logged-in visitor with nothing to claim loads their saved history, and logout does not copy it into guest storage', async () => {
  fetchChatHistory.mockResolvedValue([{ sender: 'bot', text: 'Saved answer' }]);
  const store = createStore(authReducer, { auth: { isAuthenticated: true } });
  renderChat(store);
  expect(await screen.findByText('Saved answer')).toBeInTheDocument();
  expect(claimGuestChat).not.toHaveBeenCalled();

  await act(async () => { store.dispatch({ type: 'SET_AUTH', value: false }); });
  await waitFor(() => expect(screen.queryByText('Saved answer')).toBeNull());
  expect(localStorage.getItem('tbs.guestChat')).toBeNull();
});

test('a failed call shows the server message and keeps the chat usable', async () => {
  const err = new Error('502');
  err.response = { status: 502, data: { message: "The travel assistant isn't available right now." } };
  sendChatMessage.mockRejectedValue(err);
  renderChat();
  send('hi');
  expect(await screen.findByText("The travel assistant isn't available right now.")).toBeInTheDocument();
  expect(screen.getByPlaceholderText('Type your message…')).not.toBeDisabled();
});
