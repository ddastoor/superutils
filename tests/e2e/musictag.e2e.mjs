// Music Tag Editor (#/musictag, Media, PC + mobile; potentials #19):
// Verifies zero WASM loaded on open, real multi-format batch upload (MP3 + FLAC + M4A + OGG + Opus),
// track switching, audio preview, full tag editing, Cover Art upload + camera button compliance,
// Batch Album Helper (shared album/year/cover + auto-numbering), individual MP3 download verified by ffprobe,
// renamed ZIP batch export verified via unzipSync + ffprobe, corrupt file error handling, WCAG 2.2 A/AA
// in light & dark themes, desktop + 390px + 320px geometry, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { unzipSync } from 'fflate';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

function runCmd(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function ffprobeSummary(filePath) {
  const j = JSON.parse(runCmd('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format_tags:stream_tags:stream=codec_name,codec_type',
    '-of', 'json',
    filePath,
  ]));
  const tags = {};
  for (const [k, v] of Object.entries(j.format?.tags || {})) tags[k.toLowerCase()] = v;
  for (const s of j.streams || []) {
    if (s.codec_type === 'audio') {
      for (const [k, v] of Object.entries(s.tags || {})) tags[k.toLowerCase()] = v;
    }
  }
  const hasCover = (j.streams || []).some((s) => s.codec_type === 'video' && (s.codec_name === 'mjpeg' || s.codec_name === 'png'));
  return { tags, hasCover };
}

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('button, input, select, textarea')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > window.innerWidth + 2 || r.left < -2) {
        clipped.push(`${el.tagName}.${el.className}: [${Math.round(r.left)},${Math.round(r.right)}] > ${window.innerWidth}`);
      }
    }
    return { docOverflow, clipped };
  });
  ok(res.docOverflow <= 1, `${label}: zero horizontal page overflow (${res.docOverflow} px)`);
  ok(!res.clipped.length, `${label}: zero clipped controls ${res.clipped.join('; ')}`);
}

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;
  const dir = mkdtempSync(join(tmpdir(), 'su-musictag-e2e-'));

  try {
    // Generate real audio fixtures + PNG cover via ffmpeg
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.4', '-c:a', 'libmp3lame', '-q:a', '5', 'one.mp3'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=523:duration=0.4', '-c:a', 'flac', 'two.flac'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=659:duration=0.4', '-c:a', 'aac', '-movflags', '+faststart', 'three.m4a'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=0.4', '-c:a', 'libvorbis', 'four.ogg'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=392:duration=0.4', '-c:a', 'libopus', 'five.opus'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x16a34a:s=64x64:d=0.1', '-frames:v', '1', 'cover.png'], dir);

    // ---- 1. Open #/musictag: zero WASM loaded on open ----
    const p = await newPage();
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/musictag`);
    await p.locator('.drop').first().waitFor();
    ok(!fetched.some((u) => /taglib|\.wasm/i.test(u)), 'no TagLib WASM loaded on tab open');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Upload 5 multi-format audio files ----
    await p.locator('.drop input[type=file]').first().setInputFiles([
      { name: 'one.mp3', mimeType: 'audio/mpeg', buffer: readFileSync(join(dir, 'one.mp3')) },
      { name: 'two.flac', mimeType: 'audio/flac', buffer: readFileSync(join(dir, 'two.flac')) },
      { name: 'three.m4a', mimeType: 'audio/mp4', buffer: readFileSync(join(dir, 'three.m4a')) },
      { name: 'four.ogg', mimeType: 'audio/ogg', buffer: readFileSync(join(dir, 'four.ogg')) },
      { name: 'five.opus', mimeType: 'audio/opus', buffer: readFileSync(join(dir, 'five.opus')) },
    ]);

    await p.locator('.mt-track-row').nth(4).waitFor({ timeout: 20000 });
    ok((await p.locator('.mt-track-row').count()) === 5, 'loaded all 5 tracks (MP3, FLAC, M4A, OGG, Opus)');
    ok(fetched.some((u) => /taglib-web.*\.wasm/i.test(u)), 'TagLib WASM lazily loaded upon file upload');

    const audioSrc = await p.locator('.mt-audio').getAttribute('src');
    ok(!!audioSrc && audioSrc.startsWith('blob:'), 'audio preview player has active blob URL');

    // ---- 3. Edit tags & attach Cover Art on Track 1 (MP3) ----
    await p.getByLabel('Title', { exact: true }).fill('Morning Raga');
    await p.getByLabel('Artist', { exact: true }).fill('Sitar Trio');
    await p.getByLabel('Album', { exact: true }).fill('Dawn Sessions');
    await p.getByLabel('Year / Date', { exact: true }).fill('2026');
    await p.getByLabel('Track (N or N/Total)', { exact: true }).fill('1/5');
    await p.getByLabel('Disc (N or N/Total)', { exact: true }).fill('1/1');
    await p.getByLabel('Genre', { exact: true }).fill('Classical');
    await p.getByLabel('Lyrics', { exact: true }).fill('First line\nSecond line');

    // Verify camera/webcam button exists inside Cover Art card (camera rule)
    const coverCard = p.locator('.card', { hasText: 'Cover Art' });
    ok((await coverCard.getByRole('button', { name: /camera|webcam/i }).count()) >= 1, 'Cover Art card includes camera/webcam button');

    await coverCard.locator('input[type=file]').setInputFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: readFileSync(join(dir, 'cover.png')),
    });
    await p.locator('.mt-cover-img').waitFor({ timeout: 10000 });
    ok(await p.locator('.mt-cover-meta').textContent().then((s) => /64×64.*PNG/.test(s || '')), 'cover art preview shows 64×64 PNG metadata');

    // ---- 4. Save single edited MP3 & verify independently with ffprobe ----
    const [dlSingle] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Save track' }).click(),
    ]);
    const savedMp3Path = join(dir, 'dl-one.mp3');
    await dlSingle.saveAs(savedMp3Path);
    const fpMp3 = ffprobeSummary(savedMp3Path);
    ok(fpMp3.tags.title === 'Morning Raga' && fpMp3.tags.artist === 'Sitar Trio', 'downloaded MP3 contains edited title & artist in ffprobe');
    ok(fpMp3.tags.track === '1/5' && fpMp3.tags.date === '2026', 'downloaded MP3 contains track 1/5 & year 2026');
    ok(fpMp3.hasCover, 'downloaded MP3 contains embedded PNG cover art stream');

    // ---- 5. Batch Album Helper: apply shared album/year/cover + auto-number across all 5 tracks ----
    await p.locator('.mt-batch-summary').click();
    await p.getByLabel('Shared album', { exact: true }).fill('Evening Anthology');
    await p.getByLabel('Shared album artist').fill('Various Artists');
    await p.getByLabel('Shared year').fill('2026');
    await p.locator('label.switch', { hasText: 'Apply current track’s cover art to all tracks' }).click();
    await p.getByRole('button', { name: 'Apply to all tracks' }).click();

    // Switch to Track 2 (FLAC) and verify batch values + cover propagated
    await p.locator('.mt-track-select').nth(1).click();
    ok((await p.getByLabel('Album', { exact: true }).inputValue()) === 'Evening Anthology', 'Track 2 (FLAC) received shared album');
    ok((await p.getByLabel('Track (N or N/Total)').inputValue()) === '2/5', 'Track 2 (FLAC) auto-numbered 2/5');
    ok(await p.locator('.mt-cover-img').isVisible(), 'Track 2 (FLAC) received shared cover art');
    await p.getByLabel('Title', { exact: true }).fill('Second Movement');

    // ---- 6. Enable filename rename & Download all (.zip), verify contents with unzipSync + ffprobe ----
    await p.locator('label.switch', { hasText: 'Rename saved files from tags' }).click();
    const [dlZip] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Download all (.zip)' }).click(),
    ]);
    const savedZipPath = join(dir, 'batch.zip');
    await dlZip.saveAs(savedZipPath);
    const entries = unzipSync(new Uint8Array(readFileSync(savedZipPath)));
    const names = Object.keys(entries);
    ok(names.length === 5, `ZIP archive contains all 5 tracks (${names.join(', ')})`);
    ok(names.includes('01 - Sitar Trio - Morning Raga.mp3'), 'ZIP renamed track 1 from tags');
    ok(names.includes('02 - Second Movement.flac'), 'ZIP renamed track 2 from tags');

    // Verify FLAC & Opus inside ZIP with ffprobe
    const flacFromZip = join(dir, 'zip-two.flac');
    writeFileSync(flacFromZip, entries['02 - Second Movement.flac']);
    const fpFlac = ffprobeSummary(flacFromZip);
    ok(fpFlac.tags.album === 'Evening Anthology' && fpFlac.tags.track === '2/5' && fpFlac.hasCover, 'FLAC in ZIP has batch album, track 2/5 & cover art');

    const opusName = names.find((n) => n.endsWith('.opus'));
    ok(!!opusName, 'Opus track present in ZIP');
    const opusFromZip = join(dir, 'zip-five.opus');
    writeFileSync(opusFromZip, entries[opusName]);
    const fpOpus = ffprobeSummary(opusFromZip);
    ok(fpOpus.tags.album === 'Evening Anthology' && fpOpus.tags.track === '5/5' && fpOpus.hasCover, 'Opus in ZIP has batch album, track 5/5 & RFC 7845 cover art');

    await checkGeometry(p, ok, 'desktop active workspace');

    // ---- 7. Corrupt file error handling ----
    await p.locator('.drop input[type=file]').first().setInputFiles({
      name: 'corrupt.mp3',
      mimeType: 'audio/mpeg',
      buffer: Buffer.from('definitely not valid audio bytes'),
    });
    await p.locator('.toast').first().waitFor({ timeout: 5000 });
    ok((await p.locator('.mt-track-row').count()) === 5, 'corrupt file rejected without breaking existing tracks');

    // ---- 8. WCAG 2.2 A/AA in light & dark themes (with active workspace) ----
    const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true });
    await ap.goto(`${base}#/musictag`);
    await ap.locator('.drop input[type=file]').first().setInputFiles([
      { name: 'one.mp3', mimeType: 'audio/mpeg', buffer: readFileSync(join(dir, 'one.mp3')) },
      { name: 'two.flac', mimeType: 'audio/flac', buffer: readFileSync(join(dir, 'two.flac')) },
    ]);
    await ap.locator('.mt-track-row').nth(1).waitFor({ timeout: 15000 });
    await ap.addScriptTag({ content: AXE });
    for (const theme of ['light', 'dark']) {
      await ap.evaluate((th) => { document.documentElement.dataset.theme = th; }, theme);
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
    }
    await ap.close();

    // ---- 9. Mobile 390px & 320px geometry + phoneLayout ----
    for (const vp of [{ width: 390, height: 844, name: 'phone 390' }, { width: 320, height: 640, name: 'phone 320' }]) {
      const m = await newPage({ ...devices['iPhone 13'], viewport: { width: vp.width, height: vp.height } });
      await m.goto(`${base}#/musictag`);
      await m.locator('.drop input[type=file]').first().setInputFiles([
        { name: 'one.mp3', mimeType: 'audio/mpeg', buffer: readFileSync(join(dir, 'one.mp3')) },
      ]);
      await m.locator('.mt-track-row').first().waitFor({ timeout: 15000 });
      await checkGeometry(m, ok, vp.name);
      await m.close();
    }
    await phoneLayout(ctx, 'musictag');

    // ---- 10. Clear all ----
    await p.getByRole('button', { name: 'Clear all', exact: true }).click();
    ok((await p.locator('.mt-track-row').count()) === 0, 'Clear all empties track list');
    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
