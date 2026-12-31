// Exhaustive unit + reference-verifier tests for Program Builder (#/program) & shared Subtle Indian English voices.
// Verifies: Kokoro subtle Indian style vectors & blendStyle math, splitSpeechPauses, on-demand HF voice specs,
// serial numbering (01_..30_..105_), stable intermediate clip matching across reorders, .docx ZIP/XML import,
// rich HTML -> narration, stateless .suprogram.json round-trip (with bundled .bat/.sh, zero media), .m3u playlists,
// REAL yt-dlp CLI parsing (tests/lib/ytdlp_check.py), bash -n syntax, Windows .bat CRLF, and REAL ffmpeg 6.1.1 stitching!
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';

function makeSampleDocx() {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Evening Programme</w:t></w:r></w:p>
    <w:p>
      <w:r><w:rPr><w:b/></w:rPr><w:t>Welcome friends</w:t></w:r>
      <w:r><w:t> to our </w:t></w:r>
      <w:r><w:rPr><w:i/></w:rPr><w:t>musical</w:t></w:r>
      <w:r><w:t> night.</w:t></w:r>
    </w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First classic song</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Second classic song</w:t></w:r></w:p>
  </w:body>
</w:document>`;
  return zipSync({ 'word/document.xml': strToU8(xml) });
}

export default async ({ ok, eq }, { load }) => {
  const { VOICES, voiceById, blendStyle, splitSpeechPauses } = await load('/src/lib/voices.ts');
  const {
    createEmptyProject,
    createExampleProject,
    createItem,
    isPlayableKind,
    makeClipRow,
    itemFilename,
    stableClipFilename,
    stableStitchedFilename,
    matchUploadedClips,
    needsAudioProcessing,
    needsVideoProcessing,
    richHtmlToNarration,
    countNarrationWords,
    estimateNarrationSeconds,
    extractUploadedDocumentToHtml,
    serializeProject,
    parseProject,
    buildM3uPlaylist,
  } = await load('/src/lib/program.ts');
  const {
    buildItemScriptPlan,
    buildMasterScriptPlan,
    buildBundledScriptsSnapshot,
    buildAudioStitchArgs,
    buildVideoStitchArgs,
    renderWindowsBat,
    renderLinuxSh,
    renderSetupWindowsBat,
    renderSetupLinuxSh,
  } = await load('/src/lib/program-scripts.ts');
  const {
    computeContiguousSerialPlan,
    buildOrderOfProgramRows,
    buildSegmentNotesEntries,
    buildProgramOrderTxt,
    renderProgramHandoutHtml,
    renderPresenterCueSheetHtml,
    renderRepertoireArchiveHtml,
  } = await load('/src/lib/program-notes.ts');
  const { formatWhatsAppListeningLinks } = await load('/src/lib/program-desktop.ts');
  // ---- 1. New Polished Subtle Indian English Voices & On-Demand HF Voices ----
  const subtleIds = ['in_ananya', 'in_meera', 'in_vikram', 'in_rohan'];
  for (const id of subtleIds) {
    const v = voiceById(id);
    ok(Boolean(v && v.engine === 'kokoro' && v.blend), `subtle Indian voice ${id} registered with Kokoro blend`);
    ok(existsSync(join(process.cwd(), 'public/models/kokoro/voices', `${v.blend.base}.bin`)), `base voice file present for ${id}`);
    ok(existsSync(join(process.cwd(), 'public/models/kokoro/voices', `${v.blend.accent}.bin`)), `accent voice file present for ${id}`);
  }
  for (const id of ['in_kusal_hf', 'in_spicor_hf']) {
    const v = voiceById(id);
    ok(Boolean(v && v.engine === 'piper' && v.remote?.modelUrl.startsWith('https://huggingface.co/')), `on-demand HF voice ${id} configured`);
  }
  ok(VOICES.some(([g]) => /Polished/.test(g)), 'Polished subtle Indian English group present in VOICES');

  const blended = blendStyle(new Float32Array([10, 20, 30]), new Float32Array([0, 10, 60]), 0.3);
  ok(Math.abs(blended[0] - 7) < 1e-5 && Math.abs(blended[1] - 17) < 1e-5 && Math.abs(blended[2] - 39) < 1e-5, 'blendStyle computes exact (1-w)*base + w*accent');

  const segs = splitSpeechPauses('Good evening. [[pause:2]] Welcome friends! [pause 1.5s] Enjoy.');
  eq(segs.length, 5, 'splitSpeechPauses splits text & inline pause markers');
  eq(segs[1].kind === 'pause' ? segs[1].seconds : 0, 2, 'parses [[pause:2]] -> 2s');
  eq(segs[3].kind === 'pause' ? segs[3].seconds : 0, 1.5, 'parses [pause 1.5s] -> 1.5s');

  // ---- 2. Live Serial Numbering (2-digit, 30-item, 3-digit) & Stable Matching Across Reorders ----
  const ex = createExampleProject('windows');
  eq(itemFilename(0, 3, ex.items[0]), '01_Welcome_Note.mp3', '01_Welcome_Note.mp3 formatted cleanly');
  eq(itemFilename(1, 3, ex.items[1]), '02_Pause_5s.mp3', '02_Pause_5s.mp3 formatted cleanly');
  eq(itemFilename(2, 3, ex.items[2]), '03_Opening_Melody.mp4', '03_Opening_Melody.mp4 formatted cleanly');

  const weird = createItem('mp3', 9);
  weird.title = 'My: "Best" <Song> / 100% ? *';
  eq(itemFilename(0, 105, weird), '001_My_Best_Song_100.mp3', '3-digit padding for 105 items + FAT32-safe sanitization');

  // Simulate 28-item program where p3 is moved from index 2 to index 26
  const bigProj = createEmptyProject('linux');
  for (let i = 1; i <= 28; i++) {
    const k = i % 3 === 0 ? 'mp4' : i % 3 === 2 ? 'pause' : 'mp3';
    const it = createItem(k, i);
    if (k === 'mp4') {
      it.title = `Classic Video ${i}`;
      it.clips = [makeClipRow(`p${i}_c1`), makeClipRow(`p${i}_c2`)];
    }
    bigProj.items.push(it);
  }
  const origClip1 = stableClipFilename(bigProj.items[2], 0);
  const origClip2 = stableClipFilename(bigProj.items[2], 1);
  eq(origClip1, 'p3_Classic_Video_3_clip1.mp4', 'stable clip filename uses permanent panel ID p3');
  const [moved] = bigProj.items.splice(2, 1);
  bigProj.items.splice(25, 0, moved);
  eq(itemFilename(25, 28, moved), '26_Classic_Video_3.mp4', 'final output renumbers live to 26_Classic_Video_3.mp4');
  const match = matchUploadedClips(bigProj.items, [origClip1, origClip2, stableStitchedFilename(bigProj.items[5]), 'random.txt']);
  eq(match.matched.length, 3, 'matches reordered p3 clips AND _joined.mp4 file cleanly across 28 items');
  eq(match.matched[0].itemId, 'p3', 'reordered p3 clip 1 still matches p3');
  eq(match.matched[1].clipIndex, 1, 'reordered p3 clip 2 matches slot 1');
  eq(match.matched[2].clipIndex, 'joined', '_joined file matches joined slot');
  eq(match.unmatched.length, 1, 'unrelated file reported as unmatched');

  // Pass-through vs processing logic
  const upMp3 = createItem('mp3', 1); upMp3.mp3Source = 'upload';
  ok(!needsAudioProcessing(upMp3, 1), 'ready-made uploaded MP3 uses instant pass-through by default');
  upMp3.audioPolishEnabled = true;
  ok(needsAudioProcessing(upMp3, 1), 'enabling polish on uploaded MP3 triggers processing');
  const upMp4 = createItem('mp4', 2); upMp4.mp4Source = 'upload';
  ok(!needsVideoProcessing(upMp4, 1), 'ready-made uploaded MP4 uses instant pass-through by default');

  // ---- 3. Word (.docx) & Text Import + Rich HTML -> Narration ----
  const docxHtml = extractUploadedDocumentToHtml(makeSampleDocx(), 'speech.docx');
  ok(docxHtml.includes('<h2>Evening Programme</h2>') && docxHtml.includes('<strong>Welcome friends</strong>') && docxHtml.includes('<em>musical</em>') && docxHtml.includes('<li>First classic song</li>'), 'extracts headings, bold, italic & bullets from real .docx');

  const txtHtml = extractUploadedDocumentToHtml(strToU8('# Opening\n\nHello everyone!'), 'notes.md');
  ok(txtHtml.includes('<h3>Opening</h3>') && txtHtml.includes('<p>Hello everyone!</p>'), 'imports Markdown/text cleanly');

  let docRejected = false;
  try { extractUploadedDocumentToHtml(new Uint8Array([1, 2, 3]), 'old.doc'); } catch { docRejected = true; }
  ok(docRejected, 'rejects legacy binary .doc with helpful message');

  const nar = richHtmlToNarration('<h3>Intro</h3><p><strong>Hello</strong> <span data-pause="2">2s pause</span> world.</p>');
  ok(nar.includes('Intro.') && nar.includes('[[pause:2]]') && nar.includes('Hello'), `richHtmlToNarration preserves heading pause & inline [[pause:2]] (got "${nar}")`);
  eq(countNarrationWords(nar), 3, 'counts spoken words excluding pause markers');
  ok(estimateNarrationSeconds(nar, 1) >= 3, 'estimates narration duration including pause seconds');

  // ---- 4. Stateless Single-File Project Export/Import (with Bundled Scripts) & M3U ----
  const scriptsSnap = buildBundledScriptsSnapshot(ex);
  ok(Boolean(scriptsSnap.masterWindowsBat && scriptsSnap.masterLinuxSh && scriptsSnap.perPanel?.p3?.windowsBat), 'bundled scripts snapshot includes master & per-panel Windows/Linux scripts');
  const exportedJson = serializeProject(ex, scriptsSnap);
  ok(exportedJson.length < 25000 && !exportedJson.includes('data:audio') && !exportedJson.includes('data:video'), 'exported .suprogram.json is tiny and stateless (zero raw MP3/MP4 blobs)');
  const reimported = parseProject(exportedJson);
  eq(reimported.project.title, ex.title, 're-imported project preserves title');
  eq(reimported.project.items.length, 3, 're-imported project preserves all 3 items');
  eq(reimported.project.items[2].clips.length, 2, 're-imported project preserves all YouTube clip rows');
  ok(Boolean(reimported.scripts?.masterWindowsBat), 're-imported project retains bundled scripts snapshot');

  let badProjErr = false;
  try { parseProject('{"not":"superutils"}'); } catch { badProjErr = true; }
  ok(badProjErr, 'rejects invalid project JSON cleanly');

  const m3u = buildM3uPlaylist(ex.items);
  ok(m3u.startsWith('#EXTM3U\n') && m3u.includes('01_Welcome_Note.mp3') && m3u.includes('02_Pause_5s.mp3') && m3u.includes('03_Opening_Melody.mp4'), 'M3U playlist lists exact serial filenames in order');

  // ---- 5. YouTube Script Generation (Whole, First-N, Range, Multi-URL, MP4 & MP3) + Real yt-dlp Check ----
  const multiMp4 = createItem('mp4', 10);
  multiMp4.title = 'Concert Highlights';
  multiMp4.mp4Source = 'youtube';
  multiMp4.stitchOnPc = true;
  multiMp4.clips = [
    makeClipRow('c1', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', mode: 'whole' }),
    makeClipRow('c2', { url: '', mode: 'from-start', firstSeconds: 45 }),
    makeClipRow('c3', { url: 'https://youtu.be/jNQXAC9IVRw', mode: 'range', startText: '0:05', endText: '0:18' }),
  ];
  const ytMp3 = createItem('mp3', 11);
  ytMp3.title = 'Classic Song Audio';
  ytMp3.mp3Source = 'youtube';
  ytMp3.clips = [
    makeClipRow('a1', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', mode: 'range', startText: '0:10', endText: '1:10' }),
    makeClipRow('a2', { url: '', mode: 'whole' }),
  ];

  const mp4Plan = buildItemScriptPlan(multiMp4);
  const mp3Plan = buildItemScriptPlan(ytMp3);
  eq(mp4Plan.problems.length, 0, 'multi-mode MP4 plan has 0 validation problems');
  eq(mp4Plan.cmds.length, 4, '3 yt-dlp clips + 1 PC ffmpeg stitch command');
  eq(mp3Plan.problems.length, 0, 'multi-mode MP3 plan has 0 validation problems');
  eq(mp3Plan.cmds.length, 2, '2 yt-dlp MP3 audio extraction commands');

  // Validate every single yt-dlp command with REAL yt-dlp Python parser if YTDLP_PYTHON is available
  const py = process.env.YTDLP_PYTHON || '/home/dastoor/.local/share/superutils-venv/bin/python';
  const checker = join(process.cwd(), 'tests/lib/ytdlp_check.py');
  if (existsSync(py) && existsSync(checker)) {
    const allYtCmds = [...mp4Plan.cmds, ...mp3Plan.cmds].filter((c) => c.tool === 'yt-dlp');
    const out = execFileSync(py, [checker], { input: JSON.stringify({ cmds: allYtCmds.map((c) => c.args) }), encoding: 'utf8' });
    const parsed = JSON.parse(out);
    ok(!parsed.missing && Array.isArray(parsed.results) && parsed.results.length === allYtCmds.length, `real yt-dlp ${parsed.version} verified all ${allYtCmds.length} commands`);
    parsed.results.forEach((r, i) => {
      ok(!r.error, `yt-dlp cmd ${i + 1} valid: ${r.error || r.filename}`);
    });
  }

  // ---- 6. bash -n syntax validation, Windows .bat CRLF validation & REAL ffmpeg 6.1.1 Execution ----
  const dir = mkdtempSync(join(tmpdir(), 'su-prog-unit-'));
  try {
    const sh1 = renderLinuxSh(mp4Plan.cmds, 'Concert Highlights');
    const sh2 = renderSetupLinuxSh();
    writeFileSync(join(dir, 'run.sh'), sh1);
    writeFileSync(join(dir, 'setup.sh'), sh2);
    execFileSync('bash', ['-n', join(dir, 'run.sh')]);
    execFileSync('bash', ['-n', join(dir, 'setup.sh')]);
    ok(true, 'bash -n passed on generated Linux .sh & setup-linux.sh scripts');

    const bat1 = renderWindowsBat(mp4Plan.cmds, 'Concert Highlights');
    const bat2 = renderSetupWindowsBat();
    ok(bat1.includes('\r\n') && bat1.includes('chcp 65001') && bat1.includes('Program_Clips') && bat1.includes('pause'), 'Windows .bat has CRLF, UTF-8 codepage, Program_Clips folder & pause');
    ok(bat2.includes('\r\n') && bat2.includes('yt-dlp'), 'Windows setup .bat valid');

    // Real ffmpeg execution on synthetic 2s clips when ffmpeg is present on PATH (local + CI runners with ffmpeg)
    const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
    if (hasFfmpeg) {
      const v1 = join(dir, 'v1.mp4');
      const v2 = join(dir, 'v2.mp4');
      const a1 = join(dir, 'a1.mp3');
      const a2 = join(dir, 'a2.mp3');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=2:r=30', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', v1], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=green:s=320x240:d=2:r=30', '-f', 'lavfi', '-i', 'sine=frequency=523:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', v2], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5', '-c:a', 'libmp3lame', a1], { stdio: 'ignore' });
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=1.5', '-c:a', 'libmp3lame', a2], { stdio: 'ignore' });

      const outMp4 = join(dir, 'stitched.mp4');
      const vArgs = buildVideoStitchArgs([v1, v2], outMp4, {
        ...multiMp4.videoPolish,
        titleCard: { enabled: false, title: '', subtitle: '', durationSec: 3, theme: 'dark' },
        transition: 'crossfade',
        transitionSec: 0.5,
        evenVolume: true,
        fadeInOut: true,
      }, { clipDurations: [2, 2] });
      execFileSync('ffmpeg', vArgs, { stdio: 'ignore' });
      const vBytes = readFileSync(outMp4);
      ok(vBytes.length > 5000 && vBytes.subarray(4, 8).toString() === 'ftyp', `real ffmpeg stitched 2 MP4 clips with crossfade + loudnorm (${vBytes.length} B)`);

      const outMp3 = join(dir, 'stitched.mp3');
      const aArgs = buildAudioStitchArgs([a1, a2], outMp3, {
        ...ytMp3.audioPolish,
        crossfadeSeconds: 0.4,
        evenVolume: true,
        fadeInOut: true,
        soundPreset: 'warm',
      });
      execFileSync('ffmpeg', aArgs, { stdio: 'ignore' });
      const aBytes = readFileSync(outMp3);
      ok(aBytes.length > 4000, `real ffmpeg stitched 2 MP3 clips with crossfade + warm preset (${aBytes.length} B)`);
    }

    // ---- 7. Concert Auto-Pause Marker ('stop') — Zero File, Zero Serial Gap, Cue Sheet Highlight ----
    const stopProj = createEmptyProject('windows');
    stopProj.title = 'Concert With Auto-Pause';
    const sp1 = createItem('mp3', 1); sp1.title = 'Opening';
    const spStop = createItem('stop', 2); spStop.title = 'Pause & Introduce Chopin'; spStop.speakingNotes = 'Mention 1831 Paris debut';
    const sp2 = createItem('mp4', 3); sp2.title = 'Chopin Nocturne';
    stopProj.items = [sp1, spStop, sp2];
    stopProj.nextPanelNum = 4;

    eq(isPlayableKind('stop'), false, 'Concert Auto-Pause marker is non-playable (creates no MP3/MP4 file)');
    const stopPlan = computeContiguousSerialPlan(stopProj.items, true);
    eq(stopPlan.has(spStop.id), false, 'Concert Auto-Pause marker receives no numbered file');
    eq(stopPlan.get(sp1.id)?.fileName, '01_Opening.mp3', 'item before Auto-Pause stays 01_');
    eq(stopPlan.get(sp2.id)?.fileName, '02_Chopin_Nocturne.mp4', 'item after Auto-Pause stays 02_ with zero gap');

    const roundTrippedStop = parseProject(serializeProject(stopProj)).project;
    eq(roundTrippedStop.items[1].kind, 'stop', 'serializeProject / parseProject preserves kind: stop');
    eq(roundTrippedStop.items[1].title, 'Pause & Introduce Chopin', 'serializeProject / parseProject preserves Auto-Pause title');

    const oopRows = buildOrderOfProgramRows(stopProj);
    eq(oopRows.length, 2, 'Audience Order of Program omits Concert Auto-Pause marker');
    const orderTxt = buildProgramOrderTxt(stopProj);
    ok(orderTxt.includes('[CONCERT AUTO-PAUSE] Pause & Introduce Chopin (no file on USB)'), 'Program_Order.txt marks Concert Auto-Pause clearly as non-file cue');
    const cueHtml = renderPresenterCueSheetHtml(stopProj);
    ok(cueHtml.includes('PAUSE') && cueHtml.includes('AUTO-PAUSE SHOW') && cueHtml.includes('1831 Paris debut'), '16pt Presenter Cue Sheet highlights Concert Auto-Pause marker and speaking notes');

    // ---- 8. v1.0.9 Polish Pack: Record Voice source, Lobby Music fields, Minimal WhatsApp Links & Repertoire HTML ----
    stopProj.lobbyMusicFile = 'lobby_music.mp3';
    stopProj.lobbyMusicEnabled = true;
    stopProj.lobbyMusicVolume = 0.25;
    sp1.mp3Source = 'record';
    sp2.artist = 'Frédéric Chopin';
    sp2.clips = [makeClipRow('c1', { url: 'https://www.youtube.com/watch?v=ZPdk5GaIDjo' })];
    const rt9 = parseProject(serializeProject(stopProj)).project;
    eq(rt9.items[0].mp3Source, 'record', 'serializeProject / parseProject preserves mp3Source: record');
    eq(rt9.lobbyMusicFile, 'lobby_music.mp3', 'serializeProject / parseProject preserves lobbyMusicFile');
    eq(rt9.lobbyMusicVolume, 0.25, 'serializeProject / parseProject preserves lobbyMusicVolume');

    const waLinks = formatWhatsAppListeningLinks(rt9);
    ok(
      waLinks.startsWith('*Concert With Auto-Pause*')
        && waLinks.includes('1. Chopin Nocturne — Frédéric Chopin')
        && waLinks.includes('https://www.youtube.com/watch?v=ZPdk5GaIDjo')
        && !waLinks.includes('Opening')
        && !waLinks.includes('Thank you'),
      'formatWhatsAppListeningLinks outputs minimal Concert Title + numbered YouTube links only',
    );

    const archHtml = renderRepertoireArchiveHtml({
      totalConcerts: 1,
      totalUniquePieces: 1,
      totalAttendedSeats: 24,
      concerts: [{ dir: '/tmp/c1', title: 'Concert With Auto-Pause', eventDate: '2026-12-23', venue: 'Oak Room', segmentCount: 3, musicCount: 2, confirmedSeats: 26, attendedSeats: 24 }],
      pieces: [{ title: 'Chopin Nocturne', artist: 'Frédéric Chopin', kind: 'mp4', timesPlayed: 1, dates: [{ date: '2026-12-23', projectTitle: 'Concert With Auto-Pause', projectDir: '/tmp/c1', itemId: 'p3' }] }],
    });
    ok(archHtml.includes('My Repertoire') && archHtml.includes('Chopin Nocturne'), 'renderRepertoireArchiveHtml builds printable repertoire report');

    // ---- 9. v1.0.11 Per-Segment Printed Booklet Notes (100% separate from Display Cards, omits pauses & markers) ----
    const noteProj = createEmptyProject('windows');
    noteProj.title = 'Classical Stories';
    const np1 = createItem('mp3', 1); np1.title = 'Moonlight Sonata'; np1.artist = 'Beethoven';
    np1.programNoteHtml = '<p>Beethoven dedicated this sonata to Countess Giulietta Guicciardi in 1801.</p><p>Notice the serene triplets in the opening movement.</p>';
    const npPause = createItem('pause', 2, { pauseSeconds: 5 }); npPause.programNoteHtml = '<p>Should never appear</p>';
    const npStop = createItem('stop', 3); npStop.title = 'Tea Break'; npStop.programNoteHtml = '<p>Should never appear</p>';
    const npBlank = createItem('mp3', 4); npBlank.title = 'Short Intro'; // no booklet note
    const npVid = createItem('mp4', 5); npVid.title = 'Vivaldi Winter'; npVid.artist = 'Antonio Vivaldi';
    npVid.programNoteHtml = '<figure><img src="notes-img://vivaldi.jpg" alt="Vivaldi" /></figure><p>Vivid musical snowstorm depicting icy winds.</p>';
    noteProj.items = [np1, npPause, npStop, npBlank, npVid];
    noteProj.nextPanelNum = 6;
    noteProj.notes = { subtitle: '', presenterName: 'Host', bodyHtml: '<p>Welcome all.</p>', includeOrderOfProgram: true, includeSegmentNotes: true, paperSize: 'A4', layout: 'standard' };

    const rtNotes = parseProject(serializeProject(noteProj)).project;
    ok(rtNotes.items[0].programNoteHtml?.includes('Giulietta Guicciardi'), 'serializeProject / parseProject preserves verbose programNoteHtml on mp3');
    eq(rtNotes.items[1].programNoteHtml, undefined, 'parseProject drops programNoteHtml on pause segments');
    eq(rtNotes.items[2].programNoteHtml, undefined, 'parseProject drops programNoteHtml on stop segments');
    eq(rtNotes.items[0].displayCards, undefined, 'adding programNoteHtml never creates on-screen displayCards or turns mp3 into mp4');

    const entries = buildSegmentNotesEntries(rtNotes);
    eq(entries.length, 2, 'buildSegmentNotesEntries includes ONLY Audio/Video segments with text or photo');
    eq(entries[0].serial, '01', 'first entry serial matches Order of Program (01)');
    eq(entries[0].title, 'Moonlight Sonata', 'first entry uses exact Segment Name');
    eq(entries[1].serial, '04', 'video entry serial matches Order of Program (04, counting 01 mp3, 02 pause, 03 blank mp3, 04 mp4)');
    eq(entries[1].title, 'Vivaldi Winter', 'video entry uses exact Segment Name');

    const htmlWithSeg = renderProgramHandoutHtml(rtNotes, { resolveImageUrl: (f) => `resolved://${f}` });
    ok(
      htmlWithSeg.includes('Notes on the Program')
        && htmlWithSeg.includes('Moonlight Sonata')
        && htmlWithSeg.includes('Giulietta Guicciardi')
        && htmlWithSeg.includes('resolved://vivaldi.jpg')
        && !htmlWithSeg.includes('Should never appear'),
      'renderProgramHandoutHtml appends Notes on the Program cards with resolved photos and omits pauses/markers',
    );
    rtNotes.notes.includeSegmentNotes = false;
    const htmlWithoutSeg = renderProgramHandoutHtml(rtNotes);
    ok(!htmlWithoutSeg.includes('Notes on the Program') && !htmlWithoutSeg.includes('Giulietta Guicciardi'), 'includeSegmentNotes: false cleanly omits appended segment notes');
    ok(archHtml.includes('My Repertoire &amp; Past Concerts Archive') && archHtml.includes('24 attended') && archHtml.includes('Chopin Nocturne'), 'renderRepertoireArchiveHtml renders Past Concerts & Repertoire tables cleanly');

    // ---- 10. v1.0.17: All 31 Input->Output Segment Types, Card Visibility Matrix, Building-Block DAG & yt-dlp .%(ext)s Fix ----
    const {
      SEGMENT_GROUP_META,
      SEGMENT_TYPE_CATALOG,
      createItemOfSegmentType,
      applySegmentTypeToItem,
      getSegmentTypeId,
      wouldCreateSegmentCycle,
      getTopologicalBuildOrder,
      computeSegmentFingerprintsMap,
      evaluateSegmentBuildStatus,
      evaluateProjectBuildStatus,
      DESKTOP_TUTORIAL_CATALOG,
    } = await load('/src/lib/program-desktop.ts');
    const {
      supportsOnScreenDisplayCards,
      supportsPrintedBookletNote,
      getBuildingBlockSourceIds,
    } = await load('/src/lib/program.ts');

    eq(SEGMENT_GROUP_META.length, 4, 'exactly 4 calm grouped toolbar menus (Audio, Video, Audio→Visual, Pause/Stage)');
    eq(SEGMENT_TYPE_CATALOG.length, 27, 'exactly 27 single-clip Input->Output segment types');
    eq(DESKTOP_TUTORIAL_CATALOG.length, 33, '33 synced tutorials (6 core + 27 per-segment-type)');

    // Verify all 27 types round-trip cleanly through serializeProject -> parseProject
    const all27Proj = createEmptyProject('linux');
    all27Proj.title = 'All 27 Types Round-Trip';
    let onScreenCount = 0;
    let bookletCount = 0;
    for (let idx = 0; idx < SEGMENT_TYPE_CATALOG.length; idx++) {
      const spec = SEGMENT_TYPE_CATALOG[idx];
      const it = createItemOfSegmentType(spec.id, idx + 1);
      eq(getSegmentTypeId(it), spec.id, `createItemOfSegmentType(${spec.id}) resolves back to ${spec.id}`);
      if (supportsOnScreenDisplayCards(it)) onScreenCount++;
      if (supportsPrintedBookletNote(it)) bookletCount++;
      ok(DESKTOP_TUTORIAL_CATALOG.some((t) => t.id === spec.tutorialId), `tutorial ${spec.tutorialId} registered for ${spec.id}`);
      all27Proj.items.push(it);
    }
    eq(onScreenCount, 14, 'Live On-Screen Display Cards enabled on exact 14 types (9 Audio + 5 real motion Video)');
    eq(bookletCount, 22, 'Printed Program Booklet Notes enabled on exact 22 content types (hidden on pause/stop/slide/countdown/curtain)');

    // Verify all 27 types survive serializeProject -> parseProject cleanly
    const all27Rt = parseProject(serializeProject(all27Proj)).project;
    eq(all27Rt.items.length, 27, 'serializeProject/parseProject preserves all 27 segment types');
    for (let idx = 0; idx < SEGMENT_TYPE_CATALOG.length; idx++) {
      eq(getSegmentTypeId(all27Rt.items[idx]), SEGMENT_TYPE_CATALOG[idx].id, `round-tripped type #${idx + 1} stays ${SEGMENT_TYPE_CATALOG[idx].id}`);
    }

    // Multi-clip YouTube item preserves its chosen segment type calmly (Decision A2: NEVER auto-switches mp4:youtube!)
    const legacyYtProj = createEmptyProject('linux');
    const legacyYt = createItem('mp4', 1);
    legacyYt.mp4Source = 'youtube';
    legacyYt.clips = [makeClipRow('c1', { url: 'https://youtu.be/dQw4w9WgXcQ' }), makeClipRow('c2', { url: 'https://youtu.be/jNQXAC9IVRw' })];
    legacyYtProj.items = [legacyYt];
    const preservedLegacy = parseProject(serializeProject(legacyYtProj)).project;
    eq(preservedLegacy.items[0].mp4Source, 'youtube', '2-clip YouTube item keeps chosen mp4:youtube segment type intact across round-trip');
    eq(preservedLegacy.items[0].clips.length, 2, '2-clip YouTube item preserves both clips cleanly');

    // Verify buildItemScriptPlan outputs .%(ext)s template (preventing .mp3.mp3 bug!)
    const ytMp3Script = buildItemScriptPlan(ytMp3);
    for (const c of ytMp3Script.cmds.filter((x) => x.tool === 'yt-dlp')) {
      const oIdx = c.args.indexOf('-o');
      ok(oIdx >= 0 && c.args[oIdx + 1].endsWith('.%(ext)s'), `yt-dlp -o uses .%(ext)s template: ${c.args[oIdx + 1]}`);
    }

    // Real Python yt_dlp.utils.replace_extension verification: .%(ext)s -> exact .mp3 (never .mp3.mp3!)
    if (existsSync(py)) {
      const pyCheck = execFileSync(
        py,
        ['-c', 'import yt_dlp; y = yt_dlp.YoutubeDL({"outtmpl": "/tmp/clip1.%(ext)s", "quiet": True}); fn = y.prepare_filename({"id": "abc", "ext": "webm"}); print(yt_dlp.utils.replace_extension(fn, "mp3"))'],
        { encoding: 'utf8' },
      ).trim();
      eq(pyCheck, '/tmp/clip1.mp3', 'real yt-dlp replace_extension produces exact clip1.mp3 (never clip1.mp3.mp3!)');
    }

    // Multi-level Topological DAG + Cycle Guard + Building-Block Serial Exclusion!
    const dagProj = createEmptyProject('linux');
    const dA = createItemOfSegmentType('mp3:tts', 1); dA.title = 'Intro Speech'; dA.ttsHtml = '<p>Hello concert friends</p>';
    const dB = createItemOfSegmentType('pause', 2, { pauseSeconds: 3 }); dB.title = 'Pause 3s';
    const dC = createItemOfSegmentType('mp3:combine-segments', 3); dC.title = 'Combined Intro'; dC.sourceSegmentIds = [dA.id, dB.id]; dC.combineHideSources = true;
    const dD = createItemOfSegmentType('mp4:combine-segments', 4); dD.title = 'Grand Finale Mix'; dD.sourceSegmentIds = [dC.id, dA.id]; dD.combineHideSources = true;
    dagProj.items = [dA, dB, dC, dD];

    ok(wouldCreateSegmentCycle(dagProj.items, dA.id, dD.id), 'cycle guard prevents A depending on D -> C -> A');
    ok(!wouldCreateSegmentCycle(dagProj.items, dD.id, dB.id), 'non-cyclic dependency allowed');
    const topo = getTopologicalBuildOrder(dagProj.items, [dD.id]);
    ok(topo.indexOf(dA.id) < topo.indexOf(dC.id) && topo.indexOf(dB.id) < topo.indexOf(dC.id) && topo.indexOf(dC.id) < topo.indexOf(dD.id), `topological build order strictly dependencies-first: ${topo.join(' -> ')}`);

    const hiddenIds = getBuildingBlockSourceIds(dagProj.items);
    ok(hiddenIds.has(dA.id) && hiddenIds.has(dB.id) && hiddenIds.has(dC.id) && !hiddenIds.has(dD.id), 'combineHideSources marks dA, dB, dC as hidden building blocks');
    const dagSerial = computeContiguousSerialPlan(dagProj.items, true);
    eq(dagSerial.size, 1, 'only visible top-level combined segment gets 01_ serial filename');
    eq(dagSerial.get(dD.id)?.fileName, '01_Grand_Finale_Mix.mp4');

    // Cascade check: mark all built, then edit upstream dA -> invalidates dA, dC, dD AND whole project!
    const fps0 = computeSegmentFingerprintsMap(dagProj.items);
    const builtStub = {};
    const rawStub = {};
    for (const it of dagProj.items) {
      const fp = fps0.get(it.id);
      it.builtRawHash = fp.rawHash;
      it.builtFinalHash = fp.finalHash;
      builtStub[it.id] = { diskFile: it.id === dD.id ? '01_Grand_Finale_Mix.mp4' : `_program_data/sources/${it.id}.mp3` };
      rawStub[it.id] = { rawFile: `${it.id}.mp3` };
    }
    const pEval0 = evaluateProjectBuildStatus(dagProj, builtStub, rawStub);
    dagProj.builtProjectHash = pEval0.projectHash;
    eq(evaluateProjectBuildStatus(dagProj, builtStub, rawStub).status, 'ready', '4-node multi-level Combine DAG starts Project Ready');

    dA.accentWarmth = 0.72;
    eq(evaluateSegmentBuildStatus(dA, builtStub[dA.id], rawStub[dA.id], undefined, dagProj.items, builtStub, rawStub).status, 'needs-build', 'upstream dA becomes Needs Build');
    eq(evaluateSegmentBuildStatus(dC, builtStub[dC.id], rawStub[dC.id], undefined, dagProj.items, builtStub, rawStub).status, 'needs-build', 'level-1 Combine dC cascades to Needs Build');
    eq(evaluateSegmentBuildStatus(dD, builtStub[dD.id], rawStub[dD.id], undefined, dagProj.items, builtStub, rawStub).status, 'needs-build', 'level-2 Combine dD cascades to Needs Build');
    eq(evaluateProjectBuildStatus(dagProj, builtStub, rawStub).status, 'needs-build', 'whole project cascades to Needs Build');

    // applySegmentTypeToItem switches output MP3 <-> MP4 while preserving clips & invalidating built hashes
    const ytSwitch = createItemOfSegmentType('mp3:youtube', 20);
    ytSwitch.clips = [makeClipRow('c1', { url: 'https://youtu.be/dQw4w9WgXcQ' })];
    ytSwitch.builtRawHash = 'abc'; ytSwitch.builtFinalHash = 'def';
    applySegmentTypeToItem(ytSwitch, 'mp4:youtube');
    eq(getSegmentTypeId(ytSwitch), 'mp4:youtube', 'applySegmentTypeToItem switches mp3:youtube -> mp4:youtube');
    eq(ytSwitch.clips[0].url, 'https://youtu.be/dQw4w9WgXcQ', 'YouTube clip URL preserved across type switch');
    eq(ytSwitch.builtFinalHash, undefined, 'switching segment type invalidates builtFinalHash cleanly');

    // ---- 11. v1.0.18: Unified YouTube Clip List, Safe Reorder/Delete, Mistake-Proof Unmark/Swap & Super DAG ----
    const {
      validateYouTubeClip,
      validateItemYouTubeClips,
      materializeClipUrls,
      reorderYouTubeClips,
      removeYouTubeClip,
      unmarkClipEndpoint,
      swapClipEndpoints,
    } = await load('/src/lib/program.ts');

    // Validation: inverted 0:18 -> 0:15, equal 0:18 -> 0:18, malformed, open-ended & valid
    const vInv = validateYouTubeClip(makeClipRow('vi1', { mode: 'range', startText: '0:18', endText: '0:15' }));
    eq(vInv.valid, false, 'Start 0:18 -> End 0:15 rejected as invalid');
    eq(vInv.canSwap, true, 'Start 0:18 -> End 0:15 offers 1-click Swap');
    const vEq = validateYouTubeClip(makeClipRow('vi2', { mode: 'range', startText: '0:18', endText: '0:18' }));
    eq(vEq.valid, false, 'Start 0:18 -> End 0:18 rejected as invalid');
    eq(vEq.canSwap, false, 'equal timestamps do not offer Swap');
    const vBad = validateYouTubeClip(makeClipRow('vi3', { mode: 'range', startText: 'not-a-time', endText: '1:00' }));
    eq(vBad.valid, false, 'malformed timestamp rejected cleanly');
    const vOpenStart = validateYouTubeClip(makeClipRow('vi4', { mode: 'range', startText: '0:30', endText: '' }));
    eq(vOpenStart.valid, true, 'open-ended Start 0:30 -> End blank is valid');
    const vOpenEnd = validateYouTubeClip(makeClipRow('vi5', { mode: 'range', startText: '', endText: '1:30' }));
    eq(vOpenEnd.valid, true, 'open-ended Start blank -> End 1:30 is valid');
    eq(vOpenEnd.durationSec, 90, 'open-ended 0:00 -> 1:30 computes 90s duration');

    // Unmark & Swap helpers
    const mutClip = makeClipRow('mc1', { mode: 'range', startText: '0:18', endText: '0:15' });
    swapClipEndpoints(mutClip);
    eq(mutClip.startText, '0:15', 'swapClipEndpoints swaps Start -> 0:15');
    eq(mutClip.endText, '0:18', 'swapClipEndpoints swaps End -> 0:18');
    eq(validateYouTubeClip(mutClip).valid, true, 'swapped clip 0:15 -> 0:18 is now valid');
    unmarkClipEndpoint(mutClip, 'end');
    eq(mutClip.endText, '', 'unmarkClipEndpoint(end) clears End cleanly');
    eq(mutClip.mode, 'range', 'clearing only End keeps mode=range while Start remains');
    unmarkClipEndpoint(mutClip, 'start');
    eq(mutClip.startText, '', 'unmarkClipEndpoint(start) clears Start cleanly');
    eq(mutClip.mode, 'whole', 'clearing both Start and End reverts cleanly to Whole Video');

    // URL Materialization across Reorder & Delete Clip 1 (ZERO wrong-video drift!)
    const urlA = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const urlB = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
    const mixedClips = [
      makeClipRow('m1', { url: urlA, mode: 'range', startText: '0:10', endText: '0:25', label: 'First A' }),
      makeClipRow('m2', { url: '', mode: 'range', startText: '0:40', endText: '1:00', label: 'Second A (inherited)' }),
      makeClipRow('m3', { url: urlB, mode: 'range', startText: '0:05', endText: '0:15', label: 'Clip B' }),
    ];
    const mat = materializeClipUrls(mixedClips);
    eq(mat[1].url, urlA, 'materializeClipUrls resolves blank Clip 2 URL to Video A');

    // Move Clip 3 (Video B) up to position 0 -> Clip 2 (now index 2) MUST STILL keep Video A (NOT inherit Video B!)
    const movedUp = reorderYouTubeClips(mixedClips, 2, 0);
    eq(movedUp[0].id, 'm3', 'Clip B moved cleanly to index 0');
    eq(movedUp[0].url, urlB, 'index 0 keeps Video B');
    eq(movedUp[2].id, 'm2', 'Second A shifted to index 2');
    eq(movedUp[2].url, urlA, 'Second A STILL points to Video A after Video B moved above it!');

    // Delete Clip 1 (Video A) -> Clip 2 (now index 0) MUST STILL keep Video A!
    const remRes = removeYouTubeClip(mixedClips, 0);
    ok(Boolean(remRes && remRes.nextClips.length === 2), 'removeYouTubeClip removes Clip 1 cleanly');
    eq(remRes.nextClips[0].id, 'm2', 'Clip 2 became index 0');
    eq(remRes.nextClips[0].url, urlA, 'Clip 2 retained Video A after Clip 1 was deleted!');
    eq(remRes.removed.id, 'm1', 'Undo snapshot preserved deleted Clip 1');
    eq(removeYouTubeClip([mixedClips[0]], 0), null, 'refuses to remove the last remaining clip');

    // Super Makefile DAG: Clip Reorder, Unmark & Invalid Range Cascade!
    const ytDagProj = createEmptyProject('linux');
    const ytSeg = createItemOfSegmentType('mp3:youtube-stitch', 1);
    ytSeg.title = 'Beethoven Mashup';
    ytSeg.clips = materializeClipUrls(mixedClips);
    const combDown = createItemOfSegmentType('mp3:combine-segments', 2);
    combDown.title = 'Finale Mix';
    combDown.sourceSegmentIds = [ytSeg.id];
    ytDagProj.items = [ytSeg, combDown];

    const yFps0 = computeSegmentFingerprintsMap(ytDagProj.items);
    ytSeg.builtRawHash = yFps0.get(ytSeg.id).rawHash;
    ytSeg.builtFinalHash = yFps0.get(ytSeg.id).finalHash;
    combDown.builtRawHash = yFps0.get(combDown.id).rawHash;
    combDown.builtFinalHash = yFps0.get(combDown.id).finalHash;
    const yBuilt = { [ytSeg.id]: { diskFile: '01_Beethoven_Mashup.mp3' }, [combDown.id]: { diskFile: '02_Finale_Mix.mp3' } };
    const yRaw = { [ytSeg.id]: { rawFile: 'p1.mp3' }, [combDown.id]: { rawFile: 'p2.mp3' } };
    ytDagProj.builtProjectHash = evaluateProjectBuildStatus(ytDagProj, yBuilt, yRaw).projectHash;
    eq(evaluateProjectBuildStatus(ytDagProj, yBuilt, yRaw).status, 'ready', 'multi-clip YouTube + downstream Combine starts Project Ready');

    // Reorder Clip 0 <-> Clip 1 -> flips ytSeg, combDown & Project to Needs Build!
    ytSeg.clips = reorderYouTubeClips(ytSeg.clips, 0, 1);
    eq(evaluateSegmentBuildStatus(ytSeg, yBuilt[ytSeg.id], yRaw[ytSeg.id], undefined, ytDagProj.items, yBuilt, yRaw).status, 'needs-build', 'reordering YouTube clips immediately flips Ready -> Needs Build');
    eq(evaluateSegmentBuildStatus(combDown, yBuilt[combDown.id], yRaw[combDown.id], undefined, ytDagProj.items, yBuilt, yRaw).status, 'needs-build', 'reordering YouTube clips cascades to downstream Combine segment');
    eq(evaluateProjectBuildStatus(ytDagProj, yBuilt, yRaw).status, 'needs-build', 'reordering YouTube clips cascades to whole Project');

    // Reorder back to original order -> restores Ready ✓ cleanly!
    ytSeg.clips = reorderYouTubeClips(ytSeg.clips, 1, 0);
    eq(evaluateSegmentBuildStatus(ytSeg, yBuilt[ytSeg.id], yRaw[ytSeg.id], undefined, ytDagProj.items, yBuilt, yRaw).status, 'ready', 'reordering clips back to built order restores Ready ✓');

    // Mark an invalid Start 0:30 -> End 0:15 -> DAG flags exact invalid clip error!
    ytSeg.clips[0].startText = '0:30'; ytSeg.clips[0].endText = '0:15';
    ok(Boolean(validateItemYouTubeClips(ytSeg)), 'validateItemYouTubeClips catches invalid Clip 1 range');
    const badEv = evaluateSegmentBuildStatus(ytSeg, yBuilt[ytSeg.id], yRaw[ytSeg.id]);
    eq(badEv.status, 'needs-build', 'invalid clip range marks segment Needs Build');
    ok(badEv.reason.includes('Clip 1'), `invalid clip DAG reason names Clip 1 (${badEv.reason})`);

    // Real yt-dlp verification for open-ended --download-sections (*30-inf & *0-90)!
    if (existsSync(py) && existsSync(checker)) {
      const openOut = execFileSync(py, [checker], {
        input: JSON.stringify({
          cmds: [
            ['--download-sections', '*30-inf', '-x', '--audio-format', 'mp3', '-o', '/tmp/open1.%(ext)s', urlA],
            ['--download-sections', '*0-90', '-x', '--audio-format', 'mp3', '-o', '/tmp/open2.%(ext)s', urlA],
          ],
        }),
        encoding: 'utf8',
      });
      const openParsed = JSON.parse(openOut);
      ok(openParsed.results.every((r) => !r.error), 'real yt-dlp accepts open-ended *30-inf and *0-90 download sections cleanly');
    }

    // ---- 12. v1.0.18: Universal Local PC-File Clip Lists, 5 Studio Helpers, Selective Checkbox Extraction, Spillover, Smart Naming & Super DAG ----
    const {
      makeLocalClipRow,
      isLocalClipSegment,
      getEffectiveLocalClips,
      syncLegacyLocalFieldsFromClips,
      validateItemLocalClips,
      reorderLocalClips,
      removeLocalClip,
      duplicateMediaClip,
      splitMediaClipAtTime,
      computeClipListStats,
      formatClipClock,
    } = await load('/src/lib/program.ts');
    const {
      friendlyLocalFilenameTitle,
      expandMultiClipSegment,
      expandMultiLocalClipSegment,
      undoExpandedMultiClipSegment,
    } = await load('/src/lib/program-desktop.ts');

    // LocalClipRow serialization round-trip & legacy fallback (uploadedMediaFile + uploadedMediaFiles + trim)
    const locProj = createEmptyProject('linux');
    const locSingle = createItemOfSegmentType('mp3:upload', 1);
    locSingle.title = 'Evening Raga';
    locSingle.artist = 'Ustad Bismillah Khan';
    locSingle.uploadedMediaFile = '01_raga_yaman.mp3';
    locSingle.audioPolish.trimStartSec = 10;
    locSingle.audioPolish.trimEndSec = 45;
    const legacyDerived = getEffectiveLocalClips(locSingle);
    eq(legacyDerived.length, 1, 'legacy single-upload + trim synthesizes 1 LocalClipRow');
    eq(legacyDerived[0].file, '01_raga_yaman.mp3', 'derived row preserves uploadedMediaFile');
    eq(legacyDerived[0].mode, 'range', 'derived row preserves range mode from trim');
    eq(legacyDerived[0].startText, '0:10', 'derived row formats trimStartSec as 0:10');
    eq(legacyDerived[0].endText, '0:45', 'derived row formats trimEndSec as 0:45');

    const locMultiLegacy = createItemOfSegmentType('mp3:upload', 2);
    locMultiLegacy.mp3Source = 'multi-upload';
    locMultiLegacy.uploadedMediaFiles = ['track_a.mp3', 'track_b.mp3'];
    eq(getEffectiveLocalClips(locMultiLegacy).length, 2, 'legacy uploadedMediaFiles synthesizes 2 LocalClipRows');

    ok(isLocalClipSegment(createItemOfSegmentType('mp3:upload', 3)), 'mp3:upload supports local clip list');
    ok(isLocalClipSegment(createItemOfSegmentType('mp4:audio-scenery', 4)), 'mp4:audio-scenery supports local clip list');
    ok(isLocalClipSegment(createItemOfSegmentType('mp3:video-extract', 5)), 'mp3:video-extract supports local clip list');
    ok(!isLocalClipSegment(createItemOfSegmentType('mp3:tts', 6)), 'mp3:tts is not a local clip segment');

    // Explicit localClips persistence across serializeProject -> parseProject
    locSingle.localClips = [
      makeLocalClipRow('lc1', { file: '01_raga_yaman.mp3', mode: 'range', startText: '0:05', endText: '0:25', label: 'Alaap' }),
      makeLocalClipRow('lc2', { file: '01_raga_yaman.mp3', mode: 'range', startText: '0:20', endText: '0:50', label: 'Jor' }),
      makeLocalClipRow('lc3', { file: '02_drut_gat.mp3', mode: 'range', startText: '0:00', endText: '0:30', label: '' }),
    ];
    syncLegacyLocalFieldsFromClips(locSingle);
    eq(locSingle.uploadedMediaFile, '01_raga_yaman.mp3', 'syncLegacyLocalFieldsFromClips updates uploadedMediaFile');
    eq(locSingle.uploadedMediaFiles.length, 3, 'syncLegacyLocalFieldsFromClips mirrors ordered clip filenames');
    locProj.items = [locSingle];
    const locRt = parseProject(serializeProject(locProj)).project;
    eq(locRt.items[0].localClips.length, 3, 'parseProject preserves all 3 LocalClipRows');
    eq(locRt.items[0].localClips[1].label, 'Jor', 'parseProject preserves local clip label');
    eq(locRt.items[0].mp3Source, 'upload', '3-clip local upload keeps chosen mp3:upload segment type intact');

    // Studio Helper 1: splitMediaClipAtTime (valid split + boundary rejections!)
    const splitOk = splitMediaClipAtTime(locSingle.localClips, 0, 15, 120);
    ok(Boolean(splitOk.nextClips && splitOk.nextClips.length === 4), 'splitMediaClipAtTime splits 0:05->0:25 at 0:15 into 2 clips');
    eq(splitOk.nextClips[0].startText, '0:05', 'first half keeps Start 0:05');
    eq(splitOk.nextClips[0].endText, '0:15', 'first half ends at split point 0:15');
    eq(splitOk.nextClips[1].startText, '0:15', 'second half starts at split point 0:15');
    eq(splitOk.nextClips[1].endText, '0:25', 'second half keeps End 0:25');
    eq(splitOk.nextClips[1].label, 'Alaap (Part 2)', 'second half derives clean Part 2 label');
    eq(splitMediaClipAtTime(locSingle.localClips, 0, 5, 120).nextClips, null, 'splitMediaClipAtTime rejects split right on Start boundary');
    eq(splitMediaClipAtTime(locSingle.localClips, 0, 25, 120).nextClips, null, 'splitMediaClipAtTime rejects split right on End boundary');
    eq(splitMediaClipAtTime(locSingle.localClips, 0, 0, 120).nextClips, null, 'splitMediaClipAtTime rejects 0s split');

    // Studio Helper 2: duplicateMediaClip
    const dupRes = duplicateMediaClip(locSingle.localClips, 0);
    ok(Boolean(dupRes && dupRes.nextClips.length === 4), 'duplicateMediaClip inserts duplicate directly after source clip');
    eq(dupRes.insertedIndex, 1, 'duplicate inserted at index 1');
    eq(dupRes.nextClips[1].file, '01_raga_yaman.mp3', 'duplicate preserves file');
    ok(dupRes.nextClips[1].id !== locSingle.localClips[0].id, 'duplicate gets fresh unique ID');

    // Studio Helper 3: computeClipListStats (total duration + same-source overlaps + different-source non-overlaps!)
    const stats = computeClipListStats(locSingle.localClips, (c) => c.file, () => 100);
    eq(stats.totalDurationSec, 80, 'total duration = 20s + 30s + 30s = 80s');
    eq(stats.overlaps.length, 1, 'detects exactly 1 overlap between lc1 (0:05-0:25) & lc2 (0:20-0:50) on same file');
    eq(stats.overlaps[0].clipAIdx, 0, 'overlap clipAIdx is index 0');
    eq(stats.overlaps[0].clipBIdx, 1, 'overlap clipBIdx is index 1 (lc3 on different file does NOT overlap!)');
    eq(formatClipClock(3665), '1:01:05', 'formatClipClock formats H:MM:SS cleanly');

    // Studio Helper 4: reorderLocalClips & removeLocalClip & validateItemLocalClips
    const reLoc = reorderLocalClips(locSingle.localClips, 2, 0);
    eq(reLoc[0].id, 'lc3', 'reorderLocalClips moves lc3 cleanly to index 0');
    eq(removeLocalClip(locSingle.localClips, 1).nextClips.length, 2, 'removeLocalClip removes index 1 cleanly');
    eq(removeLocalClip([locSingle.localClips[0]], 0), null, 'removeLocalClip refuses to remove final clip');
    const badLocItem = createItemOfSegmentType('mp3:upload', 7);
    badLocItem.localClips = [makeLocalClipRow('b1', { file: 'a.mp3', mode: 'range', startText: '0:40', endText: '0:20' })];
    ok(Boolean(validateItemLocalClips(badLocItem)), 'validateItemLocalClips rejects Start 0:40 >= End 0:20');

    // Smart Filename Title helper
    eq(friendlyLocalFilenameTitle('01_Raga_Yaman_Evening.mp3'), 'Raga Yaman Evening', 'friendlyLocalFilenameTitle cleans prefix, underscores & extension');
    eq(friendlyLocalFilenameTitle('1734567890_Beethoven-Sonata.mp4'), 'Beethoven Sonata', 'friendlyLocalFilenameTitle strips timestamp prefix cleanly');

    // Selective Checkbox Extraction + Spillover (Concert Cards + Printable Note Cards) + Smart Naming + Same/Diff Source Artist + 1-Click Undo!
    const spItem = createItemOfSegmentType('mp3:upload', 10);
    spItem.title = 'Evening Recital';
    spItem.artist = 'Pandit Ravi Shankar';
    spItem.displayCards = [{ id: 'dc_orig', title: 'Raga Yaman', body: 'Evening melody', theme: 'oak', timingSec: 0 }];
    spItem.programNoteHtml = '<p>Detailed concert booklet story.</p>';
    spItem.speakingNotes = 'Private stage cue — never copied!';
    spItem.localClips = [
      makeLocalClipRow('s1', { file: 'raga_yaman.mp3', mode: 'range', startText: '0:00', endText: '0:30', label: 'Opening Alaap' }),
      makeLocalClipRow('s2', { file: 'raga_yaman.mp3', mode: 'range', startText: '0:30', endText: '1:00', label: '' }),
      makeLocalClipRow('s3', { file: '02_Bhairavi_Thumri.mp3', mode: 'range', startText: '0:00', endText: '0:45', label: '' }),
    ];

    // Guard: selecting ALL 3 clips returns null (forces at least 1 unchecked clip to stay!)
    eq(
      expandMultiLocalClipSegment([spItem], spItem.id, { nextPanelNum: 20, selectedClipIds: ['s1', 's2', 's3'] }),
      null,
      'selective extraction blocks all-clips-checked cleanly (returns null)',
    );

    // Extract ONLY clips s2 (same file, no label) & s3 (different file, no label), keeping s1 here!
    const selRes = expandMultiLocalClipSegment([spItem], spItem.id, {
      nextPanelNum: 20,
      selectedClipIds: ['s2', 's3'],
      copyConcertCards: true,
      copyPrintableNotes: false,
      between: 'pause',
      pauseSeconds: 4,
    });
    ok(Boolean(selRes), 'selective local extraction succeeds cleanly');
    eq(selRes.keptCount, 1, 'keptCount = 1 (s1 stays in original segment)');
    eq(selRes.extractedCount, 2, 'extractedCount = 2 (s2 & s3 spawned below)');
    // nextItems = [orig(s1), pause, new(s2), pause, new(s3)] -> 5 items!
    eq(selRes.nextItems.length, 5, 'selective extraction with pauses creates 5 items (orig + 2 pauses + 2 new)');
    eq(selRes.nextItems[0].localClips.length, 1, 'original segment retains only unchecked clip s1');
    eq(selRes.nextItems[0].localClips[0].id, 's1', 'original segment kept s1');
    eq(selRes.nextItems[0].title, 'Evening Recital', 'original segment preserves its title');
    eq(selRes.nextItems[2].title, 'Evening Recital — Part 2', 'same-source unlabeled extracted clip uses "<Original> — Part N"');
    eq(selRes.nextItems[2].artist, 'Pandit Ravi Shankar', 'same-source extracted clip inherits artist cleanly');
    eq(selRes.nextItems[4].title, 'Bhairavi Thumri', 'different-file unlabeled extracted clip uses cleaned PC filename');
    eq(selRes.nextItems[4].artist, '', 'different-file extracted clip leaves artist blank (no wrong composer!)');
    eq(selRes.nextItems[2].displayCards.length, 1, 'copyConcertCards=true clones Concert Cards onto extracted segment');
    ok(selRes.nextItems[2].displayCards[0].id !== 'dc_orig', 'cloned Concert Card gets fresh unique ID');
    eq(selRes.nextItems[2].programNoteHtml, undefined, 'copyPrintableNotes=false keeps Printable Note Cards off extracted segment');
    eq(selRes.nextItems[2].speakingNotes || '', '', 'Private Speaking Notes NEVER spill over to extracted segments');

    // 1-Click Undo Split restores exact original multi-clip segment!
    const undone = undoExpandedMultiClipSegment(selRes.nextItems, selRes.undoSnapshot);
    ok(Boolean(undone && undone.length === 1 && undone[0].localClips.length === 3), '1-click Undo Split restores exact 3-clip original segment');

    // YouTube Selective Extraction + Smart Naming with sourceTitles + Copy Printable Note Cards!
    const ytSp = createItemOfSegmentType('mp3:youtube', 30);
    ytSp.title = 'Mozart Gala';
    ytSp.artist = 'W. A. Mozart';
    ytSp.programNoteHtml = '<p>Booklet template</p>';
    ytSp.clips = [
      makeClipRow('y1', { url: urlA, mode: 'range', startText: '0:00', endText: '0:20', label: 'Overture' }),
      makeClipRow('y2', { url: urlB, mode: 'range', startText: '0:10', endText: '0:30', label: '' }),
    ];
    eq(
      expandMultiClipSegment([ytSp], ytSp.id, { nextPanelNum: 40, selectedClipIds: ['y1', 'y2'] }),
      null,
      'YouTube selective extraction blocks all-clips-checked cleanly',
    );
    const ytSel = expandMultiClipSegment([ytSp], ytSp.id, {
      nextPanelNum: 40,
      selectedClipIds: ['y2'],
      copyConcertCards: false,
      copyPrintableNotes: true,
      sourceTitles: { [urlB]: 'Eine Kleine Nachtmusik' },
    });
    ok(Boolean(ytSel && ytSel.nextItems.length === 2), 'YouTube selective extraction spawns 1 new segment below original');
    eq(ytSel.nextItems[0].clips.length, 1, 'original YouTube segment retains unchecked y1');
    eq(ytSel.nextItems[1].title, 'Eine Kleine Nachtmusik', 'different YouTube video uses fetched video title via sourceTitles');
    eq(ytSel.nextItems[1].artist, '', 'different YouTube video clears artist cleanly');
    eq(ytSel.nextItems[1].programNoteHtml, '<p>Booklet template</p>', 'copyPrintableNotes=true copies Printable Note Cards cleanly');
    eq(ytSel.nextItems[1].mp3Source, 'youtube', 'extracted YouTube audio segment preserves mp3:youtube type');

    // Super Makefile DAG for Local PC-File Clip List: Reorder, Split, Duplicate, Label Edit & Cascade!
    const lDagProj = createEmptyProject('linux');
    const lSeg = createItemOfSegmentType('mp4:audio-scenery', 1);
    lSeg.title = 'Scenery Montage';
    lSeg.localClips = [
      makeLocalClipRow('ld1', { file: 'raga_yaman.mp3', mode: 'range', startText: '0:00', endText: '0:15', label: 'Part A' }),
      makeLocalClipRow('ld2', { file: 'raga_yaman.mp3', mode: 'range', startText: '0:20', endText: '0:35', label: 'Part B' }),
    ];
    const lDown = createItemOfSegmentType('mp4:combine-segments', 2);
    lDown.title = 'Full Evening Video';
    lDown.sourceSegmentIds = [lSeg.id];
    lDagProj.items = [lSeg, lDown];

    const lFps0 = computeSegmentFingerprintsMap(lDagProj.items);
    lSeg.builtRawHash = lFps0.get(lSeg.id).rawHash;
    lSeg.builtFinalHash = lFps0.get(lSeg.id).finalHash;
    lDown.builtRawHash = lFps0.get(lDown.id).rawHash;
    lDown.builtFinalHash = lFps0.get(lDown.id).finalHash;
    const lBuilt = { [lSeg.id]: { diskFile: '01_Scenery_Montage.mp4' }, [lDown.id]: { diskFile: '02_Full_Evening_Video.mp4' } };
    const lRaw = { [lSeg.id]: { rawFile: 'p1.mp4' }, [lDown.id]: { rawFile: 'p2.mp4' } };
    lDagProj.builtProjectHash = evaluateProjectBuildStatus(lDagProj, lBuilt, lRaw).projectHash;
    eq(evaluateProjectBuildStatus(lDagProj, lBuilt, lRaw).status, 'ready', 'local Audio->Visual multi-clip + Combine starts Project Ready');

    // 1. Reorder local clips -> cascades to segment, Combine & Project!
    lSeg.localClips = reorderLocalClips(lSeg.localClips, 0, 1);
    eq(evaluateSegmentBuildStatus(lSeg, lBuilt[lSeg.id], lRaw[lSeg.id], undefined, lDagProj.items, lBuilt, lRaw).status, 'needs-build', 'reordering local clips flips Ready -> Needs Build');
    eq(evaluateSegmentBuildStatus(lDown, lBuilt[lDown.id], lRaw[lDown.id], undefined, lDagProj.items, lBuilt, lRaw).status, 'needs-build', 'reordering local clips cascades to downstream Combine');
    eq(evaluateProjectBuildStatus(lDagProj, lBuilt, lRaw).status, 'needs-build', 'reordering local clips cascades to whole Project');
    // Reorder back -> Ready ✓!
    lSeg.localClips = reorderLocalClips(lSeg.localClips, 1, 0);
    eq(evaluateSegmentBuildStatus(lSeg, lBuilt[lSeg.id], lRaw[lSeg.id], undefined, lDagProj.items, lBuilt, lRaw).status, 'ready', 'reordering local clips back restores Ready ✓');

    // 2. Edit clip label text -> strictly flips Ready -> Needs Build (zero silent untracked edits!)
    lSeg.localClips[0].label = 'Renamed Opening';
    eq(evaluateSegmentBuildStatus(lSeg, lBuilt[lSeg.id], lRaw[lSeg.id], undefined, lDagProj.items, lBuilt, lRaw).status, 'needs-build', 'editing local clip label flips Ready -> Needs Build');
    lSeg.localClips[0].label = 'Part A';
    eq(evaluateSegmentBuildStatus(lSeg, lBuilt[lSeg.id], lRaw[lSeg.id], undefined, lDagProj.items, lBuilt, lRaw).status, 'ready', 'reverting local clip label restores Ready ✓');

    // 3. Duplicate local clip -> flips Ready -> Needs Build!
    lSeg.localClips = duplicateMediaClip(lSeg.localClips, 0).nextClips;
    eq(evaluateSegmentBuildStatus(lSeg, lBuilt[lSeg.id], lRaw[lSeg.id], undefined, lDagProj.items, lBuilt, lRaw).status, 'needs-build', 'duplicating local clip flips Ready -> Needs Build');

    // ---- 13. v1.0.24: Blank Unmarked Clip Guard, Clean Stats Exclusion & OS-Auto-Detecting Platform Helper ----
    const { isUnmarkedRangeClip } = await load('/src/lib/program.ts');
    const { detectVisitorPlatform, computeYouTubeClipFilename } = await load('/src/lib/program-desktop.ts');

    const blankRange = makeClipRow('unm1', { url: urlA, mode: 'range', startText: '', endText: '' });
    eq(isUnmarkedRangeClip(blankRange), true, 'blank Start & End in range mode is detected as unmarked');
    eq(isUnmarkedRangeClip(makeClipRow('unm2', { url: urlA, mode: 'whole', startText: '', endText: '' })), false, 'Whole video mode is NOT unmarked');
    eq(isUnmarkedRangeClip(makeClipRow('unm3', { url: urlA, mode: 'range', startText: '0:15', endText: '' })), false, 'marked Start with open End is NOT unmarked');

    const vUnmarked = validateYouTubeClip(blankRange);
    eq(vUnmarked.valid, false, 'blank unmarked range clip blocks Build Segment cleanly');
    eq(vUnmarked.unmarked, true, 'blank unmarked range clip carries unmarked=true (calm UI, not scary error)');
    ok(Boolean(vUnmarked.error && /No Start or End marked yet/i.test(vUnmarked.error)), 'unmarked range clip returns plain-English reminder');

    // computeClipListStats excludes unmarked clip from duration, hasInvalid & overlaps (zero bogus overlap whisper!)
    const unmarkedStats = computeClipListStats(
      [
        makeClipRow('us1', { url: urlA, mode: 'range', startText: '0:01', endText: '6:14' }),
        blankRange,
      ],
      () => 'vidA',
      () => 6740,
    );
    eq(unmarkedStats.totalDurationSec, 373, 'unmarked Clip #2 adds 0s (does NOT jump by +1:52:20!)');
    eq(unmarkedStats.hasInvalid, false, 'unmarked Clip #2 does NOT set hard hasInvalid=true');
    eq(unmarkedStats.unmarkedCount, 1, 'computeClipListStats counts unmarkedCount=1');
    eq(unmarkedStats.overlaps.length, 0, 'unmarked Clip #2 causes ZERO bogus overlap warnings');

    // computeYouTubeClipFilename returns null for an unmarked clip so Merkle cache never hashes a blank clip
    const ytUnmItem = createItemOfSegmentType('mp3:youtube', 9);
    ytUnmItem.clips = [
      makeClipRow('uc1', { url: urlA, mode: 'range', startText: '0:01', endText: '0:30' }),
      blankRange,
    ];
    ok(Boolean(computeYouTubeClipFilename(ytUnmItem, 0)), 'marked Clip #1 produces deterministic Merkle clip filename');
    eq(computeYouTubeClipFilename(ytUnmItem, 1), null, 'unmarked Clip #2 returns null Merkle clip filename');
    ok(Boolean(validateItemYouTubeClips(ytUnmItem)?.check.unmarked), 'validateItemYouTubeClips catches unmarked Clip #2');

    // detectVisitorPlatform exhaustive OS matrix (Windows, Ubuntu/Debian Linux, generic Linux, macOS, Android, ChromeOS, empty)
    eq(detectVisitorPlatform({ userAgentDataPlatform: 'Windows', platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }).os, 'windows', 'detects Windows via UA-CH & Win32');
    const ubPlat = detectVisitorPlatform({ userAgentDataPlatform: 'Linux', platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:132.0)' });
    eq(ubPlat.os, 'linux', 'detects Ubuntu Linux');
    eq(ubPlat.isDebianHint, true, 'detects Ubuntu/Debian distro hint when present in UA');
    ok(ubPlat.badgeLabel.includes('Ubuntu / Debian'), `Ubuntu badge names Ubuntu/Debian (${ubPlat.badgeLabel})`);
    const genLin = detectVisitorPlatform({ userAgentDataPlatform: 'Linux', platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0' });
    eq(genLin.os, 'linux', 'detects generic Linux Chrome');
    eq(genLin.isDebianHint, false, 'generic Linux Chrome does not fake a distro hint');
    eq(detectVisitorPlatform({ userAgentDataPlatform: 'macOS', platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }).os, 'macos', 'detects macOS');
    eq(detectVisitorPlatform({ userAgentDataPlatform: 'Android', platform: 'Linux armv8l', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' }).os, 'unknown', 'Android is NOT misclassified as desktop Linux');
    eq(detectVisitorPlatform({ userAgentDataPlatform: 'Chrome OS', platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; CrOS x86_64)' }).os, 'unknown', 'ChromeOS is NOT misclassified as desktop Linux');
    eq(detectVisitorPlatform({ userAgentDataPlatform: '', platform: '', userAgent: '' }).os, 'unknown', 'empty environment falls back cleanly to unknown');

    // ---- 14. v1.0.25: Exact Absolute-Second Breath Pause DSP Trimming, Consecutive Pause Merge & Super DAG Parity ----
    const {
      normalizePauseSeconds,
      formatPauseSeconds,
      findSpeechBounds,
      trimSpeechSilence,
      shapeSpeechStepAudio,
      makeExactPauseSilence,
    } = await load('/src/lib/voices.ts');

    eq(normalizePauseSeconds(0.2), 0.2, 'normalizePauseSeconds preserves 0.2s');
    eq(normalizePauseSeconds(0.3), 0.3, 'normalizePauseSeconds preserves 0.3s');
    eq(normalizePauseSeconds(0.01), 0.1, 'normalizePauseSeconds clamps below 0.1s -> 0.1s');
    eq(normalizePauseSeconds(99), 30, 'normalizePauseSeconds clamps above 30s -> 30s');
    eq(formatPauseSeconds(0.5), '0.5', 'formatPauseSeconds formats 0.5 cleanly');
    eq(formatPauseSeconds(2.0), '2', 'formatPauseSeconds strips trailing .0');
    eq(formatPauseSeconds(1.25), '1.25', 'formatPauseSeconds keeps 2 decimals');

    // Consecutive pause chips merge into exact summed duration
    const mergedP = splitSpeechPauses('Hello. [[pause:0.2]] [[pause:0.3]] World.');
    eq(mergedP.length, 3, 'adjacent 0.2s + 0.3s pauses merge cleanly into 1 pause step');
    eq(mergedP[1].seconds, 0.5, 'merged adjacent pauses equal exact 0.5s');

    // Synthetic neural waveforms with heavy leading/trailing silence (310ms lead, 830ms tail)
    const sr = 24000;
    const makeSynthSpeech = (leadMs, bodyMs, trailMs, amp = 0.25) => {
      const lead = Math.round((sr * leadMs) / 1000);
      const body = Math.round((sr * bodyMs) / 1000);
      const trail = Math.round((sr * trailMs) / 1000);
      const arr = new Float32Array(lead + body + trail);
      for (let i = 0; i < body; i++) arr[lead + i] = amp * Math.sin((2 * Math.PI * 320 * i) / sr);
      return arr;
    };

    // Edge cases: empty & all-silence waveforms never throw
    eq(findSpeechBounds(new Float32Array(0), sr).hasSpeech, false, 'empty waveform reports hasSpeech=false');
    eq(findSpeechBounds(new Float32Array(2400), sr).hasSpeech, false, 'all-zero waveform reports hasSpeech=false');
    eq(trimSpeechSilence(new Float32Array(2400), sr, { trimStart: true, trimEnd: true }).audio.length, 2400, 'all-silence waveform passed through safely');

    // Verify exact absolute-second silence gap for 0.2s, 0.3s, 0.5s, 1.25s on BOTH Kokoro & Piper despite 830ms+310ms neural padding!
    for (const engine of ['kokoro', 'piper']) {
      for (const reqPause of [0.2, 0.3, 0.5, 1.25]) {
        const raw1 = makeSynthSpeech(310, 600, 830);
        const raw2 = makeSynthSpeech(310, 600, 760);
        const s1 = shapeSpeechStepAudio(raw1, sr, { engine, isFirstStep: true, isLastStep: false, prevPauseSec: null, nextPauseSec: reqPause, nextIsPiece: false });
        const gap = makeExactPauseSilence(sr, reqPause, s1.tailPadForNextPauseSec, true);
        const s2 = shapeSpeechStepAudio(raw2, sr, { engine, isFirstStep: false, isLastStep: true, prevPauseSec: reqPause, nextPauseSec: null, nextIsPiece: false });
        const joined = new Float32Array(s1.audio.length + gap.length + s2.audio.length);
        joined.set(s1.audio, 0);
        joined.set(gap, s1.audio.length);
        joined.set(s2.audio, s1.audio.length + gap.length);

        // Measure exact silent sample span between end of tone 1 and start of tone 2!
        const b1 = findSpeechBounds(s1.audio, sr);
        const b2 = findSpeechBounds(s2.audio, sr);
        const measuredGapMs = (((s1.audio.length - b1.end) + gap.length + b2.start) / sr) * 1000;
        const errMs = Math.abs(measuredGapMs - reqPause * 1000);
        ok(errMs <= 12, `${engine} ${reqPause}s pause measured ${measuredGapMs.toFixed(1)}ms (error ${errMs.toFixed(1)}ms <= 12ms)`);

        // Verify outer dead air tightened cleanly (~40ms lead, ~80ms tail)
        const leadOuterMs = (b1.start / sr) * 1000;
        const trailOuterMs = ((s2.audio.length - b2.end) / sr) * 1000;
        ok(leadOuterMs >= 30 && leadOuterMs <= 55, `${engine} outer lead tightened to ~40ms (${leadOuterMs.toFixed(1)}ms)`);
        ok(trailOuterMs >= 65 && trailOuterMs <= 95, `${engine} outer tail tightened to ~80ms (${trailOuterMs.toFixed(1)}ms)`);
      }
    }

    // Super Makefile DAG: editing an inline pause duration flips Ready -> Needs Rebuild immediately!
    const pDagProj = createEmptyProject('linux');
    const pTts = createItemOfSegmentType('mp3:tts', 1);
    pTts.ttsHtml = '<p>Welcome. <span class="pb-inline-pause" data-pause="0.5" contenteditable="false">0.5s pause</span> Hello.</p>';
    pDagProj.items = [pTts];
    const pf0 = computeSegmentFingerprintsMap(pDagProj.items).get(pTts.id);
    pTts.builtRawHash = pf0.rawHash;
    pTts.builtFinalHash = pf0.finalHash;
    const pBuilt = { [pTts.id]: { diskFile: '01_Spoken.mp3' } };
    const pRaw = { [pTts.id]: { rawFile: 'p1.mp3' } };
    eq(evaluateSegmentBuildStatus(pTts, pBuilt[pTts.id], pRaw[pTts.id]).status, 'ready', 'TTS with 0.5s pause starts Ready ✓');
    pTts.ttsHtml = '<p>Welcome. <span class="pb-inline-pause" data-pause="0.2" contenteditable="false">0.2s pause</span> Hello.</p>';
    eq(evaluateSegmentBuildStatus(pTts, pBuilt[pTts.id], pRaw[pTts.id]).status, 'needs-build', 'changing inline pause 0.5s -> 0.2s flips Ready -> Needs Rebuild');

    // ---- 15. v1.0.28: Strict 1 Segment = 1 Clip, Strict YouTube With/Without Chapters, One-Time Explode & Segment-Level Join Auto-Promotion ----
    const {
      getPrimaryYouTubeUrl,
      isYouTubeClipSegment,
      isYouTubeNoChaptersSegment,
      isYouTubeWithChaptersSegment,
    } = await load('/src/lib/program.ts');
    const {
      validateYouTubeMetaForSegment,
      explodeYouTubeChaptersOneTime,
      computeJoinedOutputKind,
    } = await load('/src/lib/program-desktop.ts');

    // All 6 YouTube segment types (3 No Chapters + 3 With Chapters) start clean and are recognized cleanly
    for (const ytType of ['mp3:youtube', 'mp4:youtube', 'mp4:yt-visual']) {
      const fresh = createItemOfSegmentType(ytType, 40);
      ok(isYouTubeClipSegment(fresh) && isYouTubeNoChaptersSegment(fresh) && !isYouTubeWithChaptersSegment(fresh), `${ytType} is strictly No-Chapters`);
      eq(fresh.clips.length, 0, `${ytType} starts cleanly with 0 clips until URL validated`);
      const evBlank = evaluateSegmentBuildStatus(fresh, undefined, undefined);
      eq(evBlank.status, 'needs-build', `${ytType} without URL reports needs-build in Super DAG`);
      ok(/Paste a YouTube/i.test(evBlank.reason), `${ytType} empty DAG reason guides user (${evBlank.reason})`);
    }
    for (const ytChType of ['mp3:youtube-chapters', 'mp4:youtube-chapters', 'mp4:yt-visual-chapters']) {
      const fresh = createItemOfSegmentType(ytChType, 45);
      ok(isYouTubeClipSegment(fresh) && isYouTubeWithChaptersSegment(fresh) && !isYouTubeNoChaptersSegment(fresh), `${ytChType} is strictly With-Chapters`);
      fresh.youtubeUrl = 'https://www.youtube.com/watch?v=PB_E2E_CH01';
      const evUnexploded = evaluateSegmentBuildStatus(fresh, undefined, undefined);
      eq(evUnexploded.status, 'needs-build', `${ytChType} before chapter explode reports needs-build`);
      ok(/choose chapters/i.test(evUnexploded.reason), `${ytChType} un-exploded DAG reason guides user (${evUnexploded.reason})`);
    }

    // Strict YouTube Chapter Mismatch Validation
    const metaWithCh = {
      url: 'https://www.youtube.com/watch?v=PB_E2E_CH01',
      title: 'Beethoven Symphony No. 5',
      channel: 'Vienna Phil',
      isPlaylist: false,
      chapters: [
        { title: 'I. Allegro', startSec: 0, endSec: 420 },
        { title: 'II. Andante', startSec: 420, endSec: 960 },
        { title: 'III. Finale', startSec: 960, endSec: 1500 },
      ],
    };
    const metaNoCh = { url: 'https://www.youtube.com/watch?v=PB_E2E_CH02', title: 'Chopin Nocturne', channel: 'Piano', isPlaylist: false, chapters: [] };
    const metaPl = { url: 'https://www.youtube.com/playlist?list=PL_123', title: 'Playlist', isPlaylist: true, chapters: [] };

    const segNoCh = createItemOfSegmentType('mp3:youtube', 50);
    const segWithCh = createItemOfSegmentType('mp4:yt-visual-chapters', 51);
    segWithCh.visualEnhance.ytVisualKind = 'visualizer';

    eq(validateYouTubeMetaForSegment(segNoCh, metaWithCh).ok, false, 'No-Chapters rejects video WITH chapters');
    eq(validateYouTubeMetaForSegment(segNoCh, metaNoCh).ok, true, 'No-Chapters accepts video WITHOUT chapters');
    eq(validateYouTubeMetaForSegment(segNoCh, metaPl).ok, false, 'No-Chapters rejects YouTube Playlist');
    eq(validateYouTubeMetaForSegment(segWithCh, metaNoCh).ok, false, 'With-Chapters rejects video WITHOUT chapters');
    eq(validateYouTubeMetaForSegment(segWithCh, metaWithCh).ok, true, 'With-Chapters accepts video WITH chapters');
    eq(validateYouTubeMetaForSegment(segWithCh, metaPl).ok, false, 'With-Chapters rejects YouTube Playlist');

    // One-Time Chapter Explode: 1 checked chapter converts THIS segment in-place!
    const exp1 = explodeYouTubeChaptersOneTime([segWithCh], 0, metaWithCh, [1], 60);
    ok(Boolean(exp1 && exp1.nextItems.length === 1 && exp1.createdCount === 1), '1-chapter explode converts THIS segment in-place');
    eq(exp1.nextItems[0].id, segWithCh.id, '1-chapter explode preserves original segment ID');
    eq(exp1.nextItems[0].youtubeChaptersExploded, true, '1-chapter explode permanently sets youtubeChaptersExploded=true');
    eq(exp1.nextItems[0].title, 'II. Andante', '1-chapter explode titles segment after selected chapter');
    eq(exp1.nextItems[0].clips[0].startText, '7:00', '1-chapter explode sets exact Start timestamp');
    eq(exp1.nextItems[0].clips[0].endText, '16:00', '1-chapter explode sets exact End timestamp');
    eq(exp1.nextItems[0].visualEnhance.ytVisualKind, 'visualizer', '1-chapter explode preserves visualEnhance settings');

    // One-Time Chapter Explode: 3 checked chapters explodes into 3 numbered segments!
    const exp3 = explodeYouTubeChaptersOneTime([segWithCh], 0, metaWithCh, [0, 1, 2], 60);
    ok(Boolean(exp3 && exp3.nextItems.length === 3 && exp3.createdCount === 3), '3-chapter explode creates 3 separate segments');
    ok(exp3.nextItems.every((x) => x.youtubeChaptersExploded === true && x.clips.length === 1 && x.visualEnhance.ytVisualKind === 'visualizer'), 'all 3 exploded segments are permanently single-clip with visualEnhance preserved');

    // youtubeChaptersExploded & joinedFromLabels survive serializeProject -> parseProject cleanly!
    const v28Proj = createEmptyProject('linux');
    const joinedSample = createItemOfSegmentType('mp4:upload', 70);
    joinedSample.joinedFromLabels = ['Intro', 'Beethoven'];
    v28Proj.items = [exp1.nextItems[0], joinedSample];
    const rt28 = parseProject(serializeProject(v28Proj)).project;
    eq(rt28.items[0].youtubeChaptersExploded, true, 'parseProject preserves youtubeChaptersExploded');
    eq(rt28.items[1].joinedFromLabels?.join('+'), 'Intro+Beethoven', 'parseProject preserves joinedFromLabels');

    // computeJoinedOutputKind: all-audio/pause -> mp3; any video OR audio-with-Display-Cards -> auto-promoted mp4!
    const jAud1 = createItemOfSegmentType('mp3:tts', 80);
    const jPause = createItemOfSegmentType('pause', 81);
    const jVid = createItemOfSegmentType('mp4:youtube', 82);
    const jAudCards = createItemOfSegmentType('mp3:tts', 83);
    jAudCards.displayCards = [{ id: 'dc1', theme: 'navy', layout: 'story-only', headline: 'Card', bodyHtml: '<p>Hi</p>' }];
    eq(computeJoinedOutputKind([jAud1, jPause]), 'mp3', 'Audio + Pause joins as MP3');
    eq(computeJoinedOutputKind([jAud1, jVid]), 'mp4', 'Audio + Video auto-promotes to MP4 Video');
    eq(computeJoinedOutputKind([jAud1, jAudCards]), 'mp4', 'Audio + Audio-with-Display-Cards auto-promotes to MP4 Video');
    eq(getPrimaryYouTubeUrl(rt28.items[0]), metaWithCh.url, 'getPrimaryYouTubeUrl reads exploded chapter URL');

    // ---- 16. v1.0.31: Multi-Card Video Right-Hand Side-Card Slideshow Persistence + Super DAG Hashing ----
    const v31Proj = createEmptyProject('linux');
    const vidMulti = createItemOfSegmentType('mp4:upload', 90);
    vidMulti.title = 'Rachmaninov Concerto';
    vidMulti.uploadedMediaFile = 'rachmaninov.mp4';
    vidMulti.showVideoSideCard = true;
    vidMulti.displayCards = [
      { id: 'vs1', theme: 'plum', layout: 'photo-left', headline: 'Evgeny Kissin', bodyHtml: '<p>Card 1 bio</p>' },
      { id: 'vs2', theme: 'navy', layout: 'photo-left', headline: 'Movement II', bodyHtml: '<p>Card 2 notes</p>' },
      { id: 'vs3', theme: 'emerald', layout: 'story-only', headline: 'Finale', bodyHtml: '<p>Card 3 coda</p>' },
    ];
    v31Proj.items = [vidMulti];
    const rt31 = parseProject(serializeProject(v31Proj)).project;
    eq(rt31.items[0].displayCards?.length, 3, 'normalizeProject preserves all 3 right-hand side cards on mp4 segment (no longer truncated to 1)');
    eq(rt31.items[0].displayCards?.[2].headline, 'Finale', '3rd video side card headline survives round-trip');

    // Super DAG: adding/reordering video side cards changes finalHash while keeping rawHash 100% untouched!
    const fpBefore = computeSegmentFingerprintsMap(rt31.items).get(vidMulti.id);
    rt31.items[0].displayCards = [rt31.items[0].displayCards[1], rt31.items[0].displayCards[0], rt31.items[0].displayCards[2]];
    const fpReordered = computeSegmentFingerprintsMap(rt31.items).get(vidMulti.id);
    eq(fpReordered.rawHash, fpBefore.rawHash, 'reordering video side cards keeps Stage-1 rawHash untouched');
    ok(fpReordered.finalHash !== fpBefore.finalHash, 'reordering video side cards updates Stage-2 finalHash cleanly');
    rt31.items[0].showVideoSideCard = false;
    const fpHiddenDefault = computeSegmentFingerprintsMap(rt31.items).get(vidMulti.id);
    eq(fpHiddenDefault.rawHash, fpBefore.rawHash, 'toggling showVideoSideCard default keeps Stage-1 rawHash untouched');
    ok(fpHiddenDefault.finalHash !== fpReordered.finalHash, 'toggling showVideoSideCard updates Stage-2 finalHash cleanly');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
