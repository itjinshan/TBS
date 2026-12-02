import { isInMainlandChina, isChinaDestination, isChinaItinerary } from './destination';

// [lng, lat]
const CITIES = {
  inMainland: {
    Beijing: [116.40, 39.90],
    Shanghai: [121.47, 31.23],
    Guangzhou: [113.26, 23.13],
    'Shenzhen (Futian)': [114.06, 22.54],
    Chengdu: [104.07, 30.57],
    Kunming: [102.83, 24.88],
    Dali: [100.27, 25.61],
    "Xi'an": [108.94, 34.34],
    Harbin: [126.53, 45.80],
    Urumqi: [87.62, 43.83],
    Lhasa: [91.11, 29.65],
    Sanya: [109.51, 18.25],
    Xiamen: [118.09, 24.48]
  },
  outside: {
    'Hong Kong (Central)': [114.16, 22.28],
    'Hong Kong (Tsim Sha Tsui)': [114.17, 22.30],
    Macau: [113.54, 22.19],
    Taipei: [121.56, 25.03],
    Seoul: [126.98, 37.57],
    Pyongyang: [125.76, 39.04],
    Hanoi: [105.85, 21.03],
    Ulaanbaatar: [106.91, 47.89],
    Vladivostok: [131.89, 43.12],
    Almaty: [76.89, 43.24],
    Kathmandu: [85.32, 27.72],
    Tokyo: [139.69, 35.69],
    'Kuala Lumpur': [101.69, 3.14],
    Lisbon: [-9.14, 38.72]
  }
};

describe('isInMainlandChina', () => {
  test.each(Object.entries(CITIES.inMainland))('%s is in mainland China', (_, pos) => {
    expect(isInMainlandChina(pos)).toBe(true);
  });
  test.each(Object.entries(CITIES.outside))('%s is not in mainland China', (_, pos) => {
    expect(isInMainlandChina(pos)).toBe(false);
  });
});

describe('isChinaDestination', () => {
  test('uses the spots\' countries when present, by majority', () => {
    expect(isChinaDestination({ countries: ['China', 'China', 'Japan'] })).toBe(true);
    expect(isChinaDestination({ countries: ['Japan', 'Japan', 'China'] })).toBe(false);
    expect(isChinaDestination({ countries: ['中国', ' china '] })).toBe(true);
  });

  test('countries win over positions', () => {
    expect(isChinaDestination({ countries: ['Portugal'], positions: [CITIES.inMainland.Beijing] })).toBe(false);
  });

  test('falls back to positions when no country is known', () => {
    expect(isChinaDestination({ countries: [undefined, ''], positions: [CITIES.outside.Tokyo] })).toBe(false);
    expect(isChinaDestination({ positions: [CITIES.inMainland.Chengdu, CITIES.outside.Tokyo, CITIES.inMainland.Kunming] })).toBe(true);
  });

  test('assumes China when there is nothing to go on', () => {
    expect(isChinaDestination({})).toBe(true);
  });
});

describe('isChinaItinerary', () => {
  test('reads Country, then coordinates, from every day\'s spots', () => {
    const lisbon = { days: [{ Spots: [{ Name: 'Belem Tower', Latitude: 38.69, Longitude: -9.22 }] }] };
    const shanghai = { days: [{ Spots: [{ Name: 'The Bund', Country: 'China', Latitude: 31.24, Longitude: 121.49 }] }] };
    expect(isChinaItinerary(lisbon)).toBe(false);
    expect(isChinaItinerary(shanghai)).toBe(true);
    expect(isChinaItinerary(null)).toBe(true);
  });
});
