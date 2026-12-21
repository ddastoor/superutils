// Certificate Maker (potentials #26) — Software, PC only.
// Companion to Certificate Decoder (#/x509):
//  1. Self-Signed Certificate & Root CA + Leaf Chain (X.509 v3, RSA-2048/4096 & ECDSA P-256/P-384, SAN DNS/IP/Email/URI,
//     BasicConstraints, KeyUsage, EKU, SKI/AKI, SHA-256/SHA-1 fingerprints, optional .p12/.pfx & .zip export)
//  2. Certificate Signing Request (PKCS#10 CSR with SAN & EKU extensions + matching private key)
//  3. Format Converter: PEM ⇄ DER, and PKCS#12 (.p12/.pfx) Pack & Unpack (PBES2 AES-256-CBC + HMAC-SHA256)
// Zero heavy downloads on open; everything runs locally via native WebCrypto + pure ASN.1 DER + fflate.
import {
  h, card, button, segmented, toggle, field, input, select, textarea, filePicker, note, clear, copy, fmtBytes,
  downloadBlob, toast, errMsg, type Mount,
} from '../ui';
import {
  generateCertKeyPair, issueX509Certificate, generateCsr, parseSanList,
  buildPkcs12, unpackPkcs12, derToPem, inputToDer, parsePemBlocks, packCertBundleZip,
  type KeyAlgorithm, type EkuPurpose, type SubjectSpec,
} from '../lib/certmaker';
import './certmaker.css';

const utf8Enc = new TextEncoder();

export const mount: Mount = (root) => {
  let mode: 'cert' | 'csr' | 'convert' = 'cert';
  let keyAlg: KeyAlgorithm = 'ecdsa-p256';
  let certProfile: 'self' | 'ca-chain' | 'root-ca' = 'self';
  let busy = false;

  const modeSeg = segmented<'cert' | 'csr' | 'convert'>(
    [['cert', 'Self-Signed / CA Chain'], ['csr', 'Generate CSR'], ['convert', 'PEM ⇄ DER ⇄ PFX']],
    mode,
    (v) => { mode = v; syncMode(); },
  );

  // ---- Shared Subject + SAN inputs (used by Cert & CSR modes) ----
  const cnIn = input({ value: 'localhost', placeholder: 'e.g. app.example.com or localhost', attrs: { class: 'input', 'aria-label': 'Common Name (CN)' } }) as HTMLInputElement;
  const orgIn = input({ value: 'Local Dev', placeholder: 'Organization (optional)', attrs: { class: 'input', 'aria-label': 'Organization (O)' } }) as HTMLInputElement;
  const ouIn = input({ value: '', placeholder: 'Organizational Unit (optional)', attrs: { class: 'input', 'aria-label': 'Organizational Unit (OU)' } }) as HTMLInputElement;
  const cityIn = input({ value: '', placeholder: 'City / Locality', attrs: { class: 'input', 'aria-label': 'Locality (L)' } }) as HTMLInputElement;
  const stateIn = input({ value: '', placeholder: 'State / Province', attrs: { class: 'input', 'aria-label': 'State (ST)' } }) as HTMLInputElement;
  const countryIn = input({ value: '', placeholder: '2-letter ISO (e.g. IN, US)', attrs: { class: 'input', maxlength: '2', 'aria-label': 'Country (C)' } }) as HTMLInputElement;
  const emailIn = input({ value: '', placeholder: 'admin@example.com (optional)', attrs: { class: 'input', 'aria-label': 'Email address' } }) as HTMLInputElement;
  const sanTa = textarea({ rows: 3, mono: true, value: 'localhost\n*.localhost\n127.0.0.1\n::1', placeholder: 'One per line or comma-separated: example.com, *.example.com, 127.0.0.1, ::1, user@example.com' });
  sanTa.setAttribute('aria-label', 'Subject Alternative Names (SANs)');

  const algSel = select<KeyAlgorithm>(
    [
      ['ecdsa-p256', 'ECDSA P-256 (SHA-256 — modern default)'],
      ['ecdsa-p384', 'ECDSA P-384 (SHA-384 — high security)'],
      ['rsa-2048', 'RSA 2048-bit (SHA-256 — universal)'],
      ['rsa-4096', 'RSA 4096-bit (SHA-384 — slower keygen)'],
    ],
    keyAlg,
    (v) => { keyAlg = v; },
    'Key algorithm',
  );

  // Cert-only options
  const profileSeg = segmented<'self' | 'ca-chain' | 'root-ca'>(
    [['self', 'Self-signed leaf'], ['ca-chain', 'Dev Root CA + signed leaf'], ['root-ca', 'Root CA only']],
    certProfile,
    (v) => { certProfile = v; syncProfile(); },
  );
  const daysIn = input({ type: 'number', value: '365', attrs: { class: 'input', min: '1', max: '36500', 'aria-label': 'Validity in days' } }) as HTMLInputElement;
  const caNameIn = input({ value: 'Local Dev Root CA', placeholder: 'Root CA Common Name', attrs: { class: 'input', 'aria-label': 'Root CA Common Name' } }) as HTMLInputElement;
  const caNameField = field('Root CA Common Name', caNameIn);

  let ekuServer = true, ekuClient = false, ekuCode = false;
  const ekuServerTog = toggle('TLS Server Auth (serverAuth)', ekuServer, (v) => { ekuServer = v; });
  const ekuClientTog = toggle('TLS Client Auth (clientAuth)', ekuClient, (v) => { ekuClient = v; });
  const ekuCodeTog = toggle('Code Signing', ekuCode, (v) => { ekuCode = v; });
  const ekuRow = h('div', { class: 'cm-eku-row' }, ekuServerTog, ekuClientTog, ekuCodeTog);

  const p12PassIn = input({ type: 'password', placeholder: 'Optional password to also include .p12 / .pfx', attrs: { class: 'input', autocomplete: 'new-password', 'aria-label': 'PKCS#12 bundle password (optional)' } }) as HTMLInputElement;
  const p12Field = field('PKCS#12 (.p12) password (optional)', p12PassIn);

  const genStatus = h('div', { class: 'cm-status', role: 'status', 'aria-live': 'polite' });
  const genOut = h('div', { class: 'cm-out' });

  const genCertBtn = button('Generate certificate & key', () => void doGenerate(), { variant: 'primary', icon: 'ShieldPlus' });
  const certOnlyWrap = h('div', { class: 'cm-cert-only' },
    h('div', { class: 'cm-profile-row' }, profileSeg),
    h('div', { class: 'cm-grid-3' }, field('Validity (days)', daysIn), caNameField, p12Field),
    ekuRow,
  );

  const formCard = card('Subject, Algorithm & Extensions',
    h('div', { class: 'cm-grid-3' },
      field('Common Name (CN)', cnIn),
      field('Organization (O)', orgIn),
      field('Key algorithm', algSel),
    ),
    h('div', { class: 'cm-grid-4' },
      field('Org Unit (OU)', ouIn),
      field('City / Locality (L)', cityIn),
      field('State (ST)', stateIn),
      field('Country (2-letter C)', countryIn),
    ),
    h('div', { class: 'cm-grid-2' },
      field('Subject Alternative Names (DNS, IPv4, IPv6, Email, URI)', sanTa),
      field('Email (optional)', emailIn),
    ),
    certOnlyWrap,
    h('div', { class: 'cm-actions' }, genCertBtn),
    genStatus,
  );

  function readSubject(): SubjectSpec {
    return {
      commonName: cnIn.value.trim(),
      organization: orgIn.value.trim(),
      organizationalUnit: ouIn.value.trim(),
      locality: cityIn.value.trim(),
      state: stateIn.value.trim(),
      country: countryIn.value.trim(),
      email: emailIn.value.trim(),
    };
  }

  function selectedEku(): EkuPurpose[] {
    const e: EkuPurpose[] = [];
    if (ekuServer) e.push('serverAuth');
    if (ekuClient) e.push('clientAuth');
    if (ekuCode) e.push('codeSigning');
    return e;
  }

  function pemOutputCard(title: string, filename: string, pem: string, der: Uint8Array, extra?: HTMLElement | null) {
    const pre = h('pre', { class: 'cm-pem' }, h('code', null, pem));
    return card(title,
      extra ?? null,
      h('div', { class: 'cm-pem-wrap', tabindex: '0', role: 'region', 'aria-label': title }, pre),
      h('div', { class: 'cm-actions' },
        button('Copy PEM', () => void copy(pem), { variant: 'secondary', small: true, icon: 'Copy' }),
        button(`Download ${filename}`, () => downloadBlob(new Blob([pem], { type: 'application/x-pem-file' }), filename), { variant: 'secondary', small: true, icon: 'Download' }),
        button('Download .der', () => downloadBlob(new Blob([der as BlobPart], { type: 'application/pkix-cert' }), filename.replace(/\.(pem|crt|csr|key)$/i, '.der')), { variant: 'secondary', small: true, icon: 'Download' }),
      ),
    );
  }

  async function doGenerate() {
    if (busy) return;
    busy = true;
    genCertBtn.disabled = true;
    clear(genStatus);
    clear(genOut);

    try {
      const subject = readSubject();
      const sans = parseSanList(sanTa.value);
      const eku = selectedEku();
      const stem = (subject.commonName || 'cert').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '') || 'cert';

      if (mode === 'csr') {
        genStatus.append(note(`Generating ${keyAlg.toUpperCase()} keypair and signing PKCS#10 CSR…`, 'info'));
        const kp = await generateCertKeyPair(keyAlg);
        const csr = await generateCsr(kp, subject, sans, eku);
        const zip = packCertBundleZip([
          { name: `${stem}.csr`, bytes: utf8Enc.encode(csr.csrPem) },
          { name: `${stem}.key`, bytes: utf8Enc.encode(kp.privateKeyPem) },
        ]);
        clear(genStatus).append(note(`Generated PKCS#10 CSR and private key (${sans.length} SAN${sans.length === 1 ? '' : 's'}).`, 'ok'));
        genOut.append(
          card('Download Bundle', h('div', { class: 'cm-actions' },
            button(`Download ${stem}-csr.zip (${fmtBytes(zip.length)})`, () => downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `${stem}-csr.zip`), { variant: 'primary', icon: 'Download' }),
          )),
          pemOutputCard('Certificate Signing Request (CSR)', `${stem}.csr`, csr.csrPem, csr.csrDer),
          pemOutputCard('Private Key (PKCS#8 — keep secret!)', `${stem}.key`, kp.privateKeyPem, kp.pkcs8Der),
        );
      } else {
        const days = Math.max(1, Math.min(36500, parseInt(daysIn.value, 10) || 365));
        genStatus.append(note(`Generating ${keyAlg.toUpperCase()} keypair and signing X.509 v3 certificate…`, 'info'));
        const zipItems: Array<{ name: string; bytes: Uint8Array }> = [];
        const cards: HTMLElement[] = [];

        if (certProfile === 'ca-chain') {
          const caSubj: SubjectSpec = {
            commonName: caNameIn.value.trim() || 'Local Dev Root CA',
            organization: subject.organization,
            country: subject.country,
          };
          const caKp = await generateCertKeyPair(keyAlg);
          const caCert = await issueX509Certificate(caKp, { subject: caSubj, days: Math.max(days, 3650), isCA: true, pathLen: 0 });
          const leafKp = await generateCertKeyPair(keyAlg);
          const leafCert = await issueX509Certificate(
            leafKp,
            { subject, sans, days, isCA: false, eku },
            { certDer: caCert.certDer, key: caKp, subject: caSubj },
          );
          const fullchain = `${leafCert.certPem}${caCert.certPem}`;
          zipItems.push(
            { name: `${stem}.crt`, bytes: utf8Enc.encode(leafCert.certPem) },
            { name: `${stem}.key`, bytes: utf8Enc.encode(leafKp.privateKeyPem) },
            { name: `${stem}-fullchain.pem`, bytes: utf8Enc.encode(fullchain) },
            { name: 'root-ca.crt', bytes: utf8Enc.encode(caCert.certPem) },
            { name: 'root-ca.key', bytes: utf8Enc.encode(caKp.privateKeyPem) },
          );
          if (p12PassIn.value) {
            const p12 = await buildPkcs12({
              certDer: leafCert.certDer, privateKeyPkcs8Der: leafKp.pkcs8Der, caChainDer: [caCert.certDer],
              password: p12PassIn.value, friendlyName: subject.commonName,
            });
            zipItems.push({ name: `${stem}.p12`, bytes: p12 });
          }
          cards.push(
            pemOutputCard('Leaf Certificate (signed by Dev Root CA)', `${stem}.crt`, leafCert.certPem, leafCert.certDer,
              h('div', { class: 'cm-fp muted small' }, `Serial: ${leafCert.serialHex} · SHA-256: ${leafCert.sha256Fingerprint}`)),
            pemOutputCard('Leaf Private Key (PKCS#8)', `${stem}.key`, leafKp.privateKeyPem, leafKp.pkcs8Der),
            pemOutputCard('Dev Root CA Certificate (install in trust store)', 'root-ca.crt', caCert.certPem, caCert.certDer,
              h('div', { class: 'cm-fp muted small' }, `CA SHA-256: ${caCert.sha256Fingerprint}`)),
          );
        } else {
          const isCA = certProfile === 'root-ca';
          const kp = await generateCertKeyPair(keyAlg);
          const cert = await issueX509Certificate(kp, { subject, sans: isCA ? [] : sans, days, isCA, pathLen: isCA ? 0 : undefined, eku });
          zipItems.push(
            { name: `${stem}.crt`, bytes: utf8Enc.encode(cert.certPem) },
            { name: `${stem}.key`, bytes: utf8Enc.encode(kp.privateKeyPem) },
          );
          if (p12PassIn.value) {
            const p12 = await buildPkcs12({
              certDer: cert.certDer, privateKeyPkcs8Der: kp.pkcs8Der,
              password: p12PassIn.value, friendlyName: subject.commonName,
            });
            zipItems.push({ name: `${stem}.p12`, bytes: p12 });
          }
          cards.push(
            pemOutputCard(isCA ? 'Self-Signed Root CA Certificate' : 'Self-Signed X.509 v3 Certificate', `${stem}.crt`, cert.certPem, cert.certDer,
              h('div', { class: 'cm-fp muted small' }, `Serial: ${cert.serialHex} · SHA-256: ${cert.sha256Fingerprint}`)),
            pemOutputCard('Private Key (PKCS#8)', `${stem}.key`, kp.privateKeyPem, kp.pkcs8Der),
          );
        }

        const zip = packCertBundleZip(zipItems);
        const p12Item = zipItems.find((i) => i.name.endsWith('.p12'));
        clear(genStatus).append(note(`Generated ${zipItems.length} files (${keyAlg.toUpperCase()}, valid ${days} days).`, 'ok'));
        genOut.append(
          card('Download Bundle', h('div', { class: 'cm-actions' },
            button(`Download ${stem}-certs.zip (${fmtBytes(zip.length)})`, () => downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `${stem}-certs.zip`), { variant: 'primary', icon: 'Download' }),
            p12Item ? button(`Download ${p12Item.name} (${fmtBytes(p12Item.bytes.length)})`, () => downloadBlob(new Blob([p12Item.bytes as BlobPart], { type: 'application/x-pkcs12' }), p12Item.name), { variant: 'secondary', icon: 'Download' }) : null,
          )),
          ...cards,
        );
      }
    } catch (e) {
      clear(genStatus).append(note(errMsg(e), 'err'));
    } finally {
      busy = false;
      genCertBtn.disabled = false;
    }
  }

  // ---- Converter Mode: PEM ⇄ DER & PKCS#12 Pack / Unpack ----
  const convPemTa = textarea({ rows: 5, mono: true, placeholder: 'Paste PEM certificate, CSR, or key here — or choose a .pem / .der / .crt / .csr file below' });
  convPemTa.setAttribute('aria-label', 'PEM text for PEM to DER conversion');
  const convLabelSel = select<string>(
    [['CERTIFICATE', 'CERTIFICATE'], ['CERTIFICATE REQUEST', 'CERTIFICATE REQUEST'], ['PRIVATE KEY', 'PRIVATE KEY'], ['PUBLIC KEY', 'PUBLIC KEY']],
    'CERTIFICATE',
    undefined,
    'PEM header label for DER to PEM',
  );
  const convStatus = h('div', { class: 'cm-status', role: 'status', 'aria-live': 'polite' });
  const convOut = h('div', { class: 'cm-out' });

  const pemDerPicker = filePicker({
    label: 'Choose a .pem, .crt, .cer, .der, .csr or .key file',
    hint: 'Auto-detects PEM vs binary DER and converts locally',
    onFiles: async (files) => {
      const f = files[0];
      if (!f) return;
      clear(convStatus); clear(convOut);
      try {
        const raw = new Uint8Array(await f.arrayBuffer());
        const { der, label } = inputToDer(raw);
        if (label) {
          // Input was PEM -> offer binary DER download
          const outName = f.name.replace(/\.[^.]+$/, '') + '.der';
          convStatus.append(note(`Decoded PEM (${label}) → ${der.length} bytes binary DER.`, 'ok'));
          convOut.append(h('div', { class: 'cm-actions' },
            button(`Download ${outName}`, () => downloadBlob(new Blob([der as BlobPart], { type: 'application/octet-stream' }), outName), { variant: 'primary', icon: 'Download' }),
          ));
        } else {
          // Input was DER -> convert to PEM
          const pem = derToPem(der, convLabelSel.value);
          convPemTa.value = pem;
          convStatus.append(note(`Converted ${der.length} bytes DER → PEM (${convLabelSel.value}).`, 'ok'));
          convOut.append(h('div', { class: 'cm-actions' },
            button('Copy PEM', () => void copy(pem), { variant: 'primary', icon: 'Copy' }),
            button('Download .pem', () => downloadBlob(new Blob([pem], { type: 'application/x-pem-file' }), f.name.replace(/\.[^.]+$/, '') + '.pem'), { variant: 'secondary', icon: 'Download' }),
          ));
        }
      } catch (e) { convStatus.append(note(errMsg(e), 'err')); }
    },
  });

  const pemToDerBtn = button('Convert pasted PEM → .der', () => {
    clear(convStatus); clear(convOut);
    try {
      const { der, label } = inputToDer(convPemTa.value);
      convStatus.append(note(`Encoded ${label || 'PEM'} → ${der.length} bytes DER.`, 'ok'));
      downloadBlob(new Blob([der as BlobPart], { type: 'application/octet-stream' }), 'converted.der');
    } catch (e) { convStatus.append(note(errMsg(e), 'err')); }
  }, { variant: 'secondary', icon: 'Download' });

  const pemDerCard = card('PEM ⇄ DER Converter',
    pemDerPicker,
    h('div', { class: 'cm-grid-2 cm-mt' },
      field('PEM text', convPemTa),
      field('DER → PEM header label', convLabelSel),
    ),
    h('div', { class: 'cm-actions' }, pemToDerBtn),
    convStatus,
    convOut,
  );

  // PKCS#12 Pack & Unpack Card
  const p12CertTa = textarea({ rows: 4, mono: true, placeholder: 'Paste leaf CERTIFICATE PEM (+ optional CA chain PEMs)' });
  p12CertTa.setAttribute('aria-label', 'Certificate PEM for PKCS#12 pack');
  const p12KeyTa = textarea({ rows: 4, mono: true, placeholder: 'Paste PKCS#8 PRIVATE KEY PEM (-----BEGIN PRIVATE KEY-----)' });
  p12KeyTa.setAttribute('aria-label', 'Private key PEM for PKCS#12 pack');
  const p12PackPassIn = input({ type: 'password', placeholder: 'Export password', attrs: { class: 'input', autocomplete: 'new-password', 'aria-label': 'PKCS#12 export password' } }) as HTMLInputElement;
  const p12PackNameIn = input({ value: 'my-cert', placeholder: 'Friendly name', attrs: { class: 'input', 'aria-label': 'PKCS#12 friendly name' } }) as HTMLInputElement;
  const p12Status = h('div', { class: 'cm-status', role: 'status', 'aria-live': 'polite' });
  const p12Out = h('div', { class: 'cm-out' });

  const packP12Btn = button('Pack PEM → .p12 / .pfx', async () => {
    clear(p12Status); clear(p12Out);
    try {
      const certs = parsePemBlocks(p12CertTa.value).filter((b) => b.label === 'CERTIFICATE');
      const keys = parsePemBlocks(p12KeyTa.value).filter((b) => b.label.includes('PRIVATE KEY'));
      if (!certs.length) throw new Error('Paste at least one -----BEGIN CERTIFICATE----- PEM block.');
      if (!keys.length) throw new Error('Paste a -----BEGIN PRIVATE KEY----- (PKCS#8) PEM block.');
      const p12 = await buildPkcs12({
        certDer: certs[0].der,
        caChainDer: certs.slice(1).map((c) => c.der),
        privateKeyPkcs8Der: keys[0].der,
        password: p12PackPassIn.value,
        friendlyName: p12PackNameIn.value.trim() || 'certificate',
      });
      const fname = `${(p12PackNameIn.value.trim() || 'bundle').replace(/[^A-Za-z0-9._-]+/g, '_')}.p12`;
      p12Status.append(note(`Built modern PBES2 (AES-256-CBC + HMAC-SHA256) PKCS#12 bundle (${fmtBytes(p12.length)}).`, 'ok'));
      downloadBlob(new Blob([p12 as BlobPart], { type: 'application/x-pkcs12' }), fname);
    } catch (e) { p12Status.append(note(errMsg(e), 'err')); }
  }, { variant: 'primary', icon: 'Package' });

  let p12UploadBytes: Uint8Array | null = null;
  const p12UnpackPassIn = input({ type: 'password', placeholder: 'Password for .p12 / .pfx', attrs: { class: 'input', autocomplete: 'off', 'aria-label': 'PKCS#12 unpack password' } }) as HTMLInputElement;
  const p12UploadInfo = h('div', { class: 'muted small' }, '');
  const p12Picker = filePicker({
    accept: '.p12,.pfx',
    label: 'Choose a .p12 or .pfx bundle to unpack',
    hint: 'Supports modern PBES2 (OpenSSL 3.x / AES-256-CBC) PKCS#12 files',
    onFiles: async (files) => {
      const f = files[0];
      if (!f) return;
      p12UploadBytes = new Uint8Array(await f.arrayBuffer());
      p12UploadInfo.textContent = `Selected: ${f.name} (${fmtBytes(p12UploadBytes.length)})`;
    },
  });
  const unpackP12Btn = button('Unpack .p12 → PEM', async () => {
    clear(p12Status); clear(p12Out);
    try {
      if (!p12UploadBytes) throw new Error('Choose a .p12 or .pfx file first.');
      const res = await unpackPkcs12(p12UploadBytes, p12UnpackPassIn.value);
      p12Status.append(note(`Unpacked ${res.certsPem.length} certificate(s) and ${res.keysPem.length} private key(s).`, 'ok'));
      res.certsPem.forEach((pem, i) => {
        const der = inputToDer(pem).der;
        p12Out.append(pemOutputCard(`Extracted Certificate #${i + 1}`, `cert-${i + 1}.crt`, pem, der));
      });
      res.keysPem.forEach((pem, i) => {
        const der = inputToDer(pem).der;
        p12Out.append(pemOutputCard(`Extracted Private Key #${i + 1}`, `key-${i + 1}.key`, pem, der));
      });
    } catch (e) { p12Status.append(note(errMsg(e), 'err')); }
  }, { variant: 'secondary', icon: 'LockOpen' });

  const p12Card = card('PKCS#12 (.p12 / .pfx) Pack & Unpack',
    h('div', { class: 'cm-grid-2' },
      field('Certificate(s) PEM', p12CertTa),
      field('Private Key PEM (PKCS#8)', p12KeyTa),
    ),
    h('div', { class: 'cm-grid-2 cm-mt' },
      field('Export password', p12PackPassIn),
      field('Friendly name', p12PackNameIn),
    ),
    h('div', { class: 'cm-actions' }, packP12Btn),
    h('hr', { class: 'cm-hr' }),
    p12Picker,
    p12UploadInfo,
    h('div', { class: 'cm-unpack-row' }, field('Unpack password', p12UnpackPassIn), unpackP12Btn),
    p12Status,
    p12Out,
  );

  const convertWrap = h('div', { class: 'cm-convert-wrap' }, pemDerCard, p12Card);

  function syncProfile() {
    caNameField.hidden = certProfile !== 'ca-chain';
    ekuRow.hidden = certProfile === 'root-ca';
  }

  function syncMode() {
    const isConv = mode === 'convert';
    formCard.hidden = isConv;
    genOut.hidden = isConv;
    convertWrap.hidden = !isConv;
    certOnlyWrap.hidden = mode !== 'cert';
    genCertBtn.setLabel(mode === 'csr' ? 'Generate CSR & private key' : 'Generate certificate & key');
    syncProfile();
  }

  syncMode();

  root.append(
    h('div', { class: 'cm-mode-bar' }, modeSeg),
    formCard,
    genOut,
    convertWrap,
  );
};
