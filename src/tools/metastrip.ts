// Metadata Remover (potentials #36) — Security, PC + mobile.
// Inspect and strip hidden metadata from PDF, Office (DOCX/XLSX/PPTX/ODT/ODS/ODP), video/audio (MP4/MOV/M4A/MP3/WAV/FLAC),
// and images (JPEG/PNG/WebP/GIF/TIFF/HEIC/AVIF) — single file or batch with before→after verification and ZIP download.
// Zero heavy downloads on open: ExifTool WASM and MuPDF WASM load lazily only when a dropped file needs them.
import {
  h, card, button, toggle, filePicker, note, clear, fmtBytes, downloadBlob, shareOrDownload,
  toast, errMsg, type Mount,
} from '../ui';
import {
  detectFileKind, formatInfoOf, buildReport, exiftoolStripArgs,
  inspectPdfWithMuPdf, stripPdfWithMuPdf,
  inspectOoxml, stripOoxml,
  inspectOdf, stripOdf,
  inspectMp3, stripMp3,
  inspectWav, stripWav,
  inspectFlac, stripFlac,
  cleanFileName, packCleanZip,
  type FileKind, type MetadataReport, type MetaTag, type RiskCategory,
} from '../lib/metastrip';
import { toDecimal } from '../lib/coords';
import './metastrip.css';

interface FileItem {
  id: number;
  file: File;
  bytes: Uint8Array;
  kind: FileKind;
  status: 'reading' | 'ready' | 'stripping' | 'done' | 'error';
  error?: string;
  report?: MetadataReport;
  cleanBytes?: Uint8Array;
  cleanName?: string;
  afterReport?: MetadataReport;
  filter: 'all' | RiskCategory | 'technical';
  expanded: boolean;
}

const CAT_LABELS: Record<RiskCategory | 'technical', string> = {
  location: 'Location',
  identity: 'Identity',
  device: 'Device / App',
  dates: 'Dates',
  embedded: 'Embedded',
  other: 'Other',
  technical: 'Technical',
};

const CAT_CLASS: Record<RiskCategory | 'technical', string> = {
  location: 'ms-cat-high',
  identity: 'ms-cat-high',
  device: 'ms-cat-med',
  dates: 'ms-cat-med',
  embedded: 'ms-cat-med',
  other: 'ms-cat-low',
  technical: 'ms-cat-tech',
};

export const mount: Mount = (root, ctx) => {
  let seq = 0;
  let gone = false;
  let keepPhotoColor = true;
  let items: FileItem[] = [];

  // Lazy loaders — zero heavy downloads on tab open
  const loadMuPdf = async () => (await import('../lib/pdf')).mupdf();
  const loadExifClient = () => import('../lib/exiftool-client');

  async function inspectBytes(bytes: Uint8Array, file: File, kind: FileKind): Promise<MetadataReport> {
    if (!bytes.length) throw new Error('The file is empty (0 bytes).');
    const info = formatInfoOf(kind);

    if (info.engine === 'mupdf') {
      const m = await loadMuPdf();
      const { tags, advisories } = inspectPdfWithMuPdf(bytes, m);
      return buildReport(kind, tags, advisories);
    }
    if (info.engine === 'ooxml') {
      const { tags, advisories } = inspectOoxml(bytes);
      return buildReport(kind, tags, advisories);
    }
    if (info.engine === 'odf') {
      const { tags, advisories } = inspectOdf(bytes);
      return buildReport(kind, tags, advisories);
    }
    if (info.engine === 'mp3') {
      const { tags, advisories } = inspectMp3(bytes);
      return buildReport(kind, tags, advisories);
    }
    if (info.engine === 'wav') {
      const { tags, advisories } = inspectWav(bytes);
      return buildReport(kind, tags, advisories);
    }
    if (info.engine === 'flac') {
      const { tags, advisories } = inspectFlac(bytes);
      return buildReport(kind, tags, advisories);
    }

    // Images, MP4/MOV/M4A, and inspect-only containers (OGG/MKV/WebM/AVI/BMP/other) → ExifTool WASM
    const safeName = file.name.includes('.') ? file.name : `${file.name || 'file'}.${info.ext}`;
    const safeFile = new File([bytes as BlobPart], safeName, { type: file.type || info.mime });
    const tags = await (await loadExifClient()).readPhotoTags(safeFile);
    return buildReport(kind, tags);
  }

  async function stripBytes(item: FileItem): Promise<Uint8Array> {
    const info = formatInfoOf(item.kind);
    if (info.engine === 'mupdf') {
      const m = await loadMuPdf();
      return stripPdfWithMuPdf(item.bytes, m);
    }
    if (info.engine === 'ooxml') return stripOoxml(item.bytes);
    if (info.engine === 'odf') return stripOdf(item.bytes);
    if (info.engine === 'mp3') return stripMp3(item.bytes);
    if (info.engine === 'wav') return stripWav(item.bytes);
    if (info.engine === 'flac') return stripFlac(item.bytes);
    if (info.engine === 'exiftool-image' || info.engine === 'exiftool-qt') {
      const args = exiftoolStripArgs(item.kind, { keepColorAndOrientation: keepPhotoColor });
      const safeName = item.file.name.includes('.') ? item.file.name : `${item.file.name || 'file'}.${info.ext}`;
      const safeFile = new File([item.bytes as BlobPart], safeName, { type: item.file.type || info.mime });
      return (await loadExifClient()).stripFileWithArgs(safeFile, args);
    }
    throw new Error(info.unsupported || 'Lossless stripping is not supported for this file format.');
  }

  // ---- Controls & layout containers ----
  const picker = filePicker({
    label: 'Drop files here or choose files',
    hint: 'PDF, Word / Excel / PowerPoint, ODT / ODS / ODP, MP4 / MOV / M4A, MP3 / WAV / FLAC, JPEG / PNG / WebP / GIF / TIFF / HEIC / AVIF — processed locally, nothing is uploaded',
    multiple: true,
    onFiles: (files) => void addFiles(files),
  });

  const keepTog = toggle(
    'Keep photo colour profile (ICC) and orientation so images stay upright with true colours',
    keepPhotoColor,
    (v) => { keepPhotoColor = v; },
  );

  const pickerCard = card(
    null,
    picker,
    h('div', { class: 'ms-opt-row' }, keepTog),
    h('div', { class: 'ms-formats muted small' },
      'Lossless scrubbing: PDF (MuPDF) · DOCX / XLSX / PPTX · ODT / ODS / ODP · MP4 / MOV / M4A · MP3 / WAV / FLAC · JPEG / PNG / WebP / GIF / TIFF / HEIC / AVIF. OGG / MKV / WebM / AVI are inspect-only (use FFmpeg tab to remux).',
    ),
  );

  const batchBar = h('div', { class: 'ms-batch-bar' });
  const statusRegion = h('div', { class: 'ms-live', role: 'status', 'aria-live': 'polite' });
  const listEl = h('div', { class: 'ms-list' });

  async function addFiles(files: File[]) {
    if (!files.length) return;
    const added: FileItem[] = [];
    for (const file of files) {
      const item: FileItem = {
        id: ++seq,
        file,
        bytes: new Uint8Array(0),
        kind: 'unknown',
        status: 'reading',
        filter: 'all',
        expanded: items.length === 0 && files.length === 1,
      };
      items.push(item);
      added.push(item);
    }
    render();

    for (const item of added) {
      if (gone) return;
      try {
        item.bytes = new Uint8Array(await item.file.arrayBuffer());
        item.kind = detectFileKind(item.bytes, item.file.name);
        item.report = await inspectBytes(item.bytes, item.file, item.kind);
        item.status = 'ready';
      } catch (e) {
        item.status = 'error';
        item.error = errMsg(e);
      }
      if (!gone) render();
    }
    if (!gone) {
      const ready = added.filter((x) => x.status === 'ready').length;
      const errs = added.length - ready;
      statusRegion.textContent = `Inspected ${added.length} file${added.length === 1 ? '' : 's'}${errs ? ` (${errs} could not be read)` : ''}.`;
    }
  }

  async function stripOne(item: FileItem, quiet = false) {
    if (!item.report?.stripSupported) return;
    item.status = 'stripping';
    item.error = undefined;
    render();
    try {
      const clean = await stripBytes(item);
      const info = formatInfoOf(item.kind);
      const cleanName = cleanFileName(item.file.name, info.ext);
      const cleanFile = new File([clean as BlobPart], cleanName, { type: item.file.type || info.mime });
      // Re-inspect stripped output to verify removal!
      const after = await inspectBytes(clean, cleanFile, item.kind);
      if (after.gps) {
        throw new Error('GPS location coordinates could not be removed from this file — do not share it.');
      }
      item.cleanBytes = clean;
      item.cleanName = cleanName;
      item.afterReport = after;
      item.status = 'done';
      if (!quiet) {
        const beforeN = item.report.privateTags.length;
        const afterN = after.privateTags.length;
        toast(`${cleanName}: ${beforeN} → ${afterN} identifying tags (${fmtBytes(clean.length)})`, 'ok');
      }
    } catch (e) {
      item.status = 'error';
      item.error = errMsg(e);
      if (!quiet) toast(item.error, 'err');
    }
    if (!gone) render();
  }

  async function stripAll() {
    const targets = items.filter((x) => x.status === 'ready' && x.report?.stripSupported);
    if (!targets.length) return;
    let okCount = 0;
    for (const item of targets) {
      if (gone) return;
      await stripOne(item, true);
      if (item.status === 'done') okCount++;
    }
    if (!gone) {
      const msg = `Stripped and verified ${okCount} of ${targets.length} file${targets.length === 1 ? '' : 's'}.`;
      statusRegion.textContent = msg;
      toast(msg, okCount === targets.length ? 'ok' : 'info');
    }
  }

  async function downloadOne(item: FileItem) {
    if (!item.cleanBytes || !item.cleanName) return;
    const info = formatInfoOf(item.kind);
    const blob = new Blob([item.cleanBytes as BlobPart], { type: item.file.type || info.mime });
    if (ctx.isMobile) await shareOrDownload(blob, item.cleanName);
    else downloadBlob(blob, item.cleanName);
  }

  function downloadAllZip() {
    const ready = items.filter((x) => x.status === 'done' && x.cleanBytes && x.cleanName);
    if (!ready.length) return;
    const zipBytes = packCleanZip(ready.map((x) => ({ name: x.cleanName!, bytes: x.cleanBytes! })));
    const blob = new Blob([zipBytes as BlobPart], { type: 'application/zip' });
    downloadBlob(blob, 'clean-files.zip');
    toast(`Downloaded clean-files.zip (${ready.length} files, ${fmtBytes(zipBytes.length)})`, 'ok');
  }

  function renderTagTable(item: FileItem, report: MetadataReport) {
    const priv = report.privateTags;
    const tech = report.technicalTags;
    const counts: Partial<Record<RiskCategory | 'technical', number>> = {};
    for (const t of priv) counts[t.category as RiskCategory] = (counts[t.category as RiskCategory] || 0) + 1;
    if (tech.length) counts.technical = tech.length;

    const filterBtns: HTMLElement[] = [
      h('button', {
        type: 'button',
        class: `ms-chip${item.filter === 'all' ? ' is-active' : ''}`,
        onClick: () => { item.filter = 'all'; render(); },
      }, `Identifying (${priv.length})`),
    ];
    for (const cat of ['location', 'identity', 'device', 'dates', 'embedded', 'other', 'technical'] as const) {
      if (!counts[cat]) continue;
      filterBtns.push(h('button', {
        type: 'button',
        class: `ms-chip${item.filter === cat ? ' is-active' : ''}`,
        onClick: () => { item.filter = cat; render(); },
      }, `${CAT_LABELS[cat]} (${counts[cat]})`));
    }

    const rows: MetaTag[] = item.filter === 'all'
      ? priv
      : item.filter === 'technical'
        ? tech
        : priv.filter((t) => t.category === item.filter);

    return h('div', { class: 'ms-tags-panel' },
      h('div', { class: 'ms-chip-row', role: 'group', 'aria-label': 'Filter metadata categories' }, ...filterBtns),
      rows.length === 0
        ? h('p', { class: 'muted small ms-empty-tags' },
            item.filter === 'all' ? 'No identifying metadata tags found in this file.' : 'No tags in this category.',
          )
        : h('div', { class: 'ms-table-wrap', tabindex: '0', role: 'region', 'aria-label': `Metadata tags for ${item.file.name}` },
            h('table', { class: 'ms-table' },
              h('thead', null, h('tr', null,
                h('th', null, 'Category'),
                h('th', null, 'Tag'),
                h('th', null, 'Value'),
              )),
              h('tbody', null, ...rows.map((t) => h('tr', null,
                h('td', null, h('span', { class: `ms-cat ${CAT_CLASS[t.category]}` }, CAT_LABELS[t.category])),
                h('td', { class: 'ms-tag-key' }, h('code', null, t.key)),
                h('td', { class: 'ms-tag-val' }, t.value),
              ))),
            ),
          ),
    );
  }

  function renderItem(item: FileItem): HTMLElement {
    const rep = item.report;
    const after = item.afterReport;
    const info = formatInfoOf(item.kind);

    let pillText = 'Inspecting…';
    let pillClass = 'ms-pill-info';
    if (item.status === 'stripping') { pillText = 'Stripping & verifying…'; pillClass = 'ms-pill-info'; }
    else if (item.status === 'error') { pillText = 'Error'; pillClass = 'ms-pill-err'; }
    else if (item.status === 'done' && after && rep) {
      const rem = after.privateTags.length;
      pillText = rem === 0 ? 'Verified clean (0 tags)' : `Stripped (${rem} remaining)`;
      pillClass = rem === 0 ? 'ms-pill-ok' : 'ms-pill-warn';
    } else if (rep) {
      if (!rep.stripSupported) {
        pillText = `Inspect only · ${rep.privateTags.length} tag${rep.privateTags.length === 1 ? '' : 's'}`;
        pillClass = 'ms-pill-info';
      } else if (rep.privateTags.length === 0) {
        pillText = 'Clean (0 identifying tags)';
        pillClass = 'ms-pill-ok';
      } else {
        pillText = `${rep.privateTags.length} identifying tag${rep.privateTags.length === 1 ? '' : 's'}`;
        pillClass = 'ms-pill-warn';
      }
    }

    const head = h('div', { class: 'ms-item-head' },
      h('div', { class: 'ms-item-meta' },
        h('strong', { class: 'ms-filename' }, item.file.name),
        h('div', { class: 'ms-sub muted small' },
          h('span', { class: 'ms-fmt-badge' }, rep?.formatLabel || info.label),
          h('span', null, fmtBytes(item.file.size)),
          rep ? h('span', null, rep.engineLabel) : null,
        ),
      ),
      h('span', { class: `ms-pill ${pillClass}` }, pillText),
    );

    const bodyParts: Array<HTMLElement | null> = [head];

    if (item.status === 'error' && item.error) {
      bodyParts.push(note(item.error, 'err'));
    }

    if (rep && item.status !== 'done') {
      if (rep.privateTags.length > 0) {
        bodyParts.push(note(
          h('div', null,
            h('strong', null, 'Hidden metadata found:'),
            h('ul', { class: 'ms-bullets' }, ...rep.summaryBullets.map((b) => h('li', null, b))),
            rep.gps ? h('div', { class: 'small' }, `GPS coordinates: ${toDecimal(rep.gps.lat)}, ${toDecimal(rep.gps.lon)}`) : null,
          ),
          'warn',
        ));
      } else if (item.status === 'ready') {
        bodyParts.push(note('No identifying metadata tags were detected in this file.', 'ok'));
      }
      if (!rep.stripSupported && rep.unsupportedReason) {
        bodyParts.push(note(rep.unsupportedReason, 'info'));
      }
      for (const adv of rep.advisories) bodyParts.push(note(adv, 'info'));
      if (rep.warning) bodyParts.push(note(`Inspector note: ${rep.warning}`, 'info'));
    }

    if (item.status === 'done' && rep && after && item.cleanBytes) {
      const beforeN = rep.privateTags.length;
      const afterN = after.privateTags.length;
      const delta = item.cleanBytes.length - item.bytes.length;
      const deltaText = delta < 0 ? `−${fmtBytes(-delta)}` : delta > 0 ? `+${fmtBytes(delta)}` : 'same size';
      bodyParts.push(note(
        h('div', { class: 'ms-audit' },
          h('strong', null, afterN === 0 ? 'Verified clean — ready to share' : 'Metadata scrubbed'),
          h('div', { class: 'ms-audit-stats' },
            h('span', null, `Before: ${beforeN} identifying tag${beforeN === 1 ? '' : 's'}`),
            h('span', null, `After: ${afterN} remaining`),
            h('span', null, `Size: ${fmtBytes(item.bytes.length)} → ${fmtBytes(item.cleanBytes.length)} (${deltaText})`),
          ),
        ),
        afterN === 0 ? 'ok' : 'warn',
      ));
      for (const adv of rep.advisories) bodyParts.push(note(adv, 'info'));
    }

    // Action row
    const actions: HTMLElement[] = [];
    if (item.status === 'ready' && rep?.stripSupported) {
      actions.push(button(
        rep.privateTags.length > 0 ? 'Strip metadata' : 'Scrub copy anyway',
        () => void stripOne(item),
        { variant: rep.privateTags.length > 0 ? 'primary' : 'secondary', icon: 'Eraser' },
      ));
    }
    if (item.status === 'done' && item.cleanBytes) {
      actions.push(button(
        ctx.isMobile ? 'Save / share clean file' : 'Download clean file',
        () => void downloadOne(item),
        { variant: 'primary', icon: 'Download' },
      ));
    }
    const activeReport = item.status === 'done' && after ? after : rep;
    if (activeReport) {
      const totalShown = activeReport.privateTags.length + activeReport.technicalTags.length;
      actions.push(button(
        item.expanded ? `Hide tags (${totalShown})` : `Inspect tags (${totalShown})`,
        () => { item.expanded = !item.expanded; render(); },
        { variant: 'secondary', small: true },
      ));
    }
    actions.push(button('Remove', () => {
      items = items.filter((x) => x.id !== item.id);
      render();
    }, { variant: 'secondary', small: true }));

    bodyParts.push(h('div', { class: 'ms-item-actions' }, ...actions));

    if (item.expanded && activeReport) {
      bodyParts.push(renderTagTable(item, activeReport));
    }

    return h('article', { class: 'card ms-item', 'data-kind': item.kind, 'data-status': item.status }, ...bodyParts);
  }

  function render() {
    clear(batchBar);
    clear(listEl);

    if (items.length > 0) {
      const strippable = items.filter((x) => x.status === 'ready' && x.report?.stripSupported);
      const stripped = items.filter((x) => x.status === 'done' && x.cleanBytes);
      const totalPriv = items.reduce((s, x) => s + (x.status === 'done' ? (x.afterReport?.privateTags.length ?? 0) : (x.report?.privateTags.length ?? 0)), 0);

      batchBar.append(
        h('div', { class: 'ms-batch-summary' },
          h('strong', null, `${items.length} file${items.length === 1 ? '' : 's'}`),
          h('span', { class: 'muted small' }, `${totalPriv} identifying tag${totalPriv === 1 ? '' : 's'} remaining · ${stripped.length} cleaned`),
        ),
        h('div', { class: 'ms-batch-actions' },
          strippable.length > 0
            ? button(`Strip all (${strippable.length})`, () => void stripAll(), { variant: 'primary', icon: 'Eraser' })
            : null,
          stripped.length >= 2
            ? button(`Download all as ZIP (${stripped.length})`, () => downloadAllZip(), { variant: 'primary', icon: 'Download' })
            : stripped.length === 1 && items.length > 1
              ? button('Download clean ZIP (1)', () => downloadAllZip(), { variant: 'secondary', icon: 'Download' })
              : null,
          button('Clear all', () => { items = []; statusRegion.textContent = ''; render(); }, { variant: 'secondary', small: true }),
        ),
      );
      batchBar.hidden = false;
    } else {
      batchBar.hidden = true;
    }

    for (const item of items) listEl.append(renderItem(item));
  }

  render();
  root.append(pickerCard, batchBar, statusRegion, listEl);

  return () => { gone = true; };
};
