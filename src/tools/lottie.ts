// Lottie Viewer & Converter (potentials #57 — Media, PC + mobile).
// Plays .json Lottie & .lottie (dotLottie) animations locally via official ThorVG WebAssembly (@lottiefiles/dotlottie-web,
// self-hosted dotlottie-player.wasm, zero CDN), inspects layers/frames/palette, live-recolors vector fills/strokes,
// converts .json ⇄ .lottie, exports PNG snapshots, PNG frame-sequence ZIPs, and gifski-quality animated GIFs.
import type { DotLottie } from '@lottiefiles/dotlottie-web';
import { zipSync } from 'fflate';
import {
  h, card, stack, grid2, field, row, segmented, select, button, filePicker, progress,
  downloadBlob, toast, fmtBytes, errMsg,
  type Mount,
} from '../ui';
import { trackWorker } from '../lifecycle';
import {
  LOTTIE_SAMPLES, parseLottieInput, inspectLottie, remapLottieColors, packDotLottie, minifyLottieJson,
  type ParsedLottie, type LottieInfo,
} from '../lib/lottie';
import './lottie.css';

type PlayMode = 'forward' | 'reverse' | 'bounce';
type Backdrop = 'checker' | 'light' | 'dark' | 'custom';

const stemOf = (name: string) => name.replace(/\.[^.]+$/, '') || 'animation';

export const mount: Mount = (root) => {
  let player: DotLottie | null = null;
  let parsed: ParsedLottie | null = null;
  let activeAnimIdx = 0;
  let baseJson: Record<string, any> | null = null;
  let activeJson: Record<string, any> | null = null;
  let info: LottieInfo | null = null;
  let colorMap: Record<string, string> = {};

  let isPlaying = true;
  let playSpeed = 1;
  let playMode: PlayMode = 'forward';
  let backdrop: Backdrop = 'checker';
  let customBg = '#e0f2fe';
  let gifFps = 20;
  let gifWidth = 360;
  let gifQuality = 85;
  let gifWorker: Worker | null = null;

  const live = h('div', { class: 'lt-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  const picker = filePicker({
    accept: '.json,.lottie,application/json,application/zip',
    label: 'Choose a Lottie (.json or .lottie) file',
    hint: 'Plays locally in ThorVG WebAssembly — convert .json ⇄ .lottie, recolor, or export PNG / GIF',
    onFiles: (files) => files[0] && loadUploadedFile(files[0]),
  });

  const sampleBar = h('div', { class: 'lt-samples', role: 'group', 'aria-label': 'Sample animations' },
    h('span', { class: 'muted small lt-samples-lbl' }, 'Try a sample:'),
    ...LOTTIE_SAMPLES.map((s) =>
      button(s.name, () => void loadSample(s.id), { small: true, variant: 'ghost' }),
    ),
  );

  // ---- Stage & Player Controls
  const canvasEl = h('canvas', { class: 'lt-canvas', width: '360', height: '360' }) as HTMLCanvasElement;
  const stageBox = h('div', { class: 'lt-stage is-checker' }, canvasEl);

  const animSel = h('select', { class: 'input', 'aria-label': 'Animation in bundle' }) as HTMLSelectElement;
  animSel.addEventListener('change', () => {
    activeAnimIdx = Math.max(0, animSel.selectedIndex);
    colorMap = {};
    void mountActiveAnimation();
  });
  const animSelWrap = field('Animation', animSel);
  animSelWrap.hidden = true;

  const playPauseBtn = button('Pause', () => {
    if (!player) return;
    if (isPlaying) {
      player.pause();
      isPlaying = false;
      playPauseBtn.setLabel('Play');
    } else {
      player.play();
      isPlaying = true;
      playPauseBtn.setLabel('Pause');
    }
  }, { variant: 'primary', icon: 'Play', small: true });

  const prevFrameBtn = button('−1 frame', () => stepFrame(-1), { small: true });
  const nextFrameBtn = button('+1 frame', () => stepFrame(1), { small: true });

  const frameLabel = h('span', { class: 'mono small lt-frame-lbl' }, 'Frame 0 / 0');
  const scrubber = h('input', {
    type: 'range',
    class: 'range',
    min: '0',
    max: '60',
    step: '1',
    value: '0',
    'aria-label': 'Animation frame',
  }) as HTMLInputElement;
  scrubber.addEventListener('input', () => {
    if (!player) return;
    const f = Number(scrubber.value);
    player.pause();
    isPlaying = false;
    playPauseBtn.setLabel('Play');
    player.setFrame(f);
    updateFrameReadout(f);
  });

  const speedSel = select<string>(
    [['0.25', '0.25×'], ['0.5', '0.5×'], ['1', '1× (normal)'], ['1.5', '1.5×'], ['2', '2×']],
    '1',
    (v) => {
      playSpeed = Number(v);
      player?.setSpeed(playSpeed);
    },
    'Playback speed',
  );
  const modeSeg = segmented<PlayMode>(
    [['forward', 'Forward'], ['reverse', 'Reverse'], ['bounce', 'Bounce']],
    'forward',
    (v) => {
      playMode = v;
      player?.setMode(v);
    },
  );
  const bgSeg = segmented<Backdrop>(
    [['checker', 'Transparent'], ['light', 'Light'], ['dark', 'Dark'], ['custom', 'Custom']],
    'checker',
    (v) => {
      backdrop = v;
      customBgInput.hidden = v !== 'custom';
      syncBackdrop();
    },
  );
  const customBgInput = h('input', {
    type: 'color',
    class: 'lt-color-pick',
    value: customBg,
    'aria-label': 'Custom background color',
    oninput: () => { customBg = customBgInput.value; syncBackdrop(); },
  }) as HTMLInputElement;
  customBgInput.hidden = true;

  const playerCard = card('Player & Frame Scrubber', stack(
    animSelWrap,
    stageBox,
    h('div', { class: 'lt-scrub-row' }, scrubber, frameLabel),
    h('div', { class: 'lt-ctrl-row' }, playPauseBtn, prevFrameBtn, nextFrameBtn),
    grid2(field('Speed', speedSel), field('Playback mode', modeSeg)),
    h('div', { class: 'lt-bg-row' }, field('Backdrop', bgSeg), customBgInput),
  ));

  // ---- Inspector & Color Palette Card
  const metaBadges = h('div', { class: 'lt-badges' });
  const layerSummary = h('div', { class: 'muted small' });
  const paletteWrap = h('div', { class: 'lt-palette' });
  const resetColorsBtn = button('Reset colors', () => {
    colorMap = {};
    void mountActiveAnimation();
    toast('Colors restored', 'ok');
  }, { variant: 'ghost', small: true, icon: 'RotateCcw' });
  resetColorsBtn.hidden = true;

  const inspectCard = card('Inspector & Live Recolor', stack(
    metaBadges,
    layerSummary,
    h('div', { class: 'lt-pal-head' }, h('span', { class: 'small muted' }, 'Detected vector colors (click any swatch to recolor live):'), resetColorsBtn),
    paletteWrap,
  ));

  // ---- Export & Convert Card
  const gifFpsSel = select<string>([['12', '12 fps'], ['15', '15 fps'], ['20', '20 fps'], ['30', '30 fps']], '20', (v) => { gifFps = +v; }, 'GIF frame rate');
  const gifWSeL = select<string>([['240', '240 px'], ['360', '360 px'], ['480', '480 px'], ['640', '640 px']], '360', (v) => { gifWidth = +v; }, 'GIF width');
  const exportProg = progress();

  const btnPng = button('Current frame (.png)', () => void exportCurrentPng(), { icon: 'Image', small: true });
  const btnGif = button('Animated GIF (gifski)', () => void exportGif(), { variant: 'primary', icon: 'Film', small: true });
  const btnFramesZip = button('Frames (.zip)', () => void exportFramesZip(), { icon: 'FolderArchive', small: true });
  const btnDotLottie = button('Save as .lottie', () => exportDotLottie(), { icon: 'Download', small: true });
  const btnJson = button('Save as .json', () => exportJson(), { icon: 'FileCode', small: true });

  const exportCard = card('Convert & Export', stack(
    grid2(field('GIF frame rate', gifFpsSel), field('GIF width', gifWSeL)),
    exportProg,
    row(btnGif, btnPng, btnFramesZip),
    row(btnDotLottie, btnJson),
  ));

  const workspace = stack(playerCard, inspectCard, exportCard);
  workspace.hidden = true;

  function destroyPlayer() {
    if (player) {
      try { player.destroy(); } catch { /* already destroyed */ }
      player = null;
    }
  }

  function currentBgHex(): string | null {
    if (backdrop === 'light') return '#ffffff';
    if (backdrop === 'dark') return '#0f172a';
    if (backdrop === 'custom') return customBg;
    return null;
  }

  function syncBackdrop() {
    stageBox.classList.toggle('is-checker', backdrop === 'checker');
    const hex = currentBgHex();
    stageBox.style.background = hex || '';
    if (player) player.setBackgroundColor(hex || '#00000000');
  }

  function updateFrameReadout(f: number) {
    const total = Math.max(1, info?.totalFrames || Math.round(player?.totalFrames || 1));
    const fps = info?.fps || 30;
    const clamped = Math.max(0, Math.min(total - 1, Math.round(f)));
    scrubber.value = String(clamped);
    frameLabel.textContent = `Frame ${clamped + 1} / ${total} · ${(clamped / fps).toFixed(2)} s`;
  }

  function stepFrame(delta: number) {
    if (!player) return;
    const total = Math.max(1, Math.round(player.totalFrames || info?.totalFrames || 1));
    const next = (Math.round(player.currentFrame) + delta + total) % total;
    player.pause();
    isPlaying = false;
    playPauseBtn.setLabel('Play');
    player.setFrame(next);
    updateFrameReadout(next);
  }

  function renderPalette() {
    if (!info) return;
    resetColorsBtn.hidden = Object.keys(colorMap).length === 0;
    if (!info.colors.length) {
      paletteWrap.replaceChildren(h('span', { class: 'muted small' }, 'No static solid vector colors detected (gradients/images or animated colors).'));
      return;
    }
    paletteWrap.replaceChildren(...info.colors.slice(0, 24).map((entry) => {
      const cur = colorMap[entry.hex] || entry.hex;
      const inp = h('input', {
        type: 'color',
        class: 'lt-swatch-input',
        value: cur,
        'aria-label': `Replace color ${entry.hex}`,
      }) as HTMLInputElement;
      inp.addEventListener('change', () => {
        if (inp.value.toLowerCase() === entry.hex) delete colorMap[entry.hex];
        else colorMap[entry.hex] = inp.value.toLowerCase();
        void mountActiveAnimation();
      });
      return h('label', { class: 'lt-swatch' },
        inp,
        h('span', { class: 'mono small' }, cur.toUpperCase()),
        h('span', { class: 'muted small' }, `×${entry.count}`),
      );
    }));
  }

  async function mountActiveAnimation() {
    if (!parsed) return;
    const item = parsed.animations[activeAnimIdx] || parsed.animations[0];
    baseJson = item.json;
    activeJson = Object.keys(colorMap).length ? remapLottieColors(baseJson, colorMap) : baseJson;
    info = inspectLottie(baseJson, item.id);

    // Resize canvas cleanly while maintaining aspect ratio (max 480px preview)
    const scale = Math.min(1, 440 / Math.max(info.width, info.height));
    const cw = Math.max(120, Math.round(info.width * scale));
    const ch = Math.max(120, Math.round(info.height * scale));
    canvasEl.width = cw;
    canvasEl.height = ch;

    scrubber.min = '0';
    scrubber.max = String(Math.max(1, info.totalFrames - 1));
    scrubber.value = '0';

    const DotLottieCtor = await import('../wasm/dotlottie').then((m) => m.getDotLottieClass());
    destroyPlayer();

    await new Promise<void>((resolve, reject) => {
      const p = new DotLottieCtor({
        canvas: canvasEl,
        data: JSON.stringify(activeJson),
        autoplay: true,
        loop: true,
        speed: playSpeed,
        mode: playMode,
        backgroundColor: currentBgHex() || '#00000000',
        renderConfig: { autoResize: false, devicePixelRatio: 1 },
      });
      player = p;
      const onLoad = () => {
        p.removeEventListener('load', onLoad);
        p.removeEventListener('loadError', onErr);
        isPlaying = true;
        playPauseBtn.setLabel('Pause');
        scrubber.max = String(Math.max(1, Math.round(p.totalFrames || info!.totalFrames) - 1));
        updateFrameReadout(0);
        resolve();
      };
      const onErr = (ev: any) => {
        p.removeEventListener('load', onLoad);
        p.removeEventListener('loadError', onErr);
        reject(new Error(ev?.error?.message || 'ThorVG could not render this Lottie animation.'));
      };
      p.addEventListener('load', onLoad);
      p.addEventListener('loadError', onErr);
      p.addEventListener('frame', (ev: any) => {
        if (typeof ev?.currentFrame === 'number') updateFrameReadout(ev.currentFrame);
      });
    });

    const jsonSize = minifyLottieJson(activeJson).length;
    metaBadges.replaceChildren(
      h('span', { class: 'lt-badge lt-badge-ok' }, info.name),
      h('span', { class: 'lt-badge' }, `${info.width} × ${info.height} px`),
      h('span', { class: 'lt-badge' }, `${info.fps} fps · ${info.totalFrames} frames · ${info.durationSec.toFixed(2)} s`),
      h('span', { class: 'lt-badge' }, `JSON ${fmtBytes(jsonSize)}`),
      h('span', { class: 'lt-badge' }, `Lottie v${info.version}`),
      ...(info.hasExpressions ? [h('span', { class: 'lt-badge' }, 'Has expressions')] : []),
    );
    const parts = Object.entries(info.layerBreakdown).map(([k, n]) => `${n} ${k}`);
    layerSummary.textContent = `${info.layerCount} layers (${parts.join(', ') || 'none'})${info.assetCount ? ` · ${info.assetCount} embedded assets` : ''}`;
    renderPalette();
    syncBackdrop();
    workspace.hidden = false;
  }

  async function loadParsed(res: ParsedLottie) {
    parsed = res;
    activeAnimIdx = 0;
    colorMap = {};
    animSel.replaceChildren(...res.animations.map((a) => h('option', { value: a.id }, a.id)));
    animSelWrap.hidden = res.animations.length <= 1;
    await mountActiveAnimation();
    picker.classList.add('drop-compact');
    const strong = picker.querySelector('strong');
    if (strong) strong.textContent = 'Open another Lottie file';
    announce(`Loaded ${res.animations[0].id} (${info?.width} by ${info?.height}, ${info?.totalFrames} frames).`);
  }

  async function loadUploadedFile(file: File) {
    announce(`Opening ${file.name}…`);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const res = parseLottieInput(bytes, file.name);
      await loadParsed(res);
      toast(`Opened ${file.name}`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    }
  }

  async function loadSample(sampleId: string) {
    const s = LOTTIE_SAMPLES.find((x) => x.id === sampleId);
    if (!s) return;
    announce(`Loading sample ${s.name}…`);
    try {
      const raw = new TextEncoder().encode(JSON.stringify(s.json));
      await loadParsed({ format: 'json', filename: `${s.id}.json`, animations: [{ id: s.id, json: s.json }], rawBytes: raw });
      toast(`Loaded sample: ${s.name}`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    }
  }

  // ---- Export helpers
  async function exportCurrentPng() {
    if (!player || !info) return;
    const bg = currentBgHex();
    let srcCanvas: HTMLCanvasElement = canvasEl;
    if (bg) {
      const comp = document.createElement('canvas');
      comp.width = canvasEl.width;
      comp.height = canvasEl.height;
      const c2 = comp.getContext('2d')!;
      c2.fillStyle = bg;
      c2.fillRect(0, 0, comp.width, comp.height);
      c2.drawImage(canvasEl, 0, 0);
      srcCanvas = comp;
    }
    const blob = await new Promise<Blob | null>((res) => srcCanvas.toBlob(res, 'image/png'));
    if (!blob) { toast('Could not capture PNG frame', 'err'); return; }
    const f = Math.round(player.currentFrame);
    const name = `${stemOf(parsed?.filename || 'lottie')}-f${f}.png`;
    downloadBlob(blob, name);
    toast(`Saved ${name}`, 'ok');
  }

  function exportDotLottie() {
    if (!activeJson) return;
    const id = parsed?.animations[activeAnimIdx]?.id || 'animation';
    const bytes = packDotLottie(activeJson, id);
    const name = `${stemOf(parsed?.filename || id)}.lottie`;
    downloadBlob(new Blob([bytes as BlobPart], { type: 'application/zip' }), name);
    toast(`Saved ${name} (${fmtBytes(bytes.length)})`, 'ok');
  }

  function exportJson() {
    if (!activeJson) return;
    const bytes = minifyLottieJson(activeJson);
    const name = `${stemOf(parsed?.filename || 'animation')}.json`;
    downloadBlob(new Blob([bytes as BlobPart], { type: 'application/json' }), name);
    toast(`Saved ${name} (${fmtBytes(bytes.length)})`, 'ok');
  }

  async function renderOffscreenFrames(targetW: number, fps: number, onStep: (i: number, n: number) => void) {
    if (!activeJson || !info) throw new Error('No animation loaded.');
    const targetH = Math.max(16, Math.round((targetW * info.height) / info.width));
    const totalDur = Math.max(0.1, info.durationSec);
    const count = Math.max(2, Math.min(180, Math.round(totalDur * fps)));
    const cs = Math.max(2, Math.round(100 / fps));

    const off = document.createElement('canvas');
    off.width = targetW;
    off.height = targetH;
    const ctx2d = off.getContext('2d', { willReadFrequently: true })!;
    const DotLottieCtor = await import('../wasm/dotlottie').then((m) => m.getDotLottieClass());

    const tmp = await new Promise<DotLottie>((resolve, reject) => {
      const inst = new DotLottieCtor({
        canvas: off,
        data: JSON.stringify(activeJson),
        autoplay: false,
        loop: false,
        backgroundColor: currentBgHex() || '#00000000',
        renderConfig: { autoResize: false, devicePixelRatio: 1 },
      });
      inst.addEventListener('load', () => resolve(inst));
      inst.addEventListener('loadError', () => reject(new Error('Failed to initialize export renderer.')));
    });

    const frames: Uint8ClampedArray[] = [];
    const maxF = Math.max(1, (tmp.totalFrames || info.totalFrames) - 1);
    const bg = currentBgHex();
    const comp = bg ? document.createElement('canvas') : null;
    if (comp) { comp.width = targetW; comp.height = targetH; }
    const compCtx = comp?.getContext('2d', { willReadFrequently: true }) || null;
    try {
      for (let i = 0; i < count; i++) {
        const f = count > 1 ? (i / (count - 1)) * maxF : 0;
        tmp.setFrame(f);
        if (bg && comp && compCtx) {
          compCtx.fillStyle = bg;
          compCtx.fillRect(0, 0, targetW, targetH);
          compCtx.drawImage(off, 0, 0);
          frames.push(new Uint8ClampedArray(compCtx.getImageData(0, 0, targetW, targetH).data));
        } else {
          frames.push(new Uint8ClampedArray(ctx2d.getImageData(0, 0, targetW, targetH).data));
        }
        onStep(i + 1, count);
      }
    } finally {
      try { tmp.destroy(); } catch { /* ok */ }
    }
    return { w: targetW, h: targetH, cs, frames };
  }

  async function exportGif() {
    if (!activeJson || !info) return;
    btnGif.disabled = true;
    try {
      exportProg.set(0, 'Rendering Lottie frames…');
      const { w, h: hh, cs, frames } = await renderOffscreenFrames(gifWidth, gifFps, (i, n) => {
        exportProg.set((i / n) * 0.65, `Rendering frame ${i}/${n}…`);
      });

      exportProg.set(0.7, `Encoding ${frames.length}-frame GIF with gifski…`);
      if (!gifWorker) {
        gifWorker = trackWorker(new Worker(new URL('../workers/gif.worker.ts', import.meta.url), { type: 'module' }), 'lottie-gif-worker', () => { gifWorker = null; });
      }
      const wk = gifWorker;
      const call = (msg: any, transfer: Transferable[] = []) => new Promise<any>((res, rej) => {
        const id = Math.random();
        const onMsg = (ev: MessageEvent) => {
          if (ev.data.id !== id) return;
          wk.removeEventListener('message', onMsg);
          ev.data.error ? rej(new Error(ev.data.error)) : res(ev.data.result);
        };
        wk.addEventListener('message', onMsg);
        wk.postMessage({ ...msg, id }, transfer);
      });

      await call({ op: 'begin', w, h: hh });
      const seq: Array<{ key: number; cs: number }> = [];
      for (let i = 0; i < frames.length; i++) {
        const ab = frames[i].buffer.slice(0);
        wk.postMessage({ op: 'picture', key: i, rgba: ab }, [ab]);
        seq.push({ key: i, cs });
      }
      const { gif } = await call({ op: 'encode', frames: seq, quality: gifQuality });
      const outName = `${stemOf(parsed?.filename || 'lottie')}.gif`;
      downloadBlob(new Blob([gif], { type: 'image/gif' }), outName);
      toast(`Saved ${outName} (${fmtBytes(gif.byteLength)})`, 'ok');
      announce(`Exported animated GIF ${outName}.`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    } finally {
      exportProg.done();
      btnGif.disabled = false;
    }
  }

  async function exportFramesZip() {
    if (!activeJson || !info) return;
    btnFramesZip.disabled = true;
    try {
      exportProg.set(0, 'Rendering PNG frames…');
      const { w, h: hh, frames } = await renderOffscreenFrames(gifWidth, Math.min(15, gifFps), (i, n) => {
        exportProg.set((i / n) * 0.6, `Rendering frame ${i}/${n}…`);
      });
      const c = document.createElement('canvas');
      c.width = w;
      c.height = hh;
      const ctx2d = c.getContext('2d')!;
      const files: Record<string, Uint8Array> = {};
      for (let i = 0; i < frames.length; i++) {
        ctx2d.putImageData(new ImageData(new Uint8ClampedArray(frames[i]), w, hh), 0, 0);
        const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
        if (blob) {
          files[`frame-${String(i + 1).padStart(3, '0')}.png`] = new Uint8Array(await blob.arrayBuffer());
        }
        exportProg.set(0.6 + ((i + 1) / frames.length) * 0.35, `Packing frame ${i + 1}/${frames.length}…`);
      }
      const zip = zipSync(files, { level: 1 });
      const outName = `${stemOf(parsed?.filename || 'lottie')}-frames.zip`;
      downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), outName);
      toast(`Saved ${outName} (${frames.length} PNG frames)`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      exportProg.done();
      btnFramesZip.disabled = false;
    }
  }

  root.replaceChildren(
    card(null, stack(picker, sampleBar, live)),
    workspace,
  );

  return () => {
    destroyPlayer();
  };
};
