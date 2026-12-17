// Medicine Expiry Check (potentials #125; group 1 of the suggested order — owner, 17 Dec 2026, "build out the rest"):
// photograph a medicine strip or bottle → its name, batch, expiry (and the make date and MRP where printed) read off
// the label, and whether it is expired or how long is left — in big letters and read aloud, for elders. The label is
// read by the OCR's camera-helper path (src/lib/snaptext.ts); a line with the expiry Tesseract was unsure of is read
// again by PaddleOCR (src/lib/snapsecond.ts); the dates and the verdict by src/lib/medicine.ts; the voice is the
// Text-to-Speech tab's (src/lib/sayer.ts). Mobile (the phone's back camera; a PC webcam too — the shared picker).
import { h, ic, card, field, stack, note, button, segmented, input, progress, clear, toast, errMsg, copy, actions, type Mount } from '../ui';
import { imageInput } from '../lib/imgtools';
import type { Img } from '../wasm/imgproc';
import { readMed, expiryStatus, expiryLabel, spoken, type Med, type ExpiryStatus } from '../lib/medicine';
import { linesOf, SNAP_READ, type Line } from '../lib/snaptext';
import { VOICES, voiceById, V, type Voice } from '../lib/voices';
import { sayer, type SayState } from '../lib/sayer';
import { screenOn } from '../lib/wakelock';
import { today } from '../lib/form';
import './medicine.css';

const EXP_HINT = /\b(?:exp|expiry|expy|use\s+(?:before|by)|best\s+(?:before|by))\b/i;
const SPEEDS: Array<[string, string]> = [['0.8', 'Slower'], ['1', 'Normal'], ['1.2', 'Faster']];
// kept while the page is open (not a new Settings section — that needs the owner's word); a device voice starts at once
let keptVoice = '', keptSpeed = '1';

export const mount: Mount = (root, ctx) => {
  let seq = 0, gone = false, reads = 0;
  let med: Med | null = null, status: ExpiryStatus | null = null, lines: string[] = [], sysVoices: SpeechSynthesisVoice[] = [];
  const prog = progress();
  const status0 = h('div', { class: 'muted small', 'aria-live': 'polite' });
  const say = h('div', { class: 'small', 'aria-live': 'polite' });

  // ---------------------------------------------------------------- the voice (read aloud)
  const allVoices = () => VOICES.flatMap(([, vs]) => vs);
  const vsel = h('select', { class: 'input', 'aria-label': 'Voice' }) as HTMLSelectElement;
  const hint = h('div', { class: 'muted small' });
  const voiceOf = (id: string): [Voice, SpeechSynthesisVoice?] => {
    if (id.startsWith('sys:') && sysVoices[+id.slice(4)]) { const k = +id.slice(4); return [V(id, sysVoices[k].name, 'system', 'a', k), sysVoices[k]]; }
    return [voiceById(id) ?? allVoices()[0]];
  };
  const defaultVoice = () => keptVoice || (sysVoices.length ? 'sys:0' : 'af_heart');
  const fillVoices = () => {
    vsel.replaceChildren(...VOICES.map(([g, vs]) => h('optgroup', { label: g }, ...vs.map((v) => h('option', { value: v.id }, v.label)))),
      ...(sysVoices.length ? [h('optgroup', { label: 'This device’s voices (start at once)' }, ...sysVoices.map((v, i) => h('option', { value: `sys:${i}` }, v.name)))] : []));
    const want = defaultVoice();
    vsel.value = want.startsWith('sys:') && !sysVoices[+want.slice(4)] ? 'af_heart' : want;
    if (!vsel.value) vsel.value = 'af_heart';
    sayHint();
  };
  const sayHint = () => {
    const [v] = voiceOf(vsel.value);
    hint.textContent = v.engine === 'piper' ? 'Indian English voice — 77 MB the first time, then it starts at once.'
      : v.engine === 'kokoro' ? 'A natural voice made on this device — 92 MB the first time, then it starts at once.'
        : 'A voice of this device: it starts at once.';
  };
  const loadSys = () => { try { sysVoices = speechSynthesis.getVoices().filter((v) => v.localService && /^en/i.test(v.lang)); fillVoices(); } catch { /* no Web Speech */ } };
  const wake = screenOn();

  const playBtn = button('Read aloud', () => { sp.unlock(); if (sp.state === 'paused') sp.resume(); else sp.play(0); }, { icon: 'Volume2', variant: 'primary' });
  const pauseBtn = button('Pause', () => sp.pause(), { icon: 'Pause', variant: 'primary' });
  pauseBtn.hidden = true;
  const sp = sayer({
    onPiece: () => { /* one piece: nothing to mark */ },
    onState: (s: SayState) => {
      const going = s === 'playing' || s === 'loading' || s === 'waiting';
      playBtn.hidden = going; pauseBtn.hidden = !going;
      playBtn.setLabel(s === 'paused' ? 'Go on' : s === 'ended' ? 'Read again' : 'Read aloud');
      if (going) wake.on(); else wake.off();
      say.textContent = s === 'loading' ? 'Getting the voice ready…' : s === 'waiting' ? 'The voice is catching up…' : '';
    },
    onLoad: (p, t) => { if (p === null) prog.done(); else prog.set(p, t); },
    onError: (m) => toast(m, 'err'),
  });
  const unlock = () => sp.unlock();
  root.addEventListener('pointerdown', unlock, true);
  root.addEventListener('keydown', unlock, true);
  vsel.addEventListener('change', () => { keptVoice = vsel.value.startsWith('sys:') ? `sys:${vsel.value.slice(4)}` : vsel.value; sayHint(); const [v, sv] = voiceOf(vsel.value); sp.setVoice(v, sv); });
  const speedSel = segmented<string>(SPEEDS, keptSpeed, (v) => { keptSpeed = v; sp.setSpeed(+v); });

  // ---------------------------------------------------------------- the result, shown
  const verdict = h('div', { class: 'med-verdict', role: 'status' });
  const fields = h('div', { class: 'med-fields' });
  const whatRead = h('details', { class: 'med-read' });
  const result = stack(verdict, fields, h('div', { class: 'med-aloud' }, ctx.isMobile ? null : h('div', { class: 'row' }, playBtn, pauseBtn), h('div', { class: 'row med-voice' }, field('Voice', vsel), field('Speed', speedSel)), hint), say, whatRead);
  result.hidden = true;

  const ICON = { expired: 'OctagonAlert', soon: 'TriangleAlert', ok: 'CircleCheck' } as const;

  function speakNow() { sp.setPieces([{ say: spoken(med!, status), pause: 0 }]); }
  const HEAD = { expired: 'Expired', soon: 'Use it soon', ok: 'Still good' } as const;
  function drawVerdict() {
    clear(verdict);
    if (!med?.expiry) { status = null; verdict.className = 'med-verdict med-unknown'; verdict.append(note('No expiry date was found on the label. Hold the strip flat and close in good light, and snap again — or type the expiry below.', 'warn')); return; }
    status = expiryStatus(med.expiry, today());
    // a plain banner: an icon + big words (colour is never the only signal — the word "Expired" and the icon carry it)
    verdict.className = `med-verdict med-${status.state}`;
    verdict.append(ic(ICON[status.state], 'med-ico'),
      h('div', { class: 'med-words' }, h('div', { class: 'med-big' }, HEAD[status.state]), h('div', { class: 'med-sub' }, `${status.text} · expiry ${expiryLabel(med.expiry)}`)));
  }

  function drawFields() {
    clear(fields);
    const nameIn = input({ value: med?.name ?? '', attrs: { 'aria-label': 'Medicine name', autocomplete: 'off', placeholder: 'Medicine name' }, onInput: (v) => { if (med) med.name = v.trim() || null; speakNow(); } });
    // the expiry as a month (strips print a month and a year); editing it re-reckons the verdict
    const expMonth = input({ type: 'month', value: med?.expiry ? med.expiry.iso.slice(0, 7) : '', attrs: { 'aria-label': 'Expiry month' },
      onInput: (v) => { if (!med) return; if (/^\d{4}-\d{2}$/.test(v)) { const [y, m] = v.split('-').map(Number); med.expiry = { iso: `${v}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate())}`, printed: v, monthOnly: true }; } else med.expiry = null; drawVerdict(); speakNow(); } });
    fields.append(field('Name', nameIn), field('Expiry (month / year)', expMonth));
    if (med?.batch) fields.append(field('Batch', input({ value: med.batch, attrs: { 'aria-label': 'Batch', autocomplete: 'off' }, onInput: (v) => { if (med) med.batch = v.trim() || null; } })));
    if (med?.mfg) fields.append(field('Made', h('div', { class: 'med-static' }, expiryLabel(med.mfg))));
    if (med?.mrp) fields.append(field('MRP', h('div', { class: 'med-static' }, med.mrp)));
  }

  function show() {
    result.hidden = false;
    drawVerdict();
    drawFields();
    clear(whatRead);
    whatRead.append(h('summary', null, 'What was read on the label'), h('pre', { class: 'med-pre' }, lines.join('\n') || '—'),
      h('div', { class: 'row' }, button('Copy', () => copy([med?.name, med?.expiry && `Expiry: ${expiryLabel(med.expiry)}`, med?.batch && `Batch: ${med.batch}`, med?.mrp && `MRP: ${med.mrp}`, status?.text].filter(Boolean).join('\n')), { icon: 'Copy', small: true })));
    speakNow();
    if (bar) bar.hidden = false;
    // read it aloud at once where the browser lets sound start (after the snap's tap); else the button
    if (sp.canStart() && med?.expiry) sp.play(0);
    else say.textContent = med?.expiry ? 'Tap “Read aloud” to hear it.' : '';
  }

  async function run(img: Img) {
    const my = ++seq, stale = () => gone || my !== seq;
    sp.stop(); status0.textContent = ''; say.textContent = '';
    root.setAttribute('aria-busy', 'true');
    try {
      prog.set(null, 'Reading the label…');
      const { readPage, secondWords } = await import('../lib/readpage');
      const reading = await readPage(img, {
        lang: 'eng', ...SNAP_READ, stale,
        onProgress: (p, s) => { if (!stale()) prog.set(/recogn/i.test(s) ? p : null, /recogn/i.test(s) ? `Reading the label… ${Math.round(p * 100)} %` : 'Loading the text engine…'); },
        onSecond: (q) => { if (!stale()) { const w = secondWords(q); prog.set(w.p, w.text); } },
      });
      if (stale()) return;
      const ls: Line[] = reading ? linesOf(reading.r) : [];
      const texts = ls.map((l) => l.text);
      // a line with the expiry (or another date) Tesseract was unsure of, read again by PaddleOCR — one digit wrong
      // makes an expiry useless
      let again = 0;
      if (reading && reading.engine === 'tesseract') {
        const { secondLook, surer, leastConf, SURE } = await import('../lib/snapsecond');
        for (let i = 0; i < ls.length; i++) {
          const l = ls[i];
          if (stale()) return;
          if (!(EXP_HINT.test(l.text) || /\b(?:mfg|mfd|b\.?\s?no|batch|lot)\b/i.test(l.text) || /\d\s*[./-]\s*\d{2}/.test(l.text)) || l.text.includes('\t')) continue;
          if (leastConf(l) >= SURE) continue;
          const pl = await secondLook(reading.img, l, stale, (p, tx) => { if (!stale()) prog.set(p, tx); }, 'reading the label again');
          if (stale() || !pl || pl.text === l.text) continue;
          if (await surer(pl.text, pl.score, l.text, leastConf(l))) { texts[i] = pl.text; again++; }
        }
      }
      if (stale()) return;
      prog.done();
      lines = texts;
      med = readMed(ls.map((l, i) => ({ text: texts[i], h: l.h })));
      show();
      const bits = med.expiry ? [] : ['No expiry date was found — snap again, closer and flatter'];
      if (reading?.engine === 'paddle') bits.push('the photo was soft: PaddleOCR read it');
      else if (again) bits.push(`${again === 1 ? 'a line' : `${again} lines`} read again by PaddleOCR`);
      status0.textContent = bits.join(' · ') + (bits.length ? '.' : '');
    } catch (e) {
      prog.done();
      if (!stale()) toast(errMsg(e), 'err');
    } finally {
      if (!stale()) { root.removeAttribute('aria-busy'); root.dataset.reads = String(++reads); }
    }
  }

  const pick = imageInput((img) => { void run(img); }, { label: 'Take or choose a photo of the medicine', instead: 'choose a photo instead', paste: true });
  // phones: Read aloud in the fixed bar at the foot once there is a result
  const bar = ctx.isMobile ? actions(playBtn, pauseBtn) : null;
  if (bar) bar.hidden = true;

  root.append(stack(
    card(null, pick.el, prog, status0,
      h('p', { class: 'muted small' }, 'Hold the strip or bottle flat and close, in good light, so the expiry (EXP / Use before) is sharp. The name and expiry are read, and whether the medicine is still good is shown big and read aloud.')),
    result,
    bar,
    note('Everything happens on this device: the photo and its text never leave it. Always check with a doctor or pharmacist if you are unsure — the reading can misread a worn or curved label.', 'info')));
  if ('speechSynthesis' in window) { loadSys(); speechSynthesis.addEventListener?.('voiceschanged', loadSys); } else fillVoices();
  { const [v, sv] = voiceOf(vsel.value || defaultVoice()); sp.setVoice(v, sv); sp.setSpeed(+keptSpeed); }
  return () => {
    gone = true; seq++;
    root.removeEventListener('pointerdown', unlock, true); root.removeEventListener('keydown', unlock, true);
    try { speechSynthesis.removeEventListener?.('voiceschanged', loadSys); } catch { /* none */ }
    sp.dispose(); wake.dispose(); pick.dispose();
  };
};
