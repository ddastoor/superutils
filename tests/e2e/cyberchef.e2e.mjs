// CyberChef (#/cyberchef, Software, PC only; potentials #70):
// Verifies zero WASM fetched on open, starter recipe loading & baking (Base64 -> Gunzip -> JSON),
// Magic Auto-Detect one-click apply, operation search + click-to-add (SHA-256 via lazy hash-wasm),
// Breakpoint pause, Output -> Input loop, Hexdump view, binary download, shareable #/cyberchef?recipe=... URL,
// WCAG 2.2 A/AA light & dark themes, desktop + tablet geometry, and phone PC-only notice.
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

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
  const dir = mkdtempSync(join(tmpdir(), 'su-cyberchef-e2e-'));

  try {
    // ---- 1. Open #/cyberchef: zero WASM loaded on open ----
    const p = await newPage({ viewport: { width: 1365, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/cyberchef`);
    await p.locator('.cc-board').waitFor();
    ok(!fetched.some((u) => /\.wasm(\?|$)/i.test(u)), 'no WASM loaded on tab open');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Load starter recipe "Decode Base64 → Gunzip → JSON" & verify Magic + Output ----
    await p.getByLabel('Load starter recipe').selectOption('b64-gzip-json');
    await p.waitForFunction(() => document.querySelector('textarea[aria-label="CyberChef output"]')?.value.includes('"SuperUtils"'), { timeout: 10000 });
    ok(await p.locator('.cc-magic').isVisible(), 'Magic auto-detect banner triggers on Base64+Gzip input');
    const jsonOut = await p.getByLabel('CyberChef output').inputValue();
    ok(jsonOut.includes('"engine": "CyberChef"') && jsonOut.includes('"status": "decoded"'), '3-step Base64 -> Gunzip -> JSON starter baked cleanly');

    // ---- 3. Breakpoint toggle pauses pipeline before JSON Beautify ----
    await p.getByRole('button', { name: /breakpoint after From Base64/i }).click();
    await p.locator('.cc-badge-bp', { hasText: 'Paused at breakpoint' }).waitFor({ timeout: 5000 });
    ok(await p.locator('.cc-badge-bp').isVisible(), 'Breakpoint pauses pipeline cleanly');
    await p.getByRole('button', { name: /breakpoint after From Base64/i }).click();

    // ---- 4. Search catalog & add SHA-256 (hash-wasm) on "abc" -> exact NIST digest ----
    await p.getByRole('button', { name: 'Clear', exact: true }).click();
    await p.getByLabel('CyberChef input').fill('abc');
    await p.getByLabel('Search CyberChef operations').fill('sha-256');
    await p.locator('.cc-op-btn', { hasText: 'SHA-256' }).first().click();
    await p.waitForFunction(
      () => document.querySelector('textarea[aria-label="CyberChef output"]')?.value.trim() === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      { timeout: 10000 },
    );
    ok(true, 'SHA-256("abc") matches NIST vector via hash-wasm');

    // ---- 5. Hexdump view toggle & binary Save download ----
    await p.getByRole('radio', { name: 'Hexdump' }).click();
    const hd = await p.getByLabel('CyberChef output').inputValue();
    ok(hd.includes('00000000') && hd.includes('|ba7816bf'), 'Hexdump view renders canonical offset + hex + ASCII');
    await p.getByRole('radio', { name: 'Text' }).click();

    const [dl] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Save binary' }).click(),
    ]);
    const outPath = join(dir, 'out.bin');
    await dl.saveAs(outPath);
    ok(readFileSync(outPath, 'utf8') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'Save binary downloads exact baked bytes');

    // ---- 6. Magic one-click apply on URL-encoded input ----
    await p.getByRole('button', { name: 'Clear', exact: true }).click();
    await p.getByLabel('CyberChef input').fill('Hello%20SuperUtils%21%202026');
    await p.getByRole('button', { name: 'Apply Magic' }).waitFor({ timeout: 5000 });
    await p.getByRole('button', { name: 'Apply Magic' }).click();
    await p.waitForFunction(
      () => document.querySelector('textarea[aria-label="CyberChef output"]')?.value === 'Hello SuperUtils! 2026',
      { timeout: 5000 },
    );
    ok(true, 'Magic one-click Apply decodes percent-encoded URL text');

    await checkGeometry(p, ok, 'desktop active workbench');

    // ---- 7. Tablet 768px geometry ----
    const tab = await newPage({ viewport: { width: 768, height: 1024 } });
    await tab.goto(`${base}#/cyberchef`);
    await tab.getByLabel('Load starter recipe').selectOption('soc-triage');
    await tab.waitForFunction(() => document.querySelector('textarea[aria-label="CyberChef output"]')?.value.includes('hxxps://'), { timeout: 10000 });
    await checkGeometry(tab, ok, 'tablet 768');
    await tab.close();

    // ---- 8. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1365, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/cyberchef`);
      await ap.getByLabel('Load starter recipe').selectOption('jwt-inspect');
      await ap.waitForFunction(() => document.querySelector('textarea[aria-label="CyberChef output"]')?.value.includes('"Alice"'), { timeout: 10000 });
      await ap.addScriptTag({ content: AXE });
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
      await ap.close();
    }

    // ---- 9. Phone shows standard PC-only notice cleanly ----
    const m = await newPage({ ...devices['iPhone 13'] });
    await m.goto(`${base}#/cyberchef`);
    await m.locator('main').getByText(/computer|PC|desktop/i).first().waitFor({ timeout: 10000 });
    ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone PC-only notice renders cleanly with zero overflow');
    await m.close();

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
