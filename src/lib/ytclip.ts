// YouTube Clip's reading of links and times, and its writing of times (no DOM: unit-tested in tests/unit/ytclip.test.mjs).
/** "1h2m3s", "62", "62s", "1:02", "01:02:03.5" → seconds (NaN if unreadable). */
export function parseTime(t: string): number {
  t = String(t || '').trim().toLowerCase();
  if (!t) return NaN;
  if (/^\d+(\.\d+)?$/.test(t)) return +t;
  if (/^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(t)) { // minutes and seconds below 60 (1:60 was read as 2:00)
    const p = t.split(':').map(Number);
    return p.slice(1).every((x) => x < 60) ? p.reduce((a, x) => a * 60 + x, 0) : NaN;
  }
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(t);
  return m && (m[1] || m[2] || m[3]) ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : NaN;
}
/** Video id and ?t= / &t= / #t= / start= time from any common YouTube link. */
export function parseYouTube(url: string): { id: string; t: number } | null {
  const l = parseLink(url);
  return l?.kind === 'video' ? { id: l.id, t: l.t } : null;
}

/** What a YouTube link points at: a video (its id, the time in it, the playlist it was opened from), a playlist, or a
 *  channel (its path — "@handle", "channel/UC…", "c/Name", "user/Name" — and the tab the link opened: videos, shorts,
 *  streams …). A bare "@handle" is a channel. Anything else: null. */
export type Link =
  | { kind: 'video'; id: string; t: number; list: string }
  | { kind: 'playlist'; list: string; music: boolean }
  | { kind: 'channel'; path: string; name: string; tab: string };
const LIST = /^[\w-]{2,64}$/;
const HANDLE = /^@[\p{L}\p{N}._·-]{3,30}$/u;
export function parseLink(text: string): Link | null {
  const s = String(text || '').trim();
  if (!s) return null;
  if (s.startsWith('@')) return /^@[^\s/?#]+(?:\/[^\s?#]*)?$/.test(s) ? parseLink(`https://www.youtube.com/${s}`) : null;   // "@name", "@name/shorts"
  let u: URL;
  try { u = new URL(s.replace(/^(?!https?:)/i, 'https://')); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const music = host === 'music.youtube.com';
  const list = u.searchParams.get('list') || '';
  const time = () => { const t = u.searchParams.get('t') ?? u.searchParams.get('start') ?? (/[#&]t=([^&]+)/.exec(u.hash)?.[1] ?? ''); return t ? parseTime(t) : NaN; };
  const video = (id: string): Link | null => (/^[\w-]{11}$/.test(id) ? { kind: 'video', id, t: time(), list: LIST.test(list) ? list : '' } : null);
  if (host === 'youtu.be') return video(u.pathname.slice(1).split('/')[0]);
  if (!/^(youtube\.com|music\.youtube\.com|youtube-nocookie\.com)$/.test(host)) return null;
  const v = u.searchParams.get('v');
  if (v != null) return video(v);
  const p = u.pathname.replace(/\/+$/, '');
  const m = /^\/(?:shorts|live|embed|v)\/([^/?#]+)/.exec(p);
  if (m) return video(m[1]);
  if (p === '/playlist') return LIST.test(list) ? { kind: 'playlist', list, music } : null;
  const parts = p.split('/').filter(Boolean).map(safeDecode);
  if (!parts.length) return null;
  const TABS = /^(videos|shorts|streams|featured|playlists|podcasts|releases)$/;
  if (HANDLE.test(parts[0])) return { kind: 'channel', path: parts[0], name: parts[0], tab: TABS.test(parts[1] || '') ? parts[1] : '' };
  if (parts[0] === 'channel' && /^UC[\w-]{22}$/.test(parts[1] || '')) return { kind: 'channel', path: `channel/${parts[1]}`, name: parts[1], tab: TABS.test(parts[2] || '') ? parts[2] : '' };
  if ((parts[0] === 'c' || parts[0] === 'user') && /^[\p{L}\p{N}._-]{1,100}$/u.test(parts[1] || '')) return { kind: 'channel', path: `${parts[0]}/${parts[1]}`, name: parts[1], tab: TABS.test(parts[2] || '') ? parts[2] : '' };
  return null;
}
function safeDecode(s: string) { try { return decodeURIComponent(s); } catch { return s; } }
/** 62.5 → "1:02.5"; rounded to hundredths first (59.996 came out "0:60") */
export const hms = (s0: number) => { const s = Math.round(s0 * 100) / 100, H = Math.floor(s / 3600), M = Math.floor((s % 3600) / 60), S = +(s - H * 3600 - M * 60).toFixed(2); return `${H ? `${H}:` : ''}${H ? String(M).padStart(2, '0') : M}:${S < 10 ? '0' : ''}${S}`; };
