// FFmpeg (PC): FFmpeg 5.1 compiled to WebAssembly (ffmpeg.wasm single-threaded core: libx264/x265, libvpx, LAME,
// Opus, Vorbis, Theora, WebP, freetype/libass, zimg) running in its own worker. Inputs are mounted read-only
// (WORKERFS, not copied into memory). Each task (src/lib/ffjobs.ts) builds an argument list; the equivalent command
// line is shown so it can be copied to a real terminal, or edited in "Your own arguments".
import { h, card, field, actions, button, select, input, segmented, toggle, slider, stack, note, progress, filePicker, outputBox, toast, errMsg, fmtBytes, fmtTime, baseName, extOf, downloadBlob, copy, clear, type Mount } from '../ui';
import { onLeave } from '../lifecycle';
import { JOB_GROUPS, JOBS, DEFAULTS, EMPTY_PROBE, buildJob, parseProbe, secondFor, asJpegName, keptAudioExt, mp3Of, remuxPlan, personalMeta, otherTracks, slowmoSeconds, estimateIntermediateMB, audioTracksOf, MICSYNC_SR, buildMicSyncExtract, buildMicSyncApply, autofixFilter, looksFilter, stillPreviewArgs, creationEpochOf, type Job, type Probe, type JobCtx, type Built } from '../lib/ffjobs';
import { RECIPE_PRESETS, JOB_TITLE, canChain, describeStep, adaptNative, ffShScript, ffBatScript, type RecipeStep, type NativeCmd } from '../lib/ffscript';
import { explainCommand } from '../lib/ffexplain';
import { take } from '../lib/handoff';
import { cropBox } from '../lib/imgtools';
import { loadImg, encodeImg } from '../lib/imgio';
import { liveCamera } from '../lib/livecam';
import './ffmpeg.css';

const FORMATS: Array<[string, string]> = [['mp4', 'MP4 (H.264 + AAC)'], ['webm', 'WebM (VP8 + Opus)'], ['mkv', 'MKV (copy streams)'], ['mov', 'MOV (H.264 + AAC)'], ['mp3', 'MP3 audio'], ['m4a', 'M4A audio (AAC)'], ['wav', 'WAV audio'], ['flac', 'FLAC audio'], ['ogg', 'OGG audio (Opus)'], ['gif', 'GIF']];
const quote = (s: string) => (/^[\w.\-/:=]+$/.test(s) ? s : `"${s.replace(/(["\\$`])/g, '\\$1')}"`);
const FONTS = ['NotoSans_400Regular.ttf', 'NotoSans_700Bold.ttf'];
/** "Extract audio"'s format and MP3 quality, kept while the page is open — through other files and other tabs (to-do
 *  #22: "the format chosen kept while the tab is open"); nothing is stored (stateless site). */
const keptAudio = { aud: DEFAULTS.aud as string, mp3q: DEFAULTS.mp3q as string };
const MP3Q: Array<[string, string]> = [['v2', 'VBR V2 (≈ 190 kb/s)'], ['128', '128 kb/s'], ['192', '192 kb/s'], ['320', '320 kb/s']];
/** xfade's transitions offered (each looked for in this FFmpeg 5.1) */
const XFADES: Array<[string, string]> = [['fade', 'Cross-fade'], ['fadeblack', 'Fade through black'], ['fadewhite', 'Fade through white'], ['dissolve', 'Dissolve'], ['wipeleft', 'Wipe to the left'], ['wiperight', 'Wipe to the right'],
  ['slideleft', 'Slide to the left'], ['slideright', 'Slide to the right'], ['smoothleft', 'Smooth wipe'], ['circleopen', 'Circle opening'], ['circleclose', 'Circle closing'], ['radial', 'Clock hand'], ['pixelize', 'Pixelize'], ['zoomin', 'Zoom in'], ['hblur', 'Blur'], ['distance', 'Distance']];

export const mount: Mount = (root) => {
  let ff: any = null, loading: Promise<any> | null = null, running = false, onProg: ((p: number) => void) | null = null;
  // a job ended by Stop, by a new file or by leaving the tab says so (it showed "called FFmpeg.terminate()" in red);
  // probes of a second file or of clips wait for a running job (they reset its log and shared its FFmpeg)
  let stopNote = '', live = true, runDone: Promise<void> = Promise.resolve();
  let jobSeq = 0, execing = false; // the job being run (Stop and a new file end it); FFmpeg inside a command
  /** commands run on this FFmpeg for jobs: after RECYCLE of them the next job gets a new one. ffmpeg.wasm runs every command in one
   *  module instance; after about twenty jobs of to-do #32's effects one of them failed with "memory access out of bounds"
   *  — each half of that sequence alone ran clean, and the heap did not grow (67 – 80 MB): state left by earlier commands,
   *  not a leak (docs/BUGHUNT.md, "FFmpeg: 22 new jobs"). A new FFmpeg loads from the browser's cache in a second or two */
  let jobsOnCore = 0;
  const RECYCLE = 12;
  let collect: string[] | null = null; // the whole log of a command whose log is read (a measuring pass, a report, names)
  let main: File | null = null, second: File | null = null, secondText: string | undefined, logLines: string[] = [], streams = '';
  let p1: Probe = EMPTY_PROBE, p2: Probe | undefined, probing: Promise<void> = Promise.resolve(), secondReady: Promise<void> = Promise.resolve(), fontsIn = false, loadedOnce = false;
  /** the clips of "Join clips": the chosen file first; each added clip gets the name in3, in4 … inside FFmpeg */
  let clips: Array<{ file: File; name: string; probe: Probe }> = [], clipSeq = 2;
  /** batch files (creator set D): empty or 1 file = single-file mode; 2+ files = run job/recipe over every file */
  let batch: File[] = [];
  /** recipe steps (creator set D): chained single-file jobs, each step's output feeding the next */
  let recipe: RecipeStep[] = [];
  let job: Job = 'convert';
  const o: Record<string, any> = { ...DEFAULTS, ...keptAudio };
  const prog = progress();
  const status = h('div', { class: 'muted small', 'aria-live': 'polite' });
  const cmd = outputBox({ rows: 3, mono: true });
  const opts = h('div', { class: 'stack' });
  const outs = h('div', { class: 'stack' });
  const outCard = card('Output', outs); outCard.hidden = true;
  const logBox = h('pre', { class: 'ff-log' });
  const work = h('div', { class: 'stack', hidden: true });
  const takeSecond = (f: File) => {
    second = f; p2 = undefined; secondText = undefined; secondInfo.textContent = `${f.name} · ${fmtBytes(f.size)}`; update();
    secondReady = (async () => {
      if (/\.(cube|3dl|dat|m3d|csp|srt|vtt)$/i.test(f.name)) { if (f.size <= 12e6) secondText = await f.text().catch(() => undefined); if (second === f) update(); return; }
      if (f.type.startsWith('image/') || /\.(ass|ssa)$/i.test(f.name)) return;
      const pr = await probeFile(f, in2()).catch(() => undefined);
      if (second === f) { p2 = pr; update(); }
    })();
    return secondReady;
  };
  const secondPick = filePicker({ accept: 'audio/*,image/*,video/*', label: 'Second file', compact: true, onFiles: ([f]) => { secondCam.stop(); return takeSecond(f); } });
  // a job whose second file is a picture (a logo, the picture for sound, a picture-in-picture) can take it with the webcam
  const secondCam = liveCamera({ instead: 'choose a picture instead', onSnap: async (_img, file) => takeSecond(await file()) });
  const secondInfo = h('div', { class: 'muted small' });
  const secondBox = h('div', { class: 'stack' }, secondPick, secondCam.el, secondInfo); secondBox.hidden = true;
  const clipList = h('ol', { class: 'ff-clips' });
  const clipPick = filePicker({ accept: 'video/*,audio/*,.mkv,.avi,.ts,.m2ts,.wmv', multiple: true, label: 'Add clips to join', compact: true, onFiles: (fs) => addClips(fs) });
  const joinBox = h('div', { class: 'stack' }, clipList, clipPick); joinBox.hidden = true;
  const batchList = h('ol', { class: 'ff-batch-list' });
  const batchMore = filePicker({ accept: 'video/*,audio/*,.mkv,.flv,.avi,.ts,.m2ts,.wmv,.wma,.opus,.flac', multiple: true, label: 'Add more files to batch', compact: true, onFiles: (fs) => { if (!main) { takeMain(fs[0], fs); return; } batch = batch.length ? [...batch, ...fs] : [main, ...fs]; renderBatch(); syncRunLabel(); update(); } });
  const batchBox = card('Batch queue', stack(h('div', { class: 'row' }, button('Clear batch (keep first)', () => { batch = main ? [main] : []; renderBatch(); syncRunLabel(); update(); }, { small: true, variant: 'ghost' })), batchList, batchMore));
  batchBox.hidden = true;
  const recipeList = h('ol', { class: 'ff-recipe-list' });
  const recipeEmpty = h('div', { class: 'muted small' }, 'No steps yet — pick a preset below or click “Add step to recipe” to chain multiple tasks.');
  const recipeClear = button('Clear recipe', () => { recipe = []; renderRecipe(); syncRunLabel(); update(); }, { small: true, variant: 'ghost' });
  recipeClear.hidden = true;
  const recipeSummary = h('summary', null, 'Recipe — chain multiple steps (optional)');
  const recipeDetails = h('details', { class: 'rec-opts' }, recipeSummary,
    stack(
      h('div', { class: 'ff-presets' }, ...RECIPE_PRESETS.map((pr) => button(pr.label, () => {
        recipe = pr.steps.map((s) => ({ job: s.job, opts: { ...s.opts } }));
        recipeDetails.open = true; renderRecipe(); syncRunLabel(); update();
      }, { small: true, variant: 'secondary' }))),
      recipeEmpty, recipeList,
      h('div', { class: 'row' }, recipeClear),
      note('When steps are listed here, Run executes them one after another (each step’s output becomes the next step’s input) and gives one final file.', 'info'),
    ));

  function syncRunLabel() {
    const n = batch.length > 1 ? batch.length : 0;
    if (recipe.length && n) runBtn.setLabel(`Run recipe (${recipe.length} steps) on ${n} files`);
    else if (recipe.length) runBtn.setLabel(`Run recipe (${recipe.length} step${recipe.length > 1 ? 's' : ''})`);
    else if (n) runBtn.setLabel(`Run FFmpeg on ${n} files`);
    else runBtn.setLabel('Run FFmpeg');
  }
  function renderBatch() {
    batchBox.hidden = batch.length <= 1;
    if (batch.length <= 1) return;
    clear(batchList).append(...batch.map((f, i) => h('li', null,
      h('span', { class: 'file-name small' }, f.name),
      h('span', { class: 'muted small' }, fmtBytes(f.size)),
      Object.assign(button('', () => {
        batch.splice(i, 1);
        if (i === 0 && batch[0]) { main = batch[0]; info.textContent = main.name; probe(); }
        renderBatch(); syncRunLabel(); update();
      }, { icon: 'X', small: true, variant: 'ghost', title: `Remove file ${i + 1} from batch` }), { disabled: batch.length <= 1 }),
    )));
  }
  function renderRecipe() {
    recipeSummary.textContent = recipe.length ? `Recipe — ${recipe.length} step${recipe.length > 1 ? 's' : ''} chained` : 'Recipe — chain multiple steps (optional)';
    recipeEmpty.hidden = recipe.length > 0;
    recipeClear.hidden = recipe.length === 0;
    clear(recipeList).append(...recipe.map((s, i) => h('li', null,
      h('span', { class: 'small' }, describeStep(s)),
      Object.assign(button('', () => { [recipe[i - 1], recipe[i]] = [recipe[i], recipe[i - 1]]; renderRecipe(); update(); }, { icon: 'ArrowUp', small: true, variant: 'ghost', title: `Move step ${i + 1} earlier` }), { disabled: i === 0 }),
      Object.assign(button('', () => { [recipe[i], recipe[i + 1]] = [recipe[i + 1], recipe[i]]; renderRecipe(); update(); }, { icon: 'ArrowDown', small: true, variant: 'ghost', title: `Move step ${i + 1} later` }), { disabled: i === recipe.length - 1 }),
      button('', () => { recipe.splice(i, 1); renderRecipe(); syncRunLabel(); update(); }, { icon: 'X', small: true, variant: 'ghost', title: `Remove step ${i + 1}` }),
    )));
  }
  /** Build native PC commands for the current mode (single job, multi-step recipe, or batch over multiple files). */
  function buildNativePlan(): { cmds: NativeCmd[]; title: string; stem: string; cleanup: string[] } {
    const outNameFor = (stem: string) => (n: string) => (n.startsWith('out.') ? `${stem}-out.${extOf(n)}` : n);
    if (recipe.length) {
      const cmds: NativeCmd[] = [], cleanup: string[] = [];
      let curName = main!.name, curExt = extOfName(main!.name), curP = p1;
      for (let i = 0; i < recipe.length; i++) {
        const st = recipe[i], isLast = i === recipe.length - 1;
        const cIn = `in1.${curExt}`;
        const b = buildJob(st.job, st.opts, { in1: cIn, p: curP, ext: curExt });
        const rawOut = b.outputs[0] || `out.${curExt}`, nextExt = extOf(rawOut) || 'mp4';
        const stepOut = isLast ? `${baseName(main!.name)}-recipe.${nextExt}` : `step-${i + 1}.${nextExt}`;
        if (!isLast) cleanup.push(stepOut);
        cmds.push(adaptNative(b, { job: st.job, realName: () => curName, outName: () => stepOut }));
        curName = stepOut; curExt = nextExt;
        curP = { ...curP, dur: curP.dur || 10 };
      }
      return { cmds, title: `FFmpeg recipe (${recipe.length} steps) for ${main!.name}`, stem: `${baseName(main!.name)}-recipe`, cleanup };
    }
    if (batch.length > 1) {
      const cmds: NativeCmd[] = [];
      for (const f of batch) {
        const ex = extOfName(f.name), cIn = `in1.${ex}`;
        const b = buildJob(job, o, { ...ctx(), in1: cIn, ext: ex });
        cmds.push(adaptNative(b, { job, realName: (n) => (n === cIn ? f.name : realName(n)), outName: outNameFor(baseName(f.name)) }));
      }
      return { cmds, title: `FFmpeg batch (${batch.length} files): ${job}`, stem: `batch-${job}`, cleanup: [] };
    }
    const b = build();
    return { cmds: [adaptNative(b, { job, realName, outName: outNameFor(baseName(main!.name)) })], title: `FFmpeg: ${main!.name}`, stem: `${baseName(main!.name)}-${job}`, cleanup: [] };
  }

  const extOfName = (n: string) => (extOf(n) || 'bin').toLowerCase();
  const in1 = () => `in1.${extOfName(main?.name || 'x.mp4')}`, in2 = () => `in2.${extOfName(second?.name || 'x.bin')}`;
  const seqExtFor = (fs: File[]) => {
    const exts = fs.map((f) => extOfName(f.name).replace(/^jpeg$/, 'jpg'));
    return exts.length && exts.every((e) => e === 'jpg') ? 'jpg' : 'png';
  };
  const ctx = (): JobCtx => ({ in1: in1(), in2: second ? in2() : undefined, p: p1, p2, ext: extOfName(main?.name || 'x.mp4'), ext2: second ? extOfName(second.name) : undefined, text2: second ? secondText : undefined, ins: clips.map((c) => c.name), ps: clips.map((c) => c.probe), clipNames: clips.map((c) => c.file.name), seqExt: seqExtFor(clips.map((c) => c.file)) });
  const build = () => buildJob(job, o, ctx());
  const realName = (n: string) => (n === in1() ? main?.name : second && n === in2() ? second.name : clips.find((c) => c.name === n)?.file.name) || n;
  function update() {
    if (job === 'explain') { cmd.value = o.exCmd || ''; return; }
    if (!main) return;
    try {
      if (recipe.length) {
        const { cmds } = buildNativePlan();
        cmd.value = cmds.map((c, i) => `# [${i + 1}/${cmds.length}] ${c.label}\n${c.twoPass ? `ffmpeg ${c.twoPass.measureArgs.map(quote).join(' ')}\n# then: ffmpeg ${c.twoPass.applyArgs.map(quote).join(' ')}` : `ffmpeg ${c.args.map(quote).join(' ')}`}`).join('\n');
        return;
      }
      const b = build(), { args } = b;
      const show = (a: string) => (/^in\d+\.\w+$/.test(a) ? realName(a) : /^out\./.test(a) ? `${baseName(main!.name)}-out.${extOf(a)}` : a.replace(/\/in\/(in\d+\.\w+)/g, (_, n) => realName(n)).replace(/\/work\//g, ''));
      const line = (a: string[]) => `ffmpeg ${a.map((x) => quote(show(x))).join(' ')}`;
      cmd.value = b.then ? `${line(args)}\n# then, with what the first command finds:\n${line(b.preview ?? [])}` : `${line(args)}${b.jpeg ? '\n# then PNG → JPEG with MozJPEG (quality 90)' : ''}${b.next ? (job === 'sticker' ? '\n# made again with fewer pictures a second while it is above 500 KB' : '\n# made again at a lower bitrate if it exceeds the size cap') : ''}`;
    } catch (e) { cmd.value = errMsg(e); }
  }
  const sel = (label: string, key: string, options: Array<[string, string]>, after?: () => void) => field(label, select<string>(options, o[key], (v) => { o[key] = v; after?.(); update(); }));
  const inp = (label: string, key: string, type = 'text', extra: any = {}) => field(label, input({ type, value: o[key], ...extra, onInput: (v: string) => { o[key] = v; update(); } }));
  const sw = (label: string, key: string) => toggle(label, !!o[key], (v) => { o[key] = v; update(); });
  // (a number: the 360° view's directions are kept as text — '0' — and the slider's label called toFixed on it: the task's
  //  options did not render at all)
  const range = (label: string, key: string, min: number, max: number, unit: string) => slider({ label, min, max, value: Number(o[key]) || 0, unit, onInput: (v) => { o[key] = v; update(); } });
  const info2 = (t: string) => note(t, 'info');
  const CORNERS: Array<[string, string]> = [['br', 'Bottom right'], ['bl', 'Bottom left'], ['tr', 'Top right'], ['tl', 'Top left'], ['c', 'Centre']];
  function renderOpts() {
    const sec = secondFor(job, o);
    secondBox.hidden = !sec;
    if (sec) { secondPick.querySelector('strong')!.textContent = sec.label; secondPick.querySelector('input')!.setAttribute('accept', sec.accept); }
    secondCam.el.hidden = !sec || !/image\//.test(sec.accept); // hidden, its camera closes
    const clipJob = job === 'join' || job === 'transitions' || job === 'stack' || job === 'audiobook' || job === 'photolapse';
    joinBox.hidden = !clipJob;
    clipPick.querySelector('strong')!.textContent = job === 'stack' ? 'Add the other videos (2 to 4 in all)'
      : job === 'audiobook' ? 'Add chapter audio files in order'
        : job === 'photolapse' ? 'Add photos in order (2 or more)'
          : 'Add clips to join';
    clipPick.querySelector('input')!.setAttribute('accept', job === 'photolapse' ? 'image/*' : job === 'audiobook' ? 'audio/*,.m4a,.mp3,.wav,.flac,.ogg,.opus' : 'video/*,audio/*,.mkv,.avi,.ts,.m2ts,.wmv');
    if (clipJob) {
      if (clips.length <= 1 && batch.length > 1 && (job === 'photolapse' || job === 'audiobook')) {
        const rest = batch.slice(1); batch = main ? [main] : []; renderBatch(); syncRunLabel();
        void addClips(rest);
      }
      renderClips();
    }
    const isExplain = job === 'explain';
    if (!running) runBtn.hidden = isExplain;
    cmdField.hidden = isExplain;
    cmdActions.hidden = isExplain;
    const parts: Record<Job, () => Array<Node | null>> = {
      convert: () => [sel('To', 'fmt', FORMATS)],
      platform: () => [h('div', { class: 'row' },
        sel('Platform', 'plTarget', [['yt1080', 'YouTube 1080p (CRF 18, High, AAC 320k)'], ['yt4k', 'YouTube 4K (3840 × 2160, slow in browser)'], ['reels', 'Instagram Reel / TikTok / Shorts (1080 × 1920)'], ['whatsapp', 'WhatsApp (fit under size limit)'], ['x', 'X / Twitter (720p, ≤ 40 fps)'], ['linkedin', 'LinkedIn (1080p, 30 fps)'], ['facebook', 'Facebook (720p, 30 fps)']], () => renderOpts()),
        sel('Fit shape', 'plFit', [['pad', 'Keep whole picture (black bars)'], ['crop', 'Fill frame (centre crop)'], ['blur', 'Blurred background behind picture']]),
        o.plTarget === 'whatsapp' ? sel('Size limit', 'plMaxMb', [['16', '16 MB (fast send)'], ['64', '64 MB'], ['100', '100 MB (max video)']]) : null),
      info2(o.plTarget === 'yt4k' ? '4K encoding takes several minutes in single-threaded WebAssembly — consider copying the command for native FFmpeg on long videos.' : o.plTarget === 'whatsapp' ? 'Computes the video bitrate from the video’s length and re-encodes tighter if it still lands above the MB limit.' : 'Scales and formats the video with +faststart and platform-recommended codec settings.')],
      intermediate: () => {
        const est = main && p1.video ? estimateIntermediateMB(p1, o.edCodec) : 0;
        return [h('div', { class: 'row' },
          sel('Editing codec', 'edCodec', [['prores_proxy', 'ProRes 422 Proxy (10-bit, smallest)'], ['prores_lt', 'ProRes 422 LT (10-bit, balanced)'], ['prores_hq', 'ProRes 422 HQ (10-bit, mastering)'], ['dnxhr_sq', 'DNxHR SQ (8-bit 4:2:2)'], ['dnxhr_hq', 'DNxHR HQ (8-bit 4:2:2)']], () => renderOpts()),
          sel('Sound (uncompressed PCM)', 'edAudio', [['s16le', '16-bit PCM'], ['s24le', '24-bit PCM']])),
        est > 250 ? note(`Estimated output size: ~${est} MB — ProRes/DNxHR files are large and held in browser memory (limit ~450 MB here).`, 'warn') : null,
        info2(`Exports a .mov editing intermediate with uncompressed PCM audio — ideal for DaVinci Resolve on Linux (which refuses H.264/AAC).${est ? ` Estimated size: ~${est} MB.` : ''}`)];
      },
      // to-do #22 (owner: "the extracted audio is by default in the .m4a format. Add an MP3 audio formats also"): the
      // formats in plain sight (they were a list whose first entry was already chosen), MP3 with its quality
      audio: () => [field('Save the sound as', segmented<string>([['copy', p1.audio ? `As it is (.${keptAudioExt(p1)})` : 'As it is'], ['mp3', 'MP3'], ['wav', 'WAV'], ['flac', 'FLAC'], ['ogg', 'OGG (Opus)']], o.aud, (v) => { o.aud = keptAudio.aud = v; renderOpts(); })),
        o.aud === 'mp3' ? field('MP3 quality', segmented<string>(MP3Q, o.mp3q, (v) => { o.mp3q = keptAudio.mp3q = v; update(); })) : null,
        info2(({ copy: 'The sound exactly as it is in the file: nothing lost, done in seconds. The result can be made MP3 with one click ("Download as MP3").',
          mp3: 'VBR V2 is LAME\'s recommended setting — hard to tell from the original at about 190 kb/s; 320 kb/s is the most MP3 holds; 128 kb/s for speech and small files.',
          wav: 'Uncompressed (16-bit PCM): large, opens everywhere.', flac: 'Lossless, about half the size of WAV.',
          ogg: 'Opus at 128 kb/s (more for 5.1): small and very good.' } as Record<string, string>)[o.aud] ?? '')],
      mute: () => [info2('The video is copied as it is; only the sound is removed.')],
      thumb: () => [h('div', { class: 'row' }, inp('At (seconds or mm:ss)', 'thumbAt'), sel('As', 'thumbFmt', [['jpg', 'JPEG'], ['png', 'PNG']]))],
      frames: () => [h('div', { class: 'row' }, sel('One picture every', 'frameFps', [['1', 'second'], ['0.2', '5 seconds'], ['0.1', '10 seconds'], ['5', '0.2 seconds']]), sel('As', 'frameFmt', [['png', 'PNG'], ['jpg', 'JPEG']]))],
      sheet: () => [sel('Grid', 'sheetGrid', [['3x3', '3 × 3 (9 pictures)'], ['4x4', '4 × 4 (16)'], ['5x5', '5 × 5 (25)'], ['4x6', '4 across, 6 down (24)'], ['6x5', '6 across, 5 down (30)']]), info2('Pictures taken evenly over the whole video, in one JPEG.')],
      gif: () => [h('div', { class: 'row' }, sel('Width', 'gifW', [['320', '320 px'], ['480', '480 px'], ['640', '640 px'], ['800', '800 px']]), sel('Frames per second', 'gifFps', [['8', '8'], ['10', '10'], ['12', '12'], ['15', '15'], ['20', '20']])), info2('Tip: trim the clip first — GIFs grow quickly.')],
      audio2mp4: () => [field('Make', segmented<string>([['still', 'Picture + sound'], ['waves', 'Animated waveform'], ['m4a', 'M4A audio only']], o.a2m, (v) => { o.a2m = v; renderOpts(); }))],
      trim: () => [h('div', { class: 'row' }, inp('Start (seconds or hh:mm:ss)', 'start'), inp('End (empty = to the end)', 'end')),
        toggle('Exact cut (re-encode; otherwise fast, starts at the nearest key frame)', o.exact, (v) => { o.exact = v; update(); })],
      cutout: () => [h('div', { class: 'row' }, inp('Cut out from (seconds or mm:ss)', 'cutFrom'), inp('to', 'cutTo')), info2('The part between the two times is removed; what is before and after is joined (re-encoded).')],
      jumpcut: () => [h('div', { class: 'row' },
        sel('Counts as silence', 'jcLevel', [['-30', 'Loud room (−30 dB)'], ['-35', 'Moderate (−35 dB)'], ['-40', 'Normal (−40 dB)'], ['-50', 'Quiet room (−50 dB)'], ['-60', 'Almost nothing (−60 dB)']]),
        sel('Cut pauses longer than', 'jcMin', [['0.3', '0.3 s'], ['0.5', '0.5 s'], ['0.6', '0.6 s'], ['1', '1 s'], ['1.5', '1.5 s'], ['2', '2 s']]),
        sel('Padding around speech', 'jcPad', [['0', 'None (tight)'], ['0.08', '0.08 s'], ['0.15', '0.15 s'], ['0.25', '0.25 s'], ['0.4', '0.4 s']])),
      info2('Finds every silent pause in the first pass, then cuts them out of both picture and sound while keeping a little breathing room around speech.')],
      join: () => [sw('Fast — clips from the same camera or phone (no re-encoding)', 'joinFast'), info2('Otherwise every clip is fitted to the first clip\'s size (black bars where the shape differs), at 30 frames a second; a clip without sound gets silence.')],
      split: () => [field('Split by', segmented<string>([['time', 'Length of each part'], ['parts', 'Number of parts']], o.splitBy, (v) => { o.splitBy = v; renderOpts(); })),
        o.splitBy === 'time' ? sel('Each part', 'splitSec', [['10', '10 seconds'], ['30', '30 seconds'], ['60', '1 minute'], ['300', '5 minutes'], ['600', '10 minutes']]) : sel('Parts', 'splitParts', [['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['10', '10']]),
        sw('Exact lengths (re-encode with forced key frames at every cut)', 'splitExact'),
        info2(o.splitExact ? 'Re-encodes with a key frame at every split boundary so every part matches the exact length.' : 'No re-encoding: each part starts at a key frame, so the lengths are close to, not exactly, the chosen ones.')],
      freezeframe: () => [h('div', { class: 'row' }, inp('Freeze at (seconds or mm:ss)', 'ffAt'), sel('Hold for', 'ffHold', [['1', '1 s'], ['2', '2 s'], ['3', '3 s'], ['5', '5 s'], ['8', '8 s']])),
        info2('Pauses the video on that frame for the chosen duration (inserting matching silence so picture and sound stay in sync afterwards).')],
      scenesplit: () => [h('div', { class: 'row' },
        sel('Sensitivity', 'ssSens', [['medium', 'Usual cuts (recommended)'], ['high', 'Sensitive (more clips)'], ['low', 'Big scene changes only']]),
        sel('Minimum clip length', 'ssMin', [['0.5', '0.5 s'], ['1', '1 s'], ['2', '2 s'], ['3', '3 s']])),
      info2('Detects every scene cut in pass 1 (scdet), then splits the video into separate MP4 clips at each cut (zipped).')],
      teaser: () => [h('div', { class: 'row' },
        sel('Number of clips', 'tsCount', [['3', '3 clips'], ['4', '4 clips'], ['5', '5 clips'], ['6', '6 clips']]),
        sel('Each clip length', 'tsClipLen', [['1', '1 s'], ['1.5', '1.5 s'], ['2', '2 s'], ['3', '3 s']]),
        sel('Pick moments', 'tsMode', [['scenes', 'At scene changes (scdet)'], ['even', 'Spread evenly']])),
      info2('Pulls short highlight stretches from across the video and joins them into a fast-paced teaser.')],
      loop: () => [sel('Make', 'loopKind', [['2', 'Twice'], ['3', '3 times'], ['5', '5 times'], ['10', '10 times'], ['boomerang', 'Boomerang (forwards, then backwards)']])],
      reverse: () => [info2('The whole clip backwards, picture and sound. It is held in memory: for long videos, trim first.')],
      compress: () => [field(`Quality (CRF ${o.crf}: lower = better, bigger)`, input({ type: 'range', min: 18, max: 35, value: o.crf, onInput: (v: string, el: HTMLInputElement) => { o.crf = +v; (el.closest('.field')!.querySelector('.field-label') as HTMLElement).textContent = `Quality (CRF ${v}: lower = better, bigger)`; update(); } })),
        sel('Encoding speed', 'speedPreset', [['ultrafast', 'Fastest (bigger file)'], ['veryfast', 'Fast'], ['medium', 'Slower (smaller file)']])],
      resize: () => [sel('Height', 'height', [['1080', '1080p'], ['720', '720p'], ['480', '480p'], ['360', '360p'], ['240', '240p']])],
      crop: () => [sel('Shape (centre crop)', 'crop', [['16:9', '16:9'], ['9:16', '9:16 (Reels)'], ['1:1', '1:1 square'], ['4:5', '4:5'], ['4:3', '4:3']])],
      fit: () => [h('div', { class: 'row' }, sel('Shape', 'fitShape', [['9:16', '9:16 — Reels, Shorts, Stories (720 × 1280)'], ['16:9', '16:9 — YouTube (1280 × 720)'], ['1:1', '1:1 — square (720 × 720)'], ['4:5', '4:5 — Instagram feed (720 × 900)']]),
        sel('Around the video', 'fitBg', [['blur', 'Blurred copy of the video'], ['black', 'Black bars'], ['white', 'White bars']])), info2('The whole picture stays visible (nothing is cut off).')],
      rotate: () => [sel('Turn', 'rot', [['cw', '90° clockwise'], ['ccw', '90° anticlockwise'], ['180', '180°'], ['h', 'Mirror (left ↔ right)'], ['v', 'Flip (upside down)']])],
      fps: () => [sel('Frames per second', 'fps', [['60', '60'], ['30', '30'], ['25', '25'], ['24', '24'], ['15', '15']])],
      colours: () => [range('Brightness', 'bright', -30, 30, ' %'), range('Contrast', 'contrast', 50, 200, ' %'), range('Saturation', 'sat', 0, 300, ' %'), sw('Black and white', 'bw')],
      autofix: () => [h('div', { class: 'row' },
        sel('Sharpen (CAS)', 'afSharpen', [['off', 'Off'], ['light', 'Light (recommended)'], ['medium', 'Medium'], ['strong', 'Strong']]),
        sel('NLMeans denoise (high quality)', 'afNlmeans', [['off', 'Off (fast)'], ['light', 'Light (slow)'], ['medium', 'Medium (very slow)']], () => renderOpts())),
      sw('Auto white balance (grayworld)', 'afWb'),
      sw('Auto levels / contrast stretch (normalize)', 'afLevels'),
      o.afNlmeans !== 'off' ? note('NLMeans is very compute-heavy in single-threaded WebAssembly (several seconds per second of video) — best for short clips, or export a PC script (.sh / .bat) for long videos.', 'warn') : null,
      ...comparePreviewPart('autofix'),
      info2('Corrects colour cast (grayworld), stretches flat contrast (normalize), sharpens edges without halos (cas), and optionally runs non-local-means denoising.')],
      looks: () => [h('div', { class: 'row' },
        sel('Look preset', 'lkPreset', [['vintage', 'Vintage film'], ['cross', 'Cross-process'], ['contrast', 'Punchy contrast'], ['strong', 'High contrast'], ['lighter', 'Brighter lift'], ['darker', 'Moody dark'], ['bwfilm', 'Black & white film'], ['colorpop', 'Colour pop (keep one colour)'], ['vhs', 'Retro VHS tape'], ['none', 'None (grain / vignette / bars only)']], () => renderOpts()),
        sel('Film grain', 'lkGrain', [['off', 'Off'], ['light', 'Light'], ['medium', 'Medium'], ['heavy', 'Heavy']]),
        sel('Vignette', 'lkVignette', [['off', 'Off'], ['soft', 'Soft'], ['strong', 'Strong']])),
      o.lkPreset === 'colorpop' ? h('div', { class: 'row' },
        field('Colour to keep', input({ type: 'color', value: o.lkPopColour, onInput: (v: string) => { o.lkPopColour = v; update(); }, attrs: { 'aria-label': 'Colour to keep' } })),
        range('Colour match range', 'lkPopSim', 3, 50, ' %')) : null,
      sw('Add 2.39:1 cinemascope black bars', 'lkBars'),
      ...comparePreviewPart('looks'),
      info2('Applies film curves, temporal film grain, optical vignette, 2.39:1 widescreen bars, selective colour pop (chromahold), or retro VHS chroma shift + tape noise.')],
      lut: () => [range('LUT intensity', 'lutStrength', 0, 100, ' %'), info2('Applies a 3D colour look-up table (.cube, .3dl, .dat, .m3d, .csp) using tetrahedral interpolation. Lower the intensity to blend it subtly with the original picture.')],
      stabilise: () => [info2('Smooths a shaky hand-held video (FFmpeg\'s deshake): the picture is moved against the shake.')],
      denoise: () => [sel('Strength', 'denoise', [['light', 'Light'], ['medium', 'Medium'], ['strong', 'Strong (softer picture)']]), info2('Removes the grain of videos taken in low light (FFmpeg\'s hqdn3d).')],
      deinterlace: () => [info2('Removes the comb-like lines of interlaced video from old camcorders and TV recordings (FFmpeg\'s bwdif).')],
      fade: () => [h('div', { class: 'row' }, sel('Fade', 'fadeWhich', [['both', 'In and out'], ['in', 'In only'], ['out', 'Out only']]), sel('Length', 'fadeLen', [['0.5', '0.5 s'], ['1', '1 s'], ['2', '2 s'], ['3', '3 s']])), info2('The picture fades from and to black; the sound fades with it.')],
      text: () => [field('Text', h('textarea', { class: 'input', rows: 2, 'aria-label': 'Text', value: o.text, oninput: (e: Event) => { o.text = (e.target as HTMLTextAreaElement).value; update(); } })),
        h('div', { class: 'row' }, sel('Where', 'textPos', [['bottom', 'Bottom'], ['middle', 'Middle'], ['top', 'Top']]), sel('Size', 'textSize', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]), sel('Colour', 'textColour', [['white', 'White'], ['yellow', 'Yellow'], ['black', 'Black']])),
        sw('Dark box behind the text', 'textBox'), info2('For the whole video, in Noto Sans (Latin, Greek, Cyrillic, Devanagari).')],
      titlecard: () => [field('Make', segmented<string>([['lower', 'Animated lower third'], ['card', 'Prepended title card']], o.tcKind, (v) => { o.tcKind = v; renderOpts(); })),
        h('div', { class: 'row' }, inp(o.tcKind === 'card' ? 'Title' : 'Name', 'tcName'), inp(o.tcKind === 'card' ? 'Subtitle (optional)' : 'Role / handle (optional)', 'tcRole')),
        o.tcKind === 'lower'
          ? h('div', { class: 'row' }, sel('Corner', 'tcPos', [['bl', 'Bottom left'], ['br', 'Bottom right']]), sel('Accent colour', 'tcAccent', [['indigo', 'Indigo'], ['teal', 'Teal'], ['amber', 'Amber'], ['red', 'Red'], ['white', 'White']]), inp('Show at (s or mm:ss)', 'tcAt'), sel('Duration', 'tcDur', [['2', '2 s'], ['3', '3 s'], ['4', '4 s'], ['5', '5 s'], ['8', '8 s']]))
          : h('div', { class: 'row' }, sel('Background', 'tcBg', [['indigo', 'Deep indigo'], ['slate', 'Dark slate'], ['black', 'Black'], ['white', 'Clean white']]), sel('Accent bar', 'tcAccent', [['indigo', 'Indigo'], ['teal', 'Teal'], ['amber', 'Amber'], ['red', 'Red'], ['white', 'White']]), sel('Length', 'tcCardDur', [['2', '2 s'], ['3', '3 s'], ['4', '4 s'], ['5', '5 s']])),
        info2(o.tcKind === 'lower' ? 'Slides in an animated name + role bar over the video (libass, Noto Sans) with smooth fade-in and fade-out.' : 'Prepends an animated full-screen title card before the start of your video, matching its resolution, frame rate and audio channels.')],
      logo: () => [h('div', { class: 'row' }, sel('Where', 'logoPos', CORNERS), sel('Width', 'logoSize', [['10', '10 % of the video'], ['15', '15 %'], ['20', '20 %'], ['30', '30 %']]), sel('Opacity', 'logoOpacity', [['100', '100 %'], ['80', '80 %'], ['60', '60 %'], ['40', '40 %']])), info2('A PNG with a transparent background looks best.')],
      pip: () => [h('div', { class: 'row' }, sel('Where', 'pipPos', CORNERS), sel('Width', 'pipSize', [['25', '25 % of the video'], ['33', '33 %'], ['40', '40 %']])), info2('The small video plays in the corner from the start; the sound is the big video\'s.')],
      bubble: () => [h('div', { class: 'row' },
        sel('Corner', 'bbPos', [['bl', 'Bottom left'], ['br', 'Bottom right'], ['tl', 'Top left'], ['tr', 'Top right']]),
        sel('Size', 'bbSize', [['15', '15 % of width'], ['20', '20 %'], ['24', '24 %'], ['30', '30 %'], ['35', '35 %']]),
        sel('Offset from edges', 'bbOffset', [['2', '2 % (tight)'], ['4', '4 %'], ['6', '6 %'], ['8', '8 %']])),
      h('div', { class: 'row' },
        sel('Ring around circle', 'bbRing', [['white', 'White ring'], ['accent', 'Indigo ring'], ['dark', 'Dark ring'], ['none', 'None']]),
        inp('Start delay (s or mm:ss)', 'bbDelay'),
        sel('Sound', 'bbSound', [['main', 'Main video\'s sound'], ['bubble', 'Webcam\'s sound'], ['mix', 'Both mixed']])),
      info2('Places the webcam video (or a photo) as a soft-edged circle in a corner — Loom / tutorial style.')],
      screenpolish: () => [field('Frame', segmented<string>([['rounded', 'Rounded frame + shadow'], ['none', 'Full screen']], o.spFrame, (v) => { o.spFrame = v; renderOpts(); })),
        h('div', { class: 'row' },
          o.spFrame === 'rounded' ? sel('Background', 'spBg', [['indigo', 'Deep indigo gradient'], ['slate', 'Dark slate gradient'], ['ocean', 'Ocean blue gradient'], ['light', 'Soft light grey'], ['black', 'Solid black']]) : null,
          o.spFrame === 'rounded' ? sel('Padding', 'spPad', [['4', '4 %'], ['6', '6 %'], ['8', '8 %'], ['10', '10 %']]) : null,
          sel('Output size', 'spRes', [['1080', '1080p (1920 × 1080)'], ['720', '720p (1280 × 720)'], ['keep', 'Keep original size']]),
          sel('Text sharpness', 'spTune', [['stillimage', 'Crisp text / slides'], ['animation', 'UI / flat animation']])),
        sw('Clean up voice (80 Hz high-pass, denoise, −16 LUFS two-pass loudness)', 'spVoice'),
        info2('One-click polish for screen recordings: 30 fps H.264 tuned for sharp text, optional rounded card with soft drop shadow, and two-pass voice clean-up.')],
      speed: () => [sel('Speed', 'speed', [['0.5', '0.5× (half speed)'], ['0.75', '0.75×'], ['1.25', '1.25×'], ['1.5', '1.5×'], ['2', '2×'], ['4', '4×']])],
      timelapse: () => [sel('Faster by', 'tlx', [['8', '8×'], ['16', '16×'], ['30', '30×'], ['60', '60× (a minute in a second)']]), info2('Without sound, at 30 frames a second.')],
      deadtime: () => [field('Frozen stretches', segmented<string>([['speed', 'Speed up frozen parts'], ['cut', 'Cut frozen parts out']], o.dtMode, (v) => { o.dtMode = v; renderOpts(); })),
        h('div', { class: 'row' },
          sel('Frozen for at least', 'dtMin', [['0.5', '0.5 s'], ['1', '1 s'], ['2', '2 s'], ['3', '3 s'], ['5', '5 s']]),
          sel('Sensitivity', 'dtNoise', [['-50', 'Tolerant (−50 dB, slight flicker)'], ['-60', 'Normal (−60 dB)'], ['-70', 'Strict (−70 dB, pixel-still)']]),
          o.dtMode === 'speed' ? sel('Speed up by', 'dtSpeed', [['4', '4×'], ['8', '8×'], ['12', '12×'], ['16', '16×']]) : null,
          o.dtMode === 'speed' ? sel('Sound during frozen parts', 'dtSound', [['speed', 'Speed up with picture'], ['mute', 'Mute']]) : null),
        info2('Detects frozen pauses in a screen recording (waiting for builds, pages loading) and speeds them up or cuts them out while keeping picture and sound in sync.')],
      volume: () => [sel('Volume', 'vol', [['0.25', '25 % (much quieter)'], ['0.5', '50 %'], ['0.75', '75 %'], ['1.25', '125 %'], ['1.5', '150 %'], ['2', '200 % (twice as loud)'], ['3', '300 %']]), info2('Loud parts can clip above 100 % — "Normalise loudness" raises the level without clipping.')],
      loudnorm: () => [h('div', { class: 'row' },
        sel('Target loudness', 'lnTarget', [['-14', '−14 LUFS (YouTube, Spotify, streaming)'], ['-16', '−16 LUFS (podcasts, Apple, mobile)'], ['-23', '−23 LUFS (EBU R128 broadcast)'], ['-24', '−24 LUFS (ATSC A/85 US broadcast)']]),
        sel('True peak ceiling', 'lnPeak', [['-1', '−1 dBTP (streaming)'], ['-1.5', '−1.5 dBTP (safe default)'], ['-2', '−2 dBTP (broadcast / lossy safe)']])),
      info2('True two-pass EBU R128 loudness normalisation: measures the whole file first, then applies linear gain cleanly without pumping. A quiet file comes out louder, a loud one quieter — on purpose. The video is copied as it is.')],
      voicepolish: () => [h('div', { class: 'row' },
        sel('Noise reduction', 'vpDenoise', [['light', 'Light'], ['medium', 'Medium (recommended)'], ['strong', 'Strong'], ['off', 'Off']]),
        sel('Voice compression', 'vpComp', [['light', 'Gentle'], ['medium', 'Podcast / YouTube'], ['strong', 'Punchy'], ['off', 'Off']]),
        sel('Loudness target', 'vpTarget', [['-14', '−14 LUFS (YouTube)'], ['-16', '−16 LUFS (podcast)'], ['-23', '−23 LUFS (broadcast)'], ['none', 'Keep original level']])),
      sw('Tame harsh “s” sounds (de-esser)', 'vpDeess'),
      info2('Cuts 80 Hz rumble, reduces background noise (afftdn), tames sibilance (deesser), evens dynamics (acompressor), and runs two-pass loudness normalisation — while copying the video stream bit-for-bit.')],
      repair: () => [h('div', { class: 'row' },
        sel('Background noise reduction', 'rpDenoise', [['off', 'Off'], ['light', 'Light (afftdn −30 dB)'], ['medium', 'Medium (−25 dB)'], ['strong', 'Strong (−20 dB)']])),
      sw('Repair digital clipping (adeclip)', 'rpDeclip'),
      sw('Remove clicks and pops (adeclick)', 'rpDeclick'),
      sw('Boost centre dialogue (stereo only — dialoguenhance)', 'rpDialogue'),
      info2('Repairs clipped peaks, sharp clicks/pops, steady hiss and buried stereo dialogue while copying the video stream untouched.')],
      obstracks: () => {
        const tracks = audioTracksOf(p1);
        const selSet = new Set(String(o.obsTracks ?? '').trim() ? String(o.obsTracks).split(',').map(Number) : o.obsMode === 'keep' ? [0] : tracks.map((t) => t.idx));
        const trackUi = !tracks.length ? null
          : tracks.length < 2 ? note('This file has only 1 audio track — OBS multi-track needs 2 or more audio streams.', 'warn')
            : o.obsMode === 'keep'
              ? field('Track to keep', select<string>(tracks.map((t) => [String(t.idx), t.label]), String([...selSet][0] ?? 0), (v) => { o.obsTracks = v; update(); }))
              : field('Audio tracks to include', h('div', { class: 'stack' }, ...tracks.map((t) => toggle(t.label, selSet.has(t.idx), (checked) => {
                if (checked) selSet.add(t.idx); else selSet.delete(t.idx);
                o.obsTracks = [...selSet].sort((a, b) => a - b).join(',');
                update();
              }))));
        return [field('Action', segmented<string>([['extract', 'Extract each track'], ['mix', 'Mix chosen tracks'], ['keep', 'Keep one track']], o.obsMode, (v) => { o.obsMode = v; o.obsTracks = ''; renderOpts(); })),
          o.obsMode === 'extract' ? sel('Save extracted tracks as', 'obsFmt', [['m4a', 'M4A (AAC)'], ['mp3', 'MP3 (VBR V2)'], ['wav', 'WAV (16-bit PCM)']]) : null,
          trackUi,
          info2('Lists every audio stream in an OBS or multi-track recording so you can extract each track (mic, desktop, game) separately, mix chosen tracks together, or keep a single track while copying video untouched.')];
      },
      gapsplit: () => [h('div', { class: 'row' },
        sel('Counts as silence', 'gsLevel', [['-30', 'Loud room (−30 dB)'], ['-35', 'Moderate (−35 dB)'], ['-40', 'Normal (−40 dB)'], ['-50', 'Quiet room (−50 dB)'], ['-60', 'Almost nothing (−60 dB)']]),
        sel('Gap length between tracks', 'gsGap', [['0.5', '0.5 s'], ['1', '1 s'], ['1.5', '1.5 s'], ['2', '2 s'], ['3', '3 s']]),
        sel('Minimum track length', 'gsMinTrack', [['1', '1 s'], ['3', '3 s'], ['5', '5 s'], ['10', '10 s'], ['30', '30 s']])),
      info2('Detects silent gaps in pass 1 and splits at the middle of each internal gap into numbered tracks (zipped) — ideal for splitting a recording of several songs or talks.')],
      karaoke: () => [sw('Keep bass frequencies (usually centred in the mix)', 'krBass'),
        o.krBass ? sel('Keep bass below', 'krCutoff', [['80', '80 Hz'], ['120', '120 Hz (recommended)'], ['160', '160 Hz'], ['200', '200 Hz']]) : null,
        note('Note: this is classic left − right phase cancellation, NOT an AI vocal remover. It removes anything panned dead centre (often lead vocals on studio stereo tracks), while off-centre instruments, stereo reverb and backing vocals remain.', 'warn')],
      micsync: () => [h('div', { class: 'row' },
        sel('Result sound', 'msMode', [['replace', 'Replace camera audio with external mic'], ['mix', 'Mix external mic with camera audio']]),
        sel('Maximum offset to search', 'msMax', [['5', '±5 s'], ['15', '±15 s'], ['30', '±30 s'], ['60', '±60 s']])),
      info2('Extracts both audio tracks at 8 kHz, runs GCC-PHAT FFT cross-correlation in WebAssembly (audio.wasm) to find the exact millisecond offset, then trims or delays the external mic and copies the video untouched.')],
      silence: () => [field('Remove', segmented<string>([['ends', 'At the start and end'], ['all', 'Every pause']], o.silWhere, (v) => { o.silWhere = v; renderOpts(); })),
        h('div', { class: 'row' }, o.silWhere === 'all' ? sel('Pauses longer than', 'silMin', [['0.5', '0.5 s'], ['1', '1 s'], ['2', '2 s']]) : null, sel('Counts as silence', 'silLevel', [['-40', 'Quiet (−40 dB)'], ['-50', 'Very quiet (−50 dB)'], ['-60', 'Almost nothing (−60 dB)']])),
        info2('The result is the sound only (removing time from a video would put picture and sound out of step).')],
      merge: () => [field('The new sound', segmented<string>([['replace', 'Replace the sound'], ['mix', 'Music under the sound']], o.mergeMode, (v) => { o.mergeMode = v; renderOpts(); })),
        o.mergeMode === 'mix' ? sel('Music volume', 'musicVol', [['10', '10 %'], ['20', '20 %'], ['30', '30 %'], ['50', '50 %'], ['100', '100 %']]) : null,
        info2(o.mergeMode === 'mix' ? 'The music repeats until the video ends; the video\'s own sound stays as it is.' : 'Video from the first file, sound from the second (re-encoded to AAC). The output stops at the shorter one.')],
      duck: () => [h('div', { class: 'row' },
        sel('Music level in pauses', 'dkMusic', [['20', '20 %'], ['30', '30 %'], ['45', '45 % (default)'], ['60', '60 %'], ['80', '80 %'], ['100', '100 %']]),
        sel('Ducking depth', 'dkDepth', [['light', 'Light (≈ −6 dB)'], ['medium', 'Medium (≈ −12 dB)'], ['strong', 'Strong (≈ −18 dB)']]),
        sel('Rise-back speed', 'dkRelease', [['150', 'Fast (150 ms)'], ['400', 'Smooth (400 ms)'], ['800', 'Slow (800 ms)']])),
      info2('Sidechain compression automatically dips the music whenever someone speaks, then smoothly brings it back up in pauses. The voice stays at its original level and the video is copied untouched.')],
      sound: () => [h('div', { class: 'row' }, sel('Channels', 'channels', [['keep', 'As they are'], ['1', 'Mono'], ['2', 'Stereo']]), sel('Sample rate', 'rate', [['keep', 'As it is'], ['44100', '44.1 kHz'], ['48000', '48 kHz']])),
        info2('Stereo puts a mono sound on both sides at its full level; 5.1 is mixed down as players do. Mono is the average of the two sides (as Audacity mixes them): a voice that is the same on both sides keeps its loudness, sound that differs between the sides comes out up to 3 dB quieter.')],
      subBurn: () => [info2('The subtitles become part of the picture (they show in every player). Text in Noto Sans.')],
      tiktokcaps: () => [h('div', { class: 'row' },
        sel('Position', 'ttPos', [['middle', 'Middle (Reels / TikTok)'], ['bottom', 'Lower third'], ['top', 'Top']]),
        sel('Text size', 'ttSize', [['medium', 'Medium'], ['large', 'Large (recommended)'], ['xlarge', 'Extra large']]),
        sel('Highlight colour', 'ttHighlight', [['yellow', 'Yellow'], ['cyan', 'Cyan'], ['green', 'Bright green'], ['pink', 'Pink']]),
        sel('Words per chunk', 'ttWords', [['3', '3 words'], ['4', '4 words (punchy)'], ['6', '6 words']])),
      info2('Turns an .srt or .vtt subtitle file into bold Noto Sans ASS captions with thick outline and word-by-word karaoke highlight (words timed evenly across each cue).')],
      subAdd: () => [sel('Language', 'subLang', [['eng', 'English'], ['hin', 'Hindi'], ['mar', 'Marathi'], ['tam', 'Tamil'], ['tel', 'Telugu'], ['ben', 'Bengali'], ['fra', 'French'], ['spa', 'Spanish'], ['deu', 'German'], ['und', 'Not given']]), info2('A track the viewer can switch on and off. MP4 keeps text subtitles as "mov_text"; MKV keeps them as they are.')],
      subExtract: () => [sel('Save as', 'subFmt', [['srt', 'SRT'], ['vtt', 'WebVTT'], ['ass', 'ASS']])],
      // ================================================================ to-do #32
      remux: () => {
        let lines: string[] = [], why = '';
        try { lines = remuxPlan(p1).lines; } catch (e) { why = errMsg(e); }
        return [main && p1.streams.length ? (why ? note(why, 'warn') : field('What happens to each part', h('ul', { class: 'ff-list small' }, ...lines.map((l) => h('li', null, l))))) : null,
          info2('Copied as it is — an OBS recording takes seconds, the picture is never re-encoded. A sound an MP4 cannot hold as it is is made AAC, at its own level.')];
      },
      scenes: () => [sel('A new scene is', 'scSens', [['medium', 'a clear change (usual)'], ['high', 'any change (more pictures)'], ['low', 'a big change only (fewer pictures)']]),
        info2('A picture of the first frame and of every change of scene, each named by its time, as JPEGs in one zip — a storyboard. (The contact sheet takes pictures evenly instead.)')],
      sticker: () => [h('div', { class: 'row' }, inp('Start (seconds or mm:ss)', 'stStart'), sel('Length', 'stLen', [['1', '1 s'], ['2', '2 s'], ['3', '3 s'], ['5', '5 s'], ['8', '8 s'], ['10', '10 s']])),
        field('The square', segmented<string>([['crop', 'Filled (the middle of the picture)'], ['fit', 'The whole picture, transparent around it']], o.stFill, (v) => { o.stFill = v; update(); })),
        info2('An animated WebP of 512 × 512, at most 500 KB and 10 s — WhatsApp\'s rules for animated stickers. Bigger, it is made again with fewer pictures a second and a lower quality. Add it with a sticker-maker app (WhatsApp takes animated stickers from such apps).')],
      transitions: () => [h('div', { class: 'row' }, sel('Transition', 'xfType', XFADES), sel('Length', 'xfLen', [['0.5', '0.5 s'], ['1', '1 s'], ['1.5', '1.5 s'], ['2', '2 s']])),
        info2('Each clip is fitted to the first one\'s size (black bars where the shape differs), at 30 frames a second; the sound crossfades with the picture, at its level. Every transition overlaps two clips, so the result is that much shorter. Sound files are crossfaded too.')],
      bars: () => [info2('A first quick pass finds the picture inside the black bars (above and below, or at the sides) in the whole video; the bars are then cut off and the picture re-encoded.')],
      v360: () => [field('The video', segmented<string>([['equirect', 'A 360° video'], ['wide', 'A wide lens (GoPro, action camera)']], o.v360In, (v) => { o.v360In = v; renderOpts(); })),
        ...(o.v360In === 'wide'
          ? [sel('Straighten the lines', 'lens', [['medium', 'As a GoPro\'s wide lens needs'], ['light', 'A little'], ['strong', 'A lot']]), info2('The curve of a wide lens taken out (FFmpeg\'s lenscorrection): straight lines become straight; the corners of the picture are cut a little.')]
          : [field('Make', segmented<string>([['flat', 'A normal view'], ['planet', 'A tiny planet']], o.v360Out, (v) => { o.v360Out = v; renderOpts(); })),
            o.v360Out === 'planet' ? info2('The ground below becomes a little round world (1080 × 1080), the sky around it.')
              : stack(range('Look left (−) or right (+)', 'yaw', -180, 180, '°'), range('Look down (−) or up (+)', 'pitch', -90, 90, '°'), sel('Field of view', 'fov', [['60', '60° (closer)'], ['75', '75°'], ['90', '90°'], ['110', '110°'], ['130', '130° (wider)']]), info2('A 1280 × 720 view in that direction, as a normal camera would have filmed it.'))])],
      hdr: () => {
        const kind = p1.trc === 'arib-std-b67' ? 'HLG — as iPhones film' : p1.trc === 'smpte2084' ? 'PQ (HDR10) — as many Android phones film' : '';
        return [main && p1.video ? note(kind ? `This video is HDR: ${kind}.` : `This video is not HDR${p1.trc ? ` (its colours are ${p1.trc})` : ''} — nothing to convert.`, kind ? 'info' : 'warn') : null,
          info2('HDR looks washed out on most PCs, in WhatsApp and in many editors. This makes a normal (SDR) copy: the picture\'s white stays white, brighter highlights (up to 1000 cd/m²) are softly rounded off instead of cut, the colours made BT.709.')];
      },
      delogo: () => boxPickerPart('delogo'),
      blurbox: () => boxPickerPart('blurbox'),
      progressbar: () => [h('div', { class: 'row' },
        sel('Position', 'pbPos', [['bottom', 'Bottom edge'], ['top', 'Top edge']]),
        sel('Bar height', 'pbHeight', [['6', '6 px (thin)'], ['10', '10 px (default)'], ['14', '14 px'], ['20', '20 px (bold)']]),
        field('Bar colour', input({ type: 'color', value: o.pbColour, onInput: (v: string) => { o.pbColour = v; update(); }, attrs: { 'aria-label': 'Bar colour' } }))),
      sw('Subtle dark background track behind the bar', 'pbTrack'),
      info2('Adds an animated progress bar that fills smoothly from left to right over the full length of the video (Shorts / Reels style).')],
      countdown: () => [h('div', { class: 'row' },
        sel('Screen type', 'cdPreset', [['starting', 'Starting soon'], ['brb', 'Be right back'], ['countdown', 'Countdown'], ['custom', 'Custom heading']], () => renderOpts()),
        sel('Duration', 'cdSec', [['5', '5 seconds'], ['10', '10 seconds'], ['30', '30 seconds'], ['60', '1 minute'], ['180', '3 minutes'], ['300', '5 minutes']]),
        sel('Background', 'cdBg', [['indigo', 'Deep indigo'], ['slate', 'Dark slate'], ['ocean', 'Ocean blue'], ['black', 'Black']]),
        sel('Resolution', 'cdRes', [['1280x720', '720p (1280 × 720)'], ['1920x1080', '1080p (1920 × 1080)'], ['1080x1920', 'Vertical (1080 × 1920)']])),
      h('div', { class: 'row' },
        o.cdPreset === 'custom' ? inp('Heading', 'cdText') : null,
        inp('Subtitle (optional)', 'cdSub')),
      info2('Generates a clean live countdown screen with Noto Sans typography. Add optional background music (or load an audio file as your main file) and it will loop with a smooth fade-out.')],
      timecode: () => {
        const ep = creationEpochOf(p1);
        const foundStr = ep ? new Date(ep * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '';
        return [h('div', { class: 'row' },
          sel('Format', 'tcMode', [['hms', 'Elapsed clock (HH:MM:SS.mmm)'], ['smpte', 'SMPTE timecode (HH:MM:SS:FF)'], ['dashcam', 'Dashcam date & clock (UTC)']], () => renderOpts()),
          sel('Corner', 'tcPos2', [['bl', 'Bottom left'], ['br', 'Bottom right'], ['tl', 'Top left'], ['tr', 'Top right']]),
          sel('Size', 'tcSize', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']])),
        o.tcMode === 'dashcam' ? inp(`Start date/time UTC${foundStr ? ` (empty = ${foundStr})` : ' (e.g. 2026-12-21 14:30:00)'}`, 'tcDate') : null,
        info2(o.tcMode === 'dashcam' ? (foundStr ? `Found creation_time in this file: ${foundStr}. Leave the date box empty to use it, or type a custom start time.` : 'No creation_time found in this file — type a start date and time (YYYY-MM-DD HH:MM:SS) to stamp a running dashcam clock.') : 'Burns a crisp, semi-transparent boxed timecode into every frame in Noto Sans.')];
      },
      endscreen: () => [field('Style', segmented<string>([['corner', 'Shrink last seconds into corner'], ['append', 'Append a separate end card']], o.esMode, (v) => { o.esMode = v; renderOpts(); })),
        h('div', { class: 'row' },
          sel('Length', 'esDur', [['2', '2 s (short test)'], ['5', '5 s'], ['10', '10 s (recommended)'], ['15', '15 s'], ['20', '20 s (YouTube max)']]),
          o.esMode === 'corner' ? sel('Video corner', 'esPos', [['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']]) : null,
          sel('Background', 'esBg', o.esMode === 'corner' ? [['blur', 'Dark blurred video'], ['indigo', 'Deep indigo'], ['black', 'Solid black']] : [['indigo', 'Deep indigo'], ['black', 'Solid black']])),
        inp('Call-to-action text', 'esText'),
        info2(o.esMode === 'corner' ? 'Shrinks the final seconds of your video into one corner so YouTube’s subscribe and next-video cards never cover your face or content (audio copied untouched).' : 'Appends a clean end card after your video finishes so YouTube end-screen elements have dedicated space.')],
      chroma: () => [field('The screen\'s colour', segmented<string>([['green', 'Green'], ['blue', 'Blue'], ['custom', 'Another colour']], o.keyColour, (v) => { o.keyColour = v; renderOpts(); })),
        o.keyColour === 'custom' ? field('Colour', input({ type: 'color', value: o.keyCustom, onInput: (v: string) => { o.keyCustom = v; update(); }, attrs: { 'aria-label': 'The screen\'s colour' } })) : null,
        range('How much of the colour goes', 'keySim', 1, 60, ' %'), range('Softness of the edge', 'keyBlend', 0, 40, ' %'),
        info2('The second file — a photo or a video — fills the background (cut to the video\'s shape; a shorter video repeats); green or blue left on the edges is taken out. The sound is the first video\'s.')],
      stack: () => [field('Layout', segmented<string>([['side', 'Side by side'], ['above', 'One above the other'], ['grid', '2 × 2 grid']], o.stackLayout, (v) => { o.stackLayout = v; update(); })),
        sel('Sound', 'stackSound', [['1', 'The first video\'s'], ['2', 'The second\'s'], ['3', 'The third\'s'], ['4', 'The fourth\'s'], ['mix', 'All of them, mixed']]),
        info2('Side by side and one above the other take two videos, the grid three or four. Each is fitted to the first one\'s shape (black bars where the shape differs); a shorter one holds its last picture until the longest ends. Before / after: the two versions side by side.')],
      trails: () => [field('Effect', segmented<string>([['trails', 'Light trails (night traffic, sparklers)'], ['blur', 'Motion blur']], o.trailKind, (v) => { o.trailKind = v; update(); })),
        sel('Length', 'trailLen', [['short', 'Short'], ['medium', 'Medium'], ['long', 'Long']]), info2('Light trails: bright things leave a fading trail behind them (best at night, on a tripod). Motion blur: each picture blended with the ones before it.')],
      punchin: () => [h('div', { class: 'row' },
        inp('Start at (s or mm:ss)', 'piAt'),
        sel('Duration', 'piDur', [['1', '1 s'], ['1.5', '1.5 s'], ['2', '2 s'], ['3', '3 s'], ['5', '5 s']]),
        sel('Zoom', 'piZoom', [['1.25', '1.25× (subtle)'], ['1.5', '1.5× (YouTube punch-in)'], ['2', '2× (close-up)']])),
      h('div', { class: 'row' },
        sel('Style', 'piStyle', [['smooth', 'Smooth zoom in & out'], ['snap', 'Instant jump-zoom (snap)']]),
        sel('Focus area', 'piFocus', [['c', 'Centre'], ['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']])),
      info2('Zooms dynamically into a moment of the video to emphasise a point or reaction, keeping the sound untouched.')],
      canvas: () => [h('div', { class: 'row' },
        inp('Start at (s or mm:ss)', 'cvStart'),
        sel('Loop length', 'cvDur', [['3', '3 s'], ['4', '4 s'], ['5', '5 s'], ['6', '6 s'], ['8', '8 s (Spotify max)']]),
        sel('Crossfade seam', 'cvFade', [['0.5', '0.5 s'], ['0.75', '0.75 s'], ['1', '1 s'], ['1.5', '1.5 s']])),
      h('div', { class: 'row' },
        sel('Shape', 'cvShape', [['9:16', '9:16 vertical (Spotify Canvas 720 × 1280)'], ['keep', 'Keep original shape']]),
        o.cvShape !== 'keep' ? sel('Fit', 'cvFit', [['crop', 'Fill frame (centre crop)'], ['blur', 'Blurred background']]) : null),
      info2('Crossfades the end smoothly back into the start frame so the loop repeats with zero visible jump (silent MP4).')],
      speedramp: () => [h('div', { class: 'row' },
        inp('Ramp from (s or mm:ss)', 'srFrom'),
        inp('to', 'srTo'),
        sel('Speed inside section', 'srSpeed', [['0.25', '0.25× (super slow)'], ['0.5', '0.5× (half speed)'], ['2', '2× (fast)'], ['4', '4×'], ['8', '8×']]),
        sel('Speed outside', 'srOutside', [['1', '1× (normal)'], ['0.5', '0.5×'], ['2', '2×']])),
      info2('Changes speed smoothly for a middle stretch while keeping the before and after at another speed, with synced audio.')],
      visualiser: () => [sel('Style', 'visStyle', [['bars', 'Bars and a scrolling picture of the notes'], ['spectrum', 'A scrolling spectrum'], ['scope', 'A stereo scope (stereo sound)']]),
        info2('A 1280 × 720 video at 25 frames a second with the sound at its own level — for a song or a podcast. With a picture chosen above, the bars or the spectrum run along its bottom, the scope in its middle.')],
      soundpic: () => [field('Picture', segmented<string>([['wave', 'Waveform (a strip for each channel)'], ['spectrogram', 'Spectrogram (the frequencies over time)']], o.picKind, (v) => { o.picKind = v; update(); })),
        info2('One PNG of the whole sound.')],
      slowmo: () => {
        const work = main && p1.dur ? slowmoSeconds(p1, +o.smX) : 0;
        return [h('div', { class: 'row' }, sel('Slower by', 'smX', [['2', '2× (half speed)'], ['4', '4×'], ['8', '8×']], () => renderOpts())),
          field('Sound', segmented<string>([['slow', 'Slowed down too (pitch kept)'], ['none', 'None']], o.smSound, (v) => { o.smSound = v; update(); })),
          info2(`Each picture in between is made by following the motion between two real ones (FFmpeg's minterpolate) — smooth, and slow in a browser: for short clips.${work ? ` This video: about ${work < 90 ? `${Math.max(1, Math.round(work))} s` : `${Math.round(work / 60)} min`} of work here.` : ''}`)];
      },
      evenout: () => [sel('How quickly the level follows', 'evenHow', [['moment', 'Moment by moment (a meeting)'], ['gentle', 'Gently (long turns, a lecture)'], ['fast', 'Quickly (a quick exchange)']]),
        info2('Quiet and loud speakers brought to one level as the file goes (FFmpeg\'s dynaudnorm): a quiet one is raised by up to 26 dB, the loudest peaks stay at −0.9 dBFS; the room\'s noise rises with a quiet speaker. "Normalise loudness" sets one level for the whole file instead.')],
      sync: () => [field('The sound', segmented<string>([['earlier', 'comes too late — move it earlier'], ['later', 'comes too early — move it later']], o.syncDir, (v) => { o.syncDir = v; update(); })),
        h('div', { class: 'row' }, inp('By', 'syncAmt', 'text', { attrs: { inputmode: 'decimal' } }), sel('Unit', 'syncUnit', [['ms', 'milliseconds'], ['s', 'seconds']])),
        info2('The picture is copied as it is; the sound is moved by that much (to the sample) and re-encoded, the file keeps its length. Find the amount on a clap, or on a word with clear lips.')],
      side: () => [field('The voice is on', segmented<string>([['auto', 'Find the side'], ['left', 'The left'], ['right', 'The right'], ['swap', 'Swap left and right']], o.sideWhich, (v) => { o.sideWhich = v; update(); })),
        info2('A lapel or phone microphone recorded on one channel: that side is put on both, at its own level, so it plays from both speakers. "Find the side" measures the two sides first.')],
      hum: () => [field('Mains frequency', segmented<string>([['50', '50 Hz (India, Europe, most of Asia and Africa)'], ['60', '60 Hz (the Americas, parts of Japan)']], o.humHz, (v) => { o.humHz = v; update(); })),
        info2('The hum\'s exact frequency is found first (the mains drifts by a tenth of a hertz), then it and its overtones up to ten times it are cut out with narrow notches — speech keeps its level within about half a decibel.')],
      bleep: () => [field('The stretches to bleep (from-to, separated by commas)', input({ value: o.bleepAt, placeholder: '1.2-1.8, 3:05-3:06.5', onInput: (v: string) => { o.bleepAt = v; update(); }, attrs: { 'aria-label': 'The stretches to bleep' } })),
        field('Bleep with', segmented<string>([['beep', 'A beep (1 kHz)'], ['silence', 'Silence']], o.bleepKind, (v) => { o.bleepKind = v; update(); })),
        info2('Times in seconds or minutes:seconds. The picture is copied as it is; the beep is as loud as the file.')],
      sfx: () => [sel('Effect', 'sfx', [['8d', '8D — the sound circling the head (headphones)'], ['slowed', 'Slowed + reverb'], ['bass', 'Bass boost'], ['phone', 'Telephone voice'], ['radio', 'Old radio'], ['echo', 'Echo']], () => renderOpts()),
        info2(`${o.sfx === 'slowed' ? 'Slowed to 85 % with the pitch lowered, as the songs do, with a room\'s reverb — a video\'s picture is slowed with it. ' : o.sfx === '8d' ? 'The sound moves slowly around the listener (once every 8 seconds) — made for headphones; stereo. ' : ''}The result is brought back to the file's own loudness, so the effect does not make it quieter or louder.`)],
      analyse: () => [field('Analyse', segmented<string>([['all', 'Picture and sound'], ['sound', 'The sound only (quicker)']], o.anWhat, (v) => { o.anWhat = v; update(); })),
        info2('Its loudness (LUFS, true peak, loudness range) and the times of black and frozen pictures and of silences — a report to read, copy and save. The file is not changed.')],
      meta: () => metaPart(),
      editmeta: () => [h('div', { class: 'row' }, inp('Title', 'emTitle'), inp('Artist / author', 'emArtist')),
        h('div', { class: 'row' }, inp('Album / series', 'emAlbum'), inp('Year / date', 'emYear'), inp('Comment', 'emComment')),
        info2('Updates container metadata tags and optionally embeds a cover image (attached_pic) in MP4, M4A, MP3 or MKV — video and audio streams are copied untouched.')],
      chapters: () => [field('Chapters (one per line: timestamp + title)', h('textarea', { class: 'input', rows: 5, 'aria-label': 'Chapters', value: o.chList, oninput: (e: Event) => { o.chList = (e.target as HTMLTextAreaElement).value; update(); } })),
        info2('Embeds clickable chapter markers into MP4, M4A, M4B, MOV or MKV using an FFmpeg ffmetadata file — streams are copied untouched.')],
      ringtone: () => [field('Phone format', segmented<string>([['iphone', 'iPhone (.m4r, ≤ 40 s)'], ['android_mp3', 'Android (.mp3)'], ['android_ogg', 'Android (.ogg)']], o.rtKind, (v) => { o.rtKind = v; renderOpts(); })),
        h('div', { class: 'row' }, inp('Start at (s or mm:ss)', 'rtStart'), sel('Length', 'rtLen', o.rtKind === 'iphone' ? [['15', '15 s'], ['20', '20 s'], ['30', '30 s (default)'], ['38', '38 s'], ['40', '40 s (iPhone max)']] : [['15', '15 s'], ['20', '20 s'], ['30', '30 s'], ['45', '45 s'], ['60', '60 s']])),
        sw('Smooth fade-in and fade-out', 'rtFade'),
        info2(o.rtKind === 'iphone' ? 'Creates an AAC ringtone in an MP4 container named .m4r (Apple’s 40-second maximum). Drop it into Finder / iTunes or GarageBand on iPhone.' : 'Trims and encodes a clean ringtone ready to drop into your Android phone’s Ringtones folder.')],
      audiobook: () => [h('div', { class: 'row' }, inp('Book title (optional)', 'abTitle'), inp('Author (optional)', 'abAuthor'), sel('AAC bitrate', 'abBitrate', [['48', '48 kb/s (compact voice)'], ['64', '64 kb/s (standard audiobook)'], ['96', '96 kb/s (crisp)'], ['128', '128 kb/s (high)']])),
        info2('Joins the chapter audio files in order into one .m4b audiobook with one chapter marker per file (named from each file’s name) and optional cover art.')],
      photolapse: () => [h('div', { class: 'row' },
        sel('Frame rate', 'ptFps', [['12', '12 fps'], ['15', '15 fps'], ['24', '24 fps (cinema)'], ['30', '30 fps (smooth)']]),
        sel('Frame shape', 'ptShape', [['16:9', '16:9 HD (1280 × 720)'], ['1080p', '16:9 Full HD (1920 × 1080)'], ['9:16', '9:16 vertical (720 × 1280)'], ['keep', 'Keep photo size']])),
      sw('Smooth exposure flicker between shots (deflicker)', 'ptDeflicker'),
      info2('Mounts your photos sequentially as img0001… inside FFmpeg (no glob needed), optionally smooths brightness flicker, and encodes an MP4 timelapse.')],
      webbundle: () => [h('div', { class: 'row' },
        sel('Max height', 'wbHeight', [['1080', '1080p'], ['720', '720p (recommended)'], ['480', '480p (lightweight)'], ['keep', 'Keep original']]),
        inp('Poster frame at (s or mm:ss)', 'wbPosterAt')),
      info2('Exports a complete web-ready bundle in one click: H.264 MP4 (+faststart), VP8 WebM, MozJPEG poster image, and a copyable HTML <video> snippet.')],
      longloop: () => {
        const amt = Number(o.llAmt) || 10, targetSec = o.llUnit === 'hr' ? amt * 3600 : amt * 60;
        const estMb = main && p1.dur > 0 ? Math.round((main.size * Math.ceil(targetSec / p1.dur)) / 1e6) : 0;
        return [h('div', { class: 'row' },
          inp('Target length', 'llAmt', 'number', { min: 1, max: o.llUnit === 'hr' ? 12 : 720 }),
          field('Unit', segmented<string>([['min', 'Minutes'], ['hr', 'Hours']], o.llUnit, (v) => { o.llUnit = v; renderOpts(); }))),
        estMb > 120 ? note(`Estimated output size: ~${estMb} MB — looping long video files can exceed browser memory. Best for ambient audio tracks, or download the PC script (.sh / .bat) below.`, 'warn') : null,
        info2('Repeats the clip seamlessly with -stream_loop -1 -c copy (zero re-encoding, instant) up to the chosen duration — ideal for rain, study or ambient sound loops.')];
      },
      vfr2cfr: () => [h('div', { class: 'row' },
        sel('Target constant frame rate', 'cfrFps', [['24', '24 fps'], ['25', '25 fps (PAL)'], ['29.97', '29.97 fps (NTSC)'], ['30', '30 fps (recommended)'], ['60', '60 fps']]),
        sel('Video quality', 'cfrCrf', [['18', 'Editing quality (CRF 18)'], ['20', 'Balanced (CRF 20)'], ['23', 'Smaller file (CRF 23)']])),
      info2('Converts variable-frame-rate phone or screen recordings (VFR) into strict constant frame rate (CFR) with -fps_mode cfr so audio never drifts inside Premiere, Resolve or Final Cut.')],
      drift: () => [field('Method', segmented<string>([['points', 'Measured drift (two sync points)'], ['async', 'Automatic timestamp stretch (aresample async)']], o.drMode, (v) => { o.drMode = v; renderOpts(); })),
        ...(o.drMode === 'points' ? [h('div', { class: 'row' },
          inp('Time span between sync points (s or mm:ss)', 'drSpan'),
          inp('Drift at end of span (ms)', 'drErr', 'number', { min: 1 }),
          sel('Direction', 'drDir', [['late', 'Audio gets gradually LATE (too slow)'], ['early', 'Audio gets gradually EARLY (too fast)']]))] : []),
        info2(o.drMode === 'points' ? 'Enter how far apart in time two check points are and how many milliseconds the audio drifted — FFmpeg adjusts audio speed subtly with atempo while copying the video bit-for-bit.' : 'Stretches or squeezes audio timestamps automatically (aresample=async=1000) to follow the video clock, copying the video stream untouched.')],
      explain: () => explainPart(),
      raw: () => [field('Arguments (inputs are in1.<ext>, in2.<ext>; the last name is the output)', input({ value: o.raw, onInput: (v: string) => { o.raw = v; update(); }, attrs: { class: 'input mono', spellcheck: 'false', 'aria-label': 'FFmpeg arguments' } })),
        note('This single-threaded build cannot use libvpx-vp9 or libx265 (they wait for threads): use libvpx (VP8) or libx264. Its Opus encoder crashes on stereo at the default complexity, so a command that makes Opus without "-compression_level" gets "-compression_level:a 4". Press Stop if a command hangs.', 'warn')],
    };
    clear(opts).append(...parts[job]().filter((x): x is Node => !!x));
    update();
  }
  function renderClips() {
    if (main && !clips.length) clips = [{ file: main, name: in1(), probe: p1 }];
    clear(clipList).append(...clips.map((c, i) => h('li', { class: 'row' }, h('span', { class: 'file-name small' }, `${c.file.name}`), h('span', { class: 'muted small' }, c.probe.dur ? fmtTime(c.probe.dur) : ''),
      Object.assign(button('', () => { [clips[i - 1], clips[i]] = [clips[i], clips[i - 1]]; renderClips(); update(); }, { icon: 'ArrowUp', small: true, variant: 'ghost', title: `Move clip ${i + 1} earlier` }), { disabled: i === 0 }),
      Object.assign(button('', () => { clips.splice(i, 1); renderClips(); update(); }, { icon: 'X', small: true, variant: 'ghost', title: `Remove clip ${i + 1}` }), { disabled: clips.length <= 1 }))));
  }
  async function addClips(fs: File[]) {
    if (!main) return;
    if (!clips.length) clips = [{ file: main, name: in1(), probe: p1 }];
    for (const f of fs) {
      const name = `in${++clipSeq}.${extOfName(f.name)}`;
      const entry = { file: f, name, probe: EMPTY_PROBE };
      clips.push(entry); renderClips(); update();
      if (job !== 'photolapse') {
        entry.probe = await probeFile(f, name).catch(() => EMPTY_PROBE);
        renderClips(); update();
      }
    }
  }
  async function engine() {
    if (ff) return ff;
    return (loading ||= (async () => {
      const saying = loadedOnce ? 'Starting FFmpeg…' : 'Loading FFmpeg (≈ 31 MB, once per visit)…';
      // a note left by the job before ("Stopped: a new file was chosen") stays: the new file's probe needs a new FFmpeg
      // when that job was ended inside a command, and the loader wrote over the note, then cleared it
      if (!status.textContent || /^(Starting|Loading) FFmpeg/.test(status.textContent)) status.textContent = saying;
      const { FFmpeg } = await import('@ffmpeg/ffmpeg');
      const f = new FFmpeg(), at = (p: string) => new URL(p, document.baseURI).href;
      f.on('log', ({ message }: any) => { logLines.push(message); collect?.push(message); if (logLines.length > 400) logLines.splice(0, 100); });
      f.on('progress', ({ progress: p }: any) => onProg?.(Math.max(0, Math.min(1, p))));
      await f.load({ coreURL: at('vendor/ffmpeg/ffmpeg-core.js'), wasmURL: at('vendor/ffmpeg/ffmpeg-core.wasm') });
      ff = f; fontsIn = false; loadedOnce = true; jobsOnCore = 0;
      onLeave('ffmpeg', () => { try { f.terminate(); } catch { /* gone */ } ff = null; loading = null; });
      // only its own words go: "Stopped: a new file was chosen" (written meanwhile by the job it ended) was wiped by the
      // new file's probe starting FFmpeg again
      if (status.textContent === saying) status.textContent = '';
      return f;
    })().catch((e) => { loading = null; throw e; }));
  }
  /** Every file of the job, read in place (WORKERFS) under /in with its in<n> name. */
  async function mountInputs(f: any, primary: File = main!, primaryName: string = in1(), includeExtra = true) {
    try { await f.unmount('/in'); } catch { /* not mounted */ }
    try { await f.createDir('/in'); } catch { /* exists */ }
    const files = [new File([primary], primaryName, { type: primary.type }), ...(includeExtra && second ? [new File([second], in2(), { type: second.type })] : []), ...(includeExtra ? clips.filter((c) => c.name !== primaryName).map((c) => new File([c.file], c.name, { type: c.file.type })) : [])];
    await f.mount('WORKERFS', { files }, '/in');
  }
  /** What FFmpeg says about one file (mounted alone at /probe). */
  async function probeFile(file: File, name: string, wait = true): Promise<Probe> {
    if (wait) await runDone.catch(() => {});
    const f = await engine();
    try { await f.unmount('/probe'); } catch { /* */ }
    try { await f.createDir('/probe'); } catch { /* */ }
    await f.mount('WORKERFS', { files: [new File([file], name, { type: file.type })] }, '/probe');
    logLines = [];
    await f.exec(['-hide_banner', '-i', `/probe/${name}`]);
    const log = logLines.join('\n');
    try { await f.unmount('/probe'); } catch { /* */ }
    return parseProbe(log);
  }
  async function probe() {
    const my = main!;
    probing = (async () => {
      try {
        const pr = await probeFile(my, in1());
        if (my !== main) return;
        p1 = pr;
        streams = logLines.filter((l) => /Duration:|Stream #/.test(l)).join('\n');
        if (clips[0]?.file === my) clips[0].probe = pr;
        // a file in which FFmpeg finds no picture, sound or subtitles is said at once (it was only found out by a job)
        const why = !pr.video && !pr.audio && !pr.subs ? (logLines.find((l) => /Invalid data|could not find codec|no such file|end of file|moov atom not found|EBML header parsing failed/i.test(l)) || '').replace(/^.*?: /, '') : '';
        info.textContent = `${my.name} · ${fmtBytes(my.size)}${pr.dur ? ` · ${fmtTime(pr.dur)}` : ''}\n${!pr.video && !pr.audio && !pr.subs ? `FFmpeg finds no video, sound or subtitles in this file${why ? ` (${why.trim()})` : ''} — is it a media file?` : streams.replace(/^\s+/gm, '')}`;
        renderOpts(); // options that show what the file holds ("As it is (.m4a)", the MP4 plan, its metadata, HDR, the logo's picture)
      } catch (e) { info.textContent = `${my.name}: ${errMsg(e)}`; }
    })();
    return probing;
  }
  /** A picture of the main file at `t` s (FFmpeg writes PNG), for drawing the logo's box on. */
  const frames = new Map<string, Promise<Blob>>();
  function frameOf(file: File, t: number): Promise<Blob> {
    const key = `${file.name}|${file.size}|${file.lastModified}|${t}`;
    if (!frames.has(key)) frames.set(key, (async () => {
      await runDone.catch(() => {});
      const f = await engine();
      try { await f.unmount('/probe'); } catch { /* */ }
      try { await f.createDir('/probe'); } catch { /* */ }
      const name = `frame.${extOfName(file.name)}`;
      await f.mount('WORKERFS', { files: [new File([file], name, { type: file.type })] }, '/probe');
      const code = await f.exec(['-hide_banner', '-y', '-ss', String(t), '-i', `/probe/${name}`, '-frames:v', '1', '-update', '1', 'frame.png']);
      try { await f.unmount('/probe'); } catch { /* */ }
      if (code) throw new Error('FFmpeg could not take a picture from this video.');
      const data = await f.readFile('frame.png'); await f.deleteFile('frame.png');
      return new Blob([data as BlobPart], { type: 'image/png' });
    })().catch((e) => { frames.delete(key); throw e; }));
    return frames.get(key)!;
  }
  /** Interactive frame + draggable rectangle picker shared by "Remove a logo" (delogo) and "Blur a box" (blurbox). */
  function boxPickerPart(kind: 'delogo' | 'blurbox'): Array<Node | null> {
    const isBlur = kind === 'blurbox';
    const keys = isBlur ? ['blX', 'blY', 'blW', 'blH'] : ['lgX', 'lgY', 'lgW', 'lgH'];
    const atKey = isBlur ? 'blAt' : 'lgAt';
    if (!main || !p1.video) return [info2(isBlur ? 'Choose a video: a picture appears here so you can draw the box to blur.' : 'Choose a video: a picture of it appears here, with a box to put over the logo or the date stamp.')];
    const W = p1.w || 640, H = p1.h || 360;
    const canvas = h('canvas', { width: W, height: H, 'aria-label': isBlur ? 'A picture of the video: drag the box over the area to blur' : 'A picture of the video: drag the box over the logo' }) as HTMLCanvasElement;
    const boxes: HTMLInputElement[] = [];
    const sync = () => { const r = box.rect(W, H); keys.forEach((k, i) => { o[k] = String(Math.round([r.x, r.y, r.w, r.h][i])); boxes[i].value = o[k]; }); update(); };
    const box = cropBox(canvas, sync);
    const place = () => { const v = keys.map((k) => +o[k]); if (v.every(Number.isFinite) && v[2] > 0 && v[3] > 0) box.setRect({ x: v[0] / W, y: v[1] / H, w: v[2] / W, h: v[3] / H }); };
    ['From the left', 'From the top', 'Width', 'Height'].forEach((label, i) => boxes.push(input({ type: 'number', value: o[keys[i]], min: 0, max: i % 2 ? H : W, onInput: (v: string) => { o[keys[i]] = v; place(); update(); }, attrs: { 'aria-label': `${label} (pixels)` } })));
    if (o[keys[2]] === '' || +o[keys[0]] + +o[keys[2]] > W || +o[keys[1]] + +o[keys[3]] > H) box.setRect(isBlur ? { x: 0.35, y: 0.3, w: 0.3, h: 0.25 } : { x: 0.74, y: 0.04, w: 0.22, h: 0.12 }); else place();
    const at = Math.max(0, Math.min(+o[atKey] || 0, p1.dur ? p1.dur - 0.05 : 1)), say = h('div', { class: 'muted small', 'aria-live': 'polite' }, 'Taking a picture of the video…');
    const my = main;
    frameOf(my, at).then(async (blob) => {
      if (my !== main) return;
      const bmp = await createImageBitmap(blob); canvas.getContext('2d')!.drawImage(bmp, 0, 0, W, H); bmp.close(); say.textContent = '';
    }).catch((e) => { say.textContent = errMsg(e); });
    return [h('div', { class: 'ff-frame' }, box.el), say,
      h('div', { class: 'row' }, ...boxes.map((b, i) => field(['From the left (px)', 'From the top (px)', 'Width (px)', 'Height (px)'][i], b))),
      ...(isBlur ? [h('div', { class: 'row' }, inp('Blur from (s or mm:ss)', 'blFrom'), inp('Blur to (empty = end)', 'blTo'), sel('Blur strength', 'blStrength', [['8', 'Light'], ['14', 'Medium (recommended)'], ['24', 'Strong']]))] : []),
      h('div', { class: 'row' }, inp('Picture at (seconds)', atKey, 'text', { attrs: { inputmode: 'decimal' } }), button('Show it', () => renderOpts(), { small: true, variant: 'secondary' })),
      info2(isBlur ? 'Crops and blurs the chosen box during the time range (boxblur + overlay enable=between), leaving everything outside the box and outside the time range sharp.' : 'The box is filled from the pixels around it (FFmpeg\'s delogo): a logo on a calm background disappears best. Drag the box or its corners, or type where it is.')];
  }
  /** Before / After single-frame PNG preview for Picture looks & auto clean-up (fast: 1 frame in < 0.3 s). */
  let previewUrls: string[] = [];
  function comparePreviewPart(kind: 'autofix' | 'looks'): Array<Node | null> {
    if (!main || !p1.video) return [];
    const box = h('div', { class: 'ff-compare', hidden: true });
    const say = h('div', { class: 'muted small', 'aria-live': 'polite' });
    const btn = button('Preview before / after still', async () => {
      if (!main || !p1.video || running) return;
      btn.disabled = true; say.textContent = 'Rendering 1-frame before / after preview…';
      try {
        await runDone.catch(() => {});
        const W = Math.min(640, p1.w || 640), H = Math.max(32, Math.round(W * (p1.h || 360) / (p1.w || 640)));
        const pw = Math.max(2, Math.round(W / 2) * 2), ph = Math.max(2, Math.round(H / 2) * 2);
        const { vf } = kind === 'autofix' ? autofixFilter(o) : looksFilter(o, { ...p1, w: pw, h: ph });
        const at = Math.max(0, Math.min(Number(o.lkAt) || 0, p1.dur ? Math.max(0, p1.dur - 0.05) : 1));
        const f = await engine();
        try { await f.unmount('/probe'); } catch { /* */ }
        try { await f.createDir('/probe'); } catch { /* */ }
        const name = `prev.${extOfName(main.name)}`;
        await f.mount('WORKERFS', { files: [new File([main], name, { type: main.type })] }, '/probe');
        const args = stillPreviewArgs(`/probe/${name}`, at, vf, pw, ph);
        logLines = [];
        const code = await f.exec(['-hide_banner', '-y', ...args]);
        try { await f.unmount('/probe'); } catch { /* */ }
        if (code) throw new Error('Preview failed — check the filter settings.');
        const bData = await f.readFile('before.png'); await f.deleteFile('before.png');
        const aData = await f.readFile('after.png'); await f.deleteFile('after.png');
        previewUrls.forEach(URL.revokeObjectURL); previewUrls = [];
        const ub = URL.createObjectURL(new Blob([bData as BlobPart], { type: 'image/png' }));
        const ua = URL.createObjectURL(new Blob([aData as BlobPart], { type: 'image/png' }));
        previewUrls.push(ub, ua);
        clear(box).append(
          h('figure', null, h('figcaption', { class: 'muted small' }, `Before (${at.toFixed(1)} s)`), h('img', { src: ub, alt: 'Original frame before look' })),
          h('figure', null, h('figcaption', { class: 'muted small' }, 'After'), h('img', { src: ua, alt: 'Graded frame after look' })),
        );
        box.hidden = false; say.textContent = '';
      } catch (e) { say.textContent = errMsg(e); } finally { btn.disabled = false; }
    }, { icon: 'Eye', small: true, variant: 'secondary' });
    return [h('div', { class: 'row' }, inp('Preview still at (seconds)', 'lkAt', 'text', { attrs: { inputmode: 'decimal' } }), btn), say, box];
  }
  /** "Explain an FFmpeg command": instant plain-English breakdown (runs nothing, needs no file). */
  function explainPart(): Array<Node | null> {
    const out = h('div', { class: 'stack' });
    const renderExplain = () => {
      clear(out);
      try {
        const ex = explainCommand(String(o.exCmd ?? ''));
        out.append(note(ex.summary, 'info'));
        for (const w of ex.warnings) out.append(note(w, 'warn'));
        if (ex.items.length) {
          out.append(field('Command options (step by step)', h('ul', { class: 'ff-explain-list small' },
            ...ex.items.map((it) => h('li', null, h('code', null, it.token), ' — ', it.meaning)))));
        }
        if (ex.filters.length) {
          out.append(field('Filters inside the graph', h('ul', { class: 'ff-explain-list small' },
            ...ex.filters.map((fl) => h('li', null, h('code', null, fl.name), fl.args ? h('span', { class: 'muted' }, ` (${fl.args})`) : null, ' — ', fl.meaning)))));
        }
      } catch (e) { out.append(note(errMsg(e), 'info')); }
    };
    const ta = h('textarea', { class: 'input', rows: 4, 'aria-label': 'FFmpeg command to explain', value: o.exCmd, oninput: (e: Event) => { o.exCmd = (e.target as HTMLTextAreaElement).value; renderExplain(); } }) as HTMLTextAreaElement;
    renderExplain();
    return [field('Paste any FFmpeg command', ta), out];
  }
  /** "Remove location and metadata": what the file says, before the copy is made. */
  function metaPart(): Array<Node | null> {
    if (!main) return [info2('Choose a video or a sound file: what it says about where, when and with what it was made is listed here.')];
    const pm = personalMeta(p1), ot = otherTracks(p1), groups = new Map<string, string[]>();
    for (const [g, text, where] of pm) { if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(where ? `${text} (${where})` : text); }
    if (p1.chapters) groups.set('Chapters', [`${p1.chapters} chapter${p1.chapters > 1 ? 's' : ''}${pm.some(([, , w]) => /^chapter/.test(w)) ? '' : ''}`]);
    if (ot.length) groups.set('Other tracks', ot);
    const list = [...groups].map(([g, items]) => h('div', null, h('strong', { class: 'small' }, g), h('ul', { class: 'ff-list small' }, ...items.map((t) => h('li', null, t)))));
    return [p1.streams.length ? (list.length ? field('What this file says', h('div', { class: 'stack' }, ...list)) : note('FFmpeg finds no place, date or device in this file — the copy is made all the same.', 'info')) : null,
      info2('A copy without all of it: the picture and the sound are copied as they are (nothing re-encoded), without the file\'s, the tracks\' and the chapters\' metadata, data tracks (GPS, timecode) and a cover picture. The copy is read again afterwards and what is left is said.')];
  }
  /** What is left in the copy "Remove location and metadata" made. */
  async function leftIn(file: { name: string; blob: Blob }) {
    const ext = extOf(file.name).toLowerCase() || 'bin', q = await probeFile(new File([file.blob], `check.${ext}`), `check.${ext}`, false);
    const left = [...personalMeta(q).map(([, t]) => t), ...otherTracks(q), ...(q.chapters ? [`${q.chapters} chapters`] : [])];
    return left.length ? `Still in the copy: ${left.join(' · ')}` : 'Checked: the copy says nothing of where, when or with what it was made — only the file format\'s own entries are left.';
  }
  async function fonts(f: any) {
    if (fontsIn) return;
    try { await f.createDir('/fonts'); } catch { /* exists */ }
    for (const n of FONTS) await f.writeFile(`/fonts/${n}`, new Uint8Array(await (await fetch(new URL(`vendor/fonts/${n}`, document.baseURI))).arrayBuffer()));
    fontsIn = true;
  }
  function run() { runDone = runJob(); return runDone; }
  async function runJob() {
    if (!main || running) return;
    running = true; stopNote = ''; runBtn.hidden = true; stopBtn.hidden = false; outCard.hidden = true; status.textContent = ''; status.classList.remove('err-text');
    const t0 = performance.now(), m = main, my = ++jobSeq, myJob = job; // the outputs are named after the file the job was run on
    const myRecipe = recipe.map((s) => ({ job: s.job, opts: { ...s.opts } }));
    const myBatch = batch.length > 1 ? [...batch] : [];
    const alive = () => { if (my !== jobSeq) throw new Error('stopped'); };
    let ran = false;
    try {
      await probing; await secondReady; alive();
      /** Execute one Built job on a mounted file (handles 2-pass `then`, `next` retries, `writes`, `fonts`, `jpeg`). */
      const runOne = async (primary: File, pr: Probe, j: Job, optsMap: Record<string, any>, useExtra: boolean, tag: string) => {
        const pExt = extOfName(primary.name), pIn = `in1.${pExt}`;
        const c: JobCtx = useExtra ? { ...ctx(), in1: pIn, p: pr, ext: pExt } : { in1: pIn, p: pr, ext: pExt };
        let b: Built = j === 'micsync' ? (buildMicSyncExtract(c, optsMap), buildJob(j, optsMap, c)) : buildJob(j, optsMap, c); // refusals before FFmpeg starts
        if (jobsOnCore >= RECYCLE && !execing) fresh();
        const f = await engine(); alive();
        await mountInputs(f, primary, pIn, useExtra); alive();
        if (j === 'photolapse') {
          try { await f.unmount('/seq'); } catch { /* */ }
          try {
            const old = (await f.listDir('/seq')).filter((x: any) => !x.isDir).map((x: any) => x.name);
            for (const nm of old) await f.deleteFile(`/seq/${nm}`).catch(() => {});
          } catch { try { await f.createDir('/seq'); } catch { /* exists */ } }
          const seqFiles = clips.length ? clips.map((cl) => cl.file) : [primary];
          const sExt = seqExtFor(seqFiles);
          prog.set(null, `Preparing ${seqFiles.length} photos for timelapse…`);
          for (let k = 0; k < seqFiles.length; k++) {
            const sf = seqFiles[k], nm = `/seq/img${String(k + 1).padStart(4, '0')}.${sExt}`;
            const curE = extOfName(sf.name).replace(/^jpeg$/, 'jpg');
            const bytes = curE === sExt ? new Uint8Array(await sf.arrayBuffer()) : new Uint8Array(await (await encodeImg(await loadImg(sf), 'png')).arrayBuffer());
            await f.writeFile(nm, bytes);
          }
          alive();
        }
        const exec = async (bb: Built, what: string, keep: boolean) => {
          if (bb.fonts) { await fonts(f); alive(); }
          if (bb.writes) { try { await f.createDir('/work'); } catch { /* exists */ } for (const [path, text] of bb.writes) await f.writeFile(path, new TextEncoder().encode(text)); alive(); }
          const real = bb.args.map((a) => (/^in\d+\.\w+$/.test(a) ? `/in/${a}` : a));
          logLines = []; collect = keep ? [] : null;
          onProg = (p) => prog.set(p, `${tag}${what}… ${Math.round(p * 100)} %`);
          prog.set(null, `${tag}${what}…`);
          ran = true;
          let code: number;
          execing = true;
          try { code = await f.exec(['-hide_banner', '-y', ...real]); } finally { execing = false; jobsOnCore++; }
          const log = (collect ?? logLines).join('\n'); collect = null;
          alive();
          logBox.textContent = logLines.slice(-60).join('\n');
          if (code) throw new Error(`FFmpeg failed${what === 'Measuring' ? ' while measuring' : ''} (exit ${code}): ${logLines.filter((l) => /error|invalid|no such|failed|unknown|unable/i.test(l)).slice(0, 2).join(' · ') || 'see the log'}`);
          ran = false;
          return log;
        };
        if (j === 'micsync') {
          const ex = buildMicSyncExtract(c, optsMap);
          await exec({ args: ex.refArgs, outputs: ['ref.f32'] }, 'Extracting camera audio', false);
          const refRaw = await f.readFile('ref.f32'); await f.deleteFile('ref.f32');
          await exec({ args: ex.micArgs, outputs: ['mic.f32'] }, 'Extracting microphone audio', false);
          const micRaw = await f.readFile('mic.f32'); await f.deleteFile('mic.f32');
          const toF32 = (u8: Uint8Array) => { const copy = u8.slice(); return new Float32Array(copy.buffer, 0, Math.floor(copy.byteLength / 4)); };
          prog.set(null, `${tag}Matching audio by FFT (WebAssembly)…`);
          const { audio } = await import('../lib/audio-client');
          const { lag, snr } = await audio('xcorrLag', toF32(refRaw), toF32(micRaw), ex.maxLagSamples);
          alive();
          b = buildMicSyncApply(c, optsMap, lag / MICSYNC_SR, snr);
        } else if (b.then) b = b.then(await exec(b, 'Measuring', true));
        const notes: string[] = [];
        let files: Array<{ name: string; blob: Blob }> = [], report = '', what = 'Working';
        for (;;) {
          const log = await exec(b, what, !!(b.report || b.names));
          let names = b.outputs;
          if (b.pattern) names = (await f.listDir('/')).map((n: any) => n.name).filter((n: string) => b.pattern!.test(n)).sort();
          const shown = b.names ? b.names(names, log) : names;
          files = [];
          for (const [i, n] of names.entries()) {
            let data: Uint8Array;
            try { data = await f.readFile(n); await f.deleteFile(n); } catch { continue; }
            let nm = shown[i] ?? n, blob = new Blob([data as BlobPart], { type: mimeOf(nm) });
            if (b.jpeg && nm.endsWith('.png')) { blob = await encodeImg(await loadImg(blob), 'jpeg', 90); nm = asJpegName(nm); }
            files.push({ name: nm.startsWith('out.') ? `${baseName(primary.name)}-out.${extOf(nm)}` : b.pattern ? nm : `${baseName(primary.name)}-${nm}`, blob });
          }
          alive();
          if (b.report) report = b.report(log);
          const nx = b.next ? b.next(files.reduce((sum, x) => sum + x.blob.size, 0)) : null;
          if (nx && typeof nx === 'object') { b = nx; what = 'Too big — making it again, smaller'; continue; }
          if (b.note) notes.push(b.note);
          if (typeof nx === 'string') notes.push(nx);
          break;
        }
        if (!files.length && !report) throw new Error('No output file was produced.');
        if (j === 'meta' && files[0]) notes.push(await leftIn(files[0]));
        return { files, notes, report, zip: b.zip };
      };
      /** Run a multi-step recipe on one file, passing each step's output as the next step's input. */
      const runChain = async (primary: File, pr: Probe, prefix = '') => {
        let curFile = primary, curProbe = pr;
        const notes: string[] = [];
        let lastRes: { files: Array<{ name: string; blob: Blob }>; notes: string[]; report: string; zip?: string } | null = null;
        for (let k = 0; k < myRecipe.length; k++) {
          const st = myRecipe[k];
          const res = await runOne(curFile, curProbe, st.job, st.opts, false, `${prefix}Step ${k + 1}/${myRecipe.length} · `);
          for (const nt of res.notes) notes.push(`Step ${k + 1} (${describeStep(st)}): ${nt}`);
          lastRes = res;
          if (k + 1 < myRecipe.length) {
            const nextOut = res.files[0];
            if (!nextOut) throw new Error(`Step ${k + 1} produced no file for step ${k + 2}.`);
            curFile = new File([nextOut.blob], `step${k + 1}.${extOfName(nextOut.name)}`, { type: nextOut.blob.type });
            curProbe = await probeFile(curFile, curFile.name, false);
            alive();
          }
        }
        const finalFiles = (lastRes?.files || []).map((x) => ({ ...x, name: `${baseName(primary.name)}-recipe.${extOfName(x.name)}` }));
        return { files: finalFiles, notes, report: '', zip: 'recipe' };
      };

      if (myBatch.length > 1) {
        const allFiles: Array<{ name: string; blob: Blob }> = [], allNotes: string[] = [], seen = new Map<string, number>();
        for (let idx = 0; idx < myBatch.length; idx++) {
          const bf = myBatch[idx], tag = `File ${idx + 1}/${myBatch.length} (${bf.name}) · `;
          try {
            const pr = idx === 0 && bf === m ? p1 : await probeFile(bf, `in1.${extOfName(bf.name)}`, false);
            alive();
            const res = myRecipe.length ? await runChain(bf, pr, tag) : await runOne(bf, pr, myJob, o, true, tag);
            for (const fOut of res.files) {
              const count = (seen.get(fOut.name) ?? 0) + 1; seen.set(fOut.name, count);
              const unique = count === 1 ? fOut.name : `${baseName(fOut.name)}-${count}.${extOfName(fOut.name)}`;
              allFiles.push({ name: unique, blob: fOut.blob });
            }
            for (const nt of res.notes) allNotes.push(`${bf.name}: ${nt}`);
          } catch (err) {
            if (stopNote) throw err;
            allNotes.push(`Skipped ${bf.name}: ${errMsg(err)}`);
            if (ran) { fresh(); ran = false; }
          }
        }
        alive();
        if (!allFiles.length) throw new Error(allNotes.join(' · ') || 'No output files were produced.');
        if (!live || m !== main) return;
        status.textContent = '';
        showOutputs(allFiles, performance.now() - t0, 'batch', m, myJob, allNotes, '');
        return;
      }

      const res = myRecipe.length ? await runChain(m, p1) : await runOne(m, p1, myJob, o, true, '');
      alive();
      if (!live || m !== main) return;
      status.textContent = '';
      showOutputs(res.files, performance.now() - t0, res.zip, m, myJob, res.notes, res.report);
    } catch (e) {
      if (!live) return;
      if (stopNote) { status.textContent = stopNote; return; } // stopped on purpose: no error
      if (ran) fresh();
      status.textContent = errMsg(e); status.classList.add('err-text'); toast(errMsg(e), 'err'); logBox.textContent = logLines.slice(-60).join('\n'); (logBox.parentElement as HTMLDetailsElement).open = /FFmpeg failed/.test(errMsg(e));
    } finally { running = false; collect = null; prog.done(); runBtn.hidden = false; stopBtn.hidden = true; }
  }
  /** End the running job (FFmpeg is busy in one long call: the worker is ended; the next job starts a new one). */
  function stopJob(why: string) {
    if (!running) return;
    stopNote = why; jobSeq++; // the job ends at its next step
    if (!execing) return; // FFmpeg is loading or the files are being mounted: the instance stays for what comes next
    try { ff?.terminate(); } catch { /* gone */ }
    ff = null; loading = null; fontsIn = false;
  }
  /** A new FFmpeg after a job FFmpeg ran and failed — not after a refusal, which never reached it (cheap insurance: ffmpeg.wasm runs every exec in one module instance). The page
   *  crashes and the later "function signature mismatch" of Nov 2026 were the core's JPEG encoder overflowing a buffer
   *  at -q:v 2 (memory damaged for the jobs after it) — JPEG now comes from MozJPEG (`jpeg` in src/lib/ffjobs.ts). */
  function fresh() { try { ff?.terminate(); } catch { /* gone */ } ff = null; loading = null; fontsIn = false; }
  const mimeOf = (n: string) => ({ mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', gif: 'image/gif', mp3: 'audio/mpeg', m4a: 'audio/mp4', m4r: 'audio/mp4', m4b: 'audio/mp4', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', mka: 'audio/x-matroska', '3gp': 'video/3gpp', srt: 'application/x-subrip', vtt: 'text/vtt', ass: 'text/x-ssa' } as Record<string, string>)[extOf(n).toLowerCase()] || 'application/octet-stream';
  let urls: string[] = [];
  async function showOutputs(files: Array<{ name: string; blob: Blob }>, ms: number, zip = 'files', m: File = main!, of: Job = job, notes: string[] = [], report = '') {
    urls.forEach(URL.revokeObjectURL); urls = [];
    clear(outs);
    const total = files.reduce((a, f) => a + f.blob.size, 0);
    outs.append(h('div', { class: 'muted small' }, files.length ? `${files.length} file${files.length > 1 ? 's' : ''} · ${fmtBytes(total)} · ${(ms / 1000).toFixed(1)} s` : `${(ms / 1000).toFixed(1)} s`));
    for (const n of notes) outs.append(note(n, /^(Even at|Still in|Skipped )/.test(n) ? 'warn' : 'info'));
    if (report) {
      const isWeb = of === 'webbundle';
      const name = isWeb ? `${baseName(m.name)}-video.html` : `${baseName(m.name)}-analysis.txt`;
      outs.append(h('pre', { class: 'ff-report', tabindex: '0', 'aria-label': isWeb ? 'HTML video snippet' : 'The report' }, report),
        h('div', { class: 'row' }, button(isWeb ? 'Copy HTML snippet' : 'Copy the report', () => copy(report), { icon: 'Copy', small: true, variant: 'secondary' }), button(`Download ${name}`, () => downloadBlob(new Blob([report + '\n'], { type: isWeb ? 'text/html' : 'text/plain' }), name), { icon: 'Download', small: true, variant: 'primary' })));
    }
    if (files.length > 1) {
      outs.append(h('div', { class: 'row' }, button(`Download all as .zip (${files.length})`, async () => { const { zipFiles } = await import('../lib/zip'); downloadBlob(await zipFiles(files), `${baseName(m.name)}-${zip}.zip`); }, { icon: 'Download', variant: 'primary' })));
    }
    for (const f of files.slice(0, 60)) {
      const u = URL.createObjectURL(f.blob); urls.push(u);
      const t = f.blob.type, media = t.startsWith('video/') ? h('video', { src: u, controls: true, class: 'ff-media' }) : t.startsWith('audio/') ? h('audio', { src: u, controls: true }) : t.startsWith('image/') ? h('img', { src: u, class: 'ff-media', alt: f.name }) : null;
      // an extracted sound that is not MP3 can be had as MP3 at once (to-do #22: "Download as MP3" beside the .m4a)
      const asMp3 = of === 'audio' && files.length === 1 && extOf(f.name).toLowerCase() !== 'mp3'
        ? button('Download as MP3', (e: Event) => toMp3(f, e.currentTarget as HTMLButtonElement), { icon: 'Music', small: true, variant: 'secondary', title: 'The sound just extracted, made MP3 at the quality chosen under MP3' }) : null;
      outs.append(h('div', { class: 'ff-out' }, h('div', { class: 'row' }, h('strong', null, f.name), h('span', { class: 'muted small' }, fmtBytes(f.blob.size)),
        button('Download', () => downloadBlob(f.blob, f.name), { icon: 'Download', small: true, variant: files.length > 1 ? 'secondary' : 'primary' }), asMp3), files.length <= 6 ? media : null));
    }
    outCard.hidden = false;
  }

  /** The extracted sound made MP3 by the same FFmpeg — no second run of the job; once made, a second click downloads it. */
  const mp3Made = new WeakMap<Blob, Blob>();
  async function toMp3(f: { name: string; blob: Blob }, btn: HTMLButtonElement) {
    const name = f.name.replace(/\.[^.]+$/, '') + '.mp3', done = mp3Made.get(f.blob);
    if (done) { downloadBlob(done, name); return; }
    if (running) { toast('A job is running — wait for it to end.', 'info'); return; }
    running = true; stopNote = ''; runBtn.hidden = true; stopBtn.hidden = false; btn.disabled = true; status.textContent = ''; status.classList.remove('err-text');
    const my = ++jobSeq, alive = () => { if (my !== jobSeq) throw new Error('stopped'); };
    let ran = false;
    try {
      const fx = await engine(); alive();
      try { await fx.unmount('/mp3in'); } catch { /* not mounted */ }
      try { await fx.createDir('/mp3in'); } catch { /* exists */ }
      const src = `sound.${extOf(f.name).toLowerCase() || 'bin'}`;
      await fx.mount('WORKERFS', { files: [new File([f.blob], src, { type: f.blob.type })] }, '/mp3in'); alive();
      const b = mp3Of(`/mp3in/${src}`, o.mp3q);
      logLines = []; onProg = (p) => prog.set(p, `Making the MP3… ${Math.round(p * 100)} %`); prog.set(null, 'Making the MP3…');
      ran = true;
      let code: number;
      execing = true;
      try { code = await fx.exec(['-hide_banner', '-y', ...b.args]); } finally { execing = false; jobsOnCore++; }
      alive();
      try { await fx.unmount('/mp3in'); } catch { /* */ }
      if (code) throw new Error(`FFmpeg failed (exit ${code}): ${logLines.filter((l) => /error|invalid|failed/i.test(l)).slice(0, 2).join(' · ') || 'see the log'}`);
      const data = await fx.readFile(b.outputs[0]); await fx.deleteFile(b.outputs[0]);
      const mp3 = new Blob([data as BlobPart], { type: 'audio/mpeg' });
      mp3Made.set(f.blob, mp3);
      if (!live) return;
      downloadBlob(mp3, name);
      status.textContent = `${name} · ${fmtBytes(mp3.size)}`;
    } catch (e) {
      if (!live) return;
      if (stopNote) { status.textContent = stopNote; return; }
      if (ran) fresh();
      status.textContent = errMsg(e); status.classList.add('err-text'); toast(errMsg(e), 'err'); logBox.textContent = logLines.slice(-60).join('\n');
    } finally { running = false; prog.done(); runBtn.hidden = false; stopBtn.hidden = true; btn.disabled = false; }
  }

  const info = h('pre', { class: 'ff-info muted small' });
  const inputCard = card('Input', info, secondBox);
  const handoffNote = h('div', { hidden: true });
  const takeMain = (f: File, allFiles: File[] = [f]) => {
    stopJob(`Stopped: a new file was chosen (${f.name}).`); // the running job was of the file before
    handoffNote.hidden = true; inputCard.hidden = false;
    main = f; batch = allFiles.length > 1 ? [...allFiles] : []; second = null; secondText = undefined; p2 = undefined; p1 = EMPTY_PROBE; clips = []; clipSeq = 2; o.obsTracks = ''; secondInfo.textContent = ''; work.hidden = false; picker.classList.add('drop-compact'); info.textContent = f.name; renderBatch(); syncRunLabel(); renderOpts(); probe();
  };
  const picker = filePicker({ accept: 'video/*,audio/*,image/*,.mkv,.flv,.avi,.ts,.m2ts,.wmv,.wma,.opus,.flac', multiple: true, label: 'Choose a video or audio file', hint: 'Any format FFmpeg reads — choose multiple files for batch, audiobook or timelapse', onFiles: (fs) => { if (!fs.length) return; mainCam.stop(); takeMain(fs[0], fs); } });
  // a picture from the webcam as the file to work on (owner, 21 Nov 2026: the camera wherever a picture can be chosen)
  const mainCam = liveCamera({ instead: 'choose a file instead', onSnap: async (_img, file) => takeMain(await file()) });
  const openExplainBtn = button('Explain an FFmpeg command (no file needed)', () => {
    job = 'explain'; jobSel.value = 'explain'; work.hidden = false; inputCard.hidden = !main; renderOpts();
  }, { icon: 'HelpCircle', small: true, variant: 'ghost' });
  // the task list, in groups (a native select: keyboard, type-ahead and screen readers as everywhere)
  const jobSel = h('select', { class: 'input select', 'aria-label': 'Task' }, ...JOB_GROUPS.map(([g, list]) => h('optgroup', { label: g }, ...list.map(([v, l]) => h('option', { value: v }, l)))));
  // YouTube → FFmpeg hand-off: #/ffmpeg?job=<id> or give('ffmpeg', '<id>')
  const wantedJob = new URLSearchParams(location.hash.split('?')[1] || '').get('job') || take<string>('ffmpeg') || '';
  if (JOBS.some(([id]) => id === wantedJob)) {
    job = wantedJob as Job;
    clear(handoffNote).append(note(`Task pre-selected: “${JOB_TITLE[job]}” — choose your file above to start.`, 'info'));
    handoffNote.hidden = job === 'explain';
  }
  jobSel.value = job;
  jobSel.addEventListener('change', () => { job = jobSel.value as Job; renderOpts(); });
  const runBtn = button('Run FFmpeg', () => run(), { icon: 'Play', variant: 'primary' });
  const stopBtn = button('Stop', () => { stopJob('Stopped.'); toast('Stopped', 'info'); }, { icon: 'Square', variant: 'danger' }); stopBtn.hidden = true;
  const editRaw = button('Edit as arguments', () => {
    try {
      const b = build();
      if (b.then) { toast('This task runs two commands — the first measures what the second needs — so it cannot be edited as one.', 'info'); return; }
      job = 'raw'; o.raw = b.args.join(' '); jobSel.value = 'raw'; renderOpts();
    } catch (e) { toast(errMsg(e), 'err'); }
  }, { icon: 'Terminal', small: true, variant: 'ghost' });
  const dlSh = button('Script for Linux / macOS (.sh)', () => {
    if (!main) return;
    try {
      const { cmds, title, stem, cleanup } = buildNativePlan();
      downloadBlob(new Blob([ffShScript(cmds, title, cleanup)], { type: 'text/x-shellscript' }), `${stem}.sh`);
    } catch (e) { toast(errMsg(e), 'err'); }
  }, { icon: 'Download', small: true, variant: 'secondary' });
  const dlBat = button('Script for Windows (.bat)', () => {
    if (!main) return;
    try {
      const { cmds, title, stem, cleanup } = buildNativePlan();
      downloadBlob(new Blob([ffBatScript(cmds, title, cleanup)], { type: 'text/plain' }), `${stem}.bat`);
    } catch (e) { toast(errMsg(e), 'err'); }
  }, { icon: 'Download', small: true, variant: 'secondary' });
  const addRecipeBtn = button('Add step to recipe', () => {
    const why = canChain(job, o);
    if (why) { toast(why, 'info'); return; }
    recipe.push({ job, opts: { ...o } });
    recipeDetails.open = true; renderRecipe(); syncRunLabel(); update();
    toast(`Added step ${recipe.length}: ${describeStep(recipe[recipe.length - 1])}`, 'ok');
  }, { icon: 'Plus', small: true, variant: 'secondary' });
  const cmdField = field('Command (copy it to run FFmpeg on your computer)', cmd);
  const cmdActions = h('div', { class: 'ff-cmd-actions' }, editRaw, dlSh, dlBat, addRecipeBtn);
  work.append(
    inputCard,
    card('What to do', stack(field('Task', jobSel), joinBox, opts, cmdField, cmdActions)),
    batchBox, recipeDetails, prog, status, outCard,
    h('details', { class: 'rec-opts' }, h('summary', null, 'FFmpeg log'), logBox));
  root.append(card(null, stack(picker, mainCam.el, handoffNote, h('div', { class: 'row' }, openExplainBtn))), work, actions(runBtn, stopBtn),
    note('FFmpeg 5.1 runs here as WebAssembly on one CPU core: re-encoding is ~10–20× slower than native FFmpeg. Fast tasks (trim without re-encoding, extract audio, remove audio) take seconds.', 'info'));
  if (job === 'explain') { work.hidden = false; inputCard.hidden = true; renderOpts(); }
  return () => { live = false; stopNote = 'left'; urls.forEach(URL.revokeObjectURL); previewUrls.forEach(URL.revokeObjectURL); };
};
