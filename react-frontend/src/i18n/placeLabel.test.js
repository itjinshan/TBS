import { placeLabel, placeAddress } from './placeLabel';

const airport = { Name: 'Yanji Chaoyangchuan International Airport', NameZh: '延吉朝阳川国际机场', Address: '朝阳川镇', AddressZh: '朝阳川镇' };

test('shows the Chinese name in Chinese mode and the English one otherwise', () => {
  expect(placeLabel(airport, 'zh')).toBe('延吉朝阳川国际机场');
  expect(placeLabel(airport, 'en')).toBe('Yanji Chaoyangchuan International Airport');
  expect(placeAddress(airport, 'zh')).toBe('朝阳川镇');
});

test('falls back to whichever name exists (older data)', () => {
  expect(placeLabel({ Name: '哈尔滨太平国际机场' }, 'en')).toBe('哈尔滨太平国际机场');
  expect(placeLabel({ Name: 'Lisbon Airport' }, 'zh')).toBe('Lisbon Airport');
  expect(placeLabel(null, 'en')).toBe('');
});
