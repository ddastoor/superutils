// Wrapper for geo.wasm, built by us (wasm/geo): Charles Karney's geodesic.c (GeographicLib's geodesic routines in C, MIT) —
// the shortest path between two points on the WGS-84 ellipsoid — and the great circle on a sphere; India Post's DIGIPIN
// (ported to C, codes.c) and Google's Open Location Code in C (Plus Codes; vendored, wasm/geo/olc). `bindGeo(exports)` is
// environment-neutral so the Node unit tests can use it too.
import { instantiateWasi } from './wasi';
import wasmUrl from './bin/geo.wasm?url';
import { lazyEngine } from '../lifecycle';

export interface Geodesic {
  /** metres along the shortest path on the WGS-84 ellipsoid */ metres: number;
  /** degrees clockwise from north, 0 ≤ … < 360, on leaving the first point and on arriving at the second */
  bearing: number; finalBearing: number;
  /** the same on a sphere of the Earth's mean radius (the haversine formula) */
  sphereMetres: number; sphereBearing: number;
  /** the point half-way along the path: latitude, longitude */
  mid: [number, number];
}
const turn = (deg: number) => { const a = deg % 360; return a < 0 ? a + 360 : a + 0; };
export function bindGeo(e: any) {
  const api = {
    /** latitudes and longitudes in degrees */
    inverse(lat1: number, lon1: number, lat2: number, lon2: number): Geodesic {
      e.g_inverse(lat1, lon1, lat2, lon2);
      const o = new Float64Array(e.memory.buffer, e.g_out(), 7);
      return { metres: o[0], bearing: turn(o[1]), finalBearing: turn(o[2]), sphereMetres: o[3], sphereBearing: turn(o[4]), mid: [o[5], o[6]] };
    },
    /** The field walked round: the area it encloses (square metres, always positive — GeographicLib's geodesic polygon
     *  area on WGS-84, exact to the sub-millimetre) and its perimeter (metres). The ring is closed from the last point
     *  back to the first; the order (clockwise or anticlockwise) does not matter. Fewer than three points enclose no area. */
    area(points: [number, number][]): { area: number; perimeter: number } {
      e.g_poly_init();
      for (const [lat, lon] of points) e.g_poly_add(lat, lon);
      e.g_poly_area();
      const o = new Float64Array(e.memory.buffer, e.g_out(), 2);
      return { area: o[0], perimeter: o[1] };
    },
    /** The magnetic declination at (lat, lon) in the decimal `year` — the angle (degrees, east positive) a compass
     *  needle sits off true north — from the World Magnetic Model (WMM-2025). Also the inclination (dip), the total
     *  field and the horizontal field in nanotesla. `inLifespan` is false when the year is outside 2025–2030 (the
     *  value is still an extrapolation). Altitude is sea level (immaterial for a compass). */
    declination(lat: number, lon: number, year: number): { declination: number; inclination: number; field: number; horizontal: number; inLifespan: boolean } {
      const ok = e.g_declination(lat, lon, year) as number;
      const o = new Float64Array(e.memory.buffer, e.g_out(), 4);
      return { declination: o[0], inclination: o[1], field: o[2], horizontal: o[3], inLifespan: ok === 1 };
    },
    /** the version of geodesic.c, e.g. 20200 */
    version: () => e.g_version() as number,
    /** India Post's DIGIPIN: the code of a point (null outside its box, 2.5°–38.5° N, 63.5°–99.5° E) */
    digipin(lat: number, lon: number): string | null {
      return e.g_dp_encode(lat, lon) ? read() : null;
    },
    /** a DIGIPIN (exactly its 10 characters, either case) → its cell, centre and the cell after each character; null if not one */
    digipinCell(code: string): DigipinCell | null {
      put(code);
      if (!e.g_dp_decode()) return null;
      const b = new Float64Array(e.memory.buffer, e.g_box(), 46);
      const levels: Box[] = [];
      for (let i = 0; i < 10; i++) levels.push({ south: b[6 + 4 * i], north: b[7 + 4 * i], west: b[8 + 4 * i], east: b[9 + 4 * i] });
      return { south: b[0], north: b[1], west: b[2], east: b[3], lat: b[4], lon: b[5], levels };
    },
    /** Google's Open Location Code: the Plus Code of a point with `digits` digits (2, 4, 6, 8, 10 … 15) */
    plus(lat: number, lon: number, digits = 10): string {
      e.g_olc_encode(lat, lon, digits);
      return read();
    },
    /** a Plus Code → its cell and centre and how many digits it has; null if it is not a code (a short code decodes as if
     *  its digits were the first: recover it first) */
    plusCell(code: string): (Box & { lat: number; lon: number; digits: number }) | null {
      put(code);
      const n = e.g_olc_decode();
      if (!n) return null;
      const b = new Float64Array(e.memory.buffer, e.g_box(), 6);
      return { south: b[0], west: b[1], north: b[2], east: b[3], lat: b[4], lon: b[5], digits: n };
    },
    /** what a text is as a Plus Code: valid, short (needs a place near it), full */
    plusKind(code: string): { valid: boolean; short: boolean; full: boolean } {
      put(code);
      const k = e.g_olc_kind();
      return { valid: !!(k & 1), short: !!(k & 2), full: !!(k & 4) };
    },
    /** a full code made as short as a point near it allows (Google's rule); null if it cannot be (not full, or padded) */
    plusShorten(code: string, lat: number, lon: number): string | null {
      put(code);
      return e.g_olc_shorten(lat, lon) ? read() : null;
    },
    /** a short code made full from a point near it: the nearest cell that fits; null if it is not a code */
    plusRecover(code: string, lat: number, lon: number): string | null {
      put(code);
      return e.g_olc_recover(lat, lon) ? read() : null;
    },
    /** for the tests: the whole numbers a point is encoded from */
    plusIntegers(lat: number, lon: number): [number, number] {
      e.g_olc_integers(lat, lon);
      const b = new Float64Array(e.memory.buffer, e.g_box(), 2);
      return [b[0], b[1]];
    },
    /** Load a GeographicLib 16-bit PGM geoid grid (e.g. egm96-15.pgm, 2.08 MB) into WASM memory. */
    geoidLoad(pgm: Uint8Array): boolean {
      const ptr = e.g_geoid_alloc(pgm.byteLength) as number;
      if (!ptr) return false;
      new Uint8Array(e.memory.buffer, ptr, pgm.byteLength).set(pgm);
      return e.g_geoid_load(pgm.byteLength) === 1;
    },
    /** Free the loaded geoid grid buffer from WASM memory (call on tab leave). */
    geoidFree(): void { e.g_geoid_free(); },
    /** Whether a geoid grid is currently loaded. */
    geoidLoaded(): boolean { return e.g_geoid_loaded() === 1; },
    /** Geoid undulation N in metres at (lat, lon) using GeographicLib's 12-point bicubic (default) or bilinear stencil.
     *  Orthometric height above mean sea level: H_MSL = h_WGS84 - N. Returns null if no grid loaded or coords invalid. */
    geoidHeight(lat: number, lon: number, cubic = true): number | null {
      if (e.g_geoid_height(lat, lon, cubic ? 1 : 0) !== 1) return null;
      const v = new Float64Array(e.memory.buffer, e.g_out(), 1)[0];
      return Number.isFinite(v) ? v : null;
    },
  };
  /** the string buffer of codes.c: at most 95 bytes and a NUL */
  function put(s: string) {
    const b = new TextEncoder().encode(s.slice(0, 95));
    const at = e.g_str() as number, m = new Uint8Array(e.memory.buffer, at, 96);
    m.set(b.subarray(0, 95)); m[Math.min(b.length, 95)] = 0;
  }
  function read(): string {
    const at = e.g_str() as number, m = new Uint8Array(e.memory.buffer, at, 96);
    let n = 0; while (n < 95 && m[n]) n++;
    return new TextDecoder().decode(m.subarray(0, n));
  }
  return api;
}
export interface Box { south: number; north: number; west: number; east: number }
export interface DigipinCell extends Box {
  /** the centre, as India Post's decoder gives it */ lat: number; lon: number;
  /** the cell after 1, 2 … 10 characters */ levels: Box[];
}
export type Geo = ReturnType<typeof bindGeo>;

export const geo = lazyEngine('geo', () => instantiateWasi(wasmUrl).then((x) => bindGeo(x.exports)));
