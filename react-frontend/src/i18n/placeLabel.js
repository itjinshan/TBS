// A place's name or address in the given UI language. Places (spots,
// arrival/departure points, hotels) carry `Name`/`Address` in English (or
// the only language known) and `NameZh`/`AddressZh` in Chinese; see
// Node/Services/placeNames.js. Older data may have only one of them.
export function placeLabel(place, lang) {
  if (!place) return '';
  return (lang === 'zh' && place.NameZh) || place.Name || place.NameZh || '';
}

export function placeAddress(place, lang) {
  if (!place) return '';
  return (lang === 'zh' && place.AddressZh) || place.Address || place.AddressZh || '';
}
