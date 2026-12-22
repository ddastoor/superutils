// BPM & Key Detector (#/bpmkey, Media, PC + mobile; potentials #11):
// Verifies zero WASM loaded on open, interactive Tap Tempo pad, batch upload of two pure-JS-synthesized WAV tracks
// (120 BPM C major + 128 BPM A minor — zero ffmpeg dependency), lazy bpmkey.wasm loading, accurate BPM/Key/Camelot
// display, 12-note chromagram & 64-bin energy envelope rendering, active-track switching, CSV export contents,
// corrupt/empty file error handling, WCAG 2.2 A/AA light & dark themes, desktop + 390px + 320px zero overflow/clipping,
// and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/** Encode mono Float32 PCM to a standard 16-bit PCM WAV Buffer (zero external tools). */
function encodeWav16(samples, sr) {
  const dataLen = samples.length * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

/** Synthesize a rhythmic + harmonic test song WAV at `bpm` in `tonicPc` (major or minor). */
function synthTrackWav(bpm, tonicPc, isMinor, sec = 10, sr = 22050) {
  const n = Math.round(sr * sec);
  const pcm = new Float32Array(n);
  const beatS = (60 / bpm) * sr;
  let seed = 0x9e3779b9;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 0xffffffff) * 2 - 1; };

  // Rhythm layer
  for (let b = 0; b < Math.floor(n / beatS); b++) {
    const start = Math.round(b * beatS);
    const kickLen = Math.min(Math.round(sr * 0.1), n - start);
    let ph = 0;
    for (let i = 0; i < kickLen; i++) {
      const tm = i / sr;
      ph += (2 * Math.PI * (48 + 100 * Math.exp(-tm * 36))) / sr;
      pcm[start + i] += (b % 4 === 0 ? 0.55 : 0.42) * Math.exp(-tm * 24) * Math.sin(ph);
    }
    if (b % 2 === 1) {
      const snLen = Math.min(Math.round(sr * 0.06), n - start);
      for (let i = 0; i < snLen; i++) pcm[start + i] += 0.24 * Math.exp(-(i / sr) * 40) * rnd();
    }
  }

  // Harmonic cadence layer
  const base = 60 + tonicPc;
  const chords = isMinor
    ? [
        [base - 12, base, base + 3, base + 7],
        [base - 7, base + 5, base + 8, base + 12],
        [base - 5, base + 7, base + 11, base + 14],
        [base - 12, base, base + 3, base + 7],
        [base - 12, base, base + 3, base + 7],
      ]
    : [
        [base - 12, base, base + 4, base + 7],
        [base - 7, base + 5, base + 9, base + 12],
        [base - 5, base + 7, base + 11, base + 14],
        [base - 12, base, base + 4, base + 7],
        [base - 12, base, base + 4, base + 7],
      ];
  const chLen = Math.floor(n / chords.length);
  for (let c = 0; c < chords.length; c++) {
    const start = c * chLen;
    const len = c === chords.length - 1 ? n - start : chLen;
    const freqs = chords[c].map((m) => 440 * Math.pow(2, (m - 69) / 12));
    for (let i = 0; i < len; i++) {
      const tm = i / sr;
      let v = 0;
      for (let k = 0; k < freqs.length; k++) {
        const f = freqs[k];
        v += (k === 0 ? 0.24 : 0.16) * (Math.sin(2 * Math.PI * f * tm) + 0.4 * Math.sin(4 * Math.PI * f * tm) + 0.2 * Math.sin(6 * Math.PI * f * tm));
      }
      pcm[start + i] = Math.max(-0.98, Math.min(0.98, pcm[start + i] + v * 0.42));
    }
  }
  return encodeWav16(pcm, sr);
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
  const dir = mkdtempSync(join(tmpdir(), 'su-bpmkey-e2e-'));

  try {
    const wavCMaj120 = synthTrackWav(120, 0, false, 10, 22050);
    const wavAMin128 = synthTrackWav(128, 9, true, 10, 22050);

    // ---- 1. Open #/bpmkey: zero WASM loaded on open ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/bpmkey`);
    await p.locator('.drop').waitFor();
    ok(!fetched.some((u) => /bpmkey.*\.wasm/i.test(u)), 'no bpmkey.wasm loaded on tab open');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Interactive Tap Tempo works immediately with zero upload ----
    const tapBtn = p.getByRole('button', { name: 'Tap beat' });
    await tapBtn.click();
    await p.waitForTimeout(480);
    await tapBtn.click();
    await p.waitForTimeout(480);
    await tapBtn.click();
    const tapText = await p.locator('.bk-tap-val').textContent();
    ok(/\d+\.\d BPM/.test(tapText || ''), `Tap Tempo calculates live BPM (${tapText})`);
    await p.getByRole('button', { name: 'Reset' }).click();
    ok((await p.locator('.bk-tap-val').textContent()) === 'Tap to measure', 'Tap Tempo resets cleanly');

    // ---- 3. Upload 2 synthesized WAV tracks in one batch ----
    await p.locator('.drop input[type=file]').setInputFiles([
      { name: 'sunrise-120-cmaj.wav', mimeType: 'audio/wav', buffer: wavCMaj120 },
      { name: 'club-128-amin.wav', mimeType: 'audio/wav', buffer: wavAMin128 },
    ]);
    await p.locator('.bk-row-btn').nth(1).waitFor({ timeout: 20000 });
    ok(fetched.some((u) => /bpmkey.*\.wasm/i.test(u)), 'bpmkey.wasm loaded lazily on first audio file');
    ok((await p.locator('.bk-row-btn').count()) === 2, 'batch table displays both analyzed tracks');
    ok((await p.locator('.bk-chroma-col').count()) === 12, 'renders 12 pitch-class chromagram bars');
    ok((await p.locator('.bk-energy-bar').count()) === 64, 'renders 64 loudness envelope bars');
    ok(await p.locator('.bk-audio').getAttribute('src').then((s) => !!s && s.startsWith('blob:')), 'audio preview element populated with blob URL');

    // Verify active track (last in batch = club-128-amin.wav)
    const activeHero = await p.locator('.bk-hero-val').allTextContents();
    const bpm2 = parseFloat(activeHero[0] || '0');
    ok(Math.abs(bpm2 - 128) <= 2.0, `track 2 hero BPM near 128 (${activeHero[0]})`);
    ok((activeHero[1] || '').includes('A minor'), `track 2 hero Key is A minor (${activeHero[1]})`);
    ok((await p.locator('.bk-badge-accent').textContent())?.includes('8A'), 'Camelot badge shows 8A for A minor');

    // Switch to Track 1 in batch table
    await p.locator('.bk-row-btn', { hasText: 'sunrise-120-cmaj.wav' }).click();
    const hero1 = await p.locator('.bk-hero-val').allTextContents();
    const bpm1 = parseFloat(hero1[0] || '0');
    ok(Math.abs(bpm1 - 120) <= 2.0, `track 1 hero BPM near 120 (${hero1[0]})`);
    ok((hero1[1] || '').includes('C major'), `track 1 hero Key is C major (${hero1[1]})`);
    ok((await p.locator('.bk-badge-accent').textContent())?.includes('8B'), 'Camelot badge shows 8B for C major');

    // ---- 4. Export CSV & verify contents ----
    const [dlCsv] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Export CSV' }).click(),
    ]);
    const csvPath = join(dir, 'bpm-key-analysis.csv');
    await dlCsv.saveAs(csvPath);
    const csvText = readFileSync(csvPath, 'utf8');
    ok(csvText.includes('sunrise-120-cmaj.wav') && csvText.includes('C major,8B'), 'exported CSV includes track 1 C major / 8B');
    ok(csvText.includes('club-128-amin.wav') && csvText.includes('A minor,8A'), 'exported CSV includes track 2 A minor / 8A');

    await checkGeometry(p, ok, 'desktop active analysis');

    // ---- 5. Corrupt & empty file error handling ----
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'empty.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.alloc(0),
    });
    await p.waitForTimeout(300);
    ok((await p.locator('.bk-row-btn').count()) === 2, '0-byte audio file rejected without disturbing valid rows');

    // ---- 6. Clear all resets UI & leaving tab releases all blob URLs ----
    await p.getByRole('button', { name: 'Clear all' }).click();
    ok((await p.locator('.bk-row-btn').count()) === 0, 'Clear all empties track table');
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'sunrise-120-cmaj.wav',
      mimeType: 'audio/wav',
      buffer: wavCMaj120,
    });
    await p.locator('.bk-row-btn').first().waitFor({ timeout: 20000 });
    ok((await ctx.released(p, 'bpmkey')).length === 0, 'leaving #/bpmkey releases all audio blob URLs');

    // ---- 7. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/bpmkey`);
      await ap.locator('.drop input[type=file]').setInputFiles({
        name: 'sunrise-120-cmaj.wav',
        mimeType: 'audio/wav',
        buffer: wavCMaj120,
      });
      await ap.locator('.bk-row-btn').first().waitFor({ timeout: 20000 });
      await ap.addScriptTag({ content: AXE });
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
      await ap.close();
    }

    // ---- 8. Mobile 390px & 320px geometry + phoneLayout ----
    for (const vp of [{ width: 390, height: 844, name: 'phone 390' }, { width: 320, height: 640, name: 'phone 320' }]) {
      const m = await newPage({ ...devices['iPhone 13'], viewport: { width: vp.width, height: vp.height } });
      await m.goto(`${base}#/bpmkey`);
      await m.locator('.drop input[type=file]').setInputFiles({
        name: 'sunrise-120-cmaj.wav',
        mimeType: 'audio/wav',
        buffer: wavCMaj120,
      });
      await m.locator('.bk-row-btn').first().waitFor({ timeout: 20000 });
      await checkGeometry(m, ok, vp.name);
      await m.close();
    }
    await phoneLayout(ctx, 'bpmkey');

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
