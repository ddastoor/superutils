// YouTube Clip's commands (src/lib/ytcmds.ts): links and lists as people paste them, every job's commands, and what
// the tab writes held to the programs that will read it —
// - yt-dlp itself (tests/lib/ytdlp_check.py): its option parser, output templates, download ranges, match filters,
//   format sorter and post-processors read every yt-dlp command of every job (`pip install yt-dlp`, or
//   YTDLP_PYTHON=/path/to/python of a venv that has it — skipped with a note where missing);
// - bash runs the .sh with stand-ins for yt-dlp that write down what they were given and make the file the next step
//   reads, and the native ffmpeg runs every ffmpeg step on test media (skipped with a note where ffmpeg is missing);
// - the .bat is read back as cmd reads it (doubled %, ^ escapes, CRLF), as no cmd runs here.
import { spawnSync } from '../lib/child.mjs';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync, chmodSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default async (t, { load, root }) => {
  const Y = await load('/src/lib/ytcmds.ts');
  const { parseLink, hms } = await load('/src/lib/ytclip.ts');
  const ID = 'dQw4w9WgXcQ', W = `https://www.youtube.com/watch?v=${ID}`, PLID = 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf';
  const vid = parseLink(W), pl = parseLink(`https://www.youtube.com/playlist?list=${PLID}`), ch = parseLink('@veritasium');
  const S = (o = {}) => ({ ...Y.DEFAULT_SAVE, ...o });
  const lines = (p) => p.cmds.map(Y.line);

  // ---------------------------------------------------------------- links
  const LINKS = [
    [W, { kind: 'video', id: ID, t: NaN, list: '' }],
    [`https://www.youtube.com/watch?v=${ID}&list=${PLID}&index=3`, { kind: 'video', id: ID, t: NaN, list: PLID }],
    [`https://youtu.be/${ID}?si=abc&t=1m2s`, { kind: 'video', id: ID, t: 62, list: '' }],
    [`https://www.youtube.com/playlist?list=${PLID}`, { kind: 'playlist', list: PLID, music: false }],
    ['https://music.youtube.com/playlist?list=OLAK5uy_kXyz', { kind: 'playlist', list: 'OLAK5uy_kXyz', music: true }],
    ['https://www.youtube.com/@MrBeast', { kind: 'channel', path: '@MrBeast', name: '@MrBeast', tab: '' }],
    ['https://m.youtube.com/@MrBeast/shorts/', { kind: 'channel', path: '@MrBeast', name: '@MrBeast', tab: 'shorts' }],
    ['@veritasium', { kind: 'channel', path: '@veritasium', name: '@veritasium', tab: '' }],
    ['@veritasium/streams', { kind: 'channel', path: '@veritasium', name: '@veritasium', tab: 'streams' }],
    ['youtube.com/@caf%C3%A9-chan/videos', { kind: 'channel', path: '@café-chan', name: '@café-chan', tab: 'videos' }],
    ['https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA', { kind: 'channel', path: 'channel/UCX6OQ3DkcsbYNE6H8uQQuVA', name: 'UCX6OQ3DkcsbYNE6H8uQQuVA', tab: '' }],
    ['https://www.youtube.com/c/LinusTechTips/videos', { kind: 'channel', path: 'c/LinusTechTips', name: 'LinusTechTips', tab: 'videos' }],
    ['https://www.youtube.com/user/PewDiePie', { kind: 'channel', path: 'user/PewDiePie', name: 'PewDiePie', tab: '' }],
  ];
  for (const [u, want] of LINKS) t.eq(parseLink(u), want, `parseLink(${u})`);
  for (const u of ['https://www.youtube.com/', 'https://www.youtube.com/feed/subscriptions', 'https://www.youtube.com/playlist', 'https://www.youtube.com/playlist?list=x', '@ab', '@has space', 'https://vimeo.com/@someone',
    'https://www.youtube.com/channel/UCshort', 'https://www.youtube.com/results?search_query=x', 'https://www.youtube.com/watch?v=short', 'plain words', '']) t.eq(parseLink(u), null, `parseLink(${JSON.stringify(u)}) = null`);

  // ---------------------------------------------------------------- quoting and labels
  t.eq(Y.quote('-S'), '-S', 'a plain option is left bare');
  t.eq(Y.quote('dQw4w9WgXcQ-clip.mp4'), 'dQw4w9WgXcQ-clip.mp4', 'a plain file name is left bare');
  t.eq(Y.quote('res,ext:mp4:m4a'), '"res,ext:mp4:m4a"', 'a comma is quoted (PowerShell splits a bare a,b)');
  t.eq(Y.quote(':10'), '":10"', 'a leading colon is quoted');
  t.eq(Y.quote('=x'), '"=x"', 'a leading = is quoted (zsh reads =cmd)');
  t.eq(Y.quote(''), '""', 'an empty argument is two quotes');
  t.eq(Y.quote(W), `"${W}"`, 'a link is quoted (? and & are special)');
  t.eq(Y.quote('%(title)s.%(ext)s'), '"%(title)s.%(ext)s"', 'a template is quoted');
  t.throws(() => Y.quote('a"b'), 'an argument with a double quote is refused');
  t.eq(Y.safeLabel('Q&A: the "best" bit / part 2? 100% <yes>'), 'Q&A the best bit part 2 100 yes', 'safeLabel drops what a file name or a shell cannot take');
  t.eq(Y.safeLabel(`it's $HOME \`ls\` !! ^x`), "it's HOME ls x", 'safeLabel drops $, backtick, ! and ^');
  t.eq(Y.safeLabel('a'.repeat(80)).length, 60, 'safeLabel keeps 60 characters');
  t.eq(Y.safeLabel('Cafe\u0301 Übung'), 'Café Übung', 'safeLabel composes letters (NFC)');

  // ---------------------------------------------------------------- lists of times
  const pc = (s) => Y.parseClipList(s).clips.map((c) => [c.start, c.end, c.label]);
  t.eq(pc('0:00 Intro\n1:30 - Setting up\n• 5:02 The first tip\n12:45 The second tip (my favourite)\nOutro – 1:01:10'),
    [[0, 90, 'Intro'], [90, 302, 'Setting up'], [302, 765, 'The first tip'], [765, 3670, 'The second tip (my favourite)'], [3670, null, 'Outro']], 'a chapter list: each runs to the next, the last to the end');
  t.eq(pc('1:02-1:30 Funny bit\n2:00 to 2:30: Another\n3:00–3:10'), [[62, 90, 'Funny bit'], [120, 150, 'Another'], [180, 190, '']], 'ranges: -, to, an en dash');
  t.eq(pc(`https://youtu.be/${ID}?t=62 Great moment\nhttps://www.youtube.com/watch?v=${ID}&t=120s`), [[62, 120, 'Great moment'], [120, null, '']], 'timestamped links');
  t.eq(pc('1. 0:10 First\n2) 0:20 Second'), [[10, 20, 'First'], [20, null, 'Second']], 'numbering in front is ignored');
  t.eq(pc('5:00 C\n0:00 A\n2:00 B'), [[0, 120, 'A'], [120, 300, 'B'], [300, null, 'C']], 'times out of order are sorted');
  t.eq(pc('0:30 A\n0:30 B'), [[30, null, 'A']], 'the same moment twice is one clip');
  t.eq(pc('(1:05) Bracketed\nEnd bit [2:10]'), [[65, 130, 'Bracketed'], [130, null, 'End bit']], 'times in brackets');
  const sk = Y.parseClipList('just words\n0:10 ok\n9:99 not a time');
  t.eq([sk.clips.length, sk.skipped], [1, ['just words', '9:99 not a time']], 'lines without a time are named');
  t.eq(Y.parseClipList(Array.from({ length: 250 }, (_, i) => `${i}:00 x${i}`).join('\n')).clips.length, 200, 'at most 200 clips (minutes past 99 read too)');

  // ---------------------------------------------------------------- lists of links
  t.eq(Y.parseLinks(`https://youtu.be/${ID}\nPart 2: https://www.youtube.com/watch?v=aaaaaaaaaaa&t=5,\n(https://www.youtube.com/playlist?list=PLxyz12345)\n@veritasium and @MrBeast/shorts\nnot a link\nhttps://youtu.be/${ID}?si=zz`),
    { links: [W, 'https://www.youtube.com/watch?v=aaaaaaaaaaa', 'https://www.youtube.com/playlist?list=PLxyz12345', 'https://www.youtube.com/@veritasium', 'https://www.youtube.com/@MrBeast/shorts'], bad: ['not a link'] },
    'links with words and punctuation round them, several on a line, duplicates once');

  // ---------------------------------------------------------------- every job, as the tab shows it
  const SEC = '-S "res,ext:mp4:m4a" --merge-output-format mp4';
  const QW = `"${W}"`;
  t.eq(lines(Y.plan('clip', { link: vid, start: 62, end: 90 }, S())), [`yt-dlp --download-sections "*62-90" ${SEC} -o "%(title)s [1.02-1.30].%(ext)s" ${QW}`], 'clip');
  t.eq(lines(Y.plan('clip', { link: vid, start: 62.5, end: 3723.25 }, S({ exact: true, vq: '1080' }))), [`yt-dlp --download-sections "*62.5-3723.25" --force-keyframes-at-cuts -S "res:1080,ext:mp4:m4a" --merge-output-format mp4 -o "%(title)s [1.02.5-1.02.03.25].%(ext)s" ${QW}`], 'clip: exact, 1080p, fractions');
  t.eq(lines(Y.plan('around', { link: vid, at: 754 }, S())), [`yt-dlp --download-sections "*724-784" ${SEC} -o "%(title)s [around 12.34].%(ext)s" ${QW}`], 'around: 30 s each side');
  t.eq(lines(Y.plan('around', { link: vid, at: 10, before: 30, after: 5 }, S())), [`yt-dlp --download-sections "*0-15" ${SEC} -o "%(title)s [around 0.10].%(ext)s" ${QW}`], 'around: not before the start');
  t.eq(lines(Y.plan('clips', { link: vid, list: '0:00 Intro\n1:30 Main' }, S())), [
    `yt-dlp --download-sections "*0-90" ${SEC} -o "%(title)s - 01 Intro [0.00-1.30].%(ext)s" ${QW}`,
    `yt-dlp --download-sections "*90-inf" ${SEC} -o "%(title)s - 02 Main [1.30-end].%(ext)s" ${QW}`], 'clips from a chapter list');
  const vblur = Y.plan('vertical', { link: vid, start: 62, end: 90 }, S());
  t.eq(lines(vblur), [`yt-dlp --download-sections "*62-90" ${SEC} -o "${ID}-clip.%(ext)s" ${QW}`,
    `ffmpeg -hide_banner -y -i ${ID}-clip.mp4 -vf "${Y.verticalFilter('blur', null)}" -c:v libx264 -preset medium -crf 20 -c:a aac -b:a 160k -movflags +faststart "${ID} vertical [1.02-1.30].mp4"`], 'vertical: the clip, then ffmpeg');
  const vcap = Y.plan('vertical', { link: vid, start: 60, end: 63, frame: 'bars', captions: true, lang: 'en' }, S());
  t.eq(vcap.cmds.map((c) => c.args.slice(0, 7)), [['--write-subs', '--write-auto-subs', '--sub-langs', 'en', '--convert-subs', 'srt', '--skip-download'], ['--download-sections', '*60-63', '--force-keyframes-at-cuts', '-S', 'res,ext:mp4:m4a', '--merge-output-format', 'mp4'], ['-hide_banner', '-y', '-i', `${ID}-clip.mp4`, '-vf', Y.verticalFilter('bars', { file: `${ID}.en.srt`, start: 60 }), '-c:v']],
    'vertical with captions: the captions first, the clip cut exactly, the captions burned in at the clip’s start');
  t.ok(Y.verticalFilter('crop', { file: 'x.en.srt', start: 61.5 }).endsWith(",setpts=PTS+61.5/TB,subtitles=x.en.srt:force_style='Fontsize=13,Bold=1,Outline=2,Shadow=0,Alignment=2,MarginV=70',setpts=PTS-STARTPTS"), 'the captions’ times moved by the clip’s start');

  const p4 = Y.plan('parts', { link: vid, by: 'length', minutes: 20, length: 3725.5 }, S());
  t.eq(p4.cmds.map((c) => [c.args[1], c.args[c.args.indexOf('-o') + 1]]), [['*0-1200', '%(title)s - part 01 of 04 [0.00-20.00].%(ext)s'], ['*1200-2400', '%(title)s - part 02 of 04 [20.00-40.00].%(ext)s'], ['*2400-3600', '%(title)s - part 03 of 04 [40.00-1.00.00].%(ext)s'], ['*3600-inf', '%(title)s - part 04 of 04 [1.00.00-1.02.05.5].%(ext)s']], 'parts of 20 minutes: four, the last the remainder');
  t.ok(/^4 parts — the last is the remainder, 2:05\.5\./.test(p4.notes[0]), `the remainder said: ${p4.notes[0]}`);
  t.eq(Y.plan('parts', { link: vid, by: 'length', minutes: 20, length: 2400.5 }, S()).cmds.map((c) => c.args[1]), ['*0-1200', '*1200-inf'], 'a remainder under a second joins the last part');
  t.eq(Y.plan('parts', { link: vid, by: 'count', count: 3, length: 3725.5 }, S()).cmds.map((c) => c.args[1]), ['*0-1241.83', '*1241.83-2483.67', '*2483.67-inf'], 'three equal parts');
  t.eq(Y.plan('parts', { link: vid, by: 'count', count: 12, length: 600 }, S()).cmds.length, 12, 'twelve parts');
  t.eq(lines(Y.plan('parts', { link: vid, by: 'length', minutes: 20, method: 'once' }, S())), [`yt-dlp ${SEC} -o "${ID}.%(ext)s" ${QW}`,
    `ffmpeg -hide_banner -y -i ${ID}.mp4 -map "0:v?" -map "0:a?" -c copy -f segment -segment_time 1200 -reset_timestamps 1 -segment_start_number 1 "${ID} part %03d.mp4"`], 'parts once: the whole video, then the segment muxer (no length needed)');
  t.eq(lines(Y.plan('parts', { link: vid, by: 'count', count: 4, length: 3725.5, method: 'once' }, S({ what: 'audio', aq: 'm4a' }))), [`yt-dlp -f "ba[ext=m4a]/ba" -x --audio-format m4a -o "${ID}.%(ext)s" ${QW}`,
    `ffmpeg -hide_banner -y -i ${ID}.m4a -map 0:a -c copy -f segment -segment_times "931.38,1862.75,2794.13" -reset_timestamps 1 -segment_start_number 1 "${ID} part %02d.m4a"`], 'parts once of the sound, by number: the cuts listed (exactly 4 parts, whatever the file’s own length)');
  t.eq(Y.plan('parts', { link: vid, by: 'length', minutes: 20, length: 3725.5, method: 'once' }, S()).cmds[1].args.slice(12, 14), ['-segment_times', '1200,2400,3600'], 'parts once by length with the length known: the cuts listed');
  t.eq(Y.plan('parts', { link: vid, by: 'length', minutes: 20, length: 2400.5, method: 'once' }, S()).cmds[1].args.slice(12, 14), ['-segment_times', '1200'], 'parts once: a remainder under a second joins the last part');

  t.eq(lines(Y.plan('chapters', { link: vid }, S())), [`yt-dlp --split-chapters ${SEC} -o "%(title)s.%(ext)s" -o "chapter:%(title)s/%(section_number)02d - %(section_title)s.%(ext)s" ${QW}`], 'chapters');
  t.eq(lines(Y.plan('whole', { link: vid }, S({ what: 'audio' }))), [`yt-dlp -x --audio-format mp3 --audio-quality 0 -o "%(title)s.%(ext)s" ${QW}`], 'the sound as MP3');
  t.eq(lines(Y.plan('whole', { link: vid }, S({ editor: true, sponsor: 'cut', embed: true }))), [`yt-dlp -S "vcodec:h264,res,acodec:aac" --merge-output-format mp4 --sponsorblock-remove "sponsor,selfpromo" --embed-metadata --embed-chapters --embed-thumbnail -o "%(title)s.%(ext)s" ${QW}`], 'the whole video for editing, sponsors cut, details embedded');
  t.eq(lines(Y.plan('subs', { link: vid }, S())), [`yt-dlp --write-subs --write-auto-subs --sub-langs en --convert-subs srt --skip-download -o "%(title)s.%(ext)s" ${QW}`], 'subtitles');
  t.eq(lines(Y.plan('subs', { link: vid, langs: 'en, hi', auto: false, subFormat: 'vtt' }, S())), [`yt-dlp --write-subs --sub-langs "en,hi" --convert-subs vtt --skip-download -o "%(title)s.%(ext)s" ${QW}`], 'subtitles: two languages, no auto-captions, WebVTT');
  t.eq(lines(Y.plan('thumb', { link: vid }, S())), [`yt-dlp --write-thumbnail --convert-thumbnails jpg --skip-download -o "%(title)s.%(ext)s" ${QW}`], 'thumbnail');
  t.eq(lines(Y.plan('frame', { link: vid, at: 62 }, S())), [`yt-dlp --download-sections "*62-63" --force-keyframes-at-cuts -f "bv[ext=mp4]" -o "${ID}-frame.%(ext)s" ${QW}`, `ffmpeg -hide_banner -y -i ${ID}-frame.mp4 -frames:v 1 -q:v 2 "${ID} at 1.02.jpg"`], 'a still picture');
  t.eq(lines(Y.plan('info', { link: vid }, S())), [`yt-dlp --skip-download --write-description --write-info-json -o "%(title)s.%(ext)s" ${QW}`], 'description and details');
  t.eq(lines(Y.plan('info', { link: vid, desc: false, json: false, comments: 'top' }, S())), [`yt-dlp --skip-download --write-info-json --write-comments --extractor-args "youtube:comment_sort=top;max_comments=100,100,0,0" -o "%(title)s.%(ext)s" ${QW}`], 'the top comments (they go into the .info.json)');
  t.eq(lines(Y.plan('playlist', { link: pl, items: '1,3,5-8', archive: true }, S())), [`yt-dlp -I "1,3,5-8" --download-archive archive.txt ${SEC} -o "%(playlist_title)s/%(playlist_index)03d - %(title)s.%(ext)s" "https://www.youtube.com/playlist?list=${PLID}"`], 'a playlist: some items, an archive');
  t.eq(Y.plan('playlist', { link: parseLink(`https://www.youtube.com/watch?v=${ID}&list=${PLID}`) }, S()).cmds[0].args.at(-1), `https://www.youtube.com/playlist?list=${PLID}`, 'a video link opened from a playlist gives the playlist');
  t.eq(Y.plan('playlist', { link: parseLink('https://music.youtube.com/playlist?list=OLAK5uy_kXyz') }, S()).cmds[0].args.at(-1), 'https://music.youtube.com/playlist?list=OLAK5uy_kXyz', 'a YouTube Music playlist stays on music.youtube.com');
  t.eq(lines(Y.plan('channel', { link: ch }, S())), [`yt-dlp -I ":10" ${SEC} -o "%(channel)s/%(upload_date>%Y-%m-%d)s %(title)s.%(ext)s" "https://www.youtube.com/@veritasium/videos"`], 'a channel: its newest 10 videos');
  t.eq(lines(Y.plan('channel', { link: ch, tab: 'shorts', latest: 0, since: '2026-11-01', archive: true }, S({ what: 'audio' }))), [`yt-dlp --break-match-filters "upload_date>=20261101" --download-archive archive.txt -x --audio-format mp3 --audio-quality 0 -o "%(channel)s/%(upload_date>%Y-%m-%d)s %(title)s.%(ext)s" "https://www.youtube.com/@veritasium/shorts"`], 'a channel’s Shorts since a date, as sound, kept in step');
  t.eq(lines(Y.plan('many', { links: `${W}\nhttps://youtu.be/aaaaaaaaaaa` }, S())), [`yt-dlp ${SEC} -o "%(title)s.%(ext)s" ${QW} "https://www.youtube.com/watch?v=aaaaaaaaaaa"`], 'many links in one command');
  const many31 = Array.from({ length: 31 }, (_, i) => `https://youtu.be/${('vid' + i).padEnd(11, 'x')}`).join('\n');
  const pm = Y.plan('many', { links: many31 }, S());
  t.eq([lines(pm), pm.files[0].name, pm.files[0].text.split('\n').length], [[`yt-dlp -a links.txt ${SEC} -o "%(title)s.%(ext)s"`], 'links.txt', 32], 'more than 30 links: links.txt');
  t.eq(lines(Y.plan('check', { link: vid }, S())), [`yt-dlp -F ${QW}`, `yt-dlp --print "%(duration_string)s  %(title)s" ${QW}`, `yt-dlp --list-subs ${QW}`], 'check a video');
  t.eq(lines(Y.plan('check', { link: ch }, S())), ['yt-dlp --flat-playlist --print "%(playlist_index)s. %(title)s  %(url)s" "https://www.youtube.com/@veritasium/videos"'], 'check a channel');

  // the Save options on a clip
  const clip = (s) => Y.plan('clip', { link: vid, start: 62, end: 90 }, S(s)).cmds[0].args;
  t.eq(clip({ embed: true }).slice(6, 9), ['--embed-metadata', '--no-embed-chapters', '--embed-thumbnail'], 'a clip embeds its details, not the whole video’s chapters');
  t.eq(clip({ embed: true, what: 'audio', aq: 'wav' }).includes('--embed-thumbnail'), false, 'a WAV takes no cover');
  t.eq(clip({ cookies: 'firefox' }).slice(-5, -3), ['--cookies-from-browser', 'firefox'], 'cookies from the browser');
  t.eq(clip({ names: 'date' }).at(-2), '%(upload_date>%Y-%m-%d)s %(title)s [1.02-1.30].%(ext)s', 'names: the date first');
  t.eq(clip({ names: 'channel' }).at(-2), '%(channel)s/%(title)s [1.02-1.30].%(ext)s', 'names: in a folder for the channel');
  t.eq(clip({ sponsor: 'cut' }).some((a) => a.startsWith('--sponsorblock')), false, 'a clip is never cut by SponsorBlock');
  for (const [aq, want] of [['mp3', ['-x', '--audio-format', 'mp3', '--audio-quality', '0']], ['mp3-320', ['-x', '--audio-format', 'mp3', '--audio-quality', '320K']], ['m4a', ['-f', 'ba[ext=m4a]/ba', '-x', '--audio-format', 'm4a']], ['opus', ['-f', 'ba[acodec=opus]/ba', '-x', '--audio-format', 'opus']], ['wav', ['-x', '--audio-format', 'wav']]])
    t.eq(Y.format(S({ what: 'audio', aq })).args, want, `sound as ${aq}`);

  // why there are no commands
  const PROBLEMS = [
    ['clip', {}, /Paste a YouTube video link/], ['clip', { link: pl, start: 1, end: 2 }, /needs a video link — this one is a playlist/], ['clip', { link: vid, start: 5 }, /start and end/], ['clip', { link: vid, start: 9, end: 9 }, /end must be after/],
    ['around', { link: vid }, /Enter the moment/], ['around', { link: vid, at: 5, before: 0, after: 0 }, /seconds before and after/],
    ['clips', { link: vid, list: '' }, /Paste the times/], ['clips', { link: vid, list: 'nothing here' }, /No times could be read: “nothing here”/],
    ['vertical', { link: vid, start: 1, end: 5, captions: true, lang: 'en us' }, /one language code/],
    ['parts', { link: vid, by: 'length' }, /how long each part/], ['parts', { link: vid, by: 'count', count: 1, length: 600 }, /2 to 500/], ['parts', { link: vid, by: 'length', minutes: 20 }, /video’s length/],
    ['parts', { link: vid, by: 'length', minutes: 30, length: 1200 }, /make only one/], ['parts', { link: vid, by: 'length', minutes: 0.01, length: 36000 }, /at most 500/],
    ['parts', { link: vid, by: 'count', count: 4, method: 'once' }, /splitting into a number of parts needs it/],
    ['subs', { link: vid, langs: 'en;rm' }, /codes apart by commas/], ['frame', { link: vid }, /Enter the moment/], ['info', { link: vid, desc: false, json: false }, /Choose what to save/],
    ['playlist', { link: vid }, /needs a playlist link/], ['playlist', { link: pl, items: '1-x' }, /Items: numbers/], ['playlist', {}, /Paste a YouTube playlist/],
    ['channel', { link: vid }, /needs a channel link/], ['channel', { link: ch, latest: -1 }, /how many of the newest/], ['channel', { link: ch, since: '1 Nov 2026' }, /yyyy-mm-dd/],
    ['many', { links: 'nothing here' }, /No YouTube links could be read/], ['check', {}, /Paste a YouTube link/],
  ];
  for (const [job, inp, re] of PROBLEMS) { const p = Y.plan(job, inp, S()); t.ok(re.test(p.problem || '') && !p.cmds.some((c) => c.tool === 'ffmpeg'), `${job} ${JSON.stringify(inp).slice(0, 60)}: “${p.problem}”`); }
  t.eq(Y.plan('parts', { link: vid, by: 'length', minutes: 20 }, S()).cmds.map(Y.line), [`yt-dlp --print "%(duration_string)s  %(title)s" ${QW}`], 'a missing length comes with the command that prints it');

  // which Save options each job takes
  const R = (job, s = {}, inp = {}) => Object.entries(Y.relevant(job, S(s), inp)).filter(([, v]) => v).map(([k]) => k).sort();
  t.eq(R('clip'), ['cookies', 'editor', 'embed', 'exact', 'names', 'vq', 'what'], 'a clip: picture, exact cuts, details, names');
  t.eq(R('whole', { what: 'audio' }), ['aq', 'cookies', 'embed', 'names', 'sponsor', 'what'], 'the whole sound: its format, SponsorBlock');
  t.eq(R('parts', {}, { method: 'once' }), ['cookies', 'editor', 'sponsor', 'vq', 'what'], 'parts at once: no exact cuts, names or embedding');
  t.eq(R('vertical'), ['cookies', 'exact', 'vq'], 'vertical: the resolution and exact cuts');
  t.eq(R('subs'), ['cookies', 'names'], 'subtitles: names only');
  t.eq(R('check'), ['cookies'], 'check: cookies only');

  // ---------------------------------------------------------------- every yt-dlp command, read by yt-dlp
  const cases = [];
  const add = (p, want) => p.cmds.forEach((c, i) => { if (c.tool === 'yt-dlp') cases.push({ args: c.args, want: typeof want === 'function' ? want(c, i) : want, files: p.files }); });
  const VQ = { best: ['401', '140'], 2160: ['401', '140'], 1440: ['400', '140'], 1080: ['399', '140'], 720: ['398', '140'] };
  const AQ = { mp3: [['251'], 'mp3', '0'], 'mp3-320': [['251'], 'mp3', '320'], 'mp3-192': [['251'], 'mp3', '192'], m4a: [['140'], 'm4a', null], opus: [['251'], 'opus', null], wav: [['251'], 'wav', null] };
  for (const [vq, f] of Object.entries(VQ)) {
    add(Y.plan('clip', { link: vid, start: 62, end: 90 }, S({ vq })), { formats: f, ranges: [{ start_time: 62, end_time: 90 }], name: 'Test Video [1.02-1.30]', urls: [W] });
    // for editing: H.264 and AAC — YouTube's H.264 stops at 1080p (137), so 4K and 1440p give 1080p; 720p gives 136
    add(Y.plan('whole', { link: vid }, S({ vq, editor: true })), { formats: [vq === '720' ? '136' : '137', '140'], name: 'Test Video', noRange: true });
  }
  for (const [aq, [f, codec, q]] of Object.entries(AQ)) add(Y.plan('clip', { link: vid, start: 62, end: 90 }, S({ what: 'audio', aq })), { formats: f, audio: [codec, q], ranges: [{ start_time: 62, end_time: 90 }], name: 'Test Video [1.02-1.30]' });
  add(Y.plan('clip', { link: vid, start: 62, end: 90 }, S({ exact: true, embed: true, cookies: 'firefox', names: 'date' })), { keyframes: true, embed: [false, true], cookies: 'firefox', name: '2026-11-02 Test Video [1.02-1.30]' });
  add(Y.plan('clip', { link: vid, start: 62, end: 90 }, S({ names: 'channel' })), { name: 'Some Channel/Test Video [1.02-1.30]' });
  add(Y.plan('around', { link: vid, at: 754 }, S()), { ranges: [{ start_time: 724, end_time: 784 }], name: 'Test Video [around 12.34]' });
  add(Y.plan('clips', { link: vid, list: "0:00 Intro & what's up\n1:30 Main (part 1)" }, S()), (c, i) => [{ ranges: [{ start_time: 0, end_time: 90 }], name: "Test Video - 01 Intro & what's up [0.00-1.30]" }, { ranges: [{ start_time: 90, end_time: null }], name: 'Test Video - 02 Main (part 1) [1.30-end]' }][i]);
  add(Y.plan('vertical', { link: vid, start: 60, end: 63, captions: true, lang: 'en' }, S({ vq: '1080' })), (c, i) => [{ subs: [`${ID}.en.srt`], skip: true }, { formats: VQ[1080], ranges: [{ start_time: 60, end_time: 63 }], keyframes: true, name: `${ID}-clip` }][i]);
  add(Y.plan('parts', { link: vid, by: 'length', minutes: 20, length: 3725.5 }, S()), (c, i) => ({ ranges: [{ start_time: 1200 * i, end_time: i === 3 ? null : 1200 * (i + 1) }], name: `Test Video - part 0${i + 1} of 04 [${['0.00-20.00', '20.00-40.00', '40.00-1.00.00', '1.00.00-1.02.05.5'][i]}]` }));
  add(Y.plan('parts', { link: vid, by: 'length', minutes: 20, method: 'once' }, S({ sponsor: 'cut' })), { name: ID, sponsor: ['remove', ['selfpromo', 'sponsor']], noRange: true });
  add(Y.plan('parts', { link: vid, by: 'length', minutes: 20 }, S()), { print: ['%(duration_string)s  %(title)s'] });
  add(Y.plan('chapters', { link: vid }, S({ embed: true, sponsor: 'mark' })), { chapter: 'Test Video/02 - Main bit.mp4', split: true, embed: [true, true], sponsor: ['mark'], noRange: true });
  add(Y.plan('whole', { link: vid }, S({ what: 'audio', aq: 'opus', sponsor: 'more', embed: true })), { formats: ['251'], audio: ['opus', null], embed: [true, true], sponsor: ['remove', ['interaction', 'intro', 'outro', 'preview', 'selfpromo', 'sponsor']], noRange: true });
  add(Y.plan('subs', { link: vid, langs: 'en,hi', subFormat: 'vtt' }, S()), { subs: ['Test Video.en.vtt', 'Test Video.hi.vtt'], skip: true });
  add(Y.plan('subs', { link: vid, langs: 'all', auto: false }, S()), { skip: true, langs: ['all'] });
  add(Y.plan('thumb', { link: vid, allThumbs: true }, S()), { skip: true, thumbs: 'all' });
  add(Y.plan('thumb', { link: vid }, S()), { skip: true, thumbs: 'one' });
  add(Y.plan('frame', { link: vid, at: 62 }, S()), { formats: ['401'], ranges: [{ start_time: 62, end_time: 63 }], keyframes: true, name: `${ID}-frame` });
  add(Y.plan('info', { link: vid, comments: 'top' }, S()), { skip: true, comments: { comment_sort: ['top'], max_comments: ['100', '100', '0', '0'] } });
  add(Y.plan('playlist', { link: pl, items: '1,3,5-8', archive: true }, S()), { items: '1,3,5-8', archive: true, name: 'My List/007 - Test Video', urls: [`https://www.youtube.com/playlist?list=${PLID}`], noRange: true });
  add(Y.plan('channel', { link: ch, since: '2026-11-01' }, S()), { items: ':10', match: { 20261031: 'RejectedVideoReached', 20261101: 'kept', 20261102: 'kept', incomplete: 'kept' }, name: 'Some Channel/2026-11-02 Test Video', urls: ['https://www.youtube.com/@veritasium/videos'] });
  add(pm, { urls: pm.files[0].text.trim().split('\n') });
  add(Y.plan('check', { link: vid }, S({ cookies: 'chrome' })), (c, i) => [{ listformats: true, cookies: 'chrome' }, { print: ['%(duration_string)s  %(title)s'] }, { listsubs: true, cookies: 'chrome' }][i]);
  add(Y.plan('check', { link: pl }, S()), { flat: true, print: ['%(playlist_index)s. %(title)s  %(url)s'] });
  // every job with every Save option that it takes: yt-dlp reads them all
  const ALL = { clip: { start: 62, end: 90 }, clips: { list: '0:10 a\n0:20 b' }, around: { at: 30 }, vertical: { start: 62, end: 90, captions: true }, parts: { minutes: 20, length: 3725.5 }, chapters: {}, whole: {}, subs: {}, thumb: {}, frame: { at: 5 }, info: { comments: 'all' }, playlist: { link: pl }, channel: { link: ch }, many: { links: W }, check: {} };
  for (const [job, inp] of Object.entries(ALL)) for (const s of [S(), S({ what: 'audio', aq: 'mp3-192', sponsor: 'cut', embed: true, cookies: 'edge', names: 'channel', exact: true }), S({ vq: '480', editor: true, sponsor: 'mark', embed: true, cookies: 'brave', names: 'date' })]) add(Y.plan(job, { link: vid, ...inp }, s), {});

  const py = process.env.YTDLP_PYTHON || 'python3';
  const r = spawnSync(py, ['-I', join(root, 'tests/lib/ytdlp_check.py')], { input: JSON.stringify({ cmds: cases.map((c) => c.args), files: { 'links.txt': pm.files[0].text } }), encoding: 'utf8', maxBuffer: 64e6, timeout: 600000 });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { t.ok(false, `yt-dlp's reading: ${r.error || r.stderr?.slice(-400)}`); }
  if (out?.missing) t.ok(true, 'yt-dlp is not installed here (pip install yt-dlp, or YTDLP_PYTHON=/path/to/python) — its reading skipped');
  else if (out) {
    // a separate run per command with links.txt only where the plan has one would be cleaner; links.txt is harmless to the others
    let ok = 0;
    cases.forEach((c, k) => {
      const got = out.results[k], w = c.want, tag = `yt-dlp ${out.version}: ${Y.line({ tool: 'yt-dlp', args: c.args }).slice(7, 110)}`;
      if (!got.ok) return t.ok(false, `${tag}: refused — ${got.error}`);
      ok++;
      const stem = (f) => String(f || '').replace(/\.[^./]+$/, '');
      if (w.urls) t.eq(got.urls, w.urls, `${tag}: its links`);
      if (w.formats) t.eq(got.formats, w.formats, `${tag}: formats chosen`);
      if (w.ranges) t.eq(got.ranges, w.ranges, `${tag}: the stretch downloaded`);
      if (w.noRange) t.eq(got.ranges, undefined, `${tag}: the whole video, no stretch`);
      if (w.name) t.eq(stem(got.filename), w.name, `${tag}: the file's name`);
      if (w.chapter) t.eq(got.chapter, w.chapter, `${tag}: a chapter's file`);
      if (w.keyframes) t.eq(got.force_keyframes_at_cuts, true, `${tag}: exact cuts`);
      if (w.cookies) t.eq(got.cookies, w.cookies, `${tag}: the browser's cookies`);
      if (w.skip) t.eq(got.skip_download, true, `${tag}: nothing downloaded`);
      if (w.subs) t.eq(got.subs, w.subs, `${tag}: the subtitle files (the file the next step reads)`);
      if (w.langs) t.eq(got.subtitleslangs, w.langs, `${tag}: the languages`);
      if (w.items) t.eq(got.playlist_items, w.items, `${tag}: the items`);
      if (w.archive) t.eq(got.download_archive, 'archive.txt', `${tag}: the archive`);
      if (w.match) t.eq(got.match, w.match, `${tag}: stops at the first video before the date`);
      if (w.print) t.eq(Object.values(got.print || {}).flat(), w.print, `${tag}: what it prints`);
      if (w.listformats) t.eq(got.listformats, true, `${tag}: lists the formats`);
      if (w.listsubs) t.eq(got.listsubtitles, true, `${tag}: lists the subtitles`);
      if (w.flat) t.eq(got.extract_flat, 'in_playlist', `${tag}: a flat listing`);
      if (w.comments) t.eq([got.getcomments, got.writeinfojson, got.extractor_args?.youtube], [true, true, w.comments], `${tag}: the top comments into the .info.json`);
      const pp = (key) => got.pp.find((p) => p.key === key);
      if (w.audio) t.eq([pp('FFmpegExtractAudio')?.preferredcodec, w.audio[1] == null ? null : pp('FFmpegExtractAudio')?.preferredquality], w.audio, `${tag}: the sound extracted`);
      if (w.embed) t.eq([pp('FFmpegMetadata')?.add_chapters, !!pp('EmbedThumbnail')], w.embed, `${tag}: details embedded (chapters, cover)`);
      if (w.split) t.ok(!!pp('FFmpegSplitChapters'), `${tag}: split by its chapters`);
      if (w.thumbs) t.eq([w.thumbs === 'all' ? got.write_all_thumbnails : got.writethumbnail, pp('FFmpegThumbnailsConvertor')?.format], [true, 'jpg'], `${tag}: the thumbnail as JPEG`);
      if (w.sponsor) {
        const sb = pp('SponsorBlock'), mc = pp('ModifyChapters');
        if (w.sponsor[0] === 'remove') t.eq([sb?.categories, mc?.remove_sponsor_segments], [w.sponsor[1], w.sponsor[1]], `${tag}: SponsorBlock cuts ${w.sponsor[1]}`);
        else t.ok((sb?.categories || []).length >= 5 && !(mc?.remove_sponsor_segments || []).length, `${tag}: SponsorBlock marks every kind as chapters, cuts nothing (${sb?.categories})`);
      }
    });
    t.ok(ok === cases.length, `yt-dlp ${out.version} read all ${cases.length} commands of every job (${ok} accepted)`);
  }

  // ---------------------------------------------------------------- the scripts
  const tmp = mkdtempSync(join(tmpdir(), 'ytcmds-'));
  const haveBash = spawnSync('bash', ['-c', 'true']).status === 0;
  const realFF = haveBash ? spawnSync('bash', ['-c', 'command -v ffmpeg'], { encoding: 'utf8' }).stdout.trim() : '';
  // a stand-in for yt-dlp: writes down what it was given (NUL-separated) and makes the file the next step reads
  const STUB = `#!/usr/bin/env bash
{ printf 'CMD\\0yt-dlp\\0'; for a in "$@"; do printf '%s\\0' "$a"; done; printf 'END\\0'; } >> "$LOG"
[ -n "\${FAIL_AT:-}" ] && n=$(cat "$LOG.n" 2>/dev/null || echo 0) && n=$((n+1)) && echo $n > "$LOG.n" && [ "$n" = "$FAIL_AT" ] && exit 1
out=""; lang=""; audio=""; subs=0; prev=""
for a in "$@"; do
  case "$prev" in -o) out="$a" ;; --sub-langs) lang="$a" ;; --audio-format) audio="$a" ;; esac
  [ "$a" = --write-subs ] && subs=1
  prev="$a"
done
base="\${out%.*}"
case "$base" in *'%('*|'') exit 0 ;; esac
if [ "$subs" = 1 ]; then cp "$FIX/subs.srt" "$base.$lang.srt"; exit 0; fi
case "$base" in *-clip|*-frame) cp "$FIX/clip.mp4" "$base.mp4" ;; *) ext="\${audio:-mp4}"; cp "$FIX/media.$ext" "$base.$ext" ;; esac
`;
  const FFSTUB = (real) => `#!/usr/bin/env bash
{ printf 'CMD\\0ffmpeg\\0'; for a in "$@"; do printf '%s\\0' "$a"; done; printf 'END\\0'; } >> "$LOG"
${real ? `exec "${real}" "$@"` : 'exit 0'}
`;
  const readLog = (f) => {
    if (!existsSync(f)) return [];
    const parts = readFileSync(f, 'utf8').split('\0'), runs = [];
    for (let i = 0; i < parts.length; i++) if (parts[i] === 'CMD') { const a = []; let j = i + 2; while (parts[j] !== 'END') a.push(parts[j++]); runs.push([parts[i + 1], a]); i = j; }
    return runs;
  };
  const write = (f, s, mode) => { writeFileSync(f, s); if (mode) chmodSync(f, mode); };
  const run = (dir, script, env) => spawnSync('bash', [join(dir, 'run.sh')], { cwd: tmp, encoding: 'utf8', env: { ...env, LOG: join(dir, 'log'), FIX: join(tmp, 'fix') }, timeout: 300000 });

  if (!haveBash) t.ok(true, 'bash is not here — the .sh is not run');
  else {
    const fix = join(tmp, 'fix'); mkdirSync(fix);
    const ff = (args) => spawnSync(realFF, ['-hide_banner', '-v', 'error', '-y', ...args], { cwd: fix, encoding: 'utf8', timeout: 120000 });
    if (realFF) {
      ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=12', '-f', 'lavfi', '-i', 'sine=f=440:d=12', '-c:v', 'libx264', '-g', '25', '-keyint_min', '25', '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', 'media.mp4']);
      ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=3', '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', 'clip.mp4']);
      for (const [ext, codec] of [['mp3', 'libmp3lame'], ['m4a', 'aac'], ['opus', 'libopus'], ['wav', 'pcm_s16le']]) ff(['-f', 'lavfi', '-i', 'sine=f=440:d=12', '-c:a', codec, `media.${ext}`]);
    }
    else for (const f of ['media.mp4', 'clip.mp4', 'media.mp3', 'media.m4a', 'media.opus', 'media.wav']) writeFileSync(join(fix, f), '');   // stand-ins: the steps are only written down
    writeFileSync(join(fix, 'subs.srt'), '1\n00:01:00,500 --> 00:01:02,500\nHELLO CAPTION\n\n');

    // 1. bash gives each program exactly the arguments of the plan (labels with quotes, &, brackets, letters of any kind)
    const tricky = Y.plan('clips', { link: vid, list: "0:00 Intro & what's up (part 1) [beta] café ✓\n1:30 Ünïcode — 100 = 1e2; a|b" }, S({ embed: true, names: 'channel', cookies: 'firefox', what: 'audio', aq: 'mp3-320' }));
    const both = { cmds: [...tricky.cmds, ...vcap.cmds, ...Y.plan('parts', { link: vid, by: 'length', minutes: 0.1, method: 'once' }, S()).cmds], notes: [] };
    const d1 = join(tmp, 'd1'), b1 = join(d1, 'bin'); mkdirSync(b1, { recursive: true });
    write(join(d1, 'run.sh'), Y.shScript(both, "Title with 'quotes' and \"more\""), 0o755);
    write(join(b1, 'yt-dlp'), STUB, 0o755); write(join(b1, 'ffmpeg'), FFSTUB(''), 0o755); write(join(b1, 'deno'), '#!/bin/sh\nexit 0\n', 0o755);
    const r1 = run(d1, null, { PATH: `${b1}:/usr/bin:/bin` });
    t.eq(r1.status, 0, `the .sh runs (${r1.stderr.slice(-200)})`);
    t.eq(readLog(join(d1, 'log')), both.cmds.map((c) => [c.tool, c.args]), 'bash hands every program exactly the plan’s arguments');
    t.ok(/\[1\/7\] 1\. Intro & what's up \(part 1\) \[beta\] café ✓/.test(r1.stdout) && /Done\./.test(r1.stdout) && !/Deno was not found/.test(r1.stdout), 'it says each step as it goes, then Done');
    // every line the tab shows for copying, pasted into bash, gives the same arguments
    const pasted = both.cmds.map(Y.line).join('\n');
    rmSync(join(d1, 'log'), { force: true });
    const r1b = spawnSync('bash', ['-c', pasted], { cwd: d1, encoding: 'utf8', env: { PATH: `${b1}:/usr/bin:/bin`, LOG: join(d1, 'log'), FIX: fix } });
    t.eq([r1b.status, readLog(join(d1, 'log'))], [0, both.cmds.map((c) => [c.tool, c.args])], 'the lines to copy, pasted into bash, give the same arguments');

    // 2. no yt-dlp on the PATH: the standalone file beside the script; no Deno: a note; a step that fails stops it
    const d2 = join(tmp, 'd2'), b2 = join(d2, 'bin'); mkdirSync(b2, { recursive: true });
    for (const tool of ['dirname', 'cp', 'cat']) { const p = spawnSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim(); if (p) symlinkSync(p, join(b2, tool)); }
    symlinkSync(spawnSync('bash', ['-c', 'command -v bash'], { encoding: 'utf8' }).stdout.trim(), join(b2, 'bash'));
    write(join(d2, 'yt-dlp_linux'), STUB, 0o755); write(join(b2, 'ffmpeg'), FFSTUB(''), 0o755);
    const three = Y.plan('clips', { link: vid, list: '0:00 a\n0:10 b\n0:20 c' }, S());
    write(join(d2, 'run.sh'), Y.shScript(three, 't'), 0o755);
    const r2 = run(d2, null, { PATH: b2 });
    t.eq([r2.status, readLog(join(d2, 'log')).length], [0, 3], `yt-dlp_linux beside the script is used when yt-dlp is not installed (${r2.stdout.slice(-120)})`);
    t.ok(/Deno was not found/.test(r2.stdout), 'no Deno: a note, and it goes on');
    rmSync(join(d2, 'log'), { force: true });
    const r2b = run(d2, null, { PATH: b2, FAIL_AT: '2' });
    t.eq([r2b.status !== 0, readLog(join(d2, 'log')).length, /Done\./.test(r2b.stdout)], [true, 2, false], 'a step that fails stops the script');
    rmSync(join(b2, 'ffmpeg'));
    const r2c = run(d2, null, { PATH: b2 });
    t.ok(r2c.status === 1 && /ffmpeg was not found/.test(r2c.stdout), 'no ffmpeg: said, and nothing run');
    const r2d = (rmSync(join(d2, 'yt-dlp_linux')), run(d2, null, { PATH: b2 }));
    t.ok(r2d.status === 1 && /yt-dlp was not found/.test(r2d.stdout), 'no yt-dlp anywhere: said');

    // 3. the whole script with the real ffmpeg: the files each step makes are the files the next one reads
    if (!realFF) t.ok(true, 'ffmpeg is not here — its steps are not run');
    else {
      const probe = (f) => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', f], { encoding: 'utf8' }).stdout || '{}');
      const dur = (f) => +probe(f).format?.duration;
      const rgb = (f, at) => spawnSync(realFF, ['-v', 'error', '-ss', String(at), '-i', f, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64e6 }).stdout;
      const e2e = (name, plan) => {
        const d = join(tmp, name), b = join(d, 'bin'); mkdirSync(b, { recursive: true });
        write(join(d, 'run.sh'), Y.shScript(plan, name), 0o755); write(join(b, 'yt-dlp'), STUB, 0o755); write(join(b, 'ffmpeg'), FFSTUB(realFF), 0o755);
        const rr = run(d, null, { PATH: `${b}:/usr/bin:/bin` });
        t.eq(rr.status, 0, `${name}: the script ran (${(rr.stderr || '').slice(-300)})`);
        return d;
      };
      // vertical, three looks; with captions the caption shows in its second (whole-video time 60.5 – 62.5 → clip 0.5 – 2.5)
      for (const frame of ['crop', 'blur', 'bars']) {
        const d = e2e(`v-${frame}`, Y.plan('vertical', { link: vid, start: 60, end: 63, frame, captions: frame === 'bars', lang: 'en' }, S()));
        const f = join(d, `${ID} vertical [1.00-1.03].mp4`);
        const v = probe(f).streams?.find((s) => s.codec_type === 'video');
        t.eq([v?.width, v?.height], [1080, 1920], `vertical (${frame}): 1080 × 1920`);
        t.near(dur(f), 3, 0.2, `vertical (${frame}): 3 s long`);
        const px = rgb(f, 1.0);
        let sum = 0; for (let y = 100; y < 200; y++) for (let x = 340; x < 740; x++) { const i = (y * 1080 + x) * 3; sum += px[i] + px[i + 1] + px[i + 2]; }
        const top = sum / (100 * 400 * 3);
        t.eq(top < 8, frame === 'bars', `vertical (${frame}): the top is ${frame === 'bars' ? 'a black bar' : 'picture'} (mean ${top.toFixed(1)})`);
        if (frame === 'bars') {   // the caption sits in the lower bar (the picture ends at 1264; libass puts it ~470 px up)
          const bright = (buf) => { let n = 0; for (let y = 1270; y < 1910; y++) for (let x = 60; x < 1020; x++) { const i = (y * 1080 + x) * 3; if (buf[i] > 200 && buf[i + 1] > 200 && buf[i + 2] > 200) n++; } return n; };
          const during = bright(px), before = bright(rgb(f, 0.2)), after = bright(rgb(f, 2.8));
          t.ok(during > 500 && before < 50 && after < 50, `the caption shows while it is said, not before or after (white pixels ${before} → ${during} → ${after})`);
        }
      }
      // parts at once, video: segments where the key frames fall (every second here), named as the plan says
      const dpv = e2e('parts-video', Y.plan('parts', { link: vid, by: 'length', minutes: 5 / 60, method: 'once' }, S()));
      const pv = readdirSync(dpv).filter((f) => f.startsWith(`${ID} part `)).sort();
      t.eq(pv, [`${ID} part 001.mp4`, `${ID} part 002.mp4`, `${ID} part 003.mp4`], 'the video split in three by the segment muxer');
      t.eq(pv.map((f) => Math.round(dur(join(dpv, f)))), [5, 5, 2], 'parts of 5 s and the remainder');
      for (const aq of ['mp3', 'm4a', 'opus', 'wav']) {
        const d = e2e(`parts-${aq}`, Y.plan('parts', { link: vid, by: 'count', count: 3, length: 12, method: 'once' }, S({ what: 'audio', aq })));
        const ps = readdirSync(d).filter((f) => f.startsWith(`${ID} part `)).sort();
        t.eq(ps, [1, 2, 3].map((i) => `${ID} part 0${i}.${aq}`), `the sound (${aq}) split in three`);
        const total = ps.reduce((a, f) => a + dur(join(d, f)), 0);
        t.near(total, 12, 0.3, `the ${aq} parts add up to the whole (${total.toFixed(2)} s)`);
      }
      // a still picture
      const dfr = e2e('frame', Y.plan('frame', { link: vid, at: 62 }, S()));
      const jpg = join(dfr, `${ID} at 1.02.jpg`), jv = probe(jpg).streams?.[0];
      t.eq([existsSync(jpg), jv?.width, jv?.height], [true, 640, 360], 'the still picture at the video’s size');
    }

    // 4. the .bat as cmd reads it: CRLF, every % of an argument doubled, the programs' variables, a stop after each step
    for (const [name, p] of [['clips', tricky], ['vertical', vcap], ['frame', Y.plan('frame', { link: vid, at: 62 }, S())], ['subs', Y.plan('subs', { link: vid }, S())]]) {
      const bat = Y.batScript(p, `A % title & more`);
      t.ok(!/[^\r]\n/.test(bat) && bat.endsWith('\r\n'), `${name}.bat: CRLF line ends`);
      const L = bat.split('\r\n');
      const toks = (l) => { const o = []; const re = /"([^"]*)"|(\S+)/g; let m; while ((m = re.exec(l))) o.push(m[1] ?? m[2]); return o; };
      p.cmds.forEach((c, i) => {
        const e = L.findIndex((l) => l.startsWith('echo ') && l.replace(/\^(.)/g, '$1').replace(/%%/g, '%') === `echo [${i + 1}/${p.cmds.length}] ${c.label}`);
        const cmd = L[e + 1] || '', tk = toks(cmd);
        t.eq([tk[0], tk.slice(1).map((a) => a.replace(/%%/g, '%')), L[e + 2]], [c.tool === 'yt-dlp' ? '%Y%' : '%F%', c.args, 'if errorlevel 1 goto failed'], `${name}.bat step ${i + 1}: the arguments as cmd hands them over, then a stop on failure`);
        t.ok(!/%/.test(cmd.replace(/"%[YF]%"/, '').replace(/%%/g, '')), `${name}.bat step ${i + 1}: no lone % (cmd would read a variable)`);
      });
      const needF = Y.needsFfmpeg(p);
      t.eq([L.includes(':noY'), L.includes(':failed'), L.includes(':noF'), L.includes('cd /d "%~dp0"'), L.includes('chcp 65001 >nul')], [true, true, needF, true, true], `${name}.bat: its labels, its folder, UTF-8`);
      t.ok(!/[&|<>]/.test(L.filter((l) => l.startsWith('echo ')).join('\n').replace(/\^[&|<>^]/g, '')), `${name}.bat: & | < > in the words escaped`);
    }
  }
  rmSync(tmp, { recursive: true, force: true });

  // the names the scripts and the tab show are the ones the steps use
  t.eq(hms(3725.5), '1:02:05.5', 'hms as the names use it');
};
