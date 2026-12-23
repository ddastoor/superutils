// RAW Photo Developer (potentials #38 — Images, PC + mobile).
// Develops camera RAW files (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, PEF, SRW, 3FR, X3F & more)
// locally in a lazy Web Worker powered by LibRaw 0.22.1 WebAssembly (16-bit linear demosaicing) +
// our compact 6.2 KB C99 rawtone.wasm (real-time linear exposure/WB/highlights/shadows/contrast/vibrance/sharpen
// + 64-bin RGB/Luma histogram) + MozJPEG / OxiPNG / WebP WASM export via imgio.ts.
import {
  h, card, stack, grid2, field, row, segmented, select, button, toggle, filePicker, progress,
  downloadBlob, toast, fmtBytes, errMsg,
  type Mount,
} from '../ui';
import {
  RAW_ACCEPT, DEFAULT_DECODE_OPTIONS, DEFAULT_DEVELOP_PARAMS, RAW_PRESETS,
  detectRawFormat, formatShutter, formatAperture, formatFocal, formatTimestamp, formatCameraName, makeSampleDng,
  type RawDecodeOptions, type RawDevelopParams, type RawPhotoMetadata,
  type RawWbMode, type RawHighlightMode, type RawDemosaicMode, type RawColorSpace, type SampleDngVariant,
} from '../lib/rawphoto';
import type { RawToneHistogram } from '../wasm/rawtone';
import type { RawPreviewFrame } from '../lib/rawphoto-client';
import './rawphoto.css';

type ExportFormat = 'jpeg' | 'png' | 'webp';

const stemOf = (name: string) => name.replace(/\.[^.]+$/, '') || 'raw-photo';

function drawHistogram(canvas: HTMLCanvasElement, hist: RawToneHistogram) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Exclude extreme 0 and 63 bins when computing vertical peak scale so clipped spikes don't flatten midtones
  let maxBin = 1;
  for (let i = 1; i < 63; i++) {
    maxBin = Math.max(maxBin, hist.r[i], hist.g[i], hist.b[i], hist.luma[i]);
  }
  if (maxBin <= 1) {
    for (let i = 0; i < 64; i++) maxBin = Math.max(maxBin, hist.r[i], hist.g[i], hist.b[i], hist.luma[i]);
  }

  const drawChannel = (bins: Uint32Array, fill: string, stroke: string) => {
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i < 64; i++) {
      const x = (i / 63) * W;
      const y = H - Math.min(1, bins[i] / maxBin) * (H - 4);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  };

  ctx.globalCompositeOperation = 'source-over';
  drawChannel(hist.luma, 'rgba(148, 163, 184, 0.22)', 'rgba(148, 163, 184, 0.55)');
  drawChannel(hist.r, 'rgba(239, 68, 68, 0.28)', 'rgba(239, 68, 68, 0.85)');
  drawChannel(hist.g, 'rgba(34, 197, 94, 0.28)', 'rgba(34, 197, 94, 0.85)');
  drawChannel(hist.b, 'rgba(59, 130, 246, 0.28)', 'rgba(59, 130, 246, 0.85)');
}

function paintRgba(canvas: HTMLCanvasElement, frame: RawPreviewFrame) {
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(frame.rgba), frame.width, frame.height), 0, 0);
}

export const mount: Mount = (root) => {
  let activeFilename = '';
  let activeMeta: RawPhotoMetadata | null = null;
  let decodeOpts: RawDecodeOptions = { ...DEFAULT_DECODE_OPTIONS };
  let params: RawDevelopParams = { ...DEFAULT_DEVELOP_PARAMS };
  let compareMode: 'developed' | 'original' = 'developed';
  let exportFormat: ExportFormat = 'jpeg';
  let exportQuality = 92;
  let exportFullRes = true;

  let lastDevelopedFrame: RawPreviewFrame | null = null;
  let lastDevelopedHist: RawToneHistogram | null = null;
  let lastOriginalFrame: RawPreviewFrame | null = null;
  let lastOriginalHist: RawToneHistogram | null = null;

  // Coalesced live-grade scheduler so rapid slider moves never stack stale worker frames
  let gradeBusy = false;
  let gradeQueued = false;
  let unmounted = false;

  const live = h('div', { class: 'rp-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  const picker = filePicker({
    accept: RAW_ACCEPT,
    label: 'Choose a camera RAW photo',
    hint: 'Supports DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, PEF, SRW, 3FR, X3F & more — 16-bit LibRaw WebAssembly on your device',
    onFiles: (files) => files[0] && void loadRawFile(files[0]),
  });

  const sampleBar = h('div', { class: 'rp-samples', role: 'group', 'aria-label': 'Sample RAW files' },
    h('span', { class: 'muted small rp-samples-lbl' }, 'Try a real 16-bit Bayer DNG sample:'),
    button('Sunset HDR (.dng)', () => void loadSample('sunset'), { small: true, variant: 'ghost' }),
    button('Color Chart (.dng)', () => void loadSample('colorchart'), { small: true, variant: 'ghost' }),
  );

  // ---- Preview & Histogram Card
  const previewCanvas = h('canvas', {
    class: 'rp-canvas',
    role: 'img',
    'aria-label': 'Developed RAW photo preview',
    width: '320',
    height: '216',
  }) as HTMLCanvasElement;

  const compareSeg = segmented<'developed' | 'original'>(
    [['developed', 'Developed'], ['original', 'Original RAW (neutral)']],
    'developed',
    (v) => {
      compareMode = v;
      void showCompareFrame();
    },
  );

  const histCanvas = h('canvas', {
    class: 'rp-hist',
    width: '256',
    height: '72',
    'aria-hidden': 'true',
  }) as HTMLCanvasElement;
  const clipInfo = h('div', { class: 'muted small rp-clip' }, '');
  const metaBadges = h('div', { class: 'rp-badges' });
  const exifGrid = h('div', { class: 'rp-exif' });
  const decodeProg = progress();

  const previewCard = card('Preview, Histogram & Camera Info', stack(
    decodeProg,
    h('div', { class: 'rp-stage' }, previewCanvas),
    h('div', { class: 'rp-bar' }, compareSeg),
    h('div', { class: 'rp-hist-box' },
      h('div', { class: 'rp-hist-head' }, h('span', { class: 'small muted' }, 'RGB / Luma Histogram'), clipInfo),
      histCanvas,
    ),
    metaBadges,
    exifGrid,
  ));

  // ---- Develop Sliders & Presets Card
  interface SliderBinding {
    el: HTMLElement;
    sync: () => void;
  }
  const sliderBindings: SliderBinding[] = [];

  function makeSlider<K extends keyof RawDevelopParams>(
    key: K,
    label: string,
    min: number,
    max: number,
    step: number,
    fmt: (v: number) => string,
  ): HTMLElement {
    const valSpan = h('span', { class: 'mono small rp-val' }, fmt(params[key] as number));
    const inp = h('input', {
      type: 'range',
      class: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(params[key]),
      'aria-label': label,
    }) as HTMLInputElement;
    inp.addEventListener('input', () => {
      const n = Number(inp.value);
      (params as any)[key] = n;
      valSpan.textContent = fmt(n);
      if (compareMode !== 'developed') {
        compareMode = 'developed';
        compareSeg.value = 'developed';
      }
      scheduleLiveGrade();
    });
    const el = h('div', { class: 'rp-slider' },
      h('div', { class: 'rp-slider-head' }, h('span', { class: 'small' }, label), valSpan),
      inp,
    );
    sliderBindings.push({
      el,
      sync: () => {
        const n = params[key] as number;
        inp.value = String(n);
        valSpan.textContent = fmt(n);
      },
    });
    return el;
  }

  const fmtEv = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)} EV`;
  const fmtSigned = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}`;
  const fmtPos = (v: number) => `${Math.round(v)}`;

  const presetRow = h('div', { class: 'rp-presets', role: 'group', 'aria-label': 'Develop presets' },
    ...RAW_PRESETS.map((pr) =>
      button(pr.name, () => {
        params = { ...pr.params };
        syncAllControls();
        if (compareMode !== 'developed') {
          compareMode = 'developed';
          compareSeg.value = 'developed';
        }
        scheduleLiveGrade();
        toast(`Preset: ${pr.name}`, 'ok');
      }, { small: true, variant: pr.id === 'natural' ? 'ghost' : 'secondary' }),
    ),
  );

  const filmicCb = toggle('Filmic highlight rolloff (prevents harsh sky/sun clipping)', params.filmic, (v) => {
    params.filmic = v;
    if (compareMode !== 'developed') {
      compareMode = 'developed';
      compareSeg.value = 'developed';
    }
    scheduleLiveGrade();
  });

  // LibRaw RAW decode stage controls (re-decodes the cached raw file inside worker)
  const wbSel = select<RawWbMode>(
    [['camera', 'Camera As-Shot'], ['auto', 'Auto White Balance'], ['daylight', 'Daylight (Pre-Mul)']],
    decodeOpts.wbMode,
    (v) => { decodeOpts.wbMode = v; void triggerRedecode(); },
    'RAW White Balance',
  );
  const hlSel = select<string>(
    [['0', 'Clip (0)'], ['1', 'Unclip (1)'], ['2', 'Blend (2 — balanced)'], ['5', 'Rebuild (5 — max recovery)']],
    String(decodeOpts.highlightMode),
    (v) => { decodeOpts.highlightMode = Number(v) as RawHighlightMode; void triggerRedecode(); },
    'RAW Highlight Recovery',
  );
  const demosaicSel = select<string>(
    [['3', 'AHD (balanced)'], ['11', 'DHT (sharpest detail)'], ['0', 'Linear (fastest)']],
    String(decodeOpts.demosaic),
    (v) => { decodeOpts.demosaic = Number(v) as RawDemosaicMode; void triggerRedecode(); },
    'Demosaic Algorithm',
  );
  const fbddSel = select<string>(
    [['0', 'Off'], ['1', 'Light (FBDD 1)'], ['2', 'Strong (FBDD 2)']],
    String(decodeOpts.fbddNoise),
    (v) => { decodeOpts.fbddNoise = Number(v) as 0 | 1 | 2; void triggerRedecode(); },
    'Chroma Noise Reduction',
  );
  const colorSel = select<string>(
    [['1', 'sRGB (web & screens)'], ['2', 'Adobe RGB'], ['4', 'ProPhoto RGB']],
    String(decodeOpts.outputColor),
    (v) => { decodeOpts.outputColor = Number(v) as RawColorSpace; void triggerRedecode(); },
    'Working Color Space',
  );
  const halfCb = toggle('Fast half-size preview (4× faster on huge 40+ MP RAWs)', decodeOpts.halfSize, (v) => {
    decodeOpts.halfSize = v;
    void triggerRedecode();
  });

  const librawDetails = h('details', { class: 'rp-details' },
    h('summary', { class: 'rp-summary' }, 'RAW Decode Engine (LibRaw 16-bit sensor settings)'),
    stack(
      grid2(field('White balance', wbSel), field('Highlight recovery', hlSel)),
      grid2(field('Demosaic quality', demosaicSel), field('Chroma denoise', fbddSel)),
      grid2(field('Working color space', colorSel), halfCb),
    ),
  );

  const developCard = card('Develop Adjustments (16-bit Linear)', stack(
    presetRow,
    grid2(
      makeSlider('exposure', 'Exposure', -4, 4, 0.05, fmtEv),
      makeSlider('contrast', 'Contrast', -100, 100, 1, fmtSigned),
    ),
    grid2(
      makeSlider('highlights', 'Highlights', -100, 100, 1, fmtSigned),
      makeSlider('shadows', 'Shadows', -100, 100, 1, fmtSigned),
    ),
    grid2(
      makeSlider('whites', 'Whites', -100, 100, 1, fmtSigned),
      makeSlider('blacks', 'Blacks', -100, 100, 1, fmtSigned),
    ),
    grid2(
      makeSlider('temperature', 'Temperature (Cool ↔ Warm)', -100, 100, 1, fmtSigned),
      makeSlider('tint', 'Tint (Green ↔ Magenta)', -100, 100, 1, fmtSigned),
    ),
    grid2(
      makeSlider('vibrance', 'Vibrance', -100, 100, 1, fmtSigned),
      makeSlider('saturation', 'Saturation', -100, 100, 1, fmtSigned),
    ),
    grid2(
      makeSlider('sharpen', 'Sharpen (Unsharp Mask)', 0, 100, 1, fmtPos),
      filmicCb,
    ),
    librawDetails,
  ));

  // ---- Export Card
  const fmtSeg = segmented<ExportFormat>(
    [['jpeg', 'JPEG (MozJPEG)'], ['png', 'PNG (OxiPNG)'], ['webp', 'WebP']],
    exportFormat,
    (v) => {
      exportFormat = v;
      qualWrap.hidden = v === 'png';
    },
  );
  const qualVal = h('span', { class: 'mono small rp-val' }, `${exportQuality}%`);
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
  const qualWrap = h('div', { class: 'rp-slider' },
    h('div', { class: 'rp-slider-head' }, h('span', { class: 'small' }, 'Quality'), qualVal),
    qualRange,
  );
  const fullResCb = toggle('Export at full sensor resolution', exportFullRes, (v) => { exportFullRes = v; });

  const exportProg = progress();
  const btnExport = button('Download developed photo', () => void runExport(), { variant: 'primary', icon: 'Download' });
  const btnThumb = button('Save embedded JPEG preview', () => void saveEmbeddedThumb(), { icon: 'Image', small: true });
  btnThumb.hidden = true;

  const exportCard = card('Export Developed Photo', stack(
    field('Output format', fmtSeg),
    qualWrap,
    fullResCb,
    exportProg,
    row(btnExport, btnThumb),
  ));

  const workspace = stack(previewCard, developCard, exportCard);
  workspace.hidden = true;

  function syncAllControls() {
    for (const s of sliderBindings) s.sync();
    filmicCb.checked = params.filmic;
  }

  function renderFrameAndHistogram(frame: RawPreviewFrame, hist: RawToneHistogram) {
    paintRgba(previewCanvas, frame);
    drawHistogram(histCanvas, hist);
    const total = Math.max(1, frame.width * frame.height);
    const shPct = ((hist.clippedShadows / total) * 100).toFixed(1);
    const hiPct = ((hist.clippedHighlights / total) * 100).toFixed(1);
    clipInfo.textContent = `Shadows clipped: ${shPct}% · Highlights clipped: ${hiPct}%`;
  }

  function renderMetadata(meta: RawPhotoMetadata, decodeMs: number, fileBytes?: number) {
    const cam = formatCameraName(meta.make, meta.model);
    const fmt = detectRawFormat(activeFilename);
    metaBadges.replaceChildren(
      h('span', { class: 'rp-badge rp-badge-ok' }, cam),
      h('span', { class: 'rp-badge' }, `${meta.activeWidth} × ${meta.activeHeight} px`),
      h('span', { class: 'rp-badge' }, `16-bit linear · ${meta.cdesc || 'RGB'}`),
      ...(fileBytes ? [h('span', { class: 'rp-badge' }, `${fmt.ext.toUpperCase()} ${fmtBytes(fileBytes)}`)] : []),
      h('span', { class: 'rp-badge' }, `Decoded in ${decodeMs} ms`),
      h('span', { class: 'rp-badge' }, `LibRaw ${meta.librawVersion}`),
    );

    const items: Array<[string, string]> = [];
    if (meta.iso > 0) items.push(['ISO', `ISO ${meta.iso}`]);
    if (meta.shutter > 0) items.push(['Shutter', formatShutter(meta.shutter)]);
    if (meta.aperture > 0) items.push(['Aperture', formatAperture(meta.aperture)]);
    if (meta.focalLength > 0) items.push(['Focal length', formatFocal(meta.focalLength, meta.focalLength35)]);
    if (meta.lens) items.push(['Lens', meta.lens]);
    if (meta.blackLevel > 0 || meta.whiteLevel > 0) items.push(['Sensor levels', `Black ${meta.blackLevel} · White ${meta.whiteLevel}`]);
    const ts = formatTimestamp(meta.timestamp);
    if (ts) items.push(['Captured', ts]);

    exifGrid.replaceChildren(...items.map(([k, v]) =>
      h('div', { class: 'rp-exif-item' }, h('span', { class: 'muted small' }, k), h('strong', { class: 'small' }, v)),
    ));
    exifGrid.hidden = items.length === 0;
    btnThumb.hidden = !meta.hasThumb;
  }

  async function showCompareFrame() {
    if (!activeMeta) return;
    if (compareMode === 'developed') {
      if (lastDevelopedFrame && lastDevelopedHist) renderFrameAndHistogram(lastDevelopedFrame, lastDevelopedHist);
      return;
    }
    if (lastOriginalFrame && lastOriginalHist) {
      renderFrameAndHistogram(lastOriginalFrame, lastOriginalHist);
      return;
    }
    try {
      const client = await import('../lib/rawphoto-client');
      const res = await client.developRawPreview({ ...DEFAULT_DEVELOP_PARAMS, filmic: false });
      if (unmounted) return;
      lastOriginalFrame = res.preview;
      lastOriginalHist = res.histogram;
      if (compareMode === 'original') renderFrameAndHistogram(res.preview, res.histogram);
    } catch { /* ignore */ }
  }

  function scheduleLiveGrade() {
    if (!activeMeta) return;
    if (gradeBusy) {
      gradeQueued = true;
      return;
    }
    void runLiveGrade();
  }

  async function runLiveGrade() {
    if (!activeMeta || unmounted) return;
    gradeBusy = true;
    try {
      const client = await import('../lib/rawphoto-client');
      const snap = { ...params };
      const res = await client.developRawPreview(snap);
      if (unmounted) return;
      lastDevelopedFrame = res.preview;
      lastDevelopedHist = res.histogram;
      if (compareMode === 'developed') renderFrameAndHistogram(res.preview, res.histogram);
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      gradeBusy = false;
      if (gradeQueued && !unmounted) {
        gradeQueued = false;
        void runLiveGrade();
      }
    }
  }

  async function openRawBytes(bytes: Uint8Array, filename: string) {
    if (!bytes.length) {
      toast('File is empty (0 bytes).', 'err');
      announce('File is empty (0 bytes).');
      return;
    }
    decodeProg.set(0.2, `Decoding ${filename} in LibRaw 16-bit WASM…`);
    announce(`Decoding ${filename}…`);
    try {
      const client = await import('../lib/rawphoto-client');
      const res = await client.decodeRawPhoto(bytes, decodeOpts, params);
      if (unmounted) return;
      activeFilename = filename;
      activeMeta = res.meta;
      lastDevelopedFrame = res.preview;
      lastDevelopedHist = res.histogram;
      lastOriginalFrame = null;
      lastOriginalHist = null;
      compareMode = 'developed';
      compareSeg.value = 'developed';

      renderFrameAndHistogram(res.preview, res.histogram);
      renderMetadata(res.meta, res.decodeMs, bytes.length);
      workspace.hidden = false;
      picker.classList.add('drop-compact');
      const strong = picker.querySelector('strong');
      if (strong) strong.textContent = 'Open another camera RAW file';
      const cam = formatCameraName(res.meta.make, res.meta.model);
      toast(`Decoded ${filename} (${res.meta.activeWidth}×${res.meta.activeHeight})`, 'ok');
      announce(`Decoded ${cam} RAW photo ${res.meta.activeWidth} by ${res.meta.activeHeight} in ${res.decodeMs} ms.`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    } finally {
      decodeProg.done();
    }
  }

  async function loadRawFile(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await openRawBytes(bytes, file.name);
  }

  async function loadSample(variant: SampleDngVariant) {
    const bytes = makeSampleDng(variant, 320, 216);
    const name = variant === 'colorchart' ? 'sample-colorchart.dng' : 'sample-sunset-hdr.dng';
    params = { ...DEFAULT_DEVELOP_PARAMS };
    syncAllControls();
    await openRawBytes(bytes, name);
  }

  async function triggerRedecode() {
    if (!activeMeta) return;
    decodeProg.set(0.3, 'Re-developing sensor data in LibRaw…');
    try {
      const client = await import('../lib/rawphoto-client');
      const res = await client.redecodeRawPhoto(decodeOpts, params);
      if (unmounted) return;
      activeMeta = res.meta;
      lastDevelopedFrame = res.preview;
      lastDevelopedHist = res.histogram;
      lastOriginalFrame = null;
      lastOriginalHist = null;
      if (compareMode === 'developed') renderFrameAndHistogram(res.preview, res.histogram);
      else await showCompareFrame();
      renderMetadata(res.meta, res.decodeMs);
      announce(`Re-decoded RAW sensor data in ${res.decodeMs} ms.`);
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      decodeProg.done();
    }
  }

  async function runExport() {
    if (!activeMeta) return;
    btnExport.disabled = true;
    try {
      exportProg.set(0.25, exportFullRes ? 'Developing full-resolution 16-bit sensor data…' : 'Developing image…');
      const [client, imgio] = await Promise.all([
        import('../lib/rawphoto-client'),
        import('../lib/imgio'),
      ]);
      const full = await client.exportDevelopedRaw(decodeOpts, params, exportFullRes);
      if (unmounted) return;

      exportProg.set(0.7, `Encoding ${exportFormat.toUpperCase()}…`);
      const blob = await imgio.encodeImg(
        { data: full.rgba, width: full.width, height: full.height },
        exportFormat,
        exportQuality,
      );
      const ext = exportFormat === 'png' ? 'png' : exportFormat === 'webp' ? 'webp' : 'jpg';
      const outName = `${stemOf(activeFilename)}-developed.${ext}`;
      downloadBlob(blob, outName);
      toast(`Saved ${outName} (${fmtBytes(blob.size)})`, 'ok');
      announce(`Downloaded ${outName} (${full.width} by ${full.height}).`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    } finally {
      exportProg.done();
      btnExport.disabled = false;
    }
  }

  async function saveEmbeddedThumb() {
    if (!activeMeta?.hasThumb) return;
    try {
      const client = await import('../lib/rawphoto-client');
      const th = await client.extractRawThumb();
      const outName = `${stemOf(activeFilename)}-embedded-preview.jpg`;
      downloadBlob(new Blob([th.bytes as BlobPart], { type: th.mime }), outName);
      toast(`Saved ${outName} (${fmtBytes(th.bytes.length)})`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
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
