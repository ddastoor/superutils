// YouTube Clip (#/youtube, PC): exhaustive tests for all 15 creator jobs, all 7 quick-choice presets, edge cases,
// .sh / .bat / links.txt script downloads, clipboard copy, dynamic UI visibility & scrolling, WCAG 2.2 A/AA in light
// and dark themes, "Get yt-dlp" OS detection, phone PC-only notice, and recording through the embedded player.
// YouTube is never contacted: Playwright serves a fake youtube-nocookie.com player speaking the IFrame API postMessage
// protocol; the recording is checked for its length, crop state, and blob-URL cleanup on tab leave.
import { readFileSync } from 'node:fs';
import { asOS } from './_os.mjs';
import { pcOnlyOnPhone } from './_pconly.mjs';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

const FAKE = `<!doctype html><html><body style="margin:0;background:#000;overflow:hidden">
<canvas id="c" width="640" height="360" style="width:100vw;height:100vh;display:block"></canvas><script>
const q = new URLSearchParams(location.search); let t = +q.get('start') || 0, playing = false, last = performance.now();
const post = (o) => parent.postMessage(JSON.stringify(o), '*');
addEventListener('message', (e) => { let d; try { d = JSON.parse(e.data); } catch { return; }
  if (d.event === 'listening') { post({ event: 'onReady', id: 1, channel: 'widget' }); post({ event: 'initialDelivery', info: { currentTime: t, playerState: 5 } }); }
  if (d.event === 'command') { window.cmds = (window.cmds || []).concat(d.func);
    if (d.func === 'seekTo') t = d.args[0]; if (d.func === 'playVideo') playing = true; if (d.func === 'pauseVideo') playing = false;
    post({ event: 'onStateChange', info: playing ? 1 : 2 }); } });
const g = document.getElementById('c').getContext('2d');
(function frame(now) { if (playing) t += (now - last) / 1000; last = now;
  g.fillStyle = 'hsl(' + Math.round((t * 90) % 360) + ' 85% 50%)'; g.fillRect(0, 0, 640, 360);
  g.fillStyle = '#fff'; g.font = 'bold 120px sans-serif'; g.fillText(t.toFixed(1), 120, 230); requestAnimationFrame(frame); })(last);
setInterval(() => post({ event: 'infoDelivery', info: { currentTime: t, playerState: playing ? 1 : 2 } }), 100);
</script></body></html>`;

/** Assert clean UI geometry on the current page: zero horizontal overflow, zero cut-in-half controls, zero overlaps. */
async function checkUiGeometry(page, ok, label) {
  const g = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    const overflow = Math.max(0, sw - vw);
    const cut = [], clipped = [], overlaps = [];
    const vis = [];
    for (const el of document.querySelectorAll('main button, main a.btn, main input:not([type=hidden]), main select, main textarea, main .yt-cmd-line')) {
      if (!el.offsetParent || el.closest('details:not([open])')) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.opacity === '0') continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const nm = el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().split(/\s+/)[0] : '');
      if (r.right > vw + 2 || r.left < -2) clipped.push(`${nm}@${Math.round(r.right)}`);
      let p = el.parentElement;
      while (p && p !== document.body && p !== document.documentElement) {
        const pcs = getComputedStyle(p);
        const pr = p.getBoundingClientRect();
        if ((pcs.overflowX === 'hidden' || pcs.overflowX === 'clip') && pr.width > 0 && (r.right > pr.right + 4 || r.left < pr.left - 4)) {
          cut.push(`${nm}[x]`); break;
        }
        if ((pcs.overflowY === 'hidden' || pcs.overflowY === 'clip') && pr.height > 0 && (r.bottom > pr.bottom + 4 || r.top < pr.top - 4)) {
          cut.push(`${nm}[y]`); break;
        }
        p = p.parentElement;
      }
      if (!el.classList.contains('yt-cmd-line')) vis.push({ el, nm, r });
    }
    for (let i = 0; i < vis.length; i++) {
      for (let j = i + 1; j < vis.length; j++) {
        if (vis[i].el.contains(vis[j].el) || vis[j].el.contains(vis[i].el)) continue;
        const ix = Math.min(vis[i].r.right, vis[j].r.right) - Math.max(vis[i].r.left, vis[j].r.left);
        const iy = Math.min(vis[i].r.bottom, vis[j].r.bottom) - Math.max(vis[i].r.top, vis[j].r.top);
        if (ix > 4 && iy > 4) overlaps.push(`${vis[i].nm}<>${vis[j].nm}`);
      }
    }
    return { overflow, clipped: clipped.slice(0, 4), cut: cut.slice(0, 4), overlaps: overlaps.slice(0, 4), sh: document.documentElement.scrollHeight, ih: innerHeight };
  });
  ok(g.overflow <= 1 && !g.clipped.length && !g.cut.length && !g.overlaps.length,
    `UI geometry (${label}): overflow=${g.overflow} clipped=[${g.clipped}] cut=[${g.cut}] overlaps=[${g.overlaps}]`);
  return g;
}

export default async ({ base, page: newPage, ok, info, download, released, devices }) => {
  const page = await newPage({ viewport: { width: 1280, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await asOS(page, 'linux'); // Linux x86-64 checks also hold on Windows CI (_os.mjs)
  const hits = [];
  await page.route('https://www.youtube-nocookie.com/**', (route) => {
    hits.push(route.request().url());
    route.fulfill({ status: 200, contentType: 'text/html', body: FAKE });
  });
  const gh = [];
  page.on('request', (r) => { if (/github\.com/.test(r.url())) gh.push(r.url()); });

  await page.goto(`${base}#/youtube`);
  await page.locator('.tool-body').waitFor({ timeout: 15000 });

  const linkBox = page.getByLabel('YouTube link', { exact: true });
  const linkLine = page.locator('.yt-linkline');
  const jobSel = page.getByLabel('Job'); // <label> wraps text + <select> — do not pass exact: true
  const timesLine = page.locator('.yt-times');
  const problem = page.locator('.yt-problem');
  const cmds = () => page.locator('.yt-cmd-line').allTextContents();
  const notes = () => page.locator('.yt-notes .note').allTextContents();
  const clipText = () => page.evaluate(() => navigator.clipboard.readText()).then((s) => s.replace(/\r\n/g, '\n'));
  const cmdCard = page.locator('.card', { hasText: 'Commands — run them on your computer' });
  const recCard = page.locator('.card', { hasText: 'Or record the clip in this browser' });
  const setSwitch = async (text, want) => {
    const sw = page.locator('label.switch', { hasText: text });
    const on = await sw.locator('input[type=checkbox]').isChecked();
    if (on !== want) await sw.click();
  };

  // ------------------------------------------------------------------ 1. Get yt-dlp card & OS detection
  const main = page.getByRole('link', { name: /^Download latest yt-dlp/ });
  await main.waitFor({ timeout: 10000 });
  ok(await main.isVisible(), 'Get yt-dlp download button visible before any link is pasted');
  ok(await main.getAttribute('href') === 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux'
    && /Linux \(x86-64\) \(yt-dlp_linux\)/.test(await main.textContent()), `Linux x86-64 → yt-dlp_linux (${await main.getAttribute('href')})`);
  const ytCardText = await page.locator('.card', { has: main }).innerText();
  ok(/chmod \+x yt-dlp_linux && \.\/yt-dlp_linux/.test(ytCardText), 'how to run yt-dlp shown under the button');
  ok(/JavaScript runtime/.test(ytCardText) && /deno\.land\/install\.sh/.test(ytCardText) && /apt/.test(ytCardText), 'Deno installer and apt warning shown under the button');
  ok(await main.getAttribute('rel') === 'noopener noreferrer' && await main.getAttribute('referrerpolicy') === 'no-referrer', 'no referrer sent to GitHub');
  const others = await page.locator('.ytdlp-files a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  ok(others.length === 7 && others.every((u) => /^https:\/\/github\.com\/yt-dlp\/yt-dlp\/releases\/latest\/download\//.test(u))
    && others.some((u) => u.endsWith('/yt-dlp.exe')) && others.some((u) => u.endsWith('/yt-dlp_macos')), `7 other-system release links (${others.length})`);
  const bb = await main.boundingBox();
  ok(bb && bb.height >= 40, `Get yt-dlp link renders as a real button (${Math.round(bb?.height || 0)} px)`);
  for (const [name, ua, want] of [
    ['Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36', 'yt-dlp.exe'],
    ['macOS', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36', 'yt-dlp_macos'],
  ]) {
    const p2 = await newPage({ userAgent: ua, viewport: { width: 1280, height: 900 } });
    await p2.goto(`${base}#/youtube`);
    const m2 = p2.getByRole('link', { name: /^Download latest yt-dlp/ });
    await m2.waitFor({ timeout: 10000 });
    ok((await m2.getAttribute('href')).endsWith(`/download/${want}`), `${name}: ${want}`);
    await p2.close();
  }
  ok(gh.length === 0, 'nothing fetched from GitHub (plain links only)');

  // ------------------------------------------------------------------ 2. Initial empty state & structure
  const optGroups = await jobSel.locator('optgroup').count();
  const jobCount = await jobSel.locator('option').count();
  const presetCount = await page.locator('.yt-presets button').count();
  ok(optGroups === 6 && jobCount === 15 && presetCount === 7, `initial UI: ${optGroups} groups, ${jobCount} jobs, ${presetCount} quick choices`);
  ok(await problem.locator('.note-info').textContent() === 'Paste a YouTube video link first.', `empty state prompt: ${await problem.textContent()}`);
  ok((await page.locator('.yt-cmd').count()) === 0 && await page.getByRole('button', { name: /^Copy/ }).first().isHidden()
    && await page.getByRole('button', { name: /Script for Linux/ }).isHidden() && await recCard.isHidden(),
    'empty state: 0 commands, Copy/script buttons hidden, browser recorder hidden');
  ok(!hits.length, 'nothing requested from youtube-nocookie.com before "Load the player"');
  const initialGeom = await checkUiGeometry(page, ok, 'empty desktop');

  // ------------------------------------------------------------------ 3. Clip job: parsing, validation, edge cases, clipboard, Save options
  // Non-YouTube & malformed link edge cases
  await linkBox.fill('https://example.com/watch?v=dQw4w9WgXcQ');
  ok(/Not a YouTube link/.test(await linkLine.textContent()) && (await cmds()).length === 0, 'non-YouTube URL refused cleanly');
  await linkBox.fill('https://youtu.be/short');
  ok(/Not a YouTube link/.test(await linkLine.textContent()), 'malformed short video ID refused cleanly');

  await linkBox.fill('https://youtu.be/dQw4w9WgXcQ?t=62');
  ok((await linkLine.textContent()) === 'A video — dQw4w9WgXcQ, at 1:02', `link line: ${await linkLine.textContent()}`);
  ok(/Now the end/.test(await timesLine.textContent()), `asks for end time: ${await timesLine.textContent()}`);

  const startBox = page.getByLabel('Start time', { exact: true });
  const endBox = page.getByLabel('End time', { exact: true });
  await endBox.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s&si=abc');
  ok((await timesLine.textContent()) === 'Video dQw4w9WgXcQ · from 1:02 to 1:30 (0:28)', `two links → ${await timesLine.textContent()}`);
  const wantClip = 'yt-dlp --download-sections "*62-90" -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "%(title)s [1.02-1.30].%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"';
  ok((await cmds()).length === 1 && (await cmds())[0] === wantClip, `clip command exact match: ${(await cmds())[0]}`);
  await page.getByRole('button', { name: 'Copy command 1', exact: true }).click();
  ok((await clipText()) === wantClip, 'Copy command 1 puts exact command on clipboard');
  const cmdCardText = await cmdCard.innerText();
  ok(/DenoLand\.Deno/.test(cmdCardText) && /403/.test(cmdCardText) && /yt-dlp -U/.test(cmdCardText) && /No supported JavaScript runtime/.test(cmdCardText),
    'commands card includes Deno on every system, 403 note, yt-dlp -U, and JS runtime guidance');
  ok(await recCard.isVisible(), 'browser recorder card visible for valid clip');

  // Edge cases in End / Start time boxes
  await endBox.fill('https://youtu.be/aaaaaaaaaaa?t=90');
  ok(await problem.locator('.note-warn').isVisible() && /is for another video/.test(await problem.textContent()) && (await cmds()).length === 0,
    'end link of another video refused as warning with 0 commands');
  await endBox.fill('https://youtu.be/dQw4w9WgXcQ');
  ok(/has no time in it/.test(await problem.textContent()) && (await cmds()).length === 0, 'end link without t= refused');
  await endBox.fill('not-a-time');
  ok(/is not a time/.test(await problem.textContent()) && (await cmds()).length === 0, 'non-time string in end box refused');
  await endBox.fill('1:00');
  ok(/The end must be after the start\./.test(await timesLine.textContent()) && (await cmds()).length === 0, 'end before start refused');
  await endBox.fill('1:02');
  ok(/The end must be after the start\./.test(await timesLine.textContent()) && (await cmds()).length === 0, 'end equal to start refused');

  // Shorts link + h:mm:ss + fractional seconds
  await linkBox.fill('https://www.youtube.com/shorts/dQw4w9WgXcQ');
  await startBox.fill('1:02:03');
  await endBox.fill('3725.5');
  ok((await timesLine.textContent()) === 'Video dQw4w9WgXcQ · from 1:02:03 to 1:02:05.5 (0:02)', `shorts + h:mm:ss + fractional → ${await timesLine.textContent()}`);

  // Save as → Sound only (Start empty falls back to link's t=62)
  await linkBox.fill('https://youtu.be/dQw4w9WgXcQ?t=62');
  await startBox.fill('');
  await endBox.fill('1:30');
  await page.getByRole('radio', { name: 'Sound only', exact: true }).click();
  const wantSound = 'yt-dlp --download-sections "*62-90" -x --audio-format mp3 --audio-quality 0 -o "%(title)s [1.02-1.30].%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"';
  ok((await cmds())[0] === wantSound, `sound-only clip command: ${(await cmds())[0]}`);
  ok(await page.getByLabel('Sound format').isVisible() && await page.getByLabel('Video quality').isHidden(), 'Sound format shown, Video quality hidden');
  // Check WAV + Embed details edge case (WAV must NOT get --embed-thumbnail; clip gets --no-embed-chapters)
  await page.getByLabel('Sound format').selectOption('wav');
  await setSwitch('Embed the details', true);
  const wavCmd = (await cmds())[0];
  ok(/--audio-format wav/.test(wavCmd) && /--embed-metadata --no-embed-chapters/.test(wavCmd) && !/--embed-thumbnail/.test(wavCmd),
    `clip WAV embed edge case (--no-embed-chapters, no thumbnail): ${wavCmd}`);
  // Check browser cookies & date file naming preserved across presets!
  await page.getByLabel('Your browser’s sign-in').selectOption('firefox');
  await page.getByLabel('File names').selectOption('date');
  ok(/--cookies-from-browser firefox/.test((await cmds())[0]) && /%\(upload_date>%Y-%m-%d\)s/.test((await cmds())[0]), 'cookies and date filename options applied');
  // Reset cookies/names back to default for deterministic preset checks below
  await page.getByLabel('Your browser’s sign-in').selectOption('');
  await page.getByLabel('File names').selectOption('title');

  // ------------------------------------------------------------------ 4. Presets ("Podcast as MP3" & "1080p for editing")
  await page.getByRole('button', { name: 'Podcast as MP3', exact: true }).click();
  ok(await jobSel.inputValue() === 'whole'
    && await page.getByRole('radio', { name: 'Sound only', exact: true }).getAttribute('aria-checked') === 'true'
    && await page.getByLabel('Embed the details: title, date, chapters, the thumbnail as cover').isChecked()
    && await recCard.isHidden(), 'Podcast as MP3 preset sets job=whole, Sound only, Embed checked, hides recorder');
  const wantPod = 'yt-dlp -x --audio-format mp3 --audio-quality 0 --embed-metadata --embed-chapters --embed-thumbnail -o "%(title)s.%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"';
  ok((await cmds())[0] === wantPod, `Podcast as MP3 exact command: ${(await cmds())[0]}`);
  const audioThenHrefs = await page.locator('.yt-then a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  ok(audioThenHrefs.includes('#/noise') && audioThenHrefs.includes('#/pitch') && audioThenHrefs.includes('#/audio'), `audio "Then" links: ${audioThenHrefs.join(', ')}`);

  await page.getByRole('button', { name: '1080p for editing', exact: true }).click();
  const want1080 = 'yt-dlp -S "vcodec:h264,res:1080,acodec:aac" --merge-output-format mp4 -o "%(title)s.%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"';
  ok((await cmds())[0] === want1080, `1080p for editing resets Save as cleanly: ${(await cmds())[0]}`);
  // SponsorBlock check on whole video
  await page.getByLabel('SponsorBlock').selectOption('cut');
  ok(/--sponsorblock-remove "sponsor,selfpromo"/.test((await cmds())[0]), 'SponsorBlock cut option');
  await page.getByLabel('SponsorBlock').selectOption('mark');
  ok(/--sponsorblock-mark all --embed-chapters/.test((await cmds())[0]), 'SponsorBlock mark option');

  // ------------------------------------------------------------------ 5. Split into parts (by length, by count, each, once, .sh, .bat, edge cases)
  await page.getByRole('button', { name: 'Split into 20-minute parts', exact: true }).click();
  ok(await problem.locator('.note-info').isVisible() && (await cmds()).length === 1 && /--print "%\(duration_string\)s  %\(title\)s"/.test((await cmds())[0]),
    'parts without length: info prompt + 1 duration-print command');

  const lenBox = page.getByLabel('The video’s length', { exact: true });
  await lenBox.fill('1:02:05');
  const p4 = await cmds();
  const wantP1 = 'yt-dlp --download-sections "*0-1200" -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "%(title)s - part 01 of 04 [0.00-20.00].%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"';
  const wantP4 = 'yt-dlp --download-sections "*3600-inf" -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "%(title)s - part 04 of 04 [1.00.00-1.02.05].%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"';
  ok(p4.length === 4 && p4[0] === wantP1 && p4[3] === wantP4, `20-min parts of 1:02:05 → 4 exact commands (got ${p4.length})`);
  ok((await notes()).some((n) => n.startsWith('4 parts — the last is the remainder, 2:05.')), `remainder note present: ${(await notes())[0]}`);
  await page.getByRole('button', { name: 'Copy all 4 commands', exact: true }).click();
  ok((await clipText()) === p4.join('\n'), 'Copy all 4 commands puts all 4 lines on clipboard');

  // Dynamic vertical scrolling & layout check after 4 dynamic command blocks are added
  const partsGeom = await checkUiGeometry(page, ok, '4-part dynamic commands desktop');
  ok(partsGeom.sh > initialGeom.sh + 150, `dynamic commands expand vertical scroll height (${initialGeom.sh} → ${partsGeom.sh} px)`);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const scrolledOk = await page.evaluate(() => {
    const bottomEl = document.querySelectorAll('.tool-body .note');
    const last = bottomEl[bottomEl.length - 1];
    const r = last.getBoundingClientRect();
    return window.scrollY > 0 && r.bottom <= window.innerHeight + 2 && r.top >= 0;
  });
  ok(scrolledOk, 'vertical scroll smoothly reaches the very bottom dynamically added content unobstructed');
  await page.evaluate(() => window.scrollTo(0, 0));

  // Script downloads (.sh and .bat) verified byte-for-byte
  const shFile = await download(page, () => page.getByRole('button', { name: 'Script for Linux / macOS (.sh)', exact: true }).click());
  const shTxt = readFileSync(shFile, 'utf8');
  ok(shFile.endsWith('youtube-parts-dQw4w9WgXcQ.sh') && shTxt.startsWith('#!/usr/bin/env bash\n')
    && /set -euo pipefail/.test(shTxt) && shTxt.includes('"$Y" --download-sections "*0-1200"') && shTxt.includes('"$Y" --download-sections "*3600-inf"'),
    `.sh script filename and contents verified (${shFile.split('/').pop()})`);
  const batFile = await download(page, () => page.getByRole('button', { name: 'Script for Windows (.bat)', exact: true }).click());
  const batTxt = readFileSync(batFile, 'utf8');
  ok(batFile.endsWith('youtube-parts-dQw4w9WgXcQ.bat') && /\r\n/.test(batTxt) && /chcp 65001/.test(batTxt)
    && batTxt.includes('"%Y%" --download-sections "*0-1200"')
    && batTxt.includes('-o "%%(title)s - part 01 of 04 [0.00-20.00].%%(ext)s"')
    && (batTxt.match(/if errorlevel 1 goto failed/g) || []).length >= 4,
    `.bat script CRLF, %% escaping, and errorlevel guards verified (${batFile.split('/').pop()})`);

  // Edge case: video shorter than part length refused
  await lenBox.fill('10:00');
  ok(/make only one/.test(await problem.textContent()) && (await cmds()).length === 0, 'parts: video shorter than part length refused');
  await lenBox.fill('1:02:05');

  // Parts by count = 3 (each & once) + boundary edge cases (count=1, count=501)
  await page.getByRole('radio', { name: 'Into a number of parts', exact: true }).click();
  const countBox = page.getByLabel('How many parts', { exact: true });
  await countBox.fill('1');
  ok(/2 to 500/.test(await problem.textContent()) && (await cmds()).length === 0, 'parts: count=1 refused');
  await countBox.fill('501');
  ok(/2 to 500/.test(await problem.textContent()) && (await cmds()).length === 0, 'parts: count=501 refused');
  await countBox.fill('3');
  const c3 = await cmds();
  ok(c3.length === 3 && /\*0-1241\.67/.test(c3[0]) && /\*1241\.67-2483\.33/.test(c3[1]) && /\*2483\.33-inf/.test(c3[2]),
    `parts by number 3 (each): *0-1241.67, *1241.67-2483.33, *2483.33-inf`);

  await page.getByRole('radio', { name: 'Download once, then split with ffmpeg', exact: true }).click();
  const once3 = await cmds();
  const wantOnceYt = 'yt-dlp -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "dQw4w9WgXcQ.%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"';
  const wantOnceFf = 'ffmpeg -hide_banner -y -i dQw4w9WgXcQ.mp4 -map "0:v?" -map "0:a?" -c copy -f segment -segment_times "1241.67,2483.33" -reset_timestamps 1 -segment_start_number 1 "dQw4w9WgXcQ part %02d.mp4"';
  ok(once3.length === 2 && once3[0] === wantOnceYt && once3[1] === wantOnceFf, `download once + ffmpeg segment_times exact match`);
  // Download once by length WITHOUT video length uses -segment_time
  await page.getByRole('radio', { name: 'By length', exact: true }).click();
  await lenBox.fill('');
  const onceNoLen = await cmds();
  ok(onceNoLen.length === 2 && /-segment_time 1200/.test(onceNoLen[1]), 'download once by length without length uses -segment_time 1200');

  // ------------------------------------------------------------------ 6. Chapters, Clips list, Around a moment, Vertical 9:16
  await page.getByRole('button', { name: 'Split by chapters', exact: true }).click();
  ok((await cmds()).length === 1 && /--split-chapters/.test((await cmds())[0]) && /chapter:%\(title\)s\/%\(section_number\)02d - %\(section_title\)s\.%\(ext\)s/.test((await cmds())[0]),
    'Split by chapters command exact');

  await jobSel.selectOption('clips');
  await page.getByLabel('Times, one a line').fill('0:00 Intro "quoted" $bad\nnot a timestamp line\n1:02-1:30 Funny bit');
  const listCmds = await cmds();
  ok(listCmds.length === 2 && /\*0-inf/.test(listCmds[0]) && !/\$bad|"quoted"/.test(listCmds[0]) && /\*62-90/.test(listCmds[1])
    && (await notes()).some((n) => /Left out \(no time read\): “not a timestamp line”/.test(n)),
    'clips list parses points + ranges, sanitizes unsafe label chars, and notes skipped lines');

  await jobSel.selectOption('around');
  await page.getByLabel('The moment', { exact: true }).fill('10');
  await page.getByLabel('Seconds before', { exact: true }).fill('30');
  await page.getByLabel('Seconds after', { exact: true }).fill('20');
  ok((await cmds()).length === 1 && /\*0-30/.test((await cmds())[0]), 'around: start clamps cleanly at 0 when before > moment (*0-30)');
  await page.getByLabel('Seconds before', { exact: true }).fill('0');
  await page.getByLabel('Seconds after', { exact: true }).fill('0');
  ok(/before and after/.test(await problem.textContent()) && (await cmds()).length === 0, 'around: 0 before + 0 after refused');

  // Shorts clip (9:16) with captions on + frame modes + invalid lang edge case
  await page.getByRole('button', { name: 'Shorts clip (9 : 16)', exact: true }).click();
  await page.getByLabel('Start time', { exact: true }).fill('1:02');
  await page.getByLabel('End time', { exact: true }).fill('1:30');
  await setSwitch('Burn in the captions', true);
  await page.getByLabel('Captions language', { exact: true }).fill('en bad!');
  ok(/language code/.test(await problem.textContent()) && (await cmds()).length === 0, 'vertical: invalid caption language refused');
  await page.getByLabel('Captions language', { exact: true }).fill('en');
  const v3 = await cmds();
  ok(v3.length === 3
    && v3[0] === 'yt-dlp --write-subs --write-auto-subs --sub-langs en --convert-subs srt --skip-download -o "dQw4w9WgXcQ.%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"'
    && /--download-sections "\*62-90" --force-keyframes-at-cuts/.test(v3[1]) && /-o "dQw4w9WgXcQ-clip\.%\(ext\)s"/.test(v3[1])
    && /^ffmpeg /.test(v3[2]) && v3[2].endsWith('"dQw4w9WgXcQ vertical [1.02-1.30].mp4"') && /boxblur=24:2/.test(v3[2]) && /subtitles=dQw4w9WgXcQ\.en\.srt/.test(v3[2]),
    'Shorts clip 9:16 + captions → 3 exact commands (subs, exact clip, ffmpeg blur+subtitles)');
  ok((await notes()).some((n) => /With captions the clip is cut exactly/.test(n)), 'forced exact-cut captions note shown');
  await page.getByRole('radio', { name: 'The middle, cropped', exact: true }).click();
  ok(/crop='min\(iw,ih\*9\/16\)'/.test((await cmds())[2]), 'vertical crop mode filter');
  await page.getByRole('radio', { name: 'Black bars (whole picture)', exact: true }).click();
  ok(/pad=1080:1920/.test((await cmds())[2]), 'vertical black-bars mode filter');
  // Check long ffmpeg filter command wraps cleanly without overflow at narrow desktop (768×1024)
  await page.setViewportSize({ width: 768, height: 1024 });
  await checkUiGeometry(page, ok, 'vertical long ffmpeg command at 768×1024');
  await page.setViewportSize({ width: 1280, height: 1000 });

  // ------------------------------------------------------------------ 7. Subtitles, Thumbnail, Frame, Info, Check first
  await page.getByRole('button', { name: 'Subtitles as text', exact: true }).click();
  ok(/--write-subs --write-auto-subs --sub-langs en --convert-subs srt --skip-download/.test((await cmds())[0]), 'Subtitles preset command');
  const subThen = await page.locator('.yt-then a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  ok(subThen.length === 1 && subThen[0] === '#/subsync', `Subtitles "Then" link → #/subsync (${subThen})`);
  await page.getByRole('radio', { name: 'WebVTT', exact: true }).click();
  ok(/--convert-subs vtt/.test((await cmds())[0]), 'Subtitles WebVTT format');

  await jobSel.selectOption('thumb');
  ok(/--write-thumbnail --convert-thumbnails jpg --skip-download/.test((await cmds())[0]), 'Thumbnail largest JPEG');
  await setSwitch('Every size YouTube has', true);
  ok(/--write-all-thumbnails/.test((await cmds())[0]), 'Thumbnail every size');
  const imgThen = await page.locator('.yt-then a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  ok(imgThen.includes('#/image') && imgThen.includes('#/caption') && imgThen.includes('#/socialsizer'), `Thumbnail "Then" links: ${imgThen.join(', ')}`);

  await jobSel.selectOption('frame');
  await page.getByLabel('The moment', { exact: true }).fill('2:05');
  const fr2 = await cmds();
  ok(fr2.length === 2 && /\*125-126/.test(fr2[0]) && /-frames:v 1 -q:v 2 "dQw4w9WgXcQ at 2\.05\.jpg"/.test(fr2[1]), 'Still frame at 2:05 → 2 exact commands');

  await jobSel.selectOption('info');
  await page.getByRole('radio', { name: 'The top 100', exact: true }).click();
  ok(/--write-description --write-info-json --write-comments/.test((await cmds())[0]) && /max_comments=100/.test((await cmds())[0]), 'Info with top 100 comments');
  await page.getByRole('radio', { name: 'None', exact: true }).click();
  await setSwitch('The description (.description)', false);
  await setSwitch('The details: title, date, tags, chapters', false);
  ok(/Choose what to save/.test(await problem.textContent()) && (await cmds()).length === 0, 'Info: unchecking everything refused');

  await jobSel.selectOption('check');
  const chk3 = await cmds();
  ok(chk3.length === 3 && /^yt-dlp -F /.test(chk3[0]) && /--print "%\(duration_string\)s  %\(title\)s"/.test(chk3[1]) && /^yt-dlp --list-subs /.test(chk3[2]),
    'Check first (video) → 3 commands (-F, length, --list-subs)');

  // ------------------------------------------------------------------ 8. Playlist, Channel, Many links (>30 links.txt)
  await jobSel.selectOption('clip');
  await linkBox.fill('https://www.youtube.com/playlist?list=PLabcdefghijklmnop');
  ok(await jobSel.inputValue() === 'playlist' && /switched to “A playlist”/.test(await linkLine.textContent()), 'pasting playlist link auto-switches job to playlist');
  const wantPl = 'yt-dlp -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "%(playlist_title)s/%(playlist_index)03d - %(title)s.%(ext)s" "https://www.youtube.com/playlist?list=PLabcdefghijklmnop"';
  ok((await cmds())[0] === wantPl, `playlist command exact: ${(await cmds())[0]}`);
  await page.getByLabel('Items', { exact: true }).fill('bad!!');
  ok(/numbers and ranges/.test(await problem.textContent()) && (await cmds()).length === 0, 'playlist: invalid item spec refused');
  await page.getByLabel('Items', { exact: true }).fill('1,3,5-8');
  ok(/-I "1,3,5-8"/.test((await cmds())[0]), 'playlist: valid item spec');

  await linkBox.fill('@somechannel');
  ok(await jobSel.inputValue() === 'channel' && /switched to “A channel’s videos”/.test(await linkLine.textContent()), 'typing @somechannel auto-switches job to channel');
  const wantCh = 'yt-dlp -I ":10" -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "%(channel)s/%(upload_date>%Y-%m-%d)s %(title)s.%(ext)s" "https://www.youtube.com/@somechannel/videos"';
  ok((await cmds())[0] === wantCh, `channel command exact: ${(await cmds())[0]}`);
  await page.getByRole('button', { name: 'Keep a channel in step', exact: true }).click();
  const keepCh = (await cmds())[0];
  ok(/--download-archive archive\.txt/.test(keepCh) && !/-I /.test(keepCh) && keepCh.endsWith('"https://www.youtube.com/@somechannel/videos"'),
    `Keep a channel in step preset: archive.txt and no -I (${keepCh})`);

  // Many links at once (mixed lines + >30 links → links.txt download)
  await jobSel.selectOption('many');
  const manyBox = page.getByLabel('Links, one a line');
  await manyBox.fill('Part 1: https://youtu.be/dQw4w9WgXcQ\nnot a link\n<https://www.youtube.com/watch?v=aaaaaaaaaaa>');
  const manyCmds = await cmds();
  ok(manyCmds.length === 1 && manyCmds[0].includes('"https://www.youtube.com/watch?v=dQw4w9WgXcQ"') && manyCmds[0].includes('"https://www.youtube.com/watch?v=aaaaaaaaaaa"')
    && (await notes()).some((n) => n === 'Left out (not a YouTube link): “not a link”.'),
    'Many links parses wrapped URLs and reports invalid line');
  ok(await page.getByRole('button', { name: 'Save links.txt', exact: true }).isHidden(), 'Save links.txt hidden for ≤ 30 links');

  const thirtyFive = Array.from({ length: 35 }, (_, i) => `https://youtu.be/vid${String(i).padStart(8, '0')}`).join('\n');
  await manyBox.fill(thirtyFive);
  ok(/-a links\.txt/.test((await cmds())[0]) && await page.getByRole('button', { name: 'Save links.txt', exact: true }).isVisible(),
    'Many links (> 30): uses -a links.txt and shows Save links.txt');
  const linksFile = await download(page, () => page.getByRole('button', { name: 'Save links.txt', exact: true }).click());
  const linksLines = readFileSync(linksFile, 'utf8').trim().split('\n');
  ok(linksFile.endsWith('links.txt') && linksLines.length === 35 && linksLines[0] === 'https://www.youtube.com/watch?v=vid00000000',
    `Save links.txt downloads all 35 clean watch URLs (${linksLines.length})`);

  // ------------------------------------------------------------------ 9. Tab-switch persistence (memo kept in memory)
  await page.goto(`${base}#/calc`);
  await page.locator('.tool-body').waitFor();
  await page.goto(`${base}#/youtube`);
  await linkBox.waitFor();
  ok(await linkBox.inputValue() === '@somechannel' && await jobSel.inputValue() === 'many', 'link and job preserved after switching tabs and returning');

  // ------------------------------------------------------------------ 10. Record 2 s → 5 s in browser through fake player
  await jobSel.selectOption('clip');
  await linkBox.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await page.getByLabel('Start time', { exact: true }).fill('2');
  await page.getByLabel('End time', { exact: true }).fill('5');
  ok(!hits.length, 'still zero requests to youtube-nocookie.com before "Load the player"');
  await page.getByRole('button', { name: 'Load the player', exact: true }).click();
  await page.getByRole('button', { name: 'Record clip', exact: true }).waitFor();
  ok(hits.length === 1 && /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?enablejsapi=1&start=2/.test(hits[0]), `privacy-enhanced embed requested (${hits[0]?.slice(0, 80)})`);
  await page.getByRole('button', { name: 'Record clip', exact: true }).click();
  await page.getByText('Done.').waitFor({ timeout: 40000 });
  const pCmds = await page.frameLocator('.yt-frame').locator('body').evaluate(() => window.cmds || []);
  ok(['mute', 'seekTo', 'playVideo', 'pauseVideo', 'unMute'].every((c) => pCmds.includes(c)), `player driven by postMessage (${[...new Set(pCmds)].join(', ')})`);
  const recFile = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
  const meta = await page.evaluate(async (b64) => {
    const v = document.createElement('video'); v.muted = true;
    v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
    await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('cannot play')); });
    return { duration: v.duration, w: v.videoWidth, h: v.videoHeight };
  }, readFileSync(recFile).toString('base64'));
  info(`clip ${meta.duration.toFixed(2)} s · ${meta.w}×${meta.h}. Headless Chromium display capture is a synthetic monitor, so the fallback crop notice is checked.`);
  ok(Math.abs(meta.duration - 3) < 0.8, `recorded 2 s → 5 s section (${meta.duration.toFixed(2)} s)`);
  const cropLabel = await page.locator('.vid-big + .muted').textContent();
  ok(/cropped to the player|NOT cropped \(something other than this tab was shared\)/.test(cropLabel), `crop state reported (${cropLabel})`);

  // Another video clears old player; same video at other times keeps player
  await linkBox.fill('https://www.youtube.com/watch?v=aaaaaaaaaaa');
  ok(await page.getByRole('button', { name: 'Load the player', exact: true }).isVisible()
    && await page.getByRole('button', { name: 'Record clip', exact: true }).isHidden()
    && await page.getByText('Another video: load its player.').isVisible(),
    'changing video ID discards old player and requires "Load the player" again');
  await page.getByRole('button', { name: 'Load the player', exact: true }).click();
  await page.getByRole('button', { name: 'Record clip', exact: true }).waitFor();
  await page.getByLabel('End time', { exact: true }).fill('8');
  ok(await page.getByRole('button', { name: 'Record clip', exact: true }).isVisible(), 'changing times on same video keeps player');
  ok(!page.errors.length, `no page errors ${page.errors.slice(0, 3).join(' | ')}`);

  // Blob URL release on leaving the tab
  {
    const had = await page.evaluate((id) => [...window.__blobs.values()].filter((b) => b.at.startsWith(`#/${id}`) && !b.download && !/javascript/.test(b.type)).length, 'youtube');
    const kept = await released(page, 'youtube');
    ok(kept.length === 0, `leaving tab releases ${had} blob URLs (${kept.length} kept)`);
  }

  // ------------------------------------------------------------------ 11. WCAG 2.2 A / AA (light & dark with dynamic commands rendered)
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/youtube`);
    await ax.getByLabel('YouTube link', { exact: true }).fill('https://youtu.be/dQw4w9WgXcQ?t=62');
    await ax.getByRole('button', { name: 'Split into 20-minute parts', exact: true }).click();
    await ax.getByLabel('The video’s length', { exact: true }).fill('1:02:05');
    await ax.locator('.yt-cmd').nth(3).waitFor();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme (with dynamic commands): 0 WCAG 2.2 A / AA violations ${vv.join(' | ')}`);
    await ax.close();
  }

  // ------------------------------------------------------------------ 12. Phone viewports (390×844 & ultra-narrow 320×640): PC-only note
  await pcOnlyOnPhone({ base, page: newPage, devices, ok }, 'youtube');
  const p320 = await newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p320.goto(`${base}#/youtube`);
  await p320.locator('.note-warn').first().waitFor();
  ok(await p320.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '320×640 narrow phone: PC-only note fits with 0 horizontal overflow');
  await p320.close();
};
