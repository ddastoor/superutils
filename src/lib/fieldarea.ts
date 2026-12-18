// Field Area by Walking (potentials #160): walk the boundary of a field, plot or piece of land with the phone's GPS;
// each corner is a marked point, and the enclosed area and the perimeter are the geodesic polygon's — geo.wasm's
// g_poly_* (GeographicLib's area on the WGS-84 ellipsoid, the right method for land). Pure TS: the area is injected so
// the unit suite can run geo.wasm (or an independent reference) directly; the units, the rough GPS uncertainty and the
// wording are plain arithmetic (§7).

export interface Corner { id: number; lat: number; lon: number; acc: number; t: number }
export interface FieldResult {
  /** corners marked */ n: number;
  /** the enclosed area, square metres (0 with fewer than three corners) */ area: number;
  /** the boundary length, metres (the closed ring once there are three corners; else 0) */ perimeter: number;
}
export type AreaFn = (points: [number, number][]) => { area: number; perimeter: number };

/** The field from its corners in the order walked, the area from geo.wasm (injected as `areaFn`). */
export function fieldResult(corners: Corner[], areaFn: AreaFn): FieldResult {
  const n = corners.length;
  if (n < 3) return { n, area: 0, perimeter: 0 };
  const { area, perimeter } = areaFn(corners.map((c) => [c.lat, c.lon] as [number, number]));
  return { n, area, perimeter };
}

/** A rough give-or-take on the area from the GPS wobble: a boundary measured to ±acc metres can bow in or out by about
 *  that much, so the area is uncertain by roughly perimeter × acc / 2 (square metres). It is only a guide — said so. */
export function areaUncertainty(perimeter: number, acc: number): number {
  return perimeter > 0 && acc > 0 ? (perimeter * acc) / 2 : 0;
}

// Area units — the same factors (square metres per unit) the Unit Converter uses, so the two agree. India-first.
export interface AreaUnit { id: string; label: string; m2: number }
export const AREA_UNITS: AreaUnit[] = [
  { id: 'acre', label: 'Acres', m2: 4046.8564224 },
  { id: 'hectare', label: 'Hectares', m2: 1e4 },
  { id: 'm2', label: 'Square metres', m2: 1 },
  { id: 'ft2', label: 'Square feet', m2: 0.09290304 },
  { id: 'guntha', label: 'Guntha', m2: 101.17141056 },
  { id: 'cent', label: 'Cent', m2: 40.468564224 },
  { id: 'ground', label: 'Ground', m2: 222.967296 },
  { id: 'bigha', label: 'Bigha (UP)', m2: 2508.38208 },
  { id: 'gaj', label: 'Gaj (sq yd)', m2: 0.83612736 },
];
export function areaUnit(id: string): AreaUnit { return AREA_UNITS.find((u) => u.id === id) ?? AREA_UNITS[0]; }

/** A number rounded to `figs` significant figures for display (never scientific; thousands grouped). Rounding a
 *  GPS-measured area to a few figures keeps it from reading more precise than the phone's fix really is. */
function sig(x: number, figs = 4): string {
  if (!isFinite(x) || x === 0) return '0';
  const mag = Math.floor(Math.log10(Math.abs(x)));
  if (mag >= figs) { // round the integer part to `figs` figures (119,617.57 → 119,600)
    const p = Math.pow(10, mag - figs + 1);
    return (Math.round(x / p) * p).toLocaleString('en-US', { maximumFractionDigits: 0 });
  }
  return x.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: Math.min(figs - 1 - mag, 6) });
}

/** The area in a given unit, e.g. "2.471 acres", "1.000 hectares", "10,000 sq m". */
export function fmtArea(m2: number, unitId: string): string {
  const u = areaUnit(unitId);
  return `${sig(m2 / u.m2)} ${u.label.toLowerCase()}`;
}

/** The boundary length: metres under a kilometre, else kilometres. */
export function fmtPerimeter(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 })} km`;
}

export function fmtAcc(acc: number): string {
  return acc >= 1000 ? `±${(acc / 1000).toFixed(1)} km` : `±${Math.round(acc)} m`;
}
