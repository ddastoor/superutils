// age Encrypt (#/age, Security, PC + mobile; potentials #8):
// Verifies zero heavy loads on open, keypair generation & public-key derivation, X25519 text encryption & decryption
// (ASCII armor), passphrase scrypt encryption & decryption (fast 2^16), official C2SP/CCTV binary .age file upload &
// decryption, wrong key/passphrase error messages, WCAG 2.2 A/AA both themes, desktop + phone geometry, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

// Official C2SP/CCTV age v1 x25519 vector (plaintext SHA-256 = 013f5440...)
const CCTV_X25519 = Buffer.from(
  'YWdlLWVuY3J5cHRpb24ub3JnL3YxCi0+IFgyNTUxOSBURWlGMHlwcXIrYnB2Y3FYTnlDVkpwTDdPdXdQZFZ3UEw3S1FFYkZET0NjCmhqYWJHWHdTTFE5YzNTNkx3MmkrUzJUdTJmaXdRSEhzbGJCTjZCNDFGTEUKLS0tIFd5SnA5Ri85Rk9aaDdnSmRoZXEyV0lKY3dIZ1ljOE5JVmgzZGR3aHJjTmcK7s9ix86RtDMnTmjU8vkTTLdMW/73vqpSyPC8DpksHoMx+2Y=',
  'base64',
);
const CCTV_ID = 'AGE-SECRET-KEY-1EGTZVFFV20835NWYV6270LXYVK2VKNX2MMDKWYKLMGR48UAWX40Q2P2LM0';

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('button, input, select, textarea')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > window.innerWidth + 2 || r.left < -2) {
        clipped.push(`${el.tagName}.${el.className}: [${Math.round(r.left)},${Math.round(r.right)}] > ${window.innerWidth}`);
      }
    }
    return { docOverflow, clipped };
  });
  ok(res.docOverflow <= 1, `${label}: zero horizontal page overflow (${res.docOverflow} px)`);
  ok(!res.clipped.length, `${label}: zero clipped controls ${res.clipped.join('; ')}`);
}

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- 1. Open #/age: zero heavy downloads at open ----
  const p = await newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/age`);
  await p.getByRole('button', { name: 'Encrypt with age', exact: true }).waitFor();
  ok(!fetched.some((u) => /\.wasm|libsodium-wrappers/.test(u)), 'no libsodium or wasm loaded on open');

  // ---- 2. Generate keypair -> Use public key to encrypt -> Armored X25519 encrypt -> Decrypt ----
  await p.getByRole('radio', { name: 'Generate keypair' }).click();
  await p.getByRole('button', { name: 'Generate new age keypair', exact: true }).click();
  await p.waitForFunction(() => (document.querySelector('input[aria-label="age public recipient key"]')?.value || '').startsWith('age1'), { timeout: 10000 });
  const pubKey = await p.getByRole('textbox', { name: 'age public recipient key' }).inputValue();
  const secKey = await p.getByRole('textbox', { name: 'age secret identity key' }).inputValue();
  ok(pubKey.startsWith('age1') && secKey.startsWith('AGE-SECRET-KEY-1'), 'generated valid age1… & AGE-SECRET-KEY-1… pair');

  await p.getByRole('button', { name: 'Use public key to encrypt →', exact: true }).click();
  const SECRET_MSG = 'Hello age v1! Secret: ₹-🔐-2026';
  await p.getByRole('textbox', { name: 'Plaintext' }).fill(SECRET_MSG);
  await p.getByRole('button', { name: 'Encrypt with age', exact: true }).click();
  await p.getByRole('textbox', { name: 'Encrypted age armor' }).waitFor({ timeout: 10000 });
  const armored = await p.getByRole('textbox', { name: 'Encrypted age armor' }).inputValue();
  ok(armored.startsWith('-----BEGIN AGE ENCRYPTED FILE-----'), 'produced standard ASCII-armored age v1 block');

  // Switch to Decrypt, paste armored ciphertext, auto-detects X25519
  await p.getByRole('radio', { name: 'Decrypt' }).click();
  await p.getByRole('textbox', { name: 'Or paste ASCII-armored age ciphertext' }).fill(armored);
  await p.waitForTimeout(80);
  ok(/X25519 age file/i.test(await p.locator('.age-status:visible').first().textContent()), 'auto-detects X25519 header');

  await p.getByRole('textbox', { name: 'Secret key(s) (AGE-SECRET-KEY-1…)' }).fill(secKey);
  await p.getByRole('button', { name: 'Decrypt', exact: true }).click();
  await p.getByRole('textbox', { name: 'Decrypted plaintext' }).waitFor({ timeout: 10000 });
  ok((await p.getByRole('textbox', { name: 'Decrypted plaintext' }).inputValue()) === SECRET_MSG, 'X25519 decrypt recovers exact Unicode message');

  // ---- 3. Upload official C2SP/CCTV binary .age vector & decrypt ----
  await p.getByRole('button', { name: 'Clear', exact: true }).click();
  await p.locator('input[type=file]').last().setInputFiles({
    name: 'cctv-x25519.age',
    mimeType: 'application/octet-stream',
    buffer: CCTV_X25519,
  });
  await p.getByRole('textbox', { name: 'Secret key(s) (AGE-SECRET-KEY-1…)' }).fill(CCTV_ID);
  await p.getByRole('button', { name: 'Decrypt', exact: true }).click();
  await p.locator('.age-out').getByRole('button', { name: /Download cctv-x25519/ }).waitFor({ timeout: 10000 });
  ok(await p.locator('.age-out').getByRole('button', { name: /Download cctv-x25519/ }).isVisible(), 'official C2SP/CCTV binary .age file decrypts cleanly');

  // ---- 4. Passphrase (scrypt 2^16) encrypt -> wrong passphrase rejected -> right passphrase decrypts ----
  await p.getByRole('radio', { name: 'Encrypt' }).click();
  await p.getByRole('radio', { name: 'Passphrase (scrypt)' }).click();
  await p.getByRole('combobox', { name: 'Passphrase strength (scrypt work factor)' }).selectOption('16');
  await p.getByRole('textbox', { name: 'Plaintext' }).fill('scrypt round-trip check');
  await p.getByLabel('Encryption passphrase').fill('my-test-pass-2026');
  await p.getByLabel('Confirm passphrase').fill('my-test-pass-2026');
  await p.getByRole('button', { name: 'Encrypt with age', exact: true }).click();
  await p.getByRole('textbox', { name: 'Encrypted age armor' }).waitFor({ timeout: 15000 });
  const scryptArmored = await p.getByRole('textbox', { name: 'Encrypted age armor' }).inputValue();

  await p.getByRole('radio', { name: 'Decrypt' }).click();
  await p.getByRole('button', { name: 'Clear', exact: true }).click();
  await p.getByRole('textbox', { name: 'Or paste ASCII-armored age ciphertext' }).fill(scryptArmored);
  await p.getByLabel('Decryption passphrase').fill('wrong-pass');
  await p.getByRole('button', { name: 'Decrypt', exact: true }).click();
  await p.locator('.note-err').first().waitFor({ timeout: 15000 });
  ok(/Wrong passphrase/i.test(await p.locator('.note-err').first().textContent()), 'wrong passphrase rejected cleanly');

  await p.getByLabel('Decryption passphrase').fill('my-test-pass-2026');
  await p.getByRole('button', { name: 'Decrypt', exact: true }).click();
  await p.getByRole('textbox', { name: 'Decrypted plaintext' }).waitFor({ timeout: 15000 });
  ok((await p.getByRole('textbox', { name: 'Decrypted plaintext' }).inputValue()) === 'scrypt round-trip check', 'scrypt passphrase recovers exact plaintext');

  await checkGeometry(p, ok, 'desktop');
  ok(!p.errors.length, `desktop page clean ${p.errors.join(' | ')}`);

  // ---- 5. WCAG 2.2 A/AA & geometry both themes ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/age`);
    await ax.getByRole('button', { name: 'Encrypt with age', exact: true }).waitFor();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `mobile ${scheme}`);
  }

  // ---- 6. Phone layout check ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'age', { ready: '.age-mode-bar', buttons: ['Encrypt with age'] });
};
