import { render } from '@testing-library/react';
import App from './App';

// Smoke test: the app (store, router, i18n, homepage) renders without
// throwing. Page behavior is covered by the focused tests next to each module.
test('renders the homepage', () => {
  const { container } = render(<App />);
  expect(container.querySelector('.travel-home')).not.toBeNull();
});
