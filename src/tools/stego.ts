// Hidden Message (Steganography) (potentials #37 — Security, PC + mobile).
// Hides secret text or any file inside a photo (lossless PNG) or audio clip (16-bit PCM WAV) using
// O(1)-RAM cycle-walking Feistel LSB scattering (stego.wasm, 7.6 KB), fflate deflate compression,
// optional libsodium Argon2id + ChaCha20-Poly1305 AEAD encryption, and an interactive LSB-plane inspector.
import type { StegoEngine } from '../wasm/stego';
import type { StreamCrypto } from '../wasm/libsodium';
import type { Img } from '../wasm/imgproc';
import {
  h, card, stack, field, row, note, segmented, button, filePicker, downloadBlob, copy, toast, fmtBytes, errMsg,
  type Mount,
} from '../ui';
import { imagePicker } from '../lib/imgtools';
import {
  maxImagePayloadBytes, maxAudioPayloadBytes, embedInRgba, inspectRgbaHeader, extractFromRgba,
  embedInPcm16, inspectPcm16Header, extractFromPcm16, isWavHeader, parseWavPcm16, encodeWavPcm16,
  floatChannelsToPcm16,
  type StegoHeader, type ExtractedSecret,
} from '../lib/stego';
import './stego.css';

type Mode = 'hide' | 'reveal';
type CarrierKind = 'image' | 'audio';
type SecretKind = 'text' | 'file';

interface LoadedCover {
  kind: CarrierKind;
  name: string;
  img?: Img;
  hadAlpha?: boolean;
  wav?: { samples: Int16Array; sampleRate: number; channels: number };
}

interface LoadedStego {
  kind: CarrierKind;
  name: string;
  img?: Img;
  wav?: { samples: Int16Array; sampleRate: number; channels: number };
  header: StegoHeader | null;
}

const stemOf = (name: string) => name.replace(/\.[^.]+$/, '') || 'hidden';

export const mount: Mount = (root) => {
  let stegoPromise: Promise<StegoEngine> | null = null;
  let sodiumPromise: Promise<StreamCrypto> | null = null;
  const loadStego = () => (stegoPromise ||= import('../wasm/stego').then((m) => m.getStego()));
  const loadSodium = () => (sodiumPromise ||= import('../wasm/libsodium').then((m) => m.libsodium()));

  let mode: Mode = 'hide';
  let carrierKind: CarrierKind = 'image';
  let secretKind: SecretKind = 'text';
  let bpc: 1 | 2 = 1;

  let cover: LoadedCover | null = null;
  let secretFile: { file: File; bytes: Uint8Array } | null = null;
  let lastStegoImg: Img | null = null;
  let lastOutBlob: Blob | null = null;
  let lastOutName = '';
  let showLsbPlane = false;

  let revealFile: LoadedStego | null = null;
  let lastExtracted: ExtractedSecret | null = null;

  let outPreviewUrl: string | null = null;
  let outAudioUrl: string | null = null;
  const revokeOutUrls = () => {
    if (outPreviewUrl) { URL.revokeObjectURL(outPreviewUrl); outPreviewUrl = null; }
    if (outAudioUrl) { URL.revokeObjectURL(outAudioUrl); outAudioUrl = null; }
  };

  const live = h('div', { class: 'sg-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  // ---- Top Mode Switch
  const modeSeg = segmented<Mode>(
    [
      ['hide', 'Hide a secret'],
      ['reveal', 'Reveal a secret'],
    ],
    'hide',
    (v) => {
      mode = v;
      if (v === 'reveal') photoPicker.camera.stop();
      syncViews();
    },
  );

  // =========================================================================
  // HIDE VIEW
  // =========================================================================
  const carrierSeg = segmented<CarrierKind>(
    [
      ['image', 'Photo → PNG'],
      ['audio', 'Audio → WAV'],
    ],
    'image',
    (v) => {
      carrierKind = v;
      if (v === 'audio') photoPicker.camera.stop();
      cover = null;
      clearHideResult();
      syncHideCarrier();
      updateCapacity();
    },
  );

  const photoPicker = imagePicker({
    accept: 'image/*,.heic,.heif,.avif',
    label: 'Choose a cover photo',
    hint: 'JPG, PNG, WebP, HEIC or camera snap — exported as lossless PNG so hidden bits stay intact',
    onFiles: (files) => files[0] && loadCoverImage(files[0]),
  });

  const audioCoverPicker = filePicker({
    accept: '.wav,.mp3,.flac,.m4a,.ogg,.opus,.aac,.webm,audio/*',
    label: 'Choose a cover audio clip',
    hint: 'WAV, MP3, FLAC, M4A, OGG — exported as lossless 16-bit PCM WAV',
    onFiles: (files) => files[0] && loadCoverAudio(files[0]),
  });

  const coverInfoEl = h('div', { class: 'sg-info-row' });
  const coverAlphaNote = h('div');

  const secretKindSeg = segmented<SecretKind>(
    [
      ['text', 'Text message'],
      ['file', 'Secret file'],
    ],
    'text',
    (v) => {
      secretKind = v;
      syncSecretInput();
      updateCapacity();
    },
  );

  const secretTextEl = h('textarea', {
    id: 'sg-secret-text',
    rows: 4,
    placeholder: 'Type the secret note, recovery phrase, or message to hide…',
    oninput: () => updateCapacity(),
  }) as HTMLTextAreaElement;

  const secretFileStatus = h('div', { class: 'muted small' }, 'No secret file selected yet.');
  const secretFilePicker = filePicker({
    accept: '',
    label: 'Choose a secret file to hide',
    hint: 'Filename and MIME type are preserved inside the hidden payload',
    onFiles: async (files) => {
      const f = files[0];
      if (!f) return;
      if (!f.size) { toast('Secret file is empty (0 bytes).', 'err'); return; }
      const bytes = new Uint8Array(await f.arrayBuffer());
      secretFile = { file: f, bytes };
      secretFileStatus.textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      updateCapacity();
    },
  });
  const secretFileWrap = stack(secretFilePicker, secretFileStatus);

  const hidePwInput = h('input', {
    id: 'sg-hide-pw',
    type: 'password',
    autocomplete: 'new-password',
    placeholder: 'Optional — encrypts with Argon2id + ChaCha20-Poly1305',
    oninput: () => updateCapacity(),
  }) as HTMLInputElement;
  const hidePwToggle = button('Show', () => {
    const show = hidePwInput.type === 'password';
    hidePwInput.type = show ? 'text' : 'password';
    hidePwToggle.setLabel(show ? 'Hide' : 'Show');
    hidePwToggle.setAttribute('aria-pressed', String(show));
  }, { variant: 'ghost', small: true });
  hidePwToggle.setAttribute('aria-pressed', 'false');

  const bpcSeg = segmented<'1' | '2'>(
    [
      ['1', '1-bit LSB (stealth)'],
      ['2', '2-bit LSB (2× capacity)'],
    ],
    '1',
    (v) => {
      bpc = v === '2' ? 2 : 1;
      updateCapacity();
    },
  );

  const capLabel = h('div', { class: 'sg-cap-label small' }, 'Select a cover photo or audio clip to see hidden capacity.');
  const capFill = h('div', { class: 'sg-cap-fill' });
  const capBar = h('div', { class: 'sg-cap-bar', role: 'progressbar', 'aria-label': 'Hidden message capacity used', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, capFill);
  const capBox = h('div', { class: 'sg-cap-box' }, capLabel, capBar);

  const hideBtn = button('Hide & create file', () => void runHide(), { variant: 'primary', icon: 'Lock' });
  const hideClearBtn = button('Reset', () => {
    cover = null;
    secretFile = null;
    secretTextEl.value = '';
    hidePwInput.value = '';
    secretFileStatus.textContent = 'No secret file selected yet.';
    coverInfoEl.replaceChildren();
    coverAlphaNote.replaceChildren();
    clearHideResult();
    updateCapacity();
    announce('Reset Hide form.');
  }, { variant: 'ghost' });

  const secretTextWrap = field('Secret message', secretTextEl);
  const hideFormCard = card('1. Cover & Secret', stack(
    field('Carrier type', carrierSeg),
    photoPicker,
    audioCoverPicker,
    coverInfoEl,
    coverAlphaNote,
    field('What to hide', secretKindSeg),
    secretTextWrap,
    secretFileWrap,
    field(
      'Password (optional)',
      h('div', { class: 'sg-pw-row' }, hidePwInput, hidePwToggle),
      'Leave blank to hide without a password, or set a strong password for Argon2id + ChaCha20-Poly1305 AEAD encryption.',
    ),
    field('Embedding depth', bpcSeg),
    capBox,
    note('Always share the generated PNG or WAV untouched (for example as a Document/File). Chat apps that re-compress photos to JPEG will erase hidden LSB bits.', 'info'),
    row(hideBtn, hideClearBtn),
  ));

  // Hide Result Card
  const outBadges = h('div', { class: 'sg-badges' });
  const outCanvas = h('canvas', { class: 'sg-preview-canvas' }) as HTMLCanvasElement;
  const outAudioEl = h('audio', { class: 'sg-audio', controls: true }) as HTMLAudioElement;
  const lsbToggleBtn = button('Inspect LSB plane', () => void toggleLsbPreview(), { icon: 'Eye', small: true });
  lsbToggleBtn.setAttribute('aria-pressed', 'false');
  const outDownloadBtn = button('Download stego file', () => {
    if (!lastOutBlob) return;
    downloadBlob(lastOutBlob, lastOutName);
    toast(`Saved ${lastOutName}`, 'ok');
  }, { variant: 'primary', icon: 'Download' });
  const outCaption = h('div', { class: 'muted small' });

  const canvasWrap = h('div', { class: 'sg-canvas-wrap' }, outCanvas);
  const hideResultCard = card('2. Stego File Ready', stack(
    outBadges,
    row(outDownloadBtn, lsbToggleBtn),
    outCaption,
    canvasWrap,
    outAudioEl,
  ));
  hideResultCard.hidden = true;

  // =========================================================================
  // REVEAL VIEW
  // =========================================================================
  const revealPicker = filePicker({
    accept: '.png,.wav,image/png,audio/wav',
    label: 'Choose a stego PNG image or WAV audio file',
    hint: 'Must be the untouched PNG or 16-bit WAV produced by Hidden Message',
    onFiles: (files) => files[0] && loadRevealFile(files[0]),
  });

  const revealStatusEl = h('div');
  const revealPwInput = h('input', {
    id: 'sg-reveal-pw',
    type: 'password',
    autocomplete: 'current-password',
    placeholder: 'Enter password to unlock hidden payload',
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') void runReveal(); },
  }) as HTMLInputElement;
  const revealPwToggle = button('Show', () => {
    const show = revealPwInput.type === 'password';
    revealPwInput.type = show ? 'text' : 'password';
    revealPwToggle.setLabel(show ? 'Hide' : 'Show');
    revealPwToggle.setAttribute('aria-pressed', String(show));
  }, { variant: 'ghost', small: true });
  revealPwToggle.setAttribute('aria-pressed', 'false');
  const revealPwWrap = field('Password', h('div', { class: 'sg-pw-row' }, revealPwInput, revealPwToggle));
  revealPwWrap.hidden = true;

  const revealUnlockBtn = button('Unlock & reveal', () => void runReveal(), { variant: 'primary', icon: 'Unlock' });
  revealUnlockBtn.hidden = true;
  const revealClearBtn = button('Clear', () => {
    revealFile = null;
    lastExtracted = null;
    revealPwInput.value = '';
    revealStatusEl.replaceChildren();
    revealPwWrap.hidden = true;
    revealUnlockBtn.hidden = true;
    revealResultCard.hidden = true;
    announce('Cleared Reveal view.');
  }, { variant: 'ghost', small: true });

  const revealInputCard = card('Open Stego File', stack(
    revealPicker,
    revealStatusEl,
    revealPwWrap,
    row(revealUnlockBtn, revealClearBtn),
  ));

  const revealedBadges = h('div', { class: 'sg-badges' });
  const revealedTextPre = h('pre', {
    class: 'sg-revealed-text',
    tabindex: '0',
    role: 'region',
    'aria-label': 'Revealed secret message',
  });
  const revealedFileMeta = h('div', { class: 'sg-file-meta' });
  const copySecretBtn = button('Copy message', () => {
    if (lastExtracted?.kind === 'text' && lastExtracted.text != null) void copy(lastExtracted.text);
  }, { variant: 'primary', icon: 'Copy' });
  const saveSecretFileBtn = button('Download extracted file', () => {
    if (!lastExtracted) return;
    const blob = new Blob([lastExtracted.bytes as BlobPart], { type: lastExtracted.mime || 'application/octet-stream' });
    downloadBlob(blob, lastExtracted.filename || 'extracted.bin');
    toast(`Saved ${lastExtracted.filename || 'extracted.bin'}`, 'ok');
  }, { variant: 'primary', icon: 'Download' });

  const revealResultCard = card('Revealed Secret', stack(
    revealedBadges,
    revealedTextPre,
    revealedFileMeta,
    row(copySecretBtn, saveSecretFileBtn),
  ));
  revealResultCard.hidden = true;

  const hideSection = stack(hideFormCard, hideResultCard);
  const revealSection = stack(revealInputCard, revealResultCard);

  // =========================================================================
  // HELPERS & SYNC
  // =========================================================================
  function syncViews() {
    hideSection.hidden = mode !== 'hide';
    revealSection.hidden = mode !== 'reveal';
  }

  function syncHideCarrier() {
    photoPicker.hidden = carrierKind !== 'image';
    audioCoverPicker.hidden = carrierKind !== 'audio';
  }

  function syncSecretInput() {
    secretTextWrap.hidden = secretKind !== 'text';
    secretFileWrap.hidden = secretKind !== 'file';
  }

  function clearHideResult() {
    revokeOutUrls();
    lastStegoImg = null;
    lastOutBlob = null;
    lastOutName = '';
    showLsbPlane = false;
    lsbToggleBtn.setLabel('Inspect LSB plane');
    lsbToggleBtn.setAttribute('aria-pressed', 'false');
    outAudioEl.removeAttribute('src');
    outAudioEl.load();
    hideResultCard.hidden = true;
  }

  function currentSecretBytes(): number {
    if (secretKind === 'text') return new TextEncoder().encode(secretTextEl.value).length;
    return secretFile?.bytes.length ?? 0;
  }

  function updateCapacity() {
    if (!cover) {
      capLabel.textContent = 'Select a cover photo or audio clip to see hidden capacity.';
      capFill.style.width = '0%';
      capFill.classList.remove('is-over');
      capBar.setAttribute('aria-valuenow', '0');
      hideBtn.disabled = true;
      return;
    }
    const encrypted = hidePwInput.value.length > 0;
    const cap = cover.kind === 'image' && cover.img
      ? maxImagePayloadBytes(cover.img.width, cover.img.height, bpc, encrypted)
      : cover.wav
        ? maxAudioPayloadBytes(cover.wav.samples.length, bpc, encrypted)
        : 0;
    const used = currentSecretBytes();
    const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 100;
    const over = used > cap && cap > 0;
    capLabel.textContent = cap <= 0
      ? 'This cover file is too small to store a hidden message.'
      : `Payload: ${fmtBytes(used)} of ${fmtBytes(cap)} max (${bpc}-bit LSB${encrypted ? ', encrypted' : ''}${over ? ' — exceeds capacity before compression' : ''})`;
    capFill.style.width = `${used > 0 ? Math.max(2, pct) : 0}%`;
    capFill.classList.toggle('is-over', over || cap <= 0);
    capBar.setAttribute('aria-valuenow', String(pct));
    hideBtn.disabled = cap <= 0 || used === 0;
  }

  async function loadCoverImage(file: File) {
    announce(`Opening ${file.name}…`);
    try {
      if (!file.size) throw new Error('Image file is empty (0 bytes).');
      const { loadImg, onWhite } = await import('../lib/imgio');
      const raw = await loadImg(file);
      let hadAlpha = false;
      for (let i = 3; i < raw.data.length; i += 4) {
        if (raw.data[i] !== 255) { hadAlpha = true; break; }
      }
      const opaque = hadAlpha ? onWhite(raw) : raw;
      cover = { kind: 'image', name: file.name, img: opaque, hadAlpha };
      clearHideResult();
      coverInfoEl.replaceChildren(
        h('span', { class: 'sg-badge' }, file.name),
        h('span', { class: 'sg-badge' }, `${opaque.width} × ${opaque.height} px`),
        h('span', { class: 'sg-badge' }, `1-bit max ${fmtBytes(maxImagePayloadBytes(opaque.width, opaque.height, 1, true))}`),
      );
      coverAlphaNote.replaceChildren(
        hadAlpha
          ? note('Transparent areas were flattened onto white so PNG alpha premultiplication cannot disturb hidden RGB bits.', 'info')
          : h('span'),
      );
      updateCapacity();
      announce(`Loaded cover photo ${file.name} (${opaque.width} by ${opaque.height}).`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    }
  }

  async function loadCoverAudio(file: File) {
    announce(`Opening ${file.name}…`);
    try {
      if (!file.size) throw new Error('Audio file is empty (0 bytes).');
      const rawBytes = new Uint8Array(await file.arrayBuffer());
      let wav = isWavHeader(rawBytes) ? parseWavPcm16(rawBytes) : null;
      if (!wav) {
        const { decodeAudio, channelsOf } = await import('../lib/audio-client');
        const buf = await decodeAudio(file);
        const chs = channelsOf(buf);
        wav = { samples: floatChannelsToPcm16(chs), sampleRate: buf.sampleRate, channels: chs.length };
      }
      cover = { kind: 'audio', name: file.name, wav };
      clearHideResult();
      const dur = wav.samples.length / (wav.sampleRate * wav.channels);
      coverInfoEl.replaceChildren(
        h('span', { class: 'sg-badge' }, file.name),
        h('span', { class: 'sg-badge' }, `${wav.sampleRate} Hz · ${wav.channels} ch · ${dur.toFixed(1)} s`),
        h('span', { class: 'sg-badge' }, `1-bit max ${fmtBytes(maxAudioPayloadBytes(wav.samples.length, 1, true))}`),
      );
      coverAlphaNote.replaceChildren();
      updateCapacity();
      announce(`Loaded cover audio ${file.name}.`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    }
  }

  async function paintCanvasPreview(img: Img) {
    const { paint, previewOf } = await import('../lib/imgio');
    const prev = previewOf(img, 960);
    if (showLsbPlane) {
      const stego = await loadStego();
      const vis = stego.lsbVisual(prev.data, prev.width * prev.height, 0);
      paint({ data: vis, width: prev.width, height: prev.height }, outCanvas);
      outCaption.textContent = 'Amplified bit-0 (LSB) plane — scattered dots show uniformly dispersed hidden data.';
    } else {
      paint(prev, outCanvas);
      outCaption.textContent = 'Stego PNG preview — visually indistinguishable from the original cover photo.';
    }
  }

  async function toggleLsbPreview() {
    if (!lastStegoImg) return;
    showLsbPlane = !showLsbPlane;
    lsbToggleBtn.setLabel(showLsbPlane ? 'Show normal photo' : 'Inspect LSB plane');
    lsbToggleBtn.setAttribute('aria-pressed', String(showLsbPlane));
    await paintCanvasPreview(lastStegoImg);
  }

  async function runHide() {
    if (!cover) { toast('Choose a cover photo or audio clip first.', 'err'); return; }
    hideBtn.disabled = true;
    announce('Hiding secret locally in WebAssembly…');
    try {
      const [stego, sodium] = await Promise.all([loadStego(), loadSodium()]);
      const input = secretKind === 'text'
        ? { kind: 'text' as const, text: secretTextEl.value }
        : { kind: 'file' as const, filename: secretFile?.file.name, mime: secretFile?.file.type, bytes: secretFile?.bytes };
      const password = hidePwInput.value;

      clearHideResult();

      if (cover.kind === 'image' && cover.img) {
        const res = embedInRgba(stego, sodium, cover.img.data, cover.img.width, cover.img.height, input, { password, bpc });
        const stegoImg: Img = { data: res.rgba, width: res.width, height: res.height };
        const { encodeImg } = await import('../lib/imgio');
        const pngBlob = await encodeImg(stegoImg, 'png');
        lastStegoImg = stegoImg;
        lastOutBlob = pngBlob;
        lastOutName = `${stemOf(cover.name)}-hidden.png`;

        outBadges.replaceChildren(
          h('span', { class: 'sg-badge sg-badge-ok' }, `PSNR ${res.psnrDb.toFixed(1)} dB`),
          h('span', { class: 'sg-badge' }, `${res.bpc}-bit LSB`),
          h('span', { class: 'sg-badge' }, res.encrypted ? 'Argon2id + ChaCha20-Poly1305' : 'Unencrypted + CRC-32'),
          h('span', { class: 'sg-badge' }, res.compressed ? 'Compressed' : 'Uncompressed'),
          h('span', { class: 'sg-badge' }, `PNG ${fmtBytes(pngBlob.size)}`),
        );
        outDownloadBtn.setLabel(`Download ${lastOutName}`);
        lsbToggleBtn.hidden = false;
        canvasWrap.hidden = false;
        outAudioEl.hidden = true;
        await paintCanvasPreview(stegoImg);
      } else if (cover.kind === 'audio' && cover.wav) {
        const res = embedInPcm16(stego, sodium, cover.wav.samples, input, { password, bpc });
        const wavBytes = encodeWavPcm16(res.samples, cover.wav.sampleRate, cover.wav.channels);
        const wavBlob = new Blob([wavBytes as BlobPart], { type: 'audio/wav' });
        lastOutBlob = wavBlob;
        lastOutName = `${stemOf(cover.name)}-hidden.wav`;
        outAudioUrl = URL.createObjectURL(wavBlob);
        outAudioEl.src = outAudioUrl;

        outBadges.replaceChildren(
          h('span', { class: 'sg-badge sg-badge-ok' }, `SNR ${res.snrDb.toFixed(1)} dB`),
          h('span', { class: 'sg-badge' }, `${res.bpc}-bit LSB`),
          h('span', { class: 'sg-badge' }, res.encrypted ? 'Argon2id + ChaCha20-Poly1305' : 'Unencrypted + CRC-32'),
          h('span', { class: 'sg-badge' }, `WAV ${fmtBytes(wavBlob.size)}`),
        );
        outDownloadBtn.setLabel(`Download ${lastOutName}`);
        lsbToggleBtn.hidden = true;
        canvasWrap.hidden = true;
        outAudioEl.hidden = false;
        outCaption.textContent = '16-bit PCM WAV ready — noise floor shift is below −80 dB (inaudible).';
      }

      hideResultCard.hidden = false;
      toast('Hidden message embedded successfully', 'ok');
      announce(`Stego file ${lastOutName} is ready to download.`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    } finally {
      updateCapacity();
    }
  }

  // =========================================================================
  // REVEAL LOGIC
  // =========================================================================
  async function loadRevealFile(file: File) {
    revealFile = null;
    lastExtracted = null;
    revealResultCard.hidden = true;
    revealPwWrap.hidden = true;
    revealUnlockBtn.hidden = true;
    revealStatusEl.replaceChildren();
    announce(`Inspecting ${file.name}…`);

    try {
      if (!file.size) throw new Error('File is empty (0 bytes).');
      const stego = await loadStego();
      const rawBytes = new Uint8Array(await file.arrayBuffer());

      if (isWavHeader(rawBytes)) {
        const wav = parseWavPcm16(rawBytes);
        if (!wav) throw new Error('This WAV is not an uncompressed 16-bit PCM WAV file.');
        const header = inspectPcm16Header(stego, wav.samples);
        revealFile = { kind: 'audio', name: file.name, wav, header };
      } else {
        const { loadImg } = await import('../lib/imgio');
        const img = await loadImg(file);
        const header = inspectRgbaHeader(stego, img.data, img.width, img.height);
        revealFile = { kind: 'image', name: file.name, img, header };
      }

      if (!revealFile.header) {
        revealStatusEl.replaceChildren(
          note(`No hidden SuperUtils message was found in ${file.name}. Make sure the file was sent untouched as a PNG or 16-bit WAV (not re-compressed to JPEG).`, 'warn'),
        );
        announce('No hidden message found in this file.');
        return;
      }

      const hdr = revealFile.header;
      const summary = `Hidden ${hdr.isFile ? 'file' : 'text message'} detected in ${file.name} (${hdr.bpc}-bit LSB, ${fmtBytes(hdr.bodyLen)}${hdr.encrypted ? ', password-protected' : ', unencrypted'}).`;
      revealStatusEl.replaceChildren(note(summary, 'info'));

      if (hdr.encrypted) {
        revealPwWrap.hidden = false;
        revealUnlockBtn.hidden = false;
        revealPwInput.focus();
        announce(summary + ' Enter password to unlock.');
      } else {
        await runReveal();
      }
    } catch (e) {
      revealStatusEl.replaceChildren(note(errMsg(e), 'err'));
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    }
  }

  async function runReveal() {
    if (!revealFile || !revealFile.header) return;
    revealUnlockBtn.disabled = true;
    announce('Extracting hidden message…');
    try {
      const stego = await loadStego();
      const sodium = revealFile.header.encrypted ? await loadSodium() : null;
      const pw = revealPwInput.value;
      const extracted = revealFile.kind === 'image' && revealFile.img
        ? extractFromRgba(stego, sodium, revealFile.img.data, revealFile.img.width, revealFile.img.height, pw)
        : extractFromPcm16(stego, sodium, revealFile.wav!.samples, pw);

      lastExtracted = extracted;
      revealedBadges.replaceChildren(
        h('span', { class: 'sg-badge sg-badge-ok' }, extracted.header.encrypted ? 'Verified (ChaCha20-Poly1305)' : 'Verified (CRC-32)'),
        h('span', { class: 'sg-badge' }, extracted.kind === 'file' ? 'Hidden file' : 'Hidden text'),
        h('span', { class: 'sg-badge' }, `${extracted.header.bpc}-bit LSB`),
        h('span', { class: 'sg-badge' }, fmtBytes(extracted.bytes.length)),
      );

      if (extracted.kind === 'text') {
        revealedTextPre.hidden = false;
        revealedTextPre.textContent = extracted.text ?? '';
        revealedFileMeta.hidden = true;
        copySecretBtn.hidden = false;
        saveSecretFileBtn.hidden = true;
      } else {
        revealedTextPre.hidden = true;
        revealedFileMeta.hidden = false;
        revealedFileMeta.replaceChildren(
          h('strong', null, extracted.filename),
          h('span', { class: 'muted small' }, ` · ${extracted.mime} · ${fmtBytes(extracted.bytes.length)}`),
        );
        copySecretBtn.hidden = true;
        saveSecretFileBtn.hidden = false;
        saveSecretFileBtn.setLabel(`Download ${extracted.filename}`);
      }

      revealResultCard.hidden = false;
      toast('Hidden secret revealed!', 'ok');
      announce('Hidden secret revealed and verified.');
    } catch (e) {
      revealResultCard.hidden = true;
      revealStatusEl.replaceChildren(note(errMsg(e), 'err'));
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    } finally {
      revealUnlockBtn.disabled = false;
    }
  }

  syncViews();
  syncHideCarrier();
  syncSecretInput();
  updateCapacity();

  root.replaceChildren(
    card(null, stack(modeSeg, live)),
    hideSection,
    revealSection,
  );

  return () => {
    photoPicker.camera.dispose();
    revokeOutUrls();
  };
};
