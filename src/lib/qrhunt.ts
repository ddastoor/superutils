// QR Treasure Hunt (potentials #142) — pure helpers (no DOM, no wasm): the hunt model, and the payload each clue card
// encodes. Each card is a QR of an app URL whose #fragment carries that card's payload (so a phone's own camera opens
// the app straight on the clue; the fragment never reaches a server). The QR drawing is zxing-wasm's (qrdraw.ts), the
// reading zxing-wasm's too; this file only builds and reads the payloads. Not secret — it is a party game (the payload
// is base64, easily decoded); the point is the camera shows the clue nicely and players follow them in order.

export interface Stop { place: string; clue: string } // place = where to hide this card (the organiser's note); clue = the riddle that leads players here
export interface Hunt { title: string; id: string; finish: string; stops: Stop[] }

/** Payload a clue card encodes: title, hunt id, this card's number k (1..n), the total n, the text to show, and
 *  whether this is the last card (the finish). Short keys keep the QR small. */
export interface Payload { t: string; h: string; k: number; n: number; x: string; d: boolean }

export const DEFAULT_FINISH = '🎉 You found the treasure! Well done!';

/** A short random hunt id (so a scanner can tell one hunt's cards from another's). */
export function newId(): string {
  const b = new Uint8Array(6);
  (globalThis.crypto || (globalThis as any).msCrypto).getRandomValues(b);
  return Array.from(b, (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 8);
}

export const cardCount = (h: Hunt): number => h.stops.length;
/** The clue handed to players to start (it leads to card 1). */
export const startClue = (h: Hunt): string => h.stops[0]?.clue ?? '';
/** Where to hide card k (1-based): the k-th stop's place. */
export const placeOf = (h: Hunt, k: number): string => h.stops[k - 1]?.place ?? '';
/** What card k reveals when scanned: the clue to card k+1, or the finish message on the last card. */
export function revealOf(h: Hunt, k: number): string {
  const n = h.stops.length;
  if (k < 1 || k > n) return '';
  return k < n ? h.stops[k].clue : (h.finish || DEFAULT_FINISH);
}

/** The payload object for card k (1-based). */
export function payloadOf(h: Hunt, k: number): Payload {
  return { t: h.title || 'Treasure hunt', h: h.id, k, n: h.stops.length, x: revealOf(h, k), d: k === h.stops.length };
}

// --- base64url of UTF-8 JSON (works in the browser and in Node) ---
function toB64url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export const encodePayload = (p: Payload): string => toB64url(JSON.stringify(p));

/** Read a payload back (and validate it); null when it is not a hunt payload. */
export function decodePayload(s: string): Payload | null {
  try {
    const o = JSON.parse(fromB64url(s));
    if (!o || typeof o !== 'object') return null;
    const { t, h, k, n, x, d } = o as Record<string, unknown>;
    if (typeof t !== 'string' || typeof h !== 'string' || typeof x !== 'string') return null;
    if (!Number.isInteger(k) || !Number.isInteger(n) || (k as number) < 1 || (n as number) < 1 || (k as number) > (n as number)) return null;
    return { t, h, k: k as number, n: n as number, x, d: !!d };
  } catch { return null; }
}

/** The card URL a QR encodes: the app's own address with the payload in the #fragment (never sent to a server). */
export function cardUrl(base: string, h: Hunt, k: number): string {
  return `${base}#/qrhunt?p=${encodePayload(payloadOf(h, k))}`;
}

/** Read the `p=` payload string out of a URL or hash (`#/qrhunt?p=…`, `?p=…`, or a whole app URL). Returns null when
 *  there is none. Stops at the next `&`, so other params do not bleed in. */
export function paramOf(s: string): string | null {
  const m = /[?&]p=([^&\s"'<>]+)/.exec(s || '');
  return m ? decodeURIComponent(m[1]) : null;
}

/** Read a scanned QR's text into a payload: it may be a whole card URL, or (rarely) the bare payload. */
export function readScanned(text: string): Payload | null {
  const p = paramOf(text);
  if (p) return decodePayload(p);
  // a bare base64url payload (no URL around it)
  return /^[A-Za-z0-9\-_]+$/.test(text.trim()) ? decodePayload(text.trim()) : null;
}

// --- the Save / Load details file (the owner's GST-invoice pattern: a JSON file of one's own, nothing stored) ---
export interface HuntFile { app: 'SuperUtils'; kind: 'qr-treasure-hunt'; format: 1; hunt: Hunt }
export const huntFile = (h: Hunt): HuntFile => ({ app: 'SuperUtils', kind: 'qr-treasure-hunt', format: 1, hunt: h });

/** Read a saved hunt file; throws a worded error for anything that is not one. */
export function readHuntFile(text: string): Hunt {
  let o: any;
  try { o = JSON.parse(text); } catch { throw new Error('That file is not a saved hunt (not JSON).'); }
  if (!o || o.app !== 'SuperUtils' || o.kind !== 'qr-treasure-hunt') throw new Error('That file is not a SuperUtils treasure hunt.');
  if (o.format !== 1) throw new Error('That hunt was saved by a newer version.');
  const h = o.hunt;
  if (!h || typeof h !== 'object' || !Array.isArray(h.stops)) throw new Error('That hunt file is damaged.');
  const stops: Stop[] = h.stops.slice(0, 200).map((s: any) => ({ place: String(s?.place ?? '').slice(0, 500), clue: String(s?.clue ?? '').slice(0, 500) }));
  return { title: String(h.title ?? '').slice(0, 200), id: typeof h.id === 'string' && h.id ? h.id : newId(), finish: String(h.finish ?? DEFAULT_FINISH).slice(0, 500), stops };
}
