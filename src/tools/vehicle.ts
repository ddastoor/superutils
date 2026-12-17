// Vehicle Number → RTO (potentials #127; group 1 of the suggested order — owner, 17 Dec 2026, "build out the rest"):
// photograph a number plate → the registration read off it → which state and RTO office registered it, the series and
// the number, in plain words — for a plate you have seen on the road or in a photo. The plate is read by the OCR's
// camera-helper path (src/lib/snaptext.ts); a line Tesseract was unsure of is read again by PaddleOCR
// (src/lib/snapsecond.ts); the reading itself — state, RTO, series, Bharat series, a Delhi class letter, the old codes
// — is the Number Detective's engine (devcore-ids.wasm). Nothing leaves the device. PC and phones.
import { h, card, field, stack, note, button, input, progress, clear, toast, copy, errMsg, type Mount } from '../ui';
import { imageInput } from '../lib/imgtools';
import type { Img } from '../wasm/imgproc';
import { devcore, type Devcore } from '../wasm/devcore';
import type { Answer, Reading } from '../lib/numcheck';
import { candidates, cleanPlate, plateScore, alnum } from '../lib/vehicle';
import { linesOf, SNAP_READ, type Line } from '../lib/snaptext';
import './vehicle.css';

// made-up plates to try (no photo needed): a private plate, a Delhi class letter, the Bharat series, an old state code
const EXAMPLES = ['MH 12 DE 3456', 'DL 1C AA 1234', '22 BH 1234 AB', 'OR 02 K 1234'];
// what was typed, kept while the page is open (another tab and back)
let kept = '';

export const mount: Mount = (root) => {
  let engine: Devcore | null = null, loading: Promise<Devcore> | null = null, seq = 0, timer = 0, gone = false, reads = 0;
  const prog = progress();
  const status0 = h('div', { class: 'muted small', 'aria-live': 'polite' });

  const plateBox = input({ value: kept, placeholder: 'e.g. MH 12 DE 3456', attrs: { 'aria-label': 'Vehicle registration number', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '16' } });
  plateBox.classList.add('veh-input', 'mono');
  const result = h('div', { class: 'veh-result' });
  result.hidden = true;
  const whatRead = h('details', { class: 'veh-read' });
  whatRead.hidden = true;

  const load = () => (loading ||= devcore('ids').then((d) => { engine = d; return d; }).catch((e) => { loading = null; throw e; }));

  function vehicleReading(text: string): Reading | null {
    // feed the alphanumerics only, so a plate is one code — "DL …" with a space is otherwise read as a driving-licence label
    const code = alnum(text);
    if (!engine || !code) return null;
    try { return engine.json<Answer>('ids', { text: code }).readings.find((r) => r.kind === 'vehicle') ?? null; }
    catch (e) { engine = null; loading = null; toast(`The reading could not be made: ${errMsg(e)}`, 'err'); return null; }
  }

  // ---------------------------------------------------------------- the result, shown
  function draw(r: Reading | null, typed: string) {
    clear(result);
    whatRead.hidden = lines.length === 0;
    if (!typed.trim()) { result.hidden = true; return; }
    result.hidden = false;
    if (!r) {
      result.append(note('That does not read as a vehicle registration. An Indian number plate is two letters for the state, the RTO number, up to three letters and up to four digits — for example MH 12 DE 3456. Check the letters above (0/O, 1/I, 8/B are easy to misread), or type it again.', 'warn'));
      return;
    }
    const kv = h('div', { class: 'kv veh-kv' }, ...r.fields.flatMap(([l, v]) => [h('div', { class: 'veh-k' }, l), h('div', { class: 'veh-v' }, v)]));
    result.append(h('div', null,
      h('div', { class: 'veh-plate', role: 'status' }, h('span', { class: 'mono' }, r.value),
        button('Copy', () => copy(r.value), { small: true, variant: 'ghost', icon: 'Copy' })),
      h('p', { class: 'veh-summary' }, r.summary),
      kv,
      r.notes.length ? h('ul', { class: 'veh-notes' }, ...r.notes.map((n) => h('li', null, n))) : null,
      h('p', { class: 'muted small' }, 'This tab reads the plate and names the state and RTO office. Whose vehicle it is, the make and the details are on the government’s ',
        h('a', { href: 'https://parivahan.gov.in/', target: '_blank', rel: 'noopener noreferrer' }, 'Parivahan (VAHAN)'),
        ' service or the mParivahan app — nothing is sent there from here.')));
  }

  let lines: string[] = [];

  // typed / edited by hand → parse at once (debounced); loads the engine on the first number
  async function fromText() {
    kept = plateBox.value;
    const my = ++seq;
    const t = plateBox.value;
    if (!t.trim()) { draw(null, t); status0.textContent = ''; return; }
    if (!engine) {
      status0.textContent = 'Getting the reader ready…';
      try { await load(); } catch (e) { if (my === seq && !gone) status0.textContent = `The reader could not be fetched: ${errMsg(e)}. Type again to try once more.`; return; }
      if (my !== seq || gone) return;
      status0.textContent = '';
    }
    draw(vehicleReading(t), t);
  }
  plateBox.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(fromText, 150); });

  // ---------------------------------------------------------------- from a photo
  async function run(img: Img) {
    const my = ++seq, stale = () => gone || my !== seq;
    status0.textContent = '';
    root.setAttribute('aria-busy', 'true');
    try {
      prog.set(null, 'Reading the number plate…');
      const { readPage, secondWords } = await import('../lib/readpage');
      const reading = await readPage(img, {
        lang: 'eng', ...SNAP_READ, stale,
        onProgress: (p, s) => { if (!stale()) prog.set(/recogn/i.test(s) ? p : null, /recogn/i.test(s) ? `Reading the number plate… ${Math.round(p * 100)} %` : 'Loading the text engine…'); },
        onSecond: (q) => { if (!stale()) { const w = secondWords(q); prog.set(w.p, w.text); } },
      });
      if (stale()) return;
      const ls: Line[] = reading ? linesOf(reading.r) : [];
      const texts = ls.map((l) => l.text);
      // a plate-looking line Tesseract was unsure of, read again by PaddleOCR — one letter wrong is another vehicle
      let again = 0;
      if (reading && reading.engine === 'tesseract') {
        const { secondLook, surer, leastConf, SURE } = await import('../lib/snapsecond');
        for (let i = 0; i < ls.length; i++) {
          if (stale()) return;
          const l = ls[i];
          if (plateScore(cleanPlate(l.text)) < 40 || l.text.includes('\t')) continue;
          if (leastConf(l) >= SURE) continue;
          const pl = await secondLook(reading.img, l, stale, (p, tx) => { if (!stale()) prog.set(p, tx); }, 'reading the plate again');
          if (stale() || !pl || pl.text === l.text) continue;
          if (await surer(pl.text, pl.score, l.text, leastConf(l))) { texts[i] = pl.text; again++; }
        }
      }
      if (stale()) return;
      prog.done();
      lines = texts;
      await load().catch(() => {});
      if (stale() || !engine) return;
      // the best candidate that reads as a vehicle; else the best plate-looking line, for the box to correct
      const cands = candidates(texts);
      let got: Reading | null = null, plate = '';
      for (const c of cands) { const r = vehicleReading(c); if (r) { got = r; plate = c; break; } }
      if (!got && cands.length) plate = cands[0];
      plateBox.value = plate;
      kept = plate;
      draw(got, plate);
      status0.textContent = got ? '' : plate ? 'Read, but not as a valid plate — check the letters above.' : 'No number plate was found — snap again, square on and close, so the plate fills the frame.';
      if (reading?.engine === 'paddle') status0.textContent = (status0.textContent ? status0.textContent + ' · ' : '') + 'the photo was soft: PaddleOCR read it.';
      else if (again) status0.textContent = (status0.textContent ? status0.textContent + ' · ' : '') + `${again === 1 ? 'a line' : `${again} lines`} read again by PaddleOCR.`;
    } catch (e) {
      prog.done();
      if (!stale()) toast(errMsg(e), 'err');
    } finally {
      if (!stale()) { root.removeAttribute('aria-busy'); root.dataset.reads = String(++reads); showRead(); }
    }
  }
  function showRead() {
    clear(whatRead);
    whatRead.hidden = lines.length === 0;
    whatRead.append(h('summary', null, 'What was read on the plate'), h('pre', { class: 'veh-pre' }, lines.join('\n') || '—'));
  }

  const pick = imageInput((img) => { void run(img); }, { label: 'Take or choose a photo of the number plate', instead: 'choose a photo instead', paste: true });

  const examples = h('div', { class: 'veh-examples', role: 'group', 'aria-label': 'Example plates to try' },
    h('span', { class: 'muted small' }, 'Try:'),
    ...EXAMPLES.map((v) => h('button', { type: 'button', class: 'chip chip-btn', onclick: () => { plateBox.value = v; kept = v; void fromText(); plateBox.focus(); } }, v)));

  root.append(stack(
    card(null, pick.el, prog, status0,
      h('p', { class: 'muted small' }, 'Hold the camera square on and close, so the number plate fills the frame and the characters are sharp. The registration is read, and the state and RTO office that issued it are shown.')),
    card('The registration',
      field('Number plate', plateBox),
      examples,
      result, whatRead),
    note('Everything happens on this device — the photo and the number never leave it. The state and RTO office come from the code; whose vehicle it is comes from the Parivahan (VAHAN) service, which you open yourself.', 'info')));

  if (plateBox.value.trim()) void fromText(); else showRead();
  return () => { gone = true; seq++; clearTimeout(timer); pick.dispose(); };
};
