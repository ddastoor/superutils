// Meter Reading Snap (#/meter, PC + phones; potentials #126) end to end on the seven-segment meter photo of
// tests/fixtures/snaps (scripts/make-snap-photos.py): the reading read on the device (the default crop lands on the
// digits), the units used since a typed previous reading, the cost at a typed rate; the reading edited by hand; leaving
// mid-reading; WCAG 2.2 A / AA both themes; the phone. The camera hand-over is in camera.e2e.mjs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { phoneLayout } from './_phone.mjs';
const F = (n) => fileURLToPath(new URL(`../fixtures/snaps/${n}`, import.meta.url));
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

export default async ({ base, page: newPage, ok, devices }) => {
  const open = (o = {}) => newPage({ viewport: { width: 1280, height: 1000 }, ...o });
  const readValue = (page) => page.locator('.meter-value').inputValue();
  const read = async (page, name) => {
    await page.locator('input[type=file]').first().setInputFiles(F(name));
    await page.waitForFunction(() => /\d/.test(document.querySelector('.meter-value')?.value || ''), null, { timeout: 180000 });
    await page.waitForTimeout(150);
  };
  const sums = (page) => page.locator('.meter-sums').innerText();

  const page = await open();
  const asked = []; page.on('request', (r) => asked.push(r.url()));
  await page.goto(base + '#/meter');
  await page.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await page.waitForTimeout(300);
  const early = asked.filter((u) => /\.wasm(\?|$)|\/vendor\/|\/models\/|\/data\//.test(u));
  ok(!early.length, `nothing heavy fetched as the tab opens — the reader comes with the first photo ${early.slice(0, 3).join(' ')}`);

  // ---- the meter photo: the default crop reads the digits
  await read(page, 'meter-a.jpg');
  let v = await readValue(page);
  ok(v === '73415', `the seven-segment reading read: 73415 (got ${v})`);
  ok(!page.errors.length, `no page errors ${page.errors.slice(0, 3).join(' | ')}`);

  // ---- units since a previous reading, and the cost at a rate
  await page.locator('input[aria-label="Previous reading"]').fill('70000');
  await page.waitForTimeout(120);
  ok(/3415/.test(await sums(page)), `units used since last time = 3415 (${(await sums(page)).replace(/\n/g, ' · ')})`);
  await page.locator('input[aria-label="Rate per unit in rupees"]').fill('8');
  await page.waitForTimeout(120);
  ok(/27320\.00|27320/.test(await sums(page)), `cost = units × rate = ₹27320.00 (${(await sums(page)).replace(/\n/g, ' · ')})`);

  // a previous reading larger than the current → a roll-over / misread note
  await page.locator('input[aria-label="Previous reading"]').fill('80000');
  await page.waitForTimeout(120);
  ok(/roll over|misread/i.test(await sums(page)), 'a larger previous reading is flagged (roll-over or misread)');

  // ---- fix a misread digit by hand → the sums follow
  await page.locator('input[aria-label="Previous reading"]').fill('73000');
  await page.locator('.meter-value').fill('73420');
  await page.waitForTimeout(120);
  ok(/420\b/.test(await sums(page)), 'editing the reading by hand re-reckons the units');

  // ---- the "digits" look toggle does not break
  await page.getByRole('radio', { name: 'Bright digits' }).click();
  await page.waitForTimeout(200);
  ok(!page.errors.length, `the display-look toggle: no errors ${page.errors.slice(0, 2).join(' | ')}`);

  // ---- leaving mid-reading
  const lv = await open();
  await lv.goto(base + '#/meter'); await lv.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await lv.locator('input[type=file]').first().setInputFiles(F('meter-a.jpg'));
  await lv.waitForTimeout(500);
  await lv.goto(base + '#/stopwatch'); await lv.waitForTimeout(700);
  ok(!lv.errors.length, `leaving mid-reading: no page errors ${lv.errors.slice(0, 2).join(' | ')}`);

  // ---- WCAG 2.2 A / AA with a reading shown, both themes
  const ax = await open({ bypassCSP: true });
  for (const scheme of ['light', 'dark']) {
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto('about:blank'); await ax.goto(base + '#/meter');
    await ax.locator('input[type=file]').first().waitFor({ state: 'attached' });
    await read(ax, 'meter-a.jpg');
    await ax.locator('input[aria-label="Previous reading"]').fill('70000');
    await ax.locator('input[aria-label="Rate per unit in rupees"]').fill('8');
    await ax.waitForTimeout(150);
    if (!(await ax.evaluate(() => !!window.axe))) await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme, reading shown: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- the phone
  await phoneLayout({ base, page: newPage, devices, ok }, 'meter',
    { ready: '.drop', before: async (p) => { await read(p, 'meter-a.jpg'); } });
};
