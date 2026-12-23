// Any-Format Image Converter (potentials #39 — Images, PC + mobile).
// Powered by official ImageMagick 7.1 WebAssembly (@imagemagick/magick-wasm, Apache-2.0, 278 formats)
// running lazily in a dedicated Web Worker — opens PSD, multi-page TIFF, TGA, BMP, ICO, DDS, HDR, QOI,
// PPM, PCX, XBM, HEIC, AVIF, JXL, PNG, JPG, WebP, GIF & camera photos; converts to 16 formats including
// multi-page TIFF -> PDF, page extraction, batch ZIP export, and multi-file merge -> PDF / TIFF.
import {
  h, card, stack, grid2, field, row, select, segmented, button, toggle, progress,
  downloadBlob, toast, fmtBytes, errMsg,
  type Mount,
} from '../ui';
import { imagePicker } from '../lib/imgtools';
import {
  TARGET_FORMATS, TARGET_BY_ID, IMGCONV_ACCEPT, DEFAULT_IMGCONV_OPTIONS,
  buildZipBundle, fmtSavings, makeSampleMultiPageTiff, makeSampleTga,
  type TargetFormatId, type MultiPageMode, type ImgConvOptions, type ImgConvResult,
} from '../lib/imgconv';
import './imgconv.css';

interface QueuedFile {
  id: number;
  name: string;
  bytes: Uint8Array;
  status: 'pending' | 'working' | 'done' | 'error';
  result?: ImgConvResult;
  error?: string;
}

export const mount: Mount = (root) => {
  let opts: ImgConvOptions = { ...DEFAULT_IMGCONV_OPTIONS };
  let items: QueuedFile[] = [];
  let nextId = 1;
  let busy = false;
  let unmounted = false;

  const live = h('div', { class: 'ic-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  const picker = imagePicker({
    accept: IMGCONV_ACCEPT,
    multiple: true,
    label: 'Choose images (PSD, TIFF, TGA, BMP, ICO, DDS, HDR, QOI, PNG, JPG…)',
    hint: 'Powered by ImageMagick 7 WebAssembly locally — supports multi-page TIFF → PDF, Photoshop PSD, and 200+ formats',
    onFiles: (files) => void addFiles(files),
  });

  const sampleBar = h('div', { class: 'ic-samples', role: 'group', 'aria-label': 'Sample exotic files' },
    h('span', { class: 'muted small ic-samples-lbl' }, 'Try a sample:'),
    button('2-page TIFF (.tiff)', () => void addSample('tiff'), { small: true, variant: 'ghost' }),
    button('32-bit Transparent TGA (.tga)', () => void addSample('tga'), { small: true, variant: 'ghost' }),
  );

  // ---- Format & Conversion Options Card
  const fmtSel = h('select', { class: 'input', 'aria-label': 'Output format' }) as HTMLSelectElement;
  const groups: Array<{ label: string; key: 'web' | 'doc' | 'legacy' }> = [
    { label: 'Web & Photos', key: 'web' },
    { label: 'Documents & Multi-Page', key: 'doc' },
    { label: 'Design, Game & Legacy', key: 'legacy' },
  ];
  for (const g of groups) {
    const og = h('optgroup', { label: g.label });
    for (const spec of TARGET_FORMATS.filter((f) => f.group === g.key)) {
      const opt = h('option', { value: spec.id }, spec.label) as HTMLOptionElement;
      if (spec.id === opts.target) opt.selected = true;
      og.appendChild(opt);
    }
    fmtSel.appendChild(og);
  }
  fmtSel.addEventListener('change', () => {
    opts.target = fmtSel.value as TargetFormatId;
    syncOptionVisibility();
  });

  const qualVal = h('span', { class: 'mono small ic-val' }, `${opts.quality}%`);
  const qualRange = h('input', {
    type: 'range',
    class: 'range',
    min: '20',
    max: '100',
    step: '1',
    value: String(opts.quality),
    'aria-label': 'Output quality',
  }) as HTMLInputElement;
  qualRange.addEventListener('input', () => {
    opts.quality = Number(qualRange.value);
    qualVal.textContent = `${opts.quality}%`;
  });
  const qualWrap = h('div', { class: 'ic-slider' },
    h('div', { class: 'ic-slider-head' }, h('span', { class: 'small' }, 'Quality'), qualVal),
    qualRange,
  );

  const maxSideSel = select<string>(
    [['0', 'Keep original size'], ['512', 'Max 512 px'], ['1024', 'Max 1024 px'], ['1920', 'Max 1920 px'], ['3840', 'Max 3840 px (4K)']],
    '0',
    (v) => { opts.maxSide = Number(v); },
    'Maximum side resize',
  );

  const mpSeg = segmented<MultiPageMode>(
    [['auto', 'Smart (PSD flat, TIFF all)'], ['all', 'All pages / layers'], ['first', 'First frame only']],
    'auto',
    (v) => { opts.multiPage = v; },
  );

  const bgInput = h('input', {
    type: 'color',
    class: 'ic-color',
    value: opts.bgColor,
    'aria-label': 'Transparency matte background color',
    oninput: () => { opts.bgColor = bgInput.value; },
  }) as HTMLInputElement;

  const flattenCb = toggle('Flatten transparency onto matte color', opts.flattenAlpha, (v) => {
    opts.flattenAlpha = v;
    syncOptionVisibility();
  });
  const stripCb = toggle('Strip EXIF / metadata profiles', opts.stripMetadata, (v) => {
    opts.stripMetadata = v;
  });

  const matteRow = h('div', { class: 'ic-matte-row' },
    h('span', { class: 'small muted' }, 'Matte background:'),
    bgInput,
  );

  const icoHint = h('div', { class: 'muted small' }, 'Windows .ico automatically fits within 256 × 256 px.');
  icoHint.hidden = true;

  function syncOptionVisibility() {
    const spec = TARGET_BY_ID[opts.target];
    qualWrap.hidden = !spec.supportsQuality;
    matteRow.hidden = spec.supportsAlpha && !opts.flattenAlpha;
    icoHint.hidden = opts.target !== 'ICO';
  }
  syncOptionVisibility();

  const btnReconvert = button('Re-convert all with these settings', () => void reconvertAll(), { variant: 'primary', icon: 'RefreshCw', small: true });
  const btnZip = button('Download all (.zip)', () => downloadAllZip(), { icon: 'FolderArchive', small: true });
  const btnMergePdf = button('Merge all → 1 PDF', () => void mergeAll('PDF'), { icon: 'FileText', small: true });
  const btnMergeTiff = button('Merge all → 1 TIFF', () => void mergeAll('TIFF'), { icon: 'Layers', small: true });
  const btnClear = button('Clear list', () => {
    items = [];
    renderList();
    workspace.hidden = true;
    toast('Cleared queue', 'ok');
  }, { variant: 'ghost', icon: 'Trash2', small: true });

  const prog = progress();

  const optCard = card('Conversion Settings', stack(
    grid2(field('Target format', fmtSel), field('Resize (optional)', maxSideSel)),
    qualWrap,
    field('Multi-page / PSD layers', mpSeg),
    grid2(flattenCb, stripCb),
    matteRow,
    icoHint,
    prog,
    h('div', { class: 'ic-actions' }, btnReconvert, btnZip, btnMergePdf, btnMergeTiff, btnClear),
  ));

  const listEl = h('div', { class: 'ic-list' });
  const resultsCard = card('Converted Files', listEl);

  const workspace = stack(resultsCard);
  workspace.hidden = true;

  function updateButtons() {
    const readyOutputs = items.flatMap((it) => it.result?.outputs || []);
    btnReconvert.disabled = busy || items.length === 0;
    btnZip.disabled = busy || readyOutputs.length === 0;
    btnMergePdf.disabled = busy || items.length === 0;
    btnMergeTiff.disabled = busy || items.length === 0;
    btnClear.disabled = busy || items.length === 0;
    btnZip.hidden = readyOutputs.length < 2;
    btnMergePdf.hidden = items.length < 2;
    btnMergeTiff.hidden = items.length < 2;
  }

  function renderList() {
    updateButtons();
    if (!items.length) {
      listEl.replaceChildren();
      return;
    }
    listEl.replaceChildren(...items.map((it) => {
      const thumb = h('canvas', { class: 'ic-thumb', width: '72', height: '72', 'aria-hidden': 'true' }) as HTMLCanvasElement;
      if (it.result?.preview) {
        thumb.width = it.result.preview.width;
        thumb.height = it.result.preview.height;
        const c2 = thumb.getContext('2d');
        if (c2) {
          c2.putImageData(
            new ImageData(new Uint8ClampedArray(it.result.preview.rgba), it.result.preview.width, it.result.preview.height),
            0, 0,
          );
        }
      }

      const badges: HTMLElement[] = [];
      if (it.status === 'working' || it.status === 'pending') {
        badges.push(h('span', { class: 'ic-badge' }, 'Converting in ImageMagick WASM…'));
      } else if (it.status === 'error') {
        badges.push(h('span', { class: 'ic-badge ic-badge-err' }, it.error || 'Conversion failed'));
      } else if (it.result) {
        const r = it.result;
        const totalOutBytes = r.outputs.reduce((a, o) => a + o.bytes.length, 0);
        badges.push(h('span', { class: 'ic-badge ic-badge-ok' }, `${r.sourceFormat} → ${opts.target}`));
        badges.push(h('span', { class: 'ic-badge' }, `${r.sourceWidth} × ${r.sourceHeight} px`));
        if (r.sourcePages > 1) badges.push(h('span', { class: 'ic-badge' }, `${r.sourcePages} pages/layers`));
        badges.push(h('span', { class: 'ic-badge' }, `${fmtBytes(it.bytes.length)} → ${fmtBytes(totalOutBytes)} (${fmtSavings(it.bytes.length, totalOutBytes)})`));
        badges.push(h('span', { class: 'ic-badge' }, `${r.ms} ms`));
      }

      const dlButtons = (it.result?.outputs || []).map((out, idx) =>
        button(
          it.result!.outputs.length > 1 ? `Page ${idx + 1} (${fmtBytes(out.bytes.length)})` : `Download ${out.name}`,
          () => downloadBlob(new Blob([out.bytes as BlobPart], { type: out.mime }), out.name),
          { small: true, variant: idx === 0 ? 'primary' : 'secondary', icon: 'Download' },
        ),
      );

      const rmBtn = button('Remove', () => {
        items = items.filter((x) => x.id !== it.id);
        renderList();
        if (!items.length) workspace.hidden = true;
      }, { small: true, variant: 'ghost', icon: 'X' });

      return h('div', { class: 'ic-item' },
        h('div', { class: 'ic-thumb-wrap' }, thumb),
        h('div', { class: 'ic-item-body' },
          h('div', { class: 'ic-item-head' },
            h('strong', { class: 'ic-item-name' }, it.name),
            rmBtn,
          ),
          h('div', { class: 'ic-badges' }, ...badges),
          dlButtons.length ? h('div', { class: 'ic-dl-row' }, ...dlButtons) : null,
        ),
      );
    }));
  }

  async function runQueue(targets: QueuedFile[]) {
    if (!targets.length) return;
    busy = true;
    workspace.hidden = false;
    renderList();
    let okCount = 0;
    try {
      const client = await import('../lib/imgconv-client');
      for (let i = 0; i < targets.length; i++) {
        if (unmounted) return;
        const it = targets[i];
        it.status = 'working';
        it.error = undefined;
        prog.set(i / targets.length, `Converting ${it.name} (${i + 1}/${targets.length})…`);
        renderList();
        try {
          it.result = await client.convertAnyImage(it.bytes, it.name, { ...opts });
          it.status = 'done';
          okCount++;
        } catch (e) {
          it.status = 'error';
          it.result = undefined;
          it.error = errMsg(e);
        }
        renderList();
      }
      if (okCount > 0) {
        const msg = `Converted ${okCount} of ${targets.length} file${targets.length === 1 ? '' : 's'} to ${opts.target}.`;
        toast(msg, okCount === targets.length ? 'ok' : 'info');
        announce(msg);
      } else {
        toast(targets[0]?.error || 'Conversion failed.', 'err');
        announce(targets[0]?.error || 'Conversion failed.');
      }
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      prog.done();
      busy = false;
      renderList();
    }
  }

  async function addFiles(files: File[]) {
    const added: QueuedFile[] = [];
    for (const f of files) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const q: QueuedFile = { id: nextId++, name: f.name, bytes, status: 'pending' };
      items.push(q);
      added.push(q);
    }
    if (added.length) await runQueue(added);
  }

  async function addSample(kind: 'tiff' | 'tga') {
    const bytes = kind === 'tiff' ? makeSampleMultiPageTiff(128, 96) : makeSampleTga(128, 128);
    const name = kind === 'tiff' ? 'sample-2page.tiff' : 'sample-badge.tga';
    const q: QueuedFile = { id: nextId++, name, bytes, status: 'pending' };
    items.push(q);
    await runQueue([q]);
  }

  async function reconvertAll() {
    if (!items.length || busy) return;
    await runQueue([...items]);
  }

  function downloadAllZip() {
    const all = items.flatMap((it) => it.result?.outputs || []);
    if (!all.length) return;
    const zip = buildZipBundle(all.map((o) => ({ name: o.name, bytes: o.bytes })));
    const name = `converted-${opts.target.toLowerCase()}.zip`;
    downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), name);
    toast(`Saved ${name} (${all.length} files)`, 'ok');
  }

  async function mergeAll(target: 'PDF' | 'TIFF') {
    if (!items.length || busy) return;
    busy = true;
    updateButtons();
    prog.set(0.3, `Merging ${items.length} files into one multi-page ${target}…`);
    try {
      const client = await import('../lib/imgconv-client');
      const res = await client.mergeImagesMultiPage(
        items.map((it) => ({ bytes: it.bytes, name: it.name })),
        target,
        opts,
      );
      const outName = `merged-${res.pages}pages.${res.ext}`;
      downloadBlob(new Blob([res.bytes as BlobPart], { type: res.mime }), outName);
      toast(`Saved ${outName} (${res.pages} pages, ${fmtBytes(res.bytes.length)})`, 'ok');
      announce(`Merged ${res.pages} pages into ${outName}.`);
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      prog.done();
      busy = false;
      updateButtons();
    }
  }

  root.replaceChildren(
    card(null, stack(picker, sampleBar, live)),
    optCard,
    workspace,
  );

  return () => {
    unmounted = true;
  };
};
