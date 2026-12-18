// Stock Counter (#/stockcount, PC + phones; potentials #141): add a code by hand (±, name, remove, totals, sort,
// clear), scan a photo of a shelf (3 QR codes → 3 items), a catalogue gives names (and lists every item at 0),
// export Excel / CSV, the live camera counts a scanned code, leaving, WCAG 2.2 A / AA both themes, the phone.
// The counting/debounce/catalogue/export helpers are unit-tested in stockcount.test.mjs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { phoneLayout } from './_phone.mjs';
const F = (n) => fileURLToPath(new URL(`../fixtures/stock/${n}`, import.meta.url));
const TRUTH = JSON.parse(readFileSync(new URL('../fixtures/stock/truth.json', import.meta.url), 'utf8'));
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const [A, B, C] = TRUTH.shelf;

// a fake camera that shows one QR code (base64 PNG), so the live scan reads it
const qrCamera = (b64) => {
  navigator.mediaDevices.getUserMedia = async (c) => {
    window.__gumCalls = (window.__gumCalls || []).concat(JSON.parse(JSON.stringify(c)));
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720; const g = cv.getContext('2d');
    const draw = () => { g.fillStyle = '#eee'; g.fillRect(0, 0, 1280, 720); g.drawImage(img, 390, 110, 500, 500); };
    draw(); setInterval(draw, 100);
    window.__cam = cv.captureStream(15); return window.__cam;
  };
};

export default async ({ base, page: newPage, ok, devices, download }) => {
  const open = (o = {}) => newPage({ viewport: { width: 1280, height: 1000 }, ...o });
  const go = async (page) => { await page.goto(base + '#/stockcount'); await page.locator('input[aria-label="Type a barcode"]').waitFor({ timeout: 15000 }); };
  const rows = (page) => page.locator('.sc-table tbody tr');
  const rowOf = (page, code) => rows(page).filter({ has: page.locator('.sc-code', { hasText: code }) });
  const countIn = async (page, code) => Number(await rowOf(page, code).locator('.sc-count').inputValue());
  const totals = (page) => page.locator('.sc-totals').textContent();

  // ---- nothing heavy at open (zxing / sheet come with the first use)
  const page = await open();
  const asked = []; page.on('request', (r) => asked.push(r.url()));
  await go(page);
  await page.waitForTimeout(300);
  const early = asked.filter((u) => /zxing|\.wasm(\?|$)|\/vendor\//.test(u));
  ok(!early.length, `nothing heavy fetched as the tab opens ${early.slice(0, 3).join(' ')}`);

  // ---- add a code by hand: type → count 1; +/−; name; totals; remove
  await page.locator('input[aria-label="Type a barcode"]').fill('111222333');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await rowOf(page, '111222333').waitFor({ timeout: 10000 });
  ok(await countIn(page, '111222333') === 1, 'a typed code starts at count 1');
  ok(/1 item · 1 scanned in all/.test(await totals(page)), `totals: one item, one scanned (${(await totals(page)).trim()})`);
  const inc = rowOf(page, '111222333').locator('.sc-countcell button').last();   // + (last in the cell)
  const dec = rowOf(page, '111222333').locator('.sc-countcell button').first();  // − (first in the cell)
  await inc.click(); await inc.click();
  ok(await countIn(page, '111222333') === 3, '+ adds (now 3)');
  await dec.click();
  ok(await countIn(page, '111222333') === 2, '− subtracts (now 2)');
  // a name, then it is used in the aria labels and totals stay
  await rowOf(page, '111222333').locator('.sc-name').fill('Loose item');
  await page.waitForTimeout(50);
  ok(/2 scanned in all/.test(await totals(page)), 'totals count the item');
  await rowOf(page, '111222333').getByRole('button', { name: /^Remove/ }).click();
  ok(await rows(page).count() === 0, 'remove takes the item away');
  ok(!page.errors.length, `add-by-hand: no page errors ${page.errors.slice(0, 3).join(' | ')}`);

  // ---- scan a photo of a shelf: three QR codes → three items, each 1
  const shelfInput = page.locator('.drop', { hasText: 'Scan a photo of a shelf' }).locator('input[type=file]');
  await shelfInput.setInputFiles(F('shelf.png'));
  await page.waitForFunction(() => document.querySelectorAll('.sc-table tbody tr').length === 3, null, { timeout: 60000 });
  for (const code of [A, B, C]) ok(await countIn(page, code) === 1, `shelf photo: ${code} counted once`);
  ok(/3 items · 3 scanned in all/.test(await totals(page)), `shelf: three items (${(await totals(page)).trim()})`);

  // ---- a catalogue gives the names
  const catInput = page.locator('.drop', { hasText: 'Load a list' }).locator('input[type=file]');
  await catInput.setInputFiles(F('catalogue.csv'));
  await page.waitForFunction((want) => [...document.querySelectorAll('.sc-name')].some((i) => i.value === want), TRUTH.products[A], { timeout: 60000 });
  ok((await rowOf(page, A).locator('.sc-name').inputValue()) === TRUTH.products[A], `catalogue: ${A} named "${TRUTH.products[A]}"`);
  ok((await rowOf(page, B).locator('.sc-name').inputValue()) === TRUTH.products[B], `catalogue: ${B} named "${TRUTH.products[B]}"`);

  // ---- sort by Name (the segmented control) keeps all three
  await page.getByRole('radio', { name: 'Name' }).click();
  await page.waitForTimeout(80);
  ok(await rows(page).count() === 3, 'sort by Name keeps the three items');

  // ---- export CSV: header + the three decoded rows with counts
  const csvPath = await download(page, () => page.getByRole('button', { name: 'Save as CSV', exact: true }).click());
  const csv = readFileSync(csvPath, 'utf8').replace(/^\ufeff/, '');
  const lines = csv.trim().split(/\r?\n/);
  ok(lines[0] === 'Barcode,Name,Count,Format,Last scanned', `CSV header (${lines[0]})`);
  ok(csv.includes(`${A},${TRUTH.products[A]},1,QR code,`), `CSV has ${A} with its name, count 1, format`);
  ok(lines.length === 4, `CSV: header + three rows (${lines.length})`);

  // ---- export Excel: the download fires with an .xlsx name
  const xlsxPath = await download(page, () => page.getByRole('button', { name: 'Save as Excel', exact: true }).click());
  ok(/\.xlsx$/.test(xlsxPath) && readFileSync(xlsxPath).length > 0, `Excel download (${xlsxPath.split('/').pop()})`);

  // ---- Clear all empties the list
  await page.getByRole('button', { name: 'Clear all' }).click();
  ok(await rows(page).count() === 0 && !/item/.test(await totals(page)), 'Clear all empties the count');

  // ---- the live camera reads a scanned code and counts it once (held steady → not double-counted)
  const cam = await open();
  await cam.addInitScript(qrCamera, readFileSync(F('one.png')).toString('base64'));
  await go(cam);
  await cam.getByRole('button', { name: 'Start camera' }).click();
  await cam.waitForFunction((code) => { const r = [...document.querySelectorAll('.sc-code')].find((e) => e.textContent === code); return r && Number(r.closest('tr').querySelector('.sc-count').value) >= 1; }, A, { timeout: 60000 });
  await cam.waitForTimeout(1200); // the camera keeps showing A …
  ok(await countIn(cam, A) === 1, 'the live camera counts the scanned code once; held steady it does not recount');
  ok(await cam.getByRole('button', { name: 'Stop' }).isVisible(), 'Stop appears while scanning');
  await cam.getByRole('button', { name: 'Stop' }).click();
  ok(!cam.errors.length, `live camera: no page errors ${cam.errors.slice(0, 3).join(' | ')}`);

  // ---- a catalogue with "list every item at 0" (a full stock-take)
  const pre = await open();
  await go(pre);
  await pre.locator('.sc-check', { hasText: 'list every item at 0' }).locator('input').check();
  await pre.locator('.drop', { hasText: 'Load a list' }).locator('input[type=file]').setInputFiles(F('catalogue.csv'));
  await pre.waitForFunction(() => document.querySelectorAll('.sc-table tbody tr').length === 3, null, { timeout: 60000 });
  ok(await countIn(pre, A) === 0 && await countIn(pre, B) === 0, 'prefill lists every catalogue item at count 0');
  ok((await rowOf(pre, A).locator('.sc-name').inputValue()) === TRUTH.products[A], 'prefill items carry their names');

  // ---- leaving mid-use (the camera is let go — every-tab checks __superutilsLive)
  const lv = await open();
  await lv.addInitScript(qrCamera, readFileSync(F('one.png')).toString('base64'));
  await go(lv);
  await lv.getByRole('button', { name: 'Start camera' }).click();
  await lv.waitForTimeout(400);
  await lv.goto(base + '#/stopwatch'); await lv.waitForTimeout(400);
  ok(await lv.evaluate(() => (window.__cam ? window.__cam.getTracks().every((t) => t.readyState === 'ended') : true)), 'leaving stops the camera');
  ok(!lv.errors.length, `leaving mid-use: no page errors ${lv.errors.slice(0, 2).join(' | ')}`);

  // ---- WCAG 2.2 A / AA with items listed, both themes
  const ax = await open({ bypassCSP: true });
  for (const scheme of ['light', 'dark']) {
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto('about:blank'); await go(ax);
    await ax.locator('input[aria-label="Type a barcode"]').fill('555');
    await ax.getByRole('button', { name: 'Add', exact: true }).click();
    await rowOf(ax, '555').waitFor();
    if (!(await ax.evaluate(() => !!window.axe))) await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- the phone
  await phoneLayout({ base, page: newPage, devices, ok }, 'stockcount',
    { ready: 'input[aria-label="Type a barcode"]', buttons: ['Start camera', 'Add'] });
};
