// GPS Treasure Hunt (potentials #239) — mobile only. The organiser walks the ground, marks a few spots (each clue opens
// when you reach it) and seals the whole hunt into one encrypted link / QR (the Encrypted Share Link's USODIUM1 way,
// libsodium.js in the crypto worker). Players load it, give the password, and are led spot to spot by "warmer / colder"
// and an arrow (geo.wasm's g_inverse + the phone's compass); a spot's clue opens within ~12 m. All the engines are
// already on the site — GPS + libsodium.js + zxing + geo.wasm — so ≈ 0 MB. Nothing leaves the device.
import { h, card, button, note, clear, errMsg, copy, field, input, textarea, segmented, progress, filePicker, downloadBlob, toast, stack, actions, type Mount } from '../ui';
// (canvasToBlob is not needed — the scanner reads an ImageData straight off the video frame)
import { geo as geoEngine, type Geo } from '../wasm/geo';
import { encryptBlob, decryptBlob, STRENGTH } from '../lib/crypto-client';
import { qrSvg, svgToPng, qrCard } from '../lib/qrdraw';
import { cameraError } from '../lib/camera';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { headingOf } from '../lib/sensors';
import * as G from '../lib/gpshunt';
import './gpshunt.css';

function screenAngle(): number {
  const w = (window as any).orientation, a = typeof w === 'number' ? w : (screen.orientation?.angle ?? 0);
  return ((a % 360) + 360) % 360;
}
async function motionPermission(): Promise<boolean> {
  const D: any = (window as any).DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') { try { return (await D.requestPermission()) === 'granted'; } catch { return false; } }
  return true;
}

export const mount: Mount = (root) => {
  let gone = false;
  let geo: Geo | null = null;
  const loadGeo = async () => (geo ||= await geoEngine());
  const wake = screenOn();
  const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

  // ---------- feature detection (the owner's standing rule) ----------
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('GPS Treasure Hunt',
      note('Sorry — your phone doesn’t support location (GPS), which this game needs. Nearly every phone has GPS: open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => wake.dispose();
  }

  // ---------- shared geolocation + compass ----------
  let here: { lat: number; lon: number; acc: number } | null = null;
  let heading: number | null = null;
  let watchId: number | null = null;
  let orientOn = false, warnTimer = 0;
  let marking = false, markFixes: Array<{ lat: number; lon: number; acc: number }> = [], markTimer = 0, markIdx = -1;
  const posListeners = new Set<() => void>();

  const onPos = (pos: GeolocationPosition) => {
    const c = pos.coords;
    here = { lat: c.latitude, lon: c.longitude, acc: c.accuracy ?? NaN };
    if (marking) { markFixes.push(here); if (markFixes.length >= 4 && markFixes.some((f) => isFinite(f.acc) && f.acc <= 15)) finishMark(); }
    posListeners.forEach((f) => f());
  };
  const onErr = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) { marking = false; clearTimeout(markTimer); toast('Location was denied. Allow it for this site, then try again.', 'err', 4000); markRender(); return; }
    if (here) return; // transient once a fix has arrived
  };
  const startWatch = async () => {
    if (watchId != null) return true;
    try { await loadGeo(); } catch (e) { toast(`The maths engine could not be fetched: ${errMsg(e)}.`, 'err'); return false; }
    watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    wake.on();
    return true;
  };
  const stopWatch = () => { if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; } };

  const onOrient = (e: any) => {
    let hd: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') hd = (e.webkitCompassHeading + screenAngle()) % 360;
    else if (e.absolute && e.alpha != null) hd = headingOf(e.alpha, e.beta ?? 0, e.gamma ?? 0, screenAngle());
    if (hd == null) return;
    heading = hd; clearTimeout(warnTimer); playListeners.forEach((f) => f());
  };
  const compassNote = h('div', { class: 'gh-compassnote muted' });
  const startOrient = async () => {
    if (orientOn) return;
    if (!(await motionPermission())) { compassNote.textContent = 'No compass (motion access was denied) — the direction in words still guides you.'; return; }
    addEventListener(evName, onOrient); orientOn = true;
    warnTimer = window.setTimeout(() => { if (heading == null) compassNote.textContent = 'No compass on this phone — the direction in words still guides you.'; }, 1600);
  };
  const stopOrient = () => { if (orientOn) { removeEventListener(evName, onOrient); orientOn = false; } clearTimeout(warnTimer); };

  // ================================================================ MAKE
  let editSpots: G.HuntSpot[] = [{ lat: NaN, lon: NaN, clue: '', name: '' }];
  const titleInput = input({ value: '', placeholder: 'Treasure hunt (optional title)', attrs: { maxlength: String(G.MAX_TITLE), 'aria-label': 'Hunt title' } });
  const spotsBox = h('div', { class: 'gh-spots' });
  const pw1 = input({ type: 'password', attrs: { autocomplete: 'new-password', 'aria-label': 'Password' } });
  const pw2 = input({ type: 'password', attrs: { autocomplete: 'new-password', 'aria-label': 'Repeat password' } });
  const pwNote = h('div', { class: 'gh-pwnote muted small' });
  const makeOut = h('div', { class: 'gh-makeout' });
  const makeProg = progress();

  const playListeners = new Set<() => void>();

  const markRender = () => { if (!gone && mode === 'make') renderSpots(); };
  const startMark = async (i: number) => {
    if (marking) return;
    markIdx = i; marking = true; markFixes = [];
    if (!(await startWatch())) { marking = false; return; }
    renderSpots();
    clearTimeout(markTimer); markTimer = window.setTimeout(finishMark, 4000);
  };
  const finishMark = () => {
    clearTimeout(markTimer);
    if (!marking) return;
    marking = false;
    const s = G.averageFixes(markFixes) || (here ? { lat: here.lat, lon: here.lon, acc: isFinite(here.acc) ? here.acc : null } : null);
    const i = markIdx; markIdx = -1;
    if (!s || !editSpots[i]) { toast('No GPS fix yet — go outside and try again.', 'info'); renderSpots(); return; }
    editSpots[i] = { ...editSpots[i], lat: s.lat, lon: s.lon, acc: s.acc };
    stopWatch(); wake.off();
    renderSpots();
  };

  const renderSpots = () => {
    clear(spotsBox);
    editSpots.forEach((sp, i) => {
      const markedHere = marking && markIdx === i;
      const isMarked = isFinite(sp.lat) && isFinite(sp.lon);
      const nameI = input({ value: sp.name || '', placeholder: `Spot ${i + 1} name (optional)`, attrs: { maxlength: '60', 'aria-label': `Spot ${i + 1} name` }, onInput: (v) => { sp.name = v; } });
      const clueT = textarea({ value: sp.clue, rows: 2, placeholder: 'The clue that opens when players reach this spot…', onInput: (v) => { sp.clue = v.slice(0, G.MAX_CLUE); } });
      const markBtn = button(markedHere ? 'Marking…' : isMarked ? 'Re-mark here' : 'Mark here', () => startMark(i), { variant: isMarked ? undefined : 'primary', icon: 'MapPin', small: true });
      (markBtn as HTMLButtonElement).disabled = marking;
      const status = h('span', { class: 'gh-spot-status ' + (isMarked ? 'ok' : 'muted') },
        markedHere ? 'Hold still a few seconds…' : isMarked ? `✓ marked${sp.acc != null ? ` (± ${Math.round(sp.acc)} m)` : ''}` : 'not marked yet');
      const up = button('↑', () => { if (i > 0) { [editSpots[i - 1], editSpots[i]] = [editSpots[i], editSpots[i - 1]]; renderSpots(); } }, { small: true, title: 'Move up' });
      const down = button('↓', () => { if (i < editSpots.length - 1) { [editSpots[i + 1], editSpots[i]] = [editSpots[i], editSpots[i + 1]]; renderSpots(); } }, { small: true, title: 'Move down' });
      const rm = button('Remove', () => { editSpots.splice(i, 1); if (!editSpots.length) editSpots.push({ lat: NaN, lon: NaN, clue: '', name: '' }); renderSpots(); }, { small: true, icon: 'Trash2' });
      (up as HTMLButtonElement).disabled = (down as HTMLButtonElement).disabled = marking;
      spotsBox.append(h('div', { class: 'gh-spot' },
        h('div', { class: 'gh-spot-head' }, h('b', {}, `Spot ${i + 1}`), status),
        field('', nameI),
        field('', clueT),
        h('div', { class: 'gh-spot-btns' }, markBtn, up, down, rm)));
    });
  };

  const makeHunt = async () => {
    clear(makeOut);
    const spots = editSpots.filter((s) => isFinite(s.lat) && isFinite(s.lon));
    if (!spots.length) { makeOut.append(note('Mark at least one spot (walk to it and tap “Mark here”).', 'warn')); return; }
    if (spots.length !== editSpots.length) { makeOut.append(note('Some spots are not marked yet — mark them, or remove them.', 'warn')); return; }
    if (spots.some((s) => !s.clue.trim())) { makeOut.append(note('Give every spot a clue (the text that opens when players reach it).', 'warn')); return; }
    const pw = pw1.value;
    if (pw.length < 4) { makeOut.append(note('Choose a password of at least 4 characters — players need it to open the hunt.', 'warn')); return; }
    if (pw !== pw2.value) { makeOut.append(note('The two passwords do not match.', 'warn')); return; }
    const hunt: G.Hunt = { title: titleInput.value.trim().slice(0, G.MAX_TITLE), spots };
    try {
      makeProg.set(null, 'Sealing the hunt…');
      const blob = await encryptBlob(new Blob([G.huntToJson(hunt)]), pw, STRENGTH.interactive, (f, t) => makeProg.set(f, t));
      if (gone) return;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const payload = G.b64urlEncode(bytes);
      const url = `${location.origin}${location.pathname}#/gpshunt?h=${payload}`;
      await showMade(hunt, url, bytes.length);
    } catch (e) { makeOut.append(note(`Could not make the hunt: ${errMsg(e)}`, 'err')); }
    finally { makeProg.done(); }
  };

  const showMade = async (hunt: G.Hunt, url: string, bytes: number) => {
    clear(makeOut);
    const linkBox = textarea({ value: url, rows: 3, readonly: true, mono: true });
    const copyBtn = button('Copy link', async () => { try { await copy(url); toast('Link copied.', 'ok'); } catch { /* ignore */ } }, { variant: 'primary', icon: 'Link' });
    const shareBtn = navigator.share ? button('Share link', async () => { try { await navigator.share({ title: hunt.title || 'Treasure hunt', url }); } catch { /* ignore */ } }, { icon: 'Share2' }) : null;
    const qrWrap = h('div', { class: 'gh-qr' }, h('span', { class: 'muted small' }, 'Drawing the QR…'));
    const parts: any[] = [
      note('Share this link or QR with your players — and tell them the password. Opening the link on a phone (its own camera on the QR) starts the hunt.', 'ok'),
      field('The hunt link', linkBox),
      h('div', { class: 'actions inline' }, copyBtn, ...(shareBtn ? [shareBtn] : [])),
      qrWrap,
    ];
    makeOut.append(...parts);
    // the QR (loads zxing only now)
    try {
      if (bytes > G.QR_SAFE_BYTES * 1.4) throw new Error('big');
      const svg = await qrSvg(url, 'M');
      if (gone) return;
      clear(qrWrap);
      const img = h('img', { class: 'gh-qr-img', alt: 'The hunt’s QR code', src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) });
      const saveQr = button('Save QR (PNG)', async () => { downloadBlob(await svgToPng(svg, 1024), `${safeName(hunt.title)}-hunt-qr.png`); }, { icon: 'Download', small: true });
      const saveCard = button('Printable card', async () => {
        const card2 = await qrCard({ title: hunt.title || 'Treasure Hunt', svg, rows: [['Scan to start the hunt', ''], ['Password', pw1.value]], foot: `${hunt.spots.length} spot${hunt.spots.length > 1 ? 's' : ''} · made with SuperUtils` });
        downloadBlob(card2, `${safeName(hunt.title)}-hunt-card.png`);
      }, { icon: 'Printer', small: true });
      qrWrap.append(img, h('div', { class: 'gh-spot-btns' }, saveQr, saveCard));
    } catch {
      clear(qrWrap);
      qrWrap.append(note('This hunt is large — share the link instead of a QR code (a QR this dense is hard to scan).', 'info'));
    }
  };

  const renderMake = () => {
    renderSpots();
    pw1.oninput = pw2.oninput = () => { pwNote.textContent = pw2.value && pw1.value !== pw2.value ? 'The two passwords do not match.' : ''; };
    body.replaceChildren(stack(
      card('1 · The spots',
        note('Walk to each hiding spot, tap “Mark here” (hold still a few seconds), and write the clue that opens when players reach it.'),
        field('Title', titleInput),
        spotsBox,
        h('div', { class: 'actions inline' }, button('Add a spot', () => { editSpots.push({ lat: NaN, lon: NaN, clue: '', name: '' }); renderSpots(); }, { icon: 'Plus' }))),
      card('2 · The password',
        note('Players type this to open the hunt. Share it with them (it is not in the link — that keeps the spots hidden until they play).'),
        field('Password', pw1), field('Repeat password', pw2), pwNote),
      card('3 · Make the hunt',
        actions(button('Make the hunt', makeHunt, { variant: 'primary', icon: 'Wand2' })),
        h('div', { class: 'actions inline' },
          button('Save hunt', () => downloadBlob(new Blob([G.huntFile(currentHunt())], { type: 'application/json' }), `${safeName(titleInput.value)}-hunt.json`), { icon: 'Save' }),
          loadPick),
        makeProg, makeOut),
      note('Everything happens on this device. The spots are encrypted into the link, so a player cannot read the coordinates and skip the walking. “Save hunt” keeps a plain working copy for you to edit later.', 'info'),
    ));
  };
  const currentHunt = (): G.Hunt => ({ title: titleInput.value.trim(), spots: editSpots.filter((s) => isFinite(s.lat) && isFinite(s.lon)) });
  const loadPick = filePicker({ accept: '.json,application/json', compact: true, label: 'Load hunt', onFiles: async ([f]) => {
    const r = G.readHuntFile(await f.text());
    if ('problem' in r) { toast(r.problem, 'err', 4000); return; }
    editSpots = r.hunt.spots.map((s) => ({ ...s })); titleInput.value = r.hunt.title; renderSpots(); toast('Hunt loaded — edit it, then make it again.', 'ok');
  } });

  // ================================================================ PLAY
  type Phase = 'load' | 'ask' | 'play';
  let phase: Phase = 'load';
  let payload: Uint8Array | null = null;
  let hunt: G.Hunt | null = null;
  let idx = 0, found = false;
  let lastDist: number | null = null;

  // --- zxing reader (for scanning the hunt QR), the qrhunt way ---
  let zxReady: Promise<typeof import('zxing-wasm/full')> | null = null;
  const zx = () => (zxReady ||= Promise.all([import('zxing-wasm/full'), import('zxing-wasm/full/zxing_full.wasm?url')]).then(async ([z, u]) => {
    await z.prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? (u as any).default : prefix + p) }, fireImmediately: true });
    return z;
  }).catch((e) => { zxReady = null; throw e; }));
  let stream: MediaStream | null = null, camTimer = 0, camBusy = false;
  const video = h('video', { class: 'gh-video', autoplay: 'true', muted: 'true', playsinline: 'true' }) as HTMLVideoElement;
  const camFeedback = h('div', { class: 'gh-feedback muted small' });

  const gotPayload = (text: string): boolean => {
    const p = G.paramOf(text) || (/^[A-Za-z0-9\-_]+$/.test(text.trim()) ? text.trim() : null);
    const bytes = p ? G.b64urlDecode(p) : null;
    if (!bytes || bytes.length < 60) return false;
    payload = bytes; phase = 'ask'; stopCam(); renderPlay(); return true;
  };
  const scanLoop = async () => {
    if (camBusy || !stream || gone) return;
    camBusy = true;
    try {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (vw && vh) {
        const c = h('canvas') as HTMLCanvasElement; c.width = vw; c.height = vh;
        const g2 = c.getContext('2d')!; g2.drawImage(video, 0, 0);
        const data = g2.getImageData(0, 0, vw, vh);
        const res = await (await zx()).readBarcodes(data as any, { tryHarder: true, maxNumberOfSymbols: 1 } as any);
        for (const r of res as any[]) if (r.text && gotPayload(r.text)) return;
      }
    } catch { /* an unreadable frame is no reason to stop */ }
    finally { camBusy = false; }
  };
  const stopCam = () => { clearInterval(camTimer); camTimer = 0; stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; };
  const startCam = async () => {
    stopCam();
    try {
      await zx();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (gone) { stream.getTracks().forEach((t) => t.stop()); stream = null; return; }
      video.srcObject = stream;
      for (const t of stream.getVideoTracks()) t.addEventListener('ended', stopCam);
      camTimer = window.setInterval(scanLoop, 220);
      camFeedback.textContent = 'Point the camera at the hunt’s QR code.';
      renderPlay();
    } catch (e) { toast(cameraError(e, 'camera', 'scan a photo of the QR instead').message, 'err'); }
  };
  const scanPhoto = async (f: File) => {
    try { const res = (await (await zx()).readBarcodes(f as any, { tryHarder: true, maxNumberOfSymbols: 4 } as any)) as any[];
      if (gone) return;
      for (const r of res) if (r.text && gotPayload(r.text)) return;
      toast('No hunt QR code found in that photo.', 'info');
    } catch (e) { toast(errMsg(e), 'err'); }
  };

  const pwPlay = input({ type: 'password', attrs: { autocomplete: 'off', 'aria-label': 'Password' } });
  const askProg = progress();
  const openHunt = async () => {
    if (!payload) return;
    try {
      askProg.set(null, 'Opening the hunt…');
      const blob = await decryptBlob(new Blob([payload as BlobPart]), pwPlay.value, (f, t) => askProg.set(f, t));
      if (gone) return;
      const r = G.huntFromJson(await blob.text());
      if ('problem' in r) { toast(r.problem, 'err', 4000); return; }
      hunt = r.hunt; idx = 0; found = false; lastDist = null; phase = 'play';
      await startWatch(); void startOrient();
      renderPlay();
    } catch { toast('Wrong password, or the hunt link was changed on the way.', 'err', 4000); }
    finally { askProg.done(); }
  };

  // --- play DOM ---
  const arrow = h('div', { class: 'gh-arrow', 'aria-hidden': 'true' }, h('div', { class: 'gh-arrow-head' }));
  const bandBig = h('div', { class: 'gh-band' }, '…');
  const warmLine = h('div', { class: 'gh-warm muted' }, '');
  const findLine = h('div', { class: 'gh-find' }, '');
  const clueCard = h('div', { class: 'gh-clue' });
  const guidePanel = h('div', { class: 'gh-guide' }, findLine, arrow, bandBig, warmLine);

  const renderGuide = () => {
    if (!hunt || phase !== 'play' || !geo) return;
    const spot = hunt.spots[idx];
    findLine.textContent = `Spot ${idx + 1} of ${hunt.spots.length}${spot.name ? ` · ${spot.name}` : ''}`;
    if (found) { guidePanel.hidden = true; return; }
    guidePanel.hidden = false; clueCard.hidden = true;
    if (!here) { bandBig.textContent = 'Finding you…'; arrow.style.visibility = 'hidden'; return; }
    const r = geo.inverse(here.lat, here.lon, spot.lat, spot.lon);
    const m = r.metres;
    const band = G.closeness(m);
    if (band === 'here') { arrive(); return; }
    bandBig.textContent = G.BAND_WORD[band];
    guidePanel.className = `gh-guide gh-${band}`;
    if (lastDist != null) warmLine.textContent = G.WARMTH_WORD[G.warmth(lastDist, m)];
    lastDist = m;
    if (heading != null) { arrow.style.visibility = 'visible'; arrow.style.transform = `rotate(${G.arrowAngle(r.bearing, heading)}deg)`; }
    else { arrow.style.visibility = 'hidden'; warmLine.textContent = `Head ${G.compassPoint(r.bearing)} · ${G.WARMTH_WORD[lastDist != null ? G.warmth(lastDist, m) : 'same']}`.trim(); }
  };
  const arrive = () => {
    if (!hunt || found) return;
    found = true; lastDist = null;
    const spot = hunt.spots[idx], last = idx === hunt.spots.length - 1;
    guidePanel.hidden = true; clueCard.hidden = false;
    clear(clueCard);
    clueCard.append(
      h('div', { class: 'gh-found' }, '🎉 Found it!'),
      h('p', { class: 'gh-cluetext' }, spot.clue || '(no clue)'),
      last
        ? h('div', { class: 'gh-cheer' }, '🏆 Hunt complete — you found them all!')
        : actions(button('Next spot →', () => { idx++; found = false; lastDist = null; renderPlay(); }, { variant: 'primary', icon: 'ArrowRight' })));
  };
  playListeners.add(renderGuide);
  posListeners.add(renderGuide);

  const renderPlay = () => {
    if (phase === 'load') {
      const paste = textarea({ rows: 2, placeholder: 'Paste the hunt link here…', onInput: () => {} });
      const camOn = !!stream;
      body.replaceChildren(stack(
        card('Open a hunt',
          note('Scan the hunt’s QR code, paste its link, or open the link your organiser sent. Then type the password they gave you.'),
          h('div', { class: 'gh-camwrap' + (camOn ? '' : ' gh-camoff') }, video, h('div', { class: 'gh-camframe' })),
          camFeedback,
          h('div', { class: 'actions inline' }, camOn ? button('Stop', stopCam, { icon: 'Square' }) : button('Scan the QR', startCam, { variant: 'primary', icon: 'ScanLine' })),
          filePicker({ accept: 'image/*', compact: true, label: 'Scan a photo of the QR', capture: 'environment', onFiles: ([f]) => scanPhoto(f) }),
          field('Or paste the hunt link', paste),
          h('div', { class: 'actions inline' }, button('Open the pasted link', () => { if (!gotPayload(paste.value)) toast('That is not a hunt link.', 'info'); }, { icon: 'Link' }))),
      ));
    } else if (phase === 'ask') {
      pwPlay.onkeydown = (e: KeyboardEvent) => { if (e.key === 'Enter') openHunt(); };
      body.replaceChildren(stack(
        card('Open the hunt',
          note('Type the password your organiser gave you. The hunt opens on this device; nothing is sent anywhere.'),
          field('Password', pwPlay),
          actions(button('Open the hunt', openHunt, { variant: 'primary', icon: 'LockOpen' }), button('Back', () => { phase = 'load'; payload = null; renderPlay(); }, { icon: 'ArrowLeft' })),
          askProg),
      ));
      setTimeout(() => pwPlay.focus(), 0);
    } else {
      body.replaceChildren(stack(
        card(hunt!.title || 'The hunt', guidePanel, clueCard, compassNote),
        note('Follow the arrow and the “warmer / colder”. When you reach a spot, its clue opens. Hold the phone flat and turn until the arrow points up. Nothing leaves the device.', 'info'),
      ));
      renderGuide();
      if (found) arrive();
    }
  };

  // ================================================================ shell
  let mode: 'make' | 'play' = 'make';
  const body = h('div', { class: 'gh-body' });
  const modeSeg = segmented<'make' | 'play'>([['make', 'Make a hunt'], ['play', 'Play']], mode, (v) => { mode = v; stopCam(); stopWatch(); stopOrient(); wake.off(); draw(); });
  const draw = () => { mode === 'make' ? renderMake() : renderPlay(); };

  // a link opened directly (a player who scanned with their phone's own camera, or the organiser's link)
  const fromUrl = G.paramOf(location.hash);
  if (fromUrl) { mode = 'play'; const b = G.b64urlDecode(fromUrl); if (b && b.length >= 60) { payload = b; phase = 'ask'; } }

  root.append(h('div', { class: 'gh-mode' }, modeSeg), body);
  // reflect the mode in the segmented control if the URL forced play
  if (mode === 'play') modeSeg.querySelectorAll('[role=radio]').forEach((b) => b.setAttribute('aria-checked', String((b.textContent || '').includes('Play'))));
  draw();

  const onHash = () => { if (gone) return; const p = G.paramOf(location.hash); if (p) { const b = G.b64urlDecode(p); if (b && b.length >= 60) { payload = b; phase = 'ask'; if (mode !== 'play') { mode = 'play'; modeSeg.querySelectorAll('[role=radio]').forEach((x) => x.setAttribute('aria-checked', String((x.textContent || '').includes('Play')))); } renderPlay(); } } };
  window.addEventListener('hashchange', onHash);

  onLeave('gpshunt', () => { stopCam(); stopWatch(); stopOrient(); });
  return () => { gone = true; stopCam(); stopWatch(); stopOrient(); wake.dispose(); window.removeEventListener('hashchange', onHash); };
};

function safeName(s: string): string {
  const t = (s || 'treasure').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return t || 'treasure';
}
