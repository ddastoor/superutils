// Air-Gap File Transfer (potentials #105 — Everyday, PC + mobile).
// Transfers files or text between completely offline devices (zero Wi-Fi, zero Bluetooth, zero USB)
// using RFC 6330 RaptorQ rateless fountain codes (raptorq@1.7.24 Rust → WebAssembly, 235 KB) packed in
// compact RFC 9285 Base45 animated QR frames rendered & scanned locally by zxing-cpp WebAssembly.
import {
  h, card, stack, grid2, field, row, segmented, select, button, textarea, filePicker, progress,
  downloadBlob, copy, toast, fmtBytes, errMsg, clear,
  type Mount,
} from '../ui';
import { imagePicker } from '../lib/imgtools';
import {
  AIRGAP_DENSITIES, MAX_AIRGAP_BYTES,
  createAirgapStream, AirgapReceiver, isLikelyText,
  type AirgapDensityId, type AirgapStream, type AirgapFilePayload, type ReceiverProgress,
} from '../lib/airgap';
import './airgap.css';

type Mode = 'send' | 'receive';

export const mount: Mount = (root) => {
  let mode: Mode = 'send';
  let density: AirgapDensityId = 'balanced';
  let fps = 4;
  let stream: AirgapStream | null = null;
  let frameIdx = 0;
  let playing = false;
  let playTimer = 0;
  let renderSeq = 0;
  let unmounted = false;

  // Source input state for Send mode (kept so density changes regenerate stream instantly)
  let sourceBytes: Uint8Array | null = null;
  let sourceName = 'message.txt';
  let sourceMime = 'text/plain';

  // Receive mode state
  let receiver: AirgapReceiver | null = null;
  let scanStream: MediaStream | null = null;
  let scanRaf = 0;
  let scanBusy = false;
  let lastScanMs = 0;
  let rxCompleted: AirgapFilePayload | null = null;

  const live = h('div', { class: 'ag-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  const modeSeg = segmented<Mode>(
    [['send', '1. Send (Play Animated QR)'], ['receive', '2. Receive (Scan with Camera)']],
    mode,
    (v) => {
      mode = v;
      stopPlayback();
      stopCameraScanner();
      sendPane.hidden = mode !== 'send';
      recvPane.hidden = mode !== 'receive';
    },
  );

  // =========================================================================
  // SEND PANE
  // =========================================================================
  const sendFilePicker = filePicker({
    label: 'Choose a file to send offline (up to 512 KB)',
    hint: 'No Wi-Fi, Bluetooth or USB needed — encoded into RFC 6330 RaptorQ fountain-code QR frames',
    onFiles: (files) => files[0] && void loadSendFile(files[0]),
  });

  const sendTextTa = textarea({
    rows: 3,
    placeholder: 'Or type / paste text, keys, Wi-Fi passwords, or config to beam optically…',
  });
  sendTextTa.setAttribute('aria-label', 'Text to send optically');

  const btnPrepareText = button('Generate QR stream from text', () => {
    const txt = sendTextTa.value;
    if (!txt.trim()) { toast('Enter some text first.', 'err'); return; }
    sourceBytes = new TextEncoder().encode(txt);
    sourceName = 'airgap-note.txt';
    sourceMime = 'text/plain;charset=utf-8';
    void buildAndStartStream();
  }, { variant: 'primary', icon: 'QrCode', small: true });

  const btnSample = button('Try sample file (2.4 KB)', () => {
    const sample = [
      'SuperUtils Air-Gap File Transfer — RFC 6330 RaptorQ Optical Fountain Sample',
      '===========================================================================',
      'Even if your receiving camera drops 40% of animated QR frames due to glare,',
      'hand shake, or focus hunting, RaptorQ reconstructs the exact file cleanly',
      'as soon as ~K distinct packets are captured, then checks its SHA-256 hash.',
      '',
      ...Array.from({ length: 28 }, (_, i) => `Record #${String(i + 1).padStart(2, '0')} — token=${((i + 1) * 7919).toString(16).toUpperCase()} — verified=true`),
    ].join('\n');
    sourceBytes = new TextEncoder().encode(sample);
    sourceName = 'airgap-sample.txt';
    sourceMime = 'text/plain;charset=utf-8';
    void buildAndStartStream();
  }, { variant: 'ghost', small: true });

  const densitySel = select<AirgapDensityId>(
    Object.values(AIRGAP_DENSITIES).map((d) => [d.id, d.label]),
    density,
    (v) => {
      density = v;
      densityHint.textContent = AIRGAP_DENSITIES[v].hint;
      if (sourceBytes) void buildAndStartStream();
    },
    'QR frame density',
  );
  const densityHint = h('div', { class: 'muted small' }, AIRGAP_DENSITIES[density].hint);

  const fpsSel = select<string>(
    [['2', '2 fps (slowest, easiest focus)'], ['4', '4 fps (recommended)'], ['6', '6 fps (fast)'], ['8', '8 fps (rapid)']],
    String(fps),
    (v) => {
      fps = Number(v);
      if (playing) startPlayback();
      updateSendMeta();
    },
    'Playback speed',
  );

  // Animated QR Stage
  const qrCanvas = h('canvas', {
    class: 'ag-qr-canvas',
    width: '360',
    height: '360',
    role: 'img',
    'aria-label': 'Animated Air-Gap fountain QR code',
  }) as HTMLCanvasElement;
  const qrStage = h('div', { class: 'ag-qr-stage' }, qrCanvas);
  const sendMeta = h('div', { class: 'ag-badges' });
  const frameReadout = h('div', { class: 'mono small ag-frame-lbl' }, '');

  const btnPlayPause = button('Pause', () => {
    if (!stream) return;
    if (playing) {
      stopPlayback();
      btnPlayPause.setLabel('Play');
    } else {
      startPlayback();
      btnPlayPause.setLabel('Pause');
    }
  }, { variant: 'primary', icon: 'Play', small: true });

  const btnPrev = button('−1 frame', () => stepSendFrame(-1), { small: true });
  const btnNext = button('+1 frame', () => stepSendFrame(1), { small: true });
  const btnFull = button('Fullscreen QR', () => {
    qrStage.requestFullscreen?.().catch(() => toast('Fullscreen unavailable here.', 'info'));
  }, { small: true, icon: 'Maximize2' });
  const btnSaveFramePng = button('Save frame (.png)', () => {
    qrCanvas.toBlob((blob) => {
      if (!blob || !stream) return;
      downloadBlob(blob, `airgap-${stream.transferIdHex}-f${frameIdx + 1}.png`);
    }, 'image/png');
  }, { small: true, icon: 'Image' });
  const btnCopyAllFrames = button('Copy frames text', () => {
    if (!stream) return;
    void copy(stream.frames.join('\n')).then(() => toast(`Copied ${stream!.frames.length} AG1 frames`, 'ok'));
  }, { small: true, variant: 'ghost', icon: 'Copy' });

  const sendStageCard = card('Animated QR Fountain Stream', stack(
    sendMeta,
    qrStage,
    frameReadout,
    h('div', { class: 'ag-ctrl-row' }, btnPlayPause, btnPrev, btnNext, btnFull, btnSaveFramePng, btnCopyAllFrames),
  ));
  sendStageCard.hidden = true;

  const sendPane = stack(
    card('Select File or Text to Beam', stack(
      sendFilePicker,
      row(btnSample),
      field('Or send text directly', sendTextTa),
      row(btnPrepareText),
      grid2(field('QR density', densitySel), field('Frame rate', fpsSel)),
      densityHint,
    )),
    sendStageCard,
  );

  // =========================================================================
  // RECEIVE PANE
  // =========================================================================
  const rxProg = progress();
  const rxBadges = h('div', { class: 'ag-badges' });
  const rxBlocksEl = h('div', { class: 'ag-blocks', 'aria-hidden': 'true' });
  const rxCamBox = h('div', { class: 'ag-cam-box' });
  const rxResultBox = h('div', { class: 'ag-result' });
  rxResultBox.hidden = true;

  const btnStartCam = button('Start live camera scanner', () => void startCameraScanner(), { variant: 'primary', icon: 'Camera' });
  const btnStopCam = button('Stop camera', () => stopCameraScanner(), { variant: 'secondary', small: true });
  btnStopCam.hidden = true;

  const btnResetRx = button('Reset receiver', () => {
    receiver?.reset();
    rxCompleted = null;
    rxProg.done();
    rxBadges.replaceChildren();
    rxBlocksEl.replaceChildren();
    rxResultBox.hidden = true;
    rxResultBox.replaceChildren();
    announce('Receiver reset — ready for next transfer.');
    toast('Receiver reset', 'ok');
  }, { variant: 'ghost', icon: 'RotateCcw', small: true });

  const rxImagePicker = imagePicker({
    accept: 'image/*',
    multiple: true,
    label: 'Or scan QR frame images / screenshots',
    hint: 'Pick one or more photos/screenshots of Air-Gap QR frames (any order, even with missing frames)',
    onFiles: (files) => void scanFrameImages(files),
  });

  const rxPasteTa = textarea({
    rows: 3,
    mono: true,
    placeholder: 'Paste one or more AG1:… frame lines here',
  });
  rxPasteTa.setAttribute('aria-label', 'Paste AG1 frame strings');
  const btnFeedPaste = button('Decode pasted frames', () => void feedPastedFrames(), { small: true });

  const recvPane = stack(
    card('Live Camera Optical Receiver', stack(
      h('div', { class: 'ag-ctrl-row' }, btnStartCam, btnStopCam, btnResetRx),
      rxCamBox,
      rxProg,
      rxBadges,
      rxBlocksEl,
      rxResultBox,
    )),
    card('Scan Frame Images or Paste Frames', stack(
      rxImagePicker,
      field('Paste AG1:… frame lines (one per line)', rxPasteTa),
      row(btnFeedPaste),
    )),
  );
  recvPane.hidden = true;

  // =========================================================================
  // SEND LOGIC
  // =========================================================================
  function stopPlayback() {
    playing = false;
    if (playTimer) {
      window.clearInterval(playTimer);
      playTimer = 0;
    }
  }

  function startPlayback() {
    stopPlayback();
    if (!stream || stream.frames.length <= 1) return;
    playing = true;
    btnPlayPause.setLabel('Pause');
    playTimer = window.setInterval(() => {
      if (!stream || unmounted) { stopPlayback(); return; }
      frameIdx = (frameIdx + 1) % stream.frames.length;
      void drawCurrentQrFrame();
    }, Math.max(110, Math.round(1000 / fps)));
  }

  function stepSendFrame(delta: number) {
    if (!stream) return;
    stopPlayback();
    btnPlayPause.setLabel('Play');
    frameIdx = (frameIdx + delta + stream.frames.length) % stream.frames.length;
    void drawCurrentQrFrame();
  }

  function updateSendMeta() {
    if (!stream) return;
    const minSec = Math.max(0.5, stream.sourceBlocks / fps);
    sendMeta.replaceChildren(
      h('span', { class: 'ag-badge ag-badge-ok' }, `${stream.filename} (${fmtBytes(stream.origSize)})`),
      h('span', { class: 'ag-badge' }, `ID ${stream.transferIdHex}`),
      h('span', { class: 'ag-badge' }, `${stream.sourceBlocks} source + ${stream.repairBlocks} RaptorQ repair`),
      h('span', { class: 'ag-badge' }, stream.compressed ? `Deflated → ${fmtBytes(stream.transferLen)}` : `Wire ${fmtBytes(stream.transferLen)}`),
      h('span', { class: 'ag-badge' }, `Est. ≥ ${minSec.toFixed(1)} s @ ${fps} fps`),
    );
  }

  async function drawCurrentQrFrame() {
    if (!stream || unmounted) return;
    const mySeq = ++renderSeq;
    const idx = frameIdx;
    const text = stream.frames[idx];
    const kind = idx < stream.sourceBlocks ? 'source' : 'repair';
    frameReadout.textContent = `Frame ${idx + 1} / ${stream.frames.length} (${kind} packet · ${text.length} QR alphanumeric chars)`;
    try {
      const { qrSvg, svgImage } = await import('../lib/qrdraw');
      const svg = await qrSvg(text, stream.ec);
      if (unmounted || mySeq !== renderSeq) return;
      const img = await svgImage(svg);
      if (unmounted || mySeq !== renderSeq) return;
      const side = 360;
      const pad = 18;
      qrCanvas.width = side;
      qrCanvas.height = side;
      const g = qrCanvas.getContext('2d')!;
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, side, side);
      g.imageSmoothingEnabled = false;
      g.drawImage(img, pad, pad, side - pad * 2, side - pad * 2);
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  }

  async function loadSendFile(file: File) {
    if (file.size === 0) { toast('File is empty (0 bytes).', 'err'); return; }
    if (file.size > MAX_AIRGAP_BYTES) {
      toast(`File exceeds ${Math.round(MAX_AIRGAP_BYTES / 1024)} KB optical limit — use Phone ⇄ PC Beam over Wi-Fi for large files.`, 'err');
      return;
    }
    sourceBytes = new Uint8Array(await file.arrayBuffer());
    sourceName = file.name;
    sourceMime = file.type || 'application/octet-stream';
    await buildAndStartStream();
  }

  async function buildAndStartStream() {
    if (!sourceBytes) return;
    stopPlayback();
    announce(`Encoding ${sourceName} into RFC 6330 RaptorQ fountain stream…`);
    try {
      const rq = await import('../wasm/raptorq').then((m) => m.getRaptorQ());
      stream = await createAirgapStream(rq, sourceBytes, sourceName, sourceMime, density, 1.0);
      frameIdx = 0;
      sendStageCard.hidden = false;
      updateSendMeta();
      await drawCurrentQrFrame();
      if (stream.frames.length > 1) startPlayback();
      toast(`Ready: ${stream.frames.length} RaptorQ QR frames (${stream.sourceBlocks} needed)`, 'ok');
      announce(`Streaming ${stream.filename}: ${stream.sourceBlocks} source blocks and ${stream.repairBlocks} repair blocks.`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    }
  }

  // =========================================================================
  // RECEIVE LOGIC
  // =========================================================================
  async function ensureReceiver(): Promise<AirgapReceiver> {
    if (!receiver) {
      const rq = await import('../wasm/raptorq').then((m) => m.getRaptorQ());
      receiver = new AirgapReceiver(rq);
    }
    return receiver;
  }

  function renderRxProgress(p: ReceiverProgress | null) {
    if (!p) return;
    const pct = p.complete ? 1 : Math.min(0.99, p.uniquePackets / Math.max(1, p.sourceBlocks));
    rxProg.set(pct, p.complete
      ? `Complete! Decoded from ${p.uniquePackets} RaptorQ packets (${p.sourceBlocks} source blocks)`
      : `Captured ${p.uniquePackets} / ~${p.sourceBlocks} packets (${p.sourceSeen} source + ${p.repairSeen} repair)`);

    rxBadges.replaceChildren(
      h('span', { class: `ag-badge ${p.complete ? 'ag-badge-ok' : ''}` }, `Transfer ${p.transferIdHex}`),
      h('span', { class: 'ag-badge' }, `${p.uniquePackets} / ~${p.sourceBlocks} packets`),
      h('span', { class: 'ag-badge' }, `${p.sourceSeen} source · ${p.repairSeen} repair`),
      ...(p.duplicates > 0 ? [h('span', { class: 'ag-badge' }, `${p.duplicates} dupes skipped`)] : []),
    );

    const cells = Math.min(64, p.sourceBlocks);
    rxBlocksEl.replaceChildren(...Array.from({ length: cells }, (_, i) => {
      const filled = p.complete || i < p.uniquePackets;
      return h('span', { class: `ag-cell ${filled ? 'is-on' : ''}` });
    }));
  }

  function showCompletedPayload(payload: AirgapFilePayload) {
    rxCompleted = payload;
    stopCameraScanner();
    rxResultBox.hidden = false;
    const dlBtn = button(`Download ${payload.filename} (${fmtBytes(payload.bytes.length)})`, () => {
      downloadBlob(new Blob([payload.bytes as BlobPart], { type: payload.mime }), payload.filename);
    }, { variant: 'primary', icon: 'Download' });

    const children: HTMLElement[] = [
      h('div', { class: 'ag-result-head' },
        h('strong', null, `Verified: ${payload.filename}`),
        h('span', { class: 'ag-badge ag-badge-ok' }, 'SHA-256 matched'),
      ),
      h('div', { class: 'mono small muted ag-sha' }, `SHA-256: ${payload.sha256Hex}`),
      h('div', { class: 'ag-ctrl-row' }, dlBtn),
    ];

    if (isLikelyText(payload.mime, payload.bytes)) {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(payload.bytes);
      const copyBtn = button('Copy text', () => void copy(text), { small: true, icon: 'Copy' });
      children.push(
        h('div', { class: 'ag-ctrl-row' }, copyBtn),
        h('pre', { class: 'ag-text-preview', tabindex: '0' }, text.slice(0, 4000)),
      );
    }

    rxResultBox.replaceChildren(...children);
    toast(`Received & SHA-256 verified: ${payload.filename}`, 'ok');
    announce(`Transfer complete. Verified ${payload.filename}, ${fmtBytes(payload.bytes.length)}.`);
  }

  async function processDecodedFrameText(raw: string): Promise<boolean> {
    if (!raw.trim().startsWith('AG1:')) return false;
    const rx = await ensureReceiver();
    try {
      const res = await rx.feedText(raw);
      renderRxProgress(res.progress);
      if (res.completed) {
        showCompletedPayload(res.completed);
        return true;
      }
      return res.accepted;
    } catch {
      return false;
    }
  }

  function stopCameraScanner() {
    if (scanRaf) { cancelAnimationFrame(scanRaf); scanRaf = 0; }
    if (scanStream) {
      scanStream.getTracks().forEach((t) => t.stop());
      scanStream = null;
    }
    scanBusy = false;
    btnStopCam.hidden = true;
    btnStartCam.hidden = false;
    clear(rxCamBox);
  }

  async function startCameraScanner() {
    stopCameraScanner();
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('Camera access is unavailable in this browser — scan frame images or paste AG1 lines instead.', 'info');
      return;
    }
    try {
      scanStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const video = h('video', { class: 'ag-video', playsinline: '', muted: '' }) as HTMLVideoElement;
      video.srcObject = scanStream;
      await video.play();
      const canvas = document.createElement('canvas');
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      const { findCodes } = await import('../lib/codesread');

      clear(rxCamBox).append(video);
      btnStartCam.hidden = true;
      btnStopCam.hidden = false;
      announce('Camera active — point at the sender animated QR code.');

      const tick = () => {
        if (unmounted || !scanStream) return;
        const now = performance.now();
        if (!scanBusy && now - lastScanMs >= 90 && video.readyState >= 2 && video.videoWidth > 0) {
          scanBusy = true;
          lastScanMs = now;
          canvas.width = Math.min(video.videoWidth, 800);
          canvas.height = Math.round((video.videoHeight * canvas.width) / video.videoWidth);
          g.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imgData = g.getImageData(0, 0, canvas.width, canvas.height);
          void findCodes({ data: imgData.data, width: imgData.width, height: imgData.height }, 4)
            .then(async (codes) => {
              for (const c of codes) {
                if (c.text?.startsWith('AG1:')) {
                  await processDecodedFrameText(c.text);
                  if (rxCompleted) break;
                }
              }
            })
            .catch(() => {})
            .finally(() => { scanBusy = false; });
        }
        if (scanStream && !rxCompleted) scanRaf = requestAnimationFrame(tick);
      };
      scanRaf = requestAnimationFrame(tick);
    } catch (e) {
      stopCameraScanner();
      toast(`Could not start camera: ${errMsg(e)}`, 'err');
    }
  }

  async function scanFrameImages(files: File[]) {
    if (!files.length) return;
    announce(`Scanning ${files.length} QR frame image${files.length === 1 ? '' : 's'}…`);
    try {
      const { findCodes } = await import('../lib/codesread');
      const c = document.createElement('canvas');
      const g = c.getContext('2d', { willReadFrequently: true })!;
      let accepted = 0;
      for (const f of files) {
        if (unmounted || rxCompleted) break;
        const bmp = await createImageBitmap(f);
        try {
          c.width = bmp.width;
          c.height = bmp.height;
          g.drawImage(bmp, 0, 0);
          const id = g.getImageData(0, 0, c.width, c.height);
          const codes = await findCodes({ data: id.data, width: id.width, height: id.height }, 4);
          for (const code of codes) {
            if (await processDecodedFrameText(code.text)) accepted++;
            if (rxCompleted) break;
          }
        } finally {
          bmp.close();
        }
      }
      if (!rxCompleted) {
        if (accepted > 0) toast(`Scanned ${accepted} new RaptorQ packet(s). Add more frames to finish.`, 'info');
        else toast('No valid AG1 Air-Gap QR codes found in those images.', 'err');
      }
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  }

  async function feedPastedFrames() {
    const lines = rxPasteTa.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) { toast('Paste at least one AG1:… frame line.', 'err'); return; }
    let accepted = 0;
    let errors = 0;
    const rx = await ensureReceiver();
    for (const line of lines) {
      if (rxCompleted) break;
      try {
        const res = await rx.feedText(line);
        renderRxProgress(res.progress);
        if (res.accepted) accepted++;
        if (res.completed) {
          showCompletedPayload(res.completed);
          break;
        }
      } catch {
        errors++;
      }
    }
    if (!rxCompleted) {
      if (accepted > 0) toast(`Accepted ${accepted} packet(s). Scan or paste more to complete.`, 'info');
      else toast(errors > 0 ? 'None of those lines were valid AG1:… frames (CRC or format error).' : 'All pasted frames were duplicates.', 'err');
    }
  }

  root.replaceChildren(
    card(null, stack(
      field('Role', modeSeg),
      h('div', { class: 'muted small' }, 'Completely offline screen-to-camera file transfer using RFC 6330 RaptorQ error-correcting fountain codes — missed or out-of-order QR frames are recovered automatically.'),
      live,
    )),
    sendPane,
    recvPane,
  );

  return () => {
    unmounted = true;
    stopPlayback();
    stopCameraScanner();
    receiver?.reset();
  };
};
