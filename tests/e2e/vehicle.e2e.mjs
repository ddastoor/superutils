// Vehicle Number → RTO (#/vehicle, PC + phones; potentials #127) end to end: the number plate of tests/fixtures/snaps
// (scripts/make-snap-photos.py) read → the registration, the state and RTO office; the examples (typed, no photo) — the
// Bharat series, a Delhi class letter; a bad plate said; leaving mid-reading; WCAG 2.2 A / AA both themes; the phone. The
// camera hand-over is in camera.e2e.mjs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { phoneLayout } from './_phone.mjs';
const F = (n) => fileURLToPath(new URL(`../fixtures/snaps/${n}`, import.meta.url));
const IMG = (n) => fileURLToPath(new URL(`../fixtures/images/${n}`, import.meta.url));
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

export default async ({ base, page: newPage, ok, devices }) => {
  const open = (o = {}) => newPage({ viewport: { width: 1280, height: 1000 }, ...o });
  const reads = (page) => page.evaluate(() => +(document.querySelector('[data-reads]')?.getAttribute('data-reads') || 0));
  const read = async (page, name, file = F(name)) => {
    const n = await reads(page);
    await page.locator('input[type=file]').first().setInputFiles(file);
    await page.waitForFunction((k) => +(document.querySelector('[data-reads]')?.getAttribute('data-reads') || 0) > k, n, { timeout: 180000 });
    await page.waitForTimeout(150);
  };
  const type = async (page, v) => { await page.locator('.veh-input').fill(v); await page.waitForTimeout(400); };
  const result = (page) => page.evaluate(() => ({
    plate: document.querySelector('.veh-plate .mono')?.textContent || '',
    summary: document.querySelector('.veh-summary')?.textContent || '',
    kv: document.querySelector('.veh-kv')?.innerText || '',
    box: document.querySelector('.veh-input')?.value || '',
    note: document.querySelector('.veh-result')?.innerText || '',
  }));

  const page = await open();
  const asked = []; page.on('request', (r) => asked.push(r.url()));
  await page.goto(base + '#/vehicle');
  await page.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await page.waitForTimeout(300);
  const early = asked.filter((u) => /\.wasm(\?|$)|\/vendor\/|\/models\/|\/data\//.test(u));
  ok(!early.length, `nothing heavy fetched as the tab opens — the OCR and reader come with the first use ${early.slice(0, 3).join(' ')}`);

  // ---- the number-plate photo
  await read(page, 'vehicle-a.jpg');
  let r = await result(page);
  ok(r.plate === 'MH 12 DE 3456', `the plate reads MH 12 DE 3456 (${r.plate})`);
  ok(r.box === 'MH 12 DE 3456', `the editable box is filled with the plate (${r.box})`);
  ok(/Maharashtra/.test(r.kv), `the state named — Maharashtra (${r.kv.replace(/\n/g, ' · ')})`);
  ok(/MH 12/.test(r.kv) && /3456/.test(r.kv), 'the RTO code and the number shown');
  ok(/Parivahan|VAHAN/.test(await page.locator('.veh-result').innerText()), 'a pointer to the Parivahan (VAHAN) service');
  ok(/What was read on the plate/.test(await page.locator('.tool-body').innerText()), 'the raw reading is under "What was read on the plate"');
  ok(!page.errors.length, `no page errors ${page.errors.slice(0, 3).join(' | ')}`);

  // ---- the examples (typed — the engine is already loaded)
  await page.getByRole('button', { name: '22 BH 1234 AB' }).click();
  await page.waitForTimeout(300);
  r = await result(page);
  ok(r.plate === '22 BH 1234 AB' && /Bharat/i.test(r.summary), `the Bharat series example: ${r.plate} — ${r.summary}`);

  await type(page, 'DL 1C AA 1234');
  r = await result(page);
  ok(/Delhi/.test(r.kv) && /Kind \(Delhi\)/.test(r.kv), `a Delhi plate names the class letter (${r.kv.replace(/\n/g, ' · ')})`);

  // ---- a bad plate
  await type(page, 'not a plate 99');
  ok(/does not read as a vehicle registration/.test((await result(page)).note), 'a line that is no plate: said, no crash');
  ok(!page.errors.length, `still no page errors ${page.errors.slice(0, 3).join(' | ')}`);

  // ---- a photo without a plate (a fresh page: the reader carries words on otherwise)
  const nm = await open();
  await nm.goto(base + '#/vehicle'); await nm.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await read(nm, 'coffee.jpg', IMG('coffee.jpg'));
  ok(/No number plate was found|not as a valid plate/.test(await nm.locator('.tool-body').innerText()) && !nm.errors.length, 'a photo without a plate: said, no crash');

  // ---- leaving mid-reading
  const lv = await open();
  await lv.goto(base + '#/vehicle'); await lv.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await lv.locator('input[type=file]').first().setInputFiles(F('vehicle-a.jpg'));
  await lv.waitForTimeout(900);
  await lv.goto(base + '#/stopwatch'); await lv.waitForTimeout(800);
  ok(!lv.errors.length, `leaving mid-reading: no page errors ${lv.errors.slice(0, 2).join(' | ')}`);

  // ---- WCAG 2.2 A / AA with a result shown, both themes
  const ax = await open({ bypassCSP: true });
  for (const scheme of ['light', 'dark']) {
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto('about:blank'); await ax.goto(base + '#/vehicle');
    await ax.locator('input[type=file]').first().waitFor({ state: 'attached' });
    await read(ax, 'vehicle-a.jpg');
    if (!(await ax.evaluate(() => !!window.axe))) await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme, result shown: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- the phone
  await phoneLayout({ base, page: newPage, devices, ok }, 'vehicle',
    { ready: '.drop', before: async (p) => { await read(p, 'vehicle-a.jpg'); } });
};
