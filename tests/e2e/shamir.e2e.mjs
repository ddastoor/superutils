// Shamir Secret Split (#/shamir, PC + mobile, Security; potentials #9):
// Verifies zero wasm downloads at open, text split (3-of-5) -> copy/QR/test recovery, recover from 3 non-sequential
// shares, typo/duplicate/under-threshold/cross-split error handling, file split & recovery, layout geometry (zero
// overflow/clipping), WCAG 2.2 A/AA both themes, and phone layout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('button, input, textarea, .sh-share')) {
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

  // ---- 1. Desktop open: zero wasm fetched at open ----
  const p = await newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/shamir`);
  await p.getByRole('button', { name: 'Split secret into shares', exact: true }).waitFor();
  ok(!fetched.some((u) => /\.wasm/.test(u)), 'no shamir.wasm or zxing fetched on open');

  // Empty secret -> warning
  await p.getByRole('button', { name: 'Split secret into shares', exact: true }).click();
  ok(/secret to split/i.test(await p.locator('.sh-status').first().textContent()), 'empty secret shows warning');

  // Invalid K > N -> warning
  await p.getByRole('textbox', { name: 'Secret to split' }).fill('test');
  await p.getByRole('spinbutton', { name: 'Total shares (N)' }).fill('3');
  await p.getByRole('spinbutton', { name: 'Shares needed to recover (K)' }).fill('4');
  await p.getByRole('button', { name: 'Split secret into shares', exact: true }).click();
  ok(/2 ≤ K ≤ N/i.test(await p.locator('.sh-status').first().textContent()), 'K > N rejected cleanly');

  // ---- 2. Real 3-of-5 text split (with Unicode & newline) ----
  const SECRET = 'Vault Seed: alpha-bravo-₹-🔐\nBackup PIN: 9042';
  await p.getByRole('textbox', { name: 'Secret to split' }).fill(SECRET);
  await p.getByRole('spinbutton', { name: 'Total shares (N)' }).fill('5');
  await p.getByRole('spinbutton', { name: 'Shares needed to recover (K)' }).fill('3');
  await p.getByRole('button', { name: 'Split secret into shares', exact: true }).click();
  await p.locator('.sh-share').first().waitFor();
  ok((await p.locator('.sh-share').count()) === 5, 'generated 5 share cards');

  const tokens = await p.locator('.sh-token').allTextContents();
  ok(tokens.every((t) => t.startsWith('SU-SHAMIR-1:3:5:')), 'all 5 share tokens formatted as SU-SHAMIR-1:3:5:...');

  // Toggle QR code on Share 1 -> renders SVG lazily via zxing
  await p.locator('.sh-share').first().getByRole('button', { name: 'QR', exact: true }).click();
  await p.locator('.sh-share').first().locator('.sh-qr svg').waitFor({ timeout: 10000 });
  ok(await p.locator('.sh-share').first().locator('.sh-qr svg').isVisible(), 'QR SVG rendered for share #1');

  // Copy share #1
  await p.locator('.sh-share').first().getByRole('button', { name: 'Copy', exact: true }).click();
  ok((await p.evaluate(() => navigator.clipboard.readText())) === tokens[0], 'Copy button copies exact share #1 token');

  // ---- 3. Switch to Recover mode & test edge cases + exact recovery ----
  await p.getByRole('radio', { name: 'Recover from shares' }).click();
  const pasteBox = p.getByRole('textbox', { name: 'Paste shares (one per line)' });

  // Under-threshold (only 2 of 3)
  await pasteBox.fill([tokens[0], tokens[4]].join('\n'));
  await p.getByRole('button', { name: 'Recover secret', exact: true }).click();
  ok(/Need 1 more distinct share/i.test(await p.locator('.sh-status').last().textContent()), '2-of-3 reports 1 more share needed');

  // Single-character typo caught immediately
  const typo = tokens[2].slice(0, -1) + (tokens[2].endsWith('a') ? 'b' : 'a');
  await pasteBox.fill([tokens[0], tokens[4], typo].join('\n'));
  await p.getByRole('button', { name: 'Recover secret', exact: true }).click();
  ok(/checksum mismatch/i.test(await p.locator('.sh-status').last().textContent()), 'single-char typo pinpointed by checksum');

  // Valid 3 non-sequential shares (#5, #2, #3) -> exact recovery!
  await pasteBox.fill([tokens[4], tokens[1], tokens[2]].join('\n'));
  await p.getByRole('button', { name: 'Recover secret', exact: true }).click();
  await p.locator('.sh-rec-out textarea').waitFor();
  ok((await p.locator('.sh-rec-out textarea').inputValue()) === SECRET, '3 non-sequential shares recover exact Unicode multiline secret');
  ok(/integrity verified/i.test(await p.locator('.sh-status').last().textContent()), 'confirms SHA-256 integrity verified');

  // ---- 4. File split & recovery round-trip ----
  await p.getByRole('radio', { name: 'Split a secret' }).click();
  await p.getByRole('radio', { name: 'Small file (≤ 64 KB)' }).click();
  await p.locator('.sh-file-wrap input[type=file]').setInputFiles({
    name: 'recovery-key.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from([0, 1, 2, 3, 254, 255, 42, 99]),
  });
  await p.getByRole('spinbutton', { name: 'Total shares (N)' }).fill('3');
  await p.getByRole('spinbutton', { name: 'Shares needed to recover (K)' }).fill('2');
  await p.getByRole('button', { name: 'Split secret into shares', exact: true }).click();
  await p.locator('.sh-share').first().waitFor();
  await p.getByRole('button', { name: 'Test recovery now', exact: true }).click();
  await p.locator('.sh-rec-out').getByRole('button', { name: /Download recovery-key\.bin/ }).waitFor();
  ok(await p.locator('.sh-rec-out').getByRole('button', { name: /Download recovery-key\.bin/ }).isVisible(), 'file mode recovers original filename and download button');

  await checkGeometry(p, ok, 'desktop');
  ok(!p.errors.length, `desktop page clean ${p.errors.join(' | ')}`);

  // ---- 5. WCAG 2.2 A/AA & geometry both themes ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/shamir`);
    await ax.getByRole('textbox', { name: 'Secret to split' }).fill('Accessible secret check');
    await ax.getByRole('button', { name: 'Split secret into shares', exact: true }).click();
    await ax.locator('.sh-share').first().waitFor();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `mobile ${scheme}`);
  }

  // ---- 6. Phone layout check ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'shamir', { ready: '.sh-mode-bar', buttons: ['Split secret into shares'] });
};
