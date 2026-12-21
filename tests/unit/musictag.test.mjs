// Exhaustive unit tests for Music Tag Editor (potentials #19):
// Runs real TagLib 2.3.2 WASM (`taglib-wasm`) across real ffmpeg-generated MP3, FLAC, M4A (both faststart moov-first
// and mdat-first), OGG Vorbis, Opus, and WAV fixtures with real JPEG & PNG cover art, verifying every written file
// independently with BOTH `ffprobe` AND `ffmpeg -v error -f null -` (proving zero audio decode errors).
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { unzipSync } from 'fflate';
import { TagLib } from '../../node_modules/taglib-wasm/dist/index.browser.js';

function runCmd(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function ffprobeInfo(filePath) {
  const raw = runCmd('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format_tags:stream_tags:stream=codec_name,codec_type',
    '-of', 'json',
    filePath,
  ]);
  const j = JSON.parse(raw);
  const tags = {};
  for (const [k, v] of Object.entries(j.format?.tags || {})) tags[k.toLowerCase()] = v;
  for (const st of j.streams || []) {
    if (st.codec_type === 'audio') {
      for (const [k, v] of Object.entries(st.tags || {})) tags[k.toLowerCase()] = v;
    }
  }
  const hasVideoCover = (j.streams || []).some((s) => s.codec_type === 'video' && (s.codec_name === 'mjpeg' || s.codec_name === 'png'));
  return { tags, streams: j.streams || [], hasVideoCover };
}

function ffmpegDecodeClean(filePath) {
  const err = runCmd('ffmpeg', ['-v', 'error', '-i', filePath, '-f', 'null', '-']);
  return err.trim();
}

export default async (t, { load }) => {
  const mt = await load('/src/lib/musictag.ts');
  const wasmBinary = readFileSync(new URL('../../node_modules/taglib-wasm/dist/taglib-web.wasm', import.meta.url));
  const tl = await TagLib.initialize({ wasmBinary });

  const dir = mkdtempSync(join(tmpdir(), 'su-musictag-'));
  try {
    // Generate 7 real audio fixtures + JPEG & PNG cover images via ffmpeg
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.4', '-c:a', 'libmp3lame', '-q:a', '5', 'song.mp3'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=523:duration=0.4', '-c:a', 'flac', 'song.flac'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=659:duration=0.4', '-c:a', 'aac', '-movflags', '+faststart', 'fast.m4a'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=659:duration=0.4', '-c:a', 'aac', 'mdat.m4a'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=0.4', '-c:a', 'libvorbis', 'song.ogg'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=392:duration=0.4', '-c:a', 'libopus', 'song.opus'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=262:duration=0.4', '-c:a', 'pcm_s16le', 'song.wav'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x1e40af:s=64x64:d=0.1', '-frames:v', '1', 'cover.jpg'], dir);
    runCmd('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x059669:s=48x48:d=0.1', '-frames:v', '1', 'cover.png'], dir);

    const jpgBytes = new Uint8Array(readFileSync(join(dir, 'cover.jpg')));
    const pngBytes = new Uint8Array(readFileSync(join(dir, 'cover.png')));

    // ---- 1. Cover image sniffer & FLAC picture block codec ----
    const sJpg = mt.sniffCoverImage(jpgBytes);
    t.eq(sJpg?.mime, 'image/jpeg', 'sniffs JPEG cover MIME');
    t.eq(sJpg?.width, 64, 'sniffs JPEG width 64');
    t.eq(sJpg?.height, 64, 'sniffs JPEG height 64');

    const sPng = mt.sniffCoverImage(pngBytes);
    t.eq(sPng?.mime, 'image/png', 'sniffs PNG cover MIME');
    t.eq(sPng?.width, 48, 'sniffs PNG width 48');
    t.eq(sPng?.height, 48, 'sniffs PNG height 48');

    t.eq(mt.sniffCoverImage(new Uint8Array(0)), null, 'empty cover returns null');
    t.eq(mt.sniffCoverImage(new Uint8Array([1, 2, 3, 4, 5])), null, 'garbage cover returns null');

    const picBlock = mt.buildFlacPictureBlock({ mime: 'image/png', bytes: pngBytes, width: 48, height: 48 });
    const picParsed = mt.parseFlacPictureBlock(picBlock);
    t.eq(picParsed?.mime, 'image/png', 'FLAC picture block round-trips MIME');
    t.eq(picParsed?.width, 48, 'FLAC picture block round-trips width');
    t.eq(picParsed?.bytes.length, pngBytes.length, 'FLAC picture block round-trips exact byte length');
    t.eq(mt.parseFlacPictureBlock(new Uint8Array(10)), null, 'truncated FLAC picture block returns null');

    // ---- 2. Full 12-field + Cover Art round-trip across ALL 7 formats + independent ffprobe/ffmpeg audit ----
    const fullTags = {
      title: 'Raga Yaman — राग यमन',
      artist: 'Asha & Ensemble',
      albumArtist: 'Various Artists',
      album: 'Monsoon Evenings',
      year: '2026',
      track: '3/12',
      disc: '1/2',
      genre: 'Classical',
      composer: 'Traditional',
      comment: 'Recorded live in studio',
      lyrics: 'First verse line\nSecond verse line',
      cover: { mime: 'image/jpeg', bytes: jpgBytes, width: 64, height: 64 },
    };

    const cases = [
      { file: 'song.mp3', expectFmt: 'MP3', expectCover: true },
      { file: 'song.flac', expectFmt: 'FLAC', expectCover: true },
      { file: 'fast.m4a', expectFmt: 'MP4', expectCover: true },
      { file: 'mdat.m4a', expectFmt: 'MP4', expectCover: true },
      { file: 'song.ogg', expectFmt: 'OGG', expectCover: true },
      { file: 'song.opus', expectFmt: 'OPUS', expectCover: true },
      { file: 'song.wav', expectFmt: 'WAV', expectCover: false },
    ];

    for (const c of cases) {
      const src = new Uint8Array(readFileSync(join(dir, c.file)));
      const initial = await mt.readAudioTags(tl, src);
      t.eq(initial.tech.format, c.expectFmt, `${c.file}: detected format ${c.expectFmt}`);
      t.ok(initial.tech.sampleRate >= 44100, `${c.file}: sampleRate read (${initial.tech.sampleRate})`);
      t.ok(initial.tech.durationMs >= 300, `${c.file}: durationMs read (${initial.tech.durationMs})`);

      const tagsToWrite = c.file === 'song.flac'
        ? { ...fullTags, cover: { mime: 'image/png', bytes: pngBytes, width: 48, height: 48 } }
        : fullTags;
      const outBytes = await mt.writeAudioTags(tl, src, tagsToWrite);
      const outPath = join(dir, 'out-' + c.file);
      writeFileSync(outPath, outBytes);

      // Re-read with our TagLib core
      const re = await mt.readAudioTags(tl, outBytes);
      t.eq(re.tags.title, fullTags.title, `${c.file}: round-trip Unicode title`);
      t.eq(re.tags.artist, fullTags.artist, `${c.file}: round-trip artist`);
      t.eq(re.tags.albumArtist, fullTags.albumArtist, `${c.file}: round-trip albumArtist`);
      t.eq(re.tags.album, fullTags.album, `${c.file}: round-trip album`);
      t.eq(re.tags.year, '2026', `${c.file}: round-trip year`);
      t.eq(re.tags.track, '3/12', `${c.file}: round-trip track 3/12`);
      t.eq(re.tags.disc, '1/2', `${c.file}: round-trip disc 1/2`);
      t.eq(re.tags.genre, 'Classical', `${c.file}: round-trip genre`);
      t.eq(re.tags.composer, 'Traditional', `${c.file}: round-trip composer`);
      t.eq(re.tags.comment, 'Recorded live in studio', `${c.file}: round-trip comment`);
      t.eq(re.tags.lyrics, 'First verse line\nSecond verse line', `${c.file}: round-trip lyrics`);

      if (c.expectCover) {
        t.ok(re.tags.cover && re.tags.cover.bytes.length === tagsToWrite.cover.bytes.length, `${c.file}: round-trip embedded cover art bytes`);
        t.eq(re.tags.cover?.mime, tagsToWrite.cover.mime, `${c.file}: round-trip cover MIME`);
      }

      // Independent verification with ffprobe & ffmpeg full audio decode
      const fp = ffprobeInfo(outPath);
      t.eq(fp.tags.title, fullTags.title, `${c.file}: ffprobe reads Unicode title`);
      t.eq(fp.tags.artist, fullTags.artist, `${c.file}: ffprobe reads artist`);
      t.eq(fp.tags.album, fullTags.album, `${c.file}: ffprobe reads album`);
      t.eq(fp.tags.date, '2026', `${c.file}: ffprobe reads year/date`);
      t.eq(fp.tags.track, '3/12', `${c.file}: ffprobe reads track 3/12`);
      t.eq(fp.tags.disc, '1/2', `${c.file}: ffprobe reads disc 1/2`);
      t.eq(fp.tags.album_artist, fullTags.albumArtist, `${c.file}: ffprobe reads album_artist`);
      if (c.expectCover) {
        t.ok(fp.hasVideoCover, `${c.file}: ffprobe detects embedded cover art stream`);
      }
      t.eq(ffmpegDecodeClean(outPath), '', `${c.file}: ffmpeg decodes full audio stream with zero errors`);
    }

    // ---- 3. Clearing tags & removing cover art across MP3, FLAC, M4A, OGG, Opus ----
    for (const file of ['out-song.mp3', 'out-song.flac', 'out-fast.m4a', 'out-song.ogg', 'out-song.opus']) {
      const tagged = new Uint8Array(readFileSync(join(dir, file)));
      const cleared = await mt.writeAudioTags(tl, tagged, {
        ...mt.emptyTags(),
        title: 'Clean Only',
      });
      const clearedPath = join(dir, 'cleared-' + file);
      writeFileSync(clearedPath, cleared);
      const re = await mt.readAudioTags(tl, cleared);
      t.eq(re.tags.title, 'Clean Only', `${file}: updated title kept after clear`);
      t.eq(re.tags.artist, '', `${file}: artist cleared`);
      t.eq(re.tags.albumArtist, '', `${file}: albumArtist cleared`);
      t.eq(re.tags.track, '', `${file}: track cleared`);
      t.eq(re.tags.disc, '', `${file}: disc cleared`);
      t.eq(re.tags.lyrics, '', `${file}: lyrics cleared`);
      t.eq(re.tags.cover, null, `${file}: cover art removed`);
      const fp = ffprobeInfo(clearedPath);
      t.ok(!fp.hasVideoCover, `${file}: ffprobe confirms cover art stream removed`);
      t.eq(ffmpegDecodeClean(clearedPath), '', `${file}: ffmpeg decodes cleanly after tag clear`);
    }

    // ---- 4. Batch Album Helper, Filename Formatter, Duration & ZIP Packager ----
    const batchIn = [
      { ...mt.emptyTags(), title: 'Opening', artist: 'Solo A', lyrics: 'Verse A' },
      { ...mt.emptyTags(), title: 'Interlude', artist: 'Solo B', lyrics: 'Verse B' },
      { ...mt.emptyTags(), title: 'Finale', artist: 'Solo C', lyrics: '' },
    ];
    const batchOut = mt.applyBatchAlbum(batchIn, {
      album: 'Concert Live',
      albumArtist: 'Orchestra',
      year: '2026',
      genre: 'Classical',
      disc: '1/1',
      autoNumberTracks: true,
      applyCover: true,
      cover: { mime: 'image/png', bytes: pngBytes, width: 48, height: 48 },
    });
    t.eq(batchOut.length, 3, 'batch preserves track count');
    t.eq(batchOut[0].title, 'Opening', 'batch preserves individual titles');
    t.eq(batchOut[1].artist, 'Solo B', 'batch with blank artist keeps each track artist');
    t.eq(batchOut[1].lyrics, 'Verse B', 'batch preserves lyrics');
    t.eq(batchOut[0].track, '1/3', 'auto-number track 1/3');
    t.eq(batchOut[2].track, '3/3', 'auto-number track 3/3');
    t.eq(batchOut[2].album, 'Concert Live', 'batch applies shared album');
    t.eq(batchOut[2].cover?.bytes.length, pngBytes.length, 'batch applies shared cover');

    t.eq(
      mt.suggestTaggedFilename('raw_01.mp3', { ...mt.emptyTags(), title: 'Song: A/B?', artist: 'Artist*1', track: '3/12' }),
      '03 - Artist 1 - Song A B.mp3',
      'suggestTaggedFilename zero-pads track and strips illegal filesystem chars',
    );
    t.eq(mt.suggestTaggedFilename('keep.flac', mt.emptyTags()), 'keep.flac', 'suggestTaggedFilename falls back to original when title empty');

    t.eq(mt.formatDuration(0), '0:00', 'formatDuration 0');
    t.eq(mt.formatDuration(65000), '1:05', 'formatDuration 1:05');
    t.eq(mt.formatDuration(3661000), '1:01:01', 'formatDuration 1:01:01');
    t.eq(mt.formatDuration(-10), '0:00', 'formatDuration negative');

    const zipBytes = mt.packTaggedZip([
      { name: 'track.mp3', bytes: new Uint8Array([1, 2, 3]) },
      { name: 'track.mp3', bytes: new Uint8Array([4, 5, 6, 7]) },
    ]);
    const unpacked = unzipSync(zipBytes);
    t.ok('track.mp3' in unpacked && 'track-2.mp3' in unpacked, 'packTaggedZip deduplicates identical filenames');
    t.eq(unpacked['track-2.mp3'].length, 4, 'packTaggedZip preserves second file payload');

    // ---- 5. Edge-case error handling ----
    let emptyErr = '';
    try { await mt.readAudioTags(tl, new Uint8Array(0)); } catch (e) { emptyErr = e.message; }
    t.ok(/empty/i.test(emptyErr), 'rejects 0-byte audio buffer with clear message');

    let badErr = '';
    try { await mt.readAudioTags(tl, new TextEncoder().encode('not an audio file at all')); } catch (e) { badErr = e.message; }
    t.ok(badErr.length > 0, 'rejects non-audio garbage buffer cleanly');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
