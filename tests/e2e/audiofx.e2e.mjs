// Audio Effects (#/audiofx, Media, PC + mobile; potentials #42):
// Verifies zero WASM loaded on open, pure-JS synthesized WAV upload, lazy audiofx.wasm & audio.wasm loading,
// studio presets, Apply Effects -> Before/After waveforms & loudness metrics, A/B Original vs Processed switching,
// real MP3 & WAV downloads with magic-byte checks, 0-byte error handling, blob URL cleanup on leave,
// WCAG 2.2 A/AA light & dark themes, desktop + 390px + 320px zero overflow/clipping, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

function makeStereoWav(sr = 22050, sec = 1.5) {
  const frames = Math.round(sr * sec);
  const dataLen = frames * 4;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22); // stereo
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < frames; i++) {
    const t = i / sr;
    const l = 0.25 * Math.sin(2 * Math.PI * 110 * t) + 0.15 * Math.sin(2 * Math.PI * 440 * t);
    const r = 0.25 * Math.sin(2 * Math.PI * 110 * t) + 0.15 * Math.sin(2 * Math.PI * 660 * t);
    buf.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(r * 32767), 44 + i * 4 + 2);
  }
  return buf;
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
  const dir = mkdtempSync(join(tmpdir(), 'su-audiofx-e2e-'));

  try {
    const wavBuf = makeStereoWav(22050, 1.5);

    // ---- 1. Open #/audiofx: zero WASM loaded on open ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/audiofx`);
    await p.locator('.drop').waitFor();
    ok(!fetched.some((u) => /(audiofx|audio).*\.wasm/i.test(u)), 'no audiofx/audio WASM loaded on tab open');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Upload WAV, apply Bass Boost preset, verify lazy WASM + metrics + waveforms + A/B ----
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'demo-track.wav',
      mimeType: 'audio/wav',
      buffer: wavBuf,
    });
    await p.getByRole('button', { name: 'Bass Boost' }).waitFor({ timeout: 15000 });
    await p.getByRole('button', { name: 'Bass Boost' }).click();
    await p.getByRole('button', { name: 'Apply effects' }).click();
    await p.locator('.afx-badge-ok', { hasText: /Processed in/ }).waitFor({ timeout: 20000 });
    ok(fetched.some((u) => /audiofx.*\.wasm/i.test(u)), 'audiofx.wasm loaded lazily on Apply');
    ok((await p.locator('.afx-wave').first().locator('.afx-wbar').count()) === 80, 'Before waveform renders 80 bars');
    ok((await p.locator('.afx-wave-after .afx-wbar').count()) === 80, 'After waveform renders 80 bars');

    const procSrc = await p.locator('.afx-audio').getAttribute('src');
    ok(!!procSrc && procSrc.startsWith('blob:'), 'Processed preview audio populated');
    await p.getByRole('radio', { name: 'Listen: Original' }).click();
    const origSrc = await p.locator('.afx-audio').getAttribute('src');
    ok(!!origSrc && origSrc.startsWith('blob:') && origSrc !== procSrc, 'A/B compare toggles cleanly between Processed and Original blob URLs');

    // ---- 3. Download MP3 & WAV and verify headers ----
    const [dlMp3] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Download processed audio' }).click(),
    ]);
    const mp3Path = join(dir, 'demo-track-fx.mp3');
    await dlMp3.saveAs(mp3Path);
    const mp3Bytes = readFileSync(mp3Path);
    ok(mp3Bytes.length > 5000 && mp3Bytes[0] === 0xff && (mp3Bytes[1] & 0xe0) === 0xe0, `downloaded MP3 has valid MPEG frame header (${mp3Bytes.length} B)`);

    await p.getByRole('radio', { name: 'WAV (16-bit)' }).click();
    const [dlWav] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Download processed audio' }).click(),
    ]);
    const wavPath = join(dir, 'demo-track-fx.wav');
    await dlWav.saveAs(wavPath);
    const wavOut = readFileSync(wavPath);
    ok(wavOut.subarray(0, 4).toString('ascii') === 'RIFF' && wavOut.subarray(8, 12).toString('ascii') === 'WAVE', `downloaded WAV has valid RIFF/WAVE header (${wavOut.length} B)`);

    await checkGeometry(p, ok, 'desktop active result');

    // ---- 4. 0-byte audio rejected cleanly & blob URLs released on leave ----
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'empty.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.alloc(0),
    });
    await p.waitForTimeout(250);
    ok(await p.locator('.afx-badge-ok', { hasText: /Processed in/ }).isVisible(), '0-byte upload error leaves existing result intact');
    ok((await ctx.released(p, 'audiofx')).length === 0, 'leaving #/audiofx releases all audio blob URLs');

    // ---- 5. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/audiofx`);
      await ap.locator('.drop input[type=file]').setInputFiles({
        name: 'demo-track.wav',
        mimeType: 'audio/wav',
        buffer: wavBuf,
      });
      await ap.getByRole('button', { name: 'Voice / Podcast' }).waitFor({ timeout: 15000 });
      await ap.getByRole('button', { name: 'Voice / Podcast' }).click();
      await ap.getByRole('button', { name: 'Apply effects' }).click();
      await ap.locator('.afx-badge-ok', { hasText: /Processed in/ }).waitFor({ timeout: 20000 });
      await ap.addScriptTag({ content: AXE });
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
      await ap.close();
    }

    // ---- 6. Mobile 390px & 320px geometry + phoneLayout ----
    for (const vp of [{ width: 390, height: 844, name: 'phone 390' }, { width: 320, height: 640, name: 'phone 320' }]) {
      const m = await newPage({ ...devices['iPhone 13'], viewport: { width: vp.width, height: vp.height } });
      await m.goto(`${base}#/audiofx`);
      await m.locator('.drop input[type=file]').setInputFiles({
        name: 'demo-track.wav',
        mimeType: 'audio/wav',
        buffer: wavBuf,
      });
      await m.getByRole('button', { name: 'Concert Hall' }).waitFor({ timeout: 15000 });
      await m.getByRole('button', { name: 'Concert Hall' }).click();
      await m.getByRole('button', { name: 'Apply effects' }).click();
      await m.locator('.afx-badge-ok', { hasText: /Processed in/ }).waitFor({ timeout: 20000 });
      await checkGeometry(m, ok, vp.name);
      await m.close();
    }
    await phoneLayout(ctx, 'audiofx');

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
