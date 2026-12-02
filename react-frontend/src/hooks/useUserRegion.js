import { useEffect, useState } from 'react';
import axios from 'axios';

// The visitor's network region ('cn' | 'intl') from GET /region, looked up
// once per page load and shared by every caller (see Node/Utils/region.js).
// If the lookup fails, falls back to 'cn' — the licensed-map-only choice —
// rather than guessing the visitor can reach Google.
let regionPromise = null;

export function fetchUserRegion() {
  if (!regionPromise) {
    regionPromise = axios
      .get('/region')
      .then((res) => (res.data.region === 'intl' ? 'intl' : 'cn'))
      .catch(() => 'cn');
  }
  return regionPromise;
}

const useUserRegion = () => {
  const [region, setRegion] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchUserRegion().then((value) => {
      if (!cancelled) setRegion(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return region;
};

export default useUserRegion;
