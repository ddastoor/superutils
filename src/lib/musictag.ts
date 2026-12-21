// Music Tag Editor core (potentials #19 — Media, PC + mobile).
// Powered by TagLib 2.3.2 compiled to WebAssembly (`taglib-wasm`, MIT wrapper + LGPL-2.1/MPL-1.1 TagLib C++)
// for lossless reading & writing across MP3, FLAC, M4A/MP4/AAC, OGG Vorbis, Opus, WAV, AIFF, ASF/WMA,
// Matroska/MKA, WavPack, APE, Musepack, TrueAudio, OggFLAC, Speex, and DSF — zero audio re-encoding.
// Supplement beside TagLib WASM (Standing Rule #1):
//  - RFC 7845 Opus `METADATA_BLOCK_PICTURE` FLAC-picture block encoder & Ogg-packet reader so Opus cover art
//    round-trips cleanly in both this editor and external players (`ffprobe`, VLC, Android, foobar2000).
//  - Cover-art magic & dimension sniffer, batch album helper, safe filename formatter, and ZIP batch packager.
import type { TagLib } from 'taglib-wasm';
import { zipSync, type Zippable } from 'fflate';

export interface CoverArt {
  mime: 'image/jpeg' | 'image/png';
  bytes: Uint8Array;
  width: number;
  height: number;
}

export interface MusicTags {
  title: string;
  artist: string;
  albumArtist: string;
  album: string;
  year: string;
  track: string; // e.g. "3" or "3/12"
  disc: string;  // e.g. "1" or "1/2"
  genre: string;
  composer: string;
  comment: string;
  lyrics: string;
  cover: CoverArt | null;
}

export interface AudioTechInfo {
  format: string;
  codec: string;
  container: string;
  durationMs: number;
  bitrate: number;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  isLossless: boolean;
  bitrateMode?: string;
  supportsCoverArt: boolean;
}

export interface TrackMetadata {
  tech: AudioTechInfo;
  tags: MusicTags;
}

export interface BatchAlbumPatch {
  album?: string;
  albumArtist?: string;
  artist?: string;
  year?: string;
  genre?: string;
  composer?: string;
  cover?: CoverArt | null;
  applyCover?: boolean;
  autoNumberTracks?: boolean;
  disc?: string;
}

export const SUPPORTED_AUDIO_ACCEPT =
  '.mp3,.flac,.m4a,.m4b,.mp4,.ogg,.oga,.opus,.wav,.aiff,.aif,.wma,.mka,.wv,.ape,.mpc,.tta,.spx,.dsf,audio/*';

export const COMMON_GENRES = [
  'Pop', 'Rock', 'Classical', 'Hip-Hop', 'Electronic', 'Jazz', 'Soundtrack',
  'Bollywood', 'Carnatic', 'Hindustani Classical', 'Indie', 'Folk', 'Ambient',
  'Metal', 'R&B', 'Blues', 'Country', 'Podcast', 'Audiobook', 'Acoustic', 'Lo-Fi',
];

export function emptyTags(): MusicTags {
  return {
    title: '', artist: '', albumArtist: '', album: '', year: '',
    track: '', disc: '', genre: '', composer: '', comment: '', lyrics: '', cover: null,
  };
}

export function cloneTags(t: MusicTags): MusicTags {
  return {
    ...t,
    cover: t.cover ? { ...t.cover, bytes: new Uint8Array(t.cover.bytes) } : null,
  };
}

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder('utf-8', { fatal: false });
const EPOCH_ZIP_DATE = new Date(Date.UTC(1980, 0, 1, 0, 0, 0));

const ascii = (b: Uint8Array, o: number, l: number): string => {
  if (o < 0 || o + l > b.length) return '';
  let s = '';
  for (let i = 0; i < l; i++) s += String.fromCharCode(b[o + i]);
  return s;
};
const u16be = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const setU32le = (b: Uint8Array, o: number, v: number) => {
  b[o] = v & 0xff; b[o + 1] = (v >>> 8) & 0xff; b[o + 2] = (v >>> 16) & 0xff; b[o + 3] = (v >>> 24) & 0xff;
};

// RFC 3533 Ogg CRC-32 lookup table (polynomial 0x04c11db7, direct unreflected, init 0, no final XOR)
const OGG_CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
    t[i] = r >>> 0;
  }
  return t;
})();

function oggCrc32(page: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < page.length; i++) {
    crc = ((crc << 8) ^ OGG_CRC_TABLE[((crc >>> 24) ^ page[i]) & 0xff]) >>> 0;
  }
  return crc >>> 0;
}

function buildOggPagesForPacket(pkt: Uint8Array, serial: number, startSeq: number): { pages: Uint8Array[]; nextSeq: number } {
  const segs: number[] = [];
  for (let off = 0; off < pkt.length; off += 255) {
    segs.push(Math.min(255, pkt.length - off));
  }
  if (pkt.length === 0 || pkt.length % 255 === 0) segs.push(0);

  const pages: Uint8Array[] = [];
  let segIdx = 0;
  let dataOff = 0;
  let seq = startSeq;
  while (segIdx < segs.length) {
    const chunkSegs = segs.slice(segIdx, segIdx + 255);
    const isFirst = segIdx === 0;
    const isLast = segIdx + chunkSegs.length >= segs.length;
    let bodyLen = 0;
    for (const s of chunkSegs) bodyLen += s;

    const page = new Uint8Array(27 + chunkSegs.length + bodyLen);
    page[0] = 0x4f; page[1] = 0x67; page[2] = 0x67; page[3] = 0x53; // "OggS"
    page[4] = 0; // version
    page[5] = isFirst ? 0 : 1; // continuation flag
    // granule_position: 0 on final OpusTags header page, -1 (0xFF..FF) on continued pages
    if (!isLast) page.fill(0xff, 6, 14);
    setU32le(page, 14, serial);
    setU32le(page, 18, seq++);
    // CRC bytes 22..25 left 0 during computation
    page[26] = chunkSegs.length;
    for (let i = 0; i < chunkSegs.length; i++) page[27 + i] = chunkSegs[i];
    page.set(pkt.subarray(dataOff, dataOff + bodyLen), 27 + chunkSegs.length);
    setU32le(page, 22, oggCrc32(page));
    pages.push(page);
    segIdx += chunkSegs.length;
    dataOff += bodyLen;
  }
  return { pages, nextSeq: seq };
}

/** Remove all `METADATA_BLOCK_PICTURE` comments from an Ogg Opus bitstream, updating Ogg page sequence & CRCs. */
export function stripOpusCoverFromOgg(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 40 || ascii(bytes, 0, 4) !== 'OggS') return bytes;
  const pageBounds: Array<{ start: number; end: number; lacing: Uint8Array; bodyOff: number; serial: number }> = [];
  let off = 0;
  while (off + 27 <= bytes.length && ascii(bytes, off, 4) === 'OggS') {
    const segCount = bytes[off + 26];
    if (off + 27 + segCount > bytes.length) return bytes;
    const lacing = bytes.subarray(off + 27, off + 27 + segCount);
    let bodyLen = 0;
    for (let i = 0; i < segCount; i++) bodyLen += lacing[i];
    const bodyOff = off + 27 + segCount;
    if (bodyOff + bodyLen > bytes.length) return bytes;
    pageBounds.push({ start: off, end: bodyOff + bodyLen, lacing, bodyOff, serial: u32le(bytes, off + 14) });
    off = bodyOff + bodyLen;
  }
  if (pageBounds.length < 2) return bytes;

  // Reassemble packet 1 (OpusTags) across pages 1..endPageIdx
  const pktParts: Uint8Array[] = [];
  let endPageIdx = -1;
  for (let pi = 1; pi < pageBounds.length; pi++) {
    const pb = pageBounds[pi];
    let p = pb.bodyOff;
    for (let i = 0; i < pb.lacing.length; i++) {
      const seg = pb.lacing[i];
      pktParts.push(bytes.subarray(p, p + seg));
      p += seg;
      if (seg < 255) {
        endPageIdx = pi;
        break;
      }
    }
    if (endPageIdx !== -1) break;
  }
  if (endPageIdx === -1) return bytes;
  const pktLen = pktParts.reduce((s, x) => s + x.length, 0);
  const pkt = new Uint8Array(pktLen);
  let k = 0;
  for (const part of pktParts) { pkt.set(part, k); k += part.length; }
  if (pkt.length < 16 || ascii(pkt, 0, 8) !== 'OpusTags') return bytes;

  // Rebuild OpusTags packet omitting METADATA_BLOCK_PICTURE entries
  let p = 8;
  const vendorLen = u32le(pkt, p);
  const vendorBytes = pkt.subarray(p + 4, p + 4 + vendorLen);
  p += 4 + vendorLen;
  if (p + 4 > pkt.length) return bytes;
  const count = u32le(pkt, p); p += 4;
  const kept: Uint8Array[] = [];
  let removed = false;
  for (let i = 0; i < count && p + 4 <= pkt.length; i++) {
    const len = u32le(pkt, p); p += 4;
    if (p + len > pkt.length) break;
    const raw = pkt.subarray(p, p + len);
    p += len;
    const str = utf8Dec.decode(raw);
    const eq = str.indexOf('=');
    if (eq > 0 && str.slice(0, eq).toUpperCase() === 'METADATA_BLOCK_PICTURE') {
      removed = true;
    } else {
      kept.push(raw);
    }
  }
  if (!removed) return bytes;

  const newPktLen = 8 + 4 + vendorBytes.length + 4 + kept.reduce((s, c) => s + 4 + c.length, 0);
  const newPkt = new Uint8Array(newPktLen);
  newPkt.set(utf8Enc.encode('OpusTags'), 0);
  setU32le(newPkt, 8, vendorBytes.length);
  newPkt.set(vendorBytes, 12);
  let w = 12 + vendorBytes.length;
  setU32le(newPkt, w, kept.length); w += 4;
  for (const c of kept) { setU32le(newPkt, w, c.length); w += 4; newPkt.set(c, w); w += c.length; }

  const outPages: Uint8Array[] = [bytes.slice(pageBounds[0].start, pageBounds[0].end)];
  const built = buildOggPagesForPacket(newPkt, pageBounds[0].serial, 1);
  outPages.push(...built.pages);
  let seq = built.nextSeq;
  for (let pi = endPageIdx + 1; pi < pageBounds.length; pi++) {
    const pageCopy = bytes.slice(pageBounds[pi].start, pageBounds[pi].end);
    setU32le(pageCopy, 18, seq++);
    setU32le(pageCopy, 22, 0);
    setU32le(pageCopy, 22, oggCrc32(pageCopy));
    outPages.push(pageCopy);
  }
  const totalOut = outPages.reduce((s, x) => s + x.length, 0);
  const res = new Uint8Array(totalOut);
  let o = 0;
  for (const pg of outPages) { res.set(pg, o); o += pg.length; }
  return res;
}

/** Detect JPEG or PNG MIME & pixel dimensions from raw image bytes. */
export function sniffCoverImage(bytes: Uint8Array): { mime: 'image/jpeg' | 'image/png'; width: number; height: number } | null {
  if (bytes.length >= 24 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') {
    return { mime: 'image/png', width: u32be(bytes, 16), height: u32be(bytes, 20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let o = 2;
    while (o + 4 < bytes.length) {
      if (bytes[o] !== 0xff) break;
      const m = bytes[o + 1];
      if (m === 0xd9 || m === 0xda) break;
      const len = u16be(bytes, o + 2);
      if (len < 2 || o + 2 + len > bytes.length) break;
      if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) {
        if (o + 9 <= bytes.length) {
          return { mime: 'image/jpeg', height: u16be(bytes, o + 5), width: u16be(bytes, o + 7) };
        }
      }
      o += 2 + len;
    }
    return { mime: 'image/jpeg', width: 0, height: 0 };
  }
  return null;
}

/** Build a standard FLAC METADATA_BLOCK_PICTURE payload (used in RFC 7845 Opus cover art). */
export function buildFlacPictureBlock(cover: CoverArt): Uint8Array {
  const mime = utf8Enc.encode(cover.mime);
  const out = new Uint8Array(32 + mime.length + cover.bytes.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 3); // Picture type 3 = Cover (front)
  dv.setUint32(4, mime.length);
  out.set(mime, 8);
  let p = 8 + mime.length;
  dv.setUint32(p, 0); p += 4; // description length = 0
  dv.setUint32(p, cover.width || 0); p += 4;
  dv.setUint32(p, cover.height || 0); p += 4;
  dv.setUint32(p, 24); p += 4; // color depth
  dv.setUint32(p, 0); p += 4;  // indexed colors
  dv.setUint32(p, cover.bytes.length); p += 4;
  out.set(cover.bytes, p);
  return out;
}

/** Parse a FLAC METADATA_BLOCK_PICTURE binary payload into a CoverArt object. */
export function parseFlacPictureBlock(block: Uint8Array): CoverArt | null {
  if (block.length < 32) return null;
  let p = 4; // skip picture type
  const mimeLen = u32be(block, p); p += 4;
  if (p + mimeLen + 4 > block.length) return null;
  const rawMime = ascii(block, p, mimeLen).toLowerCase(); p += mimeLen;
  const descLen = u32be(block, p); p += 4 + descLen;
  if (p + 20 > block.length) return null;
  const width = u32be(block, p);
  const height = u32be(block, p + 4);
  p += 16; // width, height, depth, colors
  const dataLen = u32be(block, p); p += 4;
  if (dataLen === 0 || p + dataLen > block.length) return null;
  const imgBytes = block.slice(p, p + dataLen);
  const sniff = sniffCoverImage(imgBytes);
  const mime: 'image/jpeg' | 'image/png' = sniff?.mime ?? (rawMime.includes('png') ? 'image/png' : 'image/jpeg');
  return { mime, bytes: imgBytes, width: sniff?.width || width, height: sniff?.height || height };
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 32768;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Extract RFC 7845 OpusTags `METADATA_BLOCK_PICTURE` cover art directly from an Ogg Opus bitstream. */
export function readOpusCoverFromOgg(bytes: Uint8Array): CoverArt | null {
  if (bytes.length < 40 || ascii(bytes, 0, 4) !== 'OggS') return null;
  // Reassemble packet 1 (OpusTags) across Ogg pages starting from page 1
  let off = 0;
  let pageIdx = 0;
  const packetParts: Uint8Array[] = [];
  let inTags = false;

  while (off + 27 <= bytes.length && ascii(bytes, off, 4) === 'OggS') {
    const segCount = bytes[off + 26];
    if (off + 27 + segCount > bytes.length) break;
    const lacing = bytes.subarray(off + 27, off + 27 + segCount);
    let bodyOff = off + 27 + segCount;
    let bodyLen = 0;
    for (let i = 0; i < segCount; i++) bodyLen += lacing[i];
    if (bodyOff + bodyLen > bytes.length) break;

    if (pageIdx >= 1) {
      let p = bodyOff;
      for (let i = 0; i < segCount; i++) {
        const seg = lacing[i];
        const slice = bytes.subarray(p, p + seg);
        p += seg;
        if (!inTags) {
          if (packetParts.length === 0 && seg >= 8 && ascii(slice, 0, 8) === 'OpusTags') {
            inTags = true;
          } else if (packetParts.length === 0) {
            return null;
          }
        }
        if (inTags) packetParts.push(slice);
        if (seg < 255) {
          if (inTags) {
            // Completed OpusTags packet!
            const total = packetParts.reduce((s, x) => s + x.length, 0);
            const pkt = new Uint8Array(total);
            let k = 0;
            for (const part of packetParts) { pkt.set(part, k); k += part.length; }
            return parseOpusTagsPicture(pkt);
          }
        }
      }
    }
    off = bodyOff + bodyLen;
    pageIdx++;
    if (pageIdx > 512) break; // safety cap
  }
  return null;
}

function parseOpusTagsPicture(pkt: Uint8Array): CoverArt | null {
  if (pkt.length < 16 || ascii(pkt, 0, 8) !== 'OpusTags') return null;
  let p = 8;
  const vendorLen = u32le(pkt, p); p += 4 + vendorLen;
  if (p + 4 > pkt.length) return null;
  const count = u32le(pkt, p); p += 4;
  for (let i = 0; i < count && p + 4 <= pkt.length; i++) {
    const len = u32le(pkt, p); p += 4;
    if (p + len > pkt.length) break;
    const comment = utf8Dec.decode(pkt.subarray(p, p + len));
    p += len;
    const eq = comment.indexOf('=');
    if (eq > 0 && comment.slice(0, eq).toUpperCase() === 'METADATA_BLOCK_PICTURE') {
      try {
        const pic = parseFlacPictureBlock(base64ToBytes(comment.slice(eq + 1)));
        if (pic) return pic;
      } catch {
        // Ignore malformed picture entry and check remaining comments
      }
    }
  }
  return null;
}

function firstProp(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] ?? '';
  return typeof v === 'string' ? v : '';
}

function normalizeTrackOrDisc(raw: string, fallbackNum: number): string {
  const s = raw.trim();
  if (s) return s;
  return fallbackNum > 0 ? String(fallbackNum) : '';
}

function parseLeadingPositiveInt(s: string): number {
  const m = /^\s*(\d+)/.exec(s);
  if (!m) return 0;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function formatSupportsCoverArt(fmt: string): boolean {
  const f = fmt.toUpperCase();
  return f !== 'WAV' && f !== 'RIFF';
}

/** Read audio technical info, tags & cover art via TagLib WASM (+ Opus cover supplement). */
export async function readAudioTags(tl: TagLib, bytes: Uint8Array): Promise<TrackMetadata> {
  if (!bytes.length) throw new Error('The audio file is empty (0 bytes).');
  let file;
  try {
    file = await tl.open(bytes);
  } catch (err: any) {
    throw new Error(err?.message || 'Could not open audio file — unsupported or corrupted format.');
  }
  try {
    if (!file.isValid()) throw new Error('Unsupported or corrupted audio file.');
    const fmt = String(file.getFormat() || 'UNKNOWN').toUpperCase();
    const ap: any = file.audioProperties() || {};
    const tag = file.tag();
    const props: Record<string, string[] | undefined> = (file.properties() as any) || {};

    const trackRaw = firstProp(props.trackNumber ?? file.getProperty('TRACKNUMBER'));
    const discRaw = firstProp(props.discNumber ?? file.getProperty('DISCNUMBER'));
    const dateRaw = firstProp(props.date ?? file.getProperty('DATE'));
    const yearStr = dateRaw.trim() || (tag.year > 0 ? String(tag.year) : '');

    let cover: CoverArt | null = null;
    const pics = file.getPictures();
    if (pics && pics.length > 0) {
      const preferred = pics.find((p) => p.type === 'FrontCover') ?? pics[0];
      const picBytes = new Uint8Array(preferred.data);
      const sniff = sniffCoverImage(picBytes);
      if (sniff) {
        cover = { mime: sniff.mime, bytes: picBytes, width: sniff.width, height: sniff.height };
      } else if (picBytes.length > 0) {
        const mime: 'image/jpeg' | 'image/png' = /png/i.test(preferred.mimeType) ? 'image/png' : 'image/jpeg';
        cover = { mime, bytes: picBytes, width: 0, height: 0 };
      }
    } else if (fmt === 'OPUS') {
      cover = readOpusCoverFromOgg(bytes);
    }

    const lyrics =
      firstProp(file.getProperty('LYRICS')) ||
      firstProp(file.getProperty('UNSYNCEDLYRICS')) ||
      firstProp(props.lyrics);

    const tags: MusicTags = {
      title: tag.title || firstProp(props.title),
      artist: tag.artist || firstProp(props.artist),
      albumArtist: firstProp(props.albumArtist ?? file.getProperty('ALBUMARTIST')),
      album: tag.album || firstProp(props.album),
      year: yearStr,
      track: normalizeTrackOrDisc(trackRaw, tag.track),
      disc: discRaw.trim(),
      genre: tag.genre || firstProp(props.genre),
      composer: firstProp(props.composer ?? file.getProperty('COMPOSER')),
      comment: tag.comment || firstProp(props.comment),
      lyrics,
      cover,
    };

    const tech: AudioTechInfo = {
      format: fmt,
      codec: String(ap.codec || fmt),
      container: String(ap.containerFormat || fmt),
      durationMs: Number(ap.durationMs) || Math.round((Number(ap.duration) || 0) * 1000),
      bitrate: Number(ap.bitrate) || 0,
      sampleRate: Number(ap.sampleRate) || 0,
      channels: Number(ap.channels) || 0,
      bitsPerSample: Number(ap.bitsPerSample) || 0,
      isLossless: Boolean(ap.isLossless),
      bitrateMode: ap.bitrateMode ? String(ap.bitrateMode) : undefined,
      supportsCoverArt: formatSupportsCoverArt(fmt),
    };

    return { tech, tags };
  } finally {
    file.dispose();
  }
}

/** Losslessly write updated tags & cover art into the audio container via TagLib WASM. */
export async function writeAudioTags(tl: TagLib, bytes: Uint8Array, tags: MusicTags): Promise<Uint8Array> {
  if (!bytes.length) throw new Error('The audio file is empty (0 bytes).');
  const file = await tl.open(bytes);
  try {
    if (!file.isValid()) throw new Error('Unsupported or corrupted audio file.');
    const fmt = String(file.getFormat() || '').toUpperCase();
    const tag = file.tag();

    tag.setTitle(tags.title.trim());
    tag.setArtist(tags.artist.trim());
    tag.setAlbum(tags.album.trim());
    tag.setGenre(tags.genre.trim());
    tag.setComment(tags.comment.trim());

    const yearTrim = tags.year.trim();
    const yearNum = parseLeadingPositiveInt(yearTrim);
    tag.setYear(yearNum <= 9999 ? yearNum : 0);
    if (yearTrim && /^\d{4}-\d{2}/.test(yearTrim)) {
      file.setProperty('DATE', yearTrim);
    } else if (!yearTrim) {
      file.setProperty('DATE', '');
    }

    const trackTrim = tags.track.trim();
    const trackNum = parseLeadingPositiveInt(trackTrim);
    tag.setTrack(trackNum);
    if (trackTrim.includes('/')) {
      file.setProperty('TRACKNUMBER', trackTrim);
    } else if (!trackTrim) {
      file.setProperty('TRACKNUMBER', '');
    }

    file.setProperty('ALBUMARTIST', tags.albumArtist.trim());
    file.setProperty('COMPOSER', tags.composer.trim());
    file.setProperty('DISCNUMBER', tags.disc.trim());
    file.setProperty('LYRICS', tags.lyrics.replace(/\r\n/g, '\n').trim());

    if (fmt === 'OPUS') {
      if (tags.cover && tags.cover.bytes.length > 0) {
        const block = buildFlacPictureBlock(tags.cover);
        file.setProperty('METADATA_BLOCK_PICTURE', bytesToBase64(block));
      } else {
        file.removePictures();
      }
    } else if (formatSupportsCoverArt(fmt)) {
      if (tags.cover && tags.cover.bytes.length > 0) {
        file.setPictures([{
          mimeType: tags.cover.mime,
          data: tags.cover.bytes,
          type: 'FrontCover',
          description: 'Cover',
        }]);
      } else {
        file.removePictures();
      }
    }

    if (!file.save()) throw new Error('TagLib could not save the updated metadata to this file.');
    const saved = new Uint8Array(file.getFileBuffer());
    if (fmt === 'OPUS' && (!tags.cover || tags.cover.bytes.length === 0)) {
      return stripOpusCoverFromOgg(saved);
    }
    return saved;
  } finally {
    file.dispose();
  }
}

/** Apply shared album metadata across a list of tracks without erasing track-specific titles or lyrics. */
export function applyBatchAlbum(list: MusicTags[], patch: BatchAlbumPatch): MusicTags[] {
  const total = list.length;
  return list.map((orig, idx) => {
    const next = cloneTags(orig);
    if (patch.album !== undefined && patch.album.trim() !== '') next.album = patch.album.trim();
    if (patch.albumArtist !== undefined && patch.albumArtist.trim() !== '') next.albumArtist = patch.albumArtist.trim();
    if (patch.artist !== undefined && patch.artist.trim() !== '') next.artist = patch.artist.trim();
    if (patch.year !== undefined && patch.year.trim() !== '') next.year = patch.year.trim();
    if (patch.genre !== undefined && patch.genre.trim() !== '') next.genre = patch.genre.trim();
    if (patch.composer !== undefined && patch.composer.trim() !== '') next.composer = patch.composer.trim();
    if (patch.disc !== undefined && patch.disc.trim() !== '') next.disc = patch.disc.trim();
    if (patch.applyCover) {
      next.cover = patch.cover ? { ...patch.cover, bytes: new Uint8Array(patch.cover.bytes) } : null;
    }
    if (patch.autoNumberTracks && total > 0) {
      next.track = `${idx + 1}/${total}`;
    }
    return next;
  });
}

/** Sanitize a string for safe cross-platform filenames (Windows, macOS, Linux). */
export function sanitizeFilenamePart(s: string): string {
  return s
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/g, '')
    .slice(0, 80);
}

/** Build a clean filename from tags (`03 - Artist - Title.mp3`), falling back to the original name. */
export function suggestTaggedFilename(originalName: string, tags: MusicTags): string {
  const dot = originalName.lastIndexOf('.');
  const ext = dot > 0 ? originalName.slice(dot).toLowerCase() : '';
  const title = sanitizeFilenamePart(tags.title);
  if (!title) return originalName;
  const artist = sanitizeFilenamePart(tags.artist);
  const trackNum = parseLeadingPositiveInt(tags.track);
  const prefix = trackNum > 0 ? `${String(trackNum).padStart(2, '0')} - ` : '';
  const body = artist ? `${prefix}${artist} - ${title}` : `${prefix}${title}`;
  return `${body}${ext}`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSec = Math.round(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Pack multiple tagged audio files into a deterministic ZIP with duplicate-name deduplication. */
export function packTaggedZip(files: Array<{ name: string; bytes: Uint8Array }>): Uint8Array {
  const entries: Zippable = {};
  const seen = new Map<string, number>();
  for (const f of files) {
    let name = f.name;
    const c = seen.get(name) ?? 0;
    if (c > 0) {
      const dot = name.lastIndexOf('.');
      name = dot > 0 ? `${name.slice(0, dot)}-${c + 1}${name.slice(dot)}` : `${name}-${c + 1}`;
    }
    seen.set(f.name, c + 1);
    entries[name] = [f.bytes, { mtime: EPOCH_ZIP_DATE }];
  }
  return zipSync(entries, { level: 1 });
}
