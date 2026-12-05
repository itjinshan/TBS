import { loadGuestChat, saveGuestChat, clearGuestChat } from './guestChat';

beforeEach(() => localStorage.clear());

test('round-trips the guest conversation and limit day', () => {
  saveGuestChat({ messages: [{ sender: 'user', text: 'hi' }], limitReachedOn: '2026-12-05' });
  expect(loadGuestChat()).toEqual({ messages: [{ sender: 'user', text: 'hi' }], limitReachedOn: '2026-12-05' });
  clearGuestChat();
  expect(loadGuestChat()).toEqual({ messages: [], limitReachedOn: null });
});

test('corrupt storage reads as an empty conversation', () => {
  localStorage.setItem('tbs.guestChat', '{not json');
  expect(loadGuestChat()).toEqual({ messages: [], limitReachedOn: null });
});
