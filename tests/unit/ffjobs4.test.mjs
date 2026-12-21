// FFmpeg tab, creator sets E–I (src/lib/ffjobs.ts): pure helpers, exhaustive edge cases & refusals, and native FFmpeg
// 6.1 execution with decoded pixel, frequency, loudness, stream, and duration read-back.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export default async (t, { load, root }) => {
  const J = await load('/src/lib/ffjobs.ts');
  const { haveNative, probeLog, info, near, frame, mean, mad, pcm, rms, md5 } = await import(pathToFileURL(`${root}/tests/lib/ffread.mjs`).href);
  const M = (n) => `${root}/tests/fixtures/media/${n}`;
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
    const probes = files.map((f) => J.parseProbe(probeLog(f)));
    const c = { in1: names[0], p: probes[0], ext: names[0].split('.').pop() };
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
};
