// Medicine Expiry Check (#/medicine, PC + phones; potentials #125) end to end on the medicine strips of
// tests/fixtures/snaps (scripts/make-snap-photos.py): the name and expiry read off the label, the verdict (still good /
// use soon / expired), the MRP and batch; the expiry edited by hand re-reckons the verdict; a photo that is no label;
// leaving mid-reading; WCAG 2.2 A / AA in both themes; the phone. The clock is fixed to 17 December 2026 so the verdict is
// steady (medicine-a: expiry 07/2032 → good; medicine-b: 03/2022 → expired). The camera hand-over is in camera.e2e.mjs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { phoneLayout } from './_phone.mjs';
const F = (n) => fileURLToPath(new URL(`../fixtures/snaps/${n}`, import.meta.url));
const IMG = (n) => fileURLToPath(new URL(`../fixtures/images/${n}`, import.meta.url));
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const NOW = new Date('2026-12-17T10:00:00');

export default async ({ base, page: newPage, ok, devices }) => {
  const open = async (o = {}) => { const p = await newPage({ viewport: { width: 1280, height: 1000 }, ...o }); await p.clock.setFixedTime(NOW); return p; };
  const reads = (page) => page.evaluate(() => +(document.querySelector('[data-reads]')?.getAttribute('data-reads') || 0));
  const read = async (page, name, file = F(name)) => {
    const n = await reads(page);
    await page.locator('input[type=file]').first().setInputFiles(file);
    await page.waitForFunction((k) => +(document.querySelector('[data-reads]')?.getAttribute('data-reads') || 0) > k, n, { timeout: 180000 });
    await page.waitForTimeout(150);
  };
  const result = (page) => page.evaluate(() => ({
    state: (document.querySelector('.med-verdict')?.className.match(/med-(expired|soon|ok|unknown)/) || [])[1] || null,
    big: document.querySelector('.med-big')?.textContent || '',
    sub: document.querySelector('.med-sub')?.textContent || '',
    name: document.querySelector('input[aria-label="Medicine name"]')?.value || '',
    exp: document.querySelector('input[type=month]')?.value || '',
    batch: document.querySelector('input[aria-label="Batch"]')?.value || '',
    fields: document.querySelector('.med-fields')?.innerText || '',
  }));

  const page = await open();
  const asked = []; page.on('request', (r) => asked.push(r.url()));
  await page.goto(base + '#/medicine');
  await page.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await page.waitForTimeout(300);
  const early = asked.filter((u) => /\.wasm(\?|$)|\/vendor\/|\/models\/|\/data\//.test(u));
  ok(!early.length, `nothing heavy fetched as the tab opens — the OCR comes with the first photo ${early.slice(0, 3).join(' ')}`);

  // ---- a good strip
  await read(page, 'medicine-a.jpg');
  let r = await result(page);
  ok(r.state === 'ok' && /Still good/.test(r.big), `medicine-a: still good ${r.state} ${r.big}`);
  ok(r.exp === '2032-07', `medicine-a: expiry read as July 2032 (${r.exp})`);
  ok(/July 2032/.test(r.sub), `the banner names the expiry month (${r.sub})`);
  ok(/DOLO|650/.test(r.name), `the name was read (${r.name})`);
  ok(/₹\s?30/.test(r.fields), `MRP read (${r.fields.replace(/\n/g, ' · ')})`);
  ok(/[A-Z]{1,3}\d{3,}/i.test(r.batch.replace(/\s/g, '')), `batch read (${r.batch})`);
  ok(!page.errors.length, `no page errors ${page.errors.slice(0, 3).join(' | ')}`);

  // edit the expiry to a past month → the verdict flips to expired
  await page.locator('input[type=month]').fill('2026-10');
  await page.waitForTimeout(150);
  r = await result(page);
  ok(r.state === 'expired' && /Expired/.test(r.big), `editing the expiry to a past month re-reckons: expired ${r.state}`);

  // ---- an expired strip
  await read(page, 'medicine-b.jpg');
  r = await result(page);
  ok(r.state === 'expired' && /Expired/.test(r.big) && /ago/.test(r.sub), `medicine-b: expired, how long ago ${r.state} ${r.sub}`);
  ok(/What was read on the label/.test(await page.locator('.tool-body').innerText()), 'the raw reading is shown under "What was read on the label"');

  // ---- a photo that is no medicine label (a fresh page: a reader that has read strips carries their words on)
  const nm = await open();
  await nm.goto(base + '#/medicine'); await nm.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await read(nm, 'coffee.jpg', IMG('coffee.jpg'));
  ok(/No expiry date was found/.test(await nm.locator('.tool-body').innerText()) && !nm.errors.length, 'a photo without a label: "no expiry" said, no crash');

  // ---- leaving mid-reading
  const lv = await open();
  await lv.goto(base + '#/medicine'); await lv.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await lv.locator('input[type=file]').first().setInputFiles(F('medicine-a.jpg'));
  await lv.waitForTimeout(900);
  await lv.goto(base + '#/stopwatch'); await lv.waitForTimeout(800);
  ok(!lv.errors.length, `leaving mid-reading: no page errors ${lv.errors.slice(0, 2).join(' | ')}`);

  // ---- WCAG 2.2 A / AA with a verdict shown, both themes
  const ax = await open({ bypassCSP: true });
  for (const scheme of ['light', 'dark']) {
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto('about:blank'); await ax.goto(base + '#/medicine');
    await ax.locator('input[type=file]').first().waitFor({ state: 'attached' });
    await read(ax, 'medicine-b.jpg');
    if (!(await ax.evaluate(() => !!window.axe))) await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme, verdict shown: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- the phone
  await phoneLayout({ base, page: async (o) => { const p = await newPage(o); await p.clock.setFixedTime(NOW); return p; }, devices, ok }, 'medicine',
    { ready: '.drop', buttons: ['Read aloud'], before: async (p) => { await read(p, 'medicine-a.jpg'); } });
};
