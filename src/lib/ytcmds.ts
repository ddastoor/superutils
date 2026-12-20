// YouTube Clip's commands (no DOM; unit-tested in tests/unit/ytcmds.test.mjs): what to run on your own computer for each
// job — yt-dlp to fetch, ffmpeg where a step needs it — as lines to copy and as scripts (.sh for bash, .bat for Windows).
// The page only writes text: nothing is fetched, the CSP is unchanged. Every yt-dlp command is held to yt-dlp's own option
// parser, output templates, download ranges and format sorter in the unit suite (tests/lib/ytdlp_check.py).
import { hms, parseTime, parseLink, type Link } from './ytclip';

export type What = 'video' | 'audio';
export type VQ = 'best' | '2160' | '1440' | '1080' | '720' | '480';
export type AQ = 'mp3' | 'mp3-320' | 'mp3-192' | 'm4a' | 'opus' | 'wav';
export type Sponsor = 'off' | 'cut' | 'more' | 'mark';
export type Names = 'title' | 'date' | 'channel';
export type Browser = '' | 'firefox' | 'chrome' | 'edge' | 'brave' | 'safari';
/** How the files are saved — shared by every job (each takes what applies to it: `relevant`). */
export interface Save { what: What; vq: VQ; editor: boolean; aq: AQ; exact: boolean; sponsor: Sponsor; embed: boolean; cookies: Browser; names: Names }
export const DEFAULT_SAVE: Save = { what: 'video', vq: 'best', editor: false, aq: 'mp3', exact: false, sponsor: 'off', embed: false, cookies: '', names: 'title' };

export type Job = 'clip' | 'clips' | 'around' | 'vertical' | 'parts' | 'chapters' | 'whole' | 'subs' | 'thumb' | 'frame' | 'info' | 'playlist' | 'channel' | 'many' | 'check';
export const JOB_GROUPS: Array<[string, Array<[Job, string]>]> = [
  ['Clips', [['clip', 'A clip (start → end)'], ['clips', 'Many clips from a list of times'], ['around', 'A clip around a moment'], ['vertical', 'A vertical clip for Shorts, Reels or TikTok']]],
  ['Split a long video', [['parts', 'Split into parts (by length or by number)'], ['chapters', 'Split by its chapters']]],
  ['The whole video', [['whole', 'The whole video, or only its sound']]],
  ['Text, pictures and details', [['subs', 'Subtitles or auto-captions'], ['thumb', 'Thumbnail'], ['frame', 'A still picture at a moment'], ['info', 'Description, details and comments']]],
  ['Many videos', [['playlist', 'A playlist'], ['channel', 'A channel’s videos'], ['many', 'Many links at once']]],
  ['Check first', [['check', 'Formats, length and subtitles available']]],
];
export const JOB_NAME = Object.fromEntries(JOB_GROUPS.flatMap(([, j]) => j)) as Record<Job, string>;

/** Which of the Save options a job takes (the tab shows only these). */
export function relevant(job: Job, s: Save, inp: Input = {}): Record<keyof Save, boolean> {
  const media = ['clip', 'clips', 'around', 'parts', 'chapters', 'whole', 'playlist', 'channel', 'many'].includes(job);
  const sections = ['clip', 'clips', 'around'].includes(job) || (job === 'parts' && inp.method !== 'once');
  const whole = ['chapters', 'whole', 'playlist', 'channel', 'many'].includes(job) || (job === 'parts' && inp.method === 'once');
  const video = (media && s.what === 'video') || job === 'vertical';
  return {
    what: media, vq: video, editor: media && s.what === 'video', aq: media && s.what === 'audio',
    exact: sections || job === 'vertical', sponsor: whole, embed: media && !(job === 'parts' && inp.method === 'once'), cookies: true,
    names: ['clip', 'clips', 'around', 'chapters', 'whole', 'subs', 'thumb', 'info', 'many'].includes(job) || (job === 'parts' && inp.method !== 'once'),
  };
}

/** Everything a job may ask for (each job reads its own fields). Times in seconds. */
export interface Input {
  link?: Link | null;
  start?: number; end?: number;                                  // clip, vertical
  list?: string;                                                 // clips: a list of times, one a line
  at?: number; before?: number; after?: number;                  // around (at, before, after); frame (at)
  frame?: 'crop' | 'blur' | 'bars'; captions?: boolean; lang?: string;   // vertical
  by?: 'length' | 'count'; minutes?: number; count?: number; length?: number; method?: 'each' | 'once';   // parts
  langs?: string; auto?: boolean; subFormat?: 'srt' | 'vtt';     // subs
  allThumbs?: boolean;                                           // thumb
  desc?: boolean; json?: boolean; comments?: 'none' | 'top' | 'all';   // info
  items?: string; archive?: boolean;                             // playlist, channel
  tab?: 'videos' | 'shorts' | 'streams'; latest?: number; since?: string;  // channel (since: yyyy-mm-dd)
  links?: string;                                                // many
}

/** One step: the program and its arguments exactly as it receives them, and what it does in words. */
export interface Cmd { tool: 'yt-dlp' | 'ffmpeg'; args: string[]; label: string }
/** A job's commands, notes to read before running them, a file to save beside them (links.txt), or why there are none. */
export interface Plan { cmds: Cmd[]; notes: string[]; problem?: string; files?: Array<{ name: string; text: string }> }

// ------------------------------------------------------------------ writing commands
/** An argument as typed in a terminal: plain when it holds only characters no shell treats specially (bash, zsh,
 *  PowerShell, cmd) — no comma, which PowerShell splits — else in double quotes. Arguments never hold a double quote, $, `, !, % or \ of their own
 *  (labels are made safe, links rebuilt from their ids); the templates' own % are for yt-dlp and ffmpeg. */
// no comma (PowerShell splits a bare a,b into two arguments), no leading = (zsh's =command) or colon
const PLAIN = /^[A-Za-z0-9_\-./+][A-Za-z0-9_\-./:=+]*$/;
export const quote = (a: string) => {
  if (a.includes('"')) throw new Error(`an argument holds a double quote: ${a}`);
  return a !== '' && PLAIN.test(a) ? a : `"${a}"`;
};
export const line = (c: Cmd) => [c.tool, ...c.args.map(quote)].join(' ');

/** A label typed by the reader, made safe for a file name and every shell: no characters that a file name or a shell
 *  treats specially (< > : " / \ | ? * % $ ` ! ^ and control characters), spaces folded, at most 60 characters. */
export function safeLabel(s: string, max = 60): string {
  return String(s || '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*%$`!^]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

const n2 = (s: number) => String(+s.toFixed(2));                 // 62 → "62", 62.5 → "62.5"
const tag = (s: number) => hms(s).replace(/:/g, '.');           // 62 → "1.02" (no colons in file names)
const watch = (id: string) => `https://www.youtube.com/watch?v=${id}`;
const pad = (i: number, n: number) => String(i).padStart(Math.max(2, String(n).length), '0');

/** yt-dlp's format choice for the Save options. Video: the highest resolution (up to the cap) preferring MP4 and M4A —
 *  merged into an MP4; for editors and old devices H.264 + AAC (YouTube's H.264 stops at 1080p). Sound: yt-dlp extracts
 *  it — MP3 (best VBR, 320 or 192 kbit/s), or YouTube's own AAC (M4A) or Opus without re-encoding, or WAV. */
export function format(s: Save, video = s.what === 'video'): { args: string[]; ext: string } {
  if (!video) {
    switch (s.aq) {
      case 'mp3-320': return { args: ['-x', '--audio-format', 'mp3', '--audio-quality', '320K'], ext: 'mp3' };
      case 'mp3-192': return { args: ['-x', '--audio-format', 'mp3', '--audio-quality', '192K'], ext: 'mp3' };
      case 'm4a': return { args: ['-f', 'ba[ext=m4a]/ba', '-x', '--audio-format', 'm4a'], ext: 'm4a' };
      case 'opus': return { args: ['-f', 'ba[acodec=opus]/ba', '-x', '--audio-format', 'opus'], ext: 'opus' };
      case 'wav': return { args: ['-x', '--audio-format', 'wav'], ext: 'wav' };
      default: return { args: ['-x', '--audio-format', 'mp3', '--audio-quality', '0'], ext: 'mp3' };
    }
  }
  const cap = s.vq === 'best' ? '' : `:${s.vq}`;
  if (s.editor) return { args: ['-S', `vcodec:h264,res${+s.vq > 1080 ? '' : cap},acodec:aac`, '--merge-output-format', 'mp4'], ext: 'mp4' };
  return { args: ['-S', `res${cap},ext:mp4:m4a`, '--merge-output-format', 'mp4'], ext: 'mp4' };
}
const SPONSOR: Record<Sponsor, string[]> = {
  off: [], cut: ['--sponsorblock-remove', 'sponsor,selfpromo'],
  more: ['--sponsorblock-remove', 'sponsor,selfpromo,interaction,intro,outro,preview'], mark: ['--sponsorblock-mark', 'all', '--embed-chapters'],
};
const sponsor = (s: Save) => SPONSOR[s.sponsor] || [];
const cookies = (s: Save) => (s.cookies ? ['--cookies-from-browser', s.cookies] : []);
/** Embedded details: title, date, description and the like, the chapters (not in a part of a video: they would be the
 *  whole video's, at the whole video's times — --embed-metadata alone would add them), the thumbnail as the cover (not
 *  in a WAV: it holds none). */
const embed = (s: Save, ext: string, section: boolean, sponsorMarks = false) => !s.embed ? [] : ['--embed-metadata', ...(section ? ['--no-embed-chapters'] : sponsorMarks ? [] : ['--embed-chapters']), ...(ext === 'wav' ? [] : ['--embed-thumbnail'])];
const base = (s: Save) => (s.names === 'date' ? '%(upload_date>%Y-%m-%d)s %(title)s' : s.names === 'channel' ? '%(channel)s/%(title)s' : '%(title)s');

const lengthCmd = (url: string): Cmd => ({ tool: 'yt-dlp', args: ['--print', '%(duration_string)s  %(title)s', url], label: 'Print the video’s length (and title)' });
const SECTION_NOTE = 'Without “Exact cuts” a clip starts at the key frame just before its time (a second or so early) and nothing is re-encoded; with it the edges are re-encoded so it starts and ends exactly (slower).';

// ------------------------------------------------------------------ the jobs
export function plan(job: Job, inp: Input, s: Save): Plan {
  const link = inp.link ?? null;
  const needVideo = (): string | null => (!link ? 'Paste a YouTube video link first.' : link.kind !== 'video' ? `This needs a video link — this one is a ${link.kind}.` : null);
  switch (job) {
    case 'clip': {
      const p = needVideo(); if (p) return problem(p);
      const v = link as Extract<Link, { kind: 'video' }>;
      const t = times(inp.start, inp.end); if (typeof t === 'string') return problem(t);
      return { cmds: [clipCmd(v.id, t.start, t.end, `${base(s)} [${tag(t.start)}-${tag(t.end)}]`, s, `Clip ${hms(t.start)} → ${hms(t.end)} (${dur(t.end - t.start)})`)], notes: [SECTION_NOTE] };
    }
    case 'around': {
      const p = needVideo(); if (p) return problem(p);
      const v = link as Extract<Link, { kind: 'video' }>;
      const at = inp.at ?? NaN, before = inp.before ?? 30, after = inp.after ?? 30;
      if (!(at >= 0)) return problem('Enter the moment (for example 12:34).');
      if (!(before >= 0) || !(after >= 0) || before + after <= 0) return problem('Enter how many seconds before and after the moment.');
      const start = Math.max(0, at - before), end = at + after;
      return { cmds: [clipCmd(v.id, start, end, `${base(s)} [around ${tag(at)}]`, s, `Around ${hms(at)}: ${hms(start)} → ${hms(end)} (${dur(end - start)})`)], notes: [SECTION_NOTE] };
    }
    case 'clips': {
      const p = needVideo(); if (p) return problem(p);
      const v = link as Extract<Link, { kind: 'video' }>;
      const { clips, skipped } = parseClipList(inp.list || '');
      if (!clips.length) return problem(skipped.length ? `No times could be read: ${skipped.slice(0, 3).map((x) => `“${x}”`).join(', ')}. Write one time a line (0:00 Intro, 5:30 First tip), or a range (1:02-1:30 Funny bit).` : 'Paste the times, one a line: 0:00 Intro, 5:30 First tip … (a chapter list from the description works), or ranges like 1:02-1:30.');
      const cmds = clips.map((c, i) => {
        const name = `${base(s)} - ${pad(i + 1, clips.length)}${c.label ? ` ${c.label}` : ''} [${tag(c.start)}-${c.end == null ? 'end' : tag(c.end)}]`;
        return clipCmd(v.id, c.start, c.end, name, s, `${i + 1}. ${c.label || 'Clip'}: ${hms(c.start)} → ${c.end == null ? 'the end' : hms(c.end)}`);
      });
      const notes = [SECTION_NOTE];
      if (skipped.length) notes.unshift(`Left out (no time read): ${skipped.slice(0, 5).map((x) => `“${x}”`).join(', ')}${skipped.length > 5 ? ` and ${skipped.length - 5} more` : ''}.`);
      return { cmds, notes };
    }
    case 'vertical': {
      const p = needVideo(); if (p) return problem(p);
      const v = link as Extract<Link, { kind: 'video' }>;
      const t = times(inp.start, inp.end); if (typeof t === 'string') return problem(t);
      const lang = (inp.lang || 'en').trim();
      if (inp.captions && !/^[A-Za-z0-9_-]{1,20}$/.test(lang)) return problem('Enter one language code for the captions (en, en-US, hi …).');
      const cmds: Cmd[] = [];
      if (inp.captions) cmds.push({ tool: 'yt-dlp', args: ['--write-subs', '--write-auto-subs', '--sub-langs', lang, '--convert-subs', 'srt', '--skip-download', ...cookies(s), '-o', `${v.id}.%(ext)s`, watch(v.id)], label: `Captions (${lang}) → ${v.id}.${lang}.srt` });
      const f = format({ ...s, editor: false }, true);
      // with captions the cut is always exact: the captions are placed by the clip's start, which must be where the clip begins
      cmds.push({ tool: 'yt-dlp', args: ['--download-sections', `*${n2(t.start)}-${n2(t.end)}`, ...(s.exact || inp.captions ? ['--force-keyframes-at-cuts'] : []), ...f.args, ...cookies(s), '-o', `${v.id}-clip.%(ext)s`, watch(v.id)], label: `The clip ${hms(t.start)} → ${hms(t.end)} → ${v.id}-clip.mp4` });
      const vf = verticalFilter(inp.frame || 'blur', inp.captions ? { file: `${v.id}.${lang}.srt`, start: t.start } : null);
      cmds.push({ tool: 'ffmpeg', args: ['-hide_banner', '-y', '-i', `${v.id}-clip.mp4`, '-vf', vf, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', `${v.id} vertical [${tag(t.start)}-${tag(t.end)}].mp4`], label: `Made 1080 × 1920 (${FRAME_WORDS[inp.frame || 'blur']}${inp.captions ? ', captions burned in' : ''})` });
      const notes = ['The vertical video is 1080 × 1920, 9 : 16 — Shorts (up to 3 minutes), Reels and TikTok take it as it is.'];
      if (inp.captions && !s.exact) notes.push('With captions the clip is cut exactly (“Exact cuts”), so that the captions line up with it.');
      if (inp.captions) notes.push(`If the video has no captions in “${lang}”, the first step says so and the last one cannot find ${v.id}.${lang}.srt — turn captions off, or use “Check first” to see the languages it has.`);
      return { cmds, notes };
    }
    case 'parts': return parts(link, inp, s);
    case 'chapters': {
      const p = needVideo(); if (p) return problem(p);
      const v = link as Extract<Link, { kind: 'video' }>;
      const f = format(s);
      return {
        cmds: [{ tool: 'yt-dlp', args: ['--split-chapters', ...f.args, ...sponsor(s), ...embed(s, f.ext, false, s.sponsor === 'mark'), ...cookies(s), '-o', `${base(s)}.%(ext)s`, '-o', 'chapter:%(title)s/%(section_number)02d - %(section_title)s.%(ext)s', watch(v.id)], label: 'Download, then split by its chapters into a folder named after the video' }],
        notes: ['The chapters go into a folder named after the video (“01 - Intro.mp4”, “02 - …”); the whole video is kept beside it. A video without chapters is kept whole — yt-dlp says “Chapter information is unavailable”.', 'Each chapter is cut at a key frame without re-encoding, so its edges can be a second or so off.'],
      };
    }
    case 'whole': {
      const p = needVideo(); if (p) return problem(p);
      const v = link as Extract<Link, { kind: 'video' }>;
      const f = format(s);
      return { cmds: [{ tool: 'yt-dlp', args: [...f.args, ...sponsor(s), ...embed(s, f.ext, false, s.sponsor === 'mark'), ...cookies(s), '-o', `${base(s)}.%(ext)s`, watch(v.id)], label: s.what === 'audio' ? `The sound (${AQ_WORDS[s.aq]})` : `The whole video (${VQ_WORDS[s.vq]}${s.editor ? ', H.264 for editing' : ''})` }], notes: sponsorNotes(s) };
    }
    case 'subs': {
      const p = needVideo(); if (p) return problem(p);
      const v = link as Extract<Link, { kind: 'video' }>;
      const langs = (inp.langs || 'en').replace(/\s+/g, '');
      if (!/^[A-Za-z0-9*._,-]{1,80}$/.test(langs)) return problem('Enter the languages as codes apart by commas: en, hi, fr — or “all”.');
      const fmt = inp.subFormat === 'vtt' ? 'vtt' : 'srt';
      return {
        cmds: [{ tool: 'yt-dlp', args: ['--write-subs', ...(inp.auto !== false ? ['--write-auto-subs'] : []), '--sub-langs', langs, '--convert-subs', fmt, '--skip-download', ...cookies(s), '-o', `${base(s)}.%(ext)s`, watch(v.id)], label: `Subtitles (${langs}) as .${fmt}` }],
        notes: [inp.auto !== false ? 'A language with real subtitles gets those; one without gets YouTube’s automatic captions.' : 'Only real subtitles — turn on auto-captions for videos that have none.', 'The language codes the video has: “Check first” → “Subtitles available”. “all” takes every language, YouTube’s automatic translations too — many files.'],
      };
    }
    case 'thumb': {
      const p = needVideo(); if (p) return problem(p);
      const v = link as Extract<Link, { kind: 'video' }>;
      return { cmds: [{ tool: 'yt-dlp', args: [inp.allThumbs ? '--write-all-thumbnails' : '--write-thumbnail', '--convert-thumbnails', 'jpg', '--skip-download', ...cookies(s), '-o', `${base(s)}.%(ext)s`, watch(v.id)], label: inp.allThumbs ? 'Every size of the thumbnail, as JPEG' : 'The thumbnail at its largest, as JPEG' }], notes: [] };
    }
    case 'frame': {
      const p = needVideo(); if (p) return problem(p);
      const v = link as Extract<Link, { kind: 'video' }>;
      const at = inp.at ?? NaN;
      if (!(at >= 0)) return problem('Enter the moment (for example 12:34).');
      const out = `${v.id} at ${tag(at)}.jpg`;
      return {
        cmds: [
          { tool: 'yt-dlp', args: ['--download-sections', `*${n2(at)}-${n2(at + 1)}`, '--force-keyframes-at-cuts', '-f', 'bv[ext=mp4]', ...cookies(s), '-o', `${v.id}-frame.%(ext)s`, watch(v.id)], label: `One second of the picture from ${hms(at)} → ${v.id}-frame.mp4` },
          { tool: 'ffmpeg', args: ['-hide_banner', '-y', '-i', `${v.id}-frame.mp4`, '-frames:v', '1', '-q:v', '2', out], label: `Its first picture → ${out}` },
        ], notes: ['At the highest resolution the video has. The second is re-encoded so that it starts exactly at the moment.'],
      };
    }
    case 'info': {
      const p = needVideo(); if (p) return problem(p);
      const v = link as Extract<Link, { kind: 'video' }>;
      const comments = inp.comments || 'none', json = inp.json !== false || comments !== 'none', desc = inp.desc !== false;
      if (!desc && !json) return problem('Choose what to save: the description, the details, or the comments.');
      const args = ['--skip-download', ...(desc ? ['--write-description'] : []), ...(json ? ['--write-info-json'] : []), ...(comments !== 'none' ? ['--write-comments'] : []), ...(comments === 'top' ? ['--extractor-args', 'youtube:comment_sort=top;max_comments=100,100,0,0'] : []), ...cookies(s), '-o', `${base(s)}.%(ext)s`, watch(v.id)];
      return { cmds: [{ tool: 'yt-dlp', args, label: [desc && 'the description (.description)', json && 'the details (.info.json)', comments !== 'none' && `${comments === 'top' ? 'the top 100 comments' : 'every comment'} (in the .info.json)`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) }], notes: comments === 'all' ? ['Every comment of a popular video can take many minutes and a large file.'] : [] };
    }
    case 'playlist': {
      const list = link?.kind === 'playlist' ? link.list : link?.kind === 'video' ? link.list : '';
      if (!list) return problem(link ? 'This needs a playlist link (with list=…).' : 'Paste a YouTube playlist link first.');
      const items = (inp.items || '').replace(/\s+/g, '');
      if (items && !/^\d*(?::\d*)?(?:,\d+(?:-\d+)?)*$|^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(items)) return problem('Items: numbers and ranges apart by commas (1,3,5-8), or a slice like 1:10.');
      const f = format(s);
      const url = link?.kind === 'playlist' && link.music ? `https://music.youtube.com/playlist?list=${list}` : `https://www.youtube.com/playlist?list=${list}`;
      return {
        cmds: [{ tool: 'yt-dlp', args: [...(items ? ['-I', items] : []), ...(inp.archive ? ['--download-archive', 'archive.txt'] : []), ...f.args, ...sponsor(s), ...embed(s, f.ext, false, s.sponsor === 'mark'), ...cookies(s), '-o', '%(playlist_title)s/%(playlist_index)03d - %(title)s.%(ext)s', url], label: `The playlist${items ? ` (items ${items})` : ''} into a folder named after it, numbered` }],
        notes: [...(inp.archive ? ['archive.txt remembers what was downloaded: run the same command later and it fetches only the new videos.'] : []), ...(/^RD/.test(list) ? ['A YouTube mix (RD…) never ends: choose the items.'] : []), ...sponsorNotes(s)],
      };
    }
    case 'channel': {
      if (link?.kind !== 'channel') return problem(link ? 'This needs a channel link (youtube.com/@name) — or type @name.' : 'Paste a YouTube channel link (youtube.com/@name) first.');
      const tab = inp.tab || 'videos', latest = Math.floor(inp.latest ?? 10);
      if (!(latest >= 0)) return problem('Enter how many of the newest videos to take (0 for all).');
      const after = inp.since ? inp.since.replace(/-/g, '') : '';
      if (after && !/^\d{8}$/.test(after)) return problem('The date: yyyy-mm-dd.');
      const f = format(s);
      const args = [...(latest ? ['-I', `:${latest}`] : []), ...(after ? ['--break-match-filters', `upload_date>=${after}`] : []), ...(inp.archive ? ['--download-archive', 'archive.txt'] : []), ...f.args, ...sponsor(s), ...embed(s, f.ext, false, s.sponsor === 'mark'), ...cookies(s), '-o', '%(channel)s/%(upload_date>%Y-%m-%d)s %(title)s.%(ext)s', `https://www.youtube.com/${link.path}/${tab}`];
      return {
        cmds: [{ tool: 'yt-dlp', args, label: `${latest ? `The newest ${latest}` : 'All the'} ${TAB_WORDS[tab]} of ${link.name}${after ? ` since ${inp.since}` : ''}, in a folder named after the channel` }],
        notes: [...(after ? ['It stops at the first older video (the newest come first).'] : []), ...(inp.archive ? ['archive.txt remembers what was downloaded: run it again later to fetch only the new ones — a channel kept in step.'] : []), ...sponsorNotes(s)],
      };
    }
    case 'many': {
      const { links, bad } = parseLinks(inp.links || '');
      if (!links.length) return problem(bad.length ? `No YouTube links could be read: ${bad.slice(0, 3).map((x) => `“${x}”`).join(', ')}.` : 'Paste the links, one a line — videos, playlists or channels.');
      const f = format(s);
      const opts = [...f.args, ...sponsor(s), ...embed(s, f.ext, false, s.sponsor === 'mark'), ...cookies(s), '-o', `${base(s)}.%(ext)s`];
      const notes = bad.length ? [`Left out (not a YouTube link): ${bad.slice(0, 5).map((x) => `“${x}”`).join(', ')}${bad.length > 5 ? ` and ${bad.length - 5} more` : ''}.`] : [];
      if (links.length <= 30) return { cmds: [{ tool: 'yt-dlp', args: [...opts, ...links], label: `${links.length} link${links.length > 1 ? 's' : ''}, one after another` }], notes: [...notes, ...sponsorNotes(s)] };
      return { cmds: [{ tool: 'yt-dlp', args: ['-a', 'links.txt', ...opts], label: `The ${links.length} links in links.txt, one after another` }], notes: [...notes, 'Save links.txt (the button below) in the same folder first.', ...sponsorNotes(s)], files: [{ name: 'links.txt', text: links.join('\n') + '\n' }] };
    }
    case 'check': {
      if (!link) return problem('Paste a YouTube link first.');
      if (link.kind === 'video') {
        const u = watch(link.id);
        return { cmds: [{ tool: 'yt-dlp', args: ['-F', ...cookies(s), u], label: 'Every format: resolutions, codecs, sizes' }, lengthCmd(u), { tool: 'yt-dlp', args: ['--list-subs', ...cookies(s), u], label: 'Subtitles and automatic captions available (their language codes)' }], notes: [] };
      }
      const u = link.kind === 'playlist' ? `https://www.youtube.com/playlist?list=${link.list}` : `https://www.youtube.com/${link.path}/${link.tab || 'videos'}`;
      return { cmds: [{ tool: 'yt-dlp', args: ['--flat-playlist', '--print', '%(playlist_index)s. %(title)s  %(url)s', ...cookies(s), u], label: 'The videos in it, numbered (nothing downloaded)' }], notes: [] };
    }
  }
}
const problem = (p: string, cmds: Cmd[] = []): Plan => ({ cmds, notes: [], problem: p });
const dur = (s: number) => { const r = Math.round(s); return r >= 3600 ? `${Math.floor(r / 3600)} h ${Math.floor((r % 3600) / 60)} min` : r >= 60 ? `${Math.floor(r / 60)} min${r % 60 ? ` ${r % 60} s` : ''}` : `${+s.toFixed(1)} s`; };
function times(start?: number, end?: number): { start: number; end: number } | string {
  if (!(start! >= 0) || !(end! >= 0)) return 'Enter the start and end times (for example 1:02 and 1:30).';
  if (end! <= start!) return 'The end must be after the start.';
  return { start: start!, end: end! };
}
function clipCmd(id: string, start: number, end: number | null, name: string, s: Save, label: string): Cmd {
  const f = format(s);
  return { tool: 'yt-dlp', args: ['--download-sections', `*${n2(start)}-${end == null ? 'inf' : n2(end)}`, ...(s.exact ? ['--force-keyframes-at-cuts'] : []), ...f.args, ...embed(s, f.ext, true), ...cookies(s), '-o', `${name}.%(ext)s`, watch(id)], label };
}
const sponsorNotes = (s: Save) => s.sponsor === 'off' ? [] : [s.sponsor === 'mark' ? 'SponsorBlock: the sponsored parts become chapters (nothing is cut). yt-dlp asks SponsorBlock’s database (sponsor.ajay.app) which parts they are.' : 'SponsorBlock: the parts viewers marked as sponsored are cut out. yt-dlp asks SponsorBlock’s database (sponsor.ajay.app) which parts they are; a video nobody marked is kept whole.'];
const VQ_WORDS: Record<VQ, string> = { best: 'best quality', '2160': 'up to 4K', '1440': 'up to 1440p', '1080': 'up to 1080p', '720': 'up to 720p', '480': 'up to 480p' };
const AQ_WORDS: Record<AQ, string> = { mp3: 'MP3, best', 'mp3-320': 'MP3, 320 kbit/s', 'mp3-192': 'MP3, 192 kbit/s', m4a: 'M4A as YouTube has it', opus: 'Opus as YouTube has it', wav: 'WAV' };
const TAB_WORDS = { videos: 'videos', shorts: 'Shorts', streams: 'live streams' } as const;
const FRAME_WORDS = { crop: 'the middle cut out', blur: 'whole, on a blurred copy of itself', bars: 'whole, with black bars' } as const;

/** The ffmpeg filter that makes a clip 1080 × 1920. crop: its middle at 9 : 16; blur: the whole picture over a blurred,
 *  filled copy of itself; bars: the whole picture with black above and below. With captions: the subtitle file burned
 *  in — the frames' times moved by the clip's start while it is drawn (the file's times are the whole video's), then back. */
export function verticalFilter(frame: 'crop' | 'blur' | 'bars', subs: { file: string; start: number } | null): string {
  const look = frame === 'crop' ? "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',scale=1080:1920,setsar=1"
    : frame === 'bars' ? 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1'
      : 'split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2[bg];[b]scale=1080:1920:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1';
  if (!subs) return look;
  return `${look},setpts=PTS+${n2(subs.start)}/TB,subtitles=${subs.file}:force_style='Fontsize=13,Bold=1,Outline=2,Shadow=0,Alignment=2,MarginV=70',setpts=PTS-STARTPTS`;
}

/** Split into parts: each part its own download (needs the video's length), or the whole video once and ffmpeg's segment
 *  muxer (no re-encoding). Once with the length known, the cuts are listed (-segment_times): exactly the parts planned,
 *  whatever the file's own length — YouTube's length is rounded to the second, and a cut every N seconds on a file a
 *  little longer than N × parts makes one part more, a sliver (found by the unit suite on a 12 s sound cut in three).
 *  Once by length without the length: a cut every N seconds (-segment_time), the last part what is left. */
function parts(link: Link | null, inp: Input, s: Save): Plan {
  if (!link) return problem('Paste a YouTube video link first.');
  if (link.kind !== 'video') return problem(`This needs a video link — this one is a ${link.kind}.`);
  const id = link.id, url = watch(id), by = inp.by || 'length', method = inp.method || 'each';
  const L = inp.length ?? NaN, mins = inp.minutes ?? NaN, count = Math.floor(inp.count ?? NaN);
  if (by === 'length' && !(mins > 0)) return problem('Enter how long each part is, in minutes.');
  if (by === 'count' && !(count >= 2 && count <= 500)) return problem('Enter how many parts: 2 to 500.');
  const needLength = method === 'each' || by === 'count', known = L > 0;
  if (needLength && !known) return problem(`Enter the video’s length (under the video on YouTube, or run this to print it)${method === 'once' ? ' — splitting into a number of parts needs it' : ''}.`, [lengthCmd(url)]);
  const per = by === 'length' ? mins * 60 : L / count;
  let n = by === 'count' ? count : Math.ceil(L / per - 1e-9);
  if (by === 'length' && known && n > 1 && L - (n - 1) * per < 1) n--;   // a remainder under a second joins the last part
  if (known && n > 500) return problem(`That makes ${n} parts — at most 500. Make the parts longer.`);
  if (known && n < 2) return problem(`The video is ${hms(L)} long: parts of ${hms(per)} make only one. Make the parts shorter.`);
  if (method === 'each') {
    const cmds: Cmd[] = [];
    for (let i = 0; i < n; i++) {
      const a = i * per, b = i === n - 1 ? null : (i + 1) * per;
      const name = `${base(s)} - part ${pad(i + 1, n)} of ${pad(n, n)} [${tag(a)}-${b == null ? tag(L) : tag(b)}]`;
      cmds.push(clipCmd(id, a, b, name, s, `Part ${i + 1} of ${n}: ${hms(a)} → ${b == null ? `the end (${hms(L)})` : hms(b)}`));
    }
    return { cmds, notes: [`${n} parts${by === 'length' && L - (n - 1) * per < per - 0.5 ? ` — the last is the remainder, ${hms(L - (n - 1) * per)}` : ''}. Each part downloads only its own stretch.`, 'Without “Exact cuts” each part starts at the key frame just before its time, so a second or so may repeat between parts; with it every part starts and ends exactly (the edges are re-encoded — slower).'] };
  }
  const f = format(s), ext = f.ext, audio = s.what === 'audio';
  const digits = known ? Math.max(2, String(n).length) : 3;
  const cuts = known ? ['-segment_times', Array.from({ length: n - 1 }, (_, i) => n2((i + 1) * per)).join(',')] : ['-segment_time', n2(per)];
  return {
    cmds: [
      { tool: 'yt-dlp', args: [...f.args, ...sponsor(s), ...cookies(s), '-o', `${id}.%(ext)s`, url], label: `The whole ${audio ? 'sound' : 'video'} once → ${id}.${ext}` },
      { tool: 'ffmpeg', args: ['-hide_banner', '-y', '-i', `${id}.${ext}`, ...(audio ? ['-map', '0:a'] : ['-map', '0:v?', '-map', '0:a?']), '-c', 'copy', '-f', 'segment', ...cuts, '-reset_timestamps', '1', '-segment_start_number', '1', `${id} part %0${digits}d.${ext}`], label: `Split into ${known ? `${n} parts` : `parts of ${hms(per)}`} without re-encoding → ${id} part ${'0'.repeat(digits - 1)}1.${ext} …` },
    ],
    notes: [
      `Downloads the whole ${audio ? 'sound' : 'video'} once, then ffmpeg cuts it where the parts meet — nothing is re-encoded and the parts join exactly. ${audio ? '' : 'Each cut falls on a key frame, so a part can be a second or two longer or shorter. '}The parts are named after the video’s id (${id}); rename them as you like.`,
      ...(known && s.sponsor !== 'off' && s.sponsor !== 'mark' ? ['SponsorBlock’s cuts make the file shorter than the length typed: the last part comes out shorter.'] : []),
    ],
  };
}

// ------------------------------------------------------------------ lists the reader pastes
export interface ClipItem { start: number; end: number | null; label: string }
const T = String.raw`\d{1,3}(?::\d{2}){1,2}(?:\.\d+)?|\d+h(?:\d{1,2}m)?(?:\d{1,2}(?:\.\d+)?s)?|\d+m(?:\d{1,2}(?:\.\d+)?s)?|\d+(?:\.\d+)?s`;
const RANGE = new RegExp(String.raw`^(${T})\s*(?:-|–|—|to)\s*(${T})(?:\s*[-–—:|]\s*|\s+|$)(.*)$`, 'i');
const POINT_START = new RegExp(String.raw`^\(?(${T})\)?(?:\s*[-–—:|.)\]]\s*|\s+|$)(.*)$`, 'i');
const POINT_END = new RegExp(String.raw`^(.*?)(?:\s*[-–—:|(\[]\s*|\s+)(${T})\s*[)\]]?$`, 'i');
/** Times as people paste them, one a line: a chapter list ("0:00 Intro", "Intro - 5:30"), ranges ("1:02-1:30 Funny bit",
 *  "1:02 to 1:30"), or timestamped links (Share → "Start at"). A single time runs to the next one (the last to the end of
 *  the video); bullets and numbering in front are ignored. */
export function parseClipList(text: string): { clips: ClipItem[]; skipped: string[] } {
  const ranges: ClipItem[] = [], points: Array<{ start: number; label: string; i: number }> = [], skipped: string[] = [];
  String(text || '').split(/\r?\n/).forEach((raw, i) => {
    const s = raw.trim().replace(/^(?:[-•*·>]+\s*|\d{1,3}[.)]\s+)/, '');
    if (!s) return;
    const lk = /^(?:https?:\/\/)?\S*(?:youtube\.com|youtu\.be)\S*/i.exec(s);
    if (lk) { const l = parseLink(lk[0]); if (l?.kind === 'video' && l.t >= 0) { points.push({ start: l.t, label: safeLabel(s.slice(lk[0].length)), i }); return; } }
    let m = RANGE.exec(s);
    if (m) { const a = parseTime(m[1]), b = parseTime(m[2]); if (a >= 0 && b > a) { ranges.push({ start: a, end: b, label: safeLabel(m[3]) }); return; } }
    m = POINT_START.exec(s);
    if (m && parseTime(m[1]) >= 0) { points.push({ start: parseTime(m[1]), label: safeLabel(m[2]), i }); return; }
    m = POINT_END.exec(s);
    if (m && parseTime(m[2]) >= 0) { points.push({ start: parseTime(m[2]), label: safeLabel(m[1]), i }); return; }
    skipped.push(raw.trim().slice(0, 40));
  });
  points.sort((a, b) => a.start - b.start || a.i - b.i);
  const fromPoints: ClipItem[] = [];
  points.forEach((p, k) => {
    const next = points.slice(k + 1).find((q) => q.start > p.start);
    if (k > 0 && points[k - 1].start === p.start) return;   // the same moment twice
    fromPoints.push({ start: p.start, end: next ? next.start : null, label: p.label });
  });
  const clips = [...fromPoints, ...ranges].sort((a, b) => a.start - b.start).slice(0, 200);
  return { clips, skipped };
}

/** Links as people paste them — one a line, several on a line, with words around them ("Part 2: https://youtu.be/…"):
 *  each made the plain link of its video, playlist or channel, duplicates once; a line with no link is left out (`bad`). */
export function parseLinks(text: string): { links: string[]; bad: string[] } {
  const links: string[] = [], bad: string[] = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const s = raw.trim();
    if (!s) continue;
    let found = false;
    for (const tok of s.split(/\s+/)) {
      const l = /youtu\.?be|^@/i.test(tok) ? parseLink(tok.replace(/^[<(["'“‘]+|[>)\]"'”’,.;]+$/g, '')) : null;
      const u = !l ? '' : l.kind === 'video' ? watch(l.id) : l.kind === 'playlist' ? `https://www.youtube.com/playlist?list=${l.list}` : `https://www.youtube.com/${l.path}${l.tab ? `/${l.tab}` : ''}`;
      if (!u) continue;
      found = true;
      if (!links.includes(u)) links.push(u);
    }
    if (!found) bad.push(s.slice(0, 60));
  }
  return { links, bad };
}

// ------------------------------------------------------------------ scripts
/** A bash script (Linux, macOS, Termux): run in its own folder, stops at the first failure, yt-dlp from the PATH or the
 *  standalone file beside it. Running it again skips what yt-dlp already downloaded. */
/** Whether a plan needs ffmpeg: a step of its own, or yt-dlp's — merging picture and sound, cutting a stretch, extracting
 *  or converting, splitting chapters, embedding. */
export const needsFfmpeg = (p: Plan) => p.cmds.some((c) => c.tool === 'ffmpeg' || c.args.some((a) => /^(-x|--merge-output-format|--download-sections|--split-chapters|--convert-subs|--convert-thumbnails|--embed-|--sponsorblock-(remove|mark))/.test(a)));
export function shScript(p: Plan, title: string): string {
  const needF = needsFfmpeg(p);
  const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  const out = [
    '#!/usr/bin/env bash',
    `# ${title.replace(/[\r\n]/g, ' ')}`,
    '# Made by SuperUtils — YouTube Clip (https://ddastoor.github.io/utils/#/youtube).',
    '# Put this file in the folder where the files should go, then run:  bash "this file.sh"',
    '# Needs yt-dlp (the newest), ffmpeg and Deno (yt-dlp runs YouTube’s player code with it). Running it again skips what is done.',
    'set -euo pipefail',
    'cd "$(dirname "$0")"',
    'Y=yt-dlp',
    'if ! command -v yt-dlp >/dev/null 2>&1; then',
    '  Y=',
    '  for f in ./yt-dlp_linux ./yt-dlp_linux_aarch64 ./yt-dlp_macos; do if [ -x "$f" ]; then Y="$f"; break; fi; done',
    '  if [ -z "$Y" ]; then echo "yt-dlp was not found: install it, or put the file from the YouTube Clip tab (Download latest yt-dlp) next to this one and chmod +x it."; exit 1; fi',
    'fi',
    ...(needF ? ['if ! command -v ffmpeg >/dev/null 2>&1; then echo "ffmpeg was not found: install it (Ubuntu: sudo apt install ffmpeg; macOS: brew install ffmpeg; Termux: pkg install ffmpeg)."; exit 1; fi'] : []),
    'if ! command -v deno >/dev/null 2>&1; then echo "Note: Deno was not found. yt-dlp runs YouTube’s player code with it; without it many videos fail (HTTP 403). Install it: curl -fsSL https://deno.land/install.sh | sh"; fi',
  ];
  p.cmds.forEach((c, i) => {
    out.push(`printf '%s\\n' ${sq(`[${i + 1}/${p.cmds.length}] ${c.label}`)}`);
    out.push([c.tool === 'yt-dlp' ? '"$Y"' : 'ffmpeg', ...c.args.map(quote)].join(' '));
  });
  out.push("echo 'Done.'", '');
  return out.join('\n');
}
/** A Windows batch file (cmd): run in its own folder (double-click), yt-dlp.exe / ffmpeg.exe beside it or installed (winget),
 *  every % of an argument doubled (cmd would read %(title)s as a variable), UTF-8, CRLF, stops at the first failure and
 *  waits for a key so the window does not vanish. */
export function batScript(p: Plan, title: string): string {
  const needF = needsFfmpeg(p);
  const echo = (s: string) => `echo ${s.replace(/%/g, '%%').replace(/[&|<>^]/g, (c) => `^${c}`)}`;
  const out = [
    '@echo off',
    'chcp 65001 >nul',
    `rem ${title.replace(/[\r\n%&|<>^]/g, ' ')}`,
    'rem Made by SuperUtils - YouTube Clip (https://ddastoor.github.io/utils/#/youtube).',
    'rem Put this file in the folder where the files should go (with yt-dlp.exe, or with yt-dlp installed by winget), then double-click it.',
    'rem Needs yt-dlp (the newest), ffmpeg and Deno. Running it again skips what is done.',
    'cd /d "%~dp0"',
    'set "Y=yt-dlp"',
    'if exist "%~dp0yt-dlp.exe" set "Y=%~dp0yt-dlp.exe"',
    'if exist "%~dp0yt-dlp.exe" goto haveY',
    'where yt-dlp >nul 2>nul',
    'if errorlevel 1 goto noY',
    ':haveY',
    ...(needF ? ['set "F=ffmpeg"', 'if exist "%~dp0ffmpeg.exe" set "F=%~dp0ffmpeg.exe"', 'if exist "%~dp0ffmpeg.exe" goto haveF', 'where ffmpeg >nul 2>nul', 'if errorlevel 1 goto noF', ':haveF'] : []),
    'where deno >nul 2>nul',
    'if errorlevel 1 echo Note: Deno was not found. yt-dlp runs the YouTube player code with it - without it many videos fail with HTTP 403. Install it: winget install DenoLand.Deno',
  ];
  p.cmds.forEach((c, i) => {
    out.push(echo(`[${i + 1}/${p.cmds.length}] ${c.label}`));
    out.push([c.tool === 'yt-dlp' ? '"%Y%"' : '"%F%"', ...c.args.map((a) => quote(a).replace(/%/g, '%%'))].join(' '));
    out.push('if errorlevel 1 goto failed');
  });
  out.push('echo.', 'echo Done.', 'pause', 'exit /b 0',
    ':noY', 'echo yt-dlp was not found. Put yt-dlp.exe next to this file, or install it: winget install yt-dlp.yt-dlp', 'pause', 'exit /b 1',
    ...(needF ? [':noF', 'echo ffmpeg was not found. Put ffmpeg.exe next to this file, or install it: winget install Gyan.FFmpeg', 'pause', 'exit /b 1'] : []),
    ':failed', 'echo.', 'echo A step failed - see the message above. Run this file again to retry: what is done is skipped.', 'pause', 'exit /b 1', '');
  return out.join('\r\n');
}
