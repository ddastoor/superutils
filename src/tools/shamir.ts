// Shamir Secret Split (potentials #9) — PC + mobile, Security.
// Split a password, recovery seed, emergency instructions, or small file (<= 64 KB) into N parts so any K parts
// recover it and fewer than K reveal mathematically nothing. Constant-time GF(256) polynomial split & Lagrange
// interpolation with SHA-256-64 integrity verification run in our own shamir.wasm (~10 KB, loaded lazily on first
// Split or Combine). Optional per-share QR code (lazily loaded zxing via qrdraw.ts). Everything stays on the device.
import {
  h, card, button, segmented, field, input, textarea, filePicker, note, clear, copy,
  downloadBlob, errMsg, type Mount,
} from '../ui';
import { shamir as shamirEngine, type ShamirEngine } from '../wasm/shamir';
import {
  MAX_SECRET_BYTES, splitSecret, inspectShares, recoverSecret, formatShareFile,
  type EncodedShare,
} from '../lib/shamir';
import './shamir.css';

export const mount: Mount = (root) => {
  let eng: ShamirEngine | null = null;
  let gone = false;
  const loadEng = async () => (eng ||= await shamirEngine());

  // ---- Mode: Split vs Recover ----
  let mode: 'split' | 'recover' = 'split';
  let inputKind: 't' | 'f' = 't';
  let pickedFile: { name: string; bytes: Uint8Array } | null = null;
  let lastShares: EncodedShare[] = [];

  const modeSeg = segmented<'split' | 'recover'>(
    [['split', 'Split a secret'], ['recover', 'Recover from shares']],
    mode,
    (v) => { mode = v; syncMode(); },
  );

  // ---- Split Pane ----
  const kindSeg = segmented<'t' | 'f'>(
    [['t', 'Text / password'], ['f', 'Small file (≤ 64 KB)']],
    inputKind,
    (v) => { inputKind = v; syncInputKind(); },
  );

  const secretTa = textarea({
    rows: 4,
    mono: true,
    placeholder: 'Paste a master password, seed phrase, recovery codes, or emergency notes…',
  });
  const secretField = field('Secret to split', secretTa);

  const fileInfo = h('div', { class: 'sh-file-info muted' }, '');
  const filePick = filePicker({
    label: 'Choose a small file (≤ 64 KB)',
    hint: 'Keys, recovery codes, or a short document — max 64 KB',
    onFiles: async (files) => {
      const f = files[0];
      if (!f) return;
      if (f.size === 0) { pickedFile = null; fileInfo.textContent = ''; clear(splitStatus).append(note('That file is empty (0 bytes).', 'warn')); return; }
      if (f.size > MAX_SECRET_BYTES) {
        pickedFile = null; fileInfo.textContent = '';
        clear(splitStatus).append(note(`File is ${(f.size / 1024).toFixed(1)} KB — maximum for Shamir splitting is 64 KB. For larger files, encrypt the file with Sodium Encrypt first and split its passphrase here.`, 'warn'));
        return;
      }
      pickedFile = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
      fileInfo.textContent = `Selected: ${f.name} (${f.size.toLocaleString()} bytes)`;
      clear(splitStatus);
    },
  });
  const fileWrap = h('div', { class: 'sh-file-wrap' }, filePick, fileInfo);

  const nIn = input({ type: 'number', value: 5, min: 2, max: 20, step: 1, attrs: { class: 'input sh-num', 'aria-label': 'Total shares (N)' } }) as HTMLInputElement;
  const kIn = input({ type: 'number', value: 3, min: 2, max: 20, step: 1, attrs: { class: 'input sh-num', 'aria-label': 'Shares needed to recover (K)' } }) as HTMLInputElement;
  const labelIn = input({ placeholder: 'e.g. Family vault key (optional, printed on share files only)', attrs: { class: 'input', maxlength: '64', 'aria-label': 'Optional share label' } }) as HTMLInputElement;

  const splitBtn = button('Split secret into shares', () => void doSplit(), { variant: 'primary', icon: 'Split' });
  const clearSplitBtn = button('Clear', () => clearSplit(), { icon: 'Trash2', small: true, variant: 'ghost' });
  const splitStatus = h('div', { class: 'sh-status', role: 'status', 'aria-live': 'polite' });
  const sharesBox = h('div', { class: 'sh-shares' });

  const splitCard = card('Split a Secret into N Shares',
    h('div', { class: 'sh-kind-row' }, kindSeg),
    secretField,
    fileWrap,
    h('div', { class: 'sh-params' },
      field('Total shares (N)', nIn, '2 – 20 (up to 255)'),
      field('Needed to recover (K)', kIn, 'Any K recover; K − 1 reveal nothing'),
      field('Label (optional)', labelIn),
    ),
    h('div', { class: 'sh-actions' }, splitBtn, clearSplitBtn),
    splitStatus,
    sharesBox,
  );

  // ---- Recover Pane ----
  const pasteTa = textarea({
    rows: 6,
    mono: true,
    placeholder: 'Paste K shares here (one per line: SU-SHAMIR-1:…) or drop share .txt files below',
  });
  const shareFilesPick = filePicker({
    accept: '.txt,text/plain',
    multiple: true,
    compact: true,
    label: 'Load share .txt files',
    onFiles: async (files) => {
      const parts: string[] = [];
      if (pasteTa.value.trim()) parts.push(pasteTa.value.trim());
      for (const f of files) parts.push((await f.text()).trim());
      pasteTa.value = parts.filter(Boolean).join('\n');
      void doInspect();
    },
  });
  const recoverBtn = button('Recover secret', () => void doRecover(), { variant: 'primary', icon: 'KeyRound' });
  const clearRecBtn = button('Clear', () => clearRecover(), { icon: 'Trash2', small: true, variant: 'ghost' });
  const recStatus = h('div', { class: 'sh-status', role: 'status', 'aria-live': 'polite' });
  const recOut = h('div', { class: 'sh-rec-out' });

  let inspectTimer = 0;
  pasteTa.addEventListener('input', () => {
    clearTimeout(inspectTimer);
    if (!pasteTa.value.trim()) { clear(recStatus); clear(recOut); return; }
    inspectTimer = window.setTimeout(() => void doInspect(), 180);
  });

  const recoverCard = card('Recover Secret from K Shares',
    field('Paste shares (one per line)', pasteTa),
    h('div', { class: 'sh-upload-row' }, shareFilesPick),
    h('div', { class: 'sh-actions' }, recoverBtn, clearRecBtn),
    recStatus,
    recOut,
  );

  // ---- Helpers ----
  function syncMode() {
    splitCard.hidden = mode !== 'split';
    recoverCard.hidden = mode !== 'recover';
  }
  function syncInputKind() {
    secretField.hidden = inputKind !== 't';
    fileWrap.hidden = inputKind !== 'f';
  }

  function clearSplit() {
    secretTa.value = '';
    pickedFile = null;
    fileInfo.textContent = '';
    lastShares = [];
    clear(splitStatus);
    clear(sharesBox);
  }

  function clearRecover() {
    pasteTa.value = '';
    clear(recStatus);
    clear(recOut);
  }

  async function doSplit() {
    clear(splitStatus);
    clear(sharesBox);
    const n = Math.trunc(Number(nIn.value));
    const k = Math.trunc(Number(kIn.value));
    if (!Number.isInteger(n) || !Number.isInteger(k) || k < 2 || n < k || n > 255) {
      splitStatus.append(note('Check N and K: you need 2 ≤ K ≤ N ≤ 255 (for example, 3 of 5).', 'warn'));
      return;
    }

    let secretBytes: Uint8Array;
    let filename = '';
    if (inputKind === 't') {
      const txt = secretTa.value;
      if (!txt.length) {
        splitStatus.append(note('Type or paste a secret to split first.', 'warn'));
        return;
      }
      secretBytes = new TextEncoder().encode(txt);
      if (secretBytes.length > MAX_SECRET_BYTES) {
        splitStatus.append(note(`Secret is ${(secretBytes.length / 1024).toFixed(1)} KB — maximum is 64 KB.`, 'warn'));
        return;
      }
    } else {
      if (!pickedFile) {
        splitStatus.append(note('Choose a file (≤ 64 KB) to split first.', 'warn'));
        return;
      }
      secretBytes = pickedFile.bytes;
      filename = pickedFile.name;
    }

    try {
      const e = await loadEng();
      if (gone) return;
      lastShares = splitSecret(e, { secret: secretBytes, n, k, kind: inputKind, filename });
    } catch (err) {
      splitStatus.append(note(errMsg(err), 'err'));
      return;
    }

    const lbl = labelIn.value.trim();
    splitStatus.append(note(`Split into ${n} shares (Split ID ${lastShares[0].setId}). Any ${k} shares recover the exact secret; ${k - 1} or fewer reveal nothing. Give each share to a different trusted person or location.`, 'ok'));

    const allActions = h('div', { class: 'sh-all-actions' },
      button('Copy all shares', async () => {
        await copy(lastShares.map((s) => s.token).join('\n'));
        clear(splitStatus).append(note('All shares copied — distribute them separately and clear your clipboard afterward.', 'ok'));
      }, { icon: 'Copy', small: true }),
      button('Test recovery now', () => {
        pasteTa.value = lastShares.slice(0, k).map((s) => s.token).join('\n');
        mode = 'recover';
        modeSeg.value = 'recover';
        syncMode();
        void doRecover();
      }, { icon: 'ShieldCheck', small: true }),
    );
    sharesBox.append(allActions);

    for (const sh of lastShares) {
      const qrBox = h('div', { class: 'sh-qr', hidden: true, role: 'img', 'aria-label': `QR code for share ${sh.index}` });
      const qrBtn = button('QR', async () => {
        if (!qrBox.hidden) { qrBox.hidden = true; return; }
        if (sh.token.length > 2200) {
          clear(splitStatus).append(note(`Share #${sh.index} is too large for a single QR code (${sh.token.length} chars) — save it as a .txt file instead.`, 'warn'));
          return;
        }
        qrBox.hidden = false;
        if (!qrBox.childElementCount) {
          qrBox.textContent = 'Drawing QR…';
          try {
            const { qrSvg } = await import('../lib/qrdraw');
            const svg = await qrSvg(sh.token);
            if (!gone) qrBox.innerHTML = svg;
          } catch (err) {
            qrBox.textContent = errMsg(err);
          }
        }
      }, { icon: 'QrCode', small: true, variant: 'ghost', title: `Show QR code for share ${sh.index}` });

      const item = h('div', { class: 'sh-share' },
        h('div', { class: 'sh-share-head' },
          h('strong', null, `Share ${sh.index} of ${sh.total}`),
          h('span', { class: 'muted small' }, `Need ${sh.threshold} · ID ${sh.setId}`),
          h('div', { class: 'sh-share-btns' },
            button('Copy', async () => {
              await copy(sh.token);
              clear(splitStatus).append(note(`Share #${sh.index} copied.`, 'ok'));
            }, { icon: 'Copy', small: true }),
            button('Save .txt', () => {
              const txt = formatShareFile(sh, lbl);
              downloadBlob(new Blob([txt], { type: 'text/plain;charset=utf-8' }), `shamir-share-${sh.index}-of-${sh.total}-${sh.setId}.txt`);
            }, { icon: 'Download', small: true }),
            qrBtn,
          ),
        ),
        h('code', { class: 'sh-token' }, sh.token),
        qrBox,
      );
      sharesBox.append(item);
    }
  }

  async function doInspect() {
    const raw = pasteTa.value.trim();
    if (!raw) { clear(recStatus); clear(recOut); return; }
    try {
      const e = await loadEng();
      if (gone) return;
      const info = inspectShares(e, raw);
      clear(recStatus);
      for (const err of info.errors) recStatus.append(note(err, 'err'));
      for (const w of info.warnings) recStatus.append(note(w, 'warn'));
      if (info.shares.length && !info.errors.length) {
        if (info.ready) {
          recStatus.append(note(`${info.shares.length} valid shares from split ${info.setId} — ready to recover.`, 'ok'));
        } else {
          recStatus.append(note(`${info.shares.length} of ${info.shares[0].threshold} shares valid (split ${info.setId}) — paste ${info.needed} more distinct ${info.needed === 1 ? 'share' : 'shares'}.`, 'info'));
        }
      }
    } catch (err) {
      clear(recStatus).append(note(errMsg(err), 'err'));
    }
  }

  async function doRecover() {
    clear(recStatus);
    clear(recOut);
    const raw = pasteTa.value.trim();
    if (!raw) { recStatus.append(note('Paste at least K shares first.', 'warn')); return; }
    try {
      const e = await loadEng();
      if (gone) return;
      const info = inspectShares(e, raw);
      for (const err of info.errors) recStatus.append(note(err, 'err'));
      for (const w of info.warnings) recStatus.append(note(w, 'warn'));
      if (info.errors.length) return;
      if (!info.shares.length) { recStatus.append(note('No valid SU-SHAMIR-1 shares found.', 'warn')); return; }
      if (!info.ready) {
        recStatus.append(note(`Need ${info.needed} more distinct ${info.needed === 1 ? 'share' : 'shares'} (${info.shares.length} of ${info.shares[0].threshold} provided).`, 'warn'));
        return;
      }

      const recovered = recoverSecret(e, info.shares);
      recStatus.append(note(`Secret recovered and SHA-256 integrity verified from ${info.shares[0].threshold} shares (split ${info.setId}).`, 'ok'));

      if (recovered.kind === 't' && recovered.text != null) {
        const outTa = textarea({ rows: 4, readonly: true, mono: true, value: recovered.text });
        outTa.setAttribute('aria-label', 'Recovered secret');
        recOut.append(
          field('Recovered secret', outTa),
          h('div', { class: 'sh-actions' },
            button('Copy recovered secret', () => copy(recovered.text!), { variant: 'primary', icon: 'Copy' }),
            button('Download .txt', () => downloadBlob(new Blob([recovered.text!], { type: 'text/plain;charset=utf-8' }), `recovered-${info.setId}.txt`), { icon: 'Download', small: true }),
          ),
        );
      } else {
        recOut.append(
          note(`Recovered file: ${recovered.filename} (${recovered.bytes.length.toLocaleString()} bytes).`, 'ok'),
          h('div', { class: 'sh-actions' },
            button(`Download ${recovered.filename}`, () => downloadBlob(new Blob([new Uint8Array(recovered.bytes)]), recovered.filename), { variant: 'primary', icon: 'Download' }),
          ),
        );
      }
    } catch (err) {
      recStatus.append(note(errMsg(err), 'err'));
    }
  }

  root.append(
    h('div', { class: 'sh-mode-bar' }, modeSeg),
    splitCard,
    recoverCard,
    note('Information-theoretic security over GF(256) in WebAssembly: fewer than K shares reveal zero bits of your secret, even against unlimited computing power. Each split includes a 64-bit SHA-256 integrity tag so typos or tampered shares are caught cleanly. Everything runs locally on your device — nothing is stored or sent.'),
  );
  syncMode();
  syncInputKind();

  return () => { gone = true; clearTimeout(inspectTimer); };
};
