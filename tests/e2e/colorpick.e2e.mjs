// Colour Picker & Namer (#/colorpick, PC + phones; potentials #122) end to end on the known-colour fixture
// (tests/fixtures/snaps/colors-a.png — four flat blocks whose hex and nearest name are in truth.json): the pick
// names the colour under the crosshair, the scene's palette, matching paint shades, the colour-blind view, leaving,
// WCAG 2.2 A / AA both themes, the phone. The naming/table and the palette/CVD engines are unit-tested in
// colornamer.test.mjs; the camera hand-over is in camera.e2e.mjs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { phoneLayout } from './_phone.mjs';
const F = (n) => fileURLToPath(new URL(`../fixtures/snaps/${n}`, import.meta.url));
const TRUTH = JSON.parse(readFileSync(new URL('../fixtures/snaps/truth.json', import.meta.url), 'utf8'))['colors-a'];
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

export default async ({ base, page: newPage, ok, devices }) => {
  const open = (o = {}) => newPage({ viewport: { width: 1280, height: 1000 }, ...o });
  const load = async (page, name = 'colors-a.png') => {
    await page.locator('input[type=file]').first().setInputFiles(F(name));
    await page.waitForFunction(() => !document.querySelector('.cp-canvas')?.closest('.card')?.hidden && /#[0-9a-f]{6}/i.test(document.querySelector('.cp-name')?.closest('.cp-readtext')?.textContent || ''), null, { timeout: 180000 });
  };
  const pick = async (page, bx, by) => {
    const c = page.locator('.cp-canvas');
    const box = await c.boundingBox();
    await c.click({ position: { x: (bx * box.width) / 640, y: (by * box.height) / 480 } });
    await page.waitForTimeout(80);
  };
  const hexOf = (page) => page.locator('.cp-row', { hasText: 'HEX' }).locator('.cp-val').textContent();
  const nameOf = (page) => page.locator('.cp-name').textContent();

  // ---- nothing heavy at open (mathcore/imgproc come with the first photo; the name table is in the tab chunk)
  const page = await open();
  const asked = []; page.on('request', (r) => asked.push(r.url()));
  await page.goto(base + '#/colorpick');
  await page.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await page.waitForTimeout(300);
  const early = asked.filter((u) => /\.wasm(\?|$)|\/vendor\/|\/models\//.test(u));
  ok(!early.length, `nothing heavy fetched as the tab opens ${early.slice(0, 3).join(' ')}`);

  // ---- each block names the right colour and hex
  await load(page);
  for (const blk of TRUTH.blocks) {
    await pick(page, blk.x, blk.y);
    const hex = (await hexOf(page)).trim().toLowerCase();
    const name = (await nameOf(page)).trim();
    ok(hex === '#' + blk.hex, `#${blk.hex}: the hex reads ${hex}`);
    ok(name === blk.name, `#${blk.hex}: named "${name}" (want "${blk.name}")`);
  }
  ok(!page.errors.length, `no page errors ${page.errors.slice(0, 3).join(' | ')}`);

  // ---- the scene's palette: four equal quadrants → four swatches, each ~25%
  await page.waitForFunction(() => document.querySelectorAll('.cp-pal').length >= 1, null, { timeout: 60000 });
  const pals = await page.locator('.cp-pal').count();
  ok(pals === 4, `the four-colour scene gives ${pals} palette swatches`);
  // clicking a palette swatch puts it in the readout
  await page.locator('.cp-pal').first().click();
  await page.waitForTimeout(60);
  ok(/#[0-9a-f]{6}/i.test(await hexOf(page)), 'clicking a palette swatch sets the readout');

  // ---- matching the user's paint shades
  await page.locator('.cp-shades').fill('My Steel #4682b4\nMy Teal #008080');
  await page.waitForTimeout(60);
  await pick(page, TRUTH.blocks[0].x, TRUTH.blocks[0].y); // steelblue block
  const shadeTxt = await page.locator('.cp-shade').textContent();
  ok(/My Steel/.test(shadeTxt), `the nearest of my shades to the steel block is "My Steel" (${shadeTxt.trim().slice(0, 40)})`);

  // ---- the colour-blind view: the picture changes, the readout still shows the true colour
  await pick(page, TRUTH.blocks[1].x, TRUTH.blocks[1].y); // crimson block
  const trueHex = (await hexOf(page)).trim().toLowerCase();
  await page.getByRole('radio', { name: 'Protanopia' }).click();
  await page.waitForTimeout(250);
  ok(!page.errors.length, 'the colour-blind view makes no error');
  await pick(page, TRUTH.blocks[1].x, TRUTH.blocks[1].y);
  ok((await hexOf(page)).trim().toLowerCase() === trueHex, 'under the colour-blind view the readout still reports the true colour');
  await page.getByRole('radio', { name: 'Normal' }).click();

  // ---- say it aloud (the button is present; speech itself is the browser's)
  ok(await page.getByRole('button', { name: 'Say it aloud' }).isVisible(), 'the "Say it aloud" button is there');

  // ---- leaving mid-use
  const lv = await open();
  await lv.goto(base + '#/colorpick'); await lv.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await lv.locator('input[type=file]').first().setInputFiles(F('colors-a.png'));
  await lv.waitForTimeout(250);
  await lv.goto(base + '#/stopwatch'); await lv.waitForTimeout(500);
  ok(!lv.errors.length, `leaving mid-use: no page errors ${lv.errors.slice(0, 2).join(' | ')}`);

  // ---- WCAG 2.2 A / AA with a picked photo, both themes
  const ax = await open({ bypassCSP: true });
  for (const scheme of ['light', 'dark']) {
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto('about:blank'); await ax.goto(base + '#/colorpick');
    await ax.locator('input[type=file]').first().waitFor({ state: 'attached' });
    await load(ax);
    if (!(await ax.evaluate(() => !!window.axe))) await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- the phone
  await phoneLayout({ base, page: newPage, devices, ok }, 'colorpick',
    { ready: '.drop', before: async (p) => { await load(p); } });
};
