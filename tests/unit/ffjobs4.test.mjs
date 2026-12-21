// FFmpeg tab, creator sets E–I (src/lib/ffjobs.ts): pure helpers, exhaustive edge cases & refusals, and native FFmpeg
// 6.1 execution with decoded pixel, frequency, loudness, stream, and duration read-back.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export default async (t, { load, root, wasm }) => {
  const J = await load('/src/lib/ffjobs.ts');
  const EX = await load('/src/lib/ffexplain.ts');
  const { bindAudio } = await load('/src/wasm/audio.ts');
  const { haveNative, probeLog, ffprobe, info, near, frame, mean, mad, pcm, rms, goertzel, md5, onset } = await import(pathToFileURL(`${root}/tests/lib/ffread.mjs`).href);
  const M = (n) => `${root}/tests/fixtures/media/${n}`, IMG = (n) => `${root}/tests/fixtures/images/${n}`;
  const P = (x) => ({ ...J.EMPTY_PROBE, streams: [], meta: [], ...x });
  const vid = P({ dur: 6, w: 640, h: 360, fps: 25, video: true, vcodec: 'h264', audio: true, acodec: 'aac', rate: 48000, channels: 1, layout: 'mono' });
  const aud = P({ dur: 6, audio: true, acodec: 'pcm_s16le', rate: 48000, channels: 1, layout: 'mono' });
  const C = (p, x = {}) => ({ in1: 'in1.mp4', p, ext: 'mp4', ...x });
  const refuse = (job, o, c, re, what) => {
    let m = '';
    try { const b = J.buildJob(job, { ...J.DEFAULTS, ...o }, c); m = `(built: ${b.args.join(' ').slice(0, 80)})`; } catch (e) { m = e.message; }
    t.ok(re.test(m), `${what}: "${m}"`);
  };

  // ================================================================ Set E pure helpers
  const scLog = '[scdet @ 0x1] lavfi.scd.score: 20.5, lavfi.scd.time: 1\n[scdet @ 0x1] lavfi.scd.score: 18.1, lavfi.scd.time: 1.04\n[scdet @ 0x1] lavfi.scd.score: 26.8, lavfi.scd.time: 2\n';
  t.eq(J.parseSceneTimes(scLog), [1, 1.04, 2], 'parseSceneTimes extracts sorted unique times');
  t.eq(J.filterSceneCuts([0.2, 1, 1.04, 2, 2.8], 3, 0.5), [1, 2], 'filterSceneCuts drops edges and near-duplicates');
  const picked = J.pickTeaserClips([1.0, 4.0], 10, 3, 1.5);
  t.ok(picked.length === 3 && picked.every(([a, b]) => near(b - a, 1.5, 0.01)) && picked.some(([a]) => a === 1) && picked.some(([a]) => a === 4),
    `pickTeaserClips uses scene starts and fills remaining evenly: ${JSON.stringify(picked)}`);
  t.eq(J.pickTeaserClips([], 10, 3, 2).length, 3, 'pickTeaserClips even fallback');

  // Set E refusals
  refuse('punchin', {}, C(aud, { in1: 'in1.wav', ext: 'wav' }), /needs a video/, 'punchin on audio');
  refuse('punchin', { piAt: '9' }, C(vid), /only 6 s long/, 'punchin start >= dur');
  refuse('punchin', { piZoom: '5' }, C(vid), /between 1\.1× and 3×/, 'punchin zoom > 3');
  refuse('freezeframe', { ffAt: '7' }, C(vid), /only 6 s long/, 'freezeframe after end');
  refuse('freezeframe', { ffHold: '20' }, C(vid), /between 0\.5 and 15/, 'freezeframe hold > 15s');
  refuse('speedramp', { srFrom: '3', srTo: '2' }, C(vid), /End time must be after/, 'speedramp end <= start');
  refuse('speedramp', { srSpeed: '1', srOutside: '1' }, C(vid), /different speed/, 'speedramp identical speeds');
  refuse('canvas', { cvDur: '6', cvFade: '1' }, C(vid), /Need at least 7 s/, 'canvas longer than video');
  refuse('canvas', { cvDur: '4', cvFade: '3' }, C(vid), /half the loop length/, 'canvas fade > L/2');
  refuse('teaser', { tsCount: '4', tsClipLen: '2' }, C(vid), /exceed its length/, 'teaser total >= dur');
  refuse('scenesplit', { ssMin: '0.1' }, C(vid), /between 0\.2 and 30/, 'scenesplit min < 0.2s');

  // ================================================================ native FFmpeg 6.1 execution
  if (!haveNative()) { t.ok(true, 'native ffmpeg / ffprobe not installed — run checks skipped'); return; }
  const tmp = mkdtempSync(join(tmpdir(), 'ffjobs4-'));
  let n = 0;
  const run = (job, o, files) => {
    const dir = join(tmp, `j${++n}-${job}`); mkdirSync(join(dir, 'in'), { recursive: true }); mkdirSync(join(dir, 'work'));
    const names = files.map((f, i) => { const nm = `in${i + 1}.${f.split('.').pop().toLowerCase()}`; copyFileSync(f, join(dir, 'in', nm)); return nm; });
    const probes = files.map((f) => (/\.srt$|\.vtt$|\.cube$/i.test(f) ? J.EMPTY_PROBE : J.parseProbe(probeLog(f))));
    const ext2 = names[1]?.split('.').pop();
    const text2 = files[1] && /\.(srt|vtt|cube)$/i.test(files[1]) ? readFileSync(files[1], 'utf8') : undefined;
    const c = { in1: names[0], in2: names[1], p: probes[0], p2: probes[1], ext: names[0].split('.').pop(), ext2, text2 };
    const fontDir = `${root}/public/vendor/fonts`;
    const ex = (b) => {
      for (const [pth, text] of b.writes || []) writeFileSync(join(dir, pth.replace(/^\/work\//, 'work/')), text.replaceAll('/in/', `${dir}/in/`));
      const args = b.args.map((x) => (/^in\d+\.\w+$/.test(x) ? join(dir, 'in', x) : x.replaceAll('/in/', `${dir}/in/`).replaceAll('/work/', `${dir}/work/`).replaceAll('/fonts', fontDir)));
      const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 });
      return { code: r.status, log: r.stderr };
    };
    let b;
    try {
      b = J.buildJob(job, { ...J.DEFAULTS, ...o }, c);
      if (b.then) { const r = ex(b); if (r.code) return { error: `measuring: ${r.log.slice(-300)}` }; b = b.then(r.log); }
      const r = ex(b);
      if (r.code) return { error: r.log.split('\n').filter((l) => /rror|nvalid|fail/i.test(l)).slice(0, 3).join(' | ') || r.log.slice(-300) };
      const outs = b.pattern ? readdirSync(dir).filter((x) => b.pattern.test(x)).sort() : b.outputs.filter((x) => existsSync(join(dir, x)));
      return { dir, b, outs, out: outs[0] && join(dir, outs[0]), note: b.note || '' };
    } catch (e) { return { refused: e.message }; }
  };
  const ok = (r, what) => { if (r.error || r.refused) { t.ok(false, `${what}: ${r.error || r.refused}`); return false; } return true; };

  // ---------------------------------------------------------------- 1. punchin zoom
  let r = run('punchin', { piAt: '0.5', piDur: '1.5', piZoom: '2', piStyle: 'snap' }, [M('clip.mp4')]);
  if (ok(r, 'punchin snap 2x')) {
    const i = info(r.out), f0 = frame(r.out, 0.1), o0 = frame(M('clip.mp4'), 0.1), f1 = frame(r.out, 1.2), o1 = frame(M('clip.mp4'), 1.2);
    t.ok(i.v.width === 640 && i.v.height === 360 && md5(r.out, '0:a') === md5(M('clip.mp4'), '0:a') && mad(f0, o0) < 8 && mad(f1, o1) > 25,
      `punchin snap 2×: untouched at 0.1s (${mad(f0, o0).toFixed(1)}), zoomed at 1.2s (${mad(f1, o1).toFixed(1)}), audio bit-exact`);
  }
  r = run('punchin', { piAt: '0.5', piDur: '1.5', piZoom: '1.5', piStyle: 'smooth', piFocus: 'tl' }, [M('clip.mp4')]);
  if (ok(r, 'punchin smooth 1.5x')) t.ok(near(info(r.out).dur, 3, 0.1), `punchin smooth: ${info(r.out).dur} s`);

  // ---------------------------------------------------------------- 2. freezeframe
  r = run('freezeframe', { ffAt: '1', ffHold: '2' }, [M('clip.mp4')]);
  if (ok(r, 'freezeframe 2s')) {
    const i = info(r.out), a = frame(r.out, 1.3), b = frame(r.out, 2.5), x = pcm(r.out, 1, 48000);
    const freezeDb = rms(x, 1.3 * 48000, 2.7 * 48000), talkDb = rms(x, 0.2 * 48000, 0.8 * 48000);
    t.ok(near(i.dur, 5, 0.15) && mad(a, b) < 2 && freezeDb < -60 && talkDb > -30,
      `freezeframe: 3s+2s=${i.dur}s, frozen MAD=${mad(a, b).toFixed(2)}, silence=${freezeDb.toFixed(1)} dB, speech=${talkDb.toFixed(1)} dB`);
  }

  // ---------------------------------------------------------------- 3. speedramp
  r = run('speedramp', { srFrom: '1', srTo: '2', srSpeed: '2', srOutside: '1' }, [M('clip.mp4')]); // 1 + 0.5 + 1 = 2.5 s
  if (ok(r, 'speedramp 2x middle')) {
    const i = info(r.out);
    t.ok(near(i.dur, 2.5, 0.15) && i.a.length === 1, `speedramp 2× middle: 3s → ${i.dur} s · ${r.note}`);
  }
  r = run('speedramp', { srFrom: '0.5', srTo: '1.5', srSpeed: '0.5', srOutside: '1' }, [M('silent-320.mp4')]); // silent video
  if (ok(r, 'speedramp silent video')) t.ok(near(info(r.out).dur, info(M('silent-320.mp4')).dur + 1, 0.2) && info(r.out).a.length === 0, `speedramp silent: ${info(r.out).dur} s`);

  // ---------------------------------------------------------------- 4. split exact lengths
  r = run('split', { splitBy: 'parts', splitParts: '4', splitExact: true }, [M('kf6.mp4')]); // 6s / 4 = 1.5s exact parts!
  if (ok(r, 'split exact 4 parts of 6s')) {
    const durs = r.outs.map((x) => info(join(r.dir, x)).dur);
    t.ok(r.outs.length === 4 && durs.every((d) => near(d, 1.5, 0.15)), `split exact 4 parts of 6s: [${durs.map((d) => d.toFixed(2)).join(', ')}] s`);
  }

  // ---------------------------------------------------------------- 5. seamless loop / Spotify Canvas
  r = run('canvas', { cvStart: '0', cvDur: '4', cvFade: '1', cvShape: '9:16', cvFit: 'crop' }, [M('kf6.mp4')]);
  if (ok(r, 'canvas 9:16 4s loop')) {
    const i = info(r.out), fFirst = frame(r.out, 0.02), fLast = frame(r.out, 3.96);
    t.ok(i.v.width === 720 && i.v.height === 1280 && near(i.dur, 4, 0.15) && i.a.length === 0 && mad(fFirst, fLast) < 12,
      `canvas 9:16 seamless loop: ${i.v.width}×${i.v.height}, ${i.dur} s, start↔end seam MAD=${mad(fFirst, fLast).toFixed(1)}`);
  }

  // ---------------------------------------------------------------- 6. teaser
  r = run('teaser', { tsCount: '3', tsClipLen: '1', tsMode: 'scenes' }, [M('kf6.mp4')]);
  if (ok(r, 'teaser 3x1s')) t.ok(near(info(r.out).dur, 3, 0.2) && /Teaser of 3 clips/.test(r.note), `teaser 3×1s: ${info(r.out).dur} s · ${r.note}`);

  // ---------------------------------------------------------------- 7. scenesplit (scdet → segment clips)
  r = run('scenesplit', { ssSens: 'medium', ssMin: '0.5' }, [M('scenes.mp4')]); // 3 scenes of 1s each: red, blue, pattern
  if (ok(r, 'scenesplit scenes.mp4')) {
    const cols = r.outs.map((x) => mean(frame(join(r.dir, x), 0.3), [0.6, 0.05, 0.95, 0.2]).map(Math.round));
    t.ok(r.outs.length === 3 && cols[0][0] > 200 && cols[0][2] < 60 && cols[1][2] > 200 && cols[1][0] < 60,
      `scenesplit into 3 clips (${r.outs.join(', ')}): scene1 red ${cols[0]}, scene2 blue ${cols[1]} · ${r.note}`);
  }
  r = run('scenesplit', { ssSens: 'low' }, [M('dot.mp4')]); // smooth single scene → refused
  t.ok(/No scene cuts were found/.test(r.refused || ''), `scenesplit single scene refused: "${r.refused}"`);

  // ================================================================ Set F: pure helpers, audio.wasm xcorrLag, refusals
  t.eq(J.gapCutPoints([[0, 0.8], [1.5, 2.5], [4.0, 5.2], [6.8, 7.0]], 7.0, 1.0), [2.0, 4.6], 'gapCutPoints skips leading/trailing silence and cuts midpoints');
  t.eq(J.gapCutPoints([[0.5, 1.5], [3.5, 4.5]], 5.0, 2.0), [], 'gapCutPoints respects minTrack margin from ends');
  const stereoVid = P({ dur: 6, w: 640, h: 360, fps: 25, video: true, vcodec: 'h264', audio: true, acodec: 'aac', rate: 48000, channels: 2, layout: 'stereo' });
  const twoTracks = P({ dur: 2, video: true, audio: true, channels: 2, streams: [
    { kind: 'video', codec: 'h264', tag: '', pic: false, lang: '', ch: 0, layout: '', title: '' },
    { kind: 'audio', codec: 'aac', tag: '', pic: false, lang: '', ch: 2, layout: 'stereo', title: 'Desktop' },
    { kind: 'audio', codec: 'pcm_s16le', tag: '', pic: false, lang: '', ch: 1, layout: 'mono', title: 'Mic' },
  ] });
  t.eq(J.audioTracksOf(twoTracks).map((x) => x.label), ['Track 1 — Desktop [aac, stereo]', 'Track 2 — Mic [pcm_s16le, mono]'], 'audioTracksOf lists audio streams with titles');

  // Set F refusals
  refuse('repair', { rpDeclip: false, rpDeclick: false, rpDenoise: 'off', rpDialogue: false }, C(vid), /at least one repair step/, 'repair nothing enabled');
  refuse('repair', { rpDialogue: true }, C(vid), /Dialogue boost requires stereo/, 'repair dialogue boost on mono');
  refuse('obstracks', {}, C(vid), /fewer than 2 audio tracks/, 'obstracks on single-track file');
  refuse('obstracks', { obsMode: 'mix', obsTracks: '0' }, C(twoTracks), /at least 2 tracks to mix/, 'obstracks mix with 1 track');
  refuse('obstracks', { obsMode: 'keep', obsTracks: '0,1' }, C(twoTracks), /single audio track to keep/, 'obstracks keep with 2 tracks');
  refuse('gapsplit', { gsMinTrack: '4' }, C(vid), /lower the minimum track length/, 'gapsplit minTrack*2 >= dur');
  refuse('karaoke', {}, C(vid), /requires stereo audio.*mono/, 'karaoke on mono');
  refuse('micsync', {}, C(vid), /Choose the separate microphone/, 'micsync without 2nd file');
  refuse('micsync', { msMax: '90' }, C(vid, { in2: 'in2.wav', p2: aud }), /between 1 and 60/, 'micsync max lag > 60s');
  { let m = ''; try { J.buildMicSyncApply(C(vid, { in2: 'in2.wav', p2: aud }), { ...J.DEFAULTS }, 0.1, 3.2); } catch (e) { m = e.message; } t.ok(/Could not match.*confidence 3\.2/.test(m), `micsync low SNR refused: "${m}"`); }

  // audio.wasm GCC-PHAT xcorrLag unit tests (positive, negative, zero, unrelated noise)
  const au = bindAudio(await wasm('audio'));
  {
    let st = 0x9e3779b9;
    const rnd = () => { st ^= st << 13; st ^= st >>> 17; st ^= st << 5; return ((st >>> 0) / 0xffffffff) * 2 - 1; };
    const sr = 8000, N = sr * 3;
    const ref = Float32Array.from({ length: N }, (_, i) => (Math.sin(2 * Math.PI * 2.3 * i / sr) > 0 ? 1 : 0.05) * (0.4 * Math.sin(2 * Math.PI * 300 * i / sr) + 0.4 * rnd()));
    const pos = new Float32Array(N), neg = new Float32Array(N), un = Float32Array.from({ length: N }, () => rnd());
    for (let i = 1000; i < N; i++) pos[i] = ref[i - 1000] * 0.7 + 0.05 * rnd();
    for (let i = 0; i < N - 1400; i++) neg[i] = ref[i + 1400] * 0.8 + 0.05 * rnd();
    const rp = au.xcorrLag(ref, pos, sr * 2), rn = au.xcorrLag(ref, neg, sr * 2), ru = au.xcorrLag(ref, un, sr * 2);
    t.ok(near(rp.lag, 1000, 1) && rp.snr > 30, `audio.wasm xcorrLag +1000: lag=${rp.lag.toFixed(2)}, snr=${rp.snr.toFixed(1)}`);
    t.ok(near(rn.lag, -1400, 1) && rn.snr > 30, `audio.wasm xcorrLag -1400: lag=${rn.lag.toFixed(2)}, snr=${rn.snr.toFixed(1)}`);
    t.ok(ru.snr < J.MICSYNC_MIN_SNR, `audio.wasm xcorrLag unrelated noise below threshold: snr=${ru.snr.toFixed(2)}`);
  }

  // ---- native FFmpeg 6.1 execution for Set F
  // 8. audio repair (stereo dialogue boost + declip + declick + denoise, video copied)
  r = run('repair', { rpDeclip: true, rpDeclick: true, rpDenoise: 'medium', rpDialogue: true }, [M('stereo.mp4')]);
  if (ok(r, 'repair stereo + dialogue boost')) {
    const i = info(r.out);
    t.ok(i.a[0].channels === 2 && md5(r.out, '0:v') === md5(M('stereo.mp4'), '0:v'), `repair stereo + dialogue boost: video bit-exact, 2ch stereo out · ${r.note}`);
  }
  r = run('repair', { rpDeclip: true, rpDeclick: false, rpDenoise: 'light', rpDialogue: false }, [M('noisy-tone.wav')]);
  if (ok(r, 'repair mono wav')) t.ok(near(info(r.out).dur, info(M('noisy-tone.wav')).dur, 0.1), `repair mono wav: ${info(r.out).dur} s`);

  // 9. OBS multi-track (extract, mix, keep on obs.mkv)
  r = run('obstracks', { obsMode: 'extract', obsFmt: 'm4a', obsTracks: '' }, [M('obs.mkv')]);
  if (ok(r, 'obstracks extract')) {
    t.ok(r.outs.length === 2 && r.outs.includes('track-1.m4a') && r.outs.includes('track-2-Mic.m4a'), `obstracks extract: ${r.outs.join(', ')}`);
  }
  r = run('obstracks', { obsMode: 'mix', obsTracks: '0,1' }, [M('obs.mkv')]);
  if (ok(r, 'obstracks mix')) {
    const i = info(r.out);
    t.ok(i.a.length === 1 && md5(r.out, '0:v') === md5(M('obs.mkv'), '0:v'), `obstracks mix: 1 mixed audio track, video bit-exact · ${r.note}`);
  }
  r = run('obstracks', { obsMode: 'keep', obsTracks: '1' }, [M('obs.mkv')]);
  if (ok(r, 'obstracks keep track 2')) {
    const i = info(r.out);
    t.ok(i.a.length === 1 && i.a[0].codec_name === 'pcm_s16le' && md5(r.out, '0:v') === md5(M('obs.mkv'), '0:v'), `obstracks keep Mic: pcm_s16le kept, video bit-exact`);
  }

  // 10. Split at silent gaps (pauses.wav: leading 0-1s, tone 1-2s, internal gap 2-3.5s, tone 3.5-4.5s, trailing 4.5-5.5s -> 2 tracks)
  r = run('gapsplit', { gsLevel: '-40', gsGap: '0.8', gsMinTrack: '1' }, [M('pauses.wav')]);
  if (ok(r, 'gapsplit pauses.wav')) {
    t.ok(r.outs.length === 2 && /Split at 1 silent gap \(0:02\.75\) into 2 tracks/.test(r.note), `gapsplit into 2 tracks (${r.outs.join(', ')}): ${r.note}`);
  }

  // 11. Karaoke centre vocal cancel (with & without bass-keep on karaoke-mix.wav: 1000 Hz centred, 440 Hz left, 80 Hz centred)
  const leftCh = (p) => { const s = pcm(p, 2, 16000); return Float32Array.from({ length: s.length >> 1 }, (_, i) => s[i * 2]); };
  r = run('karaoke', { krBass: true, krCutoff: '120' }, [M('karaoke-mix.wav')]);
  if (ok(r, 'karaoke bass-keep')) {
    const oL = leftCh(M('karaoke-mix.wav')), x = leftCh(r.out), a0 = 4000, a1 = 28000;
    const vOrig = goertzel(oL, 16000, 1000, a0, a1);
    const vOut = goertzel(x, 16000, 1000, a0, a1), gOut = goertzel(x, 16000, 440, a0, a1), bOut = goertzel(x, 16000, 80, a0, a1);
    t.ok(vOrig - vOut > 25 && gOut > -20 && bOut > -22, `karaoke bass-keep: 1 kHz vocal dropped ${(vOrig - vOut).toFixed(1)} dB, 440 Hz guitar ${gOut.toFixed(1)} dB, 80 Hz bass kept ${bOut.toFixed(1)} dB`);
  }
  r = run('karaoke', { krBass: false }, [M('karaoke-mix.wav')]);
  if (ok(r, 'karaoke full phase cancel')) {
    const x = leftCh(r.out), a0 = 4000, a1 = 28000;
    const vOut = goertzel(x, 16000, 1000, a0, a1), bOut = goertzel(x, 16000, 80, a0, a1), gOut = goertzel(x, 16000, 440, a0, a1);
    t.ok(vOut < -45 && bOut < -45 && gOut > -20, `karaoke raw L-R: 1 kHz ${vOut.toFixed(1)} dB, 80 Hz ${bOut.toFixed(1)} dB, 440 Hz ${gOut.toFixed(1)} dB`);
  }

  // 12. Separate-mic FFT auto-sync end-to-end (extract 8 kHz f32le → audio.wasm xcorrLag → buildMicSyncApply)
  {
    const dir = join(tmp, 'j-micsync'); mkdirSync(join(dir, 'in'), { recursive: true });
    copyFileSync(M('micsync-cam.mp4'), join(dir, 'in/in1.mp4'));
    copyFileSync(M('micsync-mic.wav'), join(dir, 'in/in2.wav'));
    const p1 = J.parseProbe(probeLog(M('micsync-cam.mp4'))), p2 = J.parseProbe(probeLog(M('micsync-mic.wav')));
    const c = { in1: 'in1.mp4', in2: 'in2.wav', p: p1, p2, ext: 'mp4', ext2: 'wav' };
    const ex = J.buildMicSyncExtract(c, { ...J.DEFAULTS, msMax: '5' });
    const runRaw = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args.map((a) => (/^in\d+\.\w+$/.test(a) ? join(dir, 'in', a) : a))], { cwd: dir, encoding: 'utf8' });
    t.eq(runRaw(ex.refArgs).status, 0, 'micsync ref f32le extract');
    t.eq(runRaw(ex.micArgs).status, 0, 'micsync mic f32le extract');
    const rdF32 = (fn) => { const b = readFileSync(join(dir, fn)); return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 4)).slice(); };
    const { lag, snr } = au.xcorrLag(rdF32('ref.f32'), rdF32('mic.f32'), ex.maxLagSamples);
    const lagSec = lag / J.MICSYNC_SR;
    t.ok(near(lagSec, 0.35, 0.005) && snr > 20, `micsync FFT measured +0.35 s: ${(lagSec * 1000).toFixed(2)} ms (SNR ${snr.toFixed(1)}×)`);
    const b = J.buildMicSyncApply(c, { ...J.DEFAULTS, msMode: 'replace', msMax: '5' }, lagSec, snr);
    const ap = runRaw(b.args);
    t.eq(ap.status, 0, 'micsync apply ran clean');
    const outPath = join(dir, b.outputs[0]);
    const res = au.xcorrLag(pcm(M('micsync-cam.mp4'), 1, 8000), pcm(outPath, 1, 8000), 4000);
    const residMs = (res.lag / 8000) * 1000;
    t.ok(md5(outPath, '0:v') === md5(M('micsync-cam.mp4'), '0:v') && Math.abs(residMs) < 10 && res.snr > 20 && near(info(outPath).dur, 4, 0.15),
      `micsync output: video bit-exact, residual lag ${residMs.toFixed(2)} ms (SNR ${res.snr.toFixed(1)}×), dur=${info(outPath).dur}s · ${b.note}`);
  }

  // ================================================================ Set G: auto clean-up, film looks & preview
  refuse('autofix', { afWb: false, afLevels: false, afSharpen: 'off', afNlmeans: 'off' }, C(vid), /at least one clean-up step/, 'autofix nothing selected');
  refuse('autofix', {}, C(aud, { in1: 'in1.wav', ext: 'wav' }), /needs a video/, 'autofix on audio');
  refuse('looks', { lkPreset: 'none', lkGrain: 'off', lkVignette: 'off', lkBars: false }, C(vid), /nothing would change/, 'looks nothing selected');
  refuse('looks', { lkPreset: 'colorpop', lkPopColour: 'red' }, C(vid), /hex colour/, 'looks colorpop invalid hex');
  refuse('looks', {}, C(aud, { in1: 'in1.wav', ext: 'wav' }), /needs a video/, 'looks on audio');
  t.ok(J.stillPreviewArgs('/probe/prev.mp4', 1.2, 'curves=preset=vintage', 640, 360).includes('after.png'), 'stillPreviewArgs generates before.png & after.png');

  // 13. autofix (grayworld + normalize + cas, and nlmeans on small clip)
  r = run('autofix', { afWb: true, afLevels: true, afSharpen: 'medium', afNlmeans: 'off' }, [M('clip.mp4')]);
  if (ok(r, 'autofix wb+levels+cas')) {
    const i = info(r.out);
    t.ok(i.v.width === 640 && i.v.height === 360 && md5(r.out, '0:a') === md5(M('clip.mp4'), '0:a') && mad(frame(r.out, 1), frame(M('clip.mp4'), 1)) > 2,
      `autofix wb+levels+cas: ${i.v.width}×${i.v.height}, audio bit-exact · ${r.note}`);
  }
  r = run('autofix', { afWb: false, afLevels: false, afSharpen: 'off', afNlmeans: 'light' }, [M('stereo.mp4')]); // small 160×90 so nlmeans is fast
  if (ok(r, 'autofix nlmeans')) t.ok(near(info(r.out).dur, 3, 0.15) && /NLMeans/.test(r.note), `autofix nlmeans: ${r.note}`);

  // 14. looks: vintage + vignette + 2.39:1 cinemascope bars
  r = run('looks', { lkPreset: 'vintage', lkGrain: 'light', lkVignette: 'soft', lkBars: true }, [M('clip.mp4')]);
  if (ok(r, 'looks vintage+vignette+2.39 bars')) {
    const f = frame(r.out, 1), topBar = mean(f, [0.1, 0.0, 0.9, 0.1]), botBar = mean(f, [0.1, 0.9, 0.9, 1.0]), mid = mean(f, [0.2, 0.3, 0.8, 0.7]);
    t.ok(topBar.every((c) => c < 8) && botBar.every((c) => c < 8) && mid.some((c) => c > 30) && md5(r.out, '0:a') === md5(M('clip.mp4'), '0:a'),
      `looks vintage + 2.39:1 bars: top=${topBar.map(Math.round)} bot=${botBar.map(Math.round)} mid=${mid.map(Math.round)}`);
  }

  // 15. looks: B&W film (zero chroma saturation: R≈G≈B)
  r = run('looks', { lkPreset: 'bwfilm', lkGrain: 'off', lkVignette: 'off', lkBars: false }, [M('scenes.mp4')]);
  if (ok(r, 'looks bwfilm')) {
    const [rr, gg, bb] = mean(frame(r.out, 0.3), [0.5, 0.1, 0.9, 0.5]); // scene 1 was pure red!
    t.ok(Math.abs(rr - gg) < 8 && Math.abs(gg - bb) < 8, `looks B&W film desaturates red scene: RGB=[${[rr, gg, bb].map(Math.round)}]`);
  }

  // 16. looks: colour pop (keep red on scenes.mp4: red scene stays saturated, blue scene becomes grey!)
  r = run('looks', { lkPreset: 'colorpop', lkPopColour: '#ff0000', lkPopSim: 20, lkGrain: 'off', lkVignette: 'off', lkBars: false }, [M('scenes.mp4')]);
  if (ok(r, 'looks colorpop red')) {
    const redSc = mean(frame(r.out, 0.3), [0.5, 0.1, 0.9, 0.5]), blueSc = mean(frame(r.out, 1.3), [0.5, 0.1, 0.9, 0.5]);
    t.ok(redSc[0] - redSc[2] > 100 && Math.abs(blueSc[2] - blueSc[0]) < 15,
      `looks colorpop red: red scene RGB=[${redSc.map(Math.round)}] kept, blue scene RGB=[${blueSc.map(Math.round)}] desaturated`);
  }

  // 17. looks: retro VHS (chromashift + down/up scale + noise + vintage)
  r = run('looks', { lkPreset: 'vhs', lkGrain: 'medium', lkVignette: 'off', lkBars: false }, [M('clip.mp4')]);
  if (ok(r, 'looks vhs')) {
    const i = info(r.out);
    t.ok(i.v.width === 640 && i.v.height === 360 && mad(frame(r.out, 1), frame(M('clip.mp4'), 1)) > 10, `looks VHS: ${i.v.width}×${i.v.height} · ${r.note}`);
  }

  // ================================================================ Set H: pure helpers, refusals & native runs
  const cues = J.parseSrt('\uFEFF1\r\n00:00:00,200 --> 00:00:02,200\r\n<i>Hello</i> world from <b>SuperUtils</b> today!\r\n\r\n2\r\n00:00:02,500 --> 00:00:03,000\r\nNice.\r\n');
  t.eq(cues, [{ start: 0.2, end: 2.2, text: 'Hello world from SuperUtils today!' }, { start: 2.5, end: 3.0, text: 'Nice.' }], 'parseSrt strips BOM, CRLF, HTML tags');
  const assTt = J.tiktokAss(cues, { pos: 'middle', size: 'large', highlight: 'yellow', wordsPerLine: 3 }, 1080, 1920);
  t.ok(/\\k\d+\}Hello/.test(assTt) && /\\k\d+\}SuperUtils/.test(assTt) && (assTt.match(/^Dialogue:/gm) || []).length === 3, 'tiktokAss splits into 3 chunks with \\k karaoke tags');
  t.eq(J.creationEpochOf(P({ meta: [['', 'creation_time', '2026-12-21T14:30:00.000000Z']] })), 1797863400, 'creationEpochOf reads creation_time');
  t.eq(J.creationEpochOf(vid), null, 'creationEpochOf returns null when absent');

  // Set H refusals
  refuse('progressbar', { pbColour: 'nope' }, C(vid), /hex colour/, 'progressbar bad colour');
  refuse('progressbar', { pbHeight: '200' }, C(vid), /between 2 and 80/, 'progressbar huge height');
  refuse('countdown', { cdSec: '1' }, C(vid), /between 2 and 600/, 'countdown < 2s');
  refuse('countdown', { cdPreset: 'custom', cdText: '   ' }, C(vid), /Type a heading/, 'countdown blank custom heading');
  refuse('timecode', { tcMode: 'dashcam', tcDate: '' }, C(vid), /no creation_time metadata/, 'dashcam without metadata or typed date');
  refuse('tiktokcaps', {}, C(vid), /Choose a subtitle file/, 'tiktokcaps missing srt');
  refuse('tiktokcaps', {}, C(vid, { in2: 'in2.srt', ext2: 'srt', text2: 'not an srt' }), /No timed subtitle cues/, 'tiktokcaps malformed srt');
  refuse('blurbox', { blX: '', blY: '', blW: '', blH: '' }, C(vid), /Draw a box/, 'blurbox missing coords');
  refuse('blurbox', { blX: '10', blY: '10', blW: '50', blH: '50', blFrom: '2', blTo: '1' }, C(vid), /End time must be after/, 'blurbox end <= start');
  refuse('endscreen', { esMode: 'corner', esDur: '10' }, C(vid), /shorter end screen/, 'endscreen corner >= dur');

  // 18. Shorts progress bar (red bar grows across bottom edge)
  r = run('progressbar', { pbPos: 'bottom', pbHeight: '16', pbColour: '#ff0000', pbTrack: false }, [M('clip.mp4')]);
  if (ok(r, 'progressbar bottom red')) {
    const fHalf = frame(r.out, 1.5);
    const leftBar = mean(fHalf, [0.05, 0.96, 0.35, 0.995]), rightBar = mean(fHalf, [0.65, 0.96, 0.95, 0.995]);
    t.ok(leftBar[0] > 180 && leftBar[2] < 60 && leftBar[0] - rightBar[0] > 60 && md5(r.out, '0:a') === md5(M('clip.mp4'), '0:a'),
      `progressbar at 50%: left red=${leftBar.map(Math.round)} vs right=${rightBar.map(Math.round)}, audio bit-exact`);
  }

  // 19. Countdown screen & 20. Burned-in timecode (run natively when native ffmpeg has drawtext; always verified on ffmpeg.wasm 5.1.4 in ffmpeg-creator-h.e2e.mjs)
  const hasDrawtext = /\bdrawtext\b/.test(spawnSync('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8' }).stdout || '');
  if (hasDrawtext) {
    r = run('countdown', { cdPreset: 'starting', cdSub: 'Live soon', cdSec: '3', cdBg: 'indigo', cdRes: '1280x720' }, [M('tone.wav')]);
    if (ok(r, 'countdown 3s with music')) {
      const i = info(r.out), f0 = frame(r.out, 0.2), f2 = frame(r.out, 2.2), d = mad(f0, f2, [0.35, 0.42, 0.65, 0.66]);
      t.ok(i.v.width === 1280 && i.v.height === 720 && near(i.dur, 3, 0.15) && i.a.length === 1 && d > 5,
        `countdown 3s + music: ${i.v.width}×${i.v.height}, ${i.dur}s, clock MAD=${d.toFixed(1)}`);
    }
    r = run('timecode', { tcMode: 'hms', tcPos2: 'bl', tcSize: 'medium' }, [M('clip.mp4')]);
    if (ok(r, 'timecode hms')) {
      const dBox = mad(frame(r.out, 1), frame(M('clip.mp4'), 1), [0, 0.8, 0.45, 1]);
      t.ok(dBox > 10 && md5(r.out, '0:a') === md5(M('clip.mp4'), '0:a'), `timecode hms stamped bottom-left (MAD=${dBox.toFixed(1)}), audio bit-exact`);
    }
    r = run('timecode', { tcMode: 'dashcam', tcDate: '', tcPos2: 'tl', tcSize: 'medium' }, [M('phone.mov')]);
    if (ok(r, 'timecode dashcam creation_time')) {
      t.ok(/from 2026-11-20/.test(r.note) && near(info(r.out).dur, info(M('phone.mov')).dur, 0.15), `dashcam used phone.mov creation_time: ${r.note}`);
    }
  } else {
    const cdB = J.buildJob('countdown', { ...J.DEFAULTS, cdPreset: 'starting', cdSub: 'Live soon', cdSec: '10' }, C(aud, { in1: 'in1.wav', ext: 'wav' }));
    t.ok(cdB.fonts && cdB.writes?.some(([p, txt]) => p === '/work/cd-head.txt' && txt === 'Starting soon') && cdB.args.includes('-stream_loop') && cdB.args.some((a) => /eif\\:trunc/.test(a)), 'countdown command builds drawtext + writes + looped audio');
    const tcB = J.buildJob('timecode', { ...J.DEFAULTS, tcMode: 'hms' }, C(vid));
    t.ok(tcB.fonts && tcB.args.some((a) => /pts\\:hms/.test(a)), 'timecode hms command builds drawtext pts:hms');
    const ph = J.parseProbe(probeLog(M('phone.mov')));
    const dcB = J.buildJob('timecode', { ...J.DEFAULTS, tcMode: 'dashcam', tcDate: '' }, C(ph, { in1: 'in1.mov', ext: 'mov' }));
    t.ok(dcB.fonts && /from 2026-11-20/.test(dcB.note || '') && dcB.args.some((a) => /pts\\:gmtime\\:\d+/.test(a)), `dashcam command uses phone.mov creation_time: ${dcB.note}`);
  }

  // 21. TikTok word-by-word captions (.srt → animated \k ASS)
  r = run('tiktokcaps', { ttPos: 'middle', ttSize: 'large', ttHighlight: 'yellow', ttWords: '3' }, [M('clip.mp4'), M('subs.srt')]);
  if (ok(r, 'tiktokcaps')) {
    const dMid = mad(frame(r.out, 1.0), frame(M('clip.mp4'), 1.0), [0.1, 0.35, 0.9, 0.65]);
    t.ok(dMid > 5 && md5(r.out, '0:a') === md5(M('clip.mp4'), '0:a'), `tiktokcaps rendered in middle (MAD=${dMid.toFixed(1)}), audio bit-exact · ${r.note}`);
  }

  // 22. Timed blur box (blurred inside [1.0, 2.0], sharp at 0.2 s)
  r = run('blurbox', { blX: '100', blY: '60', blW: '200', blH: '140', blFrom: '1', blTo: '2', blStrength: '20' }, [M('clip.mp4')]);
  if (ok(r, 'blurbox timed 1..2s')) {
    const box = [100 / 640, 60 / 360, 300 / 640, 200 / 360];
    const dBefore = mad(frame(r.out, 0.2), frame(M('clip.mp4'), 0.2), box);
    const dDuring = mad(frame(r.out, 1.5), frame(M('clip.mp4'), 1.5), box);
    t.ok(dBefore < 8 && dDuring > 15 && md5(r.out, '0:a') === md5(M('clip.mp4'), '0:a'),
      `blurbox timed: sharp at 0.2s (MAD=${dBefore.toFixed(1)}), blurred at 1.5s (MAD=${dDuring.toFixed(1)}), audio bit-exact`);
  }

  // 23. YouTube end screen (corner shrink & append card)
  r = run('endscreen', { esMode: 'corner', esDur: '2', esPos: 'tl', esBg: 'blur', esText: 'Subscribe!' }, [M('kf6.mp4')]);
  if (ok(r, 'endscreen corner 2s')) {
    const i = info(r.out);
    t.ok(near(i.dur, 6, 0.15) && md5(r.out, '0:a') === md5(M('kf6.mp4'), '0:a') && mad(frame(r.out, 5.0), frame(M('kf6.mp4'), 5.0)) > 15,
      `endscreen corner: 6s kept, audio bit-exact, final 2s shrunk · ${r.note}`);
  }
  r = run('endscreen', { esMode: 'append', esDur: '2', esBg: 'indigo', esText: 'Thanks!' }, [M('clip.mp4')]);
  if (ok(r, 'endscreen append 2s')) {
    const i = info(r.out);
    t.ok(near(i.dur, 5, 0.15) && i.a.length === 1, `endscreen append: 3s+2s=${i.dur}s · ${r.note}`);
  }

  // ================================================================ Set I: pure helpers, ffexplain, refusals & native runs
  // ffexplain.ts
  t.eq(EX.tokenizeCommand('ffmpeg -i "my clip.mp4" \\\n -vf \'scale=1280:-2,eq=contrast=1.1\' out.mp4'),
    ['ffmpeg', '-i', 'my clip.mp4', '-vf', 'scale=1280:-2,eq=contrast=1.1', 'out.mp4'], 'tokenizeCommand handles quotes & line continuations');
  const exp = EX.explainCommand('ffmpeg -hide_banner -y -i clip.mp4 -vf "scale=1280:-2,grayworld" -af "loudnorm=I=-16" -c:v libx264 -crf 18 -movflags +faststart out.mp4');
  t.ok(/Reads clip\.mp4.*writes out\.mp4/.test(exp.summary) && exp.filters.map((x) => x.name).join(',') === 'scale,grayworld,loudnorm' && exp.warnings.length === 0,
    `explainCommand parses flags & 3 filters: ${exp.summary}`);
  t.ok(EX.explainCommand('-c:v copy').warnings.length === 2, 'explainCommand warns when input & output missing');
  t.throws(() => EX.explainCommand('   '), 'explainCommand refuses empty input');

  // Set I pure helpers
  t.near(J.driftRatio(100, 500, 'late'), 1.005, 1e-6, 'driftRatio late (+500 ms over 100 s -> 1.005× speedup)');
  t.near(J.driftRatio(100, 500, 'early'), 0.995, 1e-6, 'driftRatio early (-500 ms over 100 s -> 0.995× slowdown)');
  t.throws(() => J.driftRatio(10, 5000, 'late'), 'driftRatio refuses extreme 50% speed change');
  const chParsed = J.parseChapterLines('0:00 Intro\n0:01.5 - Middle\n0:02: Outro', 3);
  t.eq(chParsed, [{ start: 0, end: 1.5, title: 'Intro' }, { start: 1.5, end: 2, title: 'Middle' }, { start: 2, end: 3, title: 'Outro' }], 'parseChapterLines');
  const ffmeta = J.buildFfmetadata(chParsed, { title: 'My=Book;1' });
  t.ok(ffmeta.startsWith(';FFMETADATA1\n') && /title=My\\=Book\\;1/.test(ffmeta) && (ffmeta.match(/\[CHAPTER\]/g) || []).length === 3, 'buildFfmetadata escapes special chars & writes 3 chapters');
  t.eq(J.audiobookChapters(['01_Intro.wav', '02_Part_Two.wav'], [2, 3.5]), [{ start: 0, end: 2, title: '01 Intro' }, { start: 2, end: 5.5, title: '02 Part Two' }], 'audiobookChapters');

  // Set I refusals
  refuse('vfr2cfr', {}, C(aud, { in1: 'in1.wav', ext: 'wav' }), /needs a video/, 'vfr2cfr on audio');
  refuse('drift', { drMode: 'points', drSpan: '10', drErr: '0' }, C(vid), /greater than 0/, 'drift 0 ms');
  refuse('editmeta', {}, C(vid), /at least one metadata field/, 'editmeta empty');
  refuse('editmeta', {}, C(aud, { in1: 'in1.wav', ext: 'wav', in2: 'in2.png', ext2: 'png' }), /WAV does not support embedded cover art/, 'editmeta cover on WAV');
  refuse('chapters', { chList: 'not a chapter' }, C(vid), /Could not read chapter line/, 'chapters malformed line');
  refuse('chapters', { chList: '0:00 Intro\n0:10 Too late' }, C(vid), /past the file’s end/, 'chapters past end');
  refuse('ringtone', { rtKind: 'iphone', rtLen: '45' }, C(aud, { in1: 'in1.wav', ext: 'wav' }), /between 1 and 40 seconds/, 'iPhone ringtone > 40 s');
  refuse('photolapse', {}, C(vid, { ins: ['in1.png'] }), /at least 2 photos/, 'photolapse 1 photo');
  refuse('longloop', { llUnit: 'hr', llAmt: '20' }, C(vid), /between 1 minute and 12 hours/, 'longloop > 12 hours');
  refuse('longloop', { llUnit: 'min', llAmt: '1' }, C(P({ ...vid, dur: 120 })), /already 120 s long/, 'longloop shorter than input');

  // 24. VFR -> CFR
  r = run('vfr2cfr', { cfrFps: '30', cfrCrf: '20' }, [M('clip.mp4')]);
  if (ok(r, 'vfr2cfr 30fps')) {
    const i = info(r.out);
    t.ok(i.v.r_frame_rate === '30/1' && md5(r.out, '0:a') === md5(M('clip.mp4'), '0:a'), `vfr2cfr: ${i.v.r_frame_rate}, audio bit-exact`);
  }

  // 25. Slow audio drift (measured points & async)
  r = run('drift', { drMode: 'points', drSpan: '10', drErr: '200', drDir: 'late' }, [M('clip.mp4')]);
  if (ok(r, 'drift points')) {
    t.ok(md5(r.out, '0:v') === md5(M('clip.mp4'), '0:v') && /1\.020000×/.test(r.note), `drift points: video bit-exact · ${r.note}`);
  }
  r = run('drift', { drMode: 'async' }, [M('clip.mp4')]);
  if (ok(r, 'drift async')) t.ok(md5(r.out, '0:v') === md5(M('clip.mp4'), '0:v'), 'drift async: video bit-exact');

  // 26. Metadata + cover art (MP4 & MP3)
  r = run('editmeta', { emTitle: 'My Video', emArtist: 'SuperUtils', emYear: '2026' }, [M('clip.mp4'), IMG('chelsea.png')]);
  if (ok(r, 'editmeta MP4 + cover')) {
    const fp = ffprobe(r.out);
    const hasPic = fp.streams.some((s) => s.disposition?.attached_pic === 1);
    t.ok(fp.format.tags?.title === 'My Video' && fp.format.tags?.artist === 'SuperUtils' && hasPic, `editmeta MP4: title=${fp.format.tags?.title}, attached_pic=${hasPic}`);
  }
  r = run('editmeta', { emTitle: 'My Track', emAlbum: 'Album 1' }, [M('tone.mp3'), IMG('chelsea.png')]);
  if (ok(r, 'editmeta MP3 + cover')) {
    const fp = ffprobe(r.out);
    t.ok(fp.format.tags?.title === 'My Track' && fp.streams.some((s) => s.disposition?.attached_pic === 1), 'editmeta MP3: ID3 title + attached cover');
  }

  // 27. Chapters (embedded in MP4, verified via ffprobe.chapters!)
  r = run('chapters', { chList: '0:00 Intro\n0:01 Middle\n0:02 Outro' }, [M('clip.mp4')]);
  if (ok(r, 'chapters MP4')) {
    const fp = ffprobe(r.out);
    t.eq(fp.chapters.map((x) => x.tags?.title), ['Intro', 'Middle', 'Outro'], `chapters embedded: ${fp.chapters.length} chapters`);
  }

  // 28. Ringtone (iPhone .m4r & Android .mp3)
  r = run('ringtone', { rtKind: 'iphone', rtStart: '0', rtLen: '2', rtFade: true }, [M('tone.wav')]);
  if (ok(r, 'ringtone iphone .m4r')) {
    const i = info(r.out);
    t.ok(r.outs[0] === 'ringtone.m4r' && i.a[0].codec_name === 'aac' && near(i.dur, 2, 0.15), `ringtone .m4r: AAC, ${i.dur} s`);
  }
  r = run('ringtone', { rtKind: 'android_mp3', rtStart: '0', rtLen: '1.5', rtFade: true }, [M('tone.wav')]);
  if (ok(r, 'ringtone android .mp3')) t.ok(r.outs[0] === 'ringtone.mp3' && info(r.out).a[0].codec_name === 'mp3', 'ringtone .mp3 valid');

  // 29. Audiobook M4B (2 chapters + cover art)
  {
    const dir = join(tmp, 'j-audiobook'); mkdirSync(join(dir, 'in'), { recursive: true }); mkdirSync(join(dir, 'work'));
    copyFileSync(M('tone.wav'), join(dir, 'in/in1.wav'));
    copyFileSync(M('tone.mp3'), join(dir, 'in/in3.mp3'));
    copyFileSync(IMG('chelsea.png'), join(dir, 'in/in2.png'));
    const p1 = J.parseProbe(probeLog(M('tone.wav'))), p3 = J.parseProbe(probeLog(M('tone.mp3')));
    const b = J.buildJob('audiobook', { ...J.DEFAULTS, abTitle: 'My Book', abAuthor: 'Author', abBitrate: '64' },
      { in1: 'in1.wav', in2: 'in2.png', ins: ['in1.wav', 'in3.mp3'], ps: [p1, p3], p: p1, ext: 'wav', ext2: 'png', clipNames: ['01_Opening.wav', '02_Second.mp3'] });
    for (const [pth, text] of b.writes || []) writeFileSync(join(dir, pth.replace(/^\/work\//, 'work/')), text);
    const args = b.args.map((x) => (/^in\d+\.\w+$/.test(x) ? join(dir, 'in', x) : x.replaceAll('/work/', `${dir}/work/`)));
    const res = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { cwd: dir, encoding: 'utf8' });
    t.eq(res.status, 0, 'audiobook .m4b built clean');
    const fp = ffprobe(join(dir, 'audiobook.m4b'));
    t.ok(fp.chapters.length === 2 && fp.chapters[0].tags?.title === '01 Opening' && fp.chapters[1].tags?.title === '02 Second' && fp.streams.some((s) => s.disposition?.attached_pic === 1),
      `audiobook .m4b: 2 named chapters + cover art`);
  }

  // 30. Photos -> timelapse (seq /seq/img%04d.png + deflicker)
  {
    const dir = join(tmp, 'j-photolapse'); mkdirSync(join(dir, 'seq'), { recursive: true });
    for (let k = 1; k <= 4; k++) copyFileSync(IMG('chelsea.png'), join(dir, `seq/img${String(k).padStart(4, '0')}.png`));
    const b = J.buildJob('photolapse', { ...J.DEFAULTS, ptFps: '2', ptDeflicker: true, ptShape: '16:9' },
      { in1: 'in1.png', ins: ['in1.png', 'in3.png', 'in4.png', 'in5.png'], p: J.EMPTY_PROBE, ext: 'png', seqExt: 'png' });
    const args = b.args.map((x) => x.replaceAll('/seq/', `${dir}/seq/`));
    const res = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { cwd: dir, encoding: 'utf8' });
    t.eq(res.status, 0, 'photolapse ran clean');
    const i = info(join(dir, 'timelapse.mp4'));
    t.ok(i.v.width === 1280 && i.v.height === 720 && near(i.dur, 2, 0.2), `photolapse: ${i.v.width}×${i.v.height}, ${i.dur} s`);
  }

  // 31. Web video bundle (MP4 + WebM + poster.png + HTML snippet)
  r = run('webbundle', { wbHeight: '480', wbPosterAt: '1' }, [M('clip.mp4')]);
  if (ok(r, 'webbundle')) {
    const html = r.b.report('');
    t.ok(r.outs.includes('video.mp4') && r.outs.includes('video.webm') && r.outs.includes('poster.png') && r.b.jpeg && /<video[^>]+poster="poster\.jpg"/.test(html),
      `webbundle: ${r.outs.join(', ')} + HTML snippet`);
  }

  // 32. Loop to N minutes (1 min stream copy of 2 s MP3)
  r = run('longloop', { llUnit: 'min', llAmt: '1' }, [M('tone.mp3')]);
  if (ok(r, 'longloop 1 min mp3')) {
    const i = info(r.out);
    t.ok(near(i.dur, 60, 1.5) && i.a[0].codec_name === 'mp3', `longloop 1 min: ${i.dur.toFixed(1)} s stream-copied mp3`);
  }
};
