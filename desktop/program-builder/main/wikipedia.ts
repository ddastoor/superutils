// Clean Wikipedia & Wikimedia Commons research client for Program Notes & Colorful Display Cards.
// Fetches composer biographies & public-domain portraits with zero API keys, saving portraits directly
// into the self-contained project folder (_program_data/notes_images/ or _program_data/card_images/).
import { join } from 'node:path';
import { safeFileStem } from '../../../src/lib/program';
import type { WikiSearchResult } from '../../../src/lib/program-desktop';
import { downloadFile, fetchJson } from './downloader';
import { DATA_DIR, ensureProgramScaffold } from './projects';

const WIKI_API = 'https://en.wikipedia.org/w/api.php';

export function parseWikiQueryResponse(raw: any): WikiSearchResult[] {
  const pagesObj = raw?.query?.pages;
  if (!pagesObj || typeof pagesObj !== 'object') return [];
  const pages = Object.values(pagesObj) as any[];
  pages.sort((a, b) => (a.index ?? 999) - (b.index ?? 999));

  const out: WikiSearchResult[] = [];
  for (const p of pages) {
    if (!p?.title) continue;
    const extract = String(p.extract || '').trim();
    if (!extract && !p.thumbnail?.source) continue;
    out.push({
      title: String(p.title),
      description: String(p.description || ''),
      extract: extract.slice(0, 1400),
      thumbnailUrl: p.thumbnail?.source ? String(p.thumbnail.source) : undefined,
      fullImageUrl: p.original?.source ? String(p.original.source) : (p.thumbnail?.source ? String(p.thumbnail.source) : undefined),
      pageUrl: String(p.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(String(p.title).replace(/ /g, '_'))}`),
    });
  }
  return out;
}

export async function searchWikipedia(query: string, signal?: AbortSignal): Promise<WikiSearchResult[]> {
  const q = String(query || '').trim();
  if (!q) return [];
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrsearch: q,
    gsrlimit: '6',
    prop: 'extracts|pageimages|description|info',
    exintro: '1',
    explaintext: '1',
    exsentences: '5',
    piprop: 'thumbnail|original',
    pithumbsize: '420',
    inprop: 'url',
  });
  const data = await fetchJson(`${WIKI_API}?${params.toString()}`, {}, signal);
  return parseWikiQueryResponse(data);
}

export async function downloadWikiImageToProject(
  dir: string,
  bucket: 'card_images' | 'notes_images',
  imageUrl: string,
  suggestedStem: string,
  signal?: AbortSignal,
): Promise<{ relFile: string; absPath: string }> {
  ensureProgramScaffold(dir);
  const url = new URL(imageUrl);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS image URLs are supported.');
  }
  const lowerPath = url.pathname.toLowerCase();
  const ext = lowerPath.endsWith('.png') ? 'png' : lowerPath.endsWith('.webp') ? 'webp' : 'jpg';
  const relFile = `${safeFileStem(suggestedStem, 'portrait', 32)}_${Date.now().toString(36)}.${ext}`;
  const absPath = join(dir, DATA_DIR, bucket, relFile);
  await downloadFile({ url: imageUrl, destPath: absPath, signal });
  return { relFile, absPath };
}
