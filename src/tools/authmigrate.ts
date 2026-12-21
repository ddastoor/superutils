// Authenticator Export Reader (potentials #62) — Security, PC + mobile.
// Reads Google Authenticator's "Transfer accounts" QR code (`otpauth-migration://offline?data=…`) via photo/camera
// (`imageInput` + lazily loaded `zxing-cpp` via `codesread.ts`) or pasted URI, decodes every account from the
// MigrationPayload protobuf, shows live ticking 2FA verification codes (`hash-wasm` + `keys.wasm` via `src/lib/totp.ts`),
// and gives each account its own scannable `otpauth://` QR code (`qrdraw.ts`), Base32 secret, and URI/JSON export so
// you can back up or move accounts into Aegis, Ente Auth, KeePassXC, Bitwarden, 2FAS, or Apple Passwords.
// Zero heavy assets loaded on tab open; everything stays strictly on this device.
import {
  h, card, button, field, textarea, note, clear, copy, downloadBlob, errMsg, type Mount,
} from '../ui';
import { imageInput } from '../lib/imgtools';
import type { Img } from '../wasm/imgproc';
import type { Keys } from '../wasm/keys';
import {
  decodeMigrationUri, accountKey, type MigratedAccount, type MigrationBatch,
} from '../lib/authmigrate';
import './authmigrate.css';

export const mount: Mount = (root) => {
  let gone = false;
  let accounts: MigratedAccount[] = [];
  const seenKeys = new Set<string>();
  const batchProgress = new Map<number, { size: number; pages: Set<number> }>();

  let keysMod: Keys | null = null;
  let totpMod: typeof import('../lib/totp') | null = null;
  let tickTimer = 0;
  const codeEls: Array<{ acc: MigratedAccount; codeEl: HTMLElement; remEl: HTMLElement }> = [];

  // ---- Input Card (Photo/Camera QR + Pasted URI) ----
  const statusBox = h('div', { class: 'am-status', role: 'status', 'aria-live': 'polite' });
  const uriTa = textarea({
    rows: 3,
    mono: true,
    placeholder: 'Or paste one or more otpauth-migration://offline?data=… URIs (one per line)',
  });
  const decodeBtn = button('Decode pasted URI', () => void decodePasted(), { variant: 'primary', icon: 'KeyRound' });
  const clearAllBtn = button('Clear all accounts', () => clearAll(), { icon: 'Trash2', small: true, variant: 'ghost' });

  const pick = imageInput((img) => void readImage(img), {
    label: 'Take or choose a photo of the Transfer QR code',
    instead: 'choose a screenshot or photo instead',
    paste: true,
  });

  // ---- Output Card (Accounts + Batch Status + Bulk Export) ----
  const batchNote = h('div', { class: 'am-batch' });
  const bulkRow = h('div', { class: 'am-bulk' },
    button('Copy all otpauth:// links', () => void copyAllUris(), { icon: 'Copy', small: true }),
    button('Download URIs (.txt)', () => downloadUris(), { icon: 'Download', small: true }),
    button('Download JSON backup', () => downloadJson(), { icon: 'Download', small: true }),
    clearAllBtn,
  );
  const accList = h('div', { class: 'am-list' });
  const outCard = card('Extracted 2FA Accounts', batchNote, bulkRow, accList);
  outCard.hidden = true;

  // ---- Live TOTP ticker (lazy — only loads keys.wasm + hash-wasm once accounts are extracted) ----
  async function updateLiveCodes() {
    if (!codeEls.length || gone) return;
    try {
      keysMod ||= await (await import('../wasm/keys')).keys();
      totpMod ||= await import('../lib/totp');
    } catch {
      return;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    for (const item of codeEls) {
      if (gone) return;
      const a = item.acc;
      if (a.algorithm === 'MD5') {
        item.codeEl.textContent = 'MD5 (legacy)';
        item.remEl.textContent = '';
        continue;
      }
      try {
        const alg = a.algorithm.toLowerCase();
        const r = a.type === 'hotp'
          ? await totpMod.totp(keysMod, { secret: a.secret, alg, digits: a.digits, counter: a.counter })
          : await totpMod.totp(keysMod, { secret: a.secret, alg, digits: a.digits, period: 30, t: nowSec });
        const half = Math.ceil(r.code.length / 2);
        item.codeEl.textContent = `${r.code.slice(0, half)} ${r.code.slice(half)}`;
        item.remEl.textContent = a.type === 'hotp' ? `HOTP #${a.counter}` : `${r.remaining ?? 0} s`;
      } catch {
        item.codeEl.textContent = '—';
        item.remEl.textContent = '';
      }
    }
  }

  function startTicker() {
    clearInterval(tickTimer);
    void updateLiveCodes();
    tickTimer = window.setInterval(() => void updateLiveCodes(), 1000);
  }

  function stopTicker() {
    clearInterval(tickTimer);
    tickTimer = 0;
  }

  // ---- Batch ingestion ----
  function addBatch(batch: MigrationBatch): { added: number; skipped: number } {
    let added = 0;
    let skipped = 0;
    for (const acc of batch.accounts) {
      const k = accountKey(acc);
      if (seenKeys.has(k)) { skipped++; continue; }
      seenKeys.add(k);
      accounts.push(acc);
      added++;
    }
    if (batch.batchSize > 1) {
      const entry = batchProgress.get(batch.batchId) ?? { size: batch.batchSize, pages: new Set<number>() };
      entry.pages.add(batch.batchIndex + 1);
      batchProgress.set(batch.batchId, entry);
    }
    return { added, skipped };
  }

  async function readImage(img: Img) {
    clear(statusBox).append(note('Scanning image for Google Authenticator transfer QR code…', 'info'));
    try {
      const { findCodes } = await import('../lib/codesread');
      const codes = await findCodes(img);
      if (gone) return;
      const migUris = codes.map((c) => c.text.trim()).filter((t) => /^otpauth-migration:\/\//i.test(t));
      if (!migUris.length) {
        const other = codes.length ? ` Found a different QR code (${codes[0].text.slice(0, 40)}…), not a Google Authenticator export.` : '';
        clear(statusBox).append(note(`No Google Authenticator transfer QR code (otpauth-migration://) found in this image.${other} Make sure the full QR code is sharp and uncropped.`, 'warn'));
        return;
      }
      ingestUris(migUris);
    } catch (e) {
      clear(statusBox).append(note(`Could not scan the QR code: ${errMsg(e)}.`, 'err'));
    }
  }

  function decodePasted() {
    const lines = uriTa.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (!lines.length) {
      clear(statusBox).append(note('Paste an otpauth-migration://offline?data=… link or scan a transfer QR code above.', 'warn'));
      return;
    }
    ingestUris(lines);
  }

  function ingestUris(uris: string[]) {
    let totalAdded = 0;
    let totalSkipped = 0;
    const errs: string[] = [];
    for (const u of uris) {
      try {
        const batch = decodeMigrationUri(u);
        const r = addBatch(batch);
        totalAdded += r.added;
        totalSkipped += r.skipped;
      } catch (e) {
        errs.push(errMsg(e));
      }
    }
    clear(statusBox);
    for (const err of errs) statusBox.append(note(err, 'err'));
    if (totalAdded > 0 || totalSkipped > 0) {
      const msg = totalAdded > 0
        ? `Extracted ${totalAdded} ${totalAdded === 1 ? 'account' : 'accounts'}${totalSkipped ? ` (${totalSkipped} duplicate skipped)` : ''}. Scan each individual QR code below into your new authenticator app.`
        : `All ${totalSkipped} ${totalSkipped === 1 ? 'account was' : 'accounts were'} already in the list below.`;
      statusBox.append(note(msg, 'ok'));
      renderAccounts();
      startTicker();
    }
  }

  function clearAll() {
    stopTicker();
    accounts = [];
    seenKeys.clear();
    batchProgress.clear();
    codeEls.length = 0;
    uriTa.value = '';
    clear(statusBox);
    clear(batchNote);
    clear(accList);
    outCard.hidden = true;
  }

  async function copyAllUris() {
    if (!accounts.length) return;
    await copy(accounts.map((a) => a.uri).join('\n'));
    clear(statusBox).append(note(`Copied ${accounts.length} otpauth:// ${accounts.length === 1 ? 'link' : 'links'}. Remember to clear your clipboard when done.`, 'ok'));
  }

  function downloadUris() {
    if (!accounts.length) return;
    downloadBlob(new Blob([accounts.map((a) => a.uri).join('\n') + '\n'], { type: 'text/plain;charset=utf-8' }), '2fa-accounts-otpauth.txt');
  }

  function downloadJson() {
    if (!accounts.length) return;
    const payload = accounts.map((a) => ({
      issuer: a.issuer, name: a.name, type: a.type, algorithm: a.algorithm, digits: a.digits,
      ...(a.type === 'hotp' ? { counter: a.counter } : {}),
      secret: a.secret, uri: a.uri,
    }));
    downloadBlob(new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json;charset=utf-8' }), '2fa-accounts-backup.json');
  }

  function renderAccounts() {
    outCard.hidden = accounts.length === 0;
    clear(batchNote);
    for (const [, info] of batchProgress) {
      const got = [...info.pages].sort((a, b) => a - b);
      if (got.length < info.size) {
        const missing: number[] = [];
        for (let p = 1; p <= info.size; p++) if (!info.pages.has(p)) missing.push(p);
        batchNote.append(note(`Multi-QR export: scanned QR ${got.join(', ')} of ${info.size}. Scan QR ${missing.join(', ')} next to add the remaining accounts.`, 'info'));
      } else {
        batchNote.append(note(`Multi-QR export complete: all ${info.size} QR codes scanned (${accounts.length} total accounts).`, 'ok'));
      }
    }

    clear(accList);
    codeEls.length = 0;

    for (const acc of accounts) {
      const codeEl = h('span', { class: 'am-code mono' }, '…');
      const remEl = h('span', { class: 'am-rem muted small' }, '');
      codeEls.push({ acc, codeEl, remEl });

      let secretShown = false;
      const secretEl = h('code', { class: 'am-secret' }, '••••••••••••••••');
      const revealBtn = button('Reveal secret', () => {
        secretShown = !secretShown;
        secretEl.textContent = secretShown ? acc.secret : '••••••••••••••••';
        revealBtn.setLabel(secretShown ? 'Hide secret' : 'Reveal secret');
      }, { icon: 'Eye', small: true, variant: 'ghost' });

      const qrWrap = h('div', { class: 'am-qr-wrap', hidden: true });
      const qrSvgBox = h('div', { class: 'am-qr', role: 'img', 'aria-label': `QR code for ${acc.issuer || acc.name || '2FA account'}` });
      let cachedSvg = '';
      const dlQrBtn = button('Save QR (PNG)', async () => {
        if (!cachedSvg) return;
        const { svgToPng } = await import('../lib/qrdraw');
        const safe = (acc.issuer || acc.name || '2fa').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 32);
        downloadBlob(await svgToPng(cachedSvg, 1024), `${safe}-2fa-qr.png`);
      }, { icon: 'Download', small: true });
      qrWrap.append(qrSvgBox, dlQrBtn);

      const qrBtn = button('Show QR', async () => {
        if (!qrWrap.hidden) { qrWrap.hidden = true; qrBtn.setLabel('Show QR'); return; }
        qrWrap.hidden = false;
        qrBtn.setLabel('Hide QR');
        if (!cachedSvg) {
          qrSvgBox.textContent = 'Drawing QR…';
          try {
            const { qrSvg } = await import('../lib/qrdraw');
            const svg = await qrSvg(acc.uri);
            if (!gone) { cachedSvg = svg; qrSvgBox.innerHTML = svg; }
          } catch (e) { qrSvgBox.textContent = errMsg(e); }
        }
      }, { icon: 'QrCode', small: true });

      const title = acc.issuer && acc.name && !acc.name.toLowerCase().startsWith(acc.issuer.toLowerCase())
        ? `${acc.issuer} — ${acc.name}`
        : (acc.name || acc.issuer || 'Unnamed account');

      const meta = `${acc.type.toUpperCase()} · ${acc.algorithm} · ${acc.digits} digits${acc.type === 'hotp' ? ` · counter ${acc.counter}` : ''}`;

      accList.append(
        h('div', { class: 'am-acc' },
          h('div', { class: 'am-acc-top' },
            h('div', { class: 'am-acc-id' },
              h('strong', { class: 'am-acc-title' }, title),
              h('div', { class: 'muted small' }, meta),
            ),
            h('div', { class: 'am-live' }, codeEl, remEl),
          ),
          h('div', { class: 'am-secret-row' }, h('span', { class: 'muted small' }, 'Secret:'), secretEl),
          h('div', { class: 'am-acc-btns' },
            qrBtn,
            revealBtn,
            button('Copy secret', async () => { await copy(acc.secret); clear(statusBox).append(note(`Copied Base32 secret for ${title}.`, 'ok')); }, { icon: 'Copy', small: true }),
            button('Copy otpauth://', async () => { await copy(acc.uri); clear(statusBox).append(note(`Copied otpauth:// URI for ${title}.`, 'ok')); }, { icon: 'Link', small: true }),
          ),
          qrWrap,
        ),
      );
    }
  }

  root.append(
    card('Read Google Authenticator Transfer QR',
      note('In Google Authenticator, open Menu → Transfer accounts → Export accounts, then take a photo of the QR code (or screenshot it and open/paste it here). If Google shows multiple QR codes, scan them one by one — accounts merge automatically.', 'info'),
      pick.el,
      field('Or paste otpauth-migration:// URI(s)', uriTa),
      h('div', { class: 'am-actions' }, decodeBtn),
      statusBox,
    ),
    outCard,
    note('Treat 2FA secrets like passwords: anyone with these QR codes or Base32 keys can generate your login codes. Everything runs locally on your device — nothing is uploaded or stored. Click “Clear all accounts” when done.', 'warn'),
  );

  return () => { gone = true; stopTicker(); pick.dispose(); };
};
