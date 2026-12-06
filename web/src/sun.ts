/**
 * Sonnenauf- und -untergang lokal berechnen (NOAA-Naeherung, ohne externen Dienst), Genauigkeit wenige Minuten.
 * Liefert Zeitpunkte als Date (UTC-basiert), null bei Polartag/-nacht.
 */
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function sunTimes(date: Date, lat: number, lon: number): { sunrise: Date | null; sunset: Date | null } {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  const day = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400000);
  const g = ((2 * Math.PI) / 365) * (day - 1);
  const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosHa = Math.cos(rad(90.833)) / (Math.cos(rad(lat)) * Math.cos(decl)) - Math.tan(rad(lat)) * Math.tan(decl);
  if (cosHa > 1 || cosHa < -1) return { sunrise: null, sunset: null };
  const ha = deg(Math.acos(cosHa));
  const base = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const at = (min: number) => new Date(base + min * 60000);
  return { sunrise: at(720 - 4 * (lon + ha) - eqtime), sunset: at(720 - 4 * (lon - ha) - eqtime) };
}

/** true = Tag (hell) */
export function isDaylight(now: Date, lat: number, lon: number) {
  const { sunrise, sunset } = sunTimes(now, lat, lon);
  if (!sunrise || !sunset) { const summer = (now.getMonth() >= 3 && now.getMonth() <= 8) === lat > 0; return summer; }
  return now >= sunrise && now < sunset;
}

/** Orte zur Auswahl (Koordinaten gerundet) */
export const PLACES: { name: string; lat: number; lon: number }[] = [
  { name: 'Aarau', lat: 47.392, lon: 8.044 }, { name: 'Basel', lat: 47.559, lon: 7.588 }, { name: 'Bellinzona', lat: 46.195, lon: 9.024 },
  { name: 'Bern', lat: 46.948, lon: 7.447 }, { name: 'Biel/Bienne', lat: 47.137, lon: 7.247 }, { name: 'Chur', lat: 46.85, lon: 9.532 },
  { name: 'Fribourg', lat: 46.806, lon: 7.161 }, { name: 'Genève', lat: 46.204, lon: 6.143 }, { name: 'Lausanne', lat: 46.52, lon: 6.633 },
  { name: 'Lugano', lat: 46.004, lon: 8.951 }, { name: 'Luzern', lat: 47.05, lon: 8.309 }, { name: 'Neuchâtel', lat: 46.99, lon: 6.931 },
  { name: 'Schaffhausen', lat: 47.696, lon: 8.634 }, { name: 'Sion', lat: 46.233, lon: 7.36 }, { name: 'Solothurn', lat: 47.208, lon: 7.537 },
  { name: 'St. Gallen', lat: 47.424, lon: 9.377 }, { name: 'Thun', lat: 46.758, lon: 7.628 }, { name: 'Winterthur', lat: 47.5, lon: 8.724 },
  { name: 'Zug', lat: 47.166, lon: 8.516 }, { name: 'Zürich', lat: 47.377, lon: 8.541 },
  { name: 'Vaduz', lat: 47.141, lon: 9.521 }, { name: 'Konstanz', lat: 47.66, lon: 9.175 }, { name: 'München', lat: 48.137, lon: 11.576 },
  { name: 'Stuttgart', lat: 48.776, lon: 9.183 }, { name: 'Wien', lat: 48.208, lon: 16.373 }, { name: 'Berlin', lat: 52.52, lon: 13.405 },
];
