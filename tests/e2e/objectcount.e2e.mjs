// Object Counter (#/objectcount, PC + phones; potentials #123) end to end on the tray-of-discs fixture
// (tests/fixtures/snaps/objects-a.jpg, 12 well-separated objects): the automatic count, tapping to add and remove a
// marker, the polarity and sensitivity controls, leaving mid-count, WCAG 2.2 A / AA both themes, the phone. The
// camera hand-over is in camera.e2e.mjs; the counting engine (p_count) is unit-tested in objectcount.test.mjs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { phoneLayout } from './_phone.mjs';
const F = (n) => fileURLToPath(new URL(`../fixtures/snaps/${n}`, import.meta.url));
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

export default async ({ base, page: newPage, ok, devices }) => {
  const open = (o = {}) => newPage({ viewport: { width: 1280, height: 1000 }, ...o });
  const countOf = async (page) => +(/(\d+)/.exec(await page.locator('.oc-count').textContent() || '')?.[1] ?? NaN);
  const read = async (page, name) => {
    await page.locator('input[type=file]').first().setInputFiles(F(name));
    await page.waitForFunction(() => /\d+\s+object/.test(document.querySelector('.oc-count')?.textContent || ''), null, { timeout: 180000 });
    await page.waitForTimeout(150);
  };

  // ---- nothing heavy at open
  const page = await open();
  const asked = []; page.on('request', (r) => asked.push(r.url()));
  await page.goto(base + '#/objectcount');
  await page.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await page.waitForTimeout(300);
  const early = asked.filter((u) => /\.wasm(\?|$)|\/vendor\/|\/models\//.test(u));
  ok(!early.length, `nothing heavy fetched as the tab opens — imgproc comes with the first photo ${early.slice(0, 3).join(' ')}`);

  // ---- the automatic count on 12 separated discs
  await read(page, 'objects-a.jpg');
  const auto = await countOf(page);
  ok(auto === 12, `the 12 objects are counted automatically (got ${auto})`);
  ok(!page.errors.length, `no page errors ${page.errors.slice(0, 3).join(' | ')}`);

  // ---- tap an empty corner to add one, tap it again to remove it
  await page.locator('.oc-canvas').click({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(60);
  ok((await countOf(page)) === auto + 1, `tapping an empty spot adds a marker (${auto} → ${await countOf(page)})`);
  await page.locator('.oc-canvas').click({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(60);
  ok((await countOf(page)) === auto, `tapping the marker again removes it (back to ${auto})`);

  // ---- Clear markers → 0, then Count again → back to the automatic count
  await page.getByRole('button', { name: 'Clear markers' }).click();
  ok((await countOf(page)) === 0, 'Clear markers empties the count');
  await page.getByRole('button', { name: 'Count again' }).click();
  await page.waitForTimeout(400);
  ok((await countOf(page)) === 12, 'Count again restores the automatic count');

  // ---- polarity: "Dark on light" also counts the dark discs
  await page.getByRole('radio', { name: 'Dark on light' }).click();
  await page.waitForTimeout(400);
  ok((await countOf(page)) === 12, 'the "dark on light" setting counts the dark discs (12)');

  // ---- sensitivity slider changes without error
  await page.locator('.oc-sens').fill('85');
  await page.waitForTimeout(400);
  ok(!page.errors.length && Number.isFinite(await countOf(page)), 'the sensitivity slider re-counts without error');

  // ---- leaving mid-count
  const lv = await open();
  await lv.goto(base + '#/objectcount'); await lv.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await lv.locator('input[type=file]').first().setInputFiles(F('objects-a.jpg'));
  await lv.waitForTimeout(300);
  await lv.goto(base + '#/stopwatch'); await lv.waitForTimeout(700);
  ok(!lv.errors.length, `leaving mid-count: no page errors ${lv.errors.slice(0, 2).join(' | ')}`);

  // ---- WCAG 2.2 A / AA with a counted photo, both themes
  const ax = await open({ bypassCSP: true });
  for (const scheme of ['light', 'dark']) {
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto('about:blank'); await ax.goto(base + '#/objectcount');
    await ax.locator('input[type=file]').first().waitFor({ state: 'attached' });
    await read(ax, 'objects-a.jpg');
    if (!(await ax.evaluate(() => !!window.axe))) await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme, count shown: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- the phone
  await phoneLayout({ base, page: newPage, devices, ok }, 'objectcount',
    { ready: '.drop', before: async (p) => { await read(p, 'objects-a.jpg'); } });
};
