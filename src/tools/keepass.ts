// KeePass Vault Viewer (potentials #68) — Security, PC + mobile.
// Read-only local viewer for KeePass 2.x (.kdbx v3.1, v4.0, v4.1) vaults (KeePass, KeePassXC, KeePassDX, Strongbox).
// Reuses hash-wasm (Argon2d/Argon2id/SHA-256/SHA-512/HMAC), libsodium.js (ChaCha20 IETF, memcmp), WebCrypto (AES-256-CBC),
// fflate (GZip), keys.wasm + hash-wasm (live TOTP 2FA codes), and our 11 KB kdbx.wasm (AES-KDF, Salsa20, Twofish-256-CBC).
// Zero heavy downloads on open; nothing leaves the device or touches browser storage.
import {
  h, card, button, field, input, select, filePicker, note, clear, copy, fmtBytes,
  downloadBlob, shareOrDownload, toast, errMsg, type Mount,
} from '../ui';
import {
  inspectKdbxHeader, openKdbxVault, filterKdbxEntries,
  type KdbxHeaderInfo, type KdbxVault, type KdbxEntry,
} from '../lib/keepass';
import type { Keys } from '../wasm/keys';
import './keepass.css';

function safeHttpUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : null;
  } catch { return null; }
}

function formatCode(code: string): string {
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  return code;
}

export const mount: Mount = (root, ctx) => {
  let gone = false;
  let dbFile: { name: string; bytes: Uint8Array; header: KdbxHeaderInfo } | null = null;
  let keyFile: { name: string; bytes: Uint8Array } | null = null;
  let vault: KdbxVault | null = null;
  let unlocking = false;

  // Vault UI state
  let query = '';
  let groupId = '__all__';
  let onlyTotp = false;
  const revealedPasswords = new Set<string>();
  const revealedCustom = new Set<string>();
  const expandedNotes = new Set<string>();

  // Live TOTP state
  let keysInst: Keys | null = null;
  let totpFn: ((k: Keys, o: any) => Promise<any>) | null = null;
  let totpTimer: number | null = null;
  const liveTotp = new Map<string, { code: string; remaining: number; period: number }>();

  const stopTotpTimer = () => {
    if (totpTimer !== null) { window.clearInterval(totpTimer); totpTimer = null; }
  };

  async function ensureTotpEngine() {
    if (!keysInst) keysInst = await (await import('../wasm/keys')).keys();
    if (!totpFn) totpFn = (await import('../lib/totp')).totp;
  }

  async function refreshTotpCodes() {
    if (!vault || gone) return;
    const withTotp = vault.entries.filter((e) => e.totp);
    if (!withTotp.length) return;
    await ensureTotpEngine();
    if (gone || !vault || !keysInst || !totpFn) return;
    const now = Math.floor(Date.now() / 1000);
    for (const e of withTotp) {
      try {
        const res = await totpFn(keysInst, {
          secret: e.totp!.secret,
          alg: e.totp!.algorithm,
          digits: e.totp!.digits,
          period: e.totp!.period,
          t: now,
        });
        liveTotp.set(e.uuid, { code: res.code, remaining: res.remaining ?? e.totp!.period, period: e.totp!.period });
      } catch {
        liveTotp.delete(e.uuid);
      }
    }
    if (gone) return;
    // Patch visible TOTP displays in place without disturbing focus or scroll
    for (const el of vaultWrap.querySelectorAll<HTMLElement>('[data-totp-uuid]')) {
      const uid = el.dataset.totpUuid!;
      const st = liveTotp.get(uid);
      if (!st) continue;
      const codeEl = el.querySelector('.kp-totp-code');
      const remEl = el.querySelector('.kp-totp-rem');
      if (codeEl) codeEl.textContent = formatCode(st.code);
      if (remEl) remEl.textContent = `${st.remaining}s`;
    }
  }

  // ---- Unlock view ----
  const dbInfo = h('div', { class: 'kp-file-info' });
  const dbPicker = filePicker({
    accept: '.kdbx,.kdb',
    label: 'Choose a KeePass database (.kdbx)',
    hint: 'KDBX 3.1, 4.0 & 4.1 (KeePass, KeePassXC, KeePassDX) — unlocked locally, nothing is uploaded',
    onFiles: async (files) => {
      const f = files[0];
      if (!f) return;
      clear(unlockStatus);
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const header = inspectKdbxHeader(bytes);
        dbFile = { name: f.name, bytes, header };
        clear(dbInfo).append(
          h('div', { class: 'kp-db-pill' },
            h('strong', null, f.name),
            h('span', { class: 'kp-badge' }, `KDBX ${header.major}.${header.minor}`),
            h('span', { class: 'kp-badge' }, header.cipherName),
            h('span', { class: 'kp-badge' }, header.kdfName),
            h('span', { class: 'muted small' }, fmtBytes(bytes.length)),
          ),
        );
        pwIn.focus();
      } catch (e) {
        dbFile = null;
        clear(dbInfo);
        clear(unlockStatus).append(note(errMsg(e), 'err'));
      }
    },
  });

  const pwIn = input({
    type: 'password',
    placeholder: 'Master password (leave blank if using key file only)',
    attrs: { class: 'input', autocomplete: 'off', 'aria-label': 'Master password' },
  }) as HTMLInputElement;
  pwIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void doUnlock(); } });

  const keyInfo = h('div', { class: 'kp-key-info muted small' }, 'Optional — XML v2.0, XML v1.0, 32-byte binary, 64-char hex, or any file');
  const clearKeyBtn = button('Clear key file', () => {
    keyFile = null;
    keyInfo.textContent = 'Optional — XML v2.0, XML v1.0, 32-byte binary, 64-char hex, or any file';
    clearKeyBtn.hidden = true;
  }, { variant: 'secondary', small: true });
  clearKeyBtn.hidden = true;

  const keyFileIn = h('input', {
    type: 'file',
    class: 'kp-key-input',
    'aria-label': 'Optional key file',
    onChange: async () => {
      const f = keyFileIn.files?.[0];
      if (!f) return;
      keyFile = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
      keyInfo.textContent = `Key file attached: ${f.name} (${fmtBytes(keyFile.bytes.length)})`;
      clearKeyBtn.hidden = false;
    },
  }) as HTMLInputElement;

  const unlockBtn = button('Unlock vault', () => void doUnlock(), { variant: 'primary', icon: 'LockOpen' });
  const unlockStatus = h('div', { class: 'kp-status', role: 'status', 'aria-live': 'polite' });

  const unlockCard = card('Open KeePass Vault (Read-only)',
    dbPicker,
    dbInfo,
    h('div', { class: 'kp-creds' },
      field('Master password', pwIn),
      field('Key file (optional)', h('div', { class: 'kp-key-row' }, keyFileIn, clearKeyBtn)),
      keyInfo,
    ),
    h('div', { class: 'kp-unlock-actions' }, unlockBtn),
    unlockStatus,
    note('Read-only local viewer: your vault, key file, and master password stay in memory on this device and are wiped when you click Lock & wipe or leave this tab.', 'info'),
  );

  // ---- Unlocked Vault container ----
  const vaultWrap = h('div', { class: 'kp-vault' });
  vaultWrap.hidden = true;

  async function doUnlock() {
    if (unlocking) return;
    if (!dbFile) {
      clear(unlockStatus).append(note('Choose a .kdbx database file first.', 'warn'));
      return;
    }
    const pw = pwIn.value;
    if (!pw && !keyFile) {
      clear(unlockStatus).append(note('Enter your master password or attach a key file.', 'warn'));
      return;
    }
    unlocking = true;
    unlockBtn.disabled = true;
    clear(unlockStatus).append(note(`Deriving key (${dbFile.header.kdfName}) and authenticating vault…`, 'info'));

    try {
      const [sodMod, kdbxMod] = await Promise.all([
        import('../wasm/libsodium'),
        import('../wasm/kdbx'),
      ]);
      const [sod, kdbx] = await Promise.all([sodMod.libsodium(), kdbxMod.kdbxCrypto()]);
      if (gone) return;

      const opened = await openKdbxVault(dbFile.bytes, { password: pw, keyFile: keyFile?.bytes }, { sod, kdbx });
      if (gone) return;

      vault = opened;
      pwIn.value = ''; // do not retain master password in DOM input once unlocked
      query = '';
      groupId = '__all__';
      onlyTotp = false;
      revealedPasswords.clear();
      revealedCustom.clear();
      expandedNotes.clear();
      liveTotp.clear();

      clear(unlockStatus);
      unlockCard.hidden = true;
      vaultWrap.hidden = false;

      if (vault.entries.some((e) => e.totp)) {
        await refreshTotpCodes();
        stopTotpTimer();
        totpTimer = window.setInterval(() => { void refreshTotpCodes(); }, 1000);
      }
      renderVault();
      toast(`Unlocked ${vault.databaseName} (${vault.entries.length} entries)`, 'ok');
    } catch (e) {
      if (!gone) clear(unlockStatus).append(note(errMsg(e), 'err'));
    } finally {
      unlocking = false;
      unlockBtn.disabled = false;
    }
  }

  function lockAndWipe() {
    stopTotpTimer();
    vault = null;
    pwIn.value = '';
    revealedPasswords.clear();
    revealedCustom.clear();
    expandedNotes.clear();
    liveTotp.clear();
    query = '';
    groupId = '__all__';
    onlyTotp = false;
    clear(vaultWrap);
    vaultWrap.hidden = true;
    unlockCard.hidden = false;
    toast('Vault locked and cleared from memory.', 'info');
  }

  function renderEntryCard(entry: KdbxEntry): HTMLElement {
    const pwShown = revealedPasswords.has(entry.uuid);
    const notesShown = expandedNotes.has(entry.uuid);
    const safeUrl = safeHttpUrl(entry.url);
    const totpState = liveTotp.get(entry.uuid);

    const headerBadges: Array<HTMLElement | null> = [
      h('span', { class: 'kp-badge' }, entry.groupPath),
      entry.inRecycleBin ? h('span', { class: 'kp-badge kp-badge-warn' }, 'Recycle Bin') : null,
      ...entry.tags.map((t) => h('span', { class: 'kp-badge kp-badge-tag' }, `#${t}`)),
    ];

    const rows: Array<HTMLElement | null> = [];

    if (entry.username) {
      rows.push(h('div', { class: 'kp-field-row' },
        h('span', { class: 'kp-field-lbl' }, 'Username'),
        h('code', { class: 'kp-field-val' }, entry.username),
        button('Copy user', () => void copy(entry.username), { variant: 'secondary', small: true, icon: 'Copy' }),
      ));
    }

    if (entry.password) {
      rows.push(h('div', { class: 'kp-field-row' },
        h('span', { class: 'kp-field-lbl' }, 'Password'),
        h('code', { class: `kp-field-val${pwShown ? '' : ' kp-masked'}` }, pwShown ? entry.password : '••••••••••••'),
        h('div', { class: 'kp-btn-pair' },
          button(pwShown ? 'Hide' : 'Reveal', () => {
            if (pwShown) revealedPasswords.delete(entry.uuid);
            else revealedPasswords.add(entry.uuid);
            renderEntries();
          }, { variant: 'secondary', small: true }),
          button('Copy pass', () => void copy(entry.password), { variant: 'primary', small: true, icon: 'Copy' }),
        ),
      ));
    }

    if (entry.totp) {
      rows.push(h('div', { class: 'kp-field-row kp-totp-row', 'data-totp-uuid': entry.uuid },
        h('span', { class: 'kp-field-lbl' }, '2FA Code'),
        h('div', { class: 'kp-totp-val' },
          h('strong', { class: 'kp-totp-code' }, totpState ? formatCode(totpState.code) : '…'),
          h('span', { class: 'kp-totp-rem muted small' }, totpState ? `${totpState.remaining}s` : ''),
        ),
        button('Copy 2FA', () => {
          const cur = liveTotp.get(entry.uuid);
          if (cur) void copy(cur.code);
        }, { variant: 'secondary', small: true, icon: 'Copy' }),
      ));
    }

    if (entry.url) {
      rows.push(h('div', { class: 'kp-field-row' },
        h('span', { class: 'kp-field-lbl' }, 'URL'),
        safeUrl
          ? h('a', { class: 'kp-url', href: safeUrl, target: '_blank', rel: 'noopener noreferrer' }, entry.url)
          : h('code', { class: 'kp-field-val' }, entry.url),
        button('Copy URL', () => void copy(entry.url), { variant: 'secondary', small: true, icon: 'Copy' }),
      ));
    }

    // Custom fields (hide raw TOTP secret fields unless user expands custom section, or show masked)
    const visibleCustom = entry.customFields.filter((f) => !/^otp$/i.test(f.key));
    for (const cf of visibleCustom) {
      const cfKey = `${entry.uuid}:${cf.key}`;
      const isShown = !cf.protected || revealedCustom.has(cfKey);
      rows.push(h('div', { class: 'kp-field-row' },
        h('span', { class: 'kp-field-lbl' }, cf.key),
        h('code', { class: `kp-field-val${isShown ? '' : ' kp-masked'}` }, isShown ? cf.value : '••••••••'),
        h('div', { class: 'kp-btn-pair' },
          cf.protected ? button(isShown ? 'Hide' : 'Reveal', () => {
            if (revealedCustom.has(cfKey)) revealedCustom.delete(cfKey);
            else revealedCustom.add(cfKey);
            renderEntries();
          }, { variant: 'secondary', small: true }) : null,
          button('Copy', () => void copy(cf.value), { variant: 'secondary', small: true, icon: 'Copy' }),
        ),
      ));
    }

    if (entry.notes) {
      const preview = entry.notes.length > 140 && !notesShown ? `${entry.notes.slice(0, 140)}…` : entry.notes;
      rows.push(h('div', { class: 'kp-notes-box' },
        h('div', { class: 'kp-notes-head' },
          h('span', { class: 'kp-field-lbl' }, 'Notes'),
          entry.notes.length > 140
            ? button(notesShown ? 'Collapse' : 'Show full notes', () => {
                if (notesShown) expandedNotes.delete(entry.uuid);
                else expandedNotes.add(entry.uuid);
                renderEntries();
              }, { variant: 'secondary', small: true })
            : null,
        ),
        h('pre', { class: 'kp-notes-text' }, preview),
      ));
    }

    if (entry.attachments.length > 0) {
      rows.push(h('div', { class: 'kp-attach-box' },
        h('span', { class: 'kp-field-lbl' }, `Attachments (${entry.attachments.length})`),
        h('div', { class: 'kp-attach-list' }, ...entry.attachments.map((att) => button(
          `${att.name} (${fmtBytes(att.size)})`,
          () => {
            const blob = new Blob([att.bytes as BlobPart], { type: 'application/octet-stream' });
            if (ctx.isMobile) void shareOrDownload(blob, att.name);
            else downloadBlob(blob, att.name);
          },
          { variant: 'secondary', small: true, icon: 'Download' },
        ))),
      ));
    }

    const metaBits: string[] = [];
    if (entry.modified) metaBits.push(`Modified: ${entry.modified.slice(0, 10)}`);
    if (entry.expires && entry.expiryTime) metaBits.push(`Expires: ${entry.expiryTime.slice(0, 10)}`);
    if (entry.historyCount > 0) metaBits.push(`${entry.historyCount} prior version${entry.historyCount === 1 ? '' : 's'}`);

    return h('article', { class: 'card kp-entry' },
      h('div', { class: 'kp-entry-head' },
        h('strong', { class: 'kp-entry-title' }, entry.title),
        h('div', { class: 'kp-badges' }, ...headerBadges),
      ),
      h('div', { class: 'kp-entry-fields' }, ...rows),
      metaBits.length ? h('div', { class: 'kp-entry-foot muted small' }, metaBits.join(' · ')) : null,
    );
  }

  let entriesListEl: HTMLElement | null = null;
  let countSummaryEl: HTMLElement | null = null;

  function renderEntries() {
    if (!vault || !entriesListEl || !countSummaryEl) return;
    const matched = filterKdbxEntries(vault.entries, { query, groupId, onlyTotp });
    countSummaryEl.textContent = `Showing ${matched.length} of ${vault.entries.length} entr${vault.entries.length === 1 ? 'y' : 'ies'}`;
    clear(entriesListEl);
    if (!matched.length) {
      entriesListEl.append(note('No entries match your current filter.', 'info'));
      return;
    }
    for (const e of matched) entriesListEl.append(renderEntryCard(e));
  }

  function renderVault() {
    if (!vault) return;
    clear(vaultWrap);

    const activeCount = vault.entries.filter((e) => !e.inRecycleBin).length;
    const totpCount = vault.entries.filter((e) => e.totp && !e.inRecycleBin).length;

    const headerCard = card(null,
      h('div', { class: 'kp-vault-head' },
        h('div', { class: 'kp-vault-title-col' },
          h('strong', { class: 'kp-vault-name' }, vault.databaseName),
          vault.databaseDescription ? h('div', { class: 'muted small' }, vault.databaseDescription) : null,
          h('div', { class: 'kp-badges' },
            h('span', { class: 'kp-badge' }, vault.formatVersion),
            h('span', { class: 'kp-badge' }, vault.cipherName),
            h('span', { class: 'kp-badge' }, vault.kdfName),
            h('span', { class: 'kp-badge' }, `${activeCount} active`),
          ),
        ),
        button('Lock & wipe', lockAndWipe, { variant: 'danger', icon: 'Lock' }),
      ),
    );

    const searchIn = input({
      type: 'search',
      value: query,
      placeholder: 'Search title, username, URL, tags, notes…',
      attrs: { class: 'input', 'aria-label': 'Search vault entries' },
      onInput: (v) => { query = v; renderEntries(); },
    }) as HTMLInputElement;

    const groupOpts: Array<[string, string]> = [
      ['__all__', `All active groups (${activeCount})`],
      ...vault.groups.map((g): [string, string] => [
        g.uuid,
        `${'— '.repeat(Math.min(g.depth, 4))}${g.name}${g.isRecycleBin ? ' (Recycle Bin)' : ''} (${g.entryCount})`,
      ]),
    ];
    const groupSel = select<string>(groupOpts, groupId, (v) => { groupId = v; renderEntries(); }, 'Filter by group');

    const totpChip = totpCount > 0
      ? h('button', {
          type: 'button',
          class: `kp-chip${onlyTotp ? ' is-active' : ''}`,
          onClick: () => { onlyTotp = !onlyTotp; totpChip?.classList.toggle('is-active', onlyTotp); renderEntries(); },
        }, `2FA / TOTP only (${totpCount})`)
      : null;

    countSummaryEl = h('div', { class: 'muted small kp-count', role: 'status', 'aria-live': 'polite' }, '');
    entriesListEl = h('div', { class: 'kp-entries' });

    const filterCard = card(null,
      h('div', { class: 'kp-filter-grid' },
        field('Search entries', searchIn),
        field('Group', groupSel),
      ),
      h('div', { class: 'kp-filter-foot' }, totpChip, countSummaryEl),
    );

    vaultWrap.append(headerCard, filterCard, entriesListEl);
    renderEntries();
  }

  root.append(unlockCard, vaultWrap);

  return () => {
    gone = true;
    stopTotpTimer();
    vault = null;
    dbFile = null;
    keyFile = null;
    liveTotp.clear();
  };
};
