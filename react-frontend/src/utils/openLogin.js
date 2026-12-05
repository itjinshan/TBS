// Lets any component open the login modal, which lives in the Navbar (see
// Navbar.js's listener). Used by the chatbot when a guest runs out of free
// messages.
export const OPEN_LOGIN_EVENT = 'tbs:open-login';

export const openLogin = () => {
  window.dispatchEvent(new Event(OPEN_LOGIN_EVENT));
};
