// Stock Counter (potentials #141; group 1 — owner, 17 Dec 2026, "build out the rest"): point the camera (the phone's
// back camera, or a PC's webcam) at a shop's or a godown's goods and each barcode is counted; edits by tap; a list to
// save as Excel or CSV for the stock-taking. Codes are read by zxing-wasm; the Excel / CSV is sheet.wasm. A catalogue
// (code → name) can be loaded so known codes show their name. Nothing leaves the device. PC + mobile (a webcam too).
import { h, card, field, stack, note, button, input, filePicker, downloadBlob, shareOrDownload, toast, segmented, type Mount } from '../ui';
import { cameraError } from '../lib/camera';
import { onLeave } from '../lifecycle';
import { sheetEngine } from '../wasm/sheet';
import { readSpreadsheet, rowsAsText } from '../lib/sheetdata';
import * as SC from '../lib/stockcount';
import type { Item } from '../lib/stockcount';
import './stockcount.css';

type Sort = 'last' | 'name' | 'code' | 'count';
let keptBeep = true, keptSort: Sort = 'last';

export const mount: Mount = (root, ctx) => {
  let stream: MediaStream | null = null, timer = 0, busy = false, gone = false;
  let items: Item[] = [];
  let names = new Map<string, string>();        // code → name, from a loaded catalogue
  const lastSeen = new Map<string, number>();    // the scan debounce
  let ac: AudioContext | null = null;
  let zxReady: Promise<void> | null = null;

  const video = h('video', { class: 'sc-video', playsinline: true, muted: true, autoplay: true }) as HTMLVideoElement;
  const feedback = h('div', { class: 'sc-feedback', role: 'status', 'aria-live': 'polite' }, 'Point the camera at a barcode.');
  const totals = h('div', { class: 'sc-totals', role: 'status', 'aria-live': 'polite' });
  const tableWrap = h('div', { class: 'sc-table-wrap' });

  const zx = () => (zxReady ||= import('zxing-wasm/full').then(async ({ prepareZXingModule }) => {
    const url = (await import('zxing-wasm/full/zxing_full.wasm?url')).default;
    await prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? url : prefix + p) }, fireImmediately: true });
  }));
  const readBarcodes = async (src: ImageData | Blob, max: number) => (await import('zxing-wasm/full')).readBarcodes(src, { tryHarder: true, maxNumberOfSymbols: max });

  function beepVibrate() {
    navigator.vibrate?.(50);
    if (!keptBeep) return;
    try {
      ac ||= new (window.AudioContext || (window as any).webkitAudioContext)();
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.0001;
      o.connect(g); g.connect(ac.destination); const t = ac.currentTime;
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.start(t); o.stop(t + 0.13);
    } catch { /* no sound is no reason to stop counting */ }
  }

  function render() {
    items.sort((a, b) =>
      keptSort === 'name' ? (a.name || a.code).localeCompare(b.name || b.code)
      : keptSort === 'code' ? a.code.localeCompare(b.code)
      : keptSort === 'count' ? b.count - a.count || b.last - a.last
      : b.last - a.last || b.count - a.count);
    tableWrap.innerHTML = '';
    if (!items.length) { tableWrap.append(h('p', { class: 'muted small' }, 'No items yet — scan a barcode, or add a code by hand.')); totals.textContent = ''; return; }
    const body = h('tbody');
    for (const it of items) {
      const nm = input({ value: it.name, placeholder: '(no name)', attrs: { 'aria-label': `Name for ${it.code}`, class: 'sc-name' }, onChange: (v) => { it.name = v.trim(); } });
      const cnt = input({ type: 'number', value: it.count, min: 0, step: 1, attrs: { 'aria-label': `Count for ${it.name || it.code}`, class: 'sc-count' }, onChange: (v) => { it.count = Math.max(0, Math.round(+v || 0)); updateTotals(); } });
      const dec = button('−', () => { it.count = Math.max(0, it.count - 1); cnt.value = String(it.count); updateTotals(); }, { small: true, variant: 'ghost', title: `One fewer ${it.name || it.code}` });
      const inc = button('+', () => { it.count += 1; cnt.value = String(it.count); it.last = Date.now(); updateTotals(); }, { small: true, title: `One more ${it.name || it.code}` });
      const rm = button('', () => { items = items.filter((x) => x !== it); render(); }, { icon: 'Trash2', small: true, variant: 'ghost', title: `Remove ${it.name || it.code}` });
      body.append(h('tr', null,
        h('td', { class: 'sc-codecell' }, h('span', { class: 'sc-code' }, it.code), h('span', { class: 'muted small' }, SC.formatName(it.format))),
        h('td', null, nm),
        h('td', { class: 'sc-countcell' }, dec, cnt, inc),
        h('td', { class: 'sc-when muted small' }, SC.fmtWhen(it.last)),
        h('td', null, rm)));
    }
    tableWrap.append(h('table', { class: 'tbl sc-table' },
      h('thead', null, h('tr', null, h('th', null, 'Barcode'), h('th', null, 'Name'), h('th', null, 'Count'), h('th', null, 'Last'), h('th', null, ''))), body));
    updateTotals();
  }
  function updateTotals() {
    const n = items.length, c = SC.totalCount(items);
    totals.textContent = n ? `${n} item${n === 1 ? '' : 's'} · ${c} scanned in all` : '';
  }

  function counted(code: string, format: string, n: number) {
    SC.bump(items, code, format, n, Date.now(), names);
    const it = items.find((x) => x.code === code)!;
    feedback.textContent = `${it.name || code} — ${it.count}`;
    feedback.classList.remove('sc-flash'); void feedback.offsetWidth; feedback.classList.add('sc-flash');
    beepVibrate();
    render();
  }

  const loop = async () => {
    if (!stream || busy || gone || video.readyState < 2 || !video.videoWidth) return;
    busy = true;
    try {
      const c = new OffscreenCanvas(video.videoWidth, video.videoHeight), g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(video, 0, 0);
      const res = (await readBarcodes(g.getImageData(0, 0, c.width, c.height), 6)).filter((r: any) => r.isValid !== false && r.text);
      if (gone) return;
      const here = res.map((r: any) => r.text);
      const fmt = new Map(res.map((r: any) => [r.text, r.format]));
      for (const code of SC.toCount(here, lastSeen, Date.now())) counted(code, fmt.get(code) || '', 1);
    } catch { /* one unreadable frame is no reason to stop */ }
    finally { busy = false; }
  };
  const stop = () => { clearInterval(timer); timer = 0; stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; startBtn.hidden = false; stopBtn.hidden = true; };
  const start = async () => {
    stop();
    try {
      await zx();
      try { ac ||= new (window.AudioContext || (window as any).webkitAudioContext)(); } catch { /* */ } // opened in the tap (Safari)
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (gone) { stream.getTracks().forEach((t) => t.stop()); stream = null; return; }
      video.srcObject = stream;
      for (const t of stream.getVideoTracks()) t.addEventListener('ended', stop);
      timer = window.setInterval(loop, 220);
      startBtn.hidden = true; stopBtn.hidden = false;
      feedback.textContent = 'Scanning — hold each item in front of the camera.';
    } catch (e) { toast(cameraError(e, 'camera', 'add codes by hand, or scan a photo').message, 'err'); }
  };

  // scan a photo of a shelf (each distinct code in it +1)
  async function scanPhoto(f: File) {
    await zx();
    const r = (await readBarcodes(f, 12)).filter((x: any) => x.isValid !== false && x.text);
    if (gone) return;
    if (!r.length) { toast('No barcode found in that photo.', 'info'); return; }
    const seen = new Set<string>();
    for (const x of r as any[]) if (!seen.has(x.text)) { seen.add(x.text); counted(x.text, x.format || '', 1); }
    toast(`${seen.size} code${seen.size === 1 ? '' : 's'} from the photo.`, 'ok');
  }

  // add / type a code by hand (a damaged barcode)
  const codeBox = input({ placeholder: 'barcode', attrs: { 'aria-label': 'Type a barcode', class: 'sc-typebox' } });
  const nameBox = input({ placeholder: 'name (optional)', attrs: { 'aria-label': 'Name for this code', class: 'sc-typebox' } });
  const addTyped = () => {
    const code = codeBox.value.trim(); if (!code) { toast('Type a barcode first.', 'info'); return; }
    const it = SC.bump(items, code, '', 1, Date.now(), names);
    if (nameBox.value.trim() && !it.name) it.name = nameBox.value.trim();
    codeBox.value = ''; nameBox.value = '';
    feedback.textContent = `${it.name || code} — ${it.count}`; render();
  };
  codeBox.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); addTyped(); } });

  // load a catalogue (code → name); optionally list every catalogue item at 0 for a full stock-take
  const catStatus = h('div', { class: 'muted small', 'aria-live': 'polite' });
  async function loadCatalogue(f: File, prefill: boolean) {
    try {
      const sh = await sheetEngine();
      const r = readSpreadsheet(new Uint8Array(await f.arrayBuffer()), f.name, sh);
      const rows = rowsAsText(r.book.sheets[0]?.rows ?? []);
      names = SC.parseCatalogue(rows);
      if (gone) return;
      for (const it of items) if (!it.name && names.has(it.code)) it.name = names.get(it.code)!;
      if (prefill) { const now = 0; for (const [code, name] of names) if (!items.find((x) => x.code === code)) items.push({ code, format: '', name, count: 0, last: now }); }
      catStatus.textContent = `${names.size} name${names.size === 1 ? '' : 's'} loaded${prefill ? ' and listed (count 0) — scan to fill them in' : ' — known codes will show their name'}.`;
      render();
    } catch (e) { toast(`Could not read that list: ${e instanceof Error ? e.message : String(e)}`, 'err'); }
  }
  let prefillCat = false;
  const prefillToggle = h('label', { class: 'sc-check' }, h('input', { type: 'checkbox', onchange: (e: Event) => { prefillCat = (e.target as HTMLInputElement).checked; } }), ' list every item at 0 (a full stock-take)');

  // export
  async function save(kind: 'xlsx' | 'csv') {
    if (!items.length) { toast('Nothing to save yet.', 'info'); return; }
    const base = 'stock-' + new Date().toISOString().slice(0, 10);
    const sh = await sheetEngine();
    if (kind === 'xlsx') {
      const bytes = sh.xlsx({ sheets: [{ name: 'Stock', rows: SC.exportRows(items) as any }] }, { numbers: true, header: true });
      await shareOrDownload(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), base + '.xlsx');
    } else {
      const csv = '\ufeff' + sh.csvWrite(SC.exportText(items));
      await shareOrDownload(new Blob([csv], { type: 'text/csv' }), base + '.csv');
    }
  }

  const startBtn = button('Start camera', start, { variant: 'primary', icon: 'ScanBarcode' });
  const stopBtn = button('Stop', stop, { icon: 'Square' }); stopBtn.hidden = true;
  const sortSeg = segmented<Sort>([['last', 'Last scanned'], ['count', 'Count'], ['name', 'Name'], ['code', 'Barcode']], keptSort, (v) => { keptSort = v; render(); });
  const beepBox = h('input', { type: 'checkbox', checked: keptBeep, onchange: (e: Event) => { keptBeep = (e.target as HTMLInputElement).checked; } });
  const photoPick = filePicker({ accept: 'image/*', compact: true, label: 'Scan a photo of a shelf', capture: ctx.isMobile ? 'environment' : undefined, onFiles: ([f]) => scanPhoto(f) });

  render();
  root.append(stack(
    card(null,
      h('div', { class: 'sc-camwrap' }, video, h('div', { class: 'sc-frame' })),
      feedback,
      h('div', { class: 'actions inline' }, startBtn, stopBtn, h('label', { class: 'sc-check' }, beepBox, ' beep')),
      h('p', { class: 'muted small' }, 'Hold each item so its barcode fills the frame. Each is counted once; lift it away and bring the next. ' + (ctx.isMobile ? 'Uses the back camera.' : 'Uses the webcam.'))),
    card('Add a code by hand', h('div', { class: 'sc-typerow' }, codeBox, nameBox, button('Add', addTyped, { icon: 'Plus' })),
      h('p', { class: 'muted small' }, 'For a torn or unreadable barcode — type its number (and a name), Enter to add.')),
    card('The count', h('div', { class: 'sc-toolbar' }, field('Sort by', sortSeg)), totals, tableWrap,
      h('div', { class: 'actions inline' },
        button('Save as Excel', () => void save('xlsx'), { icon: 'Download', variant: 'primary' }),
        button('Save as CSV', () => void save('csv'), { icon: 'Download' }),
        button('Clear all', () => { if (items.length) { items = []; names = new Map(); lastSeen.clear(); render(); feedback.textContent = 'Cleared.'; } }, { icon: 'Trash2', variant: 'ghost' }))),
    card('Scan a photo of a shelf', photoPick,
      h('p', { class: 'muted small' }, 'Every barcode in the photo is counted once — good for a shelf at a glance.')),
    card('A catalogue (optional)',
      filePicker({ accept: '.csv,.tsv,.txt,.xlsx,.xls,.ods', compact: true, label: 'Load a list (code, name)', hint: 'CSV or Excel', onFiles: ([f]) => loadCatalogue(f, prefillCat) }),
      prefillToggle, catStatus,
      h('p', { class: 'muted small' }, 'A spreadsheet with a barcode column and a name column: known codes then show their name as you scan.')),
    note('Everything happens on this device — nothing leaves it. Reads EAN / UPC, Code 128 / 39 / 93, ITF, Codabar, Data Matrix, QR and more. The count is kept while the page is open; save it as Excel or CSV to keep it.', 'info')));

  onLeave('stockcount-cam', stop);
  return () => { gone = true; stop(); try { ac?.close(); } catch { /* */ } };
};
