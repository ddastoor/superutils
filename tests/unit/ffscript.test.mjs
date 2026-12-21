// FFmpeg PC scripts (.sh / .bat) & Recipe helpers (src/lib/ffscript.ts, creator set D task #28):
// tests quoting (including bash metacharacters and cmd % doubling), FFmpeg 5.1 → 6/7 version notes (JPEG -q:v 2,
// silenceremove stop_duration, Opus compression_level), embedded heredoc writes, multi-step recipes, and executes
// real generated .sh scripts with bash + native FFmpeg 6.1 on fixtures.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export default async (t, { load, root }) => {
  const J = await load('/src/lib/ffjobs.ts');
  const S = await load('/src/lib/ffscript.ts');
  const { haveNative, info, near } = await import(pathToFileURL(`${root}/tests/lib/ffread.mjs`).href);
  const M = (n) => `${root}/tests/fixtures/media/${n}`;
  const P = (x) => ({ ...J.EMPTY_PROBE, streams: [], meta: [], ...x });
  const vid = P({ dur: 3, w: 640, h: 360, fps: 25, video: true, vcodec: 'h264', audio: true, acodec: 'aac', rate: 48000, channels: 2, layout: 'stereo' });
  const C = (p = vid) => ({ in1: 'in1.mp4', p, ext: 'mp4' });

  // ---------------------------------------------------------------- canChain & recipe presets
  for (const bad of ['join', 'transitions', 'stack', 'analyse', 'frames', 'scenes', 'split', 'raw']) {
    t.ok(typeof S.canChain(bad, J.DEFAULTS) === 'string', `canChain refuses ${bad}`);
  }
  t.ok(/second file/.test(S.canChain('duck', J.DEFAULTS) || ''), 'canChain refuses mandatory second-file job (duck)');
  t.ok(/second file/.test(S.canChain('lut', J.DEFAULTS) || ''), 'canChain refuses mandatory second-file job (lut)');
  t.eq(S.canChain('trim', J.DEFAULTS), null, 'canChain allows trim');
  t.eq(S.canChain('loudnorm', J.DEFAULTS), null, 'canChain allows loudnorm');
  t.eq(S.canChain('platform', J.DEFAULTS), null, 'canChain allows platform');
  t.eq(S.canChain('audio2mp4', { ...J.DEFAULTS, a2m: 'still' }), null, 'canChain allows optional-2nd-file job');
  t.ok(S.RECIPE_PRESETS.length >= 4, `${S.RECIPE_PRESETS.length} built-in recipe presets`);
  for (const pr of S.RECIPE_PRESETS) {
    t.ok(pr.steps.length >= 2 && pr.steps.every((st) => S.canChain(st.job, st.opts) === null && S.describeStep(st).length > 3), `preset "${pr.id}" valid (${pr.steps.map(S.describeStep).join(' → ')})`);
  }

  // ---------------------------------------------------------------- quoting & escaping edge cases
  t.eq(S.quoteSh('simple.mp4'), 'simple.mp4', 'quoteSh plain');
  t.eq(S.quoteSh('my clip.mp4'), '"my clip.mp4"', 'quoteSh space double-quoted');
  t.eq(S.quoteSh('a,b'), '"a,b"', 'quoteSh comma quoted (PowerShell/bash safe)');
  t.eq(S.quoteSh('price $5 "hi"'), `'price $5 "hi"'`, 'quoteSh $ and " single-quoted so bash never expands');
  t.eq(S.quoteSh(`it's $1`), `'it'\\''s $1'`, 'quoteSh single quote + $ escaped cleanly');
  t.eq(S.quoteBat('frame-%04d.jpg'), '"frame-%%04d.jpg"', 'quoteBat doubles % for cmd.exe');
  t.eq(S.quoteBat('a,b'), '"a,b"', 'quoteBat quotes commas');

  // ---------------------------------------------------------------- adaptNative & FFmpeg 5.1 → 6/7 notes
  const bThumb = J.buildJob('thumb', { ...J.DEFAULTS, thumbAt: '1', thumbFmt: 'jpg' }, C());
  const nThumb = S.adaptNative(bThumb, { job: 'thumb', realName: () => 'my video.mp4', outName: (x) => x });
  t.ok(nThumb.args.includes('-q:v') && nThumb.args.includes('2') && nThumb.args[nThumb.args.length - 1] === 'thumb.jpg'
    && nThumb.notes.some((x) => /-q:v 2/.test(x)), `JPEG step adapted to native -q:v 2 .jpg: ${nThumb.args.join(' ')}`);

  const bSil = J.buildJob('silence', { ...J.DEFAULTS, silWhere: 'all', silMin: '1' }, C());
  const nSil = S.adaptNative(bSil, { job: 'silence', realName: () => 'talk.mp4', outName: (x) => x });
  t.ok(nSil.notes.some((x) => /FFmpeg 6\.1\+ changed silenceremove/.test(x)), 'silenceremove stop_duration 6.1+ note included');

  const bWebm = J.buildJob('convert', { ...J.DEFAULTS, fmt: 'webm' }, C());
  const nWebm = S.adaptNative(bWebm, { job: 'convert', realName: () => 'talk.mp4', outName: (x) => x });
  t.ok(nWebm.notes.some((x) => /-compression_level:a 4/.test(x)), 'OPUS_SAFE 5.1 workaround note included');

  const bBars = J.buildJob('bars', J.DEFAULTS, C());
  const nBars = S.adaptNative(bBars, { job: 'bars', realName: () => 'bars.mp4', outName: () => 'bars-out.mp4' });
  t.ok(!!nBars.twoPass && nBars.notes.some((x) => /Two-pass/.test(x)), 'two-pass job produces measure + apply preview with note');

  const bText = J.buildJob('text', { ...J.DEFAULTS, text: 'Hello' }, C());
  const nText = S.adaptNative(bText, { job: 'text', realName: () => 'clip.mp4', outName: () => 'clip-out.mp4' });
  t.ok(!nText.args.join(' ').includes('/fonts') && !nText.args.join(' ').includes('/work/') && nText.writes?.[0]?.[0] === 'text.ass',
    'fontsdir=/fonts & /work/ stripped cleanly for native FFmpeg');

  // ---------------------------------------------------------------- .sh & .bat script generation
  const sh = S.ffShScript([nThumb, nBars], 'Test title', ['step-1.mp4']);
  t.ok(sh.startsWith('#!/usr/bin/env bash\n') && sh.includes('set -euo pipefail') && sh.includes('"my video.mp4"') && sh.includes('rm -f step-1.mp4') && !sh.includes('\r\n'),
    '.sh script: bash shebang, set -euo pipefail, LF line endings, cleanup');

  const bat = S.ffBatScript([nThumb, nText], 'Test % title');
  t.ok(bat.startsWith('@echo off\r\nchcp 65001 >nul\r\n') && bat.includes('if errorlevel 1 goto failed') && bat.includes('"%F%" -hide_banner -y') && bat.includes('> text.ass ('),
    '.bat script: CRLF, chcp 65001, errorlevel check, helper file writer');

  const bFrames = J.buildJob('frames', { ...J.DEFAULTS, frameFmt: 'jpg' }, C());
  const nFrames = S.adaptNative(bFrames, { job: 'frames', realName: () => 'clip.mp4', outName: (x) => x });
  const batF = S.ffBatScript([nFrames], 'Frames');
  t.ok(batF.includes('"frame-%%04d.jpg"'), '.bat doubles %04d → %%04d for cmd.exe');

  // ---------------------------------------------------------------- run real generated multi-step recipe .sh with bash + native FFmpeg!
  if (!haveNative()) { t.ok(true, 'native ffmpeg not installed — bash execution check skipped'); return; }
  const tmp = mkdtempSync(join(tmpdir(), 'ffscript-'));
  copyFileSync(M('clip.mp4'), join(tmp, 'clip.mp4'));
  const step1 = S.adaptNative(J.buildJob('trim', { ...J.DEFAULTS, start: '0', end: '2', exact: true }, C()), { job: 'trim', realName: () => 'clip.mp4', outName: () => 'step-1.mp4' });
  const step2 = S.adaptNative(J.buildJob('resize', { ...J.DEFAULTS, height: '240' }, C()), { job: 'resize', realName: () => 'step-1.mp4', outName: () => 'clip-recipe.mp4' });
  const scriptPath = join(tmp, 'run.sh');
  writeFileSync(scriptPath, S.ffShScript([step1, step2], '2-step recipe', ['step-1.mp4']));
  const res = spawnSync('bash', [scriptPath], { cwd: tmp, encoding: 'utf8' });
  t.ok(res.status === 0, `generated multi-step .sh ran cleanly in bash (exit ${res.status}): ${res.stderr.slice(-200)}`);
  const outMp4 = join(tmp, 'clip-recipe.mp4');
  t.ok(existsSync(outMp4) && !existsSync(join(tmp, 'step-1.mp4')), 'recipe output created and intermediate step-1.mp4 cleaned up');
  const i = info(outMp4);
  t.ok(i.v.height === 240 && near(i.dur, 2.0, 0.15), `recipe .sh result verified: ${i.v.width}×${i.v.height}, ${i.dur} s`);
};
