// Phone ⇄ PC Beam (potentials #79) — Everyday, PC + mobile.
// Send files or text directly between a phone and a PC over local Wi-Fi — no app, account, or server.
// Devices pair by scanning compressed QR offer/answer codes (zxing-cpp + fflate) or pasting the short code,
// then transfer files (16 KB chunks, SCTP backpressure, SHA-256 verified) and text bidirectionally via WebRTC.
// Zero heavy downloads on open; zero external signaling or STUN/TURN servers.
import {
  h, card, button, segmented, field, input, textarea, filePicker, note, clear, copy, fmtBytes,
  downloadBlob, shareOrDownload, toast, errMsg, type Mount,
} from '../ui';
import {
  CHUNK_SIZE, encodeSignal, decodeSignal, packBinaryChunk, unpackBinaryChunk, assembleChunks, sha256Hex,
  type ControlMessage,
} from '../lib/beam';
import './beam.css';

interface FeedItem {
  id: string;
  dir: 'sent' | 'received';
  kind: 'text' | 'file';
  ts: number;
  text?: string;
  fileName?: string;
  fileSize?: number;
  fileMime?: string;
  progress?: number; // 0..1
  verified?: boolean;
  bytes?: Uint8Array;
  error?: string;
}

interface IncomingFile {
  id: number;
  name: string;
  size: number;
  mime: string;
  totalChunks: number;
  chunks: Array<Uint8Array | undefined>;
  receivedBytes: number;
  feedItem: FeedItem;
}

/** Gather local ICE candidates on an RTCPeerConnection (bounded wait so mDNS/LAN discovery never hangs). */
function waitIceComplete(pc: RTCPeerConnection, maxMs = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCand);
      resolve();
    };
    const onState = () => { if (pc.iceGatheringState === 'complete') finish(); };
    const onCand = (e: RTCPeerConnectionIceEvent) => { if (!e.candidate) finish(); };
    const timer = window.setTimeout(finish, maxMs);
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCand);
  });
}

export const mount: Mount = (root, ctx) => {
  let gone = false;
  let role: 'host' | 'join' = 'host';
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;
  let peerName = 'Connected device';
  let localName = ctx.isMobile ? 'Phone' : 'PC';
  let fileSeq = 1;
  let feed: FeedItem[] = [];
  const incoming = new Map<number, IncomingFile>();

  // Camera scanner state
  let scanStream: MediaStream | null = null;
  let scanRaf = 0;
  let scanBusy = false;

  const stopScanner = () => {
    if (scanRaf) { cancelAnimationFrame(scanRaf); scanRaf = 0; }
    if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; }
    scanBusy = false;
    clear(scannerBox);
  };

  const resetConnection = (quiet = false) => {
    stopScanner();
    try { dc?.close(); } catch { /* ignore */ }
    try { pc?.close(); } catch { /* ignore */ }
    dc = null;
    pc = null;
    incoming.clear();
    clear(qrArea);
    answerArea.hidden = true;
    connectedWrap.hidden = true;
    pairCard.hidden = false;
    clear(pairStatus);
    if (!quiet) toast('Disconnected.', 'info');
  };

  // ---- Top role selector & device label ----
  const roleSeg = segmented<'host' | 'join'>(
    [['host', '1. Start session (Show Offer QR)'], ['join', '2. Join session (Scan Offer QR)']],
    role,
    (v) => { role = v; resetConnection(true); syncRole(); },
  );
  const nameIn = input({
    value: localName, placeholder: 'e.g. My Laptop or Pixel',
    attrs: { class: 'input', maxlength: '32', 'aria-label': 'This device name' },
    onInput: (v) => { localName = v.trim() || (ctx.isMobile ? 'Phone' : 'PC'); },
  }) as HTMLInputElement;

  const pairStatus = h('div', { class: 'bm-status', role: 'status', 'aria-live': 'polite' });
  const qrArea = h('div', { class: 'bm-qr-area' });
  const scannerBox = h('div', { class: 'bm-scanner' });

  // Host step 2 (accept Answer) / Join step 1 (accept Offer) input
  const remoteCodeTa = textarea({
    rows: 3, mono: true,
    placeholder: 'Paste pairing code here (B1A:… or B1O:…), or scan it with your camera',
  });
  remoteCodeTa.setAttribute('aria-label', 'Remote device pairing code');

  const startHostBtn = button('Create pairing QR', () => void startHost(), { variant: 'primary', icon: 'QrCode' });
  const scanBtn = button(ctx.isMobile ? 'Scan QR with camera' : 'Scan QR with webcam', () => void openQrScanner(), { variant: 'secondary', icon: 'Camera' });
  const applyRemoteBtn = button('Connect', () => void applyRemoteCode(remoteCodeTa.value), { variant: 'primary', icon: 'Link2' });

  const hostStep1 = h('div', { class: 'bm-step' },
    h('p', { class: 'muted small' }, 'Open Phone ⇄ PC Beam on both devices on the same Wi-Fi (or personal hotspot). Start here on one device, then scan its QR on the second device.'),
    h('div', { class: 'bm-actions' }, startHostBtn),
  );
  const answerArea = h('div', { class: 'bm-step bm-remote-box' },
    h('strong', { class: 'bm-step-title' }, 'Step 2: Scan or paste the second device’s Answer code (B1A:…)'),
    field('Pairing code', remoteCodeTa),
    h('div', { class: 'bm-actions' }, scanBtn, applyRemoteBtn),
    scannerBox,
  );
  answerArea.hidden = true;

  const pairCard = card('Pair Two Devices Over Local Wi-Fi',
    h('div', { class: 'bm-top-row' }, roleSeg, field('Device label', nameIn)),
    hostStep1,
    qrArea,
    answerArea,
    pairStatus,
    note('Zero servers: pairing stays inside these two screens and files travel directly over your local Wi-Fi via WebRTC DataChannels. Note: guest/office Wi-Fi with client isolation blocks device-to-device links (a phone hotspot or home Wi-Fi works); on iPhone Safari keep the screen awake during large transfers.', 'info'),
  );

  // ---- Connected transfer workspace ----
  const connBanner = h('div', { class: 'bm-conn-bar' });
  const msgTa = textarea({ rows: 2, placeholder: 'Type or paste text, a link, or a snippet to beam instantly…' });
  msgTa.setAttribute('aria-label', 'Text or link to beam');
  msgTa.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendText(); }
  });
  const sendTextBtn = button('Send text', () => sendText(), { variant: 'primary', icon: 'Send' });

  const fileDrop = filePicker({
    label: 'Drop files here or choose files to beam',
    hint: 'Any file type, streamed in verified 16 KB chunks directly over LAN',
    multiple: true,
    onFiles: (files) => void sendFiles(files),
  });

  const feedEl = h('div', { class: 'bm-feed' });
  const connectedWrap = h('div', { class: 'bm-connected' },
    connBanner,
    card('Send Text or Files',
      h('div', { class: 'bm-send-text' }, field('Quick text / link (Ctrl+Enter to send)', msgTa), sendTextBtn),
      h('div', { class: 'bm-file-drop' }, fileDrop),
    ),
    card('Transfer History', feedEl),
  );
  connectedWrap.hidden = true;

  // ---- WebRTC Channel Wiring ----
  function wireDataChannel(channel: RTCDataChannel) {
    dc = channel;
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = 64 * 1024;

    dc.onopen = () => {
      if (gone) return;
      stopScanner();
      pairCard.hidden = true;
      connectedWrap.hidden = false;
      sendControl({ t: 'hello', name: localName });
      renderConnBanner();
      renderFeed();
      toast('Connected over local WebRTC!', 'ok');
    };

    dc.onclose = () => {
      if (gone) return;
      toast('Peer disconnected.', 'info');
      renderConnBanner();
    };

    dc.onerror = () => {
      if (!gone) toast('Data channel error — check Wi-Fi connection.', 'err');
    };

    dc.onmessage = (ev) => {
      if (gone) return;
      if (typeof ev.data === 'string') {
        void handleControl(ev.data);
      } else if (ev.data instanceof ArrayBuffer) {
        handleBinary(ev.data);
      } else if (ev.data instanceof Blob) {
        void ev.data.arrayBuffer().then(handleBinary);
      }
    };
  }

  function sendControl(msg: ControlMessage) {
    if (!dc || dc.readyState !== 'open') return;
    dc.send(JSON.stringify(msg));
  }

  async function handleControl(raw: string) {
    let msg: ControlMessage;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.t === 'hello') {
      peerName = msg.name || 'Connected device';
      renderConnBanner();
    } else if (msg.t === 'text') {
      feed.unshift({ id: msg.id, dir: 'received', kind: 'text', ts: msg.ts || Date.now(), text: msg.text });
      renderFeed();
      toast('Received text message', 'ok');
    } else if (msg.t === 'file-start') {
      const item: FeedItem = {
        id: `rx-${msg.id}-${Date.now()}`,
        dir: 'received',
        kind: 'file',
        ts: Date.now(),
        fileName: msg.name,
        fileSize: msg.size,
        fileMime: msg.mime || 'application/octet-stream',
        progress: msg.size === 0 ? 1 : 0,
      };
      feed.unshift(item);
      incoming.set(msg.id, {
        id: msg.id,
        name: msg.name,
        size: msg.size,
        mime: msg.mime || 'application/octet-stream',
        totalChunks: msg.chunks,
        chunks: new Array(msg.chunks),
        receivedBytes: 0,
        feedItem: item,
      });
      renderFeed();
    } else if (msg.t === 'file-end') {
      const st = incoming.get(msg.id);
      if (!st) return;
      incoming.delete(msg.id);
      try {
        const assembled = st.size === 0 ? new Uint8Array(0) : assembleChunks(st.chunks, st.size);
        const actualHash = await sha256Hex(assembled);
        if (actualHash !== msg.sha256) {
          throw new Error('SHA-256 checksum mismatch — file corrupted in transit.');
        }
        st.feedItem.bytes = assembled;
        st.feedItem.progress = 1;
        st.feedItem.verified = true;
        sendControl({ t: 'file-ack', id: msg.id, ok: true });
        toast(`Received ${st.name} (${fmtBytes(st.size)}, SHA-256 verified)`, 'ok');
      } catch (e) {
        st.feedItem.error = errMsg(e);
        sendControl({ t: 'file-ack', id: msg.id, ok: false });
      }
      renderFeed();
    } else if (msg.t === 'file-ack') {
      const sent = feed.find((x) => x.id === `tx-${msg.id}`);
      if (sent) {
        sent.verified = msg.ok;
        if (!msg.ok) sent.error = 'Peer reported checksum mismatch.';
        renderFeed();
      }
    }
  }

  function handleBinary(buf: ArrayBuffer) {
    try {
      const { fileId, chunkIdx, payload } = unpackBinaryChunk(buf);
      const st = incoming.get(fileId);
      if (!st || chunkIdx >= st.totalChunks) return;
      if (!st.chunks[chunkIdx]) {
        st.chunks[chunkIdx] = new Uint8Array(payload);
        st.receivedBytes += payload.length;
        st.feedItem.progress = st.size > 0 ? Math.min(0.99, st.receivedBytes / st.size) : 1;
        renderFeed();
      }
    } catch { /* ignore malformed binary frame */ }
  }

  // ---- Signaling Flows ----
  async function showQrCode(title: string, code: string) {
    clear(qrArea);
    const { qrSvg } = await import('../lib/qrdraw');
    const svg = await qrSvg(code, 'L');
    const qrHolder = h('div', { class: 'bm-qr-svg', 'aria-label': title });
    qrHolder.innerHTML = svg;

    const codePre = h('code', { class: 'bm-code-snippet' }, code);
    qrArea.append(
      h('div', { class: 'bm-qr-card' },
        h('strong', null, title),
        qrHolder,
        h('div', { class: 'bm-code-bar' },
          codePre,
          button('Copy code', () => void copy(code), { variant: 'secondary', small: true, icon: 'Copy' }),
        ),
      ),
    );
  }

  async function startHost() {
    resetConnection(true);
    clear(pairStatus).append(note('Gathering local Wi-Fi network candidates…', 'info'));
    try {
      pc = new RTCPeerConnection({ iceServers: [] });
      pc.onconnectionstatechange = () => { if (!gone) renderConnBanner(); };
      const channel = pc.createDataChannel('beam', { ordered: true });
      wireDataChannel(channel);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitIceComplete(pc);
      if (gone || !pc?.localDescription?.sdp) return;

      const code = encodeSignal('offer', pc.localDescription.sdp);
      await showQrCode('Step 1: Scan this Offer QR on the second device', code);
      answerArea.hidden = false;
      answerArea.querySelector('.bm-step-title')!.textContent = 'Step 2: Scan or paste the second device’s Answer code (B1A:…)';
      remoteCodeTa.value = '';
      clear(pairStatus).append(note('Offer QR ready! Scan it on your other device, then scan or paste its Answer code below.', 'ok'));
    } catch (e) {
      clear(pairStatus).append(note(`Could not create session: ${errMsg(e)}`, 'err'));
    }
  }

  async function applyRemoteCode(raw: string) {
    clear(pairStatus);
    try {
      const dec = decodeSignal(raw);
      if (role === 'host') {
        if (dec.type !== 'answer') throw new Error('Expected an Answer code (B1A:…) from the joining device.');
        if (!pc) throw new Error('Create an Offer QR first before entering an Answer code.');
        await pc.setRemoteDescription({ type: 'answer', sdp: dec.sdp });
        clear(pairStatus).append(note('Answer accepted — establishing peer-to-peer link over local Wi-Fi…', 'info'));
      } else {
        if (dec.type !== 'offer') throw new Error('Expected an Offer code (B1O:…) from the first device.');
        resetConnection(true);
        pc = new RTCPeerConnection({ iceServers: [] });
        pc.onconnectionstatechange = () => { if (!gone) renderConnBanner(); };
        pc.ondatachannel = (ev) => wireDataChannel(ev.channel);
        await pc.setRemoteDescription({ type: 'offer', sdp: dec.sdp });
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        await waitIceComplete(pc);
        if (gone || !pc?.localDescription?.sdp) return;

        const ansCode = encodeSignal('answer', pc.localDescription.sdp);
        await showQrCode('Step 2: Show this Answer QR to the first device to connect', ansCode);
        clear(pairStatus).append(note('Answer QR ready! Scan it (or copy the B1A: code) on the first device to finish pairing.', 'ok'));
      }
    } catch (e) {
      clear(pairStatus).append(note(errMsg(e), 'err'));
    }
  }

  async function openQrScanner() {
    stopScanner();
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('Camera access is not available here — paste the pairing code instead.', 'info');
      return;
    }
    try {
      scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      const video = h('video', { class: 'bm-video', playsinline: '', muted: '' }) as HTMLVideoElement;
      video.srcObject = scanStream;
      await video.play();
      const canvas = document.createElement('canvas');
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      const { findCodes } = await import('../lib/codesread');

      clear(scannerBox).append(
        video,
        h('div', { class: 'bm-actions' }, button('Stop camera', stopScanner, { variant: 'secondary', small: true })),
      );

      const tick = () => {
        if (gone || !scanStream) return;
        if (!scanBusy && video.readyState >= 2 && video.videoWidth > 0) {
          scanBusy = true;
          canvas.width = Math.min(video.videoWidth, 800);
          canvas.height = Math.round((video.videoHeight * canvas.width) / video.videoWidth);
          g.drawImage(video, 0, 0, canvas.width, canvas.height);
          const id = g.getImageData(0, 0, canvas.width, canvas.height);
          findCodes({ data: id.data, width: id.width, height: id.height }, 2)
            .then((codes) => {
              const hit = codes.find((c) => c.text.startsWith('B1O:') || c.text.startsWith('B1A:'));
              if (hit && !gone) {
                stopScanner();
                remoteCodeTa.value = hit.text;
                void applyRemoteCode(hit.text);
              }
            })
            .catch(() => {})
            .finally(() => { scanBusy = false; });
        }
        scanRaf = requestAnimationFrame(tick);
      };
      scanRaf = requestAnimationFrame(tick);
    } catch (e) {
      stopScanner();
      toast(`Camera unavailable: ${errMsg(e)}. Paste the pairing code instead.`, 'err');
    }
  }

  // ---- Sending Text & Chunked Files ----
  function sendText() {
    const text = msgTa.value.trim();
    if (!text) return;
    if (!dc || dc.readyState !== 'open') { toast('Not connected to a peer.', 'err'); return; }
    const id = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    sendControl({ t: 'text', id, text, ts: Date.now() });
    feed.unshift({ id, dir: 'sent', kind: 'text', ts: Date.now(), text });
    msgTa.value = '';
    renderFeed();
  }

  async function waitBufferDrain(channel: RTCDataChannel): Promise<void> {
    if (channel.bufferedAmount <= 256 * 1024) return;
    await new Promise<void>((res) => {
      const onLow = () => { channel.removeEventListener('bufferedamountlow', onLow); res(); };
      channel.addEventListener('bufferedamountlow', onLow);
    });
  }

  async function sendFiles(files: File[]) {
    if (!dc || dc.readyState !== 'open') { toast('Not connected to a peer.', 'err'); return; }
    for (const f of files) {
      if (gone || !dc || dc.readyState !== 'open') break;
      const fid = fileSeq++;
      const bytes = new Uint8Array(await f.arrayBuffer());
      const totalChunks = bytes.length === 0 ? 0 : Math.ceil(bytes.length / CHUNK_SIZE);
      const item: FeedItem = {
        id: `tx-${fid}`,
        dir: 'sent',
        kind: 'file',
        ts: Date.now(),
        fileName: f.name,
        fileSize: bytes.length,
        fileMime: f.type || 'application/octet-stream',
        progress: 0,
      };
      feed.unshift(item);
      renderFeed();

      try {
        const hash = await sha256Hex(bytes);
        sendControl({ t: 'file-start', id: fid, name: f.name, size: bytes.length, mime: item.fileMime!, chunks: totalChunks });
        for (let i = 0; i < totalChunks; i++) {
          if (gone || !dc || dc.readyState !== 'open') throw new Error('Connection closed during transfer.');
          await waitBufferDrain(dc);
          const slice = bytes.subarray(i * CHUNK_SIZE, Math.min(bytes.length, (i + 1) * CHUNK_SIZE));
          dc.send(packBinaryChunk(fid, i, slice) as unknown as ArrayBuffer);
          item.progress = (i + 1) / totalChunks;
          if (i % 16 === 0 || i === totalChunks - 1) renderFeed();
        }
        sendControl({ t: 'file-end', id: fid, sha256: hash });
        item.progress = 1;
        renderFeed();
      } catch (e) {
        item.error = errMsg(e);
        renderFeed();
      }
    }
  }

  // ---- Renderers ----
  function renderConnBanner() {
    const isOpen = dc?.readyState === 'open';
    clear(connBanner).append(
      h('div', { class: 'bm-conn-info' },
        h('span', { class: `bm-dot ${isOpen ? 'is-on' : 'is-off'}`, 'aria-hidden': 'true' }),
        h('strong', null, isOpen ? `Connected to ${peerName}` : 'Disconnected'),
        h('span', { class: 'muted small' }, isOpen ? 'Direct local WebRTC DataChannel (DTLS encrypted)' : 'Pair again to send more files'),
      ),
      button('Disconnect', () => resetConnection(false), { variant: 'secondary', small: true, icon: 'Unplug' }),
    );
  }

  function renderFeed() {
    clear(feedEl);
    if (!feed.length) {
      feedEl.append(h('p', { class: 'muted small bm-empty' }, 'No text or files transferred yet. Send a message or drop a file above!'));
      return;
    }
    for (const item of feed) {
      const badge = item.dir === 'sent'
        ? h('span', { class: 'bm-pill bm-pill-sent' }, 'Sent')
        : h('span', { class: 'bm-pill bm-pill-recv' }, 'Received');

      if (item.kind === 'text') {
        feedEl.append(h('div', { class: 'bm-item' },
          h('div', { class: 'bm-item-head' }, badge, button('Copy', () => void copy(item.text || ''), { variant: 'secondary', small: true, icon: 'Copy' })),
          h('pre', { class: 'bm-msg-text' }, item.text || ''),
        ));
      } else {
        const pct = Math.round((item.progress ?? 0) * 100);
        const statusText = item.error
          ? `Error: ${item.error}`
          : item.verified
            ? 'SHA-256 verified'
            : pct < 100
              ? `${pct}%`
              : item.dir === 'sent'
                ? 'Sent (awaiting peer check…)'
                : 'Verifying…';
        feedEl.append(h('div', { class: 'bm-item' },
          h('div', { class: 'bm-item-head' },
            h('div', { class: 'bm-file-meta' },
              badge,
              h('strong', { class: 'bm-fname' }, item.fileName || 'file'),
              h('span', { class: 'muted small' }, fmtBytes(item.fileSize || 0)),
              h('span', { class: `bm-pill ${item.error ? 'bm-pill-err' : item.verified ? 'bm-pill-ok' : ''}` }, statusText),
            ),
            item.dir === 'received' && item.bytes && item.verified
              ? button('Save file', () => {
                  const blob = new Blob([item.bytes as BlobPart], { type: item.fileMime || 'application/octet-stream' });
                  if (ctx.isMobile) void shareOrDownload(blob, item.fileName || 'received-file');
                  else downloadBlob(blob, item.fileName || 'received-file');
                }, { variant: 'primary', small: true, icon: 'Download' })
              : null,
          ),
          pct > 0 && pct < 100
            ? h('div', { class: 'bm-prog' }, h('div', { class: 'bm-prog-fill', style: `width:${pct}%` }))
            : null,
        ));
      }
    }
  }

  function syncRole() {
    if (role === 'host') {
      hostStep1.hidden = false;
      answerArea.hidden = true;
    } else {
      hostStep1.hidden = true;
      answerArea.hidden = false;
      answerArea.querySelector('.bm-step-title')!.textContent = 'Step 1: Scan or paste the first device’s Offer code (B1O:…)';
      remoteCodeTa.value = '';
    }
  }
  syncRole();

  root.append(pairCard, connectedWrap);

  return () => {
    gone = true;
    resetConnection(true);
  };
};
