import { isBriefReady, missingDefaults } from './intakeFields';

const required = { destination: 'Harbin', duration: 3, startDate: '2027-01-10', numOfTravelers: 2 };

test('the brief is ready once destination, days, start date and travelers are filled', () => {
  expect(isBriefReady({})).toBe(false);
  expect(isBriefReady({ ...required, startDate: '' })).toBe(false);
  expect(isBriefReady(required)).toBe(true);
});

test('only the optional details the traveler skipped get defaults', () => {
  expect(missingDefaults({ ...required, pace: 'packed' })).toEqual({ budget: 'mid-range', transportMode: 'public_transit' });
  expect(missingDefaults({ budget: 'luxury', pace: 'relaxed', transportMode: 'driving' })).toEqual({});
});
