import destinationLabel from './destinationLabel';
import { languageForRegion } from './index';

test('mainland China (and an unknown region) defaults to Chinese, anywhere else to English', () => {
  expect(languageForRegion('cn')).toBe('zh');
  expect(languageForRegion('intl')).toBe('en');
  expect(languageForRegion(undefined)).toBe('zh');
});

test('the destination shows in the active language when both names are known', () => {
  const trip = { destination: 'Harbin', destinationNames: { en: 'Harbin', zh: '哈尔滨' } };
  expect(destinationLabel(trip, 'zh')).toBe('哈尔滨');
  expect(destinationLabel(trip, 'en')).toBe('Harbin');
});

test('without names, the destination shows as typed', () => {
  expect(destinationLabel({ destination: '上海', destinationNames: null }, 'en')).toBe('上海');
  expect(destinationLabel({ destination: 'Lisbon' }, 'zh')).toBe('Lisbon');
  expect(destinationLabel(null, 'en')).toBe('');
});
