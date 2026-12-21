// FFmpeg tab, creator set A (task #25: jumpcut, deadtime, bubble, screenpolish): pure helpers (atempoChain,
// parseLoudnorm, loudnormPass2, keepSegments, freezePlan), exhaustive edge cases and refusals, and every job's built
// commands run by the native FFmpeg (6.1) with decoded pixel, frequency, loudness, stream and duration verification.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export default async (t, { load, root }) => {
  const J = await load('/src/lib/ffjobs.ts');
  const { haveNative, probeLog, info, near, frame, mean, mad, pcm, rms, goertzel, loud, md5 } = await import(pathToFileURL(`${root}/tests/lib/ffread.mjs`).href);
  const M = (n) => `${root}/tests/fixtures/media/${n}`, IMG = (n) => `${root}/tests/fixtures/images/${n}`;
  const P = (x) => ({ ...J.EMPTY_PROBE, streams: [], meta: [], ...x });
  const vid = P({ dur: 5, w: 640, h: 360, fps: 25, video: true, vcodec: 'h264', audio: true, acodec: 'aac', rate: 48000, channels: 1, layout: 'mono' });
  const aud = P({ dur: 5, audio: true, acodec: 'pcm_s16le', rate: 48000, channels: 1, layout: 'mono' });
  const silentVid = P({ dur: 5, w: 640, h: 360, fps: 25, video: true, vcodec: 'h264', audio: false });
  const C = (p, x = {}) => ({ in1: 'in1.mp4', p, ext: 'mp4', ...x });
  const refuse = (job, o, c, re, what) => {
    let m = '';
    try { const b = J.buildJob(job, { ...J.DEFAULTS, ...o }, c); m = `(built: ${b.args.join(' ').slice(0, 80)})`; } catch (e) { m = e.message; }
    t.ok(re.test(m), `${what}: "${m}"`);
  };

  // ---------------------------------------------------------------- pure helpers: atempoChain
  t.eq(J.atempoChain(1), 'atempo=1', 'atempo 1×');
  t.eq(J.atempoChain(2), 'atempo=2', 'atempo 2×');
  t.eq(J.atempoChain(4), 'atempo=2,atempo=2', 'atempo 4×');
  t.eq(J.atempoChain(8), 'atempo=2,atempo=2,atempo=2', 'atempo 8×');
  t.eq(J.atempoChain(12), 'atempo=2,atempo=2,atempo=2,atempo=1.5', 'atempo 12×');
  t.eq(J.atempoChain(16), 'atempo=2,atempo=2,atempo=2,atempo=2', 'atempo 16×');
  t.eq(J.atempoChain(0.25), 'atempo=0.5,atempo=0.5', 'atempo 0.25×');
  t.eq(J.atempoChain(0.75), 'atempo=0.75', 'atempo 0.75×');

  // ---------------------------------------------------------------- pure helpers: parseLoudnorm & loudnormPass2
  const lnLog = `foo\n{"input_i": "-30.0", "input_tp": "-20.0", "input_lra": "1.0", "input_thresh": "-40.0", "target_offset": "0.1"}\n[Parsed_loudnorm_2 @ 0x1]\n{\n\t"input_i" : "-21.82",\n\t"input_tp" : "-16.71",\n\t"input_lra" : "0.00",\n\t"input_thresh" : "-31.82",\n\t"target_offset" : "-0.04"\n}\n`;
  t.eq(J.parseLoudnorm(lnLog), { i: -21.82, tp: -16.71, lra: 0, thresh: -31.82, offset: -0.04 }, 'parseLoudnorm takes last JSON block');
  t.eq(J.parseLoudnorm('{"input_i": "-inf", "input_tp": "-inf", "input_lra": "0.00", "input_thresh": "-inf", "target_offset": "inf"}'),
    { i: -Infinity, tp: -Infinity, lra: 0, thresh: -Infinity, offset: Infinity }, 'parseLoudnorm parses -inf/inf for silent audio');
  t.eq(J.parseLoudnorm('no json here'), null, 'parseLoudnorm returns null when absent');
  t.eq(J.loudnormPass2({ i: -21.82, tp: -16.71, lra: 0, thresh: -31.82, offset: -0.04 }, -16, -1.5, 11),
    'loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=-21.82:measured_TP=-16.71:measured_LRA=0.00:measured_thresh=-31.82:offset=-0.04:linear=true', 'loudnormPass2 formatting');
  t.ok(/measured_I=-99\.00:measured_TP=99\.00/.test(J.loudnormPass2({ i: -120, tp: 150, lra: -5, thresh: -110, offset: 200 }, -14, -1)), 'loudnormPass2 clamps extreme out-of-range measurements');

  // ---------------------------------------------------------------- pure helpers: keepSegments (jumpcut)
  t.eq(J.keepSegments([], 10, 0.15), { keeps: [[0, 10]], cutCount: 0, cutSec: 0, capped: false }, 'keepSegments: no silence');
  t.eq(J.keepSegments([[0, 1], [5.5, Infinity]], 6.5, 0.15), { keeps: [[0.85, 5.65]], cutCount: 2, cutSec: 1.7, capped: false }, 'keepSegments: leading and trailing silence keep pad around speech');
  t.eq(J.keepSegments([[1.2, 2.6], [3.8, 5]], 5, 0.15), { keeps: [[0, 1.35], [2.45, 3.95]], cutCount: 2, cutSec: 2.15, capped: false }, 'keepSegments: internal + trailing silence with 0.15s pad');
  t.eq(J.keepSegments([[1, 1.25]], 5, 0.15).cutCount, 0, 'keepSegments: silence shorter than 2*pad + 0.05 is skipped');
  t.eq(J.keepSegments([[0, Infinity]], 5, 0.15).keeps, [], 'keepSegments: whole file silent leaves nothing');
  t.eq(J.keepSegments([[1, 2], [1.9, 3]], 5, 0).keeps, [[0, 1], [3, 5]], 'keepSegments: overlapping silences merged');
  const manySil = Array.from({ length: 100 }, (_, i) => [i * 2 + 0.5, i * 2 + 1.5]);
  const capJ = J.keepSegments(manySil, 200, 0.1);
  t.ok(capJ.capped && capJ.keeps.length <= 80 && capJ.cutCount === 79, `keepSegments caps > 80 segments cleanly (${capJ.keeps.length} keeps, ${capJ.cutCount} cuts)`);

  // ---------------------------------------------------------------- pure helpers: freezePlan (deadtime)
  t.eq(J.freezePlan([], 6, 'speed'), { segs: [{ start: 0, end: 6, fast: false }], freezeCount: 0, freezeSec: 0, capped: false }, 'freezePlan: no freezes');
  t.eq(J.freezePlan([[3, 5.56]], 6.5, 'speed'), { segs: [{ start: 0, end: 3, fast: false }, { start: 3, end: 5.56, fast: true }, { start: 5.56, end: 6.5, fast: false }], freezeCount: 1, freezeSec: 2.56, capped: false }, 'freezePlan: speed mode alternating segments');
  t.eq(J.freezePlan([[3, 5.56]], 6.5, 'cut').segs, [{ start: 0, end: 3, fast: false }, { start: 5.56, end: 6.5, fast: false }], 'freezePlan: cut mode omits frozen');
  t.eq(J.freezePlan([[0, Infinity]], 5, 'cut').segs, [], 'freezePlan: all frozen in cut mode leaves nothing');
  t.eq(J.freezePlan([[0, Infinity]], 5, 'speed').segs, [{ start: 0, end: 5, fast: true }], 'freezePlan: all frozen in speed mode speeds whole video');
  const manyFr = Array.from({ length: 50 }, (_, i) => [i * 3 + 0.5, i * 3 + 2.0]);
  const capF = J.freezePlan(manyFr, 160, 'speed');
  t.ok(capF.capped && capF.freezeCount === 40 && capF.segs.length <= 81, `freezePlan caps > 40 stretches (${capF.freezeCount} stretches, ${capF.segs.length} segs)`);

  // ---------------------------------------------------------------- refusals (exhaustive edge cases)
  refuse('jumpcut', {}, C(aud, { in1: 'in1.wav', ext: 'wav' }), /for videos.*Remove silence/, 'jumpcut on audio-only');
  refuse('jumpcut', {}, C(silentVid), /needs sound/, 'jumpcut on video without audio');
  refuse('jumpcut', {}, C(P({ ...vid, dur: 0 })), /how long/, 'jumpcut with unknown duration');
  refuse('jumpcut', { jcLevel: '-95' }, C(vid), /between −80 dB and −5 dB/, 'jumpcut level too low');
  refuse('jumpcut', { jcLevel: '0' }, C(vid), /between −80 dB and −5 dB/, 'jumpcut level too high');
  refuse('jumpcut', { jcMin: '0.05' }, C(vid), /at least 0\.1/, 'jumpcut min too small');
  refuse('jumpcut', { jcMin: '6' }, C(vid), /only 5 s long/, 'jumpcut min >= dur');
  refuse('jumpcut', { jcPad: '-0.1' }, C(vid), /between 0 and 2/, 'jumpcut negative pad');
  refuse('jumpcut', { jcPad: '3' }, C(vid), /between 0 and 2/, 'jumpcut pad > 2');

  refuse('deadtime', {}, C(aud, { in1: 'in1.wav', ext: 'wav' }), /needs a video/, 'deadtime on audio-only');
  refuse('deadtime', {}, C(P({ ...vid, dur: 0 })), /how long/, 'deadtime unknown duration');
  refuse('deadtime', { dtMin: '0.1' }, C(vid), /at least 0\.2/, 'deadtime min too small');
  refuse('deadtime', { dtMin: '5' }, C(vid), /only 5 s long/, 'deadtime min >= dur');
  refuse('deadtime', { dtNoise: '-10' }, C(vid), /between −80 dB and −20 dB/, 'deadtime noise out of range');
  refuse('deadtime', { dtSpeed: '20' }, C(vid), /between 2× and 16×/, 'deadtime speed out of range');

  refuse('bubble', {}, C(aud, { in1: 'in1.wav', ext: 'wav' }), /needs a video/, 'bubble on audio-only');
  refuse('bubble', {}, C(vid), /Choose the webcam/, 'bubble without second file');
  refuse('bubble', { bbDelay: 'nope' }, C(vid, { in2: 'in2.mp4', p2: vid, ext2: 'mp4' }), /start delay is a time/, 'bubble invalid delay');
  refuse('bubble', { bbDelay: '5' }, C(vid, { in2: 'in2.mp4', p2: vid, ext2: 'mp4' }), /shorter than the video/, 'bubble delay >= dur');
  refuse('bubble', { bbSound: 'bubble' }, C(vid, { in2: 'in2.png', ext2: 'png' }), /webcam file has no sound/, 'bubble sound from photo');
  refuse('bubble', { bbSound: 'bubble' }, C(vid, { in2: 'in2.mp4', p2: silentVid, ext2: 'mp4' }), /webcam file has no sound/, 'bubble sound from silent video');

  refuse('screenpolish', {}, C(aud, { in1: 'in1.wav', ext: 'wav' }), /needs a video/, 'screenpolish on audio-only');
  t.ok(J.secondFor('bubble', J.DEFAULTS)?.accept === 'video/*,image/*', 'secondFor(bubble) accepts video or image');

  // ================================================================ native FFmpeg 6.1 execution & measurement
  if (!haveNative()) { t.ok(true, 'native ffmpeg / ffprobe not installed — run checks skipped'); return; }
  const tmp = mkdtempSync(join(tmpdir(), 'ffjobs3-'));
  let n = 0;
  const run = (job, o, files, extra = {}) => {
    const dir = join(tmp, `j${++n}-${job}`); mkdirSync(join(dir, 'in'), { recursive: true }); mkdirSync(join(dir, 'work'));
    const names = files.map((f, i) => { const k = i === 0 ? 1 : i === 1 && extra.second ? 2 : i + 2; const nm = `in${k}.${f.split('.').pop().toLowerCase()}`; copyFileSync(f, join(dir, 'in', nm)); return nm; });
    const probes = files.map((f) => J.parseProbe(probeLog(f)));
    const c = { in1: names[0], p: probes[0], ext: names[0].split('.').pop(), ...(extra.second ? { in2: names[1], p2: probes[1], ext2: names[1].split('.').pop() } : {}) };
    const ex = (b) => {
      for (const [pth, text] of b.writes || []) writeFileSync(join(dir, pth.replace(/^\/work\//, 'work/')), text.replaceAll('/in/', `${dir}/in/`));
      const args = b.args.map((x) => (/^in\d+\.\w+$/.test(x) ? join(dir, 'in', x) : x.replaceAll('/in/', `${dir}/in/`).replaceAll('/work/', `${dir}/work/`)));
      const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 });
      return { code: r.status, log: r.stderr };
    };
    let b;
    try {
      b = J.buildJob(job, { ...J.DEFAULTS, ...o }, c);
      if (b.then) { const r = ex(b); if (r.code) return { error: `measuring: ${r.log.slice(-300)}` }; b = b.then(r.log); }
      const r = ex(b);
      if (r.code) return { error: r.log.split('\n').filter((l) => /rror|nvalid|fail/i.test(l)).slice(0, 3).join(' | ') || r.log.slice(-300) };
      const outs = b.outputs.filter((x) => existsSync(join(dir, x)));
      return { dir, b, outs, out: outs[0] && join(dir, outs[0]), note: b.note || '', probe: probes[0] };
    } catch (e) { return { refused: e.message }; }
  };
  const ok = (r, what) => { if (r.error || r.refused) { t.ok(false, `${what}: ${r.error || r.refused}`); return false; } return true; };

  // ---------------------------------------------------------------- 1. jumpcut
  let r = run('jumpcut', {}, [M('jumpcut.mp4')]);
  if (ok(r, 'jumpcut default')) {
    const i = info(r.out), f1 = mean(frame(r.out, 0.5), [0.2, 0.2, 0.8, 0.8]), f2 = mean(frame(r.out, 2.0), [0.2, 0.2, 0.8, 0.8]);
    const x = pcm(r.out, 1, 48000), g440 = goertzel(x, 48000, 440, 0.2 * 48000, 0.9 * 48000), g660 = goertzel(x, 48000, 660, 1.8 * 48000, 2.4 * 48000);
    t.ok(near(i.dur, 2.85, 0.15) && near(+i.v.duration, +i.a[0].duration, 0.06) && /Cut 2 silent pauses/.test(r.note), `jumpcut default: ${i.dur} s (v=${i.v.duration}, a=${i.a[0].duration}) · ${r.note}`);
    t.ok(f1[0] > 180 && f1[1] < 40 && f2[1] > 100 && f2[0] < 40 && g440 > -25 && g660 > -25, `jumpcut keeps A/V sync: red+440Hz (${f1.map(Math.round)}, ${g440.toFixed(1)} dB) then green+660Hz (${f2.map(Math.round)}, ${g660.toFixed(1)} dB)`);
  }
  r = run('jumpcut', { jcPad: '0' }, [M('jumpcut.mp4')]);
  if (ok(r, 'jumpcut tight pad=0')) t.ok(near(info(r.out).dur, 2.4, 0.15), `jumpcut tight (pad=0): ${info(r.out).dur} s`);
  r = run('jumpcut', {}, [M('analyse.mp4')]); // leading + trailing silence → 1 segment (no concat)
  if (ok(r, 'jumpcut leading+trailing')) t.ok(near(info(r.out).dur, 4.8, 0.15) && !/concat=/.test(r.b.args.join(' ')), `jumpcut 1 kept segment (no concat): ${info(r.out).dur} s · ${r.note}`);
  r = run('jumpcut', {}, [M('clip.mp4')]); // continuous tone → no silence
  t.ok(/No silent pauses/.test(r.refused || ''), `jumpcut with no silence refused: "${r.refused}"`);
  // all-silent video → refused cleanly after pass 1
  const allSil = join(tmp, 'allsil.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=blue:s=160x90:r=25:d=2', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-t', '2', allSil]);
  r = run('jumpcut', {}, [allSil]);
  t.ok(/whole video is silent/.test(r.refused || ''), `jumpcut on all-silent video refused: "${r.refused}"`);

  // ---------------------------------------------------------------- 2. deadtime
  r = run('deadtime', {}, [M('analyse.mp4')]); // frozen 3.0–5.56 (2.56 s) sped up 8× → ~4.26 s
  if (ok(r, 'deadtime speed 8x')) {
    const i = info(r.out);
    t.ok(near(i.dur, 4.26, 0.2) && i.a.length === 1 && /1 frozen stretch.*sped up 8×/.test(r.note), `deadtime 8×: ${i.dur} s · ${r.note}`);
  }
  r = run('deadtime', { dtSpeed: '4', dtSound: 'mute' }, [M('analyse.mp4')]); // frozen 3.0–5.56 at 4× = 0.64 s muted
  if (ok(r, 'deadtime 4x muted')) {
    const i = info(r.out), x = pcm(r.out, 1, 48000);
    const toneDb = rms(x, 1.5 * 48000, 2.5 * 48000), mutedDb = rms(x, 3.1 * 48000, 3.55 * 48000);
    t.ok(near(i.dur, 4.58, 0.2) && toneDb > -30 && mutedDb < -60 && /\(muted\)/.test(r.note), `deadtime 4× muted: ${i.dur} s, tone ${toneDb.toFixed(1)} dB, frozen slice ${mutedDb.toFixed(1)} dB`);
  }
  r = run('deadtime', { dtMode: 'cut' }, [M('analyse.mp4')]);
  if (ok(r, 'deadtime cut')) t.ok(near(info(r.out).dur, 3.94, 0.2) && /cut/.test(r.note), `deadtime cut: ${info(r.out).dur} s · ${r.note}`);
  r = run('deadtime', {}, [M('clip.mp4')]);
  t.ok(/No frozen stretches/.test(r.refused || ''), `deadtime with no freeze refused: "${r.refused}"`);
  // 100% frozen silent video: speed works, cut refused
  const allFr = join(tmp, 'allfr.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=160x90:r=25:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', allFr]);
  r = run('deadtime', { dtMode: 'cut' }, [allFr]);
  t.ok(/whole video is frozen/.test(r.refused || ''), `deadtime cut on 100% frozen refused: "${r.refused}"`);
  r = run('deadtime', { dtMode: 'speed', dtSpeed: '8' }, [allFr]);
  if (ok(r, 'deadtime speed on 100% frozen silent')) t.ok(near(info(r.out).dur, 0.5, 0.15) && info(r.out).a.length === 0, `deadtime 8× on silent 4s frozen: ${info(r.out).dur} s, no audio`);

  // ---------------------------------------------------------------- 3. bubble
  r = run('bubble', { bbPos: 'bl', bbSize: '24', bbOffset: '4', bbRing: 'white', bbDelay: '0' }, [M('clip.mp4'), M('scenes.mp4')], { second: true });
  if (ok(r, 'bubble default with white ring')) {
    // clip.mp4 is 640x360: D = even(640*0.24) = 154, rw = max(2, round(154*0.025)) = 4, OD = 162, m = round(640*0.04) = 26
    // bubble box: x in [26, 188], y in [360-162-26=172, 334]; center = (107, 253)
    const X = frame(r.out, 0.5), Orig = frame(M('clip.mp4'), 0.5);
    const cen = mean(X, [95 / 640, 240 / 360, 120 / 640, 265 / 360]); // inside circle → red from scenes.mp4
    const ringTop = mean(X, [105 / 640, 173 / 360, 110 / 640, 176 / 360]); // top of white ring
    const cornerBox = [27 / 640, 173 / 360, 38 / 640, 184 / 360]; // inside bounding square, OUTSIDE circle radius
    t.ok(cen[0] > 180 && cen[1] < 60 && cen[2] < 60, `bubble centre shows webcam (red): ${cen.map(Math.round)}`);
    t.ok(ringTop.every((c) => c > 200), `bubble ring is white: ${ringTop.map(Math.round)}`);
    t.ok(mad(X, Orig, cornerBox) < 12, `bubble corner outside circle keeps original video (true circle, not square): MAD=${mad(X, Orig, cornerBox).toFixed(1)}`);
    t.ok(md5(r.out, '0:a') === md5(M('clip.mp4'), '0:a') && near(info(r.out).dur, 3, 0.1), 'bubble keeps main audio bit-exact and 3 s duration');
  }
  r = run('bubble', { bbPos: 'tr', bbSize: '24', bbOffset: '4', bbRing: 'none', bbDelay: '1.0' }, [M('clip.mp4'), M('scenes.mp4')], { second: true });
  if (ok(r, 'bubble delayed 1s, top-right, no ring')) {
    // top-right D=154, m=26: x in [640-154-26=460, 614], y in [26, 180]; center = (537, 103)
    const before = frame(r.out, 0.5), origBefore = frame(M('clip.mp4'), 0.5), after = frame(r.out, 1.5);
    const afterCen = mean(after, [525 / 640, 90 / 360, 550 / 640, 115 / 360]);
    t.ok(mad(before, origBefore, [460 / 640, 26 / 360, 614 / 640, 180 / 360]) < 8, `bubble hidden before delay (0.5 s): MAD=${mad(before, origBefore, [460 / 640, 26 / 360, 614 / 640, 180 / 360]).toFixed(1)}`);
    t.ok(afterCen[0] > 180 && afterCen[2] < 60, `bubble appears at 1.5 s from webcam's 0.5 s (red): ${afterCen.map(Math.round)}`);
  }
  r = run('bubble', { bbPos: 'br', bbRing: 'accent' }, [M('clip.mp4'), IMG('chelsea.png')], { second: true });
  if (ok(r, 'bubble with photo')) t.ok(near(info(r.out).dur, 3, 0.1) && mad(frame(r.out, 1.5), frame(M('clip.mp4'), 1.5), [0.75, 0.65, 0.92, 0.90]) > 20, 'bubble photo overlaid cleanly for 3 s');
  r = run('bubble', { bbSound: 'mix', bbDelay: '0.5' }, [M('clip.mp4'), M('stereo.mp4')], { second: true });
  if (ok(r, 'bubble mixed sound')) { const i = info(r.out); t.ok(i.a[0].channels === 2 && near(i.dur, 3, 0.1), `bubble mixed stereo sound: ${i.a[0].channels} ch, ${i.dur} s`); }

  // ---------------------------------------------------------------- 4. screenpolish
  r = run('screenpolish', { spFrame: 'rounded', spBg: 'indigo', spRes: '720', spVoice: true }, [M('clip.mp4')]);
  if (ok(r, 'screenpolish rounded 720p + voice')) {
    const i = info(r.out), X = frame(r.out, 1.0), tl = mean(X, [0.005, 0.005, 0.03, 0.03]), br = mean(X, [0.97, 0.97, 0.995, 0.995]);
    const L = loud(r.out), L0 = loud(M('clip.mp4'));
    // Note: clip.mp4 is mono — loudnorm normalises single-channel to -16 LUFS, so ebur128=dualmono=true reads ≈ -13 LUFS (+3 dB dual-mono)
    t.ok(i.v.width === 1280 && i.v.height === 720 && near(+i.v.duration, 3, 0.05) && near(i.dur, 3, 0.15) && tl[2] > tl[0] + 25 && br[2] > tl[2] + 15, `screenpolish 720p indigo gradient: ${i.v.width}×${i.v.height}, v=${i.v.duration}s, tl=${tl.map(Math.round)}, br=${br.map(Math.round)}`);
    t.ok(L > L0 + 3 && /normalised to −16 LUFS/.test(r.note), `screenpolish voice cleaned & raised (${L0.toFixed(1)} → ${L.toFixed(1)} LUFS dual-mono) · ${r.note}`);
  }
  r = run('screenpolish', { spFrame: 'rounded', spBg: 'light', spRes: '1080', spTune: 'animation', spVoice: false }, [M('silent-320.mp4')]);
  if (ok(r, 'screenpolish 1080p light silent')) {
    const i = info(r.out), X = frame(r.out, 0.5), tl = mean(X, [0.005, 0.005, 0.03, 0.03]);
    t.ok(i.v.width === 1920 && i.v.height === 1080 && i.a.length === 0 && tl.every((c) => c > 220), `screenpolish 1080p light silent: ${i.v.width}×${i.v.height}, border=${tl.map(Math.round)}`);
  }
  r = run('screenpolish', { spFrame: 'none', spRes: 'keep', spVoice: false }, [M('clip.mp4')]);
  if (ok(r, 'screenpolish full screen keep')) {
    const i = info(r.out);
    t.ok(i.v.width === 640 && i.v.height === 360 && md5(r.out, '0:a') === md5(M('clip.mp4'), '0:a'), `screenpolish full-screen keep: ${i.v.width}×${i.v.height}, audio bit-exact`);
  }
  r = run('screenpolish', { spFrame: 'none', spRes: 'keep', spVoice: true }, [allSil]);
  if (ok(r, 'screenpolish voice on silent audio')) t.ok(/sound was silent/.test(r.note), `screenpolish silent audio handled without loudnorm crash: ${r.note}`);

  // ================================================================ creator set B (task #26): duck, voicepolish, loudnorm targets
  refuse('loudnorm', {}, C(silentVid), /needs sound/, 'loudnorm without audio');
  refuse('loudnorm', { lnTarget: '-40' }, C(vid), /between −36 and −5/, 'loudnorm target too low');
  refuse('loudnorm', { lnPeak: '1' }, C(vid), /between −9 and 0/, 'loudnorm peak > 0');
  refuse('voicepolish', {}, C(silentVid), /needs sound/, 'voicepolish without audio');
  refuse('voicepolish', { vpTarget: '-40' }, C(vid), /between −36 and −5/, 'voicepolish target out of range');
  refuse('duck', {}, C(silentVid, { in2: 'in2.wav', p2: aud, ext2: 'wav' }), /needs sound/, 'duck without voice audio');
  refuse('duck', {}, C(vid), /Choose the background music/, 'duck without music file');
  refuse('duck', {}, C(vid, { in2: 'in2.mp4', p2: silentVid, ext2: 'mp4' }), /music file has no sound/, 'duck with silent music file');
  refuse('duck', { dkMusic: '2' }, C(vid, { in2: 'in2.wav', p2: aud, ext2: 'wav' }), /between 5 % and 100 %/, 'duck music level out of range');
  refuse('duck', { dkRelease: '10' }, C(vid, { in2: 'in2.wav', p2: aud, ext2: 'wav' }), /between 50 ms and 2000 ms/, 'duck release out of range');
  t.ok(J.secondFor('duck', J.DEFAULTS)?.accept === 'audio/*,video/*', 'secondFor(duck) accepts audio or video');

  // ---------------------------------------------------------------- loudnorm two-pass platform targets
  // Stereo file so single-channel dualmono offset is 0 (exact LUFS check)
  for (const [target, peak, want] of [['-14', '-1', -14], ['-16', '-1.5', -16], ['-23', '-2', -23], ['-24', '-2', -24]]) {
    r = run('loudnorm', { lnTarget: target, lnPeak: peak }, [M('stereo.mp4')]);
    if (ok(r, `loudnorm ${target}/${peak}`)) {
      const L = loud(r.out);
      t.ok(near(L, want, 1.0) && md5(r.out, '0:v') === md5(M('stereo.mp4'), '0:v') && info(r.out).a[0].channels === 2 && new RegExp(`Normalised to −${Math.abs(want)} LUFS`).test(r.note),
        `loudnorm ${target} LUFS / ${peak} dBTP: measured ${L.toFixed(1)} LUFS, video copied · ${r.note}`);
    }
  }
  r = run('loudnorm', { lnTarget: '-16' }, [M('tone.wav')]);
  if (ok(r, 'loudnorm WAV stays WAV')) t.ok(r.outs[0] === 'out.wav' && info(r.out).a[0].sample_rate === '48000', `loudnorm WAV stays WAV at 48 kHz (${r.outs[0]})`);
  r = run('loudnorm', {}, [allSil]);
  t.ok(/sound is silent/.test(r.refused || ''), `loudnorm on silent audio refused: "${r.refused}"`);

  // ---------------------------------------------------------------- voicepolish (keeping video bit-identical)
  for (const [f, target] of [['stereo.mp4', '-14'], ['surround.mkv', '-16'], ['lecture.wav', '-16']]) {
    r = run('voicepolish', { vpTarget: target }, [M(f)]);
    if (ok(r, `voicepolish ${f}`)) {
      const i = info(r.out), i0 = info(M(f));
      const vOk = !i0.v || md5(r.out, '0:v') === md5(M(f), '0:v');
      t.ok(vOk && i.a[0].channels === i0.a[0].channels && /Voice polished/.test(r.note),
        `voicepolish ${f} (${target} LUFS): ${i.a[0].channels} ch${i0.v ? ', video bit-exact copied' : ''}, loud=${loud(r.out).toFixed(1)} LUFS · ${r.note}`);
    }
  }
  r = run('voicepolish', { vpTarget: 'none', vpDenoise: 'light', vpDeess: false, vpComp: 'off' }, [M('clip.mp4')]);
  if (ok(r, 'voicepolish target=none single-pass')) t.ok(!r.b.then && md5(r.out, '0:v') === md5(M('clip.mp4'), '0:v'), 'voicepolish target=none skips loudnorm pass and copies video');
  r = run('voicepolish', {}, [allSil]);
  if (ok(r, 'voicepolish on silent audio')) t.ok(/sound was silent/.test(r.note), `voicepolish silent handled cleanly: ${r.note}`);

  // ---------------------------------------------------------------- auto-ducking (sidechaincompress)
  // jumpcut.mp4 has loud 440Hz voice 0-1.2s, silence 1.2-2.6s, 660Hz voice 2.6-3.8s, silence 3.8-5.0s;
  // duck a steady 1200Hz music tone under it → 1200Hz must drop significantly during voice and recover during silence!
  const music1200 = join(tmp, 'music1200.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=1200:r=48000:d=2', '-af', 'volume=0.4', music1200]);
  r = run('duck', { dkMusic: '60', dkDepth: 'strong', dkRelease: '150' }, [M('jumpcut.mp4'), music1200], { second: true });
  if (ok(r, 'duck strong on jumpcut + 1200Hz music')) {
    const i = info(r.out), x = pcm(r.out, 1, 48000);
    const mDuringVoice = goertzel(x, 48000, 1200, 0.3 * 48000, 1.0 * 48000);
    const mDuringPause = goertzel(x, 48000, 1200, 1.8 * 48000, 2.4 * 48000);
    const vDuringVoice = goertzel(x, 48000, 440, 0.3 * 48000, 1.0 * 48000);
    const vOrig = goertzel(pcm(M('jumpcut.mp4'), 1, 48000), 48000, 440, 0.3 * 48000, 1.0 * 48000);
    t.ok(near(i.dur, 5, 0.1) && md5(r.out, '0:v') === md5(M('jumpcut.mp4'), '0:v'), `duck keeps 5 s duration and copies video bit-exact (music looped from 2 s)`);
    t.ok(mDuringPause - mDuringVoice > 8 && near(vDuringVoice, vOrig, 1.0),
      `duck dips 1200 Hz music during voice (${mDuringVoice.toFixed(1)} dB vs ${mDuringPause.toFixed(1)} dB in pause, dip ${(mDuringPause - mDuringVoice).toFixed(1)} dB) while keeping voice at its level (${vOrig.toFixed(1)} → ${vDuringVoice.toFixed(1)} dB)`);
  }
  r = run('duck', { dkMusic: '45', dkDepth: 'medium', dkRelease: '400' }, [M('pauses.wav'), M('tone.mp3')], { second: true });
  if (ok(r, 'duck audio-only WAV + MP3')) t.ok(r.outs[0] === 'out.wav' && near(info(r.out).dur, 5.5, 0.15), `duck audio-only stays WAV (${r.outs[0]}, ${info(r.out).dur} s)`);
};
