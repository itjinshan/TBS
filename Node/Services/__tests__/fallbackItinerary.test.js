const test = require('node:test');
const assert = require('node:assert/strict');
const { generateFallbackItinerary } = require('../fallbackItinerary');

test('every placeholder spot carries both languages', () => {
    const itinerary = generateFallbackItinerary({ destination: '哈尔滨', duration: 2 }, 'zh');
    const spots = itinerary.days.flatMap((d) => d.Spots);
    assert.ok(spots.length > 0);
    for (const spot of spots) {
        assert.ok(spot.Name && spot.NameZh, spot.Name);
        assert.ok(spot.StreetAddress && spot.StreetAddressZh);
        assert.ok(spot.BestTimeToVisitInDay.Description && spot.BestTimeToVisitInDay.DescriptionZh);
        assert.ok(spot.AverageTimeSpent.Description && spot.AverageTimeSpent.DescriptionZh);
        assert.match(spot.NameZh, /[一-鿿]/);
    }
});

test('a missing destination falls back to a name in the request language', () => {
    assert.equal(generateFallbackItinerary({ duration: 1 }, 'zh').destination, '你的目的地');
    assert.equal(generateFallbackItinerary({ duration: 1 }, 'en').destination, 'Your destination');
});
