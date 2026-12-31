// Security validators, constant-time comparisons, magic-byte image inspection,
// and strict card HTML sanitization for the Concert Relay server.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { PublicConcertCard, RelayCardLayout, RelayCardThemeId } from './types.js';

export const ROOM_ID_RE = /^[a-z0-9][a-z0-9_-]{3,47}$/;
export const ASSET_HASH_RE = /^[a-f0-9]{16,64}$/;
export const MAX_ASSET_BYTES = 300 * 1024; // 300 KB per compressed card image
export const MAX_ROOM_ASSETS_BYTES = 12 * 1024 * 1024; // 12 MB total per concert room

const VALID_THEMES = new Set<RelayCardThemeId>(['navy', 'burgundy', 'cream', 'emerald', 'amber', 'plum']);
const VALID_LAYOUTS = new Set<RelayCardLayout>(['photo-left', 'photo-right', 'top-banner', 'story-only']);
const ALLOWED_HTML_TAGS = new Set(['p', 'br', 'b', 'strong', 'i', 'em', 'ul', 'ol', 'li', 'blockquote']);

/** Constant-time equality using fixed-length SHA-256 digests so length differences never leak timing. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

export function normalizeGuestCode(raw: string): string {
  return String(raw || '').trim().toUpperCase().replace(/[\s-]+/g, '').slice(0, 16);
}

export function normalizeOperatorPin(raw: string): string {
  return String(raw || '').trim().replace(/[\s-]+/g, '').slice(0, 12);
}

export function clampMaxAudience(n: unknown, fallback = 50): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return fallback;
  return Math.max(5, Math.min(200, v));
}

export function clipStr(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, maxLen);
}

export interface ValidatedImage {
  ok: true;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
}

/**
 * Inspects exact binary magic headers to allow ONLY real JPEG, PNG, or WebP images.
 * Rejects SVG, HTML, scripts, XML, GIFs, executables, or oversized uploads.
 */
export function validateImageBytes(buf: Buffer): ValidatedImage | { ok: false; error: string } {
  if (!Buffer.isBuffer(buf) || buf.length < 12) {
    return { ok: false, error: 'Image is empty or too small.' };
  }
  if (buf.length > MAX_ASSET_BYTES) {
    return { ok: false, error: `Image exceeds ${Math.round(MAX_ASSET_BYTES / 1024)} KB compressed limit.` };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ok: true, mime: 'image/jpeg', ext: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { ok: true, mime: 'image/png', ext: 'png' };
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ok: true, mime: 'image/webp', ext: 'webp' };
  }
  return { ok: false, error: 'Unsupported image format — only JPEG, PNG, and WebP are accepted.' };
}

/**
 * Strictly sanitizes Concert Card body HTML to a tiny safe inline subset with ZERO attributes
 * and ZERO media/script/iframe tags (enforced server-side before broadcasting to audience phones).
 */
export function sanitizeCardBodyHtml(raw: unknown): string {
  let s = typeof raw === 'string' ? raw.slice(0, 8000) : '';
  // Drop entire dangerous blocks including inner text
  s = s.replace(/<(script|style|iframe|object|embed|video|audio|svg|math|form|template|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  // Drop HTML comments
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  // Rewrite remaining tags strictly against the safe allowlist with ZERO attributes
  s = s.replace(/<\s*(\/?)\s*([a-z0-9-]+)(?:\s[^>]*)?>/gi, (_m, slash: string, rawTag: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_HTML_TAGS.has(tag)) return '';
    if (tag === 'br') return slash ? '' : '<br>';
    return slash ? `</${tag}>` : `<${tag}>`;
  });
  return s.trim();
}

export function sanitizePublicCard(raw: any): PublicConcertCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const theme: RelayCardThemeId = VALID_THEMES.has(raw.theme) ? raw.theme : 'navy';
  const layout: RelayCardLayout = VALID_LAYOUTS.has(raw.layout) ? raw.layout : 'photo-left';
  const headline = clipStr(raw.headline, 160);
  const bodyHtml = sanitizeCardBodyHtml(raw.bodyHtml);
  const imageAssetHash = typeof raw.imageAssetHash === 'string' && ASSET_HASH_RE.test(raw.imageAssetHash)
    ? raw.imageAssetHash
    : undefined;
  const imageCaption = clipStr(raw.imageCaption, 160) || undefined;
  const slideTotal = Math.max(1, Math.min(50, Math.round(Number(raw.slideTotal) || 1)));
  const slideIndex = Math.max(0, Math.min(slideTotal - 1, Math.round(Number(raw.slideIndex) || 0)));
  return {
    theme,
    layout,
    headline,
    bodyHtml,
    ...(imageAssetHash ? { imageAssetHash } : {}),
    ...(imageCaption ? { imageCaption } : {}),
    slideIndex,
    slideTotal,
    ...(raw.isSideCard ? { isSideCard: true } : {}),
  };
}

export function escHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
