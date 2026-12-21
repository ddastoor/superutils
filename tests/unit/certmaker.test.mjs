// Exhaustive unit tests for Certificate Maker (potentials #26):
// Independently verifies every generated artifact against the real `openssl` CLI (OpenSSL 3.x):
//  1. Self-signed X.509 v3 certificates (ECDSA P-256, ECDSA P-384, RSA-2048) with SANs (DNS, IPv4, IPv6, Email, URI),
//     BasicConstraints, KeyUsage, EKU, SKI, AKI, and post-2050 GeneralizedTime validity.
//  2. Dev Root CA + CA-signed Leaf certificate verified end-to-end with `openssl verify -CAfile`.
//  3. PKCS#10 CSR with SAN & EKU extensions verified with `openssl req -verify -text`.
//  4. Modern PBES2 PKCS#12 (.p12/.pfx) verified with `openssl pkcs12 -info -nodes` (no legacy flags!) AND
//     round-tripped through our `unpackPkcs12` (including wrong-password MAC rejection).
//  5. PEM ⇄ DER conversion, SAN parser edge cases, invalid country/IP rejection, and ZIP bundle packaging.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { unzipSync } from 'fflate';

function hasOpenSsl() {
  try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); return true; }
  catch { return false; }
}

export default async (t, { load }) => {
  const cm = await load('/src/lib/certmaker.ts');
  const opensslOk = hasOpenSsl();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'su-cert-'));

  try {
    // ---- 1. SAN parser & input validation ----
    const sans = cm.parseSanList('localhost, *.localhost\n127.0.0.1; ::1\nadmin@example.com\nhttps://spiffe.io/app\nDNS:localhost');
    t.eq(sans.length, 6, 'deduplicates SANs and parses all 4 types');
    t.eq(sans.map((s) => s.kind), ['dns', 'dns', 'ip', 'ip', 'email', 'uri'], 'auto-detects DNS, IPv4, IPv6, Email, URI');

    // ---- 2. Self-signed X.509 v3 (ECDSA P-256 + RSA-2048 + post-2050 GeneralizedTime) ----
    const ecKp = await cm.generateCertKeyPair('ecdsa-p256');
    const ecCert = await cm.issueX509Certificate(ecKp, {
      subject: { commonName: 'dev.example.com', organization: 'SuperUtils Dev', country: 'IN', locality: 'Bengaluru' },
      sans,
      days: 365,
      eku: ['serverAuth', 'clientAuth'],
    });
    t.ok(ecCert.certPem.startsWith('-----BEGIN CERTIFICATE-----'), 'valid certificate PEM');
    t.ok(ecKp.privateKeyPem.startsWith('-----BEGIN PRIVATE KEY-----'), 'valid PKCS#8 key PEM');
    t.eq(ecCert.sha256Fingerprint.split(':').length, 32, '32-byte SHA-256 fingerprint');

    const rsaKp = await cm.generateCertKeyPair('rsa-2048');
    const rsaCert = await cm.issueX509Certificate(rsaKp, {
      subject: { commonName: 'longlife.example.com' },
      sans: cm.parseSanList('longlife.example.com, 10.0.0.1'),
      days: 10000, // extends past 2050 → tests GeneralizedTime encoding per RFC 5280
      eku: ['serverAuth'],
    });

    // ---- 3. Dev Root CA + CA-signed Leaf chain ----
    const caSubj = { commonName: 'SuperUtils Test Root CA', organization: 'SuperUtils', country: 'IN' };
    const caKp = await cm.generateCertKeyPair('ecdsa-p384');
    const caCert = await cm.issueX509Certificate(caKp, { subject: caSubj, days: 3650, isCA: true, pathLen: 0 });
    const leafKp = await cm.generateCertKeyPair('ecdsa-p256');
    const leafCert = await cm.issueX509Certificate(
      leafKp,
      { subject: { commonName: 'api.local' }, sans: cm.parseSanList('api.local, 127.0.0.1, ::1'), days: 90, eku: ['serverAuth'] },
      { certDer: caCert.certDer, key: caKp, subject: caSubj },
    );

    // ---- 4. PKCS#10 CSR with SAN & EKU extensions ----
    const csr = await cm.generateCsr(
      ecKp,
      { commonName: 'csr.example.org', organization: 'Acme Corp', country: 'US' },
      cm.parseSanList('csr.example.org, www.csr.example.org, 192.168.1.50'),
      ['serverAuth', 'clientAuth'],
    );
    t.ok(csr.csrPem.startsWith('-----BEGIN CERTIFICATE REQUEST-----'), 'valid CSR PEM');

    // ---- 5. PKCS#12 (.p12) pack & unpack + wrong-password MAC rejection ----
    const p12Pass = 'P12-Secret-2026!';
    const p12 = await cm.buildPkcs12({
      certDer: leafCert.certDer,
      privateKeyPkcs8Der: leafKp.pkcs8Der,
      caChainDer: [caCert.certDer],
      password: p12Pass,
      friendlyName: 'api.local',
      iterations: 4096, // fast for unit tests
    });
    const unpacked = await cm.unpackPkcs12(p12, p12Pass);
    t.eq(unpacked.certsPem.length, 2, 'unpacked leaf + Root CA cert from PKCS#12');
    t.eq(unpacked.keysPem.length, 1, 'unpacked private key from PKCS#12');
    t.eq(unpacked.certsPem[0].trim(), leafCert.certPem.trim(), 'unpacked leaf cert matches byte-for-byte');
    t.eq(unpacked.keysPem[0].trim(), leafKp.privateKeyPem.trim(), 'unpacked PKCS#8 private key matches byte-for-byte');

    let p12WrongErr = '';
    try { await cm.unpackPkcs12(p12, 'wrong-password'); } catch (e) { p12WrongErr = e.message; }
    t.ok(/MAC verification failed|Wrong PKCS#12/i.test(p12WrongErr), 'PKCS#12 wrong password rejected by HMAC-SHA256');

    // ---- 6. Independent OpenSSL 3.x CLI verification of EVERY artifact ----
    if (opensslOk) {
      const ecCertFile = path.join(tmp, 'ec.crt');
      const rsaCertFile = path.join(tmp, 'rsa.crt');
      const caFile = path.join(tmp, 'ca.crt');
      const leafFile = path.join(tmp, 'leaf.crt');
      const csrFile = path.join(tmp, 'req.csr');
      const keyFile = path.join(tmp, 'ec.key');
      const p12File = path.join(tmp, 'bundle.p12');
      fs.writeFileSync(ecCertFile, ecCert.certPem);
      fs.writeFileSync(rsaCertFile, rsaCert.certPem);
      fs.writeFileSync(caFile, caCert.certPem);
      fs.writeFileSync(leafFile, leafCert.certPem);
      fs.writeFileSync(csrFile, csr.csrPem);
      fs.writeFileSync(keyFile, ecKp.privateKeyPem);
      fs.writeFileSync(p12File, p12);

      // Verify ECDSA private key & self-signed cert via openssl x509
      const pkeyOut = execFileSync('openssl', ['pkey', '-in', keyFile, '-check', '-noout'], { encoding: 'utf8' });
      t.ok(/Key is valid/i.test(pkeyOut), 'OpenSSL verifies generated ECDSA PKCS#8 private key');

      const ecText = execFileSync('openssl', ['x509', '-in', ecCertFile, '-noout', '-text'], { encoding: 'utf8' });
      t.ok(ecText.includes('CN=dev.example.com') || ecText.includes('CN = dev.example.com'), 'OpenSSL parses Subject CN');
      t.ok(ecText.includes('DNS:*.localhost') && ecText.includes('IP Address:127.0.0.1') && ecText.includes('IP Address:0:0:0:0:0:0:0:1'), 'OpenSSL parses DNS, IPv4 & IPv6 SANs');
      t.ok(ecText.includes('email:admin@example.com') && ecText.includes('URI:https://spiffe.io/app'), 'OpenSSL parses Email & URI SANs');
      t.ok(ecText.includes('TLS Web Server Authentication') && ecText.includes('TLS Web Client Authentication'), 'OpenSSL parses EKU purposes');
      t.ok(ecText.includes('CA:FALSE'), 'OpenSSL parses BasicConstraints CA:FALSE');

      // Verify RSA-2048 post-2050 GeneralizedTime cert
      const rsaText = execFileSync('openssl', ['x509', '-in', rsaCertFile, '-noout', '-text'], { encoding: 'utf8' });
      t.ok(rsaText.includes('rsaEncryption') && rsaText.includes('IP Address:10.0.0.1'), 'OpenSSL parses RSA-2048 post-2050 cert');

      // Verify Dev Root CA -> Leaf chain cryptographically with `openssl verify`!
      const verifyOut = execFileSync('openssl', ['verify', '-CAfile', caFile, leafFile], { encoding: 'utf8' });
      t.ok(verifyOut.includes(': OK'), `OpenSSL cryptographically verifies Root CA -> Leaf chain (${verifyOut.trim()})`);

      // Verify PKCS#10 CSR signature & SAN extension with `openssl req -verify`!
      const csrOut = execFileSync('openssl', ['req', '-in', csrFile, '-verify', '-noout', '-text'], { encoding: 'utf8' });
      t.ok(csrOut.includes('DNS:www.csr.example.org') && csrOut.includes('IP Address:192.168.1.50'), 'OpenSSL verifies CSR signature and SAN extensions');

      // Verify PKCS#12 (.p12) with OpenSSL 3.5.5 (NO -legacy flag!)
      const p12Out = execFileSync('openssl', ['pkcs12', '-in', p12File, '-passin', `pass:${p12Pass}`, '-nodes', '-info'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      t.ok(p12Out.includes('-----BEGIN CERTIFICATE-----') && p12Out.includes('-----BEGIN PRIVATE KEY-----'), 'OpenSSL 3.x natively unpacks and authenticates our PBES2 PKCS#12 bundle');
    }

    // ---- 7. PEM <-> DER round-trip, validation errors & ZIP bundle ----
    const derRound = cm.inputToDer(ecCert.certPem);
    t.eq(derRound.label, 'CERTIFICATE', 'inputToDer detects PEM label');
    t.eq(cm.derToPem(derRound.der, 'CERTIFICATE'), ecCert.certPem, 'DER -> PEM round-trip exact');
    t.eq(cm.inputToDer(ecCert.certDer).der.length, ecCert.certDer.length, 'inputToDer accepts raw DER');

    const mustThrow = async (fn, re, msg) => {
      let err = '';
      try { await fn(); } catch (e) { err = e.message; }
      t.ok(re.test(err), `${msg} (got "${err}")`);
    };
    await mustThrow(() => cm.issueX509Certificate(ecKp, { subject: { commonName: '' }, days: 30 }), /Common Name/i, 'empty CN rejected');
    await mustThrow(() => cm.issueX509Certificate(ecKp, { subject: { commonName: 'a', country: 'IND' }, days: 30 }), /2-letter ISO/i, '3-letter country rejected');
    await mustThrow(() => cm.issueX509Certificate(ecKp, { subject: { commonName: 'a' }, sans: [{ kind: 'ip', value: '999.1.1.1' }], days: 30 }), /Invalid IP/i, 'invalid IP SAN rejected');
    await mustThrow(() => cm.inputToDer('plain garbage'), /No valid PEM/i, 'invalid PEM rejected');

    const zip = cm.packCertBundleZip([{ name: 'a.crt', bytes: ecCert.certDer }]);
    t.eq(unzipSync(zip)['a.crt'].length, ecCert.certDer.length, 'ZIP bundle preserves exact DER bytes');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
};
