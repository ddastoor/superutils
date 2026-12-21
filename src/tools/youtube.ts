// YouTube Clip (PC): the commands to run on your own computer — yt-dlp to fetch, ffmpeg where a step needs it — for clips,
// many clips, a clip around a moment, a vertical clip for Shorts, parts, chapters, the whole video or its sound, subtitles,
// thumbnails, stills, details and comments, playlists, channels and many links (src/lib/ytcmds.ts writes them; the unit
// suite holds every one to yt-dlp itself). The page writes text only: nothing is fetched, the CSP is unchanged.
// A clip can also be recorded in this browser: the youtube-nocookie.com player (owner-approved frame-src; no YouTube script
// in our page — it is driven with postMessage), this tab shared once, Region Capture (CropTarget) cropping the recording to
// the player, which seeks to the start, plays, and stops at the end time it reports. Nothing is contacted until "Load the
// player" is pressed. A web page cannot download from YouTube itself (CORS).
import { h, card, field, button, input, textarea, select, segmented, toggle, stack, note, toast, errMsg, fmtBytes, fmtTime, downloadBlob, copy, type Mount } from '../ui';
import { linuxBanner } from '../linux';
import { TROUBLE_403, YTDLP_FILES, YTDLP_RELEASES, needsHint, pickYtdlp, runHint, ytdlpUrl } from '../lib/ytdlp';
import { finishRecording } from '../lib/aac';
import { parseTime, parseYouTube, parseLink, hms, type Link } from '../lib/ytclip';
import { DEFAULT_SAVE, JOB_GROUPS, JOB_NAME, plan, relevant, line, shScript, batScript, type Job, type Save, type Input, type Plan } from '../lib/ytcmds';
import './youtube.css';
export { parseTime, parseYouTube, hms };

/** Kept while the page is open (another tab and back: as it was); nothing is stored. */
const memo = { link: '', job: 'clip' as Job, f: {} as Record<string, string | boolean>, save: { ...DEFAULT_SAVE } as Save };

/** Quick choices: a job with its options. */
const PRESETS: Array<{ label: string; icon: string; job: Job; f?: Record<string, string | boolean>; save?: Partial<Save> }> = [
  { label: 'Shorts clip (9 : 16)', icon: 'Smartphone', job: 'vertical', f: { frame: 'blur' }, save: { what: 'video' } },
  { label: 'Podcast as MP3', icon: 'Podcast', job: 'whole', save: { what: 'audio', aq: 'mp3', embed: true } },
  { label: '1080p for editing', icon: 'Clapperboard', job: 'whole', save: { what: 'video', vq: '1080', editor: true } },
  { label: 'Split into 20-minute parts', icon: 'Scissors', job: 'parts', f: { by: 'length', minutes: '20' } },
  { label: 'Split by chapters', icon: 'ListOrdered', job: 'chapters' },
  { label: 'Subtitles as text', icon: 'Captions', job: 'subs', f: { langs: 'en', auto: true, subFormat: 'srt' } },
  { label: 'Keep a channel in step', icon: 'RefreshCw', job: 'channel', f: { latest: '0', archive: true } },
];

/** Where a downloaded file can go next on this site (including direct FFmpeg task hand-offs via #/ffmpeg?job=…). */
function thenFor(job: Job, s: Save): Array<[string, string]> {
  if (job === 'subs') return [['subsync', 'Subtitle Sync']];
  if (job === 'thumb' || job === 'frame') return [['image', 'Image Editor'], ['caption', 'Text on Image'], ['socialsizer', 'Social Media Sizer']];
  if (job === 'info' || job === 'check') return [];
  if (job === 'vertical') return [['video', 'Video Compressor'], ['gif', 'GIF Maker'], ['ffmpeg?job=progressbar', 'FFmpeg: Shorts progress bar'], ['ffmpeg?job=tiktokcaps', 'FFmpeg: TikTok captions'], ['ffmpeg?job=loudnorm', 'FFmpeg: −14 LUFS loudness'], ['ffmpeg', 'FFmpeg']];
  if (s.what === 'audio') return [['noise', 'Noise Remover'], ['pitch', 'Pitch & Speed'], ['audio', 'Audio Recorder (trim, fade, MP3)'], ['ffmpeg?job=loudnorm', 'FFmpeg: Normalise loudness'], ['ffmpeg?job=ringtone', 'FFmpeg: Ringtone']];
  return [['video', 'Video Compressor'], ['gif', 'GIF Maker'], ['faceblur', 'Video Face Blur'], ['bestshot', 'Best Shot from a Video'], ['lecture', 'Lecture Video → Slides'], ['ffmpeg?job=jumpcut', 'FFmpeg: Jump cuts'], ['ffmpeg?job=voicepolish', 'FFmpeg: Voice polish'], ['ffmpeg?job=platform', 'FFmpeg: Platform preset'], ['ffmpeg', 'FFmpeg']];
}

/** A time box: a time (1:02, 1:02:03, 62, 1m2s), or a YouTube link copied at that moment (its ?t=). */
function timeIn(text: string, link: Link | null, name: string): { t: number; err: string } {
  const s = text.trim();
  if (!s) return { t: NaN, err: '' };
  if (/youtu\.?be|youtube\.com/i.test(s)) {
    const l = parseLink(s);
    if (!l || l.kind !== 'video') return { t: NaN, err: `The ${name} is not a link to a YouTube video.` };
    if (link?.kind === 'video' && l.id !== link.id) return { t: NaN, err: `The ${name} link is for another video.` };
    if (Number.isNaN(l.t)) return { t: NaN, err: `The ${name} link has no time in it: on YouTube use Share → “Start at”, or right-click the video → “Copy video URL at current time”.` };
    return { t: l.t, err: '' };
  }
  const t = parseTime(s);
  return { t, err: Number.isNaN(t) ? `The ${name} is not a time — write it as 1:02, 1:02:03 or 62.` : '' };
}

/** The job's fields as ytcmds takes them; `err` for a time box that cannot be read. */
function readInput(link: Link | null): { inp: Input; err: string } {
  const f = memo.f, linkT = link?.kind === 'video' ? link.t : NaN;
  const str = (k: string, d = '') => (typeof f[k] === 'string' ? (f[k] as string) : d);
  const bool = (k: string, d: boolean) => (typeof f[k] === 'boolean' ? (f[k] as boolean) : d);
  const num = (k: string, d: number) => { const s = str(k).trim(); return s === '' ? d : Number(s); };
  let err = '';
  const tt = (k: string, name: string, fallback: number) => { const r = timeIn(str(k), link, name); if (r.err && !err) err = r.err; return str(k).trim() ? r.t : fallback; };
  const inp: Input = { link };
  switch (memo.job) {
    case 'clip': case 'vertical':
      inp.start = tt('start', 'start', Number.isNaN(linkT) ? 0 : linkT); inp.end = tt('end', 'end', NaN);
      inp.frame = (str('frame') || 'blur') as Input['frame']; inp.captions = bool('captions', false); inp.lang = str('lang', 'en');
      break;
    case 'around': case 'frame': inp.at = tt('at', 'moment', linkT); inp.before = num('before', 30); inp.after = num('after', 30); break;
    case 'clips': inp.list = str('list'); break;
    case 'parts':
      inp.by = (str('by') || 'length') as Input['by']; inp.minutes = num('minutes', 20); inp.count = num('count', 4);
      inp.length = tt('length', 'length', NaN); inp.method = (str('method') || 'each') as Input['method'];
      break;
    case 'subs': inp.langs = str('langs', 'en'); inp.auto = bool('auto', true); inp.subFormat = (str('subFormat') || 'srt') as Input['subFormat']; break;
    case 'thumb': inp.allThumbs = bool('allThumbs', false); break;
    case 'info': inp.desc = bool('desc', true); inp.json = bool('json', true); inp.comments = (str('comments') || 'none') as Input['comments']; break;
    case 'playlist': inp.items = str('items'); inp.archive = bool('archive', false); break;
    case 'channel': inp.tab = (str('tab') || 'videos') as Input['tab']; inp.latest = num('latest', 10); inp.since = str('since'); inp.archive = bool('archive', false); break;
    case 'many': inp.links = str('links'); break;
  }
  return { inp, err };
}

const slug = (link: Link | null) => !link ? 'links' : link.kind === 'video' ? link.id : link.kind === 'playlist' ? link.list : link.name.replace(/^@/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-');

export const mount: Mount = (root) => {
  // ------------------------------------------------------------------ the link
  const linkIn = input({ placeholder: 'https://youtu.be/…  ·  a playlist  ·  a channel (@name)', value: memo.link, onInput: (v) => { memo.link = v; if (switchFor(parseLink(v))) rebuild(); else render(); } }) as HTMLInputElement;
  linkIn.setAttribute('aria-label', 'YouTube link');
  const linkLine = h('div', { class: 'muted small yt-linkline', 'aria-live': 'polite' });
  /** A playlist or a channel pasted while a job for something else is chosen: the job that fits it (true: switched). */
  let switched = '';
  function switchFor(l: Link | null): boolean {
    switched = '';
    if (l?.kind === 'playlist' && !['playlist', 'many', 'check'].includes(memo.job)) { memo.job = 'playlist'; switched = JOB_NAME.playlist; }
    else if (l?.kind === 'channel' && !['channel', 'many', 'check'].includes(memo.job)) { memo.job = 'channel'; switched = JOB_NAME.channel; }
    if (switched) jobSel.value = memo.job;
    return !!switched;
  }

  // ------------------------------------------------------------------ the job
  const jobSel = h('select', { class: 'input select' }, JOB_GROUPS.map(([g, jobs]) => h('optgroup', { label: g }, jobs.map(([v, l]) => h('option', { value: v }, l))))) as HTMLSelectElement;
  jobSel.value = memo.job;
  jobSel.addEventListener('change', () => { memo.job = jobSel.value as Job; switched = ''; rebuild(); });
  const presetRow = h('div', { class: 'yt-presets', role: 'group', 'aria-label': 'Quick choices' }, PRESETS.map((p) => button(p.label, () => {
    // a quick choice gives the same commands whatever was chosen before: Save as from its defaults (the browser sign-in and the
    // file names kept — the reader's own), then the choice's own options
    memo.job = p.job; Object.assign(memo.f, p.f || {});
    Object.assign(memo.save, { ...DEFAULT_SAVE, cookies: memo.save.cookies, names: memo.save.names }, p.save || {});
    jobSel.value = memo.job; switched = ''; rebuild();
  }, { icon: p.icon, small: true })));

  // the job's own fields (built from memo; a control writes memo and draws the commands again)
  /** A box named by its label alone (not the hint too, as a <label> round both would), the hint its description. */
  const named = (k: string, label: string, el: HTMLInputElement, hint?: string, name = label) => {
    el.setAttribute('aria-label', name);
    const f = field(label, el, hint), hs = f.querySelector('.field-hint');
    if (hs) { hs.id = `yt-hint-${k}`; el.setAttribute('aria-describedby', hs.id); }
    return f;
  };
  const T = (k: string, label: string, placeholder: string, hint?: string, name = label) =>
    named(k, label, input({ placeholder, value: typeof memo.f[k] === 'string' ? (memo.f[k] as string) : '', onInput: (v) => { memo.f[k] = v; render(); } }), hint, name);
  const N = (k: string, label: string, def: number, hint?: string, min = 0) =>
    named(k, label, input({ type: 'number', min, step: 'any', value: typeof memo.f[k] === 'string' ? (memo.f[k] as string) : String(def), onInput: (v) => { memo.f[k] = v; render(); } }), hint);
  const B = (k: string, label: string, def: boolean, after = render) => toggle(label, typeof memo.f[k] === 'boolean' ? (memo.f[k] as boolean) : def, (v) => { memo.f[k] = v; after(); });
  const SEG = <V extends string>(k: string, label: string, options: Array<[V, string]>, def: V, after = render) =>
    field(label, segmented<V>(options, ((typeof memo.f[k] === 'string' ? memo.f[k] : '') || def) as V, (v) => { memo.f[k] = v; after(); }));
  const TA = (k: string, label: string, placeholder: string, rows = 7) => field(label, textarea({ value: typeof memo.f[k] === 'string' ? (memo.f[k] as string) : '', placeholder, rows, mono: true, onInput: (v) => { memo.f[k] = v; render(); } }));
  const timesLine = h('div', { class: 'muted small yt-times', 'aria-live': 'polite' });
  const timeHint = 'A time (1:02, 1:02:03, 62) — or the link copied at that moment: on YouTube, Share → “Start at”, or right-click the video → “Copy video URL at current time”.';
  const panel = h('div', { class: 'stack' });
  function buildPanel() {
    const j = memo.job, row = (...c: HTMLElement[]) => h('div', { class: 'row' }, ...c);
    const startEnd = () => { // one hint under both boxes, the description of each
      const r = row(T('start', 'Start', '1:02 — empty: the time in the link', undefined, 'Start time'), T('end', 'End', '1:30 — or the link copied at the end', undefined, 'End time'));
      r.querySelectorAll('input').forEach((i) => i.setAttribute('aria-describedby', 'yt-hint-times'));
      return [r, h('div', { class: 'field-hint', id: 'yt-hint-times' }, timeHint), timesLine];
    };
    const parts: HTMLElement[] =
      j === 'clip' ? startEnd()
        : j === 'clips' ? [TA('list', 'Times, one a line', '0:00 Intro\n1:30 Setting up\n5:02 The first tip\n…or ranges: 1:02-1:30 Funny bit\n(a chapter list from the description works; each time runs to the next)')]
          : j === 'around' ? [T('at', 'The moment', '12:34 — empty: the time in the link', timeHint), row(N('before', 'Seconds before', 30), N('after', 'Seconds after', 30))]
            : j === 'vertical' ? [...startEnd(), SEG('frame', 'Fill the 9 : 16 frame with', [['blur', 'A blurred copy (whole picture)'], ['crop', 'The middle, cropped'], ['bars', 'Black bars (whole picture)']], 'blur'),
              B('captions', 'Burn in the captions (YouTube’s subtitles or automatic captions)', false, rebuild), ...(memo.f.captions === true ? [T('lang', 'Captions language', 'en', 'A code: en, en-US, hi, es … (“Check first” lists them)')] : [])]
              : j === 'parts' ? [SEG('by', 'Split', [['length', 'By length'], ['count', 'Into a number of parts']], 'length', rebuild),
                memo.f.by === 'count' ? N('count', 'How many parts', 4, '2 to 500', 2) : N('minutes', 'Minutes each part', 20, 'The last part is what is left'),
                T('length', 'The video’s length', '1:02:05', 'Under the video on YouTube — or “Check first” prints it. Not needed to download once and split by length.'),
                SEG('method', 'How', [['each', 'Download each part on its own'], ['once', 'Download once, then split with ffmpeg']], 'each')]
                : j === 'chapters' ? [note('Each chapter becomes a file of its own, in a folder named after the video — the chapters YouTube shows (from the timestamps in the description).', 'info')]
                  : j === 'whole' ? [note('The whole video, or only its sound: choose in “Save as” below.', 'info')]
                    : j === 'subs' ? [T('langs', 'Languages', 'en', 'Codes apart by commas: en, hi, fr — or “all”'), B('auto', 'Use YouTube’s automatic captions where there are no subtitles', true), SEG('subFormat', 'Format', [['srt', 'SRT'], ['vtt', 'WebVTT']], 'srt')]
                      : j === 'thumb' ? [B('allThumbs', 'Every size YouTube has (not only the largest)', false)]
                        : j === 'frame' ? [T('at', 'The moment', '12:34 — empty: the time in the link', timeHint)]
                          : j === 'info' ? [B('desc', 'The description (.description)', true), B('json', 'The details: title, date, tags, chapters … (.info.json)', true), SEG('comments', 'Comments', [['none', 'None'], ['top', 'The top 100'], ['all', 'Every comment']], 'none')]
                            : j === 'playlist' ? [T('items', 'Items', 'empty: all', '1-10, or 1,3,5-8, or :20 (the first 20)'), B('archive', 'Remember what was downloaded (archive.txt) — run it again later for only the new ones', false)]
                              : j === 'channel' ? [SEG('tab', 'Which', [['videos', 'Videos'], ['shorts', 'Shorts'], ['streams', 'Live streams']], 'videos'),
                                row(N('latest', 'The newest', 10, '0 for all of them'), field('Since (optional)', input({ type: 'date', value: typeof memo.f.since === 'string' ? memo.f.since : '', onInput: (v) => { memo.f.since = v; render(); } }))),
                                B('archive', 'Remember what was downloaded (archive.txt) — run it again later for only the new ones', false)]
                                : j === 'many' ? [TA('links', 'Links, one a line', 'https://youtu.be/…\nhttps://www.youtube.com/playlist?list=…\n@channel\n(words round them are fine: “Part 2: https://…”)')]
                                  : [note('Prints what the video has before you download anything: every format with its size, the length, and the subtitle languages. For a playlist or a channel: its videos, numbered.', 'info')];
    panel.replaceChildren(...parts);
  }

  // ------------------------------------------------------------------ save as (only what the job takes)
  const sv = memo.save;
  const saveRows: Record<keyof Save, HTMLElement> = {
    what: field('Save', segmented<Save['what']>([['video', 'Video'], ['audio', 'Sound only']], sv.what, (v) => { sv.what = v; render(); })),
    vq: field('Video quality', select<Save['vq']>([['best', 'The best there is'], ['2160', 'Up to 4K (2160p)'], ['1440', 'Up to 1440p'], ['1080', 'Up to 1080p'], ['720', 'Up to 720p'], ['480', 'Up to 480p']], sv.vq, (v) => { sv.vq = v; render(); })),
    editor: toggle('For editing: H.264 and AAC (Premiere, DaVinci Resolve, older TVs and phones; up to 1080p)', sv.editor, (v) => { sv.editor = v; render(); }),
    aq: field('Sound format', select<Save['aq']>([['mp3', 'MP3, best quality'], ['mp3-320', 'MP3, 320 kbit/s'], ['mp3-192', 'MP3, 192 kbit/s'], ['m4a', 'M4A (AAC) as YouTube has it — no re-encoding'], ['opus', 'Opus as YouTube has it — no re-encoding'], ['wav', 'WAV (for editing)']], sv.aq, (v) => { sv.aq = v; render(); })),
    exact: toggle('Exact cuts (the edges are re-encoded — slower)', sv.exact, (v) => { sv.exact = v; render(); }),
    sponsor: field('SponsorBlock', select<Save['sponsor']>([['off', 'Off'], ['cut', 'Cut out sponsors and self-promotion'], ['more', 'Cut out sponsors, intros, outros, reminders and previews'], ['mark', 'Mark them as chapters (cut nothing)']], sv.sponsor, (v) => { sv.sponsor = v; render(); }), 'The parts viewers marked, from SponsorBlock’s database'),
    embed: toggle('Embed the details: title, date, chapters, the thumbnail as cover', sv.embed, (v) => { sv.embed = v; render(); }),
    cookies: field('Your browser’s sign-in', select<Save['cookies']>([['', 'Not used'], ['firefox', 'From Firefox'], ['chrome', 'From Chrome'], ['edge', 'From Edge'], ['brave', 'From Brave'], ['safari', 'From Safari']], sv.cookies, (v) => { sv.cookies = v; render(); }),
      'For age-restricted, members-only or private videos. Firefox works best (Chrome and Edge on Windows lock their cookies: close the browser first).'),
    names: field('File names', select<Save['names']>([['title', 'The title'], ['date', 'The date, then the title'], ['channel', 'In a folder for the channel']], sv.names, (v) => { sv.names = v; render(); })),
  };
  const saveCard = card('Save as', stack(
    h('div', { class: 'yt-save' }, ...(['what', 'vq', 'aq', 'sponsor', 'names', 'cookies'] as const).map((k) => saveRows[k])),
    h('div', { class: 'yt-save-toggles' }, ...(['editor', 'exact', 'embed'] as const).map((k) => saveRows[k]))));

  // ------------------------------------------------------------------ the commands
  const problemBox = h('div', { class: 'yt-problem', 'aria-live': 'polite' });
  const cmdList = h('ol', { class: 'yt-cmds' });
  const notesBox = h('div', { class: 'stack yt-notes' });
  const thenBox = h('div', { class: 'yt-then' });
  let cur: Plan = { cmds: [], notes: [] };
  const fileName = (ext: string) => `youtube-${memo.job}-${slug(parseLink(memo.link))}.${ext}`;
  const title = () => `${JOB_NAME[memo.job]} — ${memo.link.trim() || 'links'}`;
  const copyAll = button('Copy all', () => copy(cur.cmds.map(line).join('\n')), { icon: 'Copy' });
  const saveSh = button('Script for Linux / macOS (.sh)', () => downloadBlob(new Blob([shScript(cur, title())], { type: 'text/plain' }), fileName('sh')), { icon: 'FileCode', title: 'A bash script: put it in the folder where the files should go, then run: bash "file.sh"' });
  const saveBat = button('Script for Windows (.bat)', () => downloadBlob(new Blob([batScript(cur, title())], { type: 'text/plain' }), fileName('bat')), { icon: 'FileCode', title: 'Put it in the folder where the files should go (with yt-dlp.exe, or yt-dlp installed), then double-click it' });
  const saveLinks = button('Save links.txt', () => cur.files?.[0] && downloadBlob(new Blob([cur.files[0].text], { type: 'text/plain' }), 'links.txt'), { icon: 'Download' });
  const cmdButtons = h('div', { class: 'row' }, copyAll, saveSh, saveBat, saveLinks);
  const cmdCard = card('Commands — run them on your computer', stack(problemBox, cmdList, cmdButtons, notesBox, thenBox,
    note('Open a terminal in the folder where the files should go (Windows: in File Explorer, type cmd in the address bar and press Enter; Linux and macOS: Terminal) and paste the commands — or save a script and run it there. Running them again skips what is already downloaded.', 'info'),
    note(h('span', null, 'Needs ', h('strong', null, 'yt-dlp'), ', ', h('strong', null, 'ffmpeg'), ' and ', h('strong', null, 'Deno'), ' (a JavaScript runtime: yt-dlp runs YouTube’s player code with it) on the computer — Windows: winget install yt-dlp.yt-dlp, winget install Gyan.FFmpeg and winget install DenoLand.Deno · Linux: the newest yt-dlp from the button below, your ffmpeg package and Deno (curl -fsSL https://deno.land/install.sh | sh) · Android: Termux (pkg install python ffmpeg nodejs, pip install "yt-dlp[default]", and add --js-runtimes node to each command).'), 'info'),
    note(TROUBLE_403, 'warn')));

  function drawPlan(p: Plan) {
    cur = p;
    problemBox.replaceChildren(...(p.problem ? [note(p.problem, /^(Paste|Enter|Choose|Now)\b/.test(p.problem) ? 'info' : 'warn')] : []));
    cmdList.replaceChildren(...p.cmds.map((c, i) => {
      const l = line(c);
      return h('li', { class: 'yt-cmd' },
        h('div', { class: 'yt-cmd-head' }, h('span', { class: 'yt-cmd-label' }, c.label), button('', () => copy(l), { icon: 'Copy', small: true, title: `Copy command ${i + 1}` })),
        h('pre', { class: 'yt-cmd-line' }, l));
    }));
    cmdList.hidden = !p.cmds.length;
    const runnable = p.cmds.length > 0;
    copyAll.hidden = !runnable; saveSh.hidden = !runnable; saveBat.hidden = !runnable; saveLinks.hidden = !p.files?.length;
    copyAll.setLabel(p.cmds.length > 1 ? `Copy all ${p.cmds.length} commands` : 'Copy the command');
    notesBox.replaceChildren(...p.notes.map((n) => note(n, 'info')));
    const then = p.problem ? [] : thenFor(memo.job, memo.save);
    thenBox.replaceChildren(...(then.length ? [h('span', { class: 'muted small' }, 'Then, with the file on your computer:'), ...then.map(([id, label]) => h('a', { class: 'btn btn-ghost btn-sm', href: `#/${id}` }, label))] : []));
  }

  // ------------------------------------------------------------------ record in the browser (a clip only)
  let clip: { id: string; start: number; end: number } | null = null;
  const ORIGIN = 'https://www.youtube-nocookie.com';
  let frame: HTMLIFrameElement | null = null, playerTime = 0, playerState = -1, ready = false, onInfo: (() => void) | null = null;
  let rec: MediaRecorder | null = null, stream: MediaStream | null = null, outBlob: Blob | null = null, outUrl = '', loadedId = '', recording = false;
  const playerBox = h('div', { class: 'yt-player' });
  const recStatus = h('div', { class: 'muted small', 'aria-live': 'polite' });
  const result = h('div', { class: 'stack' });
  const send = (func: string, args: any[] = []) => frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), ORIGIN);
  const onMessage = (e: MessageEvent) => {
    if (e.origin !== ORIGIN || e.source !== frame?.contentWindow) return;
    let d: any; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    if (d.event === 'onReady' || d.event === 'initialDelivery') ready = true;
    if (d.event === 'onError') { recStatus.textContent = `The player reports error ${d.info}: ${[101, 150, 152].includes(+d.info) ? 'the owner does not allow this video to be embedded — use the yt-dlp command.' : 'video unavailable.'}`; }
    const info = d.info || {};
    if (typeof info.currentTime === 'number') playerTime = info.currentTime;
    if (typeof info.playerState === 'number') playerState = info.playerState;
    if (d.event === 'onStateChange' && typeof d.info === 'number') playerState = d.info;
    onInfo?.();
  };
  addEventListener('message', onMessage);
  function loadPlayer() {
    if (!clip) return;
    clear();
    frame = h('iframe', {
      src: `${ORIGIN}/embed/${clip.id}?enablejsapi=1&start=${Math.floor(clip.start)}&rel=0&playsinline=1&modestbranding=1&origin=${encodeURIComponent(location.origin)}`,
      title: 'YouTube video player', allow: 'autoplay; encrypted-media; picture-in-picture', referrerpolicy: 'strict-origin-when-cross-origin', allowfullscreen: true, class: 'yt-frame',
    }) as HTMLIFrameElement;
    frame.addEventListener('load', () => { // ask the player to report its time and state (the IFrame API's "listening" handshake)
      ready = false;
      const hello = () => frame?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), ORIGIN);
      hello(); let n = 0; const iv = window.setInterval(() => { if (ready || ++n > 40 || !frame) clearInterval(iv); else hello(); }, 250);
    });
    playerBox.replaceChildren(frame); loadedId = clip.id;
    recBtn.hidden = false; loadBtn.hidden = true;
    recStatus.textContent = 'Player loaded from youtube-nocookie.com. Press “Record clip”, then share THIS tab when Chrome asks.';
  }
  const clear = () => { frame?.remove(); frame = null; ready = false; playerState = -1; };
  const waitFor = (cond: () => boolean, ms: number) => new Promise<boolean>((res) => {
    if (cond()) return res(true);
    const t = window.setTimeout(() => { onInfo = null; res(false); }, ms);
    onInfo = () => { if (cond()) { clearTimeout(t); onInfo = null; res(true); } };
  });
  async function record() {
    if (!clip || !frame || recording) return; // a second press started a second recording
    recording = true; recBtn.disabled = true;
    try { await recordClip({ ...clip }); } finally { recording = false; recBtn.disabled = false; }
  }
  /** c: the clip as it was when recording started (editing the times meanwhile changed where it stopped and its name) */
  async function recordClip(clip: { id: string; start: number; end: number }) {
    if (clip.id !== loadedId) { recStatus.textContent = 'The player shows another video: load the player again.'; return; }
    if (!ready && !(await waitFor(() => ready, 8000))) { recStatus.textContent = 'The player did not answer. Reload the player (or use the yt-dlp command).'; return; }
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: { suppressLocalAudioPlayback: false } as any, preferCurrentTab: true, selfBrowserSurface: 'include' } as any);
    } catch (e: any) { if (e?.name !== 'NotAllowedError') toast(errMsg(e), 'err'); return; }
    const track = stream.getVideoTracks()[0] as any;
    let cropped = false;
    try { if ((window as any).CropTarget && track.cropTo) { await track.cropTo(await (window as any).CropTarget.fromElement(playerBox)); cropped = true; } } catch { /* not a capture of this tab */ }
    const mime = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/webm;codecs=vp9,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const chunks: Blob[] = [];
    send('mute'); send('seekTo', [clip.start, true]); send('playVideo'); // muted while seeking so the start is clean
    recStatus.textContent = `Seeking to ${hms(clip.start)}…`;
    if (!(await waitFor(() => playerState === 1 && playerTime >= clip.start - 0.5 && playerTime < clip.start + 2, 20000))) { recStatus.textContent = 'The video did not start (ad, age check or sign-in?). Start it by hand once, then try again.'; stopStream(); return; }
    send('pauseVideo'); send('seekTo', [clip.start, true]); send('unMute');
    await new Promise((r) => setTimeout(r, 400));
    rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((r) => (rec!.onstop = r));
    rec.start(500); send('playVideo');
    const tick = window.setInterval(() => { recStatus.textContent = `Recording ${hms(Math.max(clip.start, playerTime))} → ${hms(clip.end)}${cropped ? '' : ' (not cropped: share THIS tab to record only the player)'}…`; if (playerTime >= clip.end || !stream?.active) finish(); }, 100);
    const finish = () => { clearInterval(tick); if (rec?.state === 'recording') { send('pauseVideo'); rec.stop(); } };
    await done; clearInterval(tick);
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';
    const blob = await finishRecording(new Blob(chunks, { type: `video/${ext}` }), ext); // duration index; an MP4's sound as AAC
    stopStream(); rec = null;
    outBlob = blob; URL.revokeObjectURL(outUrl); outUrl = URL.createObjectURL(blob);
    const v = h('video', { src: outUrl, controls: true, class: 'vid-prev' });
    result.replaceChildren(h('div', { class: 'vid-big' }, fmtBytes(blob.size)), h('div', { class: 'muted small' }, `${hms(clip.start)}–${hms(clip.end)} · ${ext.toUpperCase()}${cropped ? ' · cropped to the player' : ' · NOT cropped (something other than this tab was shared)'}`), v,
      h('div', { class: 'row' }, button('Download', () => downloadBlob(outBlob!, `youtube-${clip.id}-${hms(clip.start).replace(/:/g, '.')}.${ext}`), { icon: 'Download', variant: 'primary' })));
    recStatus.textContent = 'Done.';
  }
  const stopStream = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };
  const loadBtn = button('Load the player', () => loadPlayer(), { icon: 'Play', variant: 'primary' });
  const recBtn = button('Record clip', () => record(), { icon: 'Circle', variant: 'primary' }); recBtn.hidden = true;
  const recCard = card('Or record the clip in this browser', stack(
    note('Plays the clip in YouTube’s privacy-enhanced player and records it in real time. Chrome asks to share this tab — choose it. Ads may appear; some videos cannot be embedded.', 'info'),
    playerBox, recStatus, h('div', { class: 'row' }, loadBtn, recBtn), result));

  // ------------------------------------------------------------------ drawing
  function render() {
    const link = parseLink(memo.link);
    linkLine.textContent = memo.job === 'many' ? '“Many links at once” takes the links in the box below — this one is not used.'
      : !memo.link.trim() ? ''
      : !link ? 'Not a YouTube link — a video, a playlist or a channel (youtube.com/@name).'
        : `${link.kind === 'video' ? `A video — ${link.id}${Number.isNaN(link.t) ? '' : `, at ${hms(link.t)}`}${link.list ? ' (opened from a playlist)' : ''}`
          : link.kind === 'playlist' ? `A playlist — ${link.list}${link.music ? ' (YouTube Music)' : ''}` : `A channel — ${link.name}${link.tab ? ` (${link.tab})` : ''}`}${switched ? ` · switched to “${switched}”` : ''}`;
    const { inp, err } = readInput(link);
    const p: Plan = err ? { cmds: [], notes: [], problem: err } : plan(memo.job, inp, memo.save);
    drawPlan(p);
    const rel = relevant(memo.job, memo.save, inp);
    for (const k of Object.keys(saveRows) as Array<keyof Save>) saveRows[k].hidden = !rel[k];
    // the clip's times, and the recorder (a clip of a video)
    const timed = memo.job === 'clip' || memo.job === 'vertical';
    clip = null;
    if (timed) {
      const start = inp.start ?? NaN, end = inp.end ?? NaN;
      timesLine.textContent = link?.kind !== 'video' ? '' : err || (Number.isNaN(end) ? (memo.job === 'clip' ? 'Now the end: a time, or paste the link copied at the end of the clip.' : 'Now the end time.') : end <= start ? 'The end must be after the start.' : `Video ${link.id} · from ${hms(start)} to ${hms(end)} (${fmtTime(end - start)})`);
      if (link?.kind === 'video' && !err && start >= 0 && end > start) clip = { id: link.id, start, end };
    }
    if (frame && clip && loadedId !== clip.id) { clear(); recBtn.hidden = true; loadBtn.hidden = false; recStatus.textContent = 'Another video: load its player.'; } // it recorded the old video
    recCard.hidden = memo.job !== 'clip' || !clip;
  }
  /** The job's fields again (another job, a preset), then the commands. */
  function rebuild() {
    buildPanel();
    for (const [k, el] of Object.entries(saveRows) as Array<[keyof Save, HTMLElement]>) { // a preset may have changed a Save option
      const v = memo.save[k];
      const sel = el.querySelector('select'); if (sel) sel.value = String(v);
      const cb = el.querySelector('input[type=checkbox]') as HTMLInputElement | null; if (cb) cb.checked = !!v;
      const seg = el.querySelector('.seg') as any; if (seg && 'value' in seg) seg.value = v;
    }
    render();
  }

  // ------------------------------------------------------------------ get yt-dlp
  // "Download the latest yt-dlp": a link to yt-dlp's GitHub releases (always the newest); the file for this computer
  // first — Chromium tells the architecture (ARM) a moment later
  const ytMain = h('a', { class: 'btn btn-primary', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer' });
  const ytHint = h('div', { class: 'muted small' });
  const ytNeeds = h('div', { class: 'muted small' }); // what else it needs for YouTube (Deno; why not apt's copy)
  const showYt = (arch = '', bitness = '') => {
    const f = pickYtdlp(navigator.userAgent, arch, bitness);
    ytMain.setAttribute('href', ytdlpUrl(f.file)); ytMain.dataset.file = f.file;
    ytMain.textContent = `Download latest yt-dlp — ${f.system} (${f.file})`;
    ytHint.textContent = runHint(f);
    ytNeeds.textContent = needsHint(f);
  };
  showYt();
  (navigator as any).userAgentData?.getHighEntropyValues?.(['architecture', 'bitness']).then((v: any) => showYt(v?.architecture || '', v?.bitness || '')).catch(() => {});
  const ytCard = card('Get yt-dlp — the newest version, from GitHub', stack(
    h('div', { class: 'row' }, ytMain), ytHint, ytNeeds,
    h('details', null, h('summary', null, 'Other systems'), h('ul', { class: 'ytdlp-files' }, ...YTDLP_FILES.map((f) =>
      h('li', null, h('a', { href: ytdlpUrl(f.file), rel: 'noopener noreferrer', referrerpolicy: 'no-referrer' }, f.file), ` — ${f.system}, ${f.note}`)))),
    note(h('span', null, 'Your browser downloads it straight from yt-dlp’s own releases on GitHub (', h('a', { href: YTDLP_RELEASES, target: '_blank', rel: 'noopener noreferrer' }, 'github.com/yt-dlp/yt-dlp'), ') — always the latest release. This page itself fetches nothing. For merging the best video with its sound yt-dlp also needs ffmpeg (Windows: winget install Gyan.FFmpeg).'), 'info')));

  root.append(
    card('YouTube link', stack(field('A video, a playlist or a channel', linkIn), linkLine)),
    card('What to make', stack(presetRow, field('Job', jobSel), panel)),
    saveCard, cmdCard, recCard, ytCard,
    ...[linuxBanner()].filter((x): x is HTMLElement => !!x),
    note('A web page cannot download from YouTube itself (YouTube does not allow it across sites): this tab writes the commands for your computer. Respect the creator’s rights: download only what you may use.', 'info'));
  switchFor(parseLink(memo.link));
  rebuild();
  return () => { removeEventListener('message', onMessage); rec?.state === 'recording' && rec.stop(); stopStream(); clear(); URL.revokeObjectURL(outUrl); };
};
