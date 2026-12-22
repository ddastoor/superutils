// Hidden Message (Steganography) (#/stego, Security, PC + mobile; potentials #37):
// Verifies zero WASM loaded on open, webcam/camera button compliance, encrypted Photo -> PNG Hide & Reveal
// (incl. wrong password rejection, LSB plane visual inspector, exact Unicode text recovery), unencrypted 2-bit
// secret binary file Hide & Reveal (byte-for-byte downloaded file check), encrypted WAV Audio Hide & Reveal,
// non-stego image warning, blob URL cleanup on leave, WCAG 2.2 A/AA light & dark themes, desktop + 390px + 320px
// zero overflow/clipping, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

function makeWav16(sr = 22050, sec = 2) {
  const n = Math.round(sr * sec);
  const dataLen = n * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(16000 * Math.sin((2 * Math.PI * 330 * i) / sr)), 44 + i * 2);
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
  const dir = mkdtempSync(join(tmpdir(), 'su-stego-e2e-'));

  try {
    const coverPng = readFileSync(new URL('../fixtures/images/coffee.png', import.meta.url));
    const coverWav = makeWav16(22050, 2);

    // ---- 1. Open #/stego: zero WASM loaded on open, webcam button present ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/stego`);
    await p.locator('.drop').first().waitFor();
    ok(!fetched.some((u) => /stego.*\.wasm|oxipng|metacore.*\.wasm/i.test(u)), 'no stego/PNG WASM loaded on tab open');
    ok((await p.getByRole('button', { name: /camera|webcam/i }).count()) >= 1, 'camera/webcam button present beside photo cover picker');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Hide encrypted Unicode message inside coffee.png -> download stego PNG ----
    const secretMsg = 'Rendezvous at Pier 9 — नमस्ते 🔐 (Argon2id + ChaCha20-Poly1305)';
    await p.locator('.drop input[type=file]').first().setInputFiles({
      name: 'coffee.png',
      mimeType: 'image/png',
      buffer: coverPng,
    });
    await p.locator('.sg-info-row .sg-badge').first().waitFor({ timeout: 15000 });
    await p.locator('#sg-secret-text').fill(secretMsg);
    await p.locator('#sg-hide-pw').fill('my-strong-passphrase');
    await p.getByRole('button', { name: 'Hide & create file' }).click();
    await p.locator('.sg-badge-ok', { hasText: /PSNR/ }).waitFor({ timeout: 25000 });
    ok(fetched.some((u) => /stego.*\.wasm/i.test(u)), 'stego.wasm loaded lazily on Hide');

    // Toggle LSB visual plane inspector
    const lsbBtn = p.getByRole('button', { name: 'Inspect LSB plane' });
    await lsbBtn.click();
    ok((await p.getByRole('button', { name: 'Show normal photo' }).getAttribute('aria-pressed')) === 'true', 'LSB plane visual inspector toggles cleanly');

    const [dlStegoPng] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: /Download coffee-hidden\.png/ }).click(),
    ]);
    const stegoPngPath = join(dir, 'coffee-hidden.png');
    await dlStegoPng.saveAs(stegoPngPath);
    const stegoPngBytes = readFileSync(stegoPngPath);
    ok(stegoPngBytes[0] === 0x89 && stegoPngBytes[1] === 0x50 && stegoPngBytes[2] === 0x4e && stegoPngBytes[3] === 0x47, `downloaded stego file is valid PNG (${stegoPngBytes.length} B)`);

    // ---- 3. Switch to Reveal -> upload stego PNG -> wrong pw rejected -> right pw recovers exact text ----
    await p.getByRole('radio', { name: 'Reveal a secret' }).click();
    await p.locator('.drop:visible input[type=file]').setInputFiles({
      name: 'coffee-hidden.png',
      mimeType: 'image/png',
      buffer: stegoPngBytes,
    });
    await p.locator('#sg-reveal-pw').waitFor({ state: 'visible', timeout: 15000 });
    await p.locator('#sg-reveal-pw').fill('wrong-password');
    await p.getByRole('button', { name: 'Unlock & reveal' }).click();
    await p.locator('.note-err').waitFor({ timeout: 15000 });
    ok((await p.locator('.note-err').textContent())?.toLowerCase().includes('wrong password'), 'wrong password cleanly rejected on Reveal');

    await p.locator('#sg-reveal-pw').fill('my-strong-passphrase');
    await p.getByRole('button', { name: 'Unlock & reveal' }).click();
    await p.locator('.sg-revealed-text').waitFor({ state: 'visible', timeout: 15000 });
    ok((await p.locator('.sg-revealed-text').textContent()) === secretMsg, 'Reveal recovers exact Unicode encrypted message from downloaded PNG');

    // Non-stego image warning
    await p.locator('.drop:visible input[type=file]').setInputFiles({
      name: 'plain.png',
      mimeType: 'image/png',
      buffer: coverPng,
    });
    await p.locator('.note-warn').waitFor({ timeout: 15000 });
    ok((await p.locator('.note-warn').textContent())?.includes('No hidden SuperUtils message'), 'clean PNG reports no hidden message found');

    // ---- 4. Hide unencrypted 2-bit secret binary file in PNG -> Reveal auto-unlocks & downloads exact bytes ----
    await p.getByRole('radio', { name: 'Hide a secret' }).click();
    await p.getByRole('radio', { name: 'Secret file' }).click();
    await p.getByRole('radio', { name: '2-bit LSB (2× capacity)' }).click();
    await p.locator('#sg-hide-pw').fill('');
    const secretBin = Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x00, 0x11, 0x22, 0x33, 0x7f, 0x80, 0xfe, 0xff]);
    await p.locator('.drop:visible input[type=file]').nth(1).setInputFiles({
      name: 'vault-key.bin',
      mimeType: 'application/octet-stream',
      buffer: secretBin,
    });
    await p.getByRole('button', { name: 'Hide & create file' }).click();
    await p.locator('.sg-badge', { hasText: '2-bit LSB' }).waitFor({ timeout: 25000 });
    const [dlBinPng] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: /Download coffee-hidden\.png/ }).click(),
    ]);
    const binPngPath = join(dir, 'bin-hidden.png');
    await dlBinPng.saveAs(binPngPath);

    await p.getByRole('radio', { name: 'Reveal a secret' }).click();
    await p.locator('.drop:visible input[type=file]').setInputFiles({
      name: 'bin-hidden.png',
      mimeType: 'image/png',
      buffer: readFileSync(binPngPath),
    });
    const saveExtBtn = p.getByRole('button', { name: 'Download vault-key.bin' });
    await saveExtBtn.waitFor({ state: 'visible', timeout: 15000 });
    const [dlExt] = await Promise.all([p.waitForEvent('download'), saveExtBtn.click()]);
    const extPath = join(dir, 'vault-key.bin');
    await dlExt.saveAs(extPath);
    ok(readFileSync(extPath).equals(secretBin), 'extracted hidden binary file matches original bytes 100%');

    // ---- 5. Audio WAV Hide (encrypted) -> WAV download -> Reveal -> exact text ----
    await p.getByRole('radio', { name: 'Hide a secret' }).click();
    await p.getByRole('radio', { name: 'Audio → WAV' }).click();
    await p.getByRole('radio', { name: 'Text message' }).click();
    await p.getByRole('radio', { name: '1-bit LSB (stealth)' }).click();
    await p.locator('.drop:visible input[type=file]').first().setInputFiles({
      name: 'tone.wav',
      mimeType: 'audio/wav',
      buffer: coverWav,
    });
    await p.locator('.sg-info-row .sg-badge', { hasText: 'tone.wav' }).waitFor({ timeout: 15000 });
    await p.locator('#sg-secret-text').fill('Whispered in 16-bit PCM WAV');
    await p.locator('#sg-hide-pw').fill('audio-key');
    await p.getByRole('button', { name: 'Hide & create file' }).click();
    await p.locator('.sg-badge-ok', { hasText: /SNR/ }).waitFor({ timeout: 25000 });
    const [dlWav] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: /Download tone-hidden\.wav/ }).click(),
    ]);
    const wavPath = join(dir, 'tone-hidden.wav');
    await dlWav.saveAs(wavPath);

    await p.getByRole('radio', { name: 'Reveal a secret' }).click();
    await p.locator('.drop:visible input[type=file]').setInputFiles({
      name: 'tone-hidden.wav',
      mimeType: 'audio/wav',
      buffer: readFileSync(wavPath),
    });
    await p.locator('#sg-reveal-pw').waitFor({ state: 'visible', timeout: 15000 });
    await p.locator('#sg-reveal-pw').fill('audio-key');
    await p.getByRole('button', { name: 'Unlock & reveal' }).click();
    await p.locator('.sg-revealed-text', { hasText: 'Whispered in 16-bit PCM WAV' }).waitFor({ timeout: 15000 });
    ok(true, 'encrypted WAV audio stego round-trip recovers exact message');

    await checkGeometry(p, ok, 'desktop active reveal');
    ok((await ctx.released(p, 'stego')).length === 0, 'leaving #/stego releases all blob URLs');

    // ---- 6. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/stego`);
      await ap.locator('.drop input[type=file]').first().setInputFiles({
        name: 'coffee.png',
        mimeType: 'image/png',
        buffer: coverPng,
      });
      await ap.locator('.sg-info-row .sg-badge').first().waitFor({ timeout: 15000 });
      await ap.locator('#sg-secret-text').fill('Accessibility check');
      await ap.getByRole('button', { name: 'Hide & create file' }).click();
      await ap.locator('.sg-badge-ok', { hasText: /PSNR/ }).waitFor({ timeout: 25000 });
      await ap.addScriptTag({ content: AXE });
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
      await ap.close();
    }

    // ---- 7. Mobile 390px & 320px geometry + phoneLayout ----
    for (const vp of [{ width: 390, height: 844, name: 'phone 390' }, { width: 320, height: 640, name: 'phone 320' }]) {
      const m = await newPage({ ...devices['iPhone 13'], viewport: { width: vp.width, height: vp.height } });
      await m.goto(`${base}#/stego`);
      await m.locator('.drop input[type=file]').first().setInputFiles({
        name: 'coffee.png',
        mimeType: 'image/png',
        buffer: coverPng,
      });
      await m.locator('.sg-info-row .sg-badge').first().waitFor({ timeout: 15000 });
      await m.locator('#sg-secret-text').fill('Mobile stego test');
      await m.getByRole('button', { name: 'Hide & create file' }).click();
      await m.locator('.sg-badge-ok', { hasText: /PSNR/ }).waitFor({ timeout: 25000 });
      await checkGeometry(m, ok, vp.name);
      await m.close();
    }
    await phoneLayout(ctx, 'stego');

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
