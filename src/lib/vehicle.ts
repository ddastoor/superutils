// Vehicle Number → RTO (potentials #127): the plate text cleaned, and which OCR line looks like a registration. The
// reading itself — the state of the RTO code, the office, the series and the number; the Bharat series; a Delhi class
// letter; the old codes — is devcore-ids.wasm's (wasm/devcore/src/ids.rs, vehicle()). No DOM here.

/** The alphanumerics only, uppercased — what the engine reads a plate as. */
export const alnum = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

// a full registration (LL DD [SSS] NNNN) or the Bharat series (DD BH NNNN LL), on the alnum form
const PLATE = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$/;
const BH = /^\d{2}BH\d{4}[A-Z]{1,2}$/;

/**
 * Uppercase; keep A–Z, 0–9 and single spaces; a leading country code (the blue "IND" strip of an HSRP plate) dropped.
 * Kept readable (spaces between the groups) for the editable box; the engine ignores the spaces.
 */
export function cleanPlate(s: string): string {
  let t = s.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  t = t.replace(/^IND\b\s*/, ''); // the "IND" on a High-Security Registration Plate
  return t.replace(/\s+/g, ' ').trim();
}

/** Does this look like a vehicle registration (its shape only — not whether the state code is real)? */
export function looksLikePlate(s: string): boolean {
  const a = alnum(s);
  return a.length >= 5 && a.length <= 11 && (PLATE.test(a) || BH.test(a));
}

/** A rough score so the best OCR line wins: a full plate highest, the Bharat series highest, a plate-like start lower. */
export function plateScore(s: string): number {
  const a = alnum(s);
  if (a.length < 4 || a.length > 12) return 0;
  if (BH.test(a)) return 100;
  if (PLATE.test(a)) return 90;
  if (/^[A-Z]{2}\d{1,2}/.test(a)) return 40 + Math.min(a.length, 11); // starts like a plate (an OCR slip inside it)
  return 0;
}

/**
 * From the OCR lines, the cleaned candidate plate strings to feed the engine, best first: whole plate-looking lines,
 * and the join of a stacked plate ("MH 12" over "DE 3456") where the top line is exactly the state and RTO code.
 */
export function candidates(lines: string[]): string[] {
  const cleaned = lines.map(cleanPlate);
  const out: string[] = [];
  for (let i = 0; i < cleaned.length - 1; i++) {
    if (/^[A-Z]{2}\d{1,2}$/.test(alnum(cleaned[i])) && cleaned[i + 1]) {
      const j = `${cleaned[i]} ${cleaned[i + 1]}`;
      if (looksLikePlate(j)) out.push(j);
    }
  }
  const singles = cleaned
    .filter(Boolean)
    .map((t) => [t, plateScore(t)] as const)
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t);
  out.push(...singles);
  return [...new Set(out)];
}
