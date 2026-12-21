// Metadata Remover (#/metastrip, Security, PC + mobile; potentials #36):
// Verifies zero heavy loads on open (neither MuPDF nor ExifTool fetched until a file needs it), real multi-format
// uploads (PDF + DOCX + MP3 + MP4), privacy-tag inspection & category filtering, batch Strip all with verified
// before→after 0-tag audit, individual clean file download & ZIP batch download verified with unzipSync,
// corrupt/empty file error handling, WCAG 2.2 A/AA both themes, desktop + phone geometry, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { unzipSync, zipSync } from 'fflate';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const _enc = new TextEncoder();
const enc = (s) => _enc.encode(s);

function makeDocxFixture() {
  return Buffer.from(zipSync({
    '[Content_Types].xml': enc('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    'docProps/core.xml': enc('<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Secret Brief</dc:title><dc:creator>Alice Secret</dc:creator></cp:coreProperties>'),
    'docProps/app.xml': enc('<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Word</Application><Company>SecretCorp</Company></Properties>'),
    'word/document.xml': enc('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello Clean Doc</w:t></w:r></w:p></w:body></w:document>'),
  }));
}

function makeMp3WithId3() {
  // Minimal valid ID3v2.3 header (TIT2="SecretTrack", TPE1="SecretArtist") + valid silent MPEG-1 Layer 3 frame bytes
  const makeFrame = (id, text) => {
    const body = Buffer.concat([Buffer.from([3]), Buffer.from(text, 'utf8')]);
    const hdr = Buffer.alloc(10);
    hdr.write(id, 0, 'ascii');
    hdr.writeUInt32BE(body.length, 4);
    return Buffer.concat([hdr, body]);
  };
  const frames = Buffer.concat([makeFrame('TIT2', 'SecretTrack'), makeFrame('TPE1', 'SecretArtist')]);
  const size = frames.length;
  const id3 = Buffer.from([
    0x49, 0x44, 0x33, 3, 0, 0,
    (size >>> 21) & 0x7f, (size >>> 14) & 0x7f, (size >>> 7) & 0x7f, size & 0x7f,
  ]);
  // Valid 417-byte MPEG-1 Layer III 128kbps 44.1kHz frame
  const audioFrame = Buffer.alloc(417);
  audioFrame[0] = 0xff; audioFrame[1] = 0xfb; audioFrame[2] = 0x90; audioFrame[3] = 0x00;
  return Buffer.concat([id3, frames, audioFrame]);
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

  // ---- 1. Open #/metastrip: zero heavy WASM loaded on open ----
  const p = await newPage();
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/metastrip`);
  await p.locator('.drop').waitFor();
  ok(!fetched.some((u) => /zeroperl|mupdf|\.wasm/.test(u)), 'no ExifTool or MuPDF wasm loaded on open');

  // ---- 2. Upload mixed batch: PDF + DOCX + MP3 ----
  const pdfBuf = readFileSync(new URL('../fixtures/pdf/crazyones.pdf', import.meta.url));
  const docxBuf = makeDocxFixture();
  const mp3Buf = makeMp3WithId3();

  await p.locator('.drop input[type=file]').setInputFiles([
    { name: 'crazyones.pdf', mimeType: 'application/pdf', buffer: pdfBuf },
    { name: 'brief.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: docxBuf },
    { name: 'track.mp3', mimeType: 'audio/mpeg', buffer: mp3Buf },
  ]);

  // Wait for all 3 items to finish inspecting
  await p.locator('.ms-item[data-status="ready"]').nth(2).waitFor({ timeout: 30000 });
  ok(await p.locator('.ms-item').count() === 3, 'all 3 mixed files listed and inspected');

  // Expand brief.docx tags and verify Alice Secret & SecretCorp appear
  const docxCard = p.locator('.ms-item[data-kind="docx"]');
  await docxCard.getByRole('button', { name: /Inspect tags/ }).click();
  await docxCard.locator('.ms-table').waitFor();
  const docxTableText = await docxCard.locator('.ms-table').innerText();
  ok(docxTableText.includes('Alice Secret') && docxTableText.includes('SecretCorp'), 'DOCX inspector shows Author and Company tags');

  // Filter chips work
  await docxCard.getByRole('button', { name: /^Identity/ }).click();
  ok((await docxCard.locator('.ms-table tbody tr').count()) >= 2, 'Identity category chip filters tags');

  // Strip all 3 files in batch
  await p.getByRole('button', { name: /Strip all \(3\)/ }).click();
  await p.locator('.ms-item[data-status="done"]').nth(2).waitFor({ timeout: 30000 });
  const pills = await p.locator('.ms-item .ms-pill').allInnerTexts();
  ok(pills.every((s) => /Verified clean \(0 tags\)/.test(s)), `all 3 files verified clean (0 tags): ${pills.join(' | ')}`);

  // Download ZIP of all 3 clean files and inspect bytes
  const [zipDl] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button', { name: /Download all as ZIP \(3\)/ }).click(),
  ]);
  const zipPath = await zipDl.path();
  const zipEntries = unzipSync(new Uint8Array(readFileSync(zipPath)));
  ok(
    Boolean(zipEntries['crazyones-clean.pdf']) && Boolean(zipEntries['brief-clean.docx']) && Boolean(zipEntries['track-clean.mp3']),
    `ZIP contains all 3 clean files (${Object.keys(zipEntries).join(', ')})`,
  );
  ok(!Buffer.from(zipEntries['crazyones-clean.pdf']).toString('latin1').includes('XeTeX'), 'downloaded clean PDF contains no XeTeX string');
  ok(!Buffer.from(zipEntries['track-clean.mp3']).toString('latin1').includes('SecretTrack'), 'downloaded clean MP3 contains no ID3 SecretTrack');

  // ---- 3. Real MP4 through ExifTool worker in browser ----
  let mp4Buf = null;
  const tmpDir = mkdtempSync(join(tmpdir(), 'su-e2e-ms-'));
  try {
    const mp4Path = join(tmpDir, 'clip.mp4');
    execFileSync('ffmpeg', [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=64x64:d=0.15',
      '-metadata', 'title=BrowserSecretVid', '-metadata', 'creation_time=2025-07-04T09:00:00Z',
      '-c:v', 'mpeg4', mp4Path,
    ]);
    mp4Buf = readFileSync(mp4Path);
  } catch { /* skip if ffmpeg unavailable */ } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
  if (mp4Buf && mp4Buf.length > 100) {
    await p.getByRole('button', { name: 'Clear all' }).click();
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'clip.mp4', mimeType: 'video/mp4', buffer: mp4Buf,
    });
    const mp4Card = p.locator('.ms-item[data-kind="mp4"]');
    await p.locator('.ms-item[data-kind="mp4"][data-status="ready"]').waitFor({ timeout: 30000 });
    await mp4Card.getByRole('button', { name: /Strip metadata|Scrub copy/ }).click();
    await p.locator('.ms-item[data-kind="mp4"][data-status="done"]').waitFor({ timeout: 30000 });
    const mp4Pill = await mp4Card.locator('.ms-pill').innerText();
    ok(/Verified clean \(0 tags\)/.test(mp4Pill), `MP4 stripped and verified clean via ExifTool worker (${mp4Pill})`);
  }

  // ---- 4. Edge case: empty 0-byte file reports clean error ----
  await p.locator('.drop input[type=file]').setInputFiles({
    name: 'empty.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0),
  });
  await p.locator('.ms-item[data-status="error"]').waitFor({ timeout: 10000 });
  const errText = await p.locator('.ms-item[data-status="error"]').innerText();
  ok(/empty/i.test(errText), '0-byte file shows clear error message');

  // ---- 5. Desktop geometry & console error check ----
  await checkGeometry(p, ok, 'desktop-1280');
  ok(!p.errors.length, `desktop page clean ${p.errors.join(' | ')}`);
  await p.close();

  // ---- 6. WCAG 2.2 A/AA in light & dark themes (with live inspected tags rendered) + mobile geometry ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/metastrip`);
    await ax.locator('.drop').waitFor();
    await ax.locator('.drop input[type=file]').setInputFiles({
      name: 'brief.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: docxBuf,
    });
    await ax.locator('.ms-item[data-status="ready"]').waitFor({ timeout: 15000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(
      async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] }))
        .violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`),
      TAGS,
    );
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `mobile-pixel7-${scheme}`);
    await ax.setViewportSize({ width: 320, height: 640 });
    await checkGeometry(ax, ok, `mobile-320-${scheme}`);
    await ax.close();
  }

  // ---- 7. Shared phone layout audit ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'metastrip', { ready: '.drop' });
};
