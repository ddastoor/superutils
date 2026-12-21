// Regex from Examples (#/regexgen, Software, PC only; potentials #95):
// Verifies zero WASM fetched on open, preset loading & lazy grex_bg.wasm instantiation, positive + negative example
// synthesis with automatic anti-overgeneralization tightening, live scratchpad match highlighting, "Try it in the
// Regex Tester" navigation handoff into #/regex (confirming pre-filled pattern, flags, test text & live highlights),
// WCAG 2.2 A/AA in light & dark themes, desktop/tablet zero overflow/clipping, and phone PC-only notice.
import { readFileSync } from 'node:fs';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('button, input, select, textarea, a.btn')) {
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

  // ---- 1. Open #/regexgen: zero WASM loaded on open ----
  const p = await newPage({ viewport: { width: 1280, height: 900 } });
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/regexgen`);
  await p.getByRole('button', { name: 'Generate regex' }).waitFor();
  ok(!fetched.some((u) => /grex.*\.wasm/i.test(u)), 'no grex WASM fetched on tab open');
  await checkGeometry(p, ok, 'desktop initial');

  // ---- 2. Click "Invoice IDs" preset -> lazily loads grex_bg.wasm & verifies 4/4 pos, 4/4 neg ----
  await p.getByRole('button', { name: 'Invoice IDs' }).click();
  await p.locator('.rg-out-code').waitFor({ timeout: 15000 });
  ok(fetched.some((u) => /grex_bg\.wasm/i.test(u)), 'grex_bg.wasm loaded lazily on first Generate');

  const outInvoice = (await p.locator('.rg-out-code').textContent())?.trim() || '';
  ok(outInvoice.includes('\\d{4}') && outInvoice.includes('\\d{3}'), `Invoice preset synthesized expected pattern (${outInvoice})`);
  ok(await p.locator('.rg-verify-summary').textContent().then((s) => /4\/4/.test(s || '') && /4\/4 rejected/.test(s || '')), 'Invoice preset verified 4/4 matched and 4/4 rejected');

  // ---- 3. Auto-tightening with negative examples ----
  await p.getByLabel('Must match examples').fill('A1\nA2');
  await p.getByLabel('Must NOT match examples').fill('A9');
  await p.getByRole('button', { name: 'Generate regex' }).click();
  await p.locator('.rg-notices .note').waitFor({ timeout: 10000 });
  const outTight = (await p.locator('.rg-out-code').textContent())?.trim() || '';
  ok(outTight.includes('[12]') || outTight.includes('(1|2)'), `auto-tightened pattern rejects A9 (${outTight})`);
  ok(await p.locator('.rg-notices').textContent().then((s) => /Auto-tightened/i.test(s || '')), 'shows transparent auto-tightening notice');
  ok(await p.locator('.rg-verify-summary').textContent().then((s) => /1\/1 rejected/.test(s || '')), 'negative A9 verified as rejected');

  // ---- 4. Live scratchpad highlighting ----
  await p.getByLabel('Quick live test').fill('A2');
  ok(await p.locator('.rg-scratch-out').textContent().then((s) => /Matches/.test(s || '')), 'scratchpad matches A2');
  await p.getByLabel('Quick live test').fill('A9');
  ok(await p.locator('.rg-scratch-out').textContent().then((s) => /No match/.test(s || '')), 'scratchpad rejects A9');

  // ---- 5. Options toggle (Word boundaries + Case-insensitive) & "Try it in the Regex Tester" handoff ----
  await p.getByRole('button', { name: 'Log Levels' }).click();
  await p.locator('.rg-out-code').waitFor();
  const outLog = (await p.locator('.rg-out-code').textContent())?.trim() || '';
  ok(outLog.startsWith('\\b') && outLog.endsWith('\\b'), `Log Levels preset uses word boundaries (${outLog})`);

  await p.locator('label.switch', { hasText: 'Case-insensitive (i)' }).click();
  await p.waitForTimeout(250);
  const jsLit = (await p.locator('.rg-dialect-code').first().textContent())?.trim() || '';
  ok(jsLit.endsWith('/i'), `JS literal moves case-insensitive to trailing /i flag (${jsLit})`);

  await checkGeometry(p, ok, 'desktop active results');

  // Click "Try it in the Regex Tester →" and verify #/regex receives pattern, flags & sample text!
  await p.getByRole('link', { name: /Try it in the Regex Tester/i }).click();
  await p.waitForFunction(() => location.hash.startsWith('#/regex?'), { timeout: 10000 });
  await p.locator('.regex-hl mark').first().waitFor({ timeout: 10000 });
  const testerPat = await p.getByLabel('Pattern').inputValue();
  const testerFlags = await p.getByLabel('Flags').inputValue();
  const markCount = await p.locator('.regex-hl mark').count();
  ok(testerPat.includes('\\b') && testerFlags.includes('i'), `Regex Tester received pattern (${testerPat}) and flags (${testerFlags})`);
  ok(markCount >= 5, `Regex Tester highlighted all ${markCount} matching log levels live`);

  // ---- 6. WCAG 2.2 A/AA in light & dark themes (active results) ----
  for (const theme of ['light', 'dark']) {
    const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
    await ap.goto(`${base}#/regexgen`);
    await ap.getByRole('button', { name: 'Invoice IDs' }).click();
    await ap.locator('.rg-out-code').waitFor({ timeout: 15000 });
    await ap.addScriptTag({ content: AXE });
    const res = await ap.evaluate(async (tags) => {
      const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
      return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
    }, TAGS);
    ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
    await ap.close();
  }

  // ---- 7. Tablet 768px geometry & Phone PC-only notice ----
  const tab = await newPage({ viewport: { width: 768, height: 1024 } });
  await tab.goto(`${base}#/regexgen`);
  await tab.getByRole('button', { name: 'Invoice IDs' }).click();
  await tab.locator('.rg-out-code').waitFor({ timeout: 15000 });
  await checkGeometry(tab, ok, 'tablet 768');
  await tab.close();

  const mob = await newPage(devices['iPhone 13']);
  await mob.goto(`${base}#/regexgen`);
  await mob.locator('main').getByText(/computer|PC|desktop/i).first().waitFor({ timeout: 10000 });
  ok(await mob.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone PC-only notice has zero overflow');
  await mob.close();

  await p.close();
};
