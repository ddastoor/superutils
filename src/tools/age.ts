// age Encrypt (potentials #8) — Security, PC + mobile.
// Standard `age-encryption.org/v1` encryption & decryption — interoperable with the `age` and `rage` command-line tools.
// Supports X25519 public keys (`age1…`, single or multiple recipients) and scrypt passphrases, both binary `.age` files
// and ASCII-armored text (`-----BEGIN AGE ENCRYPTED FILE-----`), plus an `age-keygen`-compatible keypair generator.
// Reuses libsodium.js (official libsodium 1.0.22 WASM) + hash-wasm (WASM) already on the site — ≈ 0 MB added, zero heavy
// downloads on open. Everything runs locally on your device.
import {
  h, card, button, segmented, toggle, field, input, select, textarea, filePicker, note, clear, copy,
  downloadBlob, errMsg, type Mount,
} from '../ui';
import type { StreamCrypto } from '../wasm/libsodium';
import {
  generateIdentity, extractRecipients, extractIdentities, formatIdentityFile, recipientFromIdentity,
  encryptWithRecipients, encryptWithPassphrase, decryptAge, inspectAge,
} from '../lib/age';
import './age.css';

const utf8Enc = new TextEncoder();

export const mount: Mount = (root) => {
  let sod: StreamCrypto | null = null;
  let gone = false;
  const loadSod = async () => (sod ||= await (await import('../wasm/libsodium')).libsodium());

  // ---- Top mode switch: Encrypt / Decrypt / Keypair ----
  let mode: 'encrypt' | 'decrypt' | 'keys' = 'encrypt';
  const modeSeg = segmented<'encrypt' | 'decrypt' | 'keys'>(
    [['encrypt', 'Encrypt'], ['decrypt', 'Decrypt'], ['keys', 'Generate keypair']],
    mode,
    (v) => { mode = v; syncMode(); },
  );

  // ---- Encrypt Card ----
  let encInputKind: 'text' | 'file' = 'text';
  let encAuth: 'passphrase' | 'recipients' = 'passphrase';
  let armor = true;
  let workFactor = 18;
  let encFile: { name: string; bytes: Uint8Array } | null = null;

  const encInputSeg = segmented<'text' | 'file'>([['text', 'Text'], ['file', 'File']], encInputKind, (v) => {
    encInputKind = v;
    if (v === 'file') { armor = false; armorTog.checked = false; }
    syncEncFields();
  });
  const encAuthSeg = segmented<'passphrase' | 'recipients'>(
    [['passphrase', 'Passphrase (scrypt)'], ['recipients', 'Public key(s) (age1…)']],
    encAuth,
    (v) => { encAuth = v; syncEncFields(); },
  );

  const encPlainTa = textarea({ rows: 5, placeholder: 'Type or paste sensitive text to encrypt…' });
  const encPlainField = field('Plaintext', encPlainTa);

  const encFileInfo = h('div', { class: 'age-file-info muted' }, '');
  const encFilePick = filePicker({
    label: 'Choose a file to encrypt',
    hint: 'Encrypted locally as a standard .age file',
    onFiles: async (files) => {
      const f = files[0];
      if (!f) return;
      encFile = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
      encFileInfo.textContent = `Selected: ${f.name} (${f.size.toLocaleString()} bytes)`;
      clear(encStatus);
    },
  });
  const encFileWrap = h('div', { class: 'age-file-wrap' }, encFilePick, encFileInfo);

  const encPassIn = input({ type: 'password', placeholder: 'Enter a strong passphrase', attrs: { class: 'input', autocomplete: 'new-password', 'aria-label': 'Encryption passphrase' } }) as HTMLInputElement;
  const encPass2In = input({ type: 'password', placeholder: 'Confirm passphrase', attrs: { class: 'input', autocomplete: 'new-password', 'aria-label': 'Confirm passphrase' } }) as HTMLInputElement;
  const wfSel = select<'16' | '18' | '19'>(
    [['16', 'Fast (scrypt 2¹⁶ — phones)'], ['18', 'Standard (scrypt 2¹⁸ — age CLI default)'], ['19', 'Strong (scrypt 2¹⁹ — slower)']],
    '18',
    (v) => { workFactor = Number(v); },
    'Passphrase strength (scrypt work factor)',
  );
  const encPassWrap = h('div', { class: 'age-pass-grid' },
    field('Passphrase', encPassIn),
    field('Confirm passphrase', encPass2In),
    field('Work factor', wfSel),
  );

  const encRecipTa = textarea({ rows: 3, mono: true, placeholder: 'Paste one or more age1… public keys (one per line)' });
  const encRecipField = field('Recipient public key(s) (age1…)', encRecipTa);

  const armorTog = toggle('ASCII armor (-----BEGIN AGE ENCRYPTED FILE----- text format)', armor, (v) => { armor = v; });
  const encBtn = button('Encrypt with age', () => void doEncrypt(), { variant: 'primary', icon: 'Lock' });
  const encStatus = h('div', { class: 'age-status', role: 'status', 'aria-live': 'polite' });
  const encOut = h('div', { class: 'age-out' });

  const encCard = card('Encrypt (age v1)',
    h('div', { class: 'age-seg-row' }, encInputSeg, encAuthSeg),
    encPlainField,
    encFileWrap,
    encPassWrap,
    encRecipField,
    h('div', { class: 'age-opt-row' }, armorTog),
    h('div', { class: 'age-actions' }, encBtn),
    encStatus,
    encOut,
  );

  // ---- Decrypt Card ----
  let decFile: { name: string; bytes: Uint8Array } | null = null;
  const decFileInfo = h('div', { class: 'age-file-info muted' }, '');
  const decFilePick = filePicker({
    accept: '.age,.txt,application/octet-stream,text/plain',
    label: 'Choose a .age file (binary or ASCII-armored)',
    onFiles: async (files) => {
      const f = files[0];
      if (!f) return;
      decFile = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
      decFileInfo.textContent = `Loaded: ${f.name} (${f.size.toLocaleString()} bytes)`;
      decArmorTa.value = '';
      inspectCurrentDecryptInput();
    },
  });
  const decArmorTa = textarea({
    rows: 5,
    mono: true,
    placeholder: 'Or paste an ASCII-armored -----BEGIN AGE ENCRYPTED FILE----- block',
    onInput: () => { if (decArmorTa.value.trim()) { decFile = null; decFileInfo.textContent = ''; } inspectCurrentDecryptInput(); },
  });
  const decHint = h('div', { class: 'age-status' });
  const decPassIn = input({ type: 'password', placeholder: 'Passphrase (if encrypted with scrypt)', attrs: { class: 'input', autocomplete: 'off', 'aria-label': 'Decryption passphrase' } }) as HTMLInputElement;
  const decIdTa = textarea({ rows: 3, mono: true, placeholder: 'AGE-SECRET-KEY-1… (or paste an age-keygen key file with # comments)' });
  const decPassField = field('Passphrase', decPassIn);
  const decIdField = field('Secret key(s) (AGE-SECRET-KEY-1…)', decIdTa);

  const decBtn = button('Decrypt', () => void doDecrypt(), { variant: 'primary', icon: 'LockOpen' });
  const decClearBtn = button('Clear', () => clearDecrypt(), { icon: 'Trash2', small: true, variant: 'ghost' });
  const decStatus = h('div', { class: 'age-status', role: 'status', 'aria-live': 'polite' });
  const decOut = h('div', { class: 'age-out' });

  const decCard = card('Decrypt (.age file or armored text)',
    decFilePick,
    decFileInfo,
    field('Or paste ASCII-armored age ciphertext', decArmorTa),
    decHint,
    h('div', { class: 'age-cred-grid' }, decPassField, decIdField),
    h('div', { class: 'age-actions' }, decBtn, decClearBtn),
    decStatus,
    decOut,
  );

  // ---- Keypair Card (`age-keygen`) ----
  const keyPubOut = input({ attrs: { class: 'input mono', readonly: true, 'aria-label': 'age public recipient key' } }) as HTMLInputElement;
  const keySecIn = input({ placeholder: 'Click Generate or paste AGE-SECRET-KEY-1… to derive its public key', attrs: { class: 'input mono', 'aria-label': 'age secret identity key' } }) as HTMLInputElement;
  const keyFileTa = textarea({ rows: 4, readonly: true, mono: true });
  keyFileTa.setAttribute('aria-label', 'age-keygen identity file');
  const keyStatus = h('div', { class: 'age-status', role: 'status', 'aria-live': 'polite' });

  const genKeyBtn = button('Generate new age keypair', async () => {
    clear(keyStatus);
    try {
      const s = await loadSod();
      if (gone) return;
      const kp = generateIdentity(s);
      keyPubOut.value = kp.recipient;
      keySecIn.value = kp.identity;
      keyFileTa.value = formatIdentityFile(kp);
      keyStatus.append(note('Generated a fresh X25519 age identity. Share the age1… public key freely; store AGE-SECRET-KEY-1… securely.', 'ok'));
    } catch (e) { keyStatus.append(note(errMsg(e), 'err')); }
  }, { variant: 'primary', icon: 'KeyRound' });

  const derivePubBtn = button('Derive age1… from secret key', async () => {
    clear(keyStatus);
    try {
      const s = await loadSod();
      if (gone) return;
      const pub = recipientFromIdentity(s, keySecIn.value);
      keyPubOut.value = pub;
      keyFileTa.value = formatIdentityFile({ identity: keySecIn.value.trim(), recipient: pub });
      keyStatus.append(note('Derived matching age1… public key.', 'ok'));
    } catch (e) { keyPubOut.value = ''; keyStatus.append(note(errMsg(e), 'err')); }
  }, { icon: 'RefreshCw', small: true });

  const useForEncryptBtn = button('Use public key to encrypt →', () => {
    if (!keyPubOut.value) return;
    encRecipTa.value = keyPubOut.value;
    encAuth = 'recipients';
    encAuthSeg.value = 'recipients';
    mode = 'encrypt';
    modeSeg.value = 'encrypt';
    syncMode();
    syncEncFields();
  }, { icon: 'Lock', small: true });

  const keysCard = card('Generate age Keypair (age-keygen format)',
    h('div', { class: 'age-actions' }, genKeyBtn, derivePubBtn, useForEncryptBtn),
    field('Public key / recipient (safe to share)', h('div', { class: 'age-copy-row' }, keyPubOut, button('Copy', () => keyPubOut.value && copy(keyPubOut.value), { icon: 'Copy', small: true }))),
    field('Secret key / identity (keep private!)', h('div', { class: 'age-copy-row' }, keySecIn, button('Copy', () => keySecIn.value && copy(keySecIn.value), { icon: 'Copy', small: true }))),
    field('age-keygen key file', keyFileTa),
    h('div', { class: 'age-actions' },
      button('Download key.txt', () => keyFileTa.value && downloadBlob(new Blob([keyFileTa.value], { type: 'text/plain;charset=utf-8' }), 'age-key.txt'), { icon: 'Download', small: true }),
    ),
    keyStatus,
  );

  // ---- Helpers ----
  function syncMode() {
    encCard.hidden = mode !== 'encrypt';
    decCard.hidden = mode !== 'decrypt';
    keysCard.hidden = mode !== 'keys';
  }
  function syncEncFields() {
    encPlainField.hidden = encInputKind !== 'text';
    encFileWrap.hidden = encInputKind !== 'file';
    encPassWrap.hidden = encAuth !== 'passphrase';
    encRecipField.hidden = encAuth !== 'recipients';
  }

  function inspectCurrentDecryptInput() {
    clear(decHint);
    const bytes = decFile ? decFile.bytes : (decArmorTa.value.trim() ? utf8Enc.encode(decArmorTa.value) : null);
    if (!bytes) return;
    try {
      const info = inspectAge(bytes);
      if (info.mode === 'scrypt') {
        decHint.append(note(`Detected passphrase-encrypted age file (scrypt, work factor 2^${info.workFactor ?? '?'}). Enter the passphrase below.`, 'info'));
      } else if (info.mode === 'x25519') {
        decHint.append(note(`Detected X25519 age file (${info.stanzaCount} ${info.stanzaCount === 1 ? 'recipient' : 'recipients'}). Paste a matching AGE-SECRET-KEY-1… identity below.`, 'info'));
      }
    } catch {
      /* Wait until user clicks Decrypt to surface parse errors */
    }
  }

  function clearDecrypt() {
    decFile = null;
    decFileInfo.textContent = '';
    decArmorTa.value = '';
    decPassIn.value = '';
    decIdTa.value = '';
    clear(decHint);
    clear(decStatus);
    clear(decOut);
  }

  async function doEncrypt() {
    clear(encStatus);
    clear(encOut);

    let plain: Uint8Array;
    let outName = 'secret.txt.age';
    if (encInputKind === 'text') {
      if (!encPlainTa.value.length) { encStatus.append(note('Type or paste text to encrypt first.', 'warn')); return; }
      plain = utf8Enc.encode(encPlainTa.value);
    } else {
      if (!encFile) { encStatus.append(note('Choose a file to encrypt first.', 'warn')); return; }
      plain = encFile.bytes;
      outName = `${encFile.name}.age`;
    }

    if (encAuth === 'passphrase') {
      if (!encPassIn.value) { encStatus.append(note('Enter a passphrase first.', 'warn')); return; }
      if (encPassIn.value !== encPass2In.value) { encStatus.append(note('Passphrases do not match.', 'warn')); return; }
    } else if (!extractRecipients(encRecipTa.value).length) {
      encStatus.append(note('Paste at least one age1… recipient public key (or generate a keypair in the Generate keypair view).', 'warn'));
      return;
    }

    encStatus.append(note(encAuth === 'passphrase' ? 'Deriving scrypt key & encrypting locally…' : 'Encrypting with X25519 + ChaCha20-Poly1305…', 'info'));
    await new Promise((r) => setTimeout(r, 20)); // allow status paint before scrypt runs

    try {
      const s = await loadSod();
      if (gone) return;
      const ct = encAuth === 'passphrase'
        ? await encryptWithPassphrase(s, plain, encPassIn.value, { armor, workFactor })
        : await encryptWithRecipients(s, plain, extractRecipients(encRecipTa.value), { armor });
      if (gone) return;

      clear(encStatus).append(note(`Encrypted ${plain.length.toLocaleString()} bytes → ${ct.length.toLocaleString()} bytes (${armor ? 'ASCII-armored' : 'binary'} age v1, compatible with the age / rage CLI).`, 'ok'));

      if (armor) {
        const armoredText = new TextDecoder('ascii').decode(ct);
        const ta = textarea({ rows: 7, readonly: true, mono: true, value: armoredText });
        ta.setAttribute('aria-label', 'Encrypted age armor');
        encOut.append(
          field('Encrypted output (ASCII-armored age v1)', ta),
          h('div', { class: 'age-actions' },
            button('Copy armored output', () => copy(armoredText), { variant: 'primary', icon: 'Copy' }),
            button(`Download ${outName}`, () => downloadBlob(new Blob([new Uint8Array(ct)], { type: 'text/plain;charset=utf-8' }), outName), { icon: 'Download', small: true }),
          ),
        );
      } else {
        encOut.append(
          h('div', { class: 'age-actions' },
            button(`Download ${outName}`, () => downloadBlob(new Blob([new Uint8Array(ct)], { type: 'application/octet-stream' }), outName), { variant: 'primary', icon: 'Download' }),
          ),
        );
      }
    } catch (e) {
      clear(encStatus).append(note(errMsg(e), 'err'));
    }
  }

  async function doDecrypt() {
    clear(decStatus);
    clear(decOut);
    const bytes = decFile ? decFile.bytes : (decArmorTa.value.trim() ? utf8Enc.encode(decArmorTa.value) : null);
    if (!bytes) { decStatus.append(note('Choose a .age file or paste ASCII-armored ciphertext first.', 'warn')); return; }

    decStatus.append(note('Verifying header MAC & decrypting locally…', 'info'));
    await new Promise((r) => setTimeout(r, 20));

    try {
      const s = await loadSod();
      if (gone) return;
      const pt = await decryptAge(s, bytes, {
        passphrase: decPassIn.value || undefined,
        identities: extractIdentities(decIdTa.value),
      });
      if (gone) return;

      clear(decStatus).append(note(`Decrypted and authenticated ${pt.length.toLocaleString()} bytes.`, 'ok'));
      const baseName = decFile?.name.replace(/\.age$/i, '') || 'decrypted.txt';

      // Show UTF-8 preview if valid printable text (<= 256 KB), always offer binary download
      let textPreview: string | null = null;
      if (pt.length <= 256 * 1024) {
        try {
          const decoded = new TextDecoder('utf-8', { fatal: true }).decode(pt);
          // Avoid rendering raw binary with NUL bytes as text
          if (!decoded.includes('\u0000')) textPreview = decoded;
        } catch { /* binary file */ }
      }

      if (textPreview != null) {
        const ta = textarea({ rows: 6, readonly: true, mono: true, value: textPreview });
        ta.setAttribute('aria-label', 'Decrypted plaintext');
        decOut.append(
          field('Decrypted text', ta),
          h('div', { class: 'age-actions' },
            button('Copy decrypted text', () => copy(textPreview!), { variant: 'primary', icon: 'Copy' }),
            button(`Download ${baseName}`, () => downloadBlob(new Blob([new Uint8Array(pt)], { type: 'application/octet-stream' }), baseName), { icon: 'Download', small: true }),
          ),
        );
      } else {
        decOut.append(
          note(`Binary file ready (${pt.length.toLocaleString()} bytes).`, 'ok'),
          h('div', { class: 'age-actions' },
            button(`Download ${baseName}`, () => downloadBlob(new Blob([new Uint8Array(pt)], { type: 'application/octet-stream' }), baseName), { variant: 'primary', icon: 'Download' }),
          ),
        );
      }
    } catch (e) {
      clear(decStatus).append(note(errMsg(e), 'err'));
    }
  }

  root.append(
    h('div', { class: 'age-mode-bar' }, modeSeg),
    encCard,
    decCard,
    keysCard,
    note('Implements the standard age-encryption.org/v1 format (X25519, scrypt, HKDF-SHA256, HMAC-SHA256 header MAC, and 64 KiB ChaCha20-Poly1305 STREAM) in WebAssembly using libsodium and hash-wasm. Files interoperate directly with the official age and rage command-line tools. Nothing leaves your device.'),
  );
  syncMode();
  syncEncFields();

  return () => { gone = true; };
};
