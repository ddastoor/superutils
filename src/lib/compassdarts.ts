// Compass Darts (potentials #240) — the game's reckoning, with no DOM (the unit suite runs it in Node). "Point to
// Tokyo!" — you turn, aim and tap; this file holds the targets (famous cities, countries and world wonders, with the
// GeoNames-derived coordinates the World Clock uses), picks a round, and scores how far your aim was from the true
// bearing. The true bearing and the distance are geo.wasm's (g_inverse, the great-circle); everything here is pure.
import { compassPoint } from './backspot';

export interface Target { name: string; lat: number; lon: number; kind: 'city' | 'country' | 'wonder' }

// Famous cities (name, latitude, longitude) — the same public GeoNames coordinates the World Clock uses, curated to a
// well-known subset so the game is self-contained and needs no brittle name-matching against the full city list.
export const CITIES: Target[] = ([
  ['Tokyo', 35.69, 139.69], ['London', 51.51, -0.13], ['New York', 40.71, -74.01], ['Mumbai', 19.08, 72.88],
  ['Paris', 48.85, 2.35], ['Sydney', -33.87, 151.21], ['Cairo', 30.04, 31.24], ['Rio de Janeiro', -22.91, -43.17],
  ['Moscow', 55.76, 37.62], ['Beijing', 39.90, 116.41], ['Los Angeles', 34.05, -118.24], ['Dubai', 25.20, 55.27],
  ['Singapore', 1.35, 103.82], ['Nairobi', -1.29, 36.82], ['Istanbul', 41.01, 28.98], ['Cape Town', -33.92, 18.42],
  ['Buenos Aires', -34.61, -58.38], ['Toronto', 43.65, -79.38], ['Delhi', 28.61, 77.21], ['Bangkok', 13.76, 100.50],
  ['Jakarta', -6.21, 106.85], ['Mexico City', 19.43, -99.13], ['Lagos', 6.52, 3.38], ['Honolulu', 21.31, -157.86],
] as const).map(([name, lat, lon]) => ({ name: name as string, lat: lat as number, lon: lon as number, kind: 'city' as const }));

// Countries, represented by their capital's coordinates.
export const COUNTRIES: Target[] = ([
  ['Japan', 35.69, 139.69], ['United Kingdom', 51.51, -0.13], ['United States', 38.91, -77.04], ['India', 28.61, 77.21],
  ['France', 48.85, 2.35], ['Australia', -35.28, 149.13], ['Egypt', 30.04, 31.24], ['Brazil', -15.79, -47.88],
  ['Russia', 55.76, 37.62], ['China', 39.90, 116.41], ['Germany', 52.52, 13.40], ['Canada', 45.42, -75.70],
  ['South Africa', -25.75, 28.19], ['Kenya', -1.29, 36.82], ['Turkey', 39.93, 32.86], ['Argentina', -34.61, -58.38],
  ['Indonesia', -6.21, 106.85], ['Nigeria', 9.06, 7.50], ['Saudi Arabia', 24.71, 46.68], ['Thailand', 13.76, 100.50],
  ['Italy', 41.90, 12.50], ['Spain', 40.42, -3.70], ['Mexico', 19.43, -99.13], ['New Zealand', -41.29, 174.78],
] as const).map(([name, lat, lon]) => ({ name: name as string, lat: lat as number, lon: lon as number, kind: 'country' as const }));

// World wonders and landmarks.
export const WONDERS: Target[] = ([
  ['Eiffel Tower', 48.858, 2.294], ['Taj Mahal', 27.175, 78.042], ['Great Pyramid of Giza', 29.979, 31.134],
  ['Statue of Liberty', 40.689, -74.044], ['Colosseum', 41.890, 12.492], ['Great Wall of China', 40.432, 116.570],
  ['Christ the Redeemer', -22.952, -43.211], ['Machu Picchu', -13.163, -72.545], ['Sydney Opera House', -33.857, 151.215],
  ['Big Ben', 51.501, -0.125], ['Burj Khalifa', 25.197, 55.274], ['Mount Everest', 27.988, 86.925],
  ['Niagara Falls', 43.096, -79.038], ['Petra', 30.329, 35.444], ['Angkor Wat', 13.412, 103.867],
  ['Stonehenge', 51.179, -1.826], ['Golden Gate Bridge', 37.819, -122.479], ['The Kaaba, Mecca', 21.422, 39.826],
  ["St Peter's Basilica", 41.902, 12.454], ['Table Mountain', -33.963, 18.403], ['Grand Canyon', 36.107, -112.113],
  ['Mount Fuji', 35.361, 138.728], ['Victoria Falls', -17.924, 25.856], ['Uluru', -25.345, 131.036],
] as const).map(([name, lat, lon]) => ({ name: name as string, lat: lat as number, lon: lon as number, kind: 'wonder' as const }));

export type Kind = 'city' | 'country' | 'wonder' | 'mixed';
export function pool(kind: Kind): Target[] {
  if (kind === 'city') return CITIES;
  if (kind === 'country') return COUNTRIES;
  if (kind === 'wonder') return WONDERS;
  return [...CITIES, ...COUNTRIES, ...WONDERS];
}

// The smallest turn between two bearings, 0…180 (°).
export function angularError(a: number, b: number): number {
  return Math.abs((((a - b) % 360) + 540) % 360 - 180);
}

// Signed turn from your guess to the true bearing: positive = turn right (clockwise), −180…180 (°).
export function turnTo(guess: number, truth: number): number {
  return (((truth - guess) % 360) + 540) % 360 - 180;
}

// Points for a guess: 100 at a bullseye, falling to 0 at 90° off and beyond.
export function score(errDeg: number): number {
  if (!isFinite(errDeg)) return 0;
  return Math.max(0, Math.round(100 - Math.abs(errDeg) * (100 / 90)));
}
export function rating(errDeg: number): string {
  const e = Math.abs(errDeg);
  if (e <= 7) return 'Bullseye!';
  if (e <= 20) return 'Great aim';
  if (e <= 40) return 'Close';
  if (e <= 70) return 'Off';
  return 'Way off';
}

// Pick n distinct targets from a pool at random (rng → [0,1)), leaving out one by name (your "from" point).
export function pickTargets(src: Target[], n: number, rng: () => number = Math.random, exclude?: string): Target[] {
  const items = src.filter((t) => t.name !== exclude);
  for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
  return items.slice(0, Math.min(n, items.length));
}

export function fmtKm(metres: number): string {
  if (!isFinite(metres) || metres < 0) return '—';
  const km = metres / 1000;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString('en-US')} km`;
}
export function fmtBearing(deg: number): string {
  if (!isFinite(deg)) return '—';
  const n = ((deg % 360) + 360) % 360;
  return `${Math.round(n) % 360}° ${compassPoint(deg)}`;
}
export function turnWords(signed: number): string {
  const d = Math.round(Math.abs(signed));
  if (d <= 3) return 'spot on';
  return `${d}° to the ${signed > 0 ? 'right' : 'left'}`;
}
