// QR Treasure Hunt (potentials #142; group 1 — owner, 17 Dec 2026, "build out the rest"): make clue cards as QR codes
// to hide round the house or the school, then scan them in order — each card opens the next clue. Each QR is a link to
// this app with the clue in its #fragment, so a player's own phone camera opens the app straight on the clue (nothing
// leaves the device), or they scan here. Drawing and reading are zxing-wasm's (≈ 0 MB — already on the site). PC + mobile.
import { h, card, field, stack, note, button, input, textarea, segmented, filePicker, shareOrDownload, copy, toast, errMsg, type Mount } from '../ui';
import { cameraError } from '../lib/camera';
import { onLeave } from '../lifecycle';
import { qrCard } from '../lib/qrdraw';
import * as Q from '../lib/qrhunt';
import type { Hunt, Stop, Payload } from '../lib/qrhunt';
import './qrhunt.css';

// kept while the page is open (nothing stored): the hunt being made, and the player's progress
let kept: Hunt | null = null;
let played: { id: string; title: string; n: number; found: Set<number> } | null = null;

export const mount: Mount = (root, ctx) => {
  let gone = false, stream: MediaStream | null = null, timer = 0, busy = false;
  let ready: Promise<typeof import('zxing-wasm/full')> | null = null;
  const zx = () => (ready ||= Promise.all([import('zxing-wasm/full'), import('zxing-wasm/full/zxing_full.wasm?url')]).then(async ([z, u]) => {
    await z.prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? u.default : prefix + p) }, fireImmediately: true });
    return z;
  }).catch((e) => { ready = null; throw e; }));
  const base = location.origin + location.pathname;         // the app's address without the hash
  const qrSvgOf = async (text: string) => {
    const z = await zx();
    const r = await (z.writeBarcode as any)(text, { format: 'QRCode', ecLevel: 'M', scale: 8 });
    if (r.error) throw new Error(/too long|capacity|exceeds/i.test(r.error) ? 'That clue is too long for one QR code — shorten it.' : r.error);
    return (r.svg as string).replace(/<\?xml[^>]*>\s*<!DOCTYPE[^>]*>/, '');
  };
  const read = async (src: ImageData | Blob, max: number) => (await zx()).readBarcodes(src as any, { tryHarder: true, maxNumberOfSymbols: max } as any);

  const body = h('div');
  const openedWith = Q.paramOf(location.hash);             // a player who scanned with their own camera lands here
  let mode: 'make' | 'play' = openedWith ? 'play' : 'make';

  function hunt(): Hunt {
    if (!kept) kept = { title: '', id: Q.newId(), finish: Q.DEFAULT_FINISH, stops: [{ place: '', clue: '' }, { place: '', clue: '' }] };
    return kept;
  }

  // ---------------------------------------------------------------- MAKE
  function renderMake() {
    const hu = hunt();
    body.replaceChildren();
    const rebuild = () => renderMake();

    const titleBox = input({ value: hu.title, placeholder: 'e.g. Aarav’s birthday hunt', attrs: { 'aria-label': 'Hunt name', maxlength: '200' }, onChange: (v) => { hu.title = v; drawCards(); } });

    const stopsWrap = h('div', { class: 'qh-stops' });
    hu.stops.forEach((s, i) => {
      const clue = textarea({ value: s.clue, rows: 2, placeholder: i === 0 ? 'The clue you hand players to start (leads to card 1)' : `The clue card ${i} reveals (leads players to card ${i + 1})`, onInput: (v) => { s.clue = v; drawCards(); } });
      clue.setAttribute('aria-label', `Clue to card ${i + 1}`); clue.maxLength = 500;
      const place = input({ value: s.place, placeholder: 'your note: where you hide this card', attrs: { 'aria-label': `Where card ${i + 1} is hidden`, maxlength: '500' }, onInput: (v) => { s.place = v; } });
      const up = button('↑', () => { if (i > 0) { [hu.stops[i - 1], hu.stops[i]] = [hu.stops[i], hu.stops[i - 1]]; rebuild(); } }, { small: true, variant: 'ghost', title: `Move card ${i + 1} up` });
      const down = button('↓', () => { if (i < hu.stops.length - 1) { [hu.stops[i + 1], hu.stops[i]] = [hu.stops[i], hu.stops[i + 1]]; rebuild(); } }, { small: true, variant: 'ghost', title: `Move card ${i + 1} down` });
      const rm = button('', () => { if (hu.stops.length > 1) { hu.stops.splice(i, 1); rebuild(); } }, { icon: 'Trash2', small: true, variant: 'ghost', title: `Remove card ${i + 1}` });
      stopsWrap.append(h('div', { class: 'qh-stop' },
        h('div', { class: 'qh-stop-head' }, h('span', { class: 'qh-k' }, `Card ${i + 1}`), h('span', { class: 'qh-stop-ctl' }, up, down, rm)),
        field(i === 0 ? 'Start clue (hand this to players)' : `Clue card ${i} reveals`, clue),
        field('Hidden at (your note)', place)));
    });

    const finishBox = textarea({ value: hu.finish, rows: 2, placeholder: Q.DEFAULT_FINISH, onInput: (v) => { hu.finish = v || Q.DEFAULT_FINISH; drawCards(); } });
    finishBox.setAttribute('aria-label', 'Finish message'); finishBox.maxLength = 500;

    const cardsWrap = h('div', { class: 'qh-cards' });
    async function drawCards() {
      const h2 = hunt(); const n = h2.stops.length;
      // draw the QR codes (which loads zxing) only once the hunt has something in it — an empty tab at open loads nothing
      const hasContent = !!(h2.title.trim() || h2.stops.some((s) => s.clue.trim() || s.place.trim()));
      cardsWrap.replaceChildren();
      // the start clue (handed out, not a QR)
      cardsWrap.append(h('div', { class: 'qh-note qh-start' },
        h('strong', null, 'Start — hand players this clue:'),
        h('p', { class: 'qh-cluetext' }, Q.startClue(h2) || '(type the start clue above)'),
        button('Copy the start clue', () => copy(Q.startClue(h2)), { icon: 'Copy', small: true })));
      for (let k = 1; k <= n; k++) {
        const slot = h('div', { class: 'qh-card-slot' });
        const cardEl = h('div', { class: 'qh-card' },
          h('div', { class: 'qh-card-title' }, h2.title || 'Treasure hunt'),
          h('div', { class: 'qh-card-k' }, `Clue ${k} of ${n}`),
          h('div', { class: 'qh-qr' }, h('span', { class: 'muted small' }, '…')),
          h('div', { class: 'qh-card-foot' }, 'Scan me!'));
        const reveal = Q.revealOf(h2, k);
        slot.append(cardEl, h('div', { class: 'qh-note' },
          h('div', null, h('strong', null, 'Hide at: '), h('span', null, Q.placeOf(h2, k) || '(add your note above)')),
          h('div', null, h('strong', null, k < n ? 'Reveals the next clue: ' : 'Reveals the finish: '), h('span', { class: 'qh-reveal' }, reveal || '(empty)')),
          button('Save this card (PNG)', async () => {
            try { const svg = await qrSvgOf(Q.cardUrl(base, h2, k)); const png = await qrCard({ title: h2.title || 'Treasure hunt', svg, rows: [['Clue', `${k} of ${n}`]], foot: 'Scan me!' }); await shareOrDownload(png, `clue-${k}-of-${n}.png`); } catch (e) { toast(errMsg(e), 'err'); }
          }, { icon: 'Download', small: true })));
        cardsWrap.append(slot);
        // draw the QR (deferred until there is content, so an empty tab loads no engine at open)
        if (hasContent) qrSvgOf(Q.cardUrl(base, h2, k)).then((svg) => { if (!gone) cardEl.querySelector('.qh-qr')!.innerHTML = svg; }).catch((e) => { if (!gone) cardEl.querySelector('.qh-qr')!.textContent = errMsg(e); });
        else cardEl.querySelector('.qh-qr')!.replaceChildren(h('span', { class: 'muted small' }, 'Type a clue to see this card’s QR.'));
      }
    }

    const fileIn = filePicker({ accept: '.json,application/json', compact: true, label: 'Load a saved hunt', onFiles: async ([f]) => { try { kept = Q.readHuntFile(await f.text()); renderMake(); } catch (e) { toast(errMsg(e), 'err'); } } });

    body.append(stack(
      note('Type the clues, print the QR cards and hide each one where the clue before it points. Players scan them in order — each card opens the next clue, and the last card shows the finish. Every QR is a link to this app with the clue inside; it opens with a phone’s own camera or here. Nothing leaves the device. (Not a secret code — it is a party game.)', 'info'),
      card('The hunt',
        field('Hunt name', titleBox),
        stopsWrap,
        h('div', { class: 'actions inline' }, button('Add a card', () => { hunt().stops.push({ place: '', clue: '' }); renderMake(); }, { icon: 'Plus' })),
        field('Finish message (shown by the last card)', finishBox)),
      card('The cards — print and hide them',
        h('p', { class: 'muted small' }, 'Each printed card shows only its QR — the hiding spot and the next clue are your notes here, not on the card.'),
        cardsWrap,
        h('div', { class: 'actions inline' },
          button('Print the cards', () => window.print(), { icon: 'Printer', variant: 'primary' }),
          button('Save hunt (.json)', () => { const h2 = hunt(); shareOrDownload(new Blob([JSON.stringify(Q.huntFile(h2), null, 1)], { type: 'application/json' }), `${(h2.title || 'treasure-hunt').replace(/[^\w-]+/g, '-').toLowerCase().slice(0, 40) || 'treasure-hunt'}.json`); }, { icon: 'Save' }),
          fileIn,
          button('New hunt', () => { kept = null; renderMake(); }, { icon: 'FilePlus', variant: 'ghost' }))),
    ));
    drawCards();
  }

  // ---------------------------------------------------------------- PLAY
  const feedback = h('div', { class: 'qh-feedback', role: 'status', 'aria-live': 'polite' });
  const clueCard = h('div', { class: 'qh-play-card', hidden: true });
  const progress = h('div', { class: 'qh-progress', role: 'status', 'aria-live': 'polite' });
  const video = h('video', { class: 'qh-video', playsinline: true, muted: true, autoplay: true }) as HTMLVideoElement;

  function gotClue(p: Payload) {
    if (!played || played.id !== p.h) played = { id: p.h, title: p.t, n: p.n, found: new Set() };
    played.found.add(p.k);
    clueCard.replaceChildren(
      h('div', { class: 'qh-play-title' }, p.t),
      h('div', { class: 'qh-play-k' }, p.d ? `Clue ${p.k} of ${p.n} — the last one!` : `Clue ${p.k} of ${p.n}`),
      h('div', { class: ['qh-play-text', p.d && 'qh-finish'] }, p.x),
      p.d ? h('div', { class: 'qh-cheer' }, '🎉 You found the treasure! 🎉') : h('p', { class: 'muted small' }, 'Find where this clue points, then scan the next card there.'));
    clueCard.hidden = false;
    const f = played.found.size;
    progress.textContent = p.d && f === p.n ? `You found all ${p.n} clues — hunt complete!` : `You’ve found ${f} of ${p.n} clue${p.n === 1 ? '' : 's'}.`;
  }

  async function handleScan(text: string) {
    const p = Q.readScanned(text);
    if (!p) { feedback.textContent = 'That is not a treasure-hunt clue. Scan a clue card made in this app.'; return false; }
    feedback.textContent = '';
    gotClue(p);
    return true;
  }

  const loop = async () => {
    if (!stream || busy || gone || video.readyState < 2 || !video.videoWidth) return;
    busy = true;
    try {
      const c = new OffscreenCanvas(video.videoWidth, video.videoHeight), g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(video, 0, 0);
      const res = (await read(g.getImageData(0, 0, c.width, c.height), 4)).filter((r: any) => r.text);
      if (gone || !res.length) return;
      for (const r of res as any[]) { if (await handleScan(r.text)) { stopCam(); break; } }   // a clue found: show it, stop; "Scan the next" resumes
    } catch { /* an unreadable frame is no reason to stop */ }
    finally { busy = false; }
  };
  const stopCam = () => { clearInterval(timer); timer = 0; stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; startBtn.hidden = false; stopBtn.hidden = true; };
  const startCam = async () => {
    stopCam();
    try {
      await zx();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (gone) { stream.getTracks().forEach((t) => t.stop()); stream = null; return; }
      video.srcObject = stream;
      for (const t of stream.getVideoTracks()) t.addEventListener('ended', stopCam);
      timer = window.setInterval(loop, 220);
      startBtn.hidden = true; stopBtn.hidden = false;
      feedback.textContent = 'Point the camera at a clue card.';
    } catch (e) { toast(cameraError(e, 'camera', 'scan a photo of the card instead').message, 'err'); }
  };
  const startBtn = button('Scan a clue', startCam, { variant: 'primary', icon: 'ScanLine' });
  const stopBtn = button('Stop', stopCam, { icon: 'Square' }); stopBtn.hidden = true;

  async function scanPhoto(f: File) {
    try {
      const r = (await read(f, 4)).filter((x: any) => x.text);
      if (gone) return;
      for (const x of r as any[]) if (await handleScan(x.text)) return;
      if (!r.length || !played) feedback.textContent = 'No treasure-hunt clue found in that photo.';
    } catch (e) { toast(errMsg(e), 'err'); }
  }
  const photoPick = filePicker({ accept: 'image/*', compact: true, label: 'Scan a photo of a card', capture: ctx.isMobile ? 'environment' : undefined, onFiles: ([f]) => scanPhoto(f) });

  function renderPlay() {
    body.replaceChildren(stack(
      card('Scan the clues',
        h('div', { class: 'qh-camwrap' }, video, h('div', { class: 'qh-frame' })),
        feedback,
        h('div', { class: 'actions' }, startBtn, stopBtn),
        h('p', { class: 'muted small' }, ctx.isMobile ? 'Uses the back camera. Or scan a photo below.' : 'Uses the webcam. Or scan a photo below.')),
      clueCard,
      progress,
      card('Scan a photo instead', photoPick),
      note('Scan the cards one by one, following each clue to the next. Everything happens on this device — nothing leaves it.', 'info'),
    ));
    if (openedWith) { const p = Q.readScanned(location.hash); if (p) gotClue(p); }   // a player who arrived by scanning with their own camera
  }

  // ---------------------------------------------------------------- shell
  const modeSeg = segmented<'make' | 'play'>([['make', 'Make a hunt'], ['play', 'Play (scan clues)']], mode, (v) => { mode = v; stopCam(); draw(); });
  function draw() { mode === 'make' ? renderMake() : renderPlay(); }
  root.append(stack(h('div', { class: 'qh-mode' }, modeSeg), body));
  draw();

  // a clue URL opened while already on the tab (a player scanning another card with their phone's own camera) updates the clue
  const onHash = () => { if (gone) return; const p = Q.readScanned(location.hash); if (p) { if (mode !== 'play') { mode = 'play'; modeSeg.querySelectorAll('[role=radio]').forEach((b) => b.setAttribute('aria-checked', String((b.textContent || '').includes('Play')))); stopCam(); renderPlay(); } gotClue(p); } };
  window.addEventListener('hashchange', onHash);

  onLeave('qrhunt-cam', stopCam);
  return () => { gone = true; stopCam(); window.removeEventListener('hashchange', onHash); };
};
