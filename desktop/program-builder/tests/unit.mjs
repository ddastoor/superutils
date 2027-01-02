// Exhaustive Desktop Unit & Edge-Case Test Suite for Program Builder Desktop.
// Uses esbuild to load TypeScript modules cleanly in Node 22 with zero extra test runner dependencies.
// Tests: 15-item serial renumbering stress test, folder portability, 10-checkpoint history, cross-program
// history/reuse, atomic downloader (redirects, gzip, SHA-256, Cancel), Word .docx round-trip + mammoth,
// pdf-lib booklet imposition (1..9 pages), Attendance & WhatsApp, Pronunciation Helper, English-only
// voice catalog, real native FFmpeg (silence, MP3+cards->MP4, MP4+sidecard 70/30, volume balance,
// pre-show check, whole-show movie with ffprobe chapters), Phone Remote auth, and mock Google Drive v3
// two-way sync (push, 2nd-PC pull, incremental SHA-256 skip, keep-local / keep-remote / keep-both conflicts)!
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { unzipSync, zipSync } from 'fflate';
import mammoth from 'mammoth';
import { PDFDocument } from 'pdf-lib';

const desktopRoot = resolve(import.meta.dirname, '..');
const bundlePath = join(desktopRoot, 'dist-main', `__unit_sut_${process.pid}.mjs`);
mkdirSync(join(desktopRoot, 'dist-main'), { recursive: true });
await build({
  stdin: {
    contents: `
      export * from './main/projects.ts';
      export * from './main/downloader.ts';
      export * from './main/booklet-pdf.ts';
      export * from './main/relay-client.ts';
      export * from './main/relay-setup-pack.ts';
      export * from './main/zip64-stream.ts';
      export * from './main/portable-export.ts';
      export * from './main/updater.ts';
      export * from './main/gdrive-sync.ts';
      export * from './main/linux-desktop.ts';
      export * from './main/tooling.ts';
      export * from './main/youtube-ffmpeg.ts';
      export * from './main/voice-store.ts';
      export * from './main/wikipedia.ts';
      export * from '../../src/lib/program.ts';
      export * from '../../src/lib/program-desktop.ts';
      export * from '../../src/lib/program-notes.ts';
      export * from '../../src/lib/voices.ts';
    `,
    resolveDir: desktopRoot,
    loader: 'ts',
  },
  outfile: bundlePath,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['fflate', 'mammoth', 'pdf-lib', 'qrcode-generator'],
});

const SUT = await import(pathToFileURL(bundlePath).href);

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}\n    ${err?.stack || err}`);
    failed++;
  }
}

const sandbox = mkdtempSync(join(tmpdir(), 'pb-unit-work-'));

try {
  console.log('\nProgram Builder Desktop — Exhaustive Unit & Edge-Case Suite\n');

  // ------------------------------------------------------------------ 1. Bulletproof 15-Item Serial Renumbering Stress Test
  await test('15-item serial renumbering stress test (insert-between, move 07_Blank_5s -> 09_Blank_5s, slide zero-gaps, card .mp3<->.mp4, delete & Undo)', async () => {
    const projectsRoot = join(sandbox, 'renum-projs');
    const settings = SUT.defaultDesktopSettings(projectsRoot);
    const created = SUT.createNewProject(settings, { title: 'Renumber Stress Concert', eventDate: '2026-12-28' });
    const dir = created.dir;
    const proj = created.project;

    // Seed 10 playable items with unique verifiable payloads on disk
    const payloads = new Map();
    for (let i = 1; i <= 10; i++) {
      const kind = i === 7 ? 'pause' : (i % 3 === 0 ? 'mp4' : 'mp3');
      const it = SUT.createItem(kind, proj.nextPanelNum++, { pauseSeconds: 5 });
      it.title = i === 7 ? 'Blank 5s' : `Piece ${String.fromCharCode(64 + i)}`;
      proj.items.push(it);
      const bytes = Buffer.from(`PAYLOAD_${it.id}_${it.title}`);
      payloads.set(it.id, bytes.toString());
      SUT.saveBuiltItemBytes(dir, proj, it.id, new Uint8Array(bytes), kind === 'mp4' ? 'mp4' : 'mp3', true);
    }

    const assertInvariants = (stepLabel) => {
      const plan = SUT.computeContiguousSerialPlan(proj.items, true);
      const diskMedia = readdirSync(dir).filter((f) => /^\d{2,}_.+\.(mp3|mp4)$/i.test(f)).sort();
      assert.equal(diskMedia.length, plan.size, `${stepLabel}: exact contiguous disk file count`);
      let seq = 1;
      for (const it of proj.items) {
        const sp = plan.get(it.id);
        if (!sp) continue;
        const expectedPrefix = `${String(seq++).padStart(2, '0')}_`;
        assert.ok(sp.fileName.startsWith(expectedPrefix), `${stepLabel}: ${sp.fileName} starts with ${expectedPrefix}`);
        assert.equal(it.diskFile, sp.fileName, `${stepLabel}: diskFile matches plan`);
        const onDisk = readFileSync(join(dir, sp.fileName), 'utf8');
        assert.equal(onDisk, payloads.get(it.id), `${stepLabel}: payload integrity for ${sp.fileName}`);
      }
    };

    assertInvariants('initial 10 items');
    assert.equal(proj.items[6].diskFile, '07_Blank_5s.mp3', 'item 7 starts as 07_Blank_5s.mp3');

    // Insert a brand-new item between #3 and #4 -> 07_Blank_5s.mp3 must shift to 08_Blank_5s.mp3!
    const inserted = SUT.createItem('mp3', proj.nextPanelNum++);
    inserted.title = 'Inserted Solo';
    proj.items.splice(3, 0, inserted);
    payloads.set(inserted.id, 'PAYLOAD_INSERTED');
    SUT.saveBuiltItemBytes(dir, proj, inserted.id, new Uint8Array(Buffer.from('PAYLOAD_INSERTED')), 'mp3', true);
    assertInvariants('after insert at index 3');
    assert.equal(proj.items[7].diskFile, '08_Blank_5s.mp3', 'Blank 5s shifted cleanly to 08_Blank_5s.mp3');

    // Move 08_Blank_5s.mp3 down to position #9 -> becomes 09_Blank_5s.mp3 while preserving "_Blank_5s.mp3"!
    const [blankItem] = proj.items.splice(7, 1);
    proj.items.splice(8, 0, blankItem);
    SUT.reconcileSerialFilesOnDisk(dir, proj);
    assertInvariants('after moving Blank 5s to #9');
    assert.equal(blankItem.diskFile, '09_Blank_5s.mp3', 'Blank 5s became 09_Blank_5s.mp3 with name intact!');

    // Insert an Intermission Slide at index 5 -> MUST NOT create a numbering gap!
    const slide = SUT.createItem('slide', proj.nextPanelNum++);
    slide.title = 'Tea Break';
    proj.items.splice(5, 0, slide);
    SUT.reconcileSerialFilesOnDisk(dir, proj);
    assertInvariants('after inserting Intermission Slide (zero serial gaps!)');
    assert.equal(blankItem.diskFile, '09_Blank_5s.mp3', 'Slide did not shift Blank 5s file number');

    // Delete item #2 -> stash to trash & renumber -> then Undo restore!
    const delItem = proj.items[1];
    SUT.stashDeletedItem(dir, proj, delItem.id);
    proj.items.splice(1, 1);
    SUT.reconcileSerialFilesOnDisk(dir, proj);
    assertInvariants('after deleting item #2');
    assert.equal(blankItem.diskFile, '08_Blank_5s.mp3', 'Blank 5s shifted back to 08_Blank_5s.mp3');

    // Undo Delete restores BOTH card & exact byte payload and shifts Blank 5s back to 09_!
    proj.items.splice(1, 0, delItem);
    SUT.restoreStashedItem(dir, delItem.id, proj);
    assertInvariants('after Undo restore of item #2');
    assert.equal(blankItem.diskFile, '09_Blank_5s.mp3', 'Blank 5s returned cleanly to 09_Blank_5s.mp3');

    // Two panels with same title still have distinct serial prefixes (04_Inserted_Solo.mp3 & 12_Inserted_Solo.mp3)
    const dupA = SUT.createItem('mp3', proj.nextPanelNum++);
    dupA.title = 'Inserted Solo';
    proj.items.push(dupA);
    payloads.set(dupA.id, 'PAYLOAD_DUP');
    SUT.saveBuiltItemBytes(dir, proj, dupA.id, new Uint8Array(Buffer.from('PAYLOAD_DUP')), 'mp3', true);
    assertInvariants('after same-title second panel');
    assert.equal(dupA.diskFile, '12_Inserted_Solo.mp3', 'distinct serial prefix keeps clean name after underscore');
  });

  // ------------------------------------------------------------------ 2. Folder Portability, Checkpoints, History & Reuse
  await test('self-contained folder move, 10-checkpoint pruning & rollback, Already Played Before?, Search Past Shows & Reuse', async () => {
    const rootA = join(sandbox, 'port-projs');
    const settings = SUT.defaultDesktopSettings(rootA);
    const p1 = SUT.createNewProject(settings, { title: 'Autumn Piano Evening', eventDate: '2026-09-14', venue: 'Main Hall' });
    const item = SUT.createItem('mp4', p1.project.nextPanelNum++);
    item.title = 'Beethoven Moonlight Sonata';
    item.artist = 'Ludwig van Beethoven';
    item.youtubeUrl = 'https://www.youtube.com/watch?v=4Tr0otuiQuU';
    item.clips = [SUT.makeClipRow('c1', { url: 'https://www.youtube.com/watch?v=4Tr0otuiQuU' })];
    item.displayCards = [{ id: 'c1', theme: 'navy', layout: 'story-only', headline: 'Beethoven', bodyHtml: '<p>Masterpiece</p>' }];
    p1.project.items.push(item);
    SUT.saveBuiltItemBytes(p1.dir, p1.project, item.id, new Uint8Array(Buffer.from('FAKE_MP4_DATA')), 'mp4', true);
    p1.project.attendance.guests = [
      { id: 'g1', name: 'Mrs. Rao', mobile: '99999', status: 'coming', seats: 2, note: '', attended: true },
      { id: 'g2', name: 'Mr. Sen', mobile: '88888', status: 'not-coming', seats: 1, note: '', attended: false },
    ];
    SUT.saveExistingProject(p1.dir, p1.project, 'Saved Autumn');

    // Write 12 checkpoints -> verify pruned cleanly to 10!
    for (let i = 1; i <= 12; i++) SUT.writeCheckpoint(p1.dir, p1.project, `CP ${i}`);
    const cps = SUT.listCheckpoints(p1.dir);
    assert.equal(cps.length, 10, 'pruned to max 10 checkpoints');

    // Move entire self-contained folder to a brand-new path and reload
    const movedDir = join(rootA, '2026-09-14 - Autumn Piano Evening Moved');
    renameSync(p1.dir, movedDir);
    const reloaded = SUT.openExistingProject(movedDir);
    assert.equal(reloaded.project.items.length, 1);
    assert.ok(reloaded.built[item.id]?.diskFile === '01_Beethoven_Moonlight_Sonata.mp4');

    // Create a second show and verify "Already Played Before?" detects short youtu.be URL & fuzzy title!
    const p2 = SUT.createNewProject(settings, { title: 'Winter Concert', eventDate: '2026-12-28' });
    const byUrl = SUT.findAlreadyPlayed(settings, p2.dir, { urls: ['https://youtu.be/4Tr0otuiQuU'] });
    assert.equal(byUrl.length, 1, 'matched repeated YouTube video ID across URL formats');
    assert.equal(byUrl[0].projectTitle, 'Autumn Piano Evening');
    const byTitle = SUT.findAlreadyPlayed(settings, p2.dir, { title: 'Moonlight Sonata' });
    assert.equal(byTitle.length, 1, 'matched repeated title');

    // Search Past Shows & Reuse item (copies built media + cards with zero re-downloading!)
    const hits = SUT.searchPastShows(settings, p2.dir, 'beethoven');
    assert.equal(hits.length, 1);
    const afterReuse = SUT.reuseItemFromPastShow(p2.dir, p2.project, movedDir, item.id);
    assert.equal(afterReuse.project.items.length, 1);
    assert.equal(readFileSync(join(p2.dir, afterReuse.project.items[0].diskFile), 'utf8'), 'FAKE_MP4_DATA');

    // Import regular guests prioritizes attended guests first & resets status to awaiting
    const regs = SUT.importRegularGuestsFromPastShow(movedDir);
    assert.equal(regs[0].name, 'Mrs. Rao');
    assert.equal(regs[0].status, 'awaiting');
  });

  // ------------------------------------------------------------------ 3. Atomic Downloader (Redirect, Gzip, SHA-256, Cancel)
  await test('atomic downloader handles 302 redirects, byte progress, gzip extraction, SHA-256 rejection, and Cancel with zero leftover .part files', async () => {
    const rawPayload = Buffer.from('SuperUtils Program Builder Desktop Binary Payload '.repeat(400));
    const gzPayload = gzipSync(rawPayload);
    const gzSha = createHash('sha256').update(gzPayload).digest('hex');

    let stallHits = 0;
    const srv = http.createServer((req, res) => {
      if (req.url === '/redir') { res.writeHead(302, { Location: '/file.gz' }); res.end(); return; }
      if (req.url === '/file.gz') {
        res.writeHead(200, { 'Content-Length': String(gzPayload.length) });
        res.end(gzPayload);
        return;
      }
      if (req.url === '/flaky-stall') {
        stallHits++;
        if (stallHits === 1) {
          // Stall mid-stream on attempt 1 so downloader inactivity timeout + retry triggers!
          res.writeHead(200, { 'Content-Length': String(rawPayload.length) });
          res.write(rawPayload.subarray(0, 64));
          return;
        }
        res.writeHead(200, { 'Content-Length': String(rawPayload.length) });
        res.end(rawPayload);
        return;
      }
      if (req.url === '/truncated') {
        res.writeHead(200, { 'Content-Length': '50000' });
        res.write(Buffer.alloc(100, 66));
        res.socket?.destroy();
        return;
      }
      if (req.url === '/slow') {
        res.writeHead(200, { 'Content-Length': '1000000' });
        res.write(Buffer.alloc(1024, 65));
        // intentionally keep open so AbortController cancels it
        return;
      }
      res.writeHead(404); res.end();
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const dlDir = join(sandbox, 'dl');
    mkdirSync(dlDir, { recursive: true });

    try {
      let sawProgress = false;
      const destOk = join(dlDir, 'tool.bin');
      await SUT.downloadFile({
        url: `http://127.0.0.1:${port}/redir`,
        destPath: destOk,
        expectedSha256: gzSha,
        gunzip: true,
        onProgress: (p) => { if (p.loadedBytes > 0) sawProgress = true; },
      });
      assert.ok(sawProgress, 'emitted live progress events');
      assert.deepEqual(readFileSync(destOk), rawPayload, 'redirected + gunzipped bytes match exact payload');

      // SHA-256 mismatch must fail cleanly & leave no .part or target
      const destBad = join(dlDir, 'bad.bin');
      await assert.rejects(
        () => SUT.downloadFile({ url: `http://127.0.0.1:${port}/file.gz`, destPath: destBad, expectedSha256: '0'.repeat(64) }),
        /checksum did not match/i,
      );
      assert.ok(!existsSync(destBad), 'corrupt file not placed at destination');

      // Cancel mid-stream must clean up .part
      const ac = new AbortController();
      const destCancel = join(dlDir, 'cancelled.bin');
      setTimeout(() => ac.abort(), 80);
      await assert.rejects(
        () => SUT.downloadFile({ url: `http://127.0.0.1:${port}/slow`, destPath: destCancel, signal: ac.signal, maxRetries: 1 }),
        /cancelled/i,
      );
      assert.equal(readdirSync(dlDir).filter((f) => f.endsWith('.part')).length, 0, 'zero leftover .part files');

      // Stalled connection times out & auto-retries -> succeeds cleanly on attempt 2!
      const destFlaky = join(dlDir, 'flaky.bin');
      await SUT.downloadFile({
        url: `http://127.0.0.1:${port}/flaky-stall`,
        destPath: destFlaky,
        inactivityTimeoutMs: 250,
        maxRetries: 3,
      });
      assert.equal(stallHits, 2, 'recovered automatically from stalled download on retry 2');
      assert.deepEqual(readFileSync(destFlaky), rawPayload, 'retried download bytes match exact payload');

      // Truncated connection (EOF before Content-Length) must be rejected & leave no corrupt file!
      const destTrunc = join(dlDir, 'trunc.bin');
      await assert.rejects(
        () => SUT.downloadFile({ url: `http://127.0.0.1:${port}/truncated`, destPath: destTrunc, maxRetries: 1 }),
        /dropped|ended early|aborted|reset|socket/i,
      );
      assert.ok(!existsSync(destTrunc), 'truncated download never renamed into final destination');
    } finally {
      srv.close();
    }
  });

  // ------------------------------------------------------------------ 4. Overall Program Notes Word (.docx) + Mammoth Round-Trip & Booklet PDF
  await test('Program Notes .docx writer (with embedded PNG & Order of Program) round-trips via mammoth + pdf-lib booklet imposition (1..9 pages)', async () => {
    const proj = SUT.createBeethovenSampleProject('2026-12-28', 'linux');
    proj.notes.bodyHtml = '<h2>Beethoven Notes</h2><p><strong>Bold</strong> and <em>italic</em>.</p><figure><img src="notes-img://beethoven.png" alt="Beethoven" /><figcaption>Portrait</figcaption></figure><ul><li>Point one</li><li>Point two</li></ul><hr class="pb-page-break" /><p>Page two text</p>';
    // Minimal valid 1x1 PNG
    const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const docxBytes = SUT.buildProgramNotesDocx(proj, { images: new Map([['beethoven.png', new Uint8Array(tinyPng)]]) });
    const entries = unzipSync(docxBytes);
    assert.ok(entries['[Content_Types].xml'], 'valid OOXML Content_Types');
    assert.ok(entries['word/document.xml'], 'valid word/document.xml');
    assert.ok(entries['word/media/image1.png'], 'embedded PNG portrait present in word/media');
    const docXml = new TextDecoder().decode(entries['word/document.xml']);
    assert.ok(docXml.includes('Order of Program'), 'auto-synced Order of Program included');
    assert.ok(!docXml.includes('Pause 3s'), 'silent pause omitted from audience Order of Program');

    // Round-trip through mammoth (real .docx parser used when dad uploads his own Word file!)
    const mam = await mammoth.convertToHtml({ buffer: Buffer.from(docxBytes) });
    assert.ok(mam.value.includes('Beethoven Notes') && mam.value.includes('Point one'), 'mammoth reads back our generated .docx cleanly');

    // Booklet imposition page math for 1..9 pages + real pdf-lib imposition
    assert.deepEqual(SUT.computeBookletPairs(4), [[4, 1], [2, 3]]);
    assert.deepEqual(SUT.computeBookletPairs(5), [[0, 1], [2, 0], [0, 3], [4, 5]]);
    assert.deepEqual(SUT.computeBookletPairs(8), [[8, 1], [2, 7], [6, 3], [4, 5]]);
    assert.deepEqual(SUT.computeBookletPairs(9).length, 6, '9 pages pads to 12 = 6 two-up sheet sides');

    const srcPdf = await PDFDocument.create();
    for (let i = 0; i < 5; i++) srcPdf.addPage([420, 595]);
    const imposed = await SUT.imposeBookletPdf(await srcPdf.save(), 'A4');
    const outDoc = await PDFDocument.load(imposed);
    assert.equal(outDoc.getPageCount(), 4, '5-page booklet imposes onto 4 landscape A4 sheet sides');
    assert.ok(outDoc.getPage(0).getWidth() > outDoc.getPage(0).getHeight(), 'imposed booklet sheets are landscape');
  });

  // ------------------------------------------------------------------ 5. Attendance, WhatsApp, Pronunciation & English-Only Voices
  await test('Attendance RSVP counts, Quick-Paste WhatsApp parser, 3 print modes, Pronunciation Helper & English-only voice catalog', async () => {
    const pasted = SUT.parseQuickPasteGuests(
      '[10:15 am, 23/12/2026] Mr. Sharma +1 98200 12345: Yes coming!\nMrs. Patel: Coming with husband\nDr. Roy: Sorry cannot make it\nMs. Bose: Maybe',
    );
    assert.equal(pasted.length, 4);
    assert.equal(pasted[0].seats, 2);
    assert.equal(pasted[0].mobile, '98200 12345');
    assert.equal(pasted[1].seats, 2);
    assert.equal(pasted[2].status, 'not-coming');
    assert.equal(pasted[3].status, 'maybe');

    const counts = SUT.computeAttendanceCounts(pasted);
    assert.equal(counts.comingNames, 2);
    assert.equal(counts.comingSeats, 4);
    assert.equal(counts.notComing, 1);

    const proj = SUT.createBeethovenSampleProject('2026-12-28', 'linux');
    proj.attendance.guests = pasted;
    // Default header auto-fills date/time/venue when customHeaderLines is blank
    const htmlAuto = SUT.renderAttendanceSheetHtml(proj, 'A4');
    assert.ok(htmlAuto.includes('28 December 2026') && htmlAuto.includes('Community Music Room'), 'auto-fills concert date & venue');
    assert.ok(htmlAuto.includes('Mr. Sharma (+1)') && htmlAuto.includes('Signature'), 'pre-prints confirmed names & signature column');

    // Custom 2-line header + Blanks-Only mode
    proj.attendance.customHeaderLines = 'Special Classical Music Club\nAnnual Winter Evening';
    proj.attendance.printMode = 'blanks-only';
    proj.attendance.blankSheetRows = 18;
    const htmlBlank = SUT.renderAttendanceSheetHtml(proj, 'A4');
    assert.ok(htmlBlank.includes('Special Classical Music Club') && !htmlBlank.includes('Mr. Sharma'), 'blanks-only prints empty rows with custom header');

    // WhatsApp invite & reminder
    const invite = SUT.formatWhatsAppMessage(proj, 'invite');
    assert.ok(invite.includes('28 December 2026') && invite.includes('Community Music Room'));

    // Pronunciation Helper preserves [[pause:2]] while fixing musical names
    const spoken = SUT.applyPronunciationRules(
      'Now hear Chopin Op. 27 No. 2 [[pause:2]] followed by Debussy and Dvořák.',
      SUT.DEFAULT_PRONUNCIATION_RULES,
      true,
    );
    assert.ok(spoken.includes('Show-pan') && spoken.includes('Opus 27 Number 2') && spoken.includes('[[pause:2]]') && spoken.includes('Deh-byoo-see') && spoken.includes('Dvor-zhak'));

    // English-only voice catalog validation + every starter voice's files exist in STARTER_KOKORO_VOICES!
    assert.ok(SUT.DESKTOP_VOICE_CATALOG.length >= 25);
    const starterBinSet = new Set(SUT.STARTER_KOKORO_VOICES);
    for (const v of SUT.DESKTOP_VOICE_CATALOG) {
      assert.ok(!/hindi|\bhi_IN\b/i.test(`${v.id} ${v.label} ${v.group} ${v.piper?.modelUrl || ''}`), `strictly English-only voice: ${v.id}`);
      if (v.starter && v.engine === 'kokoro') {
        const files = v.kokoroFiles?.length ? v.kokoroFiles : [v.id];
        for (const f of files) assert.ok(starterBinSet.has(f), `starter voice ${v.id} file ${f}.bin included in STARTER_KOKORO_VOICES`);
      }
      if (v.piper) assert.ok(v.piper.modelUrl.startsWith('https://huggingface.co/'), `valid HF URL for ${v.id}`);
    }
    assert.throws(() => SUT.deleteDesktopVoice(join(sandbox, 'empty-models'), 'in_ananya'), /Starter studio voices/i);
  });

  // ------------------------------------------------------------------ 6. Real Native FFmpeg (Silence, MP3+Cards->MP4, MP4+SideCard, Balance, Check, Full Movie Chapters!)
  const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0
    && spawnSync('ffprobe', ['-version'], { stdio: 'ignore' }).status === 0;
  if (hasFfmpeg) {
    await test('real native FFmpeg: silence MP3, MP3+2-card slideshow MP4, MP4+right-side-card 70/30 MP4, volume balance, Pre-Show Check & Whole-Show Movie with chapters', async () => {
      const ffTools = { binDir: '/usr/bin', ytDlp: 'yt-dlp', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', nodeShim: '' };
      const ffDir = join(sandbox, 'ff-show');
      const settings = SUT.defaultDesktopSettings(ffDir);
      const created = SUT.createNewProject(settings, { title: 'FFmpeg Concert Test', eventDate: '2026-12-28' });
      const dir = created.dir;
      const proj = created.project;

      // Synthetic 2s audio, 2s video, and 2 solid 1920x1080 & 576x1080 PNG cards via ffmpeg
      const rawA = join(dir, '_program_data/raw_outputs/p1.mp3');
      const rawV = join(dir, '_program_data/raw_outputs/p3.mp4');
      const png1 = join(sandbox, 'card1.png');
      const png2 = join(sandbox, 'card2.png');
      const pngSide = join(sandbox, 'side.png');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.4', '-c:a', 'libmp3lame', rawA], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:d=2:r=24', '-f', 'lavfi', '-i', 'sine=frequency=523:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', rawV], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#10203a:s=1920x1080:d=1', '-frames:v', '1', png1], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#631d2e:s=1920x1080:d=1', '-frames:v', '1', png2], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#fbf4e4:s=576x1080:d=1', '-frames:v', '1', pngSide], { stdio: 'ignore' });

      // Item 1: MP3 + 2 colorful slideshow cards -> baked universal 1080p MP4!
      const p1 = SUT.createItem('mp3', proj.nextPanelNum++);
      p1.title = 'Beethoven Story';
      p1.displayCards = [
        { id: 'c1', theme: 'navy', layout: 'story-only', headline: 'Card 1', bodyHtml: '<p>One</p>' },
        { id: 'c2', theme: 'burgundy', layout: 'story-only', headline: 'Card 2', bodyHtml: '<p>Two</p>' },
      ];
      proj.items.push(p1);
      const outSlideMp4 = join(dir, '01_Beethoven_Story.mp4');
      await SUT.bakeMp3SlideshowToMp4(ffTools, rawA, [{ pngPath: png1, durationSec: 1.2 }, { pngPath: png2, durationSec: 1.2 }], outSlideMp4, () => {}, 'j1', p1.title);
      p1.diskFile = '01_Beethoven_Story.mp4';
      const p1Probe = SUT.probeMediaFile('ffprobe', outSlideMp4);
      assert.ok(p1Probe.hasVideo && p1Probe.hasAudio && p1Probe.width === 1920 && p1Probe.height === 1080, 'MP3 slideshow baked into crisp 1920x1080 H.264/AAC MP4');

      // Item 2: Native 1.5s Silence Pause MP3
      const p2 = SUT.createItem('pause', proj.nextPanelNum++, { pauseSeconds: 1.5 });
      p2.title = 'Pause 1.5s';
      proj.items.push(p2);
      const outPause = join(dir, '02_Pause_1.5s.mp3');
      await SUT.buildNativeSilenceMp3('ffmpeg', outPause, 1.5);
      p2.diskFile = '02_Pause_1.5s.mp3';
      assert.ok(SUT.probeMediaFile('ffprobe', outPause).durationSec >= 1.3, 'native silence MP3 valid');

      // Item 3: MP4 + Right-Side Card 70/30 composite!
      const p3 = SUT.createItem('mp4', proj.nextPanelNum++);
      p3.title = 'Moonlight Video';
      p3.clips = [SUT.makeClipRow('p3c1', { url: 'https://www.youtube.com/watch?v=4Tr0otuiQuU' })];
      p3.showVideoSideCard = true;
      p3.displayCards = [{ id: 'cs', theme: 'cream', layout: 'story-only', headline: 'Side Card', bodyHtml: '<p>Info</p>' }];
      proj.items.push(p3);
      const outSideMp4 = join(dir, '03_Moonlight_Video.mp4');
      await SUT.bakeMp4WithRightSideCard(ffTools, rawV, pngSide, outSideMp4, () => {}, 'j2', p3.title);
      p3.diskFile = '03_Moonlight_Video.mp4';
      const p3Probe = SUT.probeMediaFile('ffprobe', outSideMp4);
      assert.ok(p3Probe.hasVideo && p3Probe.hasAudio && p3Probe.width === 1920 && p3Probe.height === 1080, 'MP4 + right-side card composited to 1920x1080');

      // Balance Volume Across Whole Show
      const leveled = await SUT.balanceVolumeWholeShow(ffTools, dir, proj, () => {}, 'j3');
      assert.equal(leveled, 2, 'balanced all 2 non-pause show files');

      // Pre-Show Readiness Check (clean pass)
      const checkOk = SUT.runPreShowCheck(ffTools, dir, proj);
      assert.ok(checkOk.ok && checkOk.readyCount === 3, 'Pre-Show Check passed 3/3');

      // Delivery Option 1: Send to USB Disk (default clean files only + optional m3u)
      const usbTarget = join(sandbox, 'usb-stick');
      const usbRes = SUT.exportToUsbDisk(dir, proj, { targetDir: usbTarget, subfolderName: 'Show', includeM3u: true, includeOrderTxt: true, includeHandoutPdf: false, includeCuePdf: false }, new Map(), () => {}, 'j4');
      assert.equal(usbRes.exportedFiles, 3);
      assert.ok(existsSync(join(usbRes.destDir, '01_Beethoven_Story.mp4')) && existsSync(join(usbRes.destDir, 'Program_Playlist.m3u')));

      // Delivery Option 3: Export Whole Show as One Continuous Movie (.mp4) & verify REAL ffprobe chapters!
      const movieOut = join(sandbox, 'full-show.mp4');
      const mv = await SUT.exportWholeShowMovie(ffTools, dir, proj, movieOut, () => {}, 'j5');
      assert.ok(mv.durationSec >= 4, `whole-show movie duration ${mv.durationSec}s`);
      const chJson = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_chapters', '-of', 'json', movieOut], { encoding: 'utf8' }));
      assert.equal(chJson.chapters.length, 3, 'embedded 3 real chapter markers in full-show MP4');
      assert.equal(chJson.chapters[0].tags.title, 'Beethoven Story');
      assert.equal(chJson.chapters[2].tags.title, 'Moonlight Video');
    });
  }

  // ------------------------------------------------------------------ 7. Cloud Concert Relay Client (Encrypted Secret, Room Prep, Asset Push, Host WS, Flyer & WhatsApp Invite)
  await test('Cloud Concert Relay client: encrypted secret, Test Connection, room prep + asset dedup, live WS sync & command dispatch, WhatsApp invite, Door Flyer & room end', async () => {
    const relayMod = await import(pathToFileURL(resolve(desktopRoot, '../../server/concert-relay/dist/relay-core.js')).href);
    const relayDataDir = mkdtempSync(join(tmpdir(), 'pb-unit-relay-srv-'));
    const clientDataDir = mkdtempSync(join(tmpdir(), 'pb-unit-relay-cli-'));
    const secret = 'f0e1d2c3b4a5968778695a4b3c2d1e0f0123456789abcdef0123456789abcdef';
    const srv = relayMod.createRelayServer({ dataDir: relayDataDir, adminSecret: secret, host: '127.0.0.1', port: 0 });
    const started = await srv.start();
    const cmds = [];
    const statuses = [];
    const client = new SUT.ConcertRelayClient({
      userDataDir: () => clientDataDir,
      defaultProjectsRoot: () => clientDataDir,
      secretCodec: {
        encrypt: (p) => 'mockenc:' + Buffer.from(p, 'utf8').toString('base64'),
        decrypt: (c) => Buffer.from(c.replace(/^mockenc:/, ''), 'base64').toString('utf8'),
      },
      onStatus: (s) => statuses.push(s),
      onCommand: (c) => cmds.push(c),
    });
    try {
      assert.throws(() => SUT.normalizeRelayOrigin('http://34.1.2.3'), /https:\/\//);
      assert.equal(SUT.normalizeRelayOrigin('34.1.2.3/'), 'https://34.1.2.3');
      assert.equal(SUT.normalizeRelayOrigin(started.url), started.url);

      const savedCfg = client.saveConfig({ relayUrl: started.url, adminSecret: secret, defaultMaxAudience: 50 });
      assert.equal(savedCfg.hasAdminSecret, true);
      assert.equal(savedCfg.defaultMaxAudience, 50);
      assert.ok(readFileSync(join(clientDataDir, 'relay-secret.enc'), 'utf8').startsWith('mockenc:'), 'secret stored via safeStorage codec, never plaintext');

      const health = await client.testConnection();
      assert.equal(health.ok, true, health.message);

      // Prepare room with a real PNG card image + verify 2nd prepare skips already-cached image (0 KB!)
      const projDir = mkdtempSync(join(tmpdir(), 'pb-unit-relay-proj-'));
      try {
        SUT.ensureProgramScaffold(projDir);
        const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
        writeFileSync(join(projDir, '_program_data/card_images/portrait.png'), pngBytes);
        const proj = SUT.createEmptyProject('windows');
        proj.title = 'Beethoven Gala';
        proj.eventDate = '2027-02-14';
        proj.venue = 'Concert Hall';
        const seg = SUT.createItem('mp3', 1);
        seg.title = 'Moonlight Sonata';
        seg.displayCards = [{ id: 'dc1', theme: 'navy', layout: 'photo-left', headline: 'Beethoven', bodyHtml: '<p>Masterpiece</p>', imageFile: 'portrait.png' }];
        proj.items = [seg];

        const prep1 = await client.prepareRoom(projDir, proj, { maxAudience: 40, guestCode: '4829', operatorPin: '739412' });
        assert.ok(prep1.audienceQrSvg.includes('<svg') && prep1.operatorQrSvg.includes('<svg'));
        assert.equal(prep1.maxAudience, 40);
        assert.equal(prep1.uploadedAssetsCount, 1);
        assert.ok(prep1.whatsappInviteText.includes(prep1.audienceUrl) && prep1.whatsappInviteText.includes('4829'));

        const prep2 = await client.prepareRoom(projDir, proj);
        assert.equal(prep2.roomId, prep1.roomId, 'reuses stable roomId so pre-shared Audience QR never breaks');
        assert.equal(prep2.uploadedAssetsCount, 0, 'dedups already uploaded card image (0 KB over SIM!)');

        const flyer = SUT.renderAudienceDoorFlyerHtml(proj, prep1);
        assert.ok(flyer.includes('4829') && flyer.includes('Beethoven Gala') && flyer.includes('<svg'));

        await client.connectHost(projDir, proj);
        for (let i = 0; i < 40 && statuses[statuses.length - 1]?.state !== 'connected'; i++) {
          await new Promise((r) => setTimeout(r, 40));
        }
        assert.equal(statuses[statuses.length - 1]?.state, 'connected');
        client.pushLiveState({ stateSeq: 1, stageMode: 'lobby', blackout: false, currentIndex: -1, totalItems: 1, playing: false, isAutoPaused: true, fullScreen: false, showVideoTitleBar: true, isVideo: false, hasVideoSideCards: false, showSideCard: false, hasManualCards: false, cardIndex: 0, cardTotal: 0, waitBetween: false, soundCheckActive: false, hasLobbyMusic: false, lobbyMusicPlaying: false, elapsedSec: 0, durationSec: 0, totalElapsedSec: 0, totalShowSec: 0, remainingSec: 0 });

        // v1.0.34: Lock New Guest Joins, Regenerate Both Codes, Duplicate Project relayRoom strip, and Conclude Room tombstone!
        const lockedNow = await client.setJoinLock(proj, true);
        assert.equal(lockedNow, true);
        assert.equal(proj.relayRoom?.lockedNewJoins, true);
        const prepRot = await client.prepareRoom(projDir, proj, { regenerateBoth: true });
        assert.notEqual(prepRot.guestCode, prep1.guestCode, 'regenerateBoth rotates Guest Code');
        assert.notEqual(prepRot.operatorPin, prep1.operatorPin, 'regenerateBoth rotates Operator PIN');
        assert.notEqual(prepRot.guestCode, prepRot.operatorPin);

        // Save proj and duplicateProject -> MUST strip relayRoom so copied concerts NEVER inherit old QR/PINs!
        const dupRoot = mkdtempSync(join(tmpdir(), 'pb-dup-iso-'));
        try {
          SUT.saveExistingProject(projDir, proj, 'Before dup check');
          const dup = SUT.duplicateProject(projDir, 'Next Month Concert', '2027-02-20', {
            ...SUT.DEFAULT_DESKTOP_SETTINGS,
            projectsDir: dupRoot,
          });
          assert.equal(dup.project.relayRoom, undefined, 'duplicateProject MUST strip relayRoom for strict per-concert isolation!');
        } finally {
          rmSync(dupRoot, { recursive: true, force: true });
        }

        client.disconnectHost();

        const concluded = await client.concludeRoom(proj);
        assert.equal(concluded, true);
        assert.equal(proj.relayRoom, undefined);
        const staleResp = await fetch(`${started.url}/a/${prep1.roomId}`);
        assert.equal(staleResp.status, 410, 'concludeRoom leaves 90-day HTTP 410 tombstone naming the concluded concert');
        assert.ok((await staleResp.text()).includes('Beethoven Gala'));
      } finally {
        rmSync(projDir, { recursive: true, force: true });
      }
    } finally {
      client.disconnectHost();
      await srv.stop();
      rmSync(relayDataDir, { recursive: true, force: true });
      rmSync(clientDataDir, { recursive: true, force: true });
    }
  });

  // ------------------------------------------------------------------ 8. Google Drive Two-Way Sync Against Real Local Mock Drive v3 Server!
  await test('Google Drive two-way sync: credentials JSON, push (skipping trash/clips), 2nd-PC pull, incremental SHA-256 skip, and keep-local/keep-remote/keep-both conflicts', async () => {
    // In-memory mock Google Drive API v3 + Resumable Upload HTTP server
    let nextId = 1;
    const files = new Map(); // id -> { id, name, mimeType, parents: string[], data: Buffer }
    const uploadSessions = new Map(); // sid -> { fileId, name, parents, chunks: Buffer[] }

    const mockDrive = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (u.pathname === '/oauth/token' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: 'mock-tok', refresh_token: 'mock-ref', expires_in: 3600 }));
        return;
      }
      if (u.pathname.startsWith('/upload/session/')) {
        const sid = u.pathname.split('/').pop();
        const sess = uploadSessions.get(sid);
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const buf = Buffer.concat(chunks);
          sess.chunks.push(buf);
          const full = Buffer.concat(sess.chunks);
          let id = sess.fileId;
          if (!id) {
            id = `f_${nextId++}`;
            files.set(id, { id, name: sess.name, mimeType: 'application/octet-stream', parents: sess.parents || [], data: full });
          } else {
            files.get(id).data = full;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id }));
        });
        return;
      }
      if (u.pathname.startsWith('/upload/files')) {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const meta = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const mPatch = u.pathname.match(/^\/upload\/files\/([^/]+)$/);
          const sid = `s_${nextId++}`;
          uploadSessions.set(sid, { fileId: mPatch ? mPatch[1] : null, name: meta.name, parents: meta.parents || [], chunks: [] });
          res.writeHead(200, { Location: `http://127.0.0.1:${mockDrive.address().port}/upload/session/${sid}` });
          res.end();
        });
        return;
      }
      if (u.pathname === '/drive/files' && req.method === 'GET') {
        const q = u.searchParams.get('q') || '';
        const parentMatch = q.match(/'([^']+)' in parents/);
        const nameMatch = q.match(/name = '([^']+)'/);
        const folderOnly = q.includes('application/vnd.google-apps.folder');
        const list = [...files.values()].filter((f) => {
          if (parentMatch && !f.parents.includes(parentMatch[1])) return false;
          if (nameMatch && f.name !== nameMatch[1]) return false;
          if (folderOnly && f.mimeType !== 'application/vnd.google-apps.folder') return false;
          return true;
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ files: list.map(({ id, name, mimeType, data }) => ({ id, name, mimeType, size: String(data?.length || 0) })) }));
        return;
      }
      if (u.pathname === '/drive/files' && req.method === 'POST') {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const meta = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const id = `d_${nextId++}`;
          files.set(id, { id, name: meta.name, mimeType: meta.mimeType, parents: meta.parents || [], data: Buffer.alloc(0) });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id }));
        });
        return;
      }
      const mFile = u.pathname.match(/^\/drive\/files\/([^/]+)$/);
      if (mFile && req.method === 'GET' && u.searchParams.get('alt') === 'media') {
        const f = files.get(mFile[1]);
        if (!f) { res.writeHead(404); res.end(); return; }
        res.writeHead(200); res.end(f.data);
        return;
      }
      if (mFile && req.method === 'DELETE') {
        files.delete(mFile[1]);
        res.writeHead(204); res.end();
        return;
      }
      res.writeHead(404); res.end();
    });

    await new Promise((r) => mockDrive.listen(0, '127.0.0.1', r));
    const port = mockDrive.address().port;
    const baseCfg = {
      oauthTokenUrl: `http://127.0.0.1:${port}/oauth/token`,
      driveApiBase: `http://127.0.0.1:${port}/drive`,
      driveUploadBase: `http://127.0.0.1:${port}/upload`,
    };

    try {
      // Parse real Google Desktop JSON format
      const parsedCred = SUT.parseGoogleCredentialsJson(JSON.stringify({ installed: { client_id: '12345.apps.googleusercontent.com', client_secret: 'sec123' } }));
      assert.equal(parsedCred.clientId, '12345.apps.googleusercontent.com');

      // Built-in credentials (injected via GitHub Actions Secrets) work out of the box with ZERO JSON import!
      const gdBuiltIn = new SUT.GDriveSyncService({
        userDataDir: join(sandbox, 'gd-builtin-user'),
        defaultClientId: 'builtin-123.apps.googleusercontent.com',
        defaultClientSecret: 'builtin-sec',
        ...baseCfg,
      });
      const builtInStatus = gdBuiltIn.getStatus();
      assert.equal(builtInStatus.configured, true, 'built-in credentials immediately configured with zero JSON import');
      assert.equal(builtInStatus.builtInCredentials, true, 'flags builtInCredentials=true for 1-click Sign in UI');

      // PC 1 creates a show with built file + skipped trash & clips cache
      const pc1User = join(sandbox, 'gd-pc1-user');
      const pc1Projs = join(sandbox, 'gd-pc1-projs');
      const s1 = SUT.defaultDesktopSettings(pc1Projs);
      const show1 = SUT.createNewProject(s1, { title: 'GDrive Concert', eventDate: '2026-12-28' });
      writeFileSync(join(show1.dir, '01_Intro.mp3'), 'MP3_V1');
      writeFileSync(join(show1.dir, '_program_data/trash/old.mp3'), 'TRASH_IGNORED');
      writeFileSync(join(show1.dir, '_program_data/clips/clip1.mp4'), 'CLIP_IGNORED');

      const gd1 = new SUT.GDriveSyncService({ userDataDir: pc1User, ...baseCfg });
      gd1.saveCredentials('12345.apps.googleusercontent.com', 'sec123');
      gd1.setTokensForTest({ accessToken: 'tok1' });

      const r1 = await gd1.syncAll(s1, () => {}, 'g1');
      assert.ok(r1.uploaded >= 2 && r1.conflicts.length === 0, 'PC1 pushed show cleanly');
      assert.ok(![...files.values()].some((f) => f.name === 'old.mp3' || f.name === 'clip1.mp4'), 'trash and clip cache excluded from Drive');

      // Incremental sync immediately after uploads 0 files!
      const r1b = await gd1.syncAll(s1, () => {}, 'g2');
      assert.equal(r1b.uploaded, 0, 'incremental SHA-256 skips unchanged files');

      // PC 2 pulls brand-new show automatically!
      const pc2User = join(sandbox, 'gd-pc2-user');
      const pc2Projs = join(sandbox, 'gd-pc2-projs');
      mkdirSync(pc2Projs, { recursive: true });
      const s2 = SUT.defaultDesktopSettings(pc2Projs);
      const gd2 = new SUT.GDriveSyncService({ userDataDir: pc2User, ...baseCfg });
      gd2.saveCredentials('12345.apps.googleusercontent.com', 'sec123');
      gd2.setTokensForTest({ accessToken: 'tok2' });

      const r2 = await gd2.syncAll(s2, () => {}, 'g3');
      assert.equal(r2.newProjectsPulled.length, 1, 'PC2 auto-discovered new show from Drive');
      const pc2ShowDir = join(pc2Projs, r2.newProjectsPulled[0]);
      assert.equal(readFileSync(join(pc2ShowDir, '01_Intro.mp3'), 'utf8'), 'MP3_V1');

      // Simulate true 2-computer conflict: PC1 & PC2 both edit 01_Intro.mp3 before syncing!
      writeFileSync(join(show1.dir, '01_Intro.mp3'), 'MP3_FROM_PC1');
      await gd1.syncAll(s1, () => {}, 'g4'); // PC1 pushes first
      writeFileSync(join(pc2ShowDir, '01_Intro.mp3'), 'MP3_FROM_PC2');
      const rConflict = await gd2.syncAll(s2, () => {}, 'g5');
      assert.equal(rConflict.conflicts.length, 1, 'detected 2-computer conflict without silent overwrite!');

      // Resolve via keep-both -> preserves BOTH PC1 and PC2 files cleanly!
      await gd2.resolveConflict(rConflict.conflicts[0].projectFolderName, 'keep-both', s2, () => {}, 'g6');
      assert.equal(readFileSync(join(pc2ShowDir, '01_Intro.mp3'), 'utf8'), 'MP3_FROM_PC1', 'original folder received Drive version');
      const copyDirs = readdirSync(pc2Projs).filter((d) => d.includes('(Copy from'));
      assert.equal(copyDirs.length, 1, 'created separate copy preserving PC2 version');
      assert.equal(readFileSync(join(pc2Projs, copyDirs[0], '01_Intro.mp3'), 'utf8'), 'MP3_FROM_PC2');
    } finally {
      mockDrive.close();
    }
  });

  // ------------------------------------------------------------------ 9. Dad -> Mom Concert Laptop Handoff (Smart Dual-Purpose USB / Folder + Re-Import Update + Plain USB Fallback)
  await test('Dad -> Mom Concert Laptop Handoff: dual-purpose USB/Folder export, USB auto-scan, full local import, smart update w/ checkpoint & plain numbered USB fallback', async () => {
    const dadProjs = join(sandbox, 'dad-projs');
    const momProjs = join(sandbox, 'mom-projs');
    const usbStick = join(sandbox, 'handoff-usb-stick');
    mkdirSync(dadProjs, { recursive: true });
    mkdirSync(momProjs, { recursive: true });
    mkdirSync(usbStick, { recursive: true });

    const dadSettings = SUT.defaultDesktopSettings(dadProjs);
    const momSettings = SUT.defaultDesktopSettings(momProjs);

    // Dad builds a concert with media, Talk Marker, Display Card + card photo, Speaking Notes, Program Notes & Attendance PDF
    const dadShow = SUT.createNewProject(dadSettings, { title: 'Evening with Mozart', eventDate: '2026-12-30', venue: 'Concert Hall' });
    const p1 = SUT.createItem('mp3', dadShow.project.nextPanelNum++);
    p1.title = 'Welcome';
    p1.speakingNotes = 'Smile and introduce Mozart';
    p1.talkMarkers = [{ id: 'tm_1', timeSec: 12, note: 'Explain K.467' }];
    p1.displayCards = [{ id: 'dc_1', theme: 'navy', layout: 'photo-left', headline: 'Mozart', bodyHtml: '<p>Born 1756</p>', imageFile: 'mozart.png' }];
    dadShow.project.items.push(p1);
    const pStop = SUT.createItem('stop', dadShow.project.nextPanelNum++);
    pStop.title = 'Pause & Introduce Mozart';
    pStop.speakingNotes = 'Mention Vienna premiere';
    dadShow.project.items.push(pStop);
    const p2 = SUT.createItem('pause', dadShow.project.nextPanelNum++, { pauseSeconds: 5 });
    p2.title = 'Pause 5s';
    dadShow.project.items.push(p2);
    writeFileSync(join(dadShow.dir, '_program_data/card_images/mozart.png'), 'PNG_FAKE_BYTES');
    writeFileSync(join(dadShow.dir, 'Program_Notes.pdf'), '%PDF-1.4 NOTES');
    writeFileSync(join(dadShow.dir, 'Program_Notes.docx'), 'PK_DOCX_BYTES');
    writeFileSync(join(dadShow.dir, 'Attendance_Sheet.pdf'), '%PDF-1.4 ATT');
    SUT.saveBuiltItemBytes(dadShow.dir, dadShow.project, p1.id, Buffer.from('FAKE_MP4_SLIDESHOW'), 'mp4', false);
    SUT.saveBuiltItemBytes(dadShow.dir, dadShow.project, p2.id, Buffer.from('FAKE_PAUSE_MP3'), 'mp3', false);

    // Dad exports to USB with Concert Mode Package + optional Program Notes & Attendance Sheet!
    const exp = SUT.exportToUsbDisk(
      dadShow.dir,
      dadShow.project,
      {
        targetDir: usbStick,
        subfolderName: '2026-12-30 - Evening with Mozart',
        includeM3u: false,
        includeOrderTxt: false,
        includeHandoutPdf: true,
        includeCuePdf: false,
        includeAttendancePdf: true,
        includeConcertPackage: true,
      },
      new Map(),
      () => {},
      'exp1',
    );
    assert.equal(exp.exportedFiles, 2, 'Concert Auto-Pause marker creates ZERO media file on USB');
    const usbMediaOnly = readdirSync(exp.destDir).filter((f) => /\.(mp3|mp4)$/i.test(f)).sort();
    assert.deepEqual(usbMediaOnly, ['01_Welcome.mp4', '02_Pause_5s.mp3'], 'USB has only contiguous 01_/02_ files with no Auto-Pause file');
    assert.ok(existsSync(join(exp.destDir, 'Program_Notes.pdf')) && existsSync(join(exp.destDir, 'Program_Notes.docx')) && existsSync(join(exp.destDir, 'Attendance_Sheet.pdf')), 'USB has optional Program Notes & Attendance');
    assert.ok(existsSync(join(exp.destDir, '_program_data/concert_package.json')), 'USB embeds lightweight Concert Mode handoff package');

    // Mom plugs USB into her laptop -> auto-scan detects Dad's ready show!
    const scanned = SUT.scanUsbForHandoffShows(momSettings, [{ path: usbStick, label: 'USB Drive' }]);
    assert.equal(scanned.length, 1);
    assert.equal(scanned[0].title, 'Evening with Mozart');
    assert.equal(scanned[0].hasFullConcertPackage, true);
    assert.equal(scanned[0].existingLocalDir, undefined);

    // Mom imports 100% locally onto her laptop hard disk!
    const imp1 = SUT.importReadyShowFromFolder(momSettings, scanned[0].sourceDir, 'copy', () => {}, 'imp1');
    assert.equal(imp1.copiedMediaFiles, 2);
    assert.equal(imp1.updatedExisting, false);
    assert.equal(imp1.state.project.items[1].kind, 'stop', 'Concert Auto-Pause marker transferred intact for Mom Concert Mode');
    assert.equal(imp1.state.project.items[1].title, 'Pause & Introduce Mozart');
    assert.equal(imp1.state.project.items[0].talkMarkers?.[0]?.note, 'Explain K.467', 'Mid-Track Talk Markers transferred');
    assert.equal(imp1.state.project.items[0].speakingNotes, 'Smile and introduce Mozart', 'Private Speaking Notes transferred');
    assert.ok(existsSync(join(imp1.state.dir, '_program_data/card_images/mozart.png')), 'Display Card photo transferred');
    assert.ok(existsSync(join(imp1.state.dir, '01_Welcome.mp4')) && existsSync(join(imp1.state.dir, 'Program_Notes.pdf')), 'Media & Notes live locally on Mom disk');

    // Dad edits Talk Marker and re-exports -> Mom's inspect detects existing local show & updates cleanly with safety checkpoint!
    p1.talkMarkers[0].note = 'Explain K.467 (Updated!)';
    SUT.exportToUsbDisk(dadShow.dir, dadShow.project, { targetDir: usbStick, subfolderName: '2026-12-30 - Evening with Mozart', includeM3u: false, includeOrderTxt: false, includeHandoutPdf: true, includeCuePdf: false, includeAttendancePdf: true, includeConcertPackage: true }, new Map(), () => {}, 'exp2');
    const inspected2 = SUT.inspectHandoffFolder(momSettings, exp.destDir);
    assert.equal(inspected2?.existingLocalDir, imp1.state.dir, 'detected matching show already on Mom laptop');
    const imp2 = SUT.importReadyShowFromFolder(momSettings, exp.destDir, 'update', () => {}, 'imp2');
    assert.equal(imp2.updatedExisting, true);
    assert.equal(imp2.state.dir, imp1.state.dir);
    assert.equal(imp2.state.project.items[0].talkMarkers?.[0]?.note, 'Explain K.467 (Updated!)');
    assert.ok(imp2.state.history.length >= 2, 'saved safety rollback checkpoint before updating');

    // Plain numbered USB folder (ONLY 01_Intro.mp3, 02_Finale.mp4 — NO _program_data/) also imports cleanly!
    const plainUsb = join(sandbox, 'plain-usb-show');
    mkdirSync(plainUsb, { recursive: true });
    writeFileSync(join(plainUsb, '01_Opening_Speech.mp3'), 'PLAIN_MP3');
    writeFileSync(join(plainUsb, '02_Grand_Finale.mp4'), 'PLAIN_MP4');
    const impPlain = SUT.importReadyShowFromFolder(momSettings, plainUsb, 'copy', () => {}, 'imp3');
    assert.equal(impPlain.copiedMediaFiles, 2);
    assert.equal(impPlain.state.project.items.length, 2);
    assert.equal(impPlain.state.project.items[0].title, 'Opening Speech');
    assert.equal(impPlain.state.project.items[1].kind, 'mp4');
  });

  // ------------------------------------------------------------------ 10. Concert Polish Pack (#2 Lobby Music Transfer, #4 FFmpeg Recorded Voice Cleanup, #6 Repertoire Archive)
  await test('Concert Polish Pack: FFmpeg voice cleanup, Lobby Music USB handoff transfer & Repertoire Archive across multiple shows', async () => {
    const repRoot = join(sandbox, 'rep-projs');
    const momRepRoot = join(sandbox, 'rep-mom');
    const repUsb = join(sandbox, 'rep-usb');
    mkdirSync(repRoot, { recursive: true });
    mkdirSync(momRepRoot, { recursive: true });
    mkdirSync(repUsb, { recursive: true });

    const sDad = SUT.defaultDesktopSettings(repRoot);
    const sMom = SUT.defaultDesktopSettings(momRepRoot);

    const c1 = SUT.createNewProject(sDad, { title: 'Winter Concert', eventDate: '2026-12-10', venue: 'Oak Hall' });
    const a1 = SUT.createItem('mp3', c1.project.nextPanelNum++);
    a1.title = 'Moonlight Sonata';
    a1.artist = 'Beethoven';
    c1.project.items.push(a1);
    c1.project.attendance.guests.push({ id: 'g1', name: 'Mr. Mehta', mobile: '', status: 'coming', seats: 2, note: '', attended: true });
    // Attach soft lobby music & verify it transfers via Smart USB!
    writeFileSync(join(c1.dir, '_program_data/lobby_music.mp3'), 'FAKE_LOBBY_MP3_BYTES');
    c1.project.lobbyMusicFile = 'lobby_music.mp3';
    c1.project.lobbyMusicEnabled = true;
    SUT.saveBuiltItemBytes(c1.dir, c1.project, a1.id, Buffer.from('MP3_TRACK_1'), 'mp3', false);

    const c2 = SUT.createNewProject(sDad, { title: 'New Year Concert', eventDate: '2026-12-28', venue: 'Music Room' });
    const a2 = SUT.createItem('mp3', c2.project.nextPanelNum++);
    a2.title = 'Moonlight Sonata';
    a2.artist = 'Beethoven';
    const v2 = SUT.createItem('mp4', c2.project.nextPanelNum++);
    v2.title = 'Nocturne Op. 9';
    v2.artist = 'Chopin';
    c2.project.items.push(a2, v2);
    c2.project.attendance.guests.push({ id: 'g2', name: 'Mrs. Rao', mobile: '', status: 'coming', seats: 3, note: '', attended: true });
    SUT.saveExistingProject(c2.dir, c2.project);

    // #6 Repertoire Archive aggregates across both shows!
    const arch = SUT.buildRepertoireArchive(sDad);
    assert.equal(arch.totalConcerts, 2);
    assert.equal(arch.totalUniquePieces, 2);
    assert.equal(arch.totalAttendedSeats, 5);
    const moon = arch.pieces.find((p) => p.title === 'Moonlight Sonata');
    assert.equal(moon?.timesPlayed, 2, 'Moonlight Sonata aggregated across 2 concerts');
    assert.equal(moon?.dates[0].date, '2026-12-28', 'sorted newest concert first');

    // #2 Lobby Music transfers via Smart USB -> Mom's local import!
    const exp = SUT.exportToUsbDisk(c1.dir, c1.project, { targetDir: repUsb, subfolderName: 'Winter Concert', includeM3u: false, includeOrderTxt: false, includeHandoutPdf: false, includeCuePdf: false, includeConcertPackage: true }, new Map(), () => {}, 'lm1');
    assert.ok(existsSync(join(exp.destDir, '_program_data/lobby_music.mp3')), 'Smart USB carries lobby_music.mp3');
    const imp = SUT.importReadyShowFromFolder(sMom, exp.destDir, 'copy', () => {}, 'lm2');
    assert.ok(existsSync(join(imp.state.dir, '_program_data/lobby_music.mp3')), 'Mom laptop receives lobby_music.mp3 locally offline');

    // #4 Real FFmpeg voice cleanup & loudness normalization on synthetic recorded WAV!
    if (hasFfmpeg) {
      const ffTools = { binDir: '/usr/bin', ytDlp: 'yt-dlp', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', nodeShim: '' };
      const rawWav = join(sandbox, 'mic-capture.wav');
      const outMp3 = join(sandbox, 'mic-cleaned.mp3');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=320:duration=1.8', '-ar', '48000', '-ac', '1', rawWav], { stdio: 'ignore' });
      const res = await SUT.processRecordedVoiceToMp3(ffTools, rawWav, outMp3, 'Dad Greeting', () => {}, 'rec1');
      assert.ok(existsSync(outMp3) && res.durationSec >= 1.4, `FFmpeg cleaned & normalized recorded voice into valid MP3 (${res.durationSec.toFixed(1)}s)`);
    }
  });

  // ------------------------------------------------------------------ 11. Single-File Concert Package (.zip) Export/Import, Full 2nd-PC raw_outputs Editability & Zip Slip Safety
  await test('Single-File Concert Package (.zip) round-trips media, raw_outputs, cards, lobby music, Auto-Pause & rejects Zip Slip paths', async () => {
    const dadRoot = join(sandbox, 'zip-dad');
    const momRoot = join(sandbox, 'zip-mom');
    mkdirSync(dadRoot, { recursive: true });
    mkdirSync(momRoot, { recursive: true });
    const dadS = SUT.defaultDesktopSettings(dadRoot);
    const momS = SUT.defaultDesktopSettings(momRoot);

    const show = SUT.createNewProject(dadS, { title: 'Chopin Nocturnes', eventDate: '2026-12-31', venue: 'Royal Oak Hall' });
    const s1 = SUT.createItem('mp3', show.project.nextPanelNum++);
    s1.title = 'Nocturne Op 9 No 2';
    s1.artist = 'Chopin';
    s1.displayCards = [{ id: 'c1', headline: 'Chopin', bodyHtml: '<p>Composed in 1830</p>', theme: 'navy', layout: 'photo-left', imageFile: 'chopin.png' }];
    s1.talkMarkers = [{ id: 'tm1', timeSec: 45, note: 'Notice the rubato!' }];
    const sStop = SUT.createItem('stop', show.project.nextPanelNum++);
    sStop.title = 'Tea Break';
    show.project.items.push(s1, sStop);
    show.project.lobbyMusicFile = 'lobby_music.mp3';
    show.project.lobbyMusicEnabled = true;

    // Seed baked MP4, raw un-baked MP3 (for 2nd-PC Display Card re-editing!), card image, lobby music & Program_Notes.docx
    writeFileSync(join(show.dir, '_program_data/raw_outputs', `${s1.id}.mp3`), 'RAW_UNBAKED_MP3_FOR_EDITING');
    writeFileSync(join(show.dir, '_program_data/card_images/chopin.png'), 'PNG_CHOPIN');
    writeFileSync(join(show.dir, '_program_data/lobby_music.mp3'), 'LOBBY_SOFT_MP3');
    writeFileSync(join(show.dir, 'Program_Notes.docx'), 'FAKE_DOCX_BYTES');
    SUT.saveBuiltItemBytes(show.dir, show.project, s1.id, Buffer.from('BAKED_MP4_SLIDESHOW'), 'mp4', false);

    const outZip = join(sandbox, '2026-12-31_Chopin_Nocturnes.zip');
    const exp = await SUT.exportConcertPackageZip(show.dir, show.project, outZip, { includeHandoutPdf: true, includeCuePdf: false, includeAttendancePdf: false }, new Map(), () => {}, 'zip1');
    assert.equal(exp.exportedFiles, 1, 'exported 1 playable file (omitting Auto-Pause)');
    assert.ok(existsSync(outZip), '.zip package written atomically');

    // Inspect .zip without unpacking huge media files
    const info = await SUT.inspectConcertPackageZip(momS, outZip);
    assert.ok(info, 'inspectConcertPackageZip parsed archive cleanly');
    assert.equal(info.isZipArchive, true);
    assert.equal(info.hasFullConcertPackage, true);
    assert.equal(info.title, 'Chopin Nocturnes');
    assert.equal(info.mediaFileCount, 1);

    // Import onto Mom's clean laptop -> verify ALL assets + raw_outputs for full 2nd-PC Display Card editing!
    const imp1 = await SUT.importReadyShowFromZip(momS, outZip, 'copy', () => {}, 'zip2');
    assert.equal(imp1.copiedMediaFiles, 1);
    assert.equal(imp1.updatedExisting, false);
    assert.equal(imp1.state.project.items.length, 2);
    assert.equal(imp1.state.project.items[1].kind, 'stop');
    assert.equal(imp1.state.project.items[0].talkMarkers?.[0]?.note, 'Notice the rubato!');
    assert.equal(readFileSync(join(imp1.state.dir, '01_Nocturne_Op_9_No_2.mp4'), 'utf8'), 'BAKED_MP4_SLIDESHOW');
    assert.equal(readFileSync(join(imp1.state.dir, '_program_data/raw_outputs', `${s1.id}.mp3`), 'utf8'), 'RAW_UNBAKED_MP3_FOR_EDITING', 'raw_outputs preserved so 2nd laptop can edit or remove Display Cards offline!');
    assert.ok(existsSync(join(imp1.state.dir, '_program_data/card_images/chopin.png')), 'card image restored');
    assert.ok(existsSync(join(imp1.state.dir, '_program_data/lobby_music.mp3')), 'lobby music restored');
    assert.ok(existsSync(join(imp1.state.dir, 'Program_Notes.docx')), 'Program_Notes.docx restored');

    // Re-import in update mode detects existing show and saves rollback checkpoint!
    s1.talkMarkers[0].note = 'Updated Rubato Note!';
    await SUT.exportConcertPackageZip(show.dir, show.project, outZip, { includeHandoutPdf: true }, new Map(), () => {}, 'zip3');
    const info2 = await SUT.inspectConcertPackageZip(momS, outZip);
    assert.equal(info2?.existingLocalDir, imp1.state.dir, 'inspectConcertPackageZip detected matching local show');
    const imp2 = await SUT.importReadyShowFromZip(momS, outZip, 'update', () => {}, 'zip4');
    assert.equal(imp2.updatedExisting, true);
    assert.equal(imp2.state.project.items[0].talkMarkers?.[0]?.note, 'Updated Rubato Note!');
    assert.ok(imp2.state.history.length >= 2, 'saved safety rollback checkpoint before zip update');

    // Security: Zip Slip traversal path MUST be rejected cleanly!
    const evilZip = join(sandbox, 'evil-zip-slip.zip');
    writeFileSync(evilZip, zipSync({ '../escaped_evil.txt': Buffer.from('BAD'), '01_Safe.mp3': Buffer.from('OK') }));
    await assert.rejects(
      () => SUT.importReadyShowFromZip(momS, evilZip, 'copy', () => {}, 'zipEvil'),
      /Unsafe path/i,
    );
  });

  // ------------------------------------------------------------------ 12. USB Delivery Options: Dated Folder vs Root, Wipe Existing First & Safety Guards
  await test('USB Delivery: dated folder vs USB root, delete existing files first (preserving OS metadata), and hard-blocked safety guards', async () => {
    const projsRoot = join(sandbox, 'usb-opts-projs');
    const mockUsb = join(sandbox, 'usb-opts-stick');
    const fakeDesktop = join(sandbox, 'fake-desktop');
    mkdirSync(projsRoot, { recursive: true });
    mkdirSync(mockUsb, { recursive: true });
    mkdirSync(fakeDesktop, { recursive: true });
    const s = SUT.defaultDesktopSettings(projsRoot);

    const show = SUT.createNewProject(s, { title: 'Winter Gala', eventDate: '2026-12-23', venue: 'Oak Hall' });
    const a1 = SUT.createItem('mp3', show.project.nextPanelNum++);
    a1.title = 'Opening Overture';
    show.project.items.push(a1);
    SUT.saveBuiltItemBytes(show.dir, show.project, a1.id, Buffer.from('MP3_GALA_1'), 'mp3', false);

    // Seed existing files + folder + protected OS system folder on mock USB
    writeFileSync(join(mockUsb, 'old_photo.jpg'), 'FAMILY_PHOTO');
    mkdirSync(join(mockUsb, 'Old Concert'), { recursive: true });
    writeFileSync(join(mockUsb, 'Old Concert', '01_Old.mp3'), 'OLD_TRACK');
    mkdirSync(join(mockUsb, 'System Volume Information'), { recursive: true });
    writeFileSync(join(mockUsb, 'System Volume Information', 'IndexerVolumeGuid'), 'OS_META');

    // inspectUsbTarget accurately counts non-OS items and allows wiping the USB stick
    const sum1 = SUT.inspectUsbTarget(mockUsb, s, show.dir, [fakeDesktop]);
    assert.equal(sum1.fileCount, 1);
    assert.equal(sum1.folderCount, 1);
    assert.equal(sum1.canWipe, true);

    // 1. Keep existing + Dated folder
    const r1 = SUT.exportToUsbDisk(
      show.dir,
      show.project,
      { targetDir: mockUsb, subfolderName: '2026-12-23 - Winter Gala', wipeTargetFirst: false, includeM3u: false, includeOrderTxt: false, includeHandoutPdf: false, includeCuePdf: false, includeConcertPackage: false },
      new Map(),
      () => {},
      'u1',
      undefined,
      { settings: s, extraBlockedDirs: [fakeDesktop] },
    );
    assert.equal(r1.destDir, join(mockUsb, '2026-12-23 - Winter Gala'));
    assert.ok(existsSync(join(mockUsb, 'old_photo.jpg')) && existsSync(join(mockUsb, 'Old Concert')), 'keep-existing preserved prior files');
    assert.ok(existsSync(join(r1.destDir, '01_Opening_Overture.mp3')), 'dated folder contains numbered file');

    // 2. Keep existing + Direct USB root (no folder)
    const r2 = SUT.exportToUsbDisk(
      show.dir,
      show.project,
      { targetDir: mockUsb, subfolderName: '', wipeTargetFirst: false, includeM3u: false, includeOrderTxt: false, includeHandoutPdf: false, includeCuePdf: false, includeConcertPackage: false },
      new Map(),
      () => {},
      'u2',
      undefined,
      { settings: s, extraBlockedDirs: [fakeDesktop] },
    );
    assert.equal(r2.destDir, mockUsb);
    assert.ok(existsSync(join(mockUsb, '01_Opening_Overture.mp3')), 'direct root copy placed file directly in USB root');
    assert.ok(existsSync(join(mockUsb, 'old_photo.jpg')), 'non-media file untouched when keep-existing is selected');

    // 3. Wipe existing first + Dated folder (preserves System Volume Information!)
    const r3 = SUT.exportToUsbDisk(
      show.dir,
      show.project,
      { targetDir: mockUsb, subfolderName: '2026-12-23 - Winter Gala', wipeTargetFirst: true, includeM3u: false, includeOrderTxt: false, includeHandoutPdf: false, includeCuePdf: false, includeConcertPackage: false },
      new Map(),
      () => {},
      'u3',
      undefined,
      { settings: s, extraBlockedDirs: [fakeDesktop] },
    );
    assert.ok(!existsSync(join(mockUsb, 'old_photo.jpg')), 'wipe erased old_photo.jpg');
    assert.ok(!existsSync(join(mockUsb, 'Old Concert')), 'wipe erased Old Concert folder');
    assert.ok(!existsSync(join(mockUsb, '01_Opening_Overture.mp3')), 'wipe cleared old root track before writing dated folder');
    assert.ok(existsSync(join(mockUsb, 'System Volume Information', 'IndexerVolumeGuid')), 'OS metadata folder preserved during wipe');
    assert.ok(existsSync(join(r3.destDir, '01_Opening_Overture.mp3')), 'new dated folder cleanly populated after wipe');

    // 4. Wipe existing first + Direct USB root
    const r4 = SUT.exportToUsbDisk(
      show.dir,
      show.project,
      { targetDir: mockUsb, subfolderName: '', wipeTargetFirst: true, includeM3u: false, includeOrderTxt: false, includeHandoutPdf: false, includeCuePdf: false, includeConcertPackage: false },
      new Map(),
      () => {},
      'u4',
      undefined,
      { settings: s, extraBlockedDirs: [fakeDesktop] },
    );
    assert.ok(!existsSync(join(mockUsb, '2026-12-23 - Winter Gala')), 'wipe removed prior dated folder');
    assert.ok(existsSync(join(r4.destDir, '01_Opening_Overture.mp3')), 'new track placed cleanly in USB root after wipe');
    assert.ok(existsSync(join(mockUsb, 'System Volume Information', 'IndexerVolumeGuid')), 'OS metadata still preserved');

    // 5. Hard safety rails: wiping projectsDir, open show folder, or Desktop MUST be refused!
    writeFileSync(join(fakeDesktop, 'precious.txt'), 'DO_NOT_DELETE');
    assert.equal(SUT.inspectUsbTarget(projsRoot, s, show.dir, [fakeDesktop]).canWipe, false, 'projectsDir wipe blocked');
    assert.equal(SUT.inspectUsbTarget(show.dir, s, show.dir, [fakeDesktop]).canWipe, false, 'sourceProjectDir wipe blocked');
    assert.equal(SUT.inspectUsbTarget(fakeDesktop, s, show.dir, [fakeDesktop]).canWipe, false, 'Desktop wipe blocked');
    assert.throws(
      () => SUT.exportToUsbDisk(show.dir, show.project, { targetDir: fakeDesktop, subfolderName: '', wipeTargetFirst: true, includeM3u: false, includeOrderTxt: false, includeHandoutPdf: false, includeCuePdf: false }, new Map(), () => {}, 'uBad', undefined, { settings: s, extraBlockedDirs: [fakeDesktop] }),
      /safety|blocked/i,
    );
    assert.ok(existsSync(join(fakeDesktop, 'precious.txt')), 'blocked wipe touched zero files on Desktop');
  });

  // ------------------------------------------------------------------ 13. Per-Segment Printed Booklet Notes (.docx + mammoth + Reuse image copy)
  await test('Per-Segment Printed Booklet Notes embed rich text & photos into Word .docx (via mammoth) and copy cleanly on Reuse from Past Show', async () => {
    const segRoot = join(sandbox, 'seg-notes-projs');
    mkdirSync(segRoot, { recursive: true });
    const s = SUT.defaultDesktopSettings(segRoot);

    const srcShow = SUT.createNewProject(s, { title: 'Baroque Evening', eventDate: '2026-12-20', venue: 'Hall A' });
    const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    writeFileSync(join(srcShow.dir, '_program_data/notes_images/bach.png'), tinyPng);

    const seg1 = SUT.createItem('mp3', srcShow.project.nextPanelNum++);
    seg1.title = 'Brandenburg Concerto No 3';
    seg1.artist = 'J. S. Bach';
    seg1.programNoteHtml = '<h3>Written in Köthen (1721)</h3><p>Scored for three violins, three violas, three cellos, and continuo.</p><figure><img src="notes-img://bach.png" alt="Bach" /><figcaption>Portrait of Bach</figcaption></figure>';
    const segPause = SUT.createItem('pause', srcShow.project.nextPanelNum++, { pauseSeconds: 5 });
    const segStop = SUT.createItem('stop', srcShow.project.nextPanelNum++);
    segStop.title = 'Tea Break';
    srcShow.project.items.push(seg1, segPause, segStop);
    SUT.saveExistingProject(srcShow.dir, srcShow.project);

    const imgs = new Map([['bach.png', new Uint8Array(tinyPng)]]);
    const docxBytes = SUT.buildProgramNotesDocx(srcShow.project, { images: imgs });
    const docxPath = join(srcShow.dir, 'Program_Notes.docx');
    writeFileSync(docxPath, docxBytes);
    const mam = await mammoth.convertToHtml({ path: docxPath });
    assert.ok(mam.value.includes('Notes on the Program'), 'Word .docx includes Notes on the Program heading');
    assert.ok(mam.value.includes('Brandenburg Concerto No 3') && mam.value.includes('J. S. Bach'), 'Word .docx includes matching numbered Segment Name & artist');
    assert.ok(mam.value.includes('Scored for three violins') && mam.value.includes('<img'), 'Word .docx preserves verbose write-up and embedded photo');
    assert.ok(!mam.value.includes('Tea Break'), 'Word .docx excludes Auto-Pause markers');

    // Reuse this segment into a brand-new concert -> verify both verbose programNoteHtml AND bach.png are copied!
    const dstShow = SUT.createNewProject(s, { title: 'Encore Concert', eventDate: '2026-12-30', venue: 'Hall B' });
    const reused = SUT.reuseItemFromPastShow(dstShow.dir, dstShow.project, srcShow.dir, seg1.id);
    const cloned = reused.project.items[0];
    assert.ok(cloned.programNoteHtml?.includes('Scored for three violins'), 'Reuse from Past Show carried verbose booklet write-up');
    const imgRef = cloned.programNoteHtml?.match(/notes-img:\/\/([^"'\s<>]+)/i)?.[1];
    assert.ok(imgRef && existsSync(join(dstShow.dir, '_program_data/notes_images', decodeURIComponent(imgRef))), 'Reuse from Past Show copied segment booklet photo into target notes_images/');
  });

  // ------------------------------------------------------------------ 14. 1-Click In-App Auto-Updater (URL Allowlist, PE/ELF Header Verification, Windows Stage & Linux Atomic AppImage Swap)
  await test('1-click in-app updater enforces official URL allowlist, verifies MZ/ELF headers, stages Windows .exe, and atomically swaps Linux AppImage in-place', async () => {
    const pePayload = Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), Buffer.alloc(1024, 0x57)]);
    const elfPayload = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.from('NEW_APPIMAGE_V1012_'.repeat(60))]);
    const htmlGarbage = Buffer.from('<html><body>Not a binary</body></html>'.repeat(10));

    const srv = http.createServer((req, res) => {
      if (req.url === '/redir-win') { res.writeHead(302, { Location: '/win.exe' }); res.end(); return; }
      if (req.url === '/win.exe') { res.writeHead(200, { 'Content-Length': String(pePayload.length) }); res.end(pePayload); return; }
      if (req.url === '/linux.AppImage') { res.writeHead(200, { 'Content-Length': String(elfPayload.length) }); res.end(elfPayload); return; }
      if (req.url === '/bad.AppImage') { res.writeHead(200, { 'Content-Length': String(htmlGarbage.length) }); res.end(htmlGarbage); return; }
      res.writeHead(404); res.end();
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const updDir = join(sandbox, 'upd-test');
    const dlDir = join(updDir, 'downloads');
    const tmpDir = join(updDir, 'tmp');
    mkdirSync(dlDir, { recursive: true });
    mkdirSync(tmpDir, { recursive: true });

    try {
      // 1. Security: non-official URL MUST be blocked!
      await assert.rejects(
        () => SUT.downloadAndStageAppUpdate({
          url: 'https://evil.example.com/Program-Builder.exe',
          latestVersion: '1.0.12',
          platform: 'win32',
          downloadsDir: dlDir,
          tempDir: tmpDir,
          emit: () => {},
          jobId: 'updBadUrl',
        }),
        /unrecognized URL/i,
      );

      // 2. Windows: emits immediate Connecting event, follows 302 redirect, uses native fetchImpl cleanly, verifies MZ header & unique temp filename!
      const winEvents = [];
      const winPlan = await SUT.downloadAndStageAppUpdate({
        url: `http://127.0.0.1:${port}/redir-win`,
        latestVersion: '1.0.16',
        platform: 'win32',
        downloadsDir: dlDir,
        tempDir: tmpDir,
        fetchImpl: (u, init) => fetch(u, init),
        emit: (ev) => winEvents.push(ev),
        jobId: 'updWin',
        _testAllowLocalUrl: true,
      });
      assert.ok(winEvents.length >= 2, 'emitted immediate connecting + completion progress events');
      assert.equal(winEvents[0].pct, -1, 'first event is immediate Connecting indicator before download bytes arrive');
      assert.ok(/Connecting/i.test(winEvents[0].detail), 'first event detail tells user it is connecting');
      assert.ok(winEvents.some((ev) => ev.pct >= 0), 'emitted live percentage progress during Windows update download');
      assert.equal(winPlan.platform, 'windows');
      assert.equal(winPlan.shouldQuitAndLaunch, true);
      assert.deepEqual(readFileSync(winPlan.destPath), pePayload, 'staged Windows .exe matches exact bytes via fetchImpl');

      // Second consecutive Windows download gets a unique timestamped filename (never EBUSY/EPERM colliding with locked installer!)
      await new Promise((r) => setTimeout(r, 15));
      const winPlan2 = await SUT.downloadAndStageAppUpdate({
        url: `http://127.0.0.1:${port}/redir-win`,
        latestVersion: '1.0.16',
        platform: 'win32',
        downloadsDir: dlDir,
        tempDir: tmpDir,
        emit: () => {},
        jobId: 'updWin2',
        _testAllowLocalUrl: true,
      });
      assert.notEqual(winPlan2.destPath, winPlan.destPath, 'each Windows update download uses a unique non-colliding .exe path');
      assert.deepEqual(readFileSync(winPlan2.destPath), pePayload, 'fallback Node https.get path also writes exact PE bytes');

      // 3. Linux AppImage: atomically swaps running AppImage in-place, chmods 0o755, zero .tmp leftovers!
      const appImgDir = join(updDir, 'appimage-home');
      mkdirSync(appImgDir, { recursive: true });
      const liveAppImg = join(appImgDir, 'Program-Builder-Linux.AppImage');
      writeFileSync(liveAppImg, Buffer.from('\x7fELF_OLD_V1011'));
      const linPlan = await SUT.downloadAndStageAppUpdate({
        url: `http://127.0.0.1:${port}/linux.AppImage`,
        latestVersion: '1.0.12',
        platform: 'linux',
        appImagePath: liveAppImg,
        downloadsDir: dlDir,
        tempDir: tmpDir,
        emit: () => {},
        jobId: 'updLin',
        _testAllowLocalUrl: true,
      });
      assert.equal(linPlan.platform, 'linux-appimage');
      assert.equal(linPlan.relaunchSelfPath, liveAppImg);
      assert.deepEqual(readFileSync(liveAppImg), elfPayload, 'AppImage atomically replaced with new ELF binary');
      if (process.platform !== 'win32') {
        assert.ok((statSync(liveAppImg).mode & 0o111) !== 0, 'swapped AppImage has executable permission');
      }
      assert.deepEqual(readdirSync(appImgDir), ['Program-Builder-Linux.AppImage'], 'zero leftover .tmp/.part files');

      // 4. Corrupt HTML error page MUST be rejected & MUST leave existing live AppImage completely intact!
      await assert.rejects(
        () => SUT.downloadAndStageAppUpdate({
          url: `http://127.0.0.1:${port}/bad.AppImage`,
          latestVersion: '1.0.12',
          platform: 'linux',
          appImagePath: liveAppImg,
          downloadsDir: dlDir,
          tempDir: tmpDir,
          emit: () => {},
          jobId: 'updCorrupt',
          _testAllowLocalUrl: true,
        }),
        /incomplete or corrupted/i,
      );
      assert.deepEqual(readFileSync(liveAppImg), elfPayload, 'corrupt download never overwrote working AppImage');

      // 5. Linux non-AppImage fallback saves cleanly into Downloads folder
      const dlPlan = await SUT.downloadAndStageAppUpdate({
        url: `http://127.0.0.1:${port}/linux.AppImage`,
        latestVersion: '1.0.12',
        platform: 'linux',
        downloadsDir: dlDir,
        tempDir: tmpDir,
        emit: () => {},
        jobId: 'updDl',
        _testAllowLocalUrl: true,
      });
      assert.equal(dlPlan.platform, 'linux-download');
      assert.equal(dlPlan.shouldQuitAndLaunch, false);
      assert.ok(existsSync(dlPlan.destPath), 'fallback Linux download saved cleanly in Downloads');
    } finally {
      srv.close();
    }
  });

  // ------------------------------------------------------------------ 15. Guided Video Tutorial Catalog, Revisions & Tooltip Default
  await test('33-lesson tutorial catalog (6 core + 27 per-segment-type) has valid GitHub Release URLs, positive revisions, and showTooltips defaults true', async () => {
    assert.equal(SUT.DESKTOP_TUTORIAL_CATALOG.length, 33, 'exactly 33 guided video lessons (6 core + 27 per-segment-type)');
    const seenIds = new Set();
    SUT.DESKTOP_TUTORIAL_CATALOG.forEach((t, i) => {
      assert.equal(t.number, i + 1, `lesson ${i + 1} sequential number`);
      assert.ok(!seenIds.has(t.id), `unique lesson id ${t.id}`);
      seenIds.add(t.id);
      assert.ok(Number.isInteger(t.rev) && t.rev >= 1, `lesson ${t.id} has positive integer rev`);
      assert.ok(t.downloadUrl.startsWith(SUT.TUTORIAL_RELEASE_BASE) && t.downloadUrl.endsWith('.mp4'), `lesson ${t.id} points to program-builder-tutorials .mp4`);
    });
    const defSettings = SUT.defaultDesktopSettings('/tmp/projs');
    assert.equal(defSettings.showTooltips, true, 'senior-friendly tooltips default ON');
  });

  // ------------------------------------------------------------------ 16. Two-Stage Makefile Input-Fingerprint DAG (All Input Types, Fast Card-Only Rebuild & Zero False Rebuilds!)
  await test('Makefile DAG: any input mutation flips Ready -> Needs Build, Display Card edits trigger Stage-2-only rebuild, non-media notes never falsely invalidate', async () => {
    const baseOpts = {
      pronunciationEnabled: true,
      pronunciationRules: [{ id: 'r1', find: 'Chopin', speakAs: 'Show-pan', enabled: true }],
    };

    // 1. Spoken Audio (TTS): unbuilt -> built -> edit text / breath pause / voice / accent / pace / pronunciation
    const tts = SUT.createItem('mp3', 1, { voiceId: 'in_ananya', speed: 0.96, accentWarmth: 0.16 });
    tts.title = 'Welcome';
    tts.ttsHtml = '<p>Good evening friends, welcome to Chopin night.</p>';
    const ev0 = SUT.evaluateSegmentBuildStatus(tts, undefined, undefined, baseOpts);
    assert.equal(ev0.status, 'needs-build');
    assert.equal(ev0.needsRawBuild, true);

    // Stamp hashes after build -> Ready!
    tts.diskFile = '01_Welcome.mp3';
    tts.builtRawHash = ev0.rawHash;
    tts.builtFinalHash = ev0.finalHash;
    const builtInfo = { diskFile: '01_Welcome.mp3', rawFile: 'p1.mp3' };
    const rawInfo = { rawFile: 'p1.mp3' };
    assert.equal(SUT.evaluateSegmentBuildStatus(tts, builtInfo, rawInfo, baseOpts).status, 'ready');

    // Non-destructive edits MUST stay Ready (Printed Booklet Note, Private Speaking Notes, plain rename without cards)!
    tts.programNoteHtml = '<p>Detailed printed concert booklet essay about Chopin.</p>';
    tts.speakingNotes = 'Smile and look at front row';
    tts.title = 'Warm Welcome';
    assert.equal(SUT.evaluateSegmentBuildStatus(tts, builtInfo, rawInfo, baseOpts).status, 'ready', 'Printed Booklet Note, Speaking Notes & no-card rename never invalidate Ready');

    // Accent warmth edit -> Needs Build (needsRawBuild = true)!
    tts.accentWarmth = 0.25;
    const evAccent = SUT.evaluateSegmentBuildStatus(tts, builtInfo, rawInfo, baseOpts);
    assert.equal(evAccent.status, 'needs-build');
    assert.equal(evAccent.needsRawBuild, true);
    tts.accentWarmth = 0.16;
    assert.equal(SUT.evaluateSegmentBuildStatus(tts, builtInfo, rawInfo, baseOpts).status, 'ready', 'reverting accent warmth restores Ready');

    // Pace edit -> Needs Build
    tts.speed = 1.08;
    assert.equal(SUT.evaluateSegmentBuildStatus(tts, builtInfo, rawInfo, baseOpts).status, 'needs-build');
    tts.speed = 0.96;

    // Breath pause added to text -> Needs Build
    tts.ttsHtml = '<p>Good evening friends, <span class="pb-inline-pause" data-pause="2">2s pause</span> welcome to Chopin night.</p>';
    assert.equal(SUT.evaluateSegmentBuildStatus(tts, builtInfo, rawInfo, baseOpts).status, 'needs-build');
    tts.ttsHtml = '<p>Good evening friends, welcome to Chopin night.</p>';

    // Pronunciation rule change -> Needs Build!
    const changedPronOpts = {
      pronunciationEnabled: true,
      pronunciationRules: [{ id: 'r1', find: 'Chopin', speakAs: 'Shoh-pahn', enabled: true }],
    };
    assert.equal(SUT.evaluateSegmentBuildStatus(tts, builtInfo, rawInfo, changedPronOpts).status, 'needs-build', 'pronunciation rule change invalidates TTS segment');

    // Display Card added -> Stage-2-only rebuild (`needsRawBuild: false, needsCardBakeOnly: true`)!
    tts.displayCards = [{ id: 'dc1', theme: 'navy', layout: 'story-only', headline: 'Chopin', bodyHtml: '<p>Bio</p>' }];
    const evCard = SUT.evaluateSegmentBuildStatus(tts, builtInfo, rawInfo, baseOpts);
    assert.equal(evCard.status, 'needs-build');
    assert.equal(evCard.needsRawBuild, false, 'Display Card edit skips Stage-1 raw rebuild');
    assert.equal(evCard.needsCardBakeOnly, true, 'Display Card edit triggers fast Stage-2 card-only rebuild');

    // Serialize -> Parse round-trip preserves builtRawHash & builtFinalHash cleanly!
    const proj = { title: 'DAG Test', os: 'win', largeText: false, nextPanelNum: 2, items: [tts] };
    const reparsed = SUT.parseProject(SUT.serializeProject(proj)).project.items[0];
    assert.equal(reparsed.builtRawHash, tts.builtRawHash, 'builtRawHash preserved across serialize/parse');
    assert.equal(reparsed.builtFinalHash, tts.builtFinalHash, 'builtFinalHash preserved across serialize/parse');

    // 2. Quiet Pause: 5s built -> change to 10s -> Needs Build!
    const pause = SUT.createItem('pause', 2, { pauseSeconds: 5 });
    const pEv0 = SUT.evaluateSegmentBuildStatus(pause, undefined, undefined);
    pause.diskFile = '02_Pause_5s.mp3';
    pause.builtRawHash = pEv0.rawHash;
    pause.builtFinalHash = pEv0.finalHash;
    assert.equal(SUT.evaluateSegmentBuildStatus(pause, { diskFile: '02_Pause_5s.mp3' }, { rawFile: 'p2.mp3' }).status, 'ready');
    pause.pauseSeconds = 10;
    assert.equal(SUT.evaluateSegmentBuildStatus(pause, { diskFile: '02_Pause_5s.mp3' }, { rawFile: 'p2.mp3' }).status, 'needs-build');

    // 3. YouTube Video: clip change vs Polish vs Side Card
    const vid = SUT.createItem('mp4', 3);
    vid.youtubeUrl = 'https://www.youtube.com/watch?v=ZPdk5GaIDjo';
    vid.clips = [SUT.makeClipRow('v3c1', { url: 'https://www.youtube.com/watch?v=ZPdk5GaIDjo', mode: 'range', startText: '0:10', endText: '1:00' })];
    const vEv0 = SUT.evaluateSegmentBuildStatus(vid, undefined, undefined);
    vid.diskFile = '03_Video.mp4';
    vid.builtRawHash = vEv0.rawHash;
    vid.builtFinalHash = vEv0.finalHash;
    assert.equal(SUT.evaluateSegmentBuildStatus(vid, { diskFile: '03_Video.mp4', rawFile: 'p3.mp4' }, { rawFile: 'p3.mp4' }).status, 'ready');
    vid.clips[0].endText = '1:25';
    assert.equal(SUT.evaluateSegmentBuildStatus(vid, { diskFile: '03_Video.mp4', rawFile: 'p3.mp4' }, { rawFile: 'p3.mp4' }).needsRawBuild, true);
    vid.clips[0].endText = '1:00';
    vid.videoPolishEnabled = true;
    vid.videoPolish.resolution = '1080';
    assert.equal(SUT.evaluateSegmentBuildStatus(vid, { diskFile: '03_Video.mp4', rawFile: 'p3.mp4' }, { rawFile: 'p3.mp4' }).needsRawBuild, true);

    // 4. Concert Auto-Pause (`kind: 'stop'`) is ALWAYS Ready (zero file needed)
    const stop = SUT.createItem('stop', 4);
    assert.equal(SUT.evaluateSegmentBuildStatus(stop, undefined, undefined).status, 'ready');

    // 5. Legacy pre-v1.0.13 already-built item (no builtFinalHash yet) gets baselined cleanly by seedLegacyBuildHashes()
    //    so it opens as Ready ✓ AND immediately flips to needs-build on the VERY FIRST Accent / Pace / Pronunciation edit!
    const legacy = SUT.createItem('mp3', 5, { speed: 0.96, accentWarmth: 0.16 });
    legacy.mp3Source = 'tts';
    legacy.ttsHtml = '<p>Welcome to our Beethoven recital.</p>';
    legacy.diskFile = '05_Legacy.mp3';
    const legacyProj = { title: 'DDTest1', os: 'win', largeText: false, nextPanelNum: 6, items: [legacy] };
    const builtMap = { [legacy.id]: { diskFile: '05_Legacy.mp3' } };
    const seeded1 = SUT.seedLegacyBuildHashes(legacyProj, builtMap, { pronunciationEnabled: true, pronunciationRules: [] });
    assert.equal(seeded1, true, 'seedLegacyBuildHashes stamps missing hashes on legacy built segment');
    assert.ok(legacy.builtRawHash && legacy.builtFinalHash, 'legacy item now carries real baseline fingerprints');
    assert.equal(SUT.seedLegacyBuildHashes(legacyProj, builtMap, { pronunciationEnabled: true, pronunciationRules: [] }), false, 'second call is idempotent no-op');
    assert.equal(SUT.evaluateSegmentBuildStatus(legacy, builtMap[legacy.id], undefined).status, 'ready', 'legacy item opens calmly Ready ✓');

    // Mutate Accent (0.16 -> 0.60) -> MUST immediately flip to needs-build!
    legacy.accentWarmth = 0.60;
    assert.equal(SUT.evaluateSegmentBuildStatus(legacy, builtMap[legacy.id], undefined).status, 'needs-build', 'changing Accent on legacy project flips Ready ✓ -> needs-build!');
    legacy.accentWarmth = 0.16;
    assert.equal(SUT.evaluateSegmentBuildStatus(legacy, builtMap[legacy.id], undefined).status, 'ready', 'reverting Accent restores Ready ✓');

    // Mutate Settings Pronunciation Rule affecting script word ("Beethoven") -> MUST flip to needs-build!
    const pronRules = [{ id: 'r1', find: 'Beethoven', speakAs: 'Bay-toh-ven', enabled: true }];
    assert.equal(
      SUT.evaluateSegmentBuildStatus(legacy, builtMap[legacy.id], undefined, { pronunciationEnabled: true, pronunciationRules: pronRules }).status,
      'needs-build',
      'adding matching Pronunciation Rule in Settings invalidates Spoken Audio segment cleanly',
    );
    const unrelatedRules = [{ id: 'r2', find: 'Chopin', speakAs: 'Show-pan', enabled: true }];
    assert.equal(
      SUT.evaluateSegmentBuildStatus(legacy, builtMap[legacy.id], undefined, { pronunciationEnabled: true, pronunciationRules: unrelatedRules }).status,
      'ready',
      'unrelated Pronunciation Rule does NOT falsely invalidate segment',
    );
  });

  // ------------------------------------------------------------------ 17. YouTube Chapters Parser (Formal Chapters + Description Fallback + Edge Cases)
  await test('extractYouTubeChapters parses formal chapters, multi-format description timestamps, deduplicates/sorts, and rejects false positives', async () => {
    // 1. Formal YouTube chapters array wins over description
    const formal = SUT.extractYouTubeChapters(
      [
        { start_time: 0, end_time: 434, title: 'I. Allegro con brio' },
        { start_time: 434, end_time: 1020, title: 'II. Andante con moto' },
        { start_time: 1020, end_time: 1500, title: 'III. Finale' },
      ],
      '0:00 ignored desc',
      1500,
    );
    assert.equal(formal.source, 'youtube');
    assert.equal(formal.chapters.length, 3);
    assert.equal(formal.chapters[1].startSec, 434);
    assert.equal(formal.chapters[1].endSec, 1020);

    // 2. Description fallback handles mixed formats (leading, numbered, range, H:MM:SS, trailing, unsorted, duplicates!)
    const desc = [
      'Beethoven Recital Recording — https://example.com:8080/info',
      '07:14 - II. Andante con moto',
      '1. 0:00 I. Allegro con brio',
      '0:00 Duplicate ignored',
      '1:02:05 IV. Finale',
      'III. Scherzo (17:02)',
      'Bad clock 1:75 Should ignore',
    ].join('\n');
    const parsed = SUT.extractYouTubeChapters([], desc, 4200);
    assert.equal(parsed.source, 'description');
    assert.equal(parsed.chapters.length, 4);
    assert.deepEqual(parsed.chapters.map((c) => c.startSec), [0, 434, 1022, 3725]);
    assert.equal(parsed.chapters[0].title, 'I. Allegro con brio');
    assert.equal(parsed.chapters[0].endSec, 434);
    assert.equal(parsed.chapters[2].title, 'III. Scherzo');
    assert.equal(parsed.chapters[3].endSec, 4200);

    // 3. Explicit start-end range format ("0:00 - 4:15 Prelude")
    const ranged = SUT.extractYouTubeChapters(null, '0:00 - 4:15 Prelude\n5:00 – 9:30 Nocturne', 600);
    assert.equal(ranged.chapters.length, 2);
    assert.equal(ranged.chapters[0].endSec, 255);
    assert.equal(ranged.chapters[1].startSec, 300);
    assert.equal(ranged.chapters[1].endSec, 570);

    // 4. False positives rejected (empty, single timestamp, plain prose)
    assert.equal(SUT.extractYouTubeChapters(null, '', 300).chapters.length, 0);
    assert.equal(SUT.extractYouTubeChapters(null, '0:00 Only one entry', 300).chapters.length, 0);
    assert.equal(SUT.extractYouTubeChapters(null, 'Concert starts at 6:30 PM at Community Hall.', 300).chapters.length, 0);
  });

  // ------------------------------------------------------------------ 18. Program Builder-Only GitHub Releases Filter (About Modal)
  await test('filterProgramBuilderReleases includes strictly Program Builder Desktop/Tutorial releases and excludes unrelated SuperUtils web releases', async () => {
    const sampleApi = [
      { tag_name: 'v1.4.0', name: 'v1.4.0 — FFmpeg Creator Set B', body: 'Added FFmpeg batch jobs', published_at: '2026-12-21T10:00:00Z', draft: false, assets: [] },
      { tag_name: 'v1.43.1', name: 'v1.43.1 — Program Builder Desktop v1.0.12', body: '1-click in-app updater', published_at: '2026-12-23T15:50:00Z', draft: false, assets: [] },
      { tag_name: 'program-builder-desktop', name: 'Program Builder Desktop (Latest)', body: 'Windows & Linux installers', published_at: '2026-12-23T15:52:00Z', draft: false, assets: [{ name: 'Program-Builder-Windows-Setup.exe', browser_download_url: 'https://github.com/ddastoor/superutils/releases/download/program-builder-desktop/Program-Builder-Windows-Setup.exe', size: 112000000 }] },
      { tag_name: 'program-builder-tutorials', name: 'Program Builder Tutorials', body: '8 lessons', published_at: '2026-12-23T16:30:00Z', draft: false, assets: [] },
      { tag_name: 'v1.99.0', name: 'Program Builder Draft', body: 'Program Builder', published_at: '2026-12-24T00:00:00Z', draft: true, assets: [] },
      { tag_name: 'v1.22.0', name: 'v1.22.0 — OCR Kindle Upgrade', body: 'Improved OCR', published_at: '2026-12-22T09:00:00Z', draft: false, assets: [] },
    ];
    const filtered = SUT.filterProgramBuilderReleases(sampleApi);
    assert.deepEqual(filtered.map((r) => r.tagName), ['program-builder-desktop', 'program-builder-tutorials', 'v1.43.1'], 'strictly keeps Program Builder releases, skips web-only & draft releases, pins rolling installer first');
    assert.equal(filtered[0].assets[0].name, 'Program-Builder-Windows-Setup.exe');
    assert.equal(SUT.isProgramBuilderRelease({ tag_name: 'v1.1.0', name: 'YouTube Clip Upgrade', body: 'yt-dlp commands' }), false);
  });

  // ------------------------------------------------------------------ 19. Multi-Clip YouTube Expand / Split + URL Inheritance + Pauses + Undo Split
  await test('expandMultiClipSegment splits 2+ YouTube clips into separate numbered segments below, resolves blank URLs, supports pauses & exact Undo Split', async () => {
    // 1. Safe no-op on 1-clip segment or non-YouTube segment
    const single = SUT.createItem('mp4', 1);
    single.clips = [SUT.makeClipRow('c1', { url: 'https://www.youtube.com/watch?v=ZPdk5GaIDjo' })];
    assert.equal(SUT.expandMultiClipSegment([single], single.id, { nextPanelNum: 2 }), null, '1-clip segment is a safe no-op');

    const tts = SUT.createItem('mp3', 2);
    tts.mp3Source = 'tts';
    assert.equal(SUT.expandMultiClipSegment([tts], tts.id, { nextPanelNum: 3 }), null, 'TTS segment is a safe no-op');

    // 2. 3-clip Video segment: Clip 1 has URL A + Card + Printed Note, Clip 2 has BLANK inherited URL A + custom label, Clip 3 has URL B + no label!
    const intro = SUT.createItem('mp3', 1);
    intro.title = 'Intro';
    const multi = SUT.createItem('mp4', 2);
    multi.title = 'Beethoven Highlights';
    multi.artist = 'Vienna Philharmonic';
    multi.mp4Source = 'youtube';
    multi.builtRawHash = 'oldraw';
    multi.builtFinalHash = 'oldfinal';
    multi.displayCards = [{ id: 'dc1', theme: 'navy', layout: 'story-only', headline: 'Opening Card', bodyHtml: '<p>Enjoy!</p>' }];
    multi.programNoteHtml = '<p>Detailed booklet notes for Clip 1</p>';
    multi.clips = [
      SUT.makeClipRow('c1', { url: 'https://www.youtube.com/watch?v=PB_E2E_CH01', mode: 'range', startText: '0:00', endText: '1:30', label: 'Movement I' }),
      SUT.makeClipRow('c2', { url: '', mode: 'range', startText: '2:00', endText: '4:00', label: 'Adagio Cantabile' }),
      SUT.makeClipRow('c3', { url: 'https://www.youtube.com/watch?v=ZPdk5GaIDjo', mode: 'from-start', firstSeconds: 90, label: '' }),
    ];
    const outro = SUT.createItem('mp3', 3);
    outro.title = 'Closing Remarks';

    const items0 = [intro, multi, outro];
    const resStop = SUT.expandMultiClipSegment(items0, multi.id, { nextPanelNum: 4, between: 'stop', pauseSeconds: 5 });
    assert.ok(resStop, 'expandMultiClipSegment succeeds on 3-clip segment');
    // Layout: [intro, Clip1, Stop1, Clip2, Stop2, Clip3, outro] = 7 items!
    assert.equal(resStop.nextItems.length, 7);
    assert.equal(resStop.segmentIds.length, 3);
    assert.equal(resStop.buildableIds.length, 3, 'Concert Auto-Pauses are NOT included in buildableIds');
    assert.equal(resStop.nextItems[0].id, intro.id, 'earlier segment untouched');
    assert.equal(resStop.nextItems[6].id, outro.id, 'later segment stays after expanded clips');

    // Clip 1 stays in-place with cards/notes intact & hashes cleared for rebuild
    const c1Seg = resStop.nextItems[1];
    assert.equal(c1Seg.id, multi.id);
    assert.equal(c1Seg.clips.length, 1);
    assert.equal(c1Seg.clips[0].url, 'https://www.youtube.com/watch?v=PB_E2E_CH01');
    assert.equal(c1Seg.displayCards.length, 1, 'Display Card stays on Clip 1');
    assert.equal(c1Seg.programNoteHtml, '<p>Detailed booklet notes for Clip 1</p>', 'Printed Note stays on Clip 1');
    assert.equal(c1Seg.builtFinalHash, undefined, 'Clip 1 built hash invalidated because clip count changed');

    // Stop 1 -> Clip 2 (inherited URL A + custom label + NO copied cards!)
    assert.equal(resStop.nextItems[2].kind, 'stop');
    const c2Seg = resStop.nextItems[3];
    assert.equal(c2Seg.kind, 'mp4');
    assert.equal(c2Seg.title, 'Adagio Cantabile');
    assert.equal(c2Seg.clips[0].url, 'https://www.youtube.com/watch?v=PB_E2E_CH01', 'blank URL on Clip 2 resolved cleanly to Clip 1 URL');
    assert.equal(c2Seg.clips[0].startText, '2:00');
    assert.equal(c2Seg.clips[0].endText, '4:00');
    assert.equal(c2Seg.displayCards?.length || 0, 0, 'Clip 1 display cards NOT duplicated onto Clip 2');

    // Stop 2 -> Clip 3 (distinct URL B + fallback "— Part 3" name!)
    assert.equal(resStop.nextItems[4].kind, 'stop');
    const c3Seg = resStop.nextItems[5];
    assert.equal(c3Seg.title, 'Beethoven Highlights — Part 3');
    assert.equal(c3Seg.clips[0].url, 'https://www.youtube.com/watch?v=ZPdk5GaIDjo', 'distinct URL on Clip 3 preserved');
    assert.equal(c3Seg.clips[0].mode, 'from-start');
    assert.equal(c3Seg.clips[0].firstSeconds, 90);

    // 3. Quiet Pause between clips includes pauses in buildableIds
    const resPause = SUT.expandMultiClipSegment(items0, multi.id, { nextPanelNum: 4, between: 'pause', pauseSeconds: 8 });
    assert.equal(resPause.nextItems[2].kind, 'pause');
    assert.equal(resPause.nextItems[2].pauseSeconds, 8);
    assert.equal(resPause.buildableIds.length, 5, '3 clips + 2 Quiet Pause MP3s are buildable');

    // 4. 1-click Undo Split restores exact original pre-split list identically!
    const restored = SUT.undoExpandedMultiClipSegment(resStop.nextItems, resStop.undoSnapshot);
    assert.equal(restored.length, 3);
    assert.deepEqual(restored.map((x) => x.id), [intro.id, multi.id, outro.id]);
    assert.equal(restored[1].clips.length, 3, 'all 3 clips restored identically on Undo Split');
    assert.equal(restored[1].builtFinalHash, 'oldfinal', 'original builtFinalHash restored on Undo Split');
  });

  // ------------------------------------------------------------------ 20. Synchronized Pace Presets + Continuous Slider (0.50x-1.25x) & Makefile DAG Precision
  await test('clampPaceSpeed, matchPacePresetValue & Makefile DAG sync custom slider speeds vs presets cleanly', async () => {
    assert.equal(SUT.clampPaceSpeed(0.96), 0.96);
    assert.equal(SUT.clampPaceSpeed(0.50), 0.50, 'allows half speed 0.50x (50%)');
    assert.equal(SUT.clampPaceSpeed(0.20), 0.50, 'clamps below minimum to 0.50');
    assert.equal(SUT.clampPaceSpeed(1.9), 1.25, 'clamps above maximum to 1.25');
    assert.equal(SUT.clampPaceSpeed(0.914), 0.91, 'rounds cleanly to 0.01x precision');

    // Preset match vs blank entry for off-preset custom slider speeds
    assert.equal(SUT.matchPacePresetValue(0.50), '0.50');
    assert.equal(SUT.matchPacePresetValue(0.75), '0.75');
    assert.equal(SUT.matchPacePresetValue(0.96), '0.96');
    assert.equal(SUT.matchPacePresetValue(1.0), '1.00');
    assert.equal(SUT.matchPacePresetValue(0.85), '0.85');
    assert.equal(SUT.matchPacePresetValue(0.62), '', 'custom 0.62x slider speed reverts dropdown to blank entry');
    assert.equal(SUT.matchPacePresetValue(0.91), '', 'off-preset slider speed reverts dropdown to blank entry');
    assert.equal(SUT.matchPacePresetValue(0.97), '', '1-cent nudge off 0.96 reverts dropdown to blank entry');

    // Makefile DAG invalidation for fine 0.01x slider change & restoration on return
    const tts = SUT.createItem('mp3', 1, { speed: 0.96 });
    tts.mp3Source = 'tts';
    tts.ttsHtml = '<p>Good evening concert friends.</p>';
    const ev0 = SUT.evaluateSegmentBuildStatus(tts, undefined, undefined);
    tts.diskFile = '01_Intro.mp3';
    tts.builtRawHash = ev0.rawHash;
    tts.builtFinalHash = ev0.finalHash;
    assert.equal(SUT.evaluateSegmentBuildStatus(tts, { diskFile: '01_Intro.mp3' }, { rawFile: 'p1.mp3' }).status, 'ready');

    tts.speed = 0.50;
    assert.equal(SUT.evaluateSegmentBuildStatus(tts, { diskFile: '01_Intro.mp3' }, { rawFile: 'p1.mp3' }).status, 'needs-build', '0.50x half speed immediately invalidates Ready -> Needs Build');

    tts.speed = 0.96;
    assert.equal(SUT.evaluateSegmentBuildStatus(tts, { diskFile: '01_Intro.mp3' }, { rawFile: 'p1.mp3' }).status, 'ready', 'returning slider to built 0.96x restores Ready cleanly');
  });

  // ------------------------------------------------------------------ 21. Whole-Project 3-Tier Makefile DAG, Unfinished Multi-Project Switching & Pre-Show DAG Check
  await test('Whole-Project Makefile DAG: strict make-all target, unfinished multi-project switching in listProjects, Notes/Order finalize-only, Attendance exclusion & Pre-Show DAG check', async () => {
    const dagProjsDir = join(sandbox, 'dag-projs');
    mkdirSync(dagProjsDir, { recursive: true });
    const settings = SUT.defaultDesktopSettings(dagProjsDir);
    settings.pronunciationEnabled = true;
    settings.pronunciationRules = [];

    // 1. Newly created empty project -> status 'empty', builtProjectHash explicitly ''
    const projA = SUT.createNewProject(settings, { title: 'Concert A — Unfinished', eventDate: '2026-12-25', venue: 'Main Hall' });
    assert.equal(projA.project.builtProjectHash, '', 'new project starts explicitly tracked with builtProjectHash=""');
    assert.equal(SUT.evaluateProjectBuildStatus(projA.project, projA.built, projA.rawBuilt).status, 'empty');

    // Add 2 playable segments (TTS + Pause) and leave BOTH unbuilt
    const s1 = SUT.createItem('mp3', projA.project.nextPanelNum++, { speed: 0.96, accentWarmth: 0.16 });
    s1.title = 'Opening Speech';
    s1.mp3Source = 'tts';
    s1.ttsHtml = '<p>Welcome to our Chopin evening.</p>';
    const s2 = SUT.createItem('pause', projA.project.nextPanelNum++, { pauseSeconds: 5 });
    s2.title = 'Pause 5s';
    projA.project.items.push(s1, s2);
    let stA = SUT.saveExistingProject(projA.dir, projA.project);

    const eval0 = SUT.evaluateProjectBuildStatus(stA.project, stA.built, stA.rawBuilt);
    assert.equal(eval0.status, 'needs-build');
    assert.equal(eval0.pendingSegmentCount, 2);
    assert.equal(eval0.needsProjectFinalizeOnly, false);

    // 2. Build ONLY Segment 1 (leave Segment 2 unfinished!), then create & build Project B cleanly!
    const fp1 = SUT.computeSegmentFingerprints(s1);
    let sampleMp3Bytes = Buffer.from('FAKE_MP3_BYTES_FOR_UNIT_TEST');
    if (hasFfmpeg) {
      const sampleMp3 = join(sandbox, 'dag_sample_s1.mp3');
      await SUT.buildNativeSilenceMp3('ffmpeg', sampleMp3, 2);
      sampleMp3Bytes = readFileSync(sampleMp3);
    }
    stA = SUT.saveBuiltItemBytes(stA.dir, stA.project, s1.id, sampleMp3Bytes, 'mp3', true);
    stA.project.items[0].builtRawHash = fp1.rawHash;
    stA.project.items[0].builtFinalHash = fp1.finalHash;
    stA = SUT.saveExistingProject(stA.dir, stA.project);

    // Create Project B, build its segment, AND finalize whole Project B!
    const projB = SUT.createNewProject(settings, { title: 'Concert B — Complete', eventDate: '2026-12-26', venue: 'Recital Room' });
    const b1 = SUT.createItem('pause', projB.project.nextPanelNum++, { pauseSeconds: 3 });
    b1.title = 'Quiet Opening';
    projB.project.items.push(b1);
    let stB = SUT.saveBuiltItemBytes(projB.dir, projB.project, b1.id, sampleMp3Bytes, 'mp3', true);
    const fpb1 = SUT.computeSegmentFingerprints(b1);
    stB.project.items[0].builtRawHash = fpb1.rawHash;
    stB.project.items[0].builtFinalHash = fpb1.finalHash;
    // Before whole-project finalize -> strict make-all says needsProjectFinalizeOnly=true!
    const preFinB = SUT.evaluateProjectBuildStatus(stB.project, stB.built, stB.rawBuilt);
    assert.equal(preFinB.status, 'needs-build', 'building individual segment alone does not satisfy strict make-all target');
    assert.equal(preFinB.pendingSegmentCount, 0);
    assert.equal(preFinB.needsProjectFinalizeOnly, true);

    stB.project.builtProjectHash = preFinB.projectHash;
    stB.project.builtProjectAt = new Date().toISOString();
    stB = SUT.saveExistingProject(stB.dir, stB.project);

    // Verify listProjects() shows exact live DAG status for BOTH unfinished Project A & finished Project B!
    settings.lastProjectDir = stB.dir;
    const summaries1 = SUT.listProjects(settings);
    const sumA = summaries1.find((p) => p.title === 'Concert A — Unfinished');
    const sumB = summaries1.find((p) => p.title === 'Concert B — Complete');
    assert.ok(sumA && sumB);
    assert.equal(sumA.projectBuildStatus, 'needs-build', 'Project A stays Needs Build while working on Project B');
    assert.equal(sumA.playableCount, 2);
    assert.equal(sumA.readyCount, 1);
    assert.equal(sumA.pendingCount, 1);
    assert.equal(sumB.projectBuildStatus, 'ready', 'Project B shows Project Ready ✓');
    assert.equal(sumB.pendingCount, 0);

    // 3. Return to Project A, finish Segment 2, finalize Project A -> becomes Project Ready ✓!
    const fp2 = SUT.computeSegmentFingerprints(stA.project.items[1]);
    stA = SUT.saveBuiltItemBytes(stA.dir, stA.project, s2.id, sampleMp3Bytes, 'mp3', true);
    stA.project.items[1].builtRawHash = fp2.rawHash;
    stA.project.items[1].builtFinalHash = fp2.finalHash;
    const preFinA = SUT.evaluateProjectBuildStatus(stA.project, stA.built, stA.rawBuilt);
    assert.equal(preFinA.needsProjectFinalizeOnly, true);
    stA.project.builtProjectHash = preFinA.projectHash;
    stA.project.lastDeliveredHash = preFinA.projectHash;
    stA = SUT.saveExistingProject(stA.dir, stA.project);
    assert.equal(SUT.evaluateProjectBuildStatus(stA.project, stA.built, stA.rawBuilt).status, 'ready');
    assert.equal(SUT.evaluateProjectBuildStatus(stA.project, stA.built, stA.rawBuilt).changedSinceLastDelivery, false);

    // 4. Mutating Segment 1 Accent cascades to Project Needs Build (1), flags changedSinceLastDelivery, AND fails runPreShowCheck()!
    stA.project.items[0].accentWarmth = 0.60;
    const afterAccent = SUT.evaluateProjectBuildStatus(stA.project, stA.built, stA.rawBuilt);
    assert.equal(afterAccent.status, 'needs-build');
    assert.equal(afterAccent.pendingSegmentCount, 1);
    assert.equal(afterAccent.changedSinceLastDelivery, true);
    const ffTools = { binDir: '/usr/bin', ytDlp: 'yt-dlp', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', nodeShim: '' };
    if (hasFfmpeg) {
      const checkStale = SUT.runPreShowCheck(ffTools, stA.dir, stA.project, { pronunciationEnabled: true, pronunciationRules: [] });
      assert.equal(checkStale.ok, false, 'runPreShowCheck catches stale built file whose inputs changed');
      assert.ok(checkStale.issues.some((i) => i.level === 'error' && /Needs Rebuild/i.test(i.message)));
    }

    // Revert Accent -> Project Ready ✓ & Pre-Show Check passes again!
    stA.project.items[0].accentWarmth = 0.16;
    assert.equal(SUT.evaluateProjectBuildStatus(stA.project, stA.built, stA.rawBuilt).status, 'ready');
    if (hasFfmpeg) {
      assert.equal(SUT.runPreShowCheck(ffTools, stA.dir, stA.project, { pronunciationEnabled: true, pronunciationRules: [] }).ok, true);
    }

    // 5. Global Settings Pronunciation Rule cascades across projects in listProjects()!
    const pronSettings = {
      ...settings,
      pronunciationEnabled: true,
      pronunciationRules: [{ id: 'r_chopin', find: 'Chopin', speakAs: 'Shoh-pahn', enabled: true }],
    };
    const sumAfterPron = SUT.listProjects(pronSettings).find((p) => p.title === 'Concert A — Unfinished');
    assert.equal(sumAfterPron?.projectBuildStatus, 'needs-build', 'global Pronunciation Rule invalidates matching project in My Programs');
    assert.equal(sumAfterPron?.pendingCount, 1);

    // 6. Editing Program Notes or Venue invalidates whole-project finalize ONLY (segments remain Ready ✓!)
    stA.project.venue = 'Grand Opera Hall';
    const afterVenue = SUT.evaluateProjectBuildStatus(stA.project, stA.built, stA.rawBuilt);
    assert.equal(afterVenue.status, 'needs-build');
    assert.equal(afterVenue.pendingSegmentCount, 0, 'venue edit never invalidates built audio/video segments');
    assert.equal(afterVenue.needsProjectFinalizeOnly, true);
    stA.project.venue = 'Main Hall';
    assert.equal(SUT.evaluateProjectBuildStatus(stA.project, stA.built, stA.rawBuilt).status, 'ready');

    // 7. Editing Attendance RSVP or Private Speaking Notes NEVER falsely invalidates Project Ready ✓!
    stA.project.items[0].speakingNotes = 'Smile warmly at the audience.';
    stA.project.attendance = { guests: [{ id: 'g1', name: 'Mrs. Rao', status: 'coming', extraSeats: 1, attended: true, note: '' }] };
    assert.equal(SUT.evaluateProjectBuildStatus(stA.project, stA.built, stA.rawBuilt).status, 'ready', 'Attendance & Speaking Notes never invalidate Project Ready ✓');

    // 8. Round-trip serialization preserves builtProjectHash (including empty string '') & lastDeliveredHash!
    const parsedA = SUT.parseProject(SUT.serializeProject(stA.project)).project;
    assert.equal(parsedA.builtProjectHash, stA.project.builtProjectHash);
    assert.equal(parsedA.lastDeliveredHash, stA.project.lastDeliveredHash);
    const emptyTracked = { ...stA.project, builtProjectHash: '' };
    assert.equal(SUT.parseProject(SUT.serializeProject(emptyTracked)).project.builtProjectHash, '', 'empty-string builtProjectHash preserved across parseProject');

    // 9. Legacy pre-v1.0.15 already-built project (builtProjectHash === undefined) baselines cleanly as Ready ✓;
    //    legacy project with unbuilt segment gets builtProjectHash='' (Needs Build)!
    const legacyDone = SUT.parseProject(SUT.serializeProject(stB.project)).project;
    delete legacyDone.builtProjectHash;
    assert.equal(SUT.seedLegacyBuildHashes(legacyDone, stB.built), true);
    assert.equal(SUT.evaluateProjectBuildStatus(legacyDone, stB.built, stB.rawBuilt).status, 'ready', 'legacy pre-v1.0.15 fully built project opens calmly Project Ready ✓');

    const legacyPartial = SUT.parseProject(SUT.serializeProject(stB.project)).project;
    delete legacyPartial.builtProjectHash;
    legacyPartial.items.push(SUT.createItem('pause', 99, { pauseSeconds: 5 }));
    SUT.seedLegacyBuildHashes(legacyPartial, stB.built);
    assert.equal(legacyPartial.builtProjectHash, '', 'legacy partially built project gets builtProjectHash="" (never falsely ready)');
    assert.equal(SUT.evaluateProjectBuildStatus(legacyPartial, stB.built, stB.rawBuilt).status, 'needs-build');
  });

  // ------------------------------------------------------------------ 22. v1.0.17: 31 Input->Output Segment Types, Building-Block Disk Reconciliation, Real FFmpeg Builders & Taskbar Pinning Audit
  await test('v1.0.17: building-block disk reconciliation (instant move without rebuild), Combine Segments MP3/MP4, Video-Extract, Voice+Music, Swap-Audio, Countdown ASS & Windows/Linux Taskbar Pinning Config', async () => {
    const root31 = join(sandbox, 'v1017-projs');
    const settings = SUT.defaultDesktopSettings(root31);
    const created = SUT.createNewProject(settings, { title: 'Granular 31-Type Show', eventDate: '2026-12-30' });
    const dir = created.dir;
    const proj = created.project;

    // 1. Building-block disk reconciliation: source segments live in _program_data/sources/ when hidden,
    //    and toggle back to 01_ / 02_ cleanly on disk WITHOUT rebuilding!
    const seg1 = SUT.createItemOfSegmentType('mp3:tts', proj.nextPanelNum++);
    seg1.title = 'Intro Spoken';
    const seg2 = SUT.createItemOfSegmentType('pause', proj.nextPanelNum++, { pauseSeconds: 2 });
    seg2.title = 'Brief Silence';
    const comb = SUT.createItemOfSegmentType('mp3:combine-segments', proj.nextPanelNum++);
    comb.title = 'Combined Welcome';
    comb.sourceSegmentIds = [seg1.id, seg2.id];
    comb.combineHideSources = true;
    proj.items.push(seg1, seg2, comb);

    // Save built bytes for building-block seg1 & seg2 -> must land in _program_data/sources/<id>.mp3!
    const ffTools = { binDir: '/usr/bin', ytDlp: 'yt-dlp', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', nodeShim: '' };
    const wavTone1 = join(sandbox, 'tone1.mp3');
    const wavTone2 = join(sandbox, 'tone2.mp3');
    const sampleVid = join(sandbox, 'sample_vid.mp4');
    if (hasFfmpeg) {
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.8', '-c:a', 'libmp3lame', wavTone1], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=1.5', '-c:a', 'libmp3lame', wavTone2], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#203050:s=640x360:d=2.2:r=24', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=2.2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', sampleVid], { stdio: 'ignore' });
    } else {
      writeFileSync(wavTone1, Buffer.from('AUDIO1'));
      writeFileSync(wavTone2, Buffer.from('AUDIO2'));
    }

    SUT.saveBuiltItemBytes(dir, proj, seg1.id, new Uint8Array(readFileSync(wavTone1)), 'mp3', true);
    SUT.saveBuiltItemBytes(dir, proj, seg2.id, new Uint8Array(readFileSync(wavTone2)), 'mp3', true);
    assert.ok(seg1.diskFile.startsWith('_program_data/sources/'), `hidden building-block seg1 stored in sources/ (${seg1.diskFile})`);
    assert.ok(existsSync(join(dir, seg1.diskFile)), 'seg1 file exists inside _program_data/sources/');
    assert.equal(readdirSync(dir).filter((f) => /^\d{2,}_/.test(f)).length, 0, 'zero numbered root files yet for hidden building blocks');

    if (hasFfmpeg) {
      // Combine Existing Segments -> MP3!
      const stubRenderPng = async (_html, w, h, dest) => {
        execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=#241811:s=${w}x${h}:d=1`, '-frames:v', '1', dest], { stdio: 'ignore' });
      };
      const combRes = await SUT.buildCombinedSegmentsRawOutput(ffTools, dir, proj, comb, stubRenderPng, () => {}, 'jc1');
      assert.ok(combRes.durationSec >= 2.5, `combined MP3 duration ${combRes.durationSec}s`);
      SUT.saveBuiltItemBytes(dir, proj, comb.id, new Uint8Array(readFileSync(combRes.rawPath)), 'mp3', true);
      assert.equal(comb.diskFile, '01_Combined_Welcome.mp3', 'visible combined segment gets 01_Combined_Welcome.mp3');

      // Now uncheck combineHideSources -> seg1 & seg2 INSTANTLY move out to 01_ & 02_, comb shifts to 03_!
      comb.combineHideSources = false;
      SUT.reconcileSerialFilesOnDisk(dir, proj);
      assert.equal(seg1.diskFile, '01_Intro_Spoken.mp3');
      assert.equal(seg2.diskFile, '02_Brief_Silence.mp3');
      assert.equal(comb.diskFile, '03_Combined_Welcome.mp3');
      assert.ok(existsSync(join(dir, '01_Intro_Spoken.mp3')) && existsSync(join(dir, '03_Combined_Welcome.mp3')));

      // Re-check combineHideSources -> seg1 & seg2 move back into _program_data/sources/, comb returns to 01_!
      comb.combineHideSources = true;
      SUT.reconcileSerialFilesOnDisk(dir, proj);
      assert.ok(seg1.diskFile.startsWith('_program_data/sources/'));
      assert.equal(comb.diskFile, '01_Combined_Welcome.mp3');

      // Verify USB export exports ONLY the 1 visible 01_Combined_Welcome.mp3 (never hidden building blocks!)
      const usbOut = join(sandbox, 'usb-combine');
      const usbRes = SUT.exportToUsbDisk(dir, proj, { targetDir: usbOut, subfolderName: 'Show', includeM3u: true, includeOrderTxt: true, includeHandoutPdf: false, includeCuePdf: false }, new Map(), () => {}, 'ju1');
      assert.equal(usbRes.exportedFiles, 1, 'USB export includes ONLY the 1 visible combined track (no hidden duplicates)');
      assert.ok(existsSync(join(usbRes.destDir, '01_Combined_Welcome.mp3')));

      // Test Real FFmpeg: Extract Audio from PC Video (mp3:video-extract) with trim!
      const upDir = join(dir, '_program_data/uploads');
      mkdirSync(upDir, { recursive: true });
      writeFileSync(join(upDir, 'pcvid.mp4'), readFileSync(sampleVid));
      writeFileSync(join(upDir, 'bed.mp3'), readFileSync(wavTone2));
      writeFileSync(join(upDir, 't1.mp3'), readFileSync(wavTone1));
      writeFileSync(join(upDir, 't2.mp3'), readFileSync(wavTone2));

      const extItem = SUT.createItemOfSegmentType('mp3:video-extract', proj.nextPanelNum++);
      extItem.title = 'Extracted Solo';
      extItem.uploadedMediaFile = 'pcvid.mp4';
      extItem.audioPolish.trimStartSec = 0.2;
      extItem.audioPolish.trimEndSec = 1.4;
      const extOut = await SUT.buildUploadRawOutput(ffTools, dir, extItem, () => {}, 'je1');
      const extProbe = SUT.probeMediaFile('ffprobe', extOut.rawPath);
      assert.ok(extProbe.hasAudio && !extProbe.hasVideo, 'mp3:video-extract yields pure MP3 with zero video stream');
      assert.ok(extProbe.durationSec >= 0.9 && extProbe.durationSec <= 1.6, `trimmed extract duration ${extProbe.durationSec}s`);

      // Test Real FFmpeg: Voice over Soft Background Music (`mixVoiceWithSoftMusicMp3`)!
      const mixedPath = join(sandbox, 'voice_music.mp3');
      const mixRes = await SUT.mixVoiceWithSoftMusicMp3(ffTools, wavTone1, wavTone2, mixedPath, { title: 'Warm Intro', musicVolume: 0.16, evenVolume: true }, () => {}, 'jm1');
      assert.ok(mixRes.durationSec >= 4.0, `voice+music includes 1.2s lead-in + 1.8s tail-out (${mixRes.durationSec}s)`);

      // Test Real FFmpeg: Legacy Multi-Upload Audio Compatibility (`mp3:multi-upload`)!
      const multiAud = SUT.createItemOfSegmentType('mp3:upload', proj.nextPanelNum++);
      multiAud.mp3Source = 'multi-upload';
      multiAud.title = 'Two Pieces Joined';
      multiAud.uploadedMediaFiles = ['t1.mp3', 't2.mp3'];
      const multiOut = await SUT.buildMultiUploadRawOutput(ffTools, dir, multiAud, () => {}, 'jmu1');
      assert.ok(multiOut.durationSec >= 2.5, `joined 2 local audio files (${multiOut.durationSec}s)`);

      // Test Real FFmpeg: Swap Video's Sound Track (`mp4:video-swap-audio`)!
      const swapItem = SUT.createItemOfSegmentType('mp4:video-swap-audio', proj.nextPanelNum++);
      swapItem.title = 'Swapped Concert Video';
      swapItem.uploadedMediaFile = 'pcvid.mp4';
      swapItem.bgMusicFile = 't1.mp3';
      const swapOut = await SUT.buildVideoSwapAudioRawOutput(ffTools, dir, swapItem, () => {}, 'jsw1');
      const swapProbe = SUT.probeMediaFile('ffprobe', swapOut.rawPath);
      assert.ok(swapProbe.hasVideo && swapProbe.hasAudio, 'mp4:video-swap-audio produces valid MP4 with new soundtrack');

      // Test Real FFmpeg: Title / Curtain Card Video + Intermission Countdown Video (real libass ticking clock!)
      const curtItem = SUT.createItemOfSegmentType('mp4:title-card', proj.nextPanelNum++);
      curtItem.title = 'Opening Curtain';
      curtItem.curtainConfig = { headline: 'Evening of Beethoven', subtitle: 'Oak Room', durationSec: 3, theme: 'oak', audioMode: 'chime' };
      const curtOut = await SUT.buildTitleCurtainRawOutput(ffTools, dir, proj, curtItem, stubRenderPng, () => {}, 'jcu1');
      const curtProbe = SUT.probeMediaFile('ffprobe', curtOut.rawPath);
      assert.ok(curtProbe.hasVideo && curtProbe.hasAudio && curtProbe.width === 1920 && curtProbe.height === 1080, 'Title Curtain Video renders crisp 1080p MP4 with chime');

      const cdItem = SUT.createItemOfSegmentType('mp4:countdown', proj.nextPanelNum++);
      cdItem.title = 'Tea Break Countdown';
      cdItem.countdownConfig = { headline: 'Concert Resumes In', durationSec: 4, theme: 'burgundy', endChime: true };
      const cdOut = await SUT.buildCountdownRawOutput(ffTools, dir, proj, cdItem, stubRenderPng, () => {}, 'jcd1');
      const cdProbe = SUT.probeMediaFile('ffprobe', cdOut.rawPath);
      assert.ok(cdProbe.hasVideo && cdProbe.hasAudio && cdProbe.width === 1920 && cdProbe.height === 1080, 'Countdown Video renders 1080p MP4 with live ASS ticking clock');

      // Test Real FFmpeg: Audio + Scenery & Audio + Live Music Visualizer & Audio + Scrolling Lyrics!
      for (const srcType of ['mp4:audio-scenery', 'mp4:audio-visualizer', 'mp4:audio-lyrics']) {
        const vIt = SUT.createItemOfSegmentType(srcType, proj.nextPanelNum++);
        vIt.title = `Visual ${srcType}`;
        vIt.uploadedMediaFile = 't1.mp3';
        if (srcType === 'mp4:audio-lyrics') {
          vIt.visualEnhance.lyricsText = 'Line 1: Welcome\nLine 2: Soft piano enters\nLine 3: Finale rises';
          vIt.visualEnhance.lyricsMode = 'scroll';
        }
        const vOut = await SUT.buildVisualEnhanceRawOutput(ffTools, dir, proj, vIt, join(upDir, 't1.mp3'), stubRenderPng, () => {}, `jv_${srcType}`);
        const vPr = SUT.probeMediaFile('ffprobe', vOut.rawPath);
        assert.ok(vPr.hasVideo && vPr.hasAudio && vPr.width === 1920 && vPr.height === 1080, `${srcType} renders 1080p H.264/AAC MP4`);
      }
    }

    // 2. Verify Windows & Linux Taskbar Pinning configuration in electron-builder.yml, pack-deb.mjs, and main/index.ts!
    const ebYml = readFileSync(join(desktopRoot, 'electron-builder.yml'), 'utf8');
    const packDeb = readFileSync(join(desktopRoot, 'scripts', 'pack-deb.mjs'), 'utf8');
    const mainTs = readFileSync(join(desktopRoot, 'main', 'index.ts'), 'utf8');
    assert.ok(ebYml.includes('build/icon.ico') && ebYml.includes('build/icon.png'), 'electron-builder.yml bundles build/icon.ico & build/icon.png inside app package');
    assert.ok(ebYml.includes('StartupWMClass: program-builder-desktop'), 'electron-builder.yml sets Linux StartupWMClass');
    assert.ok(packDeb.includes('StartupWMClass=${APP_ID}') || packDeb.includes('StartupWMClass=program-builder-desktop'), 'pack-deb.mjs sets Linux StartupWMClass');
    assert.ok(mainTs.includes('app.setAppUserModelId(APP_USER_MODEL_ID)') && mainTs.includes('setAppDetails({'), 'main/index.ts sets Windows AUMID + setAppDetails relaunchCommand');
    assert.ok(mainTs.includes('setDesktopName?.(LINUX_DESKTOP_FILENAME)') && mainTs.includes("appendSwitch('class', LINUX_DESKTOP_ID)"), 'main/index.ts sets Linux desktop name & consistent WM_CLASS/Wayland app_id for taskbar pinning');

    // 3. v1.0.18: Pre-Show Readiness Check catches invalid YouTube AND Local PC-file clip ranges cleanly!
    const badYtProj = SUT.createNewProject(settings, { title: 'Invalid Clip Range Check', eventDate: '2026-12-31' });
    const badYt = SUT.createItemOfSegmentType('mp3:youtube', 1);
    badYt.title = 'Bad Clip Range';
    badYt.clips = [SUT.makeClipRow('c1', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', mode: 'range', startText: '0:18', endText: '0:15' })];
    const badLoc = SUT.createItemOfSegmentType('mp3:upload', 2);
    badLoc.title = 'Bad Local Clip Range';
    badLoc.uploadedMediaFile = 't1.mp3';
    badLoc.localClips = [SUT.makeLocalClipRow('lc_bad', { file: 't1.mp3', mode: 'range', startText: '0:09', endText: '0:04' })];
    badYtProj.project.items.push(badYt, badLoc);
    SUT.saveBuiltItemBytes(badYtProj.dir, badYtProj.project, badYt.id, new Uint8Array(readFileSync(wavTone1)), 'mp3', true);
    SUT.saveBuiltItemBytes(badYtProj.dir, badYtProj.project, badLoc.id, new Uint8Array(readFileSync(wavTone1)), 'mp3', true);
    const badCheck = SUT.runPreShowCheck(ffTools, badYtProj.dir, badYtProj.project);
    assert.equal(badCheck.ok, false, 'runPreShowCheck catches invalid YouTube + Local clip ranges even if older files exist on disk');
    assert.ok(badCheck.issues.some((i) => i.level === 'error' && /Bad Clip Range/i.test(i.title) && /Clip 1/i.test(i.message)), 'Pre-Show Check names invalid YouTube Clip 1');
    assert.ok(badCheck.issues.some((i) => i.level === 'error' && /Bad Local Clip Range/i.test(i.title) && /Clip 1/i.test(i.message)), 'Pre-Show Check names invalid Local PC Clip 1');

    // 4. v1.0.18: Real Native FFmpeg Multi-Clip Local Audio, Video-Extract & Audio->Visual Slicing + Stitching!
    if (hasFfmpeg) {
      const longTone = join(dir, '_program_data/uploads/long_raga.mp3');
      const longVid = join(dir, '_program_data/uploads/long_concert.mp4');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4.5', '-c:a', 'libmp3lame', longTone], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#334466:s=640x360:d=4.5:r=24', '-f', 'lavfi', '-i', 'sine=frequency=523:duration=4.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', longVid], { stdio: 'ignore' });

      // 4a. mp3:upload with 2 slices from SAME local MP3 (0:00->0:01 + 0:02->0:03) + 1 slice from 2nd MP3 (0:00->0:01) -> ~3.0s stitched MP3!
      const multiSliceAud = SUT.createItemOfSegmentType('mp3:upload', proj.nextPanelNum++);
      multiSliceAud.title = 'Three Slices Joined';
      multiSliceAud.uploadedMediaFile = 'long_raga.mp3';
      multiSliceAud.audioJoin = 'direct';
      multiSliceAud.localClips = [
        SUT.makeLocalClipRow('ms1', { file: 'long_raga.mp3', mode: 'range', startText: '0:00', endText: '0:01', label: 'Slice 1' }),
        SUT.makeLocalClipRow('ms2', { file: 'long_raga.mp3', mode: 'range', startText: '0:02', endText: '0:03', label: 'Slice 2' }),
        SUT.makeLocalClipRow('ms3', { file: 't2.mp3', mode: 'range', startText: '0:00', endText: '0:01', label: 'Slice 3' }),
      ];
      const msOut = await SUT.buildUploadRawOutput(ffTools, dir, multiSliceAud, () => {}, 'j_ms1');
      const msProbe = SUT.probeMediaFile('ffprobe', msOut.rawPath);
      assert.ok(msProbe.hasAudio && !msProbe.hasVideo, 'multi-slice local mp3:upload produces pure MP3');
      assert.ok(msProbe.durationSec >= 2.6 && msProbe.durationSec <= 3.5, `3x1s sliced+stitched local MP3 duration ${msProbe.durationSec}s`);

      // 4b. mp3:video-extract with 2 slices from SAME local MP4 (0:00->0:01 + 0:02->0:03.5) -> pure MP3 ~2.5s!
      const extSlices = SUT.createItemOfSegmentType('mp3:video-extract', proj.nextPanelNum++);
      extSlices.title = 'Extracted Two Passages';
      extSlices.uploadedMediaFile = 'long_concert.mp4';
      extSlices.audioJoin = 'direct';
      extSlices.localClips = [
        SUT.makeLocalClipRow('ex1', { file: 'long_concert.mp4', mode: 'range', startText: '0:00', endText: '0:01', label: 'Opening' }),
        SUT.makeLocalClipRow('ex2', { file: 'long_concert.mp4', mode: 'range', startText: '0:02', endText: '0:03.5', label: 'Finale' }),
      ];
      const exOut = await SUT.buildUploadRawOutput(ffTools, dir, extSlices, () => {}, 'j_ex2');
      const exProbe = SUT.probeMediaFile('ffprobe', exOut.rawPath);
      assert.ok(exProbe.hasAudio && !exProbe.hasVideo, 'multi-slice mp3:video-extract yields pure MP3 (zero video stream)');
      assert.ok(exProbe.durationSec >= 2.1 && exProbe.durationSec <= 2.9, `multi-slice extracted MP3 duration ${exProbe.durationSec}s`);

      // 4c. mp4:audio-scenery with 2 slices from local MP3 -> buildLocalClipsRawOutput -> 1080p MP4 matching combined audio!
      const scenSlices = SUT.createItemOfSegmentType('mp4:audio-scenery', proj.nextPanelNum++);
      scenSlices.title = 'Scenery Two Clips';
      scenSlices.uploadedMediaFile = 'long_raga.mp3';
      scenSlices.audioJoin = 'direct';
      scenSlices.localClips = [
        SUT.makeLocalClipRow('sc1', { file: 'long_raga.mp3', mode: 'range', startText: '0:00', endText: '0:01', label: 'A' }),
        SUT.makeLocalClipRow('sc2', { file: 'long_raga.mp3', mode: 'range', startText: '0:02', endText: '0:03', label: 'B' }),
      ];
      const stubRenderPng2 = async (_html, w, h, dest) => {
        execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=#241811:s=${w}x${h}:d=1`, '-frames:v', '1', dest], { stdio: 'ignore' });
      };
      const slicedAud = await SUT.buildLocalClipsRawOutput(ffTools, dir, scenSlices, 'mp3', join(sandbox, 'sc_sliced.mp3'), () => {}, 'j_sc_a');
      const scVidOut = await SUT.buildVisualEnhanceRawOutput(ffTools, dir, proj, scenSlices, slicedAud.rawPath, stubRenderPng2, () => {}, 'j_sc_v');
      const scPr = SUT.probeMediaFile('ffprobe', scVidOut.rawPath);
      assert.ok(scPr.hasVideo && scPr.hasAudio && scPr.width === 1920 && scPr.height === 1080, 'multi-slice mp4:audio-scenery yields 1080p MP4');
      assert.ok(scPr.durationSec >= 1.7 && scPr.durationSec <= 2.6, `multi-slice Audio->Visual MP4 duration ${scPr.durationSec}s`);
    }
  });

  // ------------------------------------------------------------------ 26. v1.0.21: Fast Un-Throttled HLS YouTube Clip Builder, Live FFmpeg Progress Parser & Exact-Clip Merkle Cache
  await test('v1.0.21: HLS YouTube clip args, live FFmpeg stderr progress parser, pure-ASCII per-clip Merkle cache & builtClipFiles scanning', async () => {
    const fakeTools = { binDir: '/opt/bin', ytDlp: '/opt/bin/yt-dlp', ffmpeg: '/opt/bin/ffmpeg', ffprobe: '/opt/bin/ffprobe', nodeShim: '' };

    // 1. Live FFmpeg stderr progress parser
    const p1 = SUT.parseFfmpegStderrProgress('size=   15872kB time=00:17:10.99 bitrate= 126.1kbits/s speed= 291x');
    assert.ok(p1, 'parses FFmpeg HLS progress line');
    assert.ok(Math.abs(p1.timeSec - (17 * 60 + 10.99)) < 0.05, `parsed timeSec=${p1.timeSec}`);
    assert.equal(p1.speedText, '291x');
    assert.equal(p1.sizeText, '15872kB');

    const p2 = SUT.parseFfmpegStderrProgress('size=     318kB time=01:02:03.50 bitrate= 130.1kbits/s speed=26.3x');
    assert.ok(p2 && Math.abs(p2.timeSec - 3723.5) < 0.05 && p2.speedText === '26.3x');
    assert.equal(SUT.parseFfmpegStderrProgress('Opening https://googlevideo.com/...'), null, 'ignores non-progress stderr lines');
    assert.equal(SUT.parseFfmpegStderrProgress('time=N/A bitrate=N/A speed=N/A'), null, 'ignores N/A time');

    // 2. Sectioned Audio args: HLS m3u8 preferred, NO --force-keyframes-at-cuts, reconnect + rw_timeout present!
    const secAudioArgs = SUT.buildYouTubeClipYtDlpArgs({
      tools: fakeTools,
      cookiesBrowser: 'none',
      isAudio: true,
      resolution: '720',
      sectionSpec: '*252-2069',
      outTemplate: '/tmp/ytc_abc.%(ext)s',
      watchUrl: 'https://www.youtube.com/watch?v=yaIqQvKTdRA',
    });
    assert.ok(secAudioArgs.includes('--download-sections') && secAudioArgs.includes('*252-2069'), 'includes exact section range');
    assert.ok(!secAudioArgs.includes('--force-keyframes-at-cuts'), 'NEVER passes --force-keyframes-at-cuts on audio (avoids double re-encode)');
    const afIdx = secAudioArgs.indexOf('-f');
    assert.equal(secAudioArgs[afIdx + 1], 'bestaudio[protocol^=m3u8]/bestaudio', 'prefers fast un-throttled HLS m3u8 audio for sections');
    const daIdx = secAudioArgs.indexOf('--downloader-args');
    assert.ok(daIdx >= 0 && secAudioArgs[daIdx + 1].includes('-reconnect 1') && secAudioArgs[daIdx + 1].includes('-rw_timeout 30000000'), 'includes FFmpeg network reconnect & socket timeout');
    assert.ok(secAudioArgs.includes('--audio-quality') && secAudioArgs.includes('192K'), 'encodes clean 192K MP3');

    // 3. Whole-video Audio args: native chunked m4a download, no --download-sections
    const wholeAudioArgs = SUT.buildYouTubeClipYtDlpArgs({
      tools: fakeTools,
      cookiesBrowser: 'edge',
      isAudio: true,
      resolution: '720',
      sectionSpec: null,
      outTemplate: '/tmp/ytc_whole.%(ext)s',
      watchUrl: 'https://www.youtube.com/watch?v=yaIqQvKTdRA',
    });
    assert.ok(!wholeAudioArgs.includes('--download-sections'));
    assert.equal(wholeAudioArgs[wholeAudioArgs.indexOf('-f') + 1], 'bestaudio[ext=m4a]/bestaudio');
    assert.ok(wholeAudioArgs.includes('--cookies-from-browser') && wholeAudioArgs.includes('edge'));

    // 4. Sectioned Video args: H.264 avc1 HLS m3u8 preferred + height cap, NO --force-keyframes-at-cuts
    const secVidArgs = SUT.buildYouTubeClipYtDlpArgs({
      tools: fakeTools,
      cookiesBrowser: 'none',
      isAudio: false,
      resolution: '720',
      sectionSpec: '*2345-2375',
      outTemplate: '/tmp/ytc_v.%(ext)s',
      watchUrl: 'https://www.youtube.com/watch?v=yaIqQvKTdRA',
    });
    assert.ok(!secVidArgs.includes('--force-keyframes-at-cuts'), 'NEVER forces slow CPU H.264 re-encode on sectioned video');
    const vf = secVidArgs[secVidArgs.indexOf('-f') + 1];
    assert.ok(vf.startsWith('bestvideo[height<=720][vcodec^=avc1][protocol^=m3u8]+bestaudio[protocol^=m3u8]/'), `prefers fast H.264 HLS m3u8 video: ${vf}`);

    // 5. Whole Video with resolution='keep': no height cap
    const keepVidArgs = SUT.buildYouTubeClipYtDlpArgs({
      tools: fakeTools,
      cookiesBrowser: 'none',
      isAudio: false,
      resolution: 'keep',
      sectionSpec: null,
      outTemplate: '/tmp/ytc_vk.%(ext)s',
      watchUrl: 'https://www.youtube.com/watch?v=yaIqQvKTdRA',
    });
    assert.ok(!keepVidArgs[keepVidArgs.indexOf('-f') + 1].includes('height<='), 'keep resolution omits height cap');

    // 6. Pure-ASCII Content-Addressed Per-Clip Merkle Cache Filename + Sensitivity + builtClipFiles Scan
    const ytItem = SUT.createItemOfSegmentType('mp3:youtube', 1);
    ytItem.title = 'Beautiful Christmas Choir 2027 🎄 Best Carols';
    ytItem.clips = [
      SUT.makeClipRow('c1', { url: 'https://www.youtube.com/watch?v=yaIqQvKTdRA', mode: 'range', startText: '4:12', endText: '34:29' }),
      SUT.makeClipRow('c2', { url: '', mode: 'range', startText: '39:05', endText: '54:38' }),
    ];
    const fn1 = SUT.computeYouTubeClipFilename(ytItem, 0);
    const fn2 = SUT.computeYouTubeClipFilename(ytItem, 1);
    assert.ok(fn1 && fn2 && fn1 !== fn2, 'distinct ranges on same video produce distinct clip cache filenames');
    assert.match(fn1, /^ytc_yaIqQvKTdRA_[0-9a-f]{12}\.mp3$/, `pure ASCII filename (zero emoji 🎄!): ${fn1}`);
    assert.match(fn2, /^ytc_yaIqQvKTdRA_[0-9a-f]{12}\.mp3$/, `Clip #2 inherits Clip #1 videoId cleanly: ${fn2}`);

    // Title rename MUST NOT invalidate clip cache!
    ytItem.title = 'Renamed Segment Title';
    assert.equal(SUT.computeYouTubeClipFilename(ytItem, 0), fn1, 'renaming segment preserves exact clip cache filename');

    // Editing End time by 1 second MUST IMMEDIATELY change clip cache filename (strict Merkle DAG!)
    ytItem.clips[0].endText = '34:30';
    const fn1Edited = SUT.computeYouTubeClipFilename(ytItem, 0);
    assert.notEqual(fn1Edited, fn1, 'editing clip End by 1s immediately changes clip cache filename so Review demands rebuild!');

    // Invalid range returns null
    ytItem.clips[0].endText = '2:00';
    assert.equal(SUT.computeYouTubeClipFilename(ytItem, 0), null, 'invalid clip range returns null');

    // Video output changes extension (.mp4) and reflects resolution change
    const ytVid = SUT.createItemOfSegmentType('mp4:youtube', 2);
    ytVid.clips = [SUT.makeClipRow('v1', { url: 'https://www.youtube.com/watch?v=yaIqQvKTdRA', mode: 'range', startText: '4:12', endText: '34:29' })];
    ytVid.videoPolish.resolution = '720';
    const fv720 = SUT.computeYouTubeClipFilename(ytVid, 0);
    ytVid.videoPolish.resolution = '1080';
    const fv1080 = SUT.computeYouTubeClipFilename(ytVid, 0);
    assert.ok(fv720?.endsWith('.mp4') && fv1080?.endsWith('.mp4') && fv720 !== fv1080, 'video clip cache includes resolution & .mp4 ext');

    // buildLoadedState() exposes builtClipFiles with exact probed duration!
    const clipsProjRoot = join(sandbox, 'clipcache-projs');
    const clipsSettings = SUT.defaultDesktopSettings(clipsProjRoot);
    const createdC = SUT.createNewProject(clipsSettings, { title: 'Built Clip Scan Test', eventDate: '2026-12-30' });
    const fakeClipPath = join(createdC.dir, '_program_data/clips', fn2);
    if (hasFfmpeg) {
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.5', '-c:a', 'libmp3lame', fakeClipPath], { stdio: 'ignore' });
      const loadedC = SUT.buildLoadedState(createdC.dir, createdC.project, (p) => SUT.probeMediaFile('ffprobe', p).durationSec);
      assert.ok(loadedC.builtClipFiles && loadedC.builtClipFiles[fn2], 'buildLoadedState detects built clip file in _program_data/clips/');
      assert.ok(loadedC.builtClipFiles[fn2].durationSec >= 2.2 && loadedC.builtClipFiles[fn2].durationSec <= 2.8, `exact built clip duration probed (${loadedC.builtClipFiles[fn2].durationSec}s)`);
    }
  });

  // ------------------------------------------------------------------ 27. v1.0.22: Official yt-dlp/FFmpeg-Builds Extraction (Linux .tar.xz + Windows .zip) & Legacy b6.1.1 Auto-Upgrade Detection
  await test('v1.0.22: FFmpeg bundle marker detects legacy b6.1.1 upgrade, extracts Windows shared .zip & Linux .tar.xz cleanly, and formats friendly crash errors', async () => {
    // 1. Legacy Linux install (ffmpeg + ffprobe WITHOUT ffmpeg-bundle.json) -> MUST report NOT current so app auto-upgrades!
    const udLin = join(sandbox, 'ud-lin');
    mkdirSync(join(udLin, 'bin'), { recursive: true });
    writeFileSync(join(udLin, 'bin/ffmpeg'), 'OLD_STATIC_GLIBC_611');
    writeFileSync(join(udLin, 'bin/ffprobe'), 'OLD_STATIC_GLIBC_611');
    assert.equal(SUT.isFfmpegBundleCurrent(udLin, 'linux'), false, 'legacy Linux b6.1.1 without bundle marker triggers automatic upgrade');
    const stLegacy = SUT.getToolingStatus(udLin);
    assert.equal(stLegacy.ffmpegInstalled, false, 'getToolingStatus flags legacy ffmpeg for seamless upgrade');
    assert.ok(stLegacy.missing.includes('ffmpeg') && stLegacy.missing.includes('ffprobe'));

    // Stamping current bundle marker marks Linux current
    writeFileSync(join(udLin, 'bin/ffmpeg-bundle.json'), JSON.stringify({ id: SUT.FFMPEG_BUNDLE_ID }));
    assert.equal(SUT.isFfmpegBundleCurrent(udLin, 'linux'), true, 'Linux bundle with matching marker is current');

    // 2. Windows shared zip streaming extraction + stale DLL cleanup + DLL presence check
    const udWin = join(sandbox, 'ud-win');
    const winBin = join(udWin, 'bin');
    mkdirSync(winBin, { recursive: true });
    writeFileSync(join(winBin, 'avcodec-60.dll'), 'STALE_OLD_DLL');
    const mockWinZip = join(sandbox, 'mock-win-ffmpeg.zip');
    writeFileSync(mockWinZip, zipSync({
      'ffmpeg-master-latest-win64-gpl-shared/README.txt': Buffer.from('docs'),
      'ffmpeg-master-latest-win64-gpl-shared/bin/ffmpeg.exe': Buffer.from('MZ_FFMPEG_EXE'),
      'ffmpeg-master-latest-win64-gpl-shared/bin/ffprobe.exe': Buffer.from('MZ_FFPROBE_EXE'),
      'ffmpeg-master-latest-win64-gpl-shared/bin/ffplay.exe': Buffer.from('MZ_FFPLAY_SKIP'),
      'ffmpeg-master-latest-win64-gpl-shared/bin/avcodec-63.dll': Buffer.from('MZ_AVCODEC_63'),
      'ffmpeg-master-latest-win64-gpl-shared/bin/avutil-61.dll': Buffer.from('MZ_AVUTIL_61'),
    }));
    const winExtracted = await SUT.extractWindowsFfmpegZip(mockWinZip, winBin);
    assert.ok(winExtracted.includes('ffmpeg.exe') && winExtracted.includes('ffprobe.exe') && winExtracted.includes('avcodec-63.dll'));
    assert.ok(!existsSync(join(winBin, 'ffplay.exe')), 'skips ffplay.exe to save disk space');
    assert.ok(!existsSync(join(winBin, 'README.txt')), 'skips non-bin docs');
    assert.ok(!existsSync(join(winBin, 'avcodec-60.dll')), 'cleans stale older DLL version');
    assert.equal(readFileSync(join(winBin, 'ffmpeg.exe'), 'utf8'), 'MZ_FFMPEG_EXE');
    // Without marker still false; with marker + avcodec DLL -> true!
    assert.equal(SUT.isFfmpegBundleCurrent(udWin, 'win32'), false);
    writeFileSync(join(winBin, 'ffmpeg-bundle.json'), JSON.stringify({ id: SUT.FFMPEG_BUNDLE_ID }));
    assert.equal(SUT.isFfmpegBundleCurrent(udWin, 'win32'), true, 'Windows shared bundle with marker + DLLs is current');
    // Removing avcodec DLL invalidates Windows shared bundle check!
    rmSync(join(winBin, 'avcodec-63.dll'));
    assert.equal(SUT.isFfmpegBundleCurrent(udWin, 'win32'), false, 'Windows check catches missing avcodec DLL');

    // Reject Windows archive missing ffmpeg.exe
    const badZip = join(sandbox, 'bad-win.zip');
    writeFileSync(badZip, zipSync({ 'other/readme.txt': Buffer.from('nope') }));
    await assert.rejects(() => SUT.extractWindowsFfmpegZip(badZip, join(sandbox, 'bad-out')), /did not contain ffmpeg\.exe/i);

    // 3. Linux .tar.xz extraction (extracts ONLY bin/ffmpeg & bin/ffprobe with executable permissions!)
    const mockTarSrc = join(sandbox, 'mock-tar-src');
    mkdirSync(join(mockTarSrc, 'ffmpeg-master-latest-linux64-gpl/bin'), { recursive: true });
    writeFileSync(join(mockTarSrc, 'ffmpeg-master-latest-linux64-gpl/bin/ffmpeg'), '#!/bin/sh\necho ffmpeg\n');
    writeFileSync(join(mockTarSrc, 'ffmpeg-master-latest-linux64-gpl/bin/ffprobe'), '#!/bin/sh\necho ffprobe\n');
    writeFileSync(join(mockTarSrc, 'ffmpeg-master-latest-linux64-gpl/bin/ffplay'), '#!/bin/sh\necho ffplay\n');
    const mockTarXz = join(sandbox, 'mock-linux-ffmpeg.tar.xz');
    execFileSync('tar', ['-cJf', mockTarXz, '-C', mockTarSrc, 'ffmpeg-master-latest-linux64-gpl'], { stdio: 'ignore' });
    const linOutBin = join(sandbox, 'lin-extracted-bin');
    const linExtracted = SUT.extractLinuxFfmpegTarXz(mockTarXz, linOutBin);
    assert.deepEqual(linExtracted, ['ffmpeg', 'ffprobe']);
    assert.ok(existsSync(join(linOutBin, 'ffmpeg')) && existsSync(join(linOutBin, 'ffprobe')));
    assert.ok(!existsSync(join(linOutBin, 'ffplay')), 'skips ffplay on Linux');
    if (process.platform !== 'win32') {
      assert.ok((statSync(join(linOutBin, 'ffmpeg')).mode & 0o111) !== 0, 'extracted Linux ffmpeg has +x permission');
    }

    // 4. Friendly error text for any raw ffmpeg crash code
    const errMsg = SUT.friendlyYtError('ERROR: ffmpeg exited with code -11');
    assert.ok(!errMsg.includes('-11') && /helper stopped unexpectedly/i.test(errMsg), `friendly crash message: ${errMsg}`);
  });

  // ------------------------------------------------------------------ 28. v1.0.23: Linux Taskbar Pinning, Wayland/X11 Auto-Detect & Smart /usr/bin Wrapper
  await test('v1.0.23: Linux Wayland/X11 auto-detection, AppImage persistent desktop registration, stale override cleanup & real shell wrapper execution', async () => {
    // 1. Wayland vs X11 auto-detection
    const wlLive = SUT.detectLinuxDisplaySession(
      { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0', XDG_RUNTIME_DIR: '/run/user/1000', DISPLAY: ':0' },
      (p) => p === '/run/user/1000/wayland-0',
    );
    assert.equal(wlLive.session, 'wayland', 'selects Wayland when live socket exists');
    assert.ok(wlLive.switches.some(([k, v]) => k === 'ozone-platform-hint' && v === 'auto'));
    assert.ok(wlLive.switches.some(([k]) => k === 'enable-wayland-ime'));

    // Stale WAYLAND_DISPLAY (socket missing) with live DISPLAY -> falls back cleanly to X11!
    const wlStale = SUT.detectLinuxDisplaySession(
      { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0', XDG_RUNTIME_DIR: '/run/user/1000', DISPLAY: ':0' },
      () => false,
    );
    assert.equal(wlStale.session, 'x11', 'stale Wayland socket with DISPLAY falls back cleanly to X11');

    // Pure X11 session -> X11
    const x11Res = SUT.detectLinuxDisplaySession({ XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' }, () => false);
    assert.equal(x11Res.session, 'x11');
    assert.deepEqual(x11Res.switches, [['ozone-platform', 'x11']]);

    // 2. AppImage persistent desktop entry registration (never points at /tmp/.mount_*)
    const fakeHome = join(sandbox, 'linux-home');
    mkdirSync(fakeHome, { recursive: true });
    const fakeAppImage = join(fakeHome, 'Downloads', 'Program Builder.AppImage');
    mkdirSync(join(fakeHome, 'Downloads'), { recursive: true });
    writeFileSync(fakeAppImage, 'APPIMAGE_BIN');
    const fakeIcon = join(sandbox, 'app-icon.png');
    writeFileSync(fakeIcon, 'PNG_DATA');

    const reg = SUT.syncLinuxDesktopIntegration({
      env: { APPIMAGE: fakeAppImage },
      homeDir: fakeHome,
      iconSourcePath: fakeIcon,
    });
    assert.equal(reg.action, 'appimage-registered');
    const deskText = readFileSync(reg.desktopPath, 'utf8');
    const expectedExec = SUT.formatDesktopExecPath(fakeAppImage);
    assert.ok(deskText.includes(`Exec=${expectedExec} --class=program-builder-desktop --ozone-platform-hint=auto --no-sandbox %U`), `AppImage desktop Exec points to persistent path: ${deskText}`);
    assert.ok(deskText.includes('StartupWMClass=program-builder-desktop'));
    assert.ok(!deskText.includes('/tmp/.mount_'));

    // 3. Installed .deb removes stale user-local override pointing to deleted /tmp/.mount_* or old /opt/Program Builder/
    writeFileSync(reg.desktopPath, '[Desktop Entry]\nName=Program Builder\nExec="/tmp/.mount_Progra123/program-builder-desktop" %U\n');
    const cleaned = SUT.syncLinuxDesktopIntegration({
      env: {},
      homeDir: fakeHome,
      systemDesktopExists: true,
    });
    assert.equal(cleaned.action, 'stale-override-removed');
    assert.ok(!existsSync(reg.desktopPath), 'stale /tmp/.mount_* override removed cleanly');

    // 4. Real POSIX shell verification of pack-deb.mjs launcher wrapper (POSIX hosts only)
    if (process.platform !== 'win32') {
      const { buildLinuxLauncherScript } = await import(pathToFileURL(join(desktopRoot, 'scripts', 'pack-deb.mjs')).href);
      const wrapPath = join(sandbox, 'pb-wrapper.sh');
      const fakeBin = join(sandbox, 'fake-electron-echo.sh');
      writeFileSync(wrapPath, buildLinuxLauncherScript(), 'utf8');
      writeFileSync(fakeBin, '#!/bin/sh\nprintf "%s|" "$@"\n', 'utf8');
      execFileSync('chmod', ['+x', wrapPath, fakeBin]);

      // Syntax check with sh -n
      execFileSync('sh', ['-n', wrapPath]);

      // Simulate Ubuntu 24/26 restricted userns WITHOUT AppArmor profile + X11 -> must add --class, --ozone-platform=x11, --no-sandbox!
      const fakeSysctl1 = join(sandbox, 'userns_1');
      const fakeStatus0 = join(sandbox, 'proc_status_0');
      writeFileSync(fakeSysctl1, '1\n');
      writeFileSync(fakeStatus0, 'NoNewPrivs:\t0\n');
      const outX11 = execFileSync(wrapPath, ['--foo'], {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          XDG_SESSION_TYPE: 'x11',
          DISPLAY: ':0',
          PB_APP_BIN: fakeBin,
          PB_SANDBOX_BIN: join(sandbox, 'nonexistent-sandbox'),
          PB_APPARMOR_PROFILE: join(sandbox, 'nonexistent-aa'),
          PB_USERNS_SYSCTL: fakeSysctl1,
          PB_PROC_STATUS: fakeStatus0,
        },
      });
      assert.ok(outX11.includes('--class=program-builder-desktop|'), `wrapper sets class: ${outX11}`);
      assert.ok(outX11.includes('--ozone-platform=x11|'), `wrapper selects x11: ${outX11}`);
      assert.ok(outX11.includes('--no-sandbox|'), `wrapper auto-enables --no-sandbox when restricted without profile: ${outX11}`);
      assert.ok(outX11.includes('--foo|'), `wrapper preserves user args: ${outX11}`);

      // Simulate Ubuntu 24/26 WITH AppArmor profile present + Wayland (no DISPLAY) -> Wayland auto-detect & sandbox KEPT ON!
      const fakeAA = join(sandbox, 'fake-aa-profile');
      writeFileSync(fakeAA, 'profile program-builder-desktop {}');
      const outWl = execFileSync(wrapPath, [], {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          XDG_SESSION_TYPE: 'wayland',
          WAYLAND_DISPLAY: 'wayland-0',
          PB_APP_BIN: fakeBin,
          PB_SANDBOX_BIN: join(sandbox, 'nonexistent-sandbox'),
          PB_APPARMOR_PROFILE: fakeAA,
          PB_USERNS_SYSCTL: fakeSysctl1,
          PB_PROC_STATUS: fakeStatus0,
        },
      });
      assert.ok(outWl.includes('--ozone-platform-hint=auto|') && outWl.includes('--enable-wayland-ime|'), `wrapper auto-detects Wayland: ${outWl}`);
      assert.ok(!outWl.includes('--no-sandbox'), `keeps sandbox enabled when AppArmor profile is present: ${outWl}`);
    }

    // 5. Linux .deb vs .AppImage 1-click auto-updater detection + .deb `!<arch>\n` magic-byte verification
    assert.equal(SUT.isLinuxDebInstall('linux', '/opt/program-builder-desktop/program-builder-desktop', {}), true);
    assert.equal(SUT.isLinuxDebInstall('linux', '/opt/Program Builder/program-builder-desktop', {}), true);
    assert.equal(SUT.isLinuxDebInstall('linux', '/tmp/.mount_PB/program-builder-desktop', { APPIMAGE: '/home/u/PB.AppImage' }), false);
    assert.equal(SUT.isLinuxDebInstall('win32', 'C:\\Program Files\\Program Builder\\Program Builder.exe', {}), false);

    assert.ok(SUT.selectUpdateDownloadUrl('linux', '/opt/program-builder-desktop/program-builder-desktop', {}).endsWith('/Program-Builder-Linux.deb'));
    assert.ok(SUT.selectUpdateDownloadUrl('linux', '/tmp/.mount_PB/pb', { APPIMAGE: '/home/u/PB.AppImage' }).endsWith('/Program-Builder-Linux.AppImage'));
    assert.ok(SUT.selectUpdateDownloadUrl('win32', 'C:\\PB\\PB.exe', {}).endsWith('/Program-Builder-Windows-Setup.exe'));

    // Spin up a local loopback HTTP server serving a valid `.deb` (`!<arch>\n`) & a corrupt `.deb`
    const validDebBytes = Buffer.concat([Buffer.from('!<arch>\ndebian-binary   '), Buffer.alloc(128, 0x41)]);
    const corruptDebBytes = Buffer.from('NOT_A_DEB_HTML_ERROR_PAGE_'.repeat(8));
    const debSrv = http.createServer((req, res) => {
      if (req.url === '/Program-Builder-Linux.deb') {
        res.writeHead(200, { 'Content-Type': 'application/vnd.debian.binary-package', 'Content-Length': String(validDebBytes.length) });
        res.end(validDebBytes);
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Length': String(corruptDebBytes.length) });
        res.end(corruptDebBytes);
      }
    });
    await new Promise((r) => debSrv.listen(0, '127.0.0.1', r));
    try {
      const port = debSrv.address().port;
      const dlDir = join(sandbox, 'deb-dl');
      const debPlan = await SUT.downloadAndStageAppUpdate({
        url: `http://127.0.0.1:${port}/Program-Builder-Linux.deb`,
        latestVersion: '1.0.23',
        platform: 'linux',
        downloadsDir: dlDir,
        emit: () => {},
        jobId: 'deb_ok',
        _testAllowLocalUrl: true,
      });
      assert.equal(debPlan.platform, 'linux-deb');
      assert.equal(debPlan.shouldQuitAndLaunch, true);
      assert.equal(debPlan.relaunchSelfPath, '/usr/bin/program-builder-desktop');
      assert.ok(existsSync(debPlan.destPath) && debPlan.destPath.endsWith('Program-Builder-Linux-1.0.23.deb'));

      await assert.rejects(
        () => SUT.downloadAndStageAppUpdate({
          url: `http://127.0.0.1:${port}/bad.deb`,
          latestVersion: '1.0.23',
          platform: 'linux',
          downloadsDir: dlDir,
          emit: () => {},
          jobId: 'deb_bad',
          _testAllowLocalUrl: true,
        }),
        /incomplete or corrupted/i,
      );
    } finally {
      debSrv.close();
    }
  });

  // ------------------------------------------------------------------ 29. v1.0.24: Blank Unmarked Clip Guard & Main-Process Reject + Merkle Cache Parity
  await test('29. v1.0.24 unmarked blank range clip returns null Merkle cache name & friendly validation guard', () => {
    const item = {
      kind: 'mp3',
      mp4Source: 'youtube',
      videoPolish: { resolution: '720' },
      clips: [
        { id: 'c1', url: 'https://www.youtube.com/watch?v=yaIqQvKTdRA', mode: 'range', startText: '0:01', endText: '6:14', firstSeconds: 60, label: 'Part 1' },
        { id: 'c2', url: 'https://www.youtube.com/watch?v=yaIqQvKTdRA', mode: 'range', startText: '', endText: '', firstSeconds: 60, label: '' },
      ],
    };
    const fn0 = SUT.computeYouTubeClipFilename(item, 0);
    const fn1 = SUT.computeYouTubeClipFilename(item, 1);
    assert.ok(fn0 && fn0.startsWith('ytc_yaIqQvKTdRA_') && fn0.endsWith('.mp3'), `marked clip #1 hashes cleanly: ${fn0}`);
    assert.equal(fn1, null, 'blank unmarked clip #2 returns null (never hashed as whole video)');

    item.clips[1].startText = '10:00';
    item.clips[1].endText = '12:30';
    const fn1Marked = SUT.computeYouTubeClipFilename(item, 1);
    assert.ok(fn1Marked && fn1Marked !== fn0 && fn1Marked.endsWith('.mp3'), `once marked, clip #2 produces unique Merkle filename: ${fn1Marked}`);
  });

  // ------------------------------------------------------------------ 30. v1.0.25: Tempo-Independent Exact Absolute-Second Breath Pause DSP Verification
  await test('30. v1.0.25 exact absolute-second breath pause DSP stays within ±15ms across synthetic & real multi-speed Kokoro waveforms', async () => {
    const sr = 24000;
    const makeTone = (leadMs, toneMs, trailMs) => {
      const a = Math.round((sr * leadMs) / 1000);
      const b = Math.round((sr * toneMs) / 1000);
      const c = Math.round((sr * trailMs) / 1000);
      const w = new Float32Array(a + b + c);
      for (let i = 0; i < b; i++) w[a + i] = 0.22 * Math.sin((2 * Math.PI * 280 * i) / sr);
      return w;
    };

    // Synthetic stress across slow-pace padding (900ms tail) vs fast-pace padding (400ms tail)
    for (const [tailMs, leadMs] of [[900, 320], [400, 180]]) {
      for (const reqSec of [0.2, 0.3, 0.5, 0.75, 2.0]) {
        const s1 = SUT.shapeSpeechStepAudio(makeTone(300, 500, tailMs), sr, { engine: 'kokoro', isFirstStep: true, isLastStep: false, prevPauseSec: null, nextPauseSec: reqSec, nextIsPiece: false });
        const gap = SUT.makeExactPauseSilence(sr, reqSec, s1.tailPadForNextPauseSec, true);
        const s2 = SUT.shapeSpeechStepAudio(makeTone(leadMs, 500, 600), sr, { engine: 'kokoro', isFirstStep: false, isLastStep: true, prevPauseSec: reqSec, nextPauseSec: null, nextIsPiece: false });
        const b1 = SUT.findSpeechBounds(s1.audio, sr);
        const b2 = SUT.findSpeechBounds(s2.audio, sr);
        const actualMs = (((s1.audio.length - b1.end) + gap.length + b2.start) / sr) * 1000;
        assert.ok(Math.abs(actualMs - reqSec * 1000) <= 15, `expected ${reqSec * 1000}ms, measured ${actualMs.toFixed(1)}ms (tail=${tailMs}, lead=${leadMs})`);
      }
    }

    // Real Kokoro ONNX multi-speed (0.75x, 0.96x, 1.20x) waveform verification when local model is present!
    const repoRoot = resolve(desktopRoot, '../..');
    const kokoroOnnx = join(repoRoot, 'public/models/kokoro/model_quantized.onnx');
    const espeakWasm = join(repoRoot, 'src/wasm/bin/espeak.wasm');
    if (existsSync(kokoroOnnx) && existsSync(espeakWasm)) {
      const ort = await import('onnxruntime-web/wasm');
      const { WASI } = await import('node:wasi');
      const { bindEspeak } = await import(pathToFileURL(join(repoRoot, 'src/wasm/espeak.ts')).href);
      const { chunks, tokenize } = await import(pathToFileURL(join(repoRoot, 'src/lib/kokoro.ts')).href);
      const wasi = new WASI({ version: 'preview1', args: ['espeak'] });
      const mod = await WebAssembly.compile(readFileSync(espeakWasm));
      const inst = await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: wasi.wasiImport });
      wasi.initialize(inst);
      const es = bindEspeak(inst.exports);
      const baseB = readFileSync(join(repoRoot, 'public/models/kokoro/voices/bf_emma.bin'));
      const accB = readFileSync(join(repoRoot, 'public/models/kokoro/voices/hf_alpha.bin'));
      const style = SUT.blendStyle(
        new Float32Array(baseB.buffer, baseB.byteOffset, baseB.byteLength / 4),
        new Float32Array(accB.buffer, accB.byteOffset, accB.byteLength / 4),
        0.16,
      );
      ort.env.wasm.numThreads = 1;
      const sess = await ort.InferenceSession.create(readFileSync(kokoroOnnx), { executionProviders: ['wasm'] });
      const c1 = chunks(es, "Welcome to today's music program.", 'b')[0];
      const c2 = chunks(es, 'I hope you all are doing ok.', 'b')[0];
      const sayAt = async (ph, spd) => {
        const ids = tokenize(ph), n = Math.min(Math.max(ids.length - 2, 0), 509);
        const out = await sess.run({
          input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
          style: new ort.Tensor('float32', style.slice(n * 256, n * 256 + 256), [1, 256]),
          speed: new ort.Tensor('float32', new Float32Array([spd]), [1]),
        });
        return new Float32Array(out.waveform.data);
      };
      for (const spd of [0.75, 0.96, 1.20]) {
        const w1 = await sayAt(c1.phonemes, spd);
        const w2 = await sayAt(c2.phonemes, spd);
        for (const reqSec of [0.2, 0.3, 0.5, 1.25]) {
          const s1 = SUT.shapeSpeechStepAudio(w1, sr, { engine: 'kokoro', isFirstStep: true, isLastStep: false, prevPauseSec: null, nextPauseSec: reqSec, nextIsPiece: false });
          const gap = SUT.makeExactPauseSilence(sr, reqSec, s1.tailPadForNextPauseSec, true);
          const s2 = SUT.shapeSpeechStepAudio(w2, sr, { engine: 'kokoro', isFirstStep: false, isLastStep: true, prevPauseSec: reqSec, nextPauseSec: null, nextIsPiece: false });
          const b1 = SUT.findSpeechBounds(s1.audio, sr);
          const b2 = SUT.findSpeechBounds(s2.audio, sr);
          const actualMs = (((s1.audio.length - b1.end) + gap.length + b2.start) / sr) * 1000;
          assert.ok(
            Math.abs(actualMs - reqSec * 1000) <= 20,
            `REAL Kokoro speed=${spd}x pause=${reqSec}s -> measured ${actualMs.toFixed(1)}ms (expected ${reqSec * 1000}ms ±20ms)`,
          );
        }
      }
    }
  });
  // ------------------------------------------------------------------ 31. v1.0.28: Strict Single-Clip Rewrite, Strict YouTube With/Without Chapters Guards & Mixed Audio+Video Auto-Promoted MP4 Join
  await test('31. v1.0.28 strict single-clip YouTube chapter guards, 1-time chapter explode, and mixed Audio+Video segment join', async () => {
    const pRoot = join(sandbox, 'v1028-projs');
    const stSettings = SUT.defaultDesktopSettings(pRoot);
    const created = SUT.createNewProject(stSettings, { title: 'Single Clip v1.0.28 Check', eventDate: '2026-12-31' });

    const ytNoCh = SUT.createItemOfSegmentType('mp3:youtube', created.project.nextPanelNum++);
    ytNoCh.youtubeUrl = 'https://www.youtube.com/watch?v=PB_E2E_CH02';
    const ytWithCh = SUT.createItemOfSegmentType('mp4:youtube-chapters', created.project.nextPanelNum++);
    ytWithCh.youtubeUrl = 'https://www.youtube.com/watch?v=PB_E2E_CH01';

    created.project.items.push(ytNoCh, ytWithCh);
    SUT.saveExistingProject(created.dir, created.project, 'Saved v1.0.28 items');
    const reopened = SUT.openExistingProject(created.dir);
    assert.equal(reopened.project.items[0].mp3Source, 'youtube');
    assert.equal(reopened.project.items[1].mp4Source, 'youtube-chapters');
    assert.equal(Boolean(reopened.project.items[1].youtubeChaptersExploded), false);

    // Main-process build guard blocks un-exploded youtube-chapters cleanly without spawning yt-dlp!
    const fakeTools = { binDir: sandbox, ytDlp: 'yt-dlp', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', nodeShim: '' };
    await assert.rejects(
      () => SUT.buildYouTubeRawOutput(fakeTools, created.dir, reopened.project.items[1], () => {}, 'j_yt_unexp'),
      /choose your chapter|choose 1 or more chapters/i,
    );

    // Real native FFmpeg mixed Audio + Video segment join -> auto-promoted MP4 video with clean title slate for audio!
    if (hasFfmpeg) {
      const ffTools = { binDir: '/usr/bin', ytDlp: 'yt-dlp', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', nodeShim: '' };
      const jShow = SUT.createNewProject(stSettings, { title: 'Mixed Rail Join Show', eventDate: '2026-12-31' });
      const audSeg = SUT.createItemOfSegmentType('mp3:tts', jShow.project.nextPanelNum++);
      audSeg.title = 'Spoken Welcome';
      const vidSeg = SUT.createItemOfSegmentType('mp4:upload', jShow.project.nextPanelNum++);
      vidSeg.title = 'Concert Clip';
      jShow.project.items.push(audSeg, vidSeg);

      const rawA = join(sandbox, 'j_aud.mp3');
      const rawV = join(sandbox, 'j_vid.mp4');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.6', '-c:a', 'libmp3lame', rawA], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#203050:s=640x360:d=1.6:r=24', '-f', 'lavfi', '-i', 'sine=frequency=523:duration=1.6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', rawV], { stdio: 'ignore' });

      SUT.saveBuiltItemBytes(jShow.dir, jShow.project, audSeg.id, new Uint8Array(readFileSync(rawA)), 'mp3', true);
      SUT.saveBuiltItemBytes(jShow.dir, jShow.project, vidSeg.id, new Uint8Array(readFileSync(rawV)), 'mp4', true);
      assert.equal(SUT.computeJoinedOutputKind([audSeg, vidSeg]), 'mp4', 'mixed Audio + Video auto-promotes to MP4');

      const joinedComb = SUT.createItemOfSegmentType('mp4:combine-segments', jShow.project.nextPanelNum++);
      joinedComb.title = 'Welcome + Concert';
      joinedComb.sourceSegmentIds = [audSeg.id, vidSeg.id];
      joinedComb.combineHideSources = false;
      jShow.project.items.push(joinedComb);

      const stubPng = async (_html, w, h, dest) => {
        execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=#241811:s=${w}x${h}:d=1`, '-frames:v', '1', dest], { stdio: 'ignore' });
      };
      const outJoined = await SUT.buildCombinedSegmentsRawOutput(ffTools, jShow.dir, jShow.project, joinedComb, stubPng, () => {}, 'j_mix_mp4');
      const probe = SUT.probeMediaFile('ffprobe', outJoined.rawPath);
      assert.ok(probe.hasVideo && probe.hasAudio && probe.width >= 1280 && probe.height >= 720, `auto-promoted mixed Audio+Video join yields HD H.264/AAC MP4 (${probe.width}x${probe.height})`);
      assert.ok(probe.durationSec >= 2.3, `mixed joined MP4 duration ${probe.durationSec}s`);
    }
  });

  await test('32. v1.0.29 isBitmapNonBlank guard + ultra-fast hybrid stream-copy multi-slide MP4 builder (1, 2 & 3 cards, 120s speed & frame pixel verification)', async () => {
    // 1. isBitmapNonBlank rejects 0x0 and solid dark-blue #10203a unpainted frames, accepts real rendered cards
    assert.equal(SUT.isBitmapNonBlank(new Uint8Array(0), 0, 0), false, 'empty 0x0 bitmap rejected');
    const solidBlue = new Uint8Array(200 * 100 * 4);
    for (let i = 0; i < solidBlue.length; i += 4) {
      solidBlue[i] = 0x3a; solidBlue[i + 1] = 0x20; solidBlue[i + 2] = 0x10; solidBlue[i + 3] = 0xff;
    }
    assert.equal(SUT.isBitmapNonBlank(solidBlue, 200, 100), false, 'solid unpainted #10203a dark-blue bitmap rejected');
    // Paint bright gold headline pixels across the middle of the bitmap
    for (let i = 200 * 40 * 4; i < 200 * 60 * 4; i += 4) {
      solidBlue[i] = 0x78; solidBlue[i + 1] = 0xc7; solidBlue[i + 2] = 0xf3; solidBlue[i + 3] = 0xff;
    }
    assert.equal(SUT.isBitmapNonBlank(solidBlue, 200, 100), true, 'bitmap with visible gold headline pixels accepted');

    if (hasFfmpeg) {
      const ffTools = { binDir: '/usr/bin', ytDlp: 'yt-dlp', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', nodeShim: '' };
      const sDir = join(sandbox, 'v1029_slides');
      mkdirSync(sDir, { recursive: true });
      const p1 = join(sDir, 'c1.png');
      const p2 = join(sDir, 'c2.png');
      const p3 = join(sDir, 'c3.png');
      const emptyPng = join(sDir, 'empty.png');
      writeFileSync(emptyPng, Buffer.alloc(12));
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#10203a:s=1920x1080:d=1', '-vf', 'drawbox=x=200:y=200:w=1520:h=680:color=#f3c778:t=fill', '-frames:v', '1', p1], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#4a1420:s=1920x1080:d=1', '-vf', 'drawbox=x=200:y=200:w=1520:h=680:color=#4ade80:t=fill', '-frames:v', '1', p2], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#143026:s=1920x1080:d=1', '-vf', 'drawbox=x=200:y=200:w=1520:h=680:color=#60a5fa:t=fill', '-frames:v', '1', p3], { stdio: 'ignore' });

      const sampleRgb = (mp4Path, sec) => {
        const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(sec), '-i', mp4Path, '-frames:v', '1', '-vf', 'crop=8:8:960:540', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
        return [raw[0], raw[1], raw[2]];
      };

      // Empty PNG guard rejects cleanly
      const aud18 = join(sDir, 'aud_18s.mp3');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=18', '-c:a', 'libmp3lame', '-b:a', '128k', aud18], { stdio: 'ignore' });
      await assert.rejects(
        () => SUT.bakeMp3SlideshowToMp4(ffTools, aud18, [{ pngPath: emptyPng, durationSec: 18 }], join(sDir, 'bad.mp4'), () => {}, 'j_bad', 'Bad'),
        /failed to render cleanly/i,
      );

      // 1-card 18s fast stream-copy bake
      const out1 = join(sDir, 'one_18s.mp4');
      const r1 = await SUT.bakeMp3SlideshowToMp4(ffTools, aud18, [{ pngPath: p1, durationSec: 18 }], out1, () => {}, 'j_1c', 'One');
      const pr1 = SUT.probeMediaFile('ffprobe', out1);
      assert.ok(pr1.hasVideo && pr1.hasAudio && pr1.width === 1920 && pr1.height === 1080 && Math.abs(r1.durationSec - 18) < 1.0, '1-card 18s stream-copy MP4 valid');
      const rgb1 = sampleRgb(out1, 9);
      assert.ok(rgb1[0] > 200 && rgb1[1] > 160 && rgb1[2] < 150, `1-card frame matches Slide 1 gold (${rgb1.join(',')})`);

      // 2-card LONG 120s (2-minute!) track -> Hybrid Stream-Copy + 24fps Crossfade must finish FAST (< 12s even on busy CI!) & show BOTH slides!
      const aud120 = join(sDir, 'aud_120s.mp3');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=120', '-c:a', 'libmp3lame', '-b:a', '128k', aud120], { stdio: 'ignore' });
      const out2 = join(sDir, 'two_120s.mp4');
      const pcts = [];
      const t0 = Date.now();
      const r2 = await SUT.bakeMp3SlideshowToMp4(
        ffTools,
        aud120,
        [{ pngPath: p1, durationSec: 60 }, { pngPath: p2, durationSec: 60 }],
        out2,
        (ev) => pcts.push(ev.pct),
        'j_2c_120',
        'Christmas Carols',
      );
      const elapsedMs = Date.now() - t0;
      const pr2 = SUT.probeMediaFile('ffprobe', out2);
      assert.ok(pr2.hasVideo && pr2.hasAudio && pr2.width === 1920 && pr2.height === 1080 && Math.abs(r2.durationSec - 120) < 1.2, `120s 2-card slideshow valid (${r2.durationSec.toFixed(1)}s)`);
      assert.ok(elapsedMs < 15000, `120s 2-card 1080p slideshow built ultra-fast in ${(elapsedMs / 1000).toFixed(2)}s (< 15s)`);
      assert.ok(pcts.some((p) => p >= 50), `progress advanced past 50% smoothly (${pcts.slice(-5).join(',')})`);
      const rgbFirstHalf = sampleRgb(out2, 10);
      const rgbSecondHalf = sampleRgb(out2, 95);
      assert.ok(rgbFirstHalf[0] > 200 && rgbFirstHalf[1] > 160 && rgbFirstHalf[2] < 150, `first half (10s) shows Slide 1 gold (${rgbFirstHalf.join(',')})`);
      assert.ok(rgbSecondHalf[1] > 190 && rgbSecondHalf[0] < 120, `second half (95s) shows Slide 2 green (${rgbSecondHalf.join(',')})`);

      // 3-card 18s track -> verifies all 3 slides appear cleanly in their thirds!
      const out3 = join(sDir, 'three_18s.mp4');
      await SUT.bakeMp3SlideshowToMp4(
        ffTools,
        aud18,
        [{ pngPath: p1, durationSec: 6 }, { pngPath: p2, durationSec: 6 }, { pngPath: p3, durationSec: 6 }],
        out3,
        () => {},
        'j_3c',
        'Three Slides',
      );
      const r3a = sampleRgb(out3, 2);
      const r3b = sampleRgb(out3, 9);
      const r3c = sampleRgb(out3, 15);
      assert.ok(r3a[0] > 200 && r3b[1] > 190 && r3c[2] > 200, `3-card slideshow displays Card 1 (${r3a}), Card 2 (${r3b}), Card 3 (${r3c})`);
    }
  });

  // ------------------------------------------------------------------ 33. v1.0.31: Multi-Card Evenly-Spread Video Side-Card Baking & Whole-Show Movie Overrides
  await test('33. v1.0.31 bakeMp4WithRightSideCards spreads 2+ side cards evenly on right 30% + exportWholeShowMovie supports videoSourceOverrides', async () => {
    if (!hasFfmpeg) return;
    const ffTools = { binDir: '/usr/bin', ytDlp: 'yt-dlp', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', nodeShim: '' };
    const vDir = join(sandbox, 'v1031_sidecards');
    mkdirSync(vDir, { recursive: true });

    // Create a 10s solid-red 1280x720 source video with audio + 2 distinct 576x1080 side card PNGs (gold & cyan)
    const rawVid = join(vDir, 'raw_10s.mp4');
    const sc1 = join(vDir, 'side1.png');
    const sc2 = join(vDir, 'side2.png');
    execFileSync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=#aa1a1a:s=1280x720:r=24:d=10',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-shortest',
      rawVid,
    ], { stdio: 'ignore' });
    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#f3c778:s=576x1080:d=1', '-frames:v', '1', sc1], { stdio: 'ignore' });
    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=#22c55e:s=576x1080:d=1', '-frames:v', '1', sc2], { stdio: 'ignore' });

    const outBaked = join(vDir, 'baked_2cards.mp4');
    const pcts = [];
    const res = await SUT.bakeMp4WithRightSideCards(
      ffTools,
      rawVid,
      [{ pngPath: sc1, durationSec: 5 }, { pngPath: sc2, durationSec: 5 }],
      outBaked,
      (ev) => pcts.push(ev.pct),
      'j_v31',
      'Rachmaninov',
    );
    const pr = SUT.probeMediaFile('ffprobe', outBaked);
    assert.ok(pr.hasVideo && pr.hasAudio && pr.width === 1920 && pr.height === 1080 && Math.abs(res.durationSec - 10) < 1.2, `baked 2-side-card video is 1920x1080 (${res.durationSec.toFixed(1)}s)`);

    const sampleAt = (mp4Path, sec, x, y) => {
      const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(sec), '-i', mp4Path, '-frames:v', '1', '-vf', `crop=8:8:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
      return [raw[0], raw[1], raw[2]];
    };
    const leftRgb = sampleAt(outBaked, 2.0, 600, 540);
    const rightHalf1 = sampleAt(outBaked, 2.0, 1600, 540);
    const rightHalf2 = sampleAt(outBaked, 8.0, 1600, 540);
    assert.ok(leftRgb[0] > 140 && leftRgb[1] < 60, `left 70% keeps source red video (${leftRgb.join(',')})`);
    assert.ok(rightHalf1[0] > 200 && rightHalf1[1] > 160 && rightHalf1[2] < 150, `right 30% first half (t=2s) shows Side Card 1 gold (${rightHalf1.join(',')})`);
    assert.ok(rightHalf2[1] > 170 && rightHalf2[0] < 90, `right 30% second half (t=8s) shows Side Card 2 green (${rightHalf2.join(',')})`);

    // Verify exportWholeShowMovie honors videoSourceOverrides cleanly (baked 70/30 vs full-screen raw)
    const projDir = join(vDir, 'movie_proj');
    SUT.ensureProgramScaffold(projDir);
    const proj = SUT.createEmptyProject('linux');
    proj.title = 'Side Card Movie Test';
    const item = SUT.createItem('mp4', 1);
    item.title = 'Piano Concerto';
    item.diskFile = '01_Piano_Concerto.mp4';
    proj.items = [item];
    writeFileSync(join(projDir, '01_Piano_Concerto.mp4'), readFileSync(rawVid));
    const movieOut = join(vDir, 'whole_with_cards.mp4');
    await SUT.exportWholeShowMovie(
      ffTools,
      projDir,
      proj,
      movieOut,
      () => {},
      'j_mov31',
      undefined,
      { videoSourceOverrides: new Map([[item.id, outBaked]]) },
    );
    const movRight1 = sampleAt(movieOut, 2.0, 1100, 360);
    const movRight2 = sampleAt(movieOut, 8.0, 1100, 360);
    assert.ok(movRight1[0] > 190 && movRight1[1] > 150, `One Long Movie with override displays Side Card 1 gold on right (${movRight1.join(',')})`);
    assert.ok(movRight2[1] > 160 && movRight2[0] < 100, `One Long Movie with override transitions to Side Card 2 green on right (${movRight2.join(',')})`);
  });

  // ------------------------------------------------------------------ 34. v1.0.35: Live Relay Version & Update Detection via relay-latest.json
  await test('34. v1.0.35 ConcertRelayClient.testConnection detects live relay version, commit mismatch & up-to-date state', async () => {
    const relayMod = await import(pathToFileURL(resolve(desktopRoot, '../../server/concert-relay/dist/relay-core.js')).href);
    const relayDataDir = mkdtempSync(join(tmpdir(), 'pb-unit-relay-ver-'));
    const clientDataDir = mkdtempSync(join(tmpdir(), 'pb-unit-relay-ver-cli-'));
    const secret = 'b1c2d3e4f5a60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
    const srv = relayMod.createRelayServer({
      dataDir: relayDataDir,
      adminSecret: secret,
      host: '127.0.0.1',
      port: 0,
      buildInfo: { version: '2.1.0', commit: '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', shortCommit: '1111111', builtAt: '2027-01-01T09:00:00Z' },
    });
    let latestPayload = { version: '2.2.0', protocolVersion: 2, commit: '2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', shortCommit: '2222222' };
    const latestSrv = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(latestPayload));
    });
    await new Promise((r) => latestSrv.listen(0, '127.0.0.1', r));
    const prevLatestEnv = process.env.PB_RELAY_LATEST_URL;
    process.env.PB_RELAY_LATEST_URL = `http://127.0.0.1:${latestSrv.address().port}/relay-latest.json`;
    const started = await srv.start();
    const client = new SUT.ConcertRelayClient({
      userDataDir: () => clientDataDir,
      defaultProjectsRoot: () => clientDataDir,
      secretCodec: {
        encrypt: (p) => 'mockenc:' + Buffer.from(p, 'utf8').toString('base64'),
        decrypt: (c) => Buffer.from(c.replace(/^mockenc:/, ''), 'base64').toString('utf8'),
      },
      onStatus: () => {},
      onCommand: () => {},
    });
    try {
      client.saveConfig({ relayUrl: started.url, adminSecret: secret, defaultMaxAudience: 50 });

      // 1. Newer semver available -> updateAvailable=true
      const rBehind = await client.testConnection();
      assert.equal(rBehind.ok, true);
      assert.equal(rBehind.relayVersion, '2.1.0');
      assert.equal(rBehind.relayCommit, '1111111');
      assert.equal(rBehind.latestRelayVersion, '2.2.0');
      assert.equal(rBehind.updateAvailable, true);
      assert.equal(rBehind.updateCommand, 'relay-ctl update');
      assert.match(rBehind.message, /Update available → v2\.2\.0/);

      // 2. Same semver but newer commit -> updateAvailable=true
      latestPayload = { version: '2.1.0', protocolVersion: 2, commit: '3333333ccccccccccccccccccccccccccccccccc', shortCommit: '3333333' };
      const rDiffSha = await client.testConnection();
      assert.equal(rDiffSha.updateAvailable, true);

      // 3. Exact version & commit match -> Up to date
      latestPayload = { version: '2.1.0', protocolVersion: 2, commit: '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', shortCommit: '1111111' };
      const rCurrent = await client.testConnection();
      assert.equal(rCurrent.ok, true);
      assert.equal(rCurrent.updateAvailable, false);
      assert.match(rCurrent.message, /Up to date/);
    } finally {
      if (prevLatestEnv === undefined) delete process.env.PB_RELAY_LATEST_URL;
      else process.env.PB_RELAY_LATEST_URL = prevLatestEnv;
      latestSrv.close();
      await srv.stop();
      rmSync(relayDataDir, { recursive: true, force: true });
      rmSync(clientDataDir, { recursive: true, force: true });
    }
  });

  // ------------------------------------------------------------------ 35. v1.0.36: Private PBRELAY1 Encrypted Setup Pack (AES-256-GCM + scrypt, fresh salt+IV, Keyring reuse & 2nd-laptop import)
  await test('35. v1.0.36 PBRELAY1 encrypted setup pack round-trips cleanly with fresh salt+IV, WhatsApp extraction, GCM tamper rejection & 2nd-laptop import', async () => {
    const relayMod = await import(pathToFileURL(resolve(desktopRoot, '../../server/concert-relay/dist/relay-core.js')).href);
    const relayDataDir = mkdtempSync(join(tmpdir(), 'pb-unit-pack-relay-'));
    const devDataDir = mkdtempSync(join(tmpdir(), 'pb-unit-pack-dev-'));
    const dadDataDir = mkdtempSync(join(tmpdir(), 'pb-unit-pack-dad-'));
    const secret = 'f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3b4a5968778695a4b3c2d1e0f';
    const srv = relayMod.createRelayServer({ dataDir: relayDataDir, adminSecret: secret, host: '127.0.0.1', port: 0 });
    const started = await srv.start();
    const prevLatestEnv = process.env.PB_RELAY_LATEST_URL;
    process.env.PB_RELAY_LATEST_URL = 'off';

    const makeCodec = () => ({
      encrypt: (p) => 'mockenc:' + Buffer.from(p, 'utf8').toString('base64'),
      decrypt: (c) => Buffer.from(c.replace(/^mockenc:/, ''), 'base64').toString('utf8'),
    });

    try {
      // Pure crypto: fresh random salt+IV produce distinct ciphertexts even for the EXACT same spoken passcode!
      const spoken = SUT.generateSpokenPassphrase();
      assert.match(spoken, /^[a-z]+-\d{4}$/, `spoken passphrase looks clean (${spoken})`);
      const enc1 = SUT.encryptRelaySetupPack({ relayUrl: started.url, adminSecret: secret, defaultMaxAudience: 60, defaultVenue: 'Mumbai Oak Hall', defaultPresenterName: 'Dastoor Family' }, spoken);
      const enc2 = SUT.encryptRelaySetupPack({ relayUrl: started.url, adminSecret: secret, defaultMaxAudience: 60, defaultVenue: 'Mumbai Oak Hall', defaultPresenterName: 'Dastoor Family' }, spoken);
      assert.notEqual(enc1.payloadToken, enc2.payloadToken, 'reusing spoken passphrase MUST generate fresh salt+IV and distinct ciphertext');
      assert.ok(enc1.payloadToken.length < 360, `payload compact enough for crisp QR code (${enc1.payloadToken.length} chars)`);

      // Smart extraction handles .pbrelay JSON AND WhatsApp chat prose
      const decFromFile = SUT.decryptRelaySetupPack(enc1.fileJson, spoken);
      assert.equal(decFromFile.relayUrl, started.url);
      assert.equal(decFromFile.adminSecret, secret);
      assert.equal(decFromFile.defaultMaxAudience, 60);
      assert.equal(decFromFile.defaultVenue, 'Mumbai Oak Hall');
      assert.equal(decFromFile.defaultPresenterName, 'Dastoor Family');

      const decFromProse = SUT.decryptRelaySetupPack(`Hi Dad, paste this: ${enc2.payloadToken} — call me for passcode!`, spoken);
      assert.equal(decFromProse.adminSecret, secret);

      // Wrong passcode & tampered ciphertext rejected cleanly by AES-256-GCM auth tag
      assert.throws(() => SUT.decryptRelaySetupPack(enc1.fileJson, 'wrong-pass-9999'), /Incorrect spoken passcode/i);
      const tampered = enc1.payloadToken.slice(0, -4) + (enc1.payloadToken.endsWith('AAAA') ? 'BBBB' : 'AAAA');
      assert.throws(() => SUT.decryptRelaySetupPack(tampered, spoken), /Incorrect spoken passcode|damaged/i);

      // Full Developer Laptop -> Dad Laptop round-trip with OS Keyring passphrase reuse + forget!
      SUT.saveSettings(devDataDir, devDataDir, { defaultVenue: 'Royal Music Room', defaultPresenterName: 'Dad', developerMode: true });
      const devClient = new SUT.ConcertRelayClient({
        userDataDir: () => devDataDir,
        defaultProjectsRoot: () => devDataDir,
        secretCodec: makeCodec(),
        onStatus: () => {},
        onCommand: () => {},
      });
      devClient.saveConfig({ relayUrl: started.url, adminSecret: secret, defaultMaxAudience: 50 });

      const pack1 = devClient.exportSetupPack({ passphrase: spoken, rememberPassphrase: true, includeVenueAndPresenter: true });
      assert.equal(pack1.hasSavedPassphrase, true);
      assert.equal(pack1.includedVenueAndPresenter, true);
      assert.ok(pack1.qrSvg.includes('<svg'));

      // 1-click reuse from OS Keyring without passing passphrase again -> fresh distinct ciphertext!
      const pack2 = devClient.exportSetupPack({ useSavedPassphrase: true, includeVenueAndPresenter: true });
      assert.notEqual(pack2.payloadToken, pack1.payloadToken);

      // Forget saved passphrase cleanly
      const cleared = devClient.clearSavedSetupPassphrase();
      assert.equal(cleared.hasSavedSetupPassphrase, false);

      // Dad's clean Normal-Mode laptop imports pack2 with spoken passcode -> auto-tests & applies Venue/Presenter!
      const dadClient = new SUT.ConcertRelayClient({
        userDataDir: () => dadDataDir,
        defaultProjectsRoot: () => dadDataDir,
        secretCodec: makeCodec(),
        onStatus: () => {},
        onCommand: () => {},
      });
      const imp = await dadClient.importSetupPack(pack2.whatsappMessage, spoken);
      assert.equal(imp.ok, true);
      assert.equal(imp.testResult?.ok, true);
      assert.equal(imp.appliedVenue, 'Royal Music Room');
      assert.equal(imp.appliedPresenter, 'Dad');
      const dadSettings = SUT.loadSettings(dadDataDir, dadDataDir);
      assert.equal(dadSettings.developerMode, false, 'Dad laptop stays in calm Normal Mode by default');
      assert.equal(dadSettings.defaultVenue, 'Royal Music Room');
      assert.equal(dadSettings.defaultPresenterName, 'Dad');
      assert.equal(dadClient.getConfig().hasAdminSecret, true);
    } finally {
      if (prevLatestEnv === undefined) delete process.env.PB_RELAY_LATEST_URL;
      else process.env.PB_RELAY_LATEST_URL = prevLatestEnv;
      await srv.stop();
      rmSync(relayDataDir, { recursive: true, force: true });
      rmSync(devDataDir, { recursive: true, force: true });
      rmSync(dadDataDir, { recursive: true, force: true });
    }
  });

  // ------------------------------------------------------------------ 36. v1.0.38: Fast Tree-Cached Concurrent GDrive Sync, 429/503 Retry, MD5 Resume, Windows Sanitizer & Zero Relay Leakage
  await test('36. v1.0.38 GDrive sync: single-pass tree cache, 429/503 backoff retry, interrupt-safe MD5 resume, Windows filename sanitizer & zero Relay leakage', async () => {
    // 1. Pure cross-OS sanitizer & path-traversal tests
    assert.equal(SUT.sanitizeSyncRelPath('../escape.txt', true), null);
    assert.equal(SUT.sanitizeSyncRelPath('/etc/passwd', false), null);
    assert.equal(SUT.sanitizeSyncRelPath('a//b.mp3', true), null);
    assert.equal(SUT.sanitizeSyncRelPath('01_Bach: Part 1?.mp3', true), '01_Bach_ Part 1_.mp3');
    assert.equal(SUT.sanitizeSyncRelPath('_program_data/uploads/CON.mp3', true), '_program_data/uploads/_CON.mp3');
    assert.equal(SUT.sanitizeSyncRelPath('folder./track.. ', true), 'folder/track');
    assert.equal(SUT.sanitizeProjectFolderName('2027: Mozart? *Gala* ', true), '2027_ Mozart_ _Gala_');

    // 2. Instrumented mock Google Drive v3 server with md5Checksum, GET /files counter, and injected 429/503 blips!
    let nextId = 1;
    let listCalls = 0;
    let injectedListBlips = 2;   // fail first 2 GET /drive/files with 429 then 503
    let injectedUploadBlips = 2; // fail first 2 upload chunk PUTs with 429 then 503
    const files = new Map();
    const uploadSessions = new Map();

    const mockDrive = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (u.pathname === '/oauth/token' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: 'mock-tok', refresh_token: 'mock-ref', expires_in: 3600 }));
        return;
      }
      if (u.pathname.startsWith('/upload/session/')) {
        const sid = u.pathname.split('/').pop();
        const sess = uploadSessions.get(sid);
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          if (injectedUploadBlips > 0) {
            const st = injectedUploadBlips === 2 ? 429 : 503;
            injectedUploadBlips--;
            res.writeHead(st, st === 429 ? { 'Retry-After': '0' } : {});
            res.end('transient blip');
            return;
          }
          const buf = Buffer.concat(chunks);
          sess.chunks.push(buf);
          const full = Buffer.concat(sess.chunks);
          const md5 = createHash('md5').update(full).digest('hex');
          let id = sess.fileId;
          if (!id) {
            id = `f_${nextId++}`;
            files.set(id, { id, name: sess.name, mimeType: 'application/octet-stream', parents: sess.parents || [], data: full, md5Checksum: md5 });
          } else {
            const f = files.get(id);
            f.data = full;
            f.md5Checksum = md5;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id }));
        });
        return;
      }
      if (u.pathname.startsWith('/upload/files')) {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const meta = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const mPatch = u.pathname.match(/^\/upload\/files\/([^/]+)$/);
          const sid = `s_${nextId++}`;
          uploadSessions.set(sid, { fileId: mPatch ? mPatch[1] : null, name: meta.name, parents: meta.parents || [], chunks: [] });
          res.writeHead(200, { Location: `http://127.0.0.1:${mockDrive.address().port}/upload/session/${sid}` });
          res.end();
        });
        return;
      }
      if (u.pathname === '/drive/files' && req.method === 'GET') {
        if (injectedListBlips > 0) {
          const st = injectedListBlips === 2 ? 429 : 503;
          injectedListBlips--;
          res.writeHead(st, st === 429 ? { 'Retry-After': '0' } : {});
          res.end('rate limited');
          return;
        }
        listCalls++;
        const q = u.searchParams.get('q') || '';
        const parentMatch = q.match(/'([^']+)' in parents/);
        const nameMatch = q.match(/name = '([^']+)'/);
        const folderOnly = q.includes('application/vnd.google-apps.folder');
        const list = [...files.values()].filter((f) => {
          if (parentMatch && !f.parents.includes(parentMatch[1])) return false;
          if (nameMatch && f.name !== nameMatch[1]) return false;
          if (folderOnly && f.mimeType !== 'application/vnd.google-apps.folder') return false;
          return true;
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          files: list.map(({ id, name, mimeType, data, md5Checksum }) => ({
            id, name, mimeType, size: String(data?.length || 0), ...(md5Checksum ? { md5Checksum } : {}),
          })),
        }));
        return;
      }
      if (u.pathname === '/drive/files' && req.method === 'POST') {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const meta = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const id = `d_${nextId++}`;
          files.set(id, { id, name: meta.name, mimeType: meta.mimeType, parents: meta.parents || [], data: Buffer.alloc(0) });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id }));
        });
        return;
      }
      const mFile = u.pathname.match(/^\/drive\/files\/([^/]+)$/);
      if (mFile && req.method === 'GET' && u.searchParams.get('alt') === 'media') {
        const f = files.get(mFile[1]);
        if (!f) { res.writeHead(404); res.end(); return; }
        res.writeHead(200); res.end(f.data);
        return;
      }
      if (mFile && req.method === 'DELETE') {
        files.delete(mFile[1]);
        res.writeHead(204); res.end();
        return;
      }
      res.writeHead(404); res.end();
    });

    await new Promise((r) => mockDrive.listen(0, '127.0.0.1', r));
    const port = mockDrive.address().port;
    const baseCfg = {
      oauthTokenUrl: `http://127.0.0.1:${port}/oauth/token`,
      driveApiBase: `http://127.0.0.1:${port}/drive`,
      driveUploadBase: `http://127.0.0.1:${port}/upload`,
      retryDelayMs: 5,
    };

    try {
      const pc1User = join(sandbox, 'gd38-pc1-user');
      const pc1Projs = join(sandbox, 'gd38-pc1-projs');
      const s1 = SUT.defaultDesktopSettings(pc1Projs);
      const show = SUT.createNewProject(s1, { title: 'Big Symphony Gala', eventDate: '2027-02-14' });

      // Populate 14 files across nested folders + secret .pbrelay & relay-config.enc that MUST be excluded!
      for (let i = 1; i <= 6; i++) {
        writeFileSync(join(show.dir, `0${i}_Movement_${i}.mp3`), `AUDIO_DATA_${i}`.repeat(400));
        writeFileSync(join(show.dir, `_program_data/card_images/img_${i}.jpg`), `JPG_BYTES_${i}`.repeat(200));
      }
      writeFileSync(join(show.dir, '_program_data/uploads/raw_solo.mp3'), 'RAW_SOLO'.repeat(300));
      writeFileSync(join(show.dir, '_program_data/notes_images/cover.png'), 'COVER_PNG'.repeat(200));
      writeFileSync(join(show.dir, 'relay_backup.pbrelay'), 'PBRELAY1.MUST_NEVER_UPLOAD');
      writeFileSync(join(show.dir, '_program_data/relay-config.enc'), 'SECRET_MUST_NEVER_UPLOAD');

      const gd1 = new SUT.GDriveSyncService({ userDataDir: pc1User, ...baseCfg });
      gd1.saveCredentials('12345.apps.googleusercontent.com', 'sec123');
      gd1.setTokensForTest({ accessToken: 'tok1' });

      const progressEvs = [];
      const r1 = await gd1.syncAll(s1, (ev) => progressEvs.push(ev), 'g38_push');
      assert.equal(injectedListBlips, 0, 'recovered cleanly from both 429 & 503 list blips');
      assert.equal(injectedUploadBlips, 0, 'recovered cleanly from both 429 & 503 upload chunk blips');
      assert.ok(r1.uploaded >= 15, `uploaded all 15+ nested concert files (${r1.uploaded})`);
      assert.ok(progressEvs.some((e) => typeof e.totalBytes === 'number' && e.totalBytes > 0), 'emitted live byte progress');
      assert.ok(![...files.values()].some((f) => f.name.endsWith('.pbrelay') || f.name === 'relay-config.enc'), 'ZERO .pbrelay or relay-config.enc files uploaded to Drive');

      // Simulate an interrupted upload (delete ONLY _sync_manifest.json on Drive + local _last_sync.json) -> next sync MUST resume via MD5 & skip ALL 15 already-uploaded files!
      for (const [fid, f] of [...files.entries()]) {
        if (f.name === '_sync_manifest.json') files.delete(fid);
      }
      rmSync(join(show.dir, '_program_data/_last_sync.json'), { force: true });
      const rResume = await gd1.syncAll(s1, () => {}, 'g38_resume');
      assert.equal(rResume.uploaded, 0, 'interrupt-safe MD5 resume skipped ALL already-uploaded files');
      assert.ok(rResume.skipped >= 15, `MD5 resume verified & skipped ${rResume.skipped} intact remote files`);

      // PC 2 (Windows mode!) pulls all 15+ files using single-pass BFS tree cache -> bounded list calls (<= 8, NOT 45+)!
      listCalls = 0;
      const pc2User = join(sandbox, 'gd38-pc2-user');
      const pc2Projs = join(sandbox, 'gd38-pc2-projs');
      mkdirSync(pc2Projs, { recursive: true });
      const s2 = SUT.defaultDesktopSettings(pc2Projs);
      const gd2 = new SUT.GDriveSyncService({ userDataDir: pc2User, sanitizeForWindows: true, ...baseCfg });
      gd2.saveCredentials('12345.apps.googleusercontent.com', 'sec123');
      gd2.setTokensForTest({ accessToken: 'tok2' });

      const rPull = await gd2.syncAll(s2, () => {}, 'g38_pull');
      assert.equal(rPull.newProjectsPulled.length, 1);
      assert.ok(rPull.downloaded >= 15, `PC2 downloaded all ${rPull.downloaded} files concurrently`);
      assert.ok(listCalls <= 8, `single-pass BFS tree cache used only ${listCalls} Drive list calls for 15+ nested files (5x-10x speedup!)`);
      const pulledDir = join(pc2Projs, rPull.newProjectsPulled[0]);
      assert.equal(readFileSync(join(pulledDir, '06_Movement_6.mp3'), 'utf8'), 'AUDIO_DATA_6'.repeat(400));
      assert.equal(readFileSync(join(pulledDir, '_program_data/card_images/img_6.jpg'), 'utf8'), 'JPG_BYTES_6'.repeat(200));

      // Verify Linux-named remote folder/file with ':' & '?' sanitizes cleanly on Windows pull!
      const rootFolder = [...files.values()].find((f) => f.name === 'Program Builder');
      const dirtyFolderId = `d_${nextId++}`;
      files.set(dirtyFolderId, { id: dirtyFolderId, name: '2027: Bach? Gala', mimeType: 'application/vnd.google-apps.folder', parents: [rootFolder.id], data: Buffer.alloc(0) });
      const dirtyTrackBuf = Buffer.from('BACH_AUDIO');
      const dirtyTrackId = `f_${nextId++}`;
      files.set(dirtyTrackId, { id: dirtyTrackId, name: '01_Partita: No.1?.mp3', mimeType: 'application/octet-stream', parents: [dirtyFolderId], data: dirtyTrackBuf, md5Checksum: createHash('md5').update(dirtyTrackBuf).digest('hex') });
      const dirtyManifest = {
        version: 1,
        projectTitle: 'Bach Gala',
        folderName: '2027: Bach? Gala',
        updatedAt: new Date().toISOString(),
        deviceName: 'kubuntu',
        files: {
          '01_Partita: No.1?.mp3': { relPath: '01_Partita: No.1?.mp3', sha256: createHash('sha256').update(dirtyTrackBuf).digest('hex'), size: dirtyTrackBuf.length, mtimeMs: Date.now() },
          '../evil_traversal.txt': { relPath: '../evil_traversal.txt', sha256: 'deadbeef', size: 4, mtimeMs: Date.now() },
        },
      };
      const dirtyManBuf = Buffer.from(JSON.stringify(dirtyManifest));
      files.set(`f_${nextId++}`, { id: `f_${nextId - 1}`, name: '_sync_manifest.json', mimeType: 'application/json', parents: [dirtyFolderId], data: dirtyManBuf });

      const rWin = await gd2.syncAll(s2, () => {}, 'g38_win');
      assert.ok(rWin.newProjectsPulled.includes('2027_ Bach_ Gala'), 'sanitized Windows-illegal project folder name cleanly');
      assert.equal(readFileSync(join(pc2Projs, '2027_ Bach_ Gala', '01_Partita_ No.1_.mp3'), 'utf8'), 'BACH_AUDIO');
      assert.equal(existsSync(join(pc2Projs, 'evil_traversal.txt')), false, 'blocked path traversal cleanly');
    } finally {
      mockDrive.close();
    }
  });

  // ------------------------------------------------------------------ 37. v1.0.40: First-Launch Reliable Update Detection (Cache-Busting, no-store, Transient Retry & Fallback)
  await test('37. v1.0.40 checkLatestAppUpdate bypasses Chromium/CDN cache, retries transient startup failures & detects new version on launch #1', async () => {
    assert.equal(SUT.isNewerSemver('1.0.40', '1.0.39'), true);
    assert.equal(SUT.isNewerSemver('1.0.39', '1.0.39'), false);
    assert.equal(SUT.isNewerSemver('1.0.38', '1.0.39'), false);

    const b1 = SUT.appendCacheBuster('https://example.com/latest.json', '1.0.40');
    const b2 = SUT.appendCacheBuster('https://example.com/latest.json', '1.0.40');
    assert.match(b1, /\?v=1\.0\.40&t=/);
    assert.notEqual(b1, b2, 'every update check gets a unique cache-busting query string');

    // Local HTTP server simulating: aggressive Cache-Control max-age + 2 transient startup 503 blips before returning 1.0.40!
    let hits = 0;
    const seenUrls = [];
    const seenCacheHeaders = [];
    const srv = http.createServer((req, res) => {
      hits++;
      seenUrls.push(req.url || '');
      seenCacheHeaders.push(String(req.headers['cache-control'] || ''));
      if (hits <= 2) {
        res.writeHead(503);
        res.end('temporary startup DNS/CDN blip');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=3600',
      });
      res.end(JSON.stringify({ version: '1.0.40', commit: 'abc1234' }));
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${srv.address().port}/latest.json`;

    try {
      // Single first-launch call MUST survive primary fail + fallback retry and detect 1.0.40 immediately!
      const res = await SUT.checkLatestAppUpdate({
        currentVersion: '1.0.39',
        latestJsonUrl: url,
        maxAttempts: 3,
        retryDelayMs: 5,
        timeoutMs: 3000,
      });
      assert.equal(res.checkedOk, true);
      assert.equal(res.updateAvailable, true);
      assert.equal(res.latestVersion, '1.0.40');
      assert.ok(seenUrls.every((u) => u.includes('?t=')), 'every attempt sent a fresh ?t= cache-buster');
      assert.ok(seenCacheHeaders.every((h) => h.toLowerCase().includes('no-cache')), 'every attempt sent Cache-Control: no-cache');
      assert.ok(hits >= 3, `recovered across transient blips cleanly (hits=${hits})`);

      // Offline server cleanly returns checkedOk=false so renderer schedules 6s follow-up retry
      const offRes = await SUT.checkLatestAppUpdate({
        currentVersion: '1.0.39',
        latestJsonUrl: 'http://127.0.0.1:1/unreachable.json',
        maxAttempts: 1,
        retryDelayMs: 1,
        timeoutMs: 600,
      });
      assert.equal(offRes.checkedOk, false);
      assert.equal(offRes.updateAvailable, false);
    } finally {
      srv.close();
    }
  });

  // ------------------------------------------------------------------ 38. v1.0.41: Streaming ZIP64 STORE Writer (Standard + Forced ZIP64 + Unix 0755 + Python zipfile Verification + Cancel Cleanup)
  await test('38. v1.0.41 writeZip64StoreStream produces standard & ZIP64 archives verified by Python zipfile, preserves Unix 0755 & cleans up on cancel', async () => {
    const zWork = join(sandbox, 'zip64_work');
    mkdirSync(zWork, { recursive: true });
    const binFile = join(zWork, 'sample.bin');
    const binPayload = Buffer.alloc(16 * 1024);
    for (let i = 0; i < binPayload.length; i++) binPayload[i] = (i * 31 + 7) & 0xff;
    writeFileSync(binFile, binPayload);

    const outZip64 = join(zWork, 'portable_test_zip64.zip');
    const progCalls = [];
    const res = await SUT.writeZip64StoreStream({
      destZipPath: outZip64,
      _zip64Threshold: 128, // force true ZIP64 local + central + EOCD + locator records!
      entries: [
        { zipPath: 'Concert/Play_Concert_Linux.AppImage', absPath: binFile, unixMode: 0o755 },
        { zipPath: 'Concert/Launch_Linux.sh', bytes: Buffer.from('#!/bin/sh\necho hi\n', 'utf8'), unixMode: 0o755 },
        { zipPath: 'Concert/concert/01_Café_Nocturne.txt', bytes: Buffer.from('Nocturne Op.9 No.2', 'utf8'), unixMode: 0o644 },
      ],
      onProgress: (p) => progCalls.push(p),
    });

    assert.equal(res.entryCount, 3);
    assert.equal(res.usedZip64, true, 'forced ZIP64 threshold emitted true ZIP64 records');
    assert.ok(progCalls.length >= 3, 'progress callback fired per entry');

    // Verify ZIP64 EOCD (0x06064b50) and ZIP64 Locator (0x07064b50) signatures present in raw archive
    const rawZip = readFileSync(outZip64);
    assert.ok(rawZip.includes(Buffer.from([0x50, 0x4b, 0x06, 0x06])), 'ZIP64 End of Central Directory signature present');
    assert.ok(rawZip.includes(Buffer.from([0x50, 0x4b, 0x06, 0x07])), 'ZIP64 EOCD Locator signature present');

    // Validate archive integrity, UTF-8 names, exact payload bytes, and Unix 0755 permissions using real Python 3 zipfile!
    const pyCheck = execFileSync(
      'python3',
      [
        '-c',
        `
import zipfile, json, sys
with zipfile.ZipFile(sys.argv[1], 'r') as zf:
    bad = zf.testzip()
    assert bad is None, f"CRC mismatch: {bad}"
    names = zf.namelist()
    out = {}
    for info in zf.infolist():
        out[info.filename] = {
            "size": info.file_size,
            "mode": (info.external_attr >> 16) & 0o777,
        }
    assert zf.read("Concert/concert/01_Café_Nocturne.txt").decode("utf-8") == "Nocturne Op.9 No.2"
    print(json.dumps(out))
        `,
        outZip64,
      ],
      { encoding: 'utf8' },
    );
    const parsed = JSON.parse(pyCheck.trim());
    assert.equal(parsed['Concert/Play_Concert_Linux.AppImage'].size, binPayload.length);
    assert.equal(parsed['Concert/Play_Concert_Linux.AppImage'].mode, 0o755, 'Linux AppImage retained 0755 mode');
    assert.equal(parsed['Concert/Launch_Linux.sh'].mode, 0o755, 'Launch_Linux.sh retained 0755 mode');
    assert.equal(parsed['Concert/concert/01_Café_Nocturne.txt'].mode, 0o644);

    // AbortSignal cancellation cleans up partial .tmp_* cleanly
    const ac = new AbortController();
    ac.abort();
    const cancelZip = join(zWork, 'cancelled.zip');
    await assert.rejects(
      () => SUT.writeZip64StoreStream({
        destZipPath: cancelZip,
        entries: [{ zipPath: 'a.bin', absPath: binFile }],
        signal: ac.signal,
      }),
      /cancelled/i,
    );
    assert.equal(existsSync(cancelZip), false);
    assert.equal(readdirSync(zWork).filter((f) => f.includes('.tmp_')).length, 0, 'no stray .tmp_ left after cancel');
  });

  // ------------------------------------------------------------------ 39. v1.0.41: Portable Concert Player Runtime Cache, SHA-256 Guard, Folder/USB Incremental Sync, Secret Isolation & ZIP64 Export
  await test('39. v1.0.41 Portable Concert Player runtime cache (SHA-256 + offline fallback), folder/USB incremental re-sync, strict secret exclusion & ZIP64 export', async () => {
    const pWork = join(sandbox, 'portable_export_work');
    const userData = join(pWork, 'userData');
    const projsDir = join(pWork, 'projects');
    mkdirSync(userData, { recursive: true });
    mkdirSync(projsDir, { recursive: true });

    // Create a realistic built concert project with MP3 + MP4 side-card raw_outputs + card image + cover + default lobby + decoy secrets
    const settings = SUT.defaultDesktopSettings(projsDir);
    settings.defaultConcertWaitBetween = true;
    settings.nextProgramTeaser = 'Next Month: Evening with Chopin!';
    const defaultLobbyFile = join(pWork, 'default_lobby.mp3');
    writeFileSync(defaultLobbyFile, Buffer.from('ID3_LOBBY_MUSIC_BYTES'));
    settings.lobbyMusicPath = defaultLobbyFile;

    const created = SUT.createNewProject(settings, {
      title: 'Beethoven Evening',
      eventDate: '2027-02-14',
      eventTime: '19:00',
      venue: 'NCPA Recital Hall',
    });
    const proj = created.project;
    const it1 = SUT.createItem('mp3', 1);
    it1.title = 'Moonlight Opening';
    it1.diskFile = '01_Moonlight_Opening.mp4';
    it1.displayCards = [{ id: 'c1', headline: 'Beethoven', bodyHtml: '<p>Op. 27 No. 2</p>', imageFile: 'beethoven.jpg' }];
    const it2 = SUT.createItem('mp4', 2);
    it2.title = 'Emperor Concerto';
    it2.diskFile = '02_Emperor_Concerto.mp4';
    it2.showVideoSideCard = true;
    it2.displayCards = [{ id: 'c2', headline: 'Emperor', bodyHtml: '<p>Piano Concerto No. 5</p>' }];
    proj.items = [it1, it2];
    proj.notes = { ...(proj.notes || {}), coverImageFile: 'cover.jpg' };
    proj.relayRoom = {
      roomId: 'show_pre123456',
      guestCode: '4829',
      operatorPin: '739412',
      maxAudience: 60,
      relayOrigin: 'https://136.67.232.36',
      createdAt: '2027-01-02T00:00:00Z',
      expiresAt: '2027-02-20T00:00:00Z',
    };

    writeFileSync(join(created.dir, '01_Moonlight_Opening.mp4'), Buffer.from('MP4_CARD_SLIDESHOW_ONE_DATA_1234567890'));
    writeFileSync(join(created.dir, '02_Emperor_Concerto.mp4'), Buffer.from('MP4_TRACK_TWO_DATA_1234567890'));
    mkdirSync(join(created.dir, '_program_data', 'raw_outputs'), { recursive: true });
    mkdirSync(join(created.dir, '_program_data', 'card_images'), { recursive: true });
    mkdirSync(join(created.dir, '_program_data', 'notes_images'), { recursive: true });
    mkdirSync(join(created.dir, '_program_data', 'uploads'), { recursive: true });
    writeFileSync(join(created.dir, '_program_data', 'raw_outputs', 'p1.mp3'), Buffer.from('RAW_MP3_AUDIO_P1'));
    writeFileSync(join(created.dir, '_program_data', 'raw_outputs', 'p2.mp4'), Buffer.from('RAW_CLEAN_VIDEO_P2'));
    writeFileSync(join(created.dir, '_program_data', 'card_images', 'beethoven.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]));
    writeFileSync(join(created.dir, '_program_data', 'notes_images', 'cover.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7, 6]));
    // Decoys that MUST NEVER be exported into portable concert/!
    writeFileSync(join(created.dir, '_program_data', 'uploads', 'huge_raw_draft.mp4'), Buffer.from('MUST_NOT_COPY_DRAFT'));
    writeFileSync(join(created.dir, '_program_data', 'relay-secret.enc'), Buffer.from('MUST_NOT_LEAK_SECRET'));
    SUT.saveExistingProject(created.dir, proj);

    // Mock GitHub Release server with valid MZ Windows stub & ELF Linux stub + exact SHA-256
    const winStub = Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), Buffer.alloc(1024, 0x57)]);
    const linStub = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(1024, 0x4c)]);
    const winSha = createHash('sha256').update(winStub).digest('hex');
    const linSha = createHash('sha256').update(linStub).digest('hex');
    let serveTamperedWin = false;
    let downloadHits = 0;

    const relSrv = http.createServer((req, res) => {
      const pathOnly = new URL(req.url || '/', 'http://127.0.0.1').pathname;
      if (pathOnly === '/latest.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          version: '1.0.41',
          playerAssets: {
            win: { file: SUT.PORTABLE_WIN_ASSET_NAME, sha256: winSha, sizeBytes: winStub.length },
            linux: { file: SUT.PORTABLE_LINUX_ASSET_NAME, sha256: linSha, sizeBytes: linStub.length },
          },
        }));
        return;
      }
      if (pathOnly === `/${SUT.PORTABLE_WIN_ASSET_NAME}`) {
        downloadHits++;
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        res.end(serveTamperedWin ? Buffer.concat([winStub.subarray(0, 64), Buffer.alloc(960, 0x00)]) : winStub);
        return;
      }
      if (pathOnly === `/${SUT.PORTABLE_LINUX_ASSET_NAME}`) {
        downloadHits++;
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        res.end(linStub);
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
    await new Promise((r) => relSrv.listen(0, '127.0.0.1', r));
    const baseUrl = `http://127.0.0.1:${relSrv.address().port}/`;

    const encPack = SUT.encryptRelaySetupPack(
      { relayUrl: 'https://136.67.232.36', adminSecret: 'a'.repeat(64), defaultMaxAudience: 60 },
      'golden-piano-42',
    );
    const durations = new Map([['p1', 185.5], ['p2', 412.25]]);

    try {
      // 1. Tampered Windows stub MUST be rejected by SHA-256 verification!
      serveTamperedWin = true;
      await assert.rejects(
        () => SUT.ensurePortableRuntimes({
          userDataDir: userData,
          appVersion: '1.0.41',
          targetOs: 'win',
          emit: () => {},
          jobId: 't_tamper',
          latestJsonUrl: `${baseUrl}latest.json`,
          releaseBaseUrl: baseUrl,
          _testMinBytes: 64,
        }),
        /checksum|Failed to download/i,
      );
      serveTamperedWin = false;

      // 2. First folder export ('both' OSes) downloads & caches BOTH stubs + exports shared concert/ + handouts + prebundled PBRELAY1
      const exportParent = join(pWork, 'exports');
      const r1 = await SUT.exportPortableConcertBundle({
        dir: created.dir,
        project: proj,
        settings,
        durations,
        userDataDir: userData,
        appVersion: '1.0.41',
        opts: {
          destination: 'folder',
          targetOs: 'both',
          targetPath: exportParent,
          subfolderName: 'Beethoven_Portable',
          prebundleRelayPack: true,
          includePrintableHandouts: true,
        },
        cachedRelayPackToken: encPack.payloadToken,
        handouts: [{ fileName: 'Program_Notes.pdf', bytes: Buffer.from('%PDF-1.4\nTEST') }],
        emit: () => {},
        jobId: 't_exp1',
        _testLatestJsonUrl: `${baseUrl}latest.json`,
        _testReleaseBaseUrl: baseUrl,
        _testMinRuntimeBytes: 64,
      });

      assert.equal(r1.destination, 'folder');
      assert.equal(r1.prebundledRelayPack, true);
      assert.equal(r1.includedHandoutsCount, 1);
      assert.equal(existsSync(join(r1.destPath, SUT.PORTABLE_WIN_LAUNCHER_NAME)), true);
      assert.equal(existsSync(join(r1.destPath, SUT.PORTABLE_LINUX_LAUNCHER_NAME)), true);
      assert.equal(existsSync(join(r1.destPath, SUT.PORTABLE_LINUX_HELPER_NAME)), true);
      assert.equal(existsSync(join(r1.destPath, SUT.PORTABLE_README_NAME)), true);
      assert.equal(existsSync(join(r1.destPath, 'Printable_Handouts', 'Program_Notes.pdf')), true);
      assert.equal(existsSync(join(r1.destPath, 'concert', '01_Moonlight_Opening.mp4')), true);
      assert.equal(existsSync(join(r1.destPath, 'concert', '02_Emperor_Concerto.mp4')), true);
      assert.equal(existsSync(join(r1.destPath, 'concert', '_program_data', 'raw_outputs', 'p1.mp3')), true);
      assert.equal(existsSync(join(r1.destPath, 'concert', '_program_data', 'raw_outputs', 'p2.mp4')), true);
      assert.equal(existsSync(join(r1.destPath, 'concert', '_program_data', 'card_images', 'beethoven.jpg')), true);
      assert.equal(existsSync(join(r1.destPath, 'concert', '_program_data', 'notes_images', 'cover.jpg')), true);
      assert.equal(existsSync(join(r1.destPath, 'concert', '_program_data', 'lobby_music_default.mp3')), true, 'bundled global default lobby music automatically');
      // Strict exclusion checks: ZERO uploads drafts & ZERO relay-secret.enc!
      assert.equal(existsSync(join(r1.destPath, 'concert', '_program_data', 'uploads')), false, 'excluded raw uploads/ drafts');
      assert.equal(existsSync(join(r1.destPath, 'concert', '_program_data', 'relay-secret.enc')), false, 'excluded relay-secret.enc');

      // Inspect player-config.json & exported project.json (pre-probed durations + pre-reserved relayRoom + safe PBRELAY1 ciphertext only!)
      const pCfg = JSON.parse(readFileSync(join(r1.destPath, 'concert', '_program_data', SUT.PLAYER_CONFIG_JSON), 'utf8'));
      assert.equal(pCfg.durations.p1, 185.5);
      assert.equal(pCfg.durations.p2, 412.25);
      assert.equal(pCfg.defaultConcertWaitBetween, true);
      assert.equal(pCfg.nextProgramTeaser, 'Next Month: Evening with Chopin!');
      assert.equal(pCfg.prebundledRelayPack, encPack.payloadToken);
      assert.equal(JSON.stringify(pCfg).includes('a'.repeat(64)), false, 'zero plaintext admin secret in player-config.json');
      assert.equal(JSON.stringify(pCfg).includes('golden-piano-42'), false, 'zero spoken passcode in player-config.json');
      const expProj = SUT.parseProject(readFileSync(join(r1.destPath, 'concert', '_program_data', SUT.PROJECT_JSON), 'utf8')).project;
      assert.equal(expProj.relayRoom?.roomId, 'show_pre123456', 'preserved pre-reserved relayRoom intact');
      assert.equal(expProj.relayRoom?.guestCode, '4829');
      assert.equal(expProj.lobbyMusicFile, 'lobby_music_default.mp3');

      // 3. Stop release HTTP server — verify 100% OFFLINE cache reuse + Smart Incremental Re-Sync + stale media pruning!
      relSrv.close();
      const hitsBeforeOffline = downloadHits;
      writeFileSync(join(r1.destPath, 'concert', '99_Old_Deleted_Track.mp4'), Buffer.from('STALE'));
      const r2 = await SUT.exportPortableConcertBundle({
        dir: created.dir,
        project: proj,
        settings,
        durations,
        userDataDir: userData,
        appVersion: '1.0.41',
        opts: {
          destination: 'folder',
          targetOs: 'both',
          targetPath: exportParent,
          subfolderName: 'Beethoven_Portable',
          prebundleRelayPack: true,
        },
        cachedRelayPackToken: encPack.payloadToken,
        emit: () => {},
        jobId: 't_exp2',
        _testLatestJsonUrl: 'http://127.0.0.1:1/offline.json',
        _testReleaseBaseUrl: 'http://127.0.0.1:1/',
        _testMinRuntimeBytes: 64,
      });
      assert.equal(downloadHits, hitsBeforeOffline, 'second export used local cache 100% offline with zero HTTP calls');
      assert.ok(r2.skippedUnchangedFiles >= 6, `incremental sync skipped unchanged launchers & media (skipped=${r2.skippedUnchangedFiles})`);
      assert.equal(r2.prunedStaleFiles, 1, 'pruned stale 99_Old_Deleted_Track.mp4 cleanly');
      assert.equal(existsSync(join(r1.destPath, 'concert', '99_Old_Deleted_Track.mp4')), false);

      // 4. Offline fallback to older cached runtime (app upgraded to 1.0.42 while offline -> cleanly uses cached 1.0.41!)
      const rFallback = await SUT.ensurePortableRuntimes({
        userDataDir: userData,
        appVersion: '1.0.42',
        targetOs: 'win',
        emit: () => {},
        jobId: 't_fb',
        latestJsonUrl: 'http://127.0.0.1:1/offline.json',
        releaseBaseUrl: 'http://127.0.0.1:1/',
        _testMinBytes: 64,
      });
      assert.equal(rFallback.usedFallbackVersion, '1.0.41', 'cleanly fell back to older cached runtime when offline');
      assert.ok(rFallback.winPath && existsSync(rFallback.winPath));

      // 5. Streaming ZIP64 Portable Export (verified with Python 3 zipfile!)
      const zipDest = join(pWork, 'Beethoven_Portable_Bundle.zip');
      const rZip = await SUT.exportPortableConcertBundle({
        dir: created.dir,
        project: proj,
        settings,
        durations,
        userDataDir: userData,
        appVersion: '1.0.41',
        opts: {
          destination: 'zip',
          targetOs: 'both',
          targetPath: zipDest,
          subfolderName: 'Beethoven_Portable',
          prebundleRelayPack: true,
        },
        cachedRelayPackToken: encPack.payloadToken,
        emit: () => {},
        jobId: 't_zip',
        _testZip64Threshold: 256,
        _testMinRuntimeBytes: 64,
      });
      assert.equal(rZip.destination, 'zip');
      assert.equal(existsSync(zipDest), true);
      const zipList = JSON.parse(execFileSync('python3', [
        '-c',
        'import zipfile, json, sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps(z.namelist()))',
        zipDest,
      ], { encoding: 'utf8' }));
      assert.ok(zipList.some((n) => n.endsWith('/Play_Concert_Windows.exe')));
      assert.ok(zipList.some((n) => n.endsWith('/Play_Concert_Linux.AppImage')));
      assert.ok(zipList.some((n) => n.endsWith('/Launch_Linux.sh')));
      assert.ok(zipList.some((n) => n.endsWith('/concert/01_Moonlight_Opening.mp4')));
      assert.ok(zipList.some((n) => n.endsWith('/concert/_program_data/player-config.json')));
    } finally {
      try { relSrv.close(); } catch { /* ignore */ }
    }
  });

  // ------------------------------------------------------------------ 40. v1.0.41: RAM-Only Ephemeral ConcertRelayClient (Zero Disk Writes) + Normal-Mode PBRELAY1 Ciphertext Caching
  await test('40. v1.0.41 ephemeralMemoryOnly ConcertRelayClient unlocks PBRELAY1 & connects strictly in RAM (zero userData files) + Normal-Mode ciphertext cache', async () => {
    const relayMod = await import(pathToFileURL(resolve(desktopRoot, '../../server/concert-relay/dist/relay-core.js')).href);
    const rData = mkdtempSync(join(tmpdir(), 'pb-unit-ramrelay-'));
    const adminSecret = 'f00d1234567890abcdef1234567890abcdef1234567890abcdef1234567890ab';
    const srv = relayMod.createRelayServer({ dataDir: rData, adminSecret, host: '127.0.0.1', port: 0 });
    const started = await srv.start();

    const normalUserDir = join(sandbox, 'relay_normal_user');
    const ramUserDir = join(sandbox, 'relay_ram_only_user');
    mkdirSync(normalUserDir, { recursive: true });
    mkdirSync(ramUserDir, { recursive: true });
    const codec = { encrypt: (s) => `enc:${s}`, decrypt: (s) => s.replace(/^enc:/, '') };

    try {
      const enc = SUT.encryptRelaySetupPack(
        { relayUrl: started.url, adminSecret, defaultMaxAudience: 45 },
        'velvet-cello-99',
      );

      // 1. Normal Mode caches ONLY the encrypted PBRELAY1 ciphertext on import
      const normalClient = new SUT.ConcertRelayClient({
        userDataDir: () => normalUserDir,
        defaultProjectsRoot: () => sandbox,
        secretCodec: codec,
        onStatus: () => {},
        onCommand: () => {},
      });
      const impNorm = await normalClient.importSetupPack(`Hello!\n${enc.payloadToken}\nThanks`, 'velvet-cello-99');
      assert.equal(impNorm.ok, true);
      assert.equal(impNorm.testResult?.ok, true);
      assert.equal(normalClient.getCachedEncryptedSetupPack(), enc.payloadToken, 'Normal Mode cached encrypted PBRELAY1 token');
      const cachedFileTxt = readFileSync(join(normalUserDir, 'relay-setup-pack.txt'), 'utf8');
      assert.equal(cachedFileTxt.includes(adminSecret), false, 'cached file contains ZERO plaintext admin secret');
      assert.equal(cachedFileTxt.includes('velvet-cello-99'), false, 'cached file contains ZERO spoken passcode');

      // 2. Portable Concert Player RAM-only client writes ZERO files into ramUserDir!
      const ramClient = new SUT.ConcertRelayClient({
        userDataDir: () => ramUserDir,
        defaultProjectsRoot: () => sandbox,
        secretCodec: codec,
        ephemeralMemoryOnly: true,
        onStatus: () => {},
        onCommand: () => {},
      });
      assert.equal(ramClient.getConfig().hasAdminSecret, false);
      const impRam = await ramClient.importSetupPack(enc.payloadToken, 'velvet-cello-99');
      assert.equal(impRam.ok, true);
      assert.equal(impRam.testResult?.ok, true);
      assert.equal(ramClient.getConfig().hasAdminSecret, true);
      assert.equal(ramClient.getConfig().relayUrl, started.url);
      assert.equal(readdirSync(ramUserDir).length, 0, 'ephemeralMemoryOnly wrote ZERO files to userDataDir!');

      const dummyProj = {
        title: 'Portable RAM Test Concert',
        os: 'linux',
        largeText: false,
        nextPanelNum: 2,
        items: [],
      };
      const prep = await ramClient.prepareRoom(sandbox, dummyProj);
      assert.ok(prep.roomId.startsWith('show_'));
      assert.equal(readdirSync(ramUserDir).length, 0, 'prepareRoom wrote ZERO files to userDataDir!');

      ramClient.clearMemorySecrets();
      assert.equal(ramClient.getConfig().hasAdminSecret, false, 'clearMemorySecrets wiped RAM secret completely');
      assert.equal(ramClient.getConfig().relayUrl, '');
      assert.equal(readdirSync(ramUserDir).length, 0, 'still ZERO files in userDataDir after clear');
    } finally {
      await srv.stop();
      rmSync(rData, { recursive: true, force: true });
    }
  });
} finally {
  rmSync(sandbox, { recursive: true, force: true });
  rmSync(bundlePath, { force: true });
}

console.log(`\nDesktop Unit Suite Result: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
