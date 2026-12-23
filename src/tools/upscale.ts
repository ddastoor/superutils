// Photo Upscaler (potentials #2 — Images, PC + mobile).
// 2× and 4× AI super-resolution powered by Real-ESRGAN general-x4v3 (4.87 MB ONNX, BSD-3-Clause)
// running locally in a lazy Web Worker on ONNX Runtime Web WebAssembly with seamless overlapping tiles,
// alpha preservation, interactive Before/After split comparison, and OxiPNG/MozJPEG/WebP export.
import {
  h, card, stack, grid2, field, row, segmented, select, button, progress,
  downloadBlob, toast, fmtBytes, errMsg,
  type Mount,
} from '../ui';
import { imagePicker } from '../lib/imgtools';
import {
  planSafeInputSize, makeSampleLowResPhoto,
  type UpscaleFactor,
} from '../lib/upscale';
import type { UpscaleResult } from '../lib/upscale-client';
import './upscale.css';

type ViewMode = 'split' | 'after' | 'before';
type ExportFmt = 'png' | 'jpeg' | 'webp';

const stemOf = (name: string) => name.replace(/\.[^.]+$/, '') || 'photo';

export const mount: Mount = (root) => {
  let srcName = '';
  let srcRgba: Uint8ClampedArray | null = null;
  let srcW = 0;
  let srcH = 0;
  let origCanvas: HTMLCanvasElement | null = null;
  let outCanvas: HTMLCanvasElement | null = null;
  let lastResult: UpscaleResult | null = null;

  let scale: UpscaleFactor = 4;
  let tileSize = 128;
  let strength = 100;
  let viewMode: ViewMode = 'split';
  let splitPct = 50;
  let exportFmt: ExportFmt = 'png';
  let exportQuality = 92;
  let busy = false;
  let unmounted = false;

  const live = h('div', { class: 'up-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  const picker = imagePicker({
    accept: 'image/*,.heic,.heif',
    label: 'Choose a photo to upscale',
    hint: '2× / 4× Real-ESRGAN v3 AI super-resolution locally via ONNX Runtime Web — photos never leave your device',
    onFiles: (files) => files[0] && void loadPhotoFile(files[0]),
  });

  const sampleBar = h('div', { class: 'up-samples', role: 'group', 'aria-label': 'Sample low-res photo' },
    h('span', { class: 'muted small up-samples-lbl' }, 'Try a sample:'),
    button('Low-res Skyline (96 × 72)', () => loadSamplePhoto(), { small: true, variant: 'ghost' }),
  );

  // ---- Controls Card
  const scaleSeg = segmented<'2' | '4'>(
    [['2', '2× Sharp'], ['4', '4× Maximum Detail']],
    '4',
    (v) => {
      scale = Number(v) as UpscaleFactor;
      updatePlanNote();
    },
  );
  const tileSel = select<string>(
    [['96', '96 px (Low-RAM phone)'], ['128', '128 px (Balanced)'], ['192', '192 px (Fast PC)']],
    '128',
    (v) => { tileSize = Number(v); },
    'Processing tile size',
  );

  const strVal = h('span', { class: 'mono small up-val' }, `${strength}%`);
  const strRange = h('input', {
    type: 'range',
    class: 'range',
    min: '50',
    max: '100',
    step: '5',
    value: String(strength),
    'aria-label': 'AI detail strength',
  }) as HTMLInputElement;
  strRange.addEventListener('input', () => {
    strength = Number(strRange.value);
    strVal.textContent = `${strength}%`;
  });

  const planNote = h('div', { class: 'muted small' }, '');
  const prog = progress();

  const btnUpscale = button('Upscale photo (Real-ESRGAN AI)', () => void startUpscale(), { variant: 'primary', icon: 'Sparkles' });
  const btnCancel = button('Cancel', () => void doCancel(), { variant: 'ghost', small: true });
  btnCancel.hidden = true;

  const ctrlCard = card('AI Upscale Settings', stack(
    grid2(field('Upscale factor', scaleSeg), field('Tile size', tileSel)),
    h('div', { class: 'up-slider' },
      h('div', { class: 'up-slider-head' }, h('span', { class: 'small' }, 'AI detail strength (blend with original)'), strVal),
      strRange,
    ),
    planNote,
    prog,
    row(btnUpscale, btnCancel),
  ));

  // ---- Before / After Comparison & Export Card
  const compCanvas = h('canvas', {
    class: 'up-canvas',
    width: '384',
    height: '288',
    role: 'img',
    'aria-label': 'Before and after AI upscale comparison',
  }) as HTMLCanvasElement;

  const viewSeg = segmented<ViewMode>(
    [['split', 'Split compare'], ['after', 'Upscaled'], ['before', 'Original']],
    'split',
    (v) => {
      viewMode = v;
      splitWrap.hidden = v !== 'split';
      drawComparison();
    },
  );

  const splitVal = h('span', { class: 'mono small up-val' }, `${splitPct}%`);
  const splitRange = h('input', {
    type: 'range',
    class: 'range',
    min: '0',
    max: '100',
    step: '1',
    value: String(splitPct),
    'aria-label': 'Before and after split position',
  }) as HTMLInputElement;
  splitRange.addEventListener('input', () => {
    splitPct = Number(splitRange.value);
    splitVal.textContent = `${splitPct}%`;
    drawComparison();
  });
  const splitWrap = h('div', { class: 'up-slider' },
    h('div', { class: 'up-slider-head' }, h('span', { class: 'small' }, 'Split slider (Left: Original · Right: AI Upscaled)'), splitVal),
    splitRange,
  );

  // Pointer drag on canvas adjusts split position directly
  let dragging = false;
  const updateSplitFromClientX = (clientX: number) => {
    if (viewMode !== 'split') return;
    const r = compCanvas.getBoundingClientRect();
    if (r.width <= 0) return;
    const pct = Math.max(0, Math.min(100, Math.round(((clientX - r.left) / r.width) * 100)));
    splitPct = pct;
    splitRange.value = String(pct);
    splitVal.textContent = `${pct}%`;
    drawComparison();
  };
  compCanvas.addEventListener('pointerdown', (e) => { dragging = true; compCanvas.setPointerCapture(e.pointerId); updateSplitFromClientX(e.clientX); });
  compCanvas.addEventListener('pointermove', (e) => { if (dragging) updateSplitFromClientX(e.clientX); });
  compCanvas.addEventListener('pointerup', () => { dragging = false; });

  const resultBadges = h('div', { class: 'up-badges' });

  const fmtSeg = segmented<ExportFmt>(
    [['png', 'PNG (lossless)'], ['jpeg', 'JPEG (MozJPEG)'], ['webp', 'WebP']],
    'png',
    (v) => {
      exportFmt = v;
      qualWrap.hidden = v === 'png';
    },
  );
  const qualVal = h('span', { class: 'mono small up-val' }, `${exportQuality}%`);
  const qualRange = h('input', {
    type: 'range',
    class: 'range',
    min: '70',
    max: '100',
    step: '1',
    value: String(exportQuality),
    'aria-label': 'Export quality',
  }) as HTMLInputElement;
  qualRange.addEventListener('input', () => {
    exportQuality = Number(qualRange.value);
    qualVal.textContent = `${exportQuality}%`;
  });
  const qualWrap = h('div', { class: 'up-slider' },
    h('div', { class: 'up-slider-head' }, h('span', { class: 'small' }, 'Quality'), qualVal),
    qualRange,
  );
  qualWrap.hidden = true;

  const btnDownload = button('Download upscaled photo', () => void downloadResult(), { variant: 'primary', icon: 'Download' });
  const exportProg = progress();

  const resultCard = card('Result & Before / After Comparison', stack(
    resultBadges,
    h('div', { class: 'up-stage' }, compCanvas),
    viewSeg,
    splitWrap,
    field('Save format', fmtSeg),
    qualWrap,
    exportProg,
    row(btnDownload),
  ));
  resultCard.hidden = true;

  const workspace = stack(ctrlCard, resultCard);
  workspace.hidden = true;

  function makeOffCanvas(rgba: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
    return c;
  }

  function updatePlanNote() {
    if (!srcW || !srcH) { planNote.textContent = ''; return; }
    const plan = planSafeInputSize(srcW, srcH, scale);
    if (plan.downscaledInput) {
      planNote.textContent = `Input ${srcW} × ${srcH} px will be safely fitted to ${plan.inW} × ${plan.inH} px first → ${plan.outW} × ${plan.outH} px output (20 MP browser memory cap).`;
    } else {
      planNote.textContent = `Source: ${srcW} × ${srcH} px → Output: ${plan.outW} × ${plan.outH} px (${scale * scale}× pixel count).`;
    }
  }

  function drawComparison() {
    if (!origCanvas || !outCanvas) return;
    const W = outCanvas.width;
    const H = outCanvas.height;
    // Cap preview display canvas at 1400px longest side for snappy slider dragging (downloads always use full resolution)
    const s = Math.min(1, 1400 / Math.max(W, H));
    const dw = Math.max(1, Math.round(W * s));
    const dh = Math.max(1, Math.round(H * s));
    compCanvas.width = dw;
    compCanvas.height = dh;
    const g = compCanvas.getContext('2d')!;
    g.clearRect(0, 0, dw, dh);

    if (viewMode === 'before') {
      g.imageSmoothingEnabled = true;
      g.drawImage(origCanvas, 0, 0, dw, dh);
      return;
    }
    if (viewMode === 'after') {
      g.drawImage(outCanvas, 0, 0, dw, dh);
      return;
    }

    // Split comparison: Left = Original, Right = AI Upscaled
    const splitX = Math.round((splitPct / 100) * dw);
    g.drawImage(outCanvas, 0, 0, dw, dh);
    if (splitX > 0) {
      g.save();
      g.beginPath();
      g.rect(0, 0, splitX, dh);
      g.clip();
      g.imageSmoothingEnabled = true;
      g.drawImage(origCanvas, 0, 0, dw, dh);
      g.restore();
    }
    // Crisp divider line
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.fillRect(Math.max(0, splitX - 1), 0, 2, dh);
    g.fillStyle = 'rgba(15,23,42,0.55)';
    g.fillRect(Math.max(0, splitX - 2), 0, 1, dh);
    g.fillRect(Math.min(dw - 1, splitX + 1), 0, 1, dh);
  }

  async function loadPhotoFile(file: File) {
    if (file.size === 0) { toast('File is empty (0 bytes).', 'err'); return; }
    announce(`Opening ${file.name}…`);
    try {
      const { loadImg } = await import('../lib/imgio');
      const img = await loadImg(file);
      if (unmounted) return;
      srcName = file.name;
      srcRgba = new Uint8ClampedArray(img.data);
      srcW = img.width;
      srcH = img.height;
      origCanvas = makeOffCanvas(srcRgba, srcW, srcH);
      outCanvas = null;
      lastResult = null;
      resultCard.hidden = true;
      workspace.hidden = false;
      updatePlanNote();
      announce(`Loaded ${file.name} (${srcW} by ${srcH} pixels). Ready to upscale.`);
      toast(`Loaded ${file.name} (${srcW}×${srcH})`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    }
  }

  function loadSamplePhoto() {
    const sample = makeSampleLowResPhoto(96, 72);
    srcName = 'sample-skyline-96x72.png';
    srcRgba = sample.data;
    srcW = sample.width;
    srcH = sample.height;
    origCanvas = makeOffCanvas(srcRgba, srcW, srcH);
    outCanvas = null;
    lastResult = null;
    resultCard.hidden = true;
    workspace.hidden = false;
    updatePlanNote();
    announce('Loaded sample low-res skyline (96 by 72 pixels). Ready to upscale.');
    toast('Loaded 96×72 sample photo', 'ok');
  }

  async function doCancel() {
    const client = await import('../lib/upscale-client');
    client.cancelUpscale();
    toast('Upscale cancelled', 'info');
  }

  async function startUpscale() {
    if (!srcRgba || busy) return;
    busy = true;
    btnUpscale.disabled = true;
    btnCancel.hidden = false;
    resultCard.hidden = true;
    try {
      const plan = planSafeInputSize(srcW, srcH, scale);
      let inRgba = srcRgba;
      let inW = srcW;
      let inH = srcH;
      if (plan.downscaledInput && origCanvas) {
        const tmp = document.createElement('canvas');
        tmp.width = plan.inW;
        tmp.height = plan.inH;
        const g = tmp.getContext('2d')!;
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        g.drawImage(origCanvas, 0, 0, plan.inW, plan.inH);
        inRgba = new Uint8ClampedArray(g.getImageData(0, 0, plan.inW, plan.inH).data);
        inW = plan.inW;
        inH = plan.inH;
      }

      prog.set(0.02, 'Loading Real-ESRGAN v3 ONNX model…');
      const client = await import('../lib/upscale-client');
      const res = await client.runUpscale(inRgba, inW, inH, {
        scale,
        tileSize,
        strength: strength / 100,
        onProgress: (p) => {
          if (p.phase === 'fetch') {
            prog.set((p.done / Math.max(1, p.total)) * 0.25, `Loading Real-ESRGAN model (${fmtBytes(p.done)} / ${fmtBytes(p.total)})…`);
          } else if (p.phase === 'init') {
            prog.set(0.28, 'Initializing ONNX WebAssembly engine…');
          } else {
            prog.set(0.3 + (p.done / Math.max(1, p.total)) * 0.68, `Upscaling tile ${Math.min(p.done + 1, p.total)} / ${p.total}…`);
          }
        },
      });
      if (unmounted) return;
      lastResult = res;
      outCanvas = makeOffCanvas(res.data, res.width, res.height);
      resultBadges.replaceChildren(
        h('span', { class: 'up-badge up-badge-ok' }, `${inW} × ${inH} → ${res.width} × ${res.height} px (${scale}×)`),
        h('span', { class: 'up-badge' }, `${scale * scale}× pixels`),
        h('span', { class: 'up-badge' }, `${res.tiles} tile${res.tiles === 1 ? '' : 's'} · ${res.ms} ms`),
        h('span', { class: 'up-badge' }, 'Real-ESRGAN v3'),
      );
      resultCard.hidden = false;
      drawComparison();
      toast(`Upscaled to ${res.width}×${res.height} px in ${res.ms} ms`, 'ok');
      announce(`Upscaled photo to ${res.width} by ${res.height} pixels in ${res.ms} milliseconds.`);
    } catch (e) {
      const msg = errMsg(e);
      if (msg !== 'Cancelled') {
        toast(msg, 'err');
        announce(msg);
      }
    } finally {
      prog.done();
      busy = false;
      btnUpscale.disabled = false;
      btnCancel.hidden = true;
    }
  }

  async function downloadResult() {
    if (!lastResult) return;
    btnDownload.disabled = true;
    exportProg.set(0.35, `Encoding ${exportFmt.toUpperCase()}…`);
    try {
      const { encodeImg } = await import('../lib/imgio');
      const blob = await encodeImg(
        { data: lastResult.data, width: lastResult.width, height: lastResult.height },
        exportFmt,
        exportQuality,
      );
      const ext = exportFmt === 'png' ? 'png' : exportFmt === 'webp' ? 'webp' : 'jpg';
      const name = `${stemOf(srcName)}-${scale}x.${ext}`;
      downloadBlob(blob, name);
      toast(`Saved ${name} (${fmtBytes(blob.size)})`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      exportProg.done();
      btnDownload.disabled = false;
    }
  }

  root.replaceChildren(
    card(null, stack(picker, sampleBar, live)),
    workspace,
  );

  return () => {
    unmounted = true;
  };
};
