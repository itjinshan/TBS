// A trip's destination in the given UI language: `destinationNames[lang]`
// when intake got both standard names (Node/Services/nluExtraction.js),
// otherwise the destination as the traveler typed it. Works on a trip
// brief, an itinerary or a saved-trip summary, which all carry
// `destination` and `destinationNames`.
export default function destinationLabel(trip, lang) {
  if (!trip) return '';
  const names = trip.destinationNames;
  return (names && names[lang === 'zh' ? 'zh' : 'en']) || trip.destination || '';
}
