import { pickMapProvider } from './pickMapProvider';

test.each([
  // destinationInChina, userRegion, googleConfigured, expected
  [true, 'cn', true, 'amap'],
  [true, 'intl', true, 'amap'],
  [true, null, true, 'amap'], // no need to wait for the region lookup
  [false, 'cn', true, 'none'], // never Google for mainland visitors
  [false, 'intl', true, 'google'],
  [false, 'intl', false, 'none'], // Google not configured
  [false, null, true, null] // still looking up the region
])('destinationInChina=%s, userRegion=%s, googleConfigured=%s -> %s', (destinationInChina, userRegion, googleConfigured, expected) => {
  expect(pickMapProvider({ destinationInChina, userRegion, googleConfigured })).toBe(expected);
});
