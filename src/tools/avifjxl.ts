// AVIF / JPEG XL Converter (potentials #7 — Images, PC + mobile).
// Batch-converts AVIF, JPEG XL (.jxl), JPG, PNG, WebP, HEIC & camera photos into AVIF, JPEG XL, JPG, PNG or WebP
// locally via single-thread `@jsquash/avif`, `@jsquash/jxl`, and existing jSquash codecs — zero uploads, lazy WASM.
import {
  h, card, stack, note, button, field, segmented, slider, toggle, select, progress, clear,
  fmtBytes, baseName, errMsg, toast, shareOrDownload, type Mount,
} from '../ui';
import { imagePicker } from '../lib/imgtools';
import {
  OUTPUT_FORMATS, sniffImageFormat, fitDimensions, formatSavings, packConvertedZip,
  type OutputImageFormat,
} from '../lib/avifjxl';
import type { Img } from '../wasm/imgproc';
import './avifjxl.css';

interface SourceItem {
  id: number;
  file: File;
  srcFmt: string;
  img: Img;
}

interface ConvertedItem {
  id: number;
  srcId: number;
  srcName: string;
  srcBytes: number;
  outName: string;
  outFmt: OutputImageFormat;
  outBytes: Uint8Array;
  blob: Blob;
  width: number;
  height: number;
  previewDataUrl: string;
}

function makeThumbDataUrl(img: Img, maxSide = 140): string {
  const fit = fitDimensions(img.width, img.height, maxSide);
  const src = document.createElement('canvas');
  src.width = img.width;
  src.height = img.height;
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const dst = document.createElement('canvas');
  dst.width = fit.width;
  dst.height = fit.height;
  const g = dst.getContext('2d')!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, fit.width, fit.height);
  return dst.toDataURL('image/png');
}

export const mount: Mount = (root) => {
  let outFmt: OutputImageFormat = 'avif';
  let quality = OUTPUT_FORMATS.avif.defaultQuality;
  let avifSpeed = 6;
  let jxlEffort = 7;
  let lossless = false;
  let maxDim = 0;

  let nextId = 1;
  let sources: SourceItem[] = [];
  let converted: ConvertedItem[] = [];
  let busy = false;

  const prog = progress();
  const live = h('div', { class: 'aj-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };
  const errBox = h('div');

  const qSlider = slider({ label: 'Quality', min: 10, max: 100, value: quality, onInput: (v) => { quality = v; } });
  const speedSlider = slider({ label: 'AVIF speed (higher = faster)', min: 2, max: 9, value: avifSpeed, onInput: (v) => { avifSpeed = v; } });
  const effortSlider = slider({ label: 'JPEG XL effort (higher = smaller)', min: 1, max: 9, value: jxlEffort, onInput: (v) => { jxlEffort = v; } });
  const losslessTog = toggle('Lossless compression (exact pixels)', false, (v) => {
    lossless = v;
    syncControls();
  });
  const resizeSel = select([
    ['0', 'Keep original resolution'],
    ['2560', 'Fit inside 2560 px (QHD)'],
    ['1920', 'Fit inside 1920 px (Full HD)'],
    ['1280', 'Fit inside 1280 px (Web)'],
  ], '0', (v) => { maxDim = Number(v); }, 'Maximum dimension');

  const fmtSeg = segmented<OutputImageFormat>([
    ['avif', 'AVIF'],
    ['jxl', 'JPEG XL'],
    ['jpeg', 'JPG'],
    ['png', 'PNG'],
    ['webp', 'WebP'],
  ], outFmt, (v) => {
    outFmt = v;
    quality = OUTPUT_FORMATS[v].defaultQuality;
    qSlider.value = quality;
    if (!OUTPUT_FORMATS[v].supportsLossless) {
      lossless = false;
      losslessTog.checked = false;
    }
    syncControls();
  });

  function syncControls() {
    const meta = OUTPUT_FORMATS[outFmt];
    losslessTog.hidden = outFmt === 'jpeg' || outFmt === 'png';
    qSlider.hidden = outFmt === 'png' || (lossless && meta.supportsLossless);
    speedSlider.hidden = outFmt !== 'avif';
    effortSlider.hidden = outFmt !== 'jxl';
  }

  const reconvertBtn = button('Re-convert with current settings', () => reconvertAll(), {
    variant: 'secondary',
    icon: 'RefreshCw',
    small: true,
  });
  const zipBtn = button('Download all (.zip)', () => downloadAllZip(), {
    variant: 'primary',
    icon: 'FileArchive',
    small: true,
  });
  const clearBtn = button('Clear all', () => {
    sources = [];
    converted = [];
    clear(errBox);
    renderResults();
    announce('Cleared all images.');
  }, { variant: 'ghost', icon: 'Trash2', small: true });

  const summaryBar = h('div', { class: 'aj-summary-bar', hidden: true },
    h('div', { class: 'aj-summary-text' }),
    h('div', { class: 'aj-summary-actions' }, reconvertBtn, zipBtn, clearBtn),
  );
  const listEl = h('div', { class: 'aj-list', tabindex: '0', role: 'region', 'aria-label': 'Converted images list' });
  const resultsCard = card('Converted Images', stack(errBox, summaryBar, listEl));
  resultsCard.hidden = true;

  async function decodeSourceFile(file: File): Promise<{ img: Img; srcFmt: string }> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!bytes.length) throw new Error('File is empty (0 bytes).');
    const kind = sniffImageFormat(bytes, file.name);
    if (kind === 'jxl') {
      const client = await import('../lib/avifjxl-client');
      return { img: await client.decodeJxl(bytes), srcFmt: 'JXL' };
    }
    if (kind === 'avif') {
      // Try browser-native ImageBitmap first? No — use libavif WASM directly so 10-bit/alpha/all profiles decode identically on every browser!
      const client = await import('../lib/avifjxl-client');
      return { img: await client.decodeAvif(bytes), srcFmt: 'AVIF' };
    }
    const { loadImg } = await import('../lib/imgio');
    const img = await loadImg(file);
    return { img, srcFmt: kind === 'other' ? 'IMG' : kind.toUpperCase() };
  }

  async function encodeOne(src: SourceItem): Promise<ConvertedItem> {
    let working = src.img;
    const fit = fitDimensions(working.width, working.height, maxDim);
    if (fit.resized) {
      const { resizeImg } = await import('../lib/imgio');
      working = await resizeImg(working, fit.width, fit.height);
    }

    const meta = OUTPUT_FORMATS[outFmt];
    let outBytes: Uint8Array;
    if (outFmt === 'avif') {
      const client = await import('../lib/avifjxl-client');
      outBytes = await client.encodeAvif(working, { quality, speed: avifSpeed, lossless });
    } else if (outFmt === 'jxl') {
      const client = await import('../lib/avifjxl-client');
      outBytes = await client.encodeJxl(working, { quality, effort: jxlEffort, lossless });
    } else {
      const { encodeImg } = await import('../lib/imgio');
      const webpOpts = outFmt === 'webp' && lossless ? { lossless: 1 } : undefined;
      const blob = await encodeImg(working, outFmt, quality, webpOpts);
      outBytes = new Uint8Array(await blob.arrayBuffer());
    }

    const blob = new Blob([new Uint8Array(outBytes)], { type: meta.mime });
    return {
      id: nextId++,
      srcId: src.id,
      srcName: src.file.name,
      srcBytes: src.file.size,
      outName: `${baseName(src.file.name)}.${meta.ext}`,
      outFmt,
      outBytes,
      blob,
      width: working.width,
      height: working.height,
      previewDataUrl: makeThumbDataUrl(working),
    };
  }

  async function handleFiles(files: File[]) {
    if (!files.length || busy) return;
    busy = true;
    clear(errBox);
    const bad: string[] = [];
    let okCount = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        prog.set(i / files.length, `Converting ${f.name} (${i + 1}/${files.length})…`);
        announce(`Converting ${f.name} (${i + 1} of ${files.length})…`);
        try {
          const { img, srcFmt } = await decodeSourceFile(f);
          const src: SourceItem = { id: nextId++, file: f, srcFmt, img };
          sources.push(src);
          const item = await encodeOne(src);
          converted.push(item);
          okCount++;
        } catch (e) {
          bad.push(`${f.name}: ${errMsg(e)}`);
        }
      }
    } finally {
      prog.done();
      busy = false;
    }

    if (bad.length) {
      errBox.append(note(h('div', null, `${bad.length} ${bad.length === 1 ? 'file' : 'files'} could not be converted:`,
        h('ul', null, bad.slice(0, 30).map((x) => h('li', null, x)))), 'err'));
    }
    renderResults();
    if (okCount > 0) {
      toast(`Converted ${okCount} ${okCount === 1 ? 'image' : 'images'} to ${OUTPUT_FORMATS[outFmt].label}`, 'ok');
      announce(`Converted ${okCount} ${okCount === 1 ? 'image' : 'images'} to ${OUTPUT_FORMATS[outFmt].label}.`);
    } else if (bad.length) {
      announce(bad[0]);
    }
  }

  async function reconvertAll() {
    if (!sources.length || busy) return;
    busy = true;
    clear(errBox);
    const nextList: ConvertedItem[] = [];
    try {
      for (let i = 0; i < sources.length; i++) {
        const src = sources[i];
        prog.set(i / sources.length, `Re-converting ${src.file.name} (${i + 1}/${sources.length})…`);
        nextList.push(await encodeOne(src));
      }
      converted = nextList;
      renderResults();
      toast(`Re-converted ${converted.length} ${converted.length === 1 ? 'image' : 'images'} to ${OUTPUT_FORMATS[outFmt].label}`, 'ok');
      announce(`Re-converted ${converted.length} images to ${OUTPUT_FORMATS[outFmt].label}.`);
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      prog.done();
      busy = false;
    }
  }

  async function downloadAllZip() {
    if (!converted.length) return;
    const zipBytes = packConvertedZip(converted.map((c) => ({ name: c.outName, bytes: c.outBytes })));
    const zipName = `converted-${outFmt}.zip`;
    await shareOrDownload(new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' }), zipName);
    toast(`Saved ${converted.length} images in ${zipName}`, 'ok');
  }

  function renderResults() {
    const hasAny = converted.length > 0 || errBox.childNodes.length > 0;
    resultsCard.hidden = !hasAny;
    summaryBar.hidden = converted.length === 0;
    zipBtn.hidden = converted.length < 2;

    if (converted.length > 0) {
      const totalIn = converted.reduce((s, c) => s + c.srcBytes, 0);
      const totalOut = converted.reduce((s, c) => s + c.outBytes.length, 0);
      const sav = formatSavings(totalIn, totalOut);
      summaryBar.querySelector('.aj-summary-text')!.replaceChildren(
        h('strong', null, `${converted.length} ${converted.length === 1 ? 'image' : 'images'}`),
        h('span', { class: 'muted small' }, ` · ${fmtBytes(totalIn)} → ${fmtBytes(totalOut)}`),
        h('span', { class: ['aj-pill', sav.smaller ? 'aj-pill-ok' : 'aj-pill-info'] }, sav.label),
      );
    }

    listEl.replaceChildren(...converted.map((item) => {
      const sav = formatSavings(item.srcBytes, item.outBytes.length);
      return h('div', { class: 'aj-row' },
        h('img', { class: 'aj-thumb', src: item.previewDataUrl, alt: `Preview of ${item.outName}` }),
        h('div', { class: 'aj-meta' },
          h('strong', { class: 'aj-name' }, item.outName),
          h('div', { class: 'aj-sub muted small' },
            `${item.width}×${item.height} · ${fmtBytes(item.srcBytes)} → ${fmtBytes(item.outBytes.length)}`,
          ),
          h('span', { class: ['aj-pill', sav.smaller ? 'aj-pill-ok' : 'aj-pill-info'] }, sav.label),
        ),
        h('div', { class: 'aj-row-actions' },
          button('Save', () => shareOrDownload(item.blob, item.outName), { variant: 'primary', icon: 'Download', small: true }),
          button('', () => {
            converted = converted.filter((x) => x.id !== item.id);
            sources = sources.filter((x) => x.id !== item.srcId);
            renderResults();
          }, { variant: 'ghost', icon: 'Trash2', small: true, title: `Remove ${item.outName}` }),
        ),
      );
    }));
  }

  const picker = imagePicker({
    accept: '.avif,.jxl,.heic,.heif,.jpg,.jpeg,.png,.webp,.gif,.bmp,image/*',
    multiple: true,
    label: 'Choose images (AVIF, JXL, JPG, PNG, WebP, HEIC)',
    hint: 'or drop / take a photo — batch conversion runs 100% locally in WebAssembly',
    onFiles: (files) => handleFiles(files),
  });

  syncControls();

  root.replaceChildren(
    card(null, stack(picker, prog, live)),
    card('Output Format & Quality', stack(
      field('Convert to', fmtSeg),
      losslessTog,
      qSlider,
      speedSlider,
      effortSlider,
      field('Resize (optional)', resizeSel),
      note('AVIF and JPEG XL produce dramatically smaller photos than JPG/PNG while keeping sharp detail and transparency. Decode any .avif or .jxl file back to JPG, PNG or WebP anytime — everything stays on your device.', 'info'),
    )),
    resultsCard,
  );

  return () => {
    picker.camera.dispose();
  };
};
