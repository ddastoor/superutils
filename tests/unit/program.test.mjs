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
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
