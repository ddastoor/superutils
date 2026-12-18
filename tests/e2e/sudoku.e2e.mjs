// Sudoku from a Photo (#/sudoku, PC + phones; potentials #128) end to end: typing a puzzle into the grid and solving it
// (the known classic puzzle → its known solution), conflict highlighting, a hint, Clear; reading the grid from the photo
// fixture (tests/fixtures/snaps/sudoku-a.jpg) → the givens filled by the OCR; leaving mid-read; WCAG 2.2 A / AA both
// themes with a solved grid; the phone. The camera hand-over is in camera.e2e.mjs; the solver + cell-ink are unit-tested.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { phoneLayout } from './_phone.mjs';
const F = (n) => fileURLToPath(new URL(`../fixtures/snaps/${n}`, import.meta.url));
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

const PUZZLE = '53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79';
const SOLUTION = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';

export default async ({ base, page: newPage, ok, devices }) => {
  const open = (o = {}) => newPage({ viewport: { width: 1280, height: 1000 }, ...o });
  const cells = (p) => p.locator('.sv-cell');
  const gridString = (p) => p.$$eval('.sv-cell', (els) => els.map((e) => e.value || '.').join(''));
  const fillPuzzle = async (p) => { const cs = cells(p); for (let i = 0; i < 81; i++) { const ch = PUZZLE[i]; if (ch >= '1' && ch <= '9') await cs.nth(i).fill(ch); } };

  // ---- nothing heavy at open
  const page = await open();
  const asked = []; page.on('request', (r) => asked.push(r.url()));
  await page.goto(base + '#/sudoku');
  await page.locator('.sv-grid').waitFor();
  await page.waitForTimeout(300);
  const early = asked.filter((u) => /\.wasm(\?|$)|\/vendor\/|\/models\//.test(u));
  ok(!early.length, `nothing heavy fetched as the tab opens — the solver/OCR come on use ${early.slice(0, 3).join(' ')}`);

  // ---- type the classic puzzle → Solve → the known solution
  await fillPuzzle(page);
  ok((await gridString(page)) === PUZZLE, 'the 30 givens are typed into the grid');
  await page.getByRole('button', { name: 'Solve' }).click();
  await page.waitForFunction(() => document.querySelector('.sv-grid')?.classList.contains('sv-done'), null, { timeout: 15000 });
  const solved = await gridString(page);
  ok(solved === SOLUTION, `solved to the known answer (got ${solved.slice(0, 12)}…)`);
  const answers = await page.locator('.sv-cell.sv-answer').count();
  ok(answers === 51, `the 51 empty cells are shown as answers (got ${answers})`);
  ok(!page.errors.length, `no page errors ${page.errors.slice(0, 3).join(' | ')}`);

  // ---- back to the puzzle keeps only the givens
  await page.getByRole('button', { name: 'Back to the puzzle' }).click();
  ok((await gridString(page)) === PUZZLE, 'back to the puzzle restores just the givens');

  // ---- a clash is highlighted
  await cells(page).nth(1).fill('5'); // a second 5 in row 0 (cell 0 is 5)
  await page.waitForTimeout(80);
  const bad = await page.locator('.sv-cell.sv-bad').count();
  ok(bad >= 2, `both cells of a row clash are highlighted (got ${bad})`);
  await cells(page).nth(1).fill('');
  await page.waitForTimeout(50);
  ok((await page.locator('.sv-cell.sv-bad').count()) === 0, 'fixing the clash clears the highlight');

  // ---- Clear, then a hint fills the first empty cell with the right digit
  await page.getByRole('button', { name: 'Clear' }).click();
  ok((await gridString(page)) === '.'.repeat(81), 'Clear empties the grid');
  await fillPuzzle(page);
  await page.getByRole('button', { name: 'Hint' }).click();
  await page.waitForTimeout(150);
  const hintVal = await cells(page).nth(2).inputValue(); // first empty cell (row0 col2) = 4
  ok(hintVal === '4', `a hint reveals the first empty cell correctly (4, got ${hintVal})`);
  ok((await page.locator('.sv-cell.sv-hint').count()) === 1, 'the hinted cell is marked');

  // ---- read the grid from the photo
  const ph = await open();
  await ph.goto(base + '#/sudoku'); await ph.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await ph.locator('input[type=file]').first().setInputFiles(F('sudoku-a.jpg'));
  await ph.getByRole('button', { name: 'Read the grid' }).waitFor();
  await ph.getByRole('button', { name: 'Read the grid' }).click();
  await ph.waitForFunction(() => [...document.querySelectorAll('.sv-cell')].filter((e) => e.value).length >= 20, null, { timeout: 180000 });
  await ph.waitForTimeout(200);
  const readStr = await gridString(ph);
  let correct = 0, falsePos = 0;
  for (let i = 0; i < 81; i++) {
    const want = PUZZLE[i], got = readStr[i];
    if (want !== '.' && got === want) correct++;
    if (want === '.' && got !== '.') falsePos++;
  }
  ok(correct >= 27, `the OCR read at least 27 of the 30 givens correctly (got ${correct}/30, ${falsePos} false)`);
  ok(falsePos <= 2, `few false digits in empty cells (${falsePos})`);
  ok(!ph.errors.length, `photo read: no page errors ${ph.errors.slice(0, 3).join(' | ')}`);

  // ---- leaving mid-read
  const lv = await open();
  await lv.goto(base + '#/sudoku'); await lv.locator('input[type=file]').first().waitFor({ state: 'attached' });
  await lv.locator('input[type=file]').first().setInputFiles(F('sudoku-a.jpg'));
  await lv.getByRole('button', { name: 'Read the grid' }).click();
  await lv.waitForTimeout(400);
  await lv.goto(base + '#/stopwatch'); await lv.waitForTimeout(700);
  ok(!lv.errors.length, `leaving mid-read: no page errors ${lv.errors.slice(0, 2).join(' | ')}`);

  // ---- WCAG 2.2 A / AA with a solved grid, both themes
  const ax = await open({ bypassCSP: true });
  for (const scheme of ['light', 'dark']) {
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto('about:blank'); await ax.goto(base + '#/sudoku');
    await ax.locator('.sv-grid').waitFor();
    await fillPuzzle(ax);
    await ax.getByRole('button', { name: 'Solve' }).click();
    await ax.waitForFunction(() => document.querySelector('.sv-grid')?.classList.contains('sv-done'), null, { timeout: 15000 });
    if (!(await ax.evaluate(() => !!window.axe))) await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme, solved grid: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- the phone
  await phoneLayout({ base, page: newPage, devices, ok }, 'sudoku',
    { ready: '.sv-grid', before: async (p) => { await fillPuzzle(p); await p.getByRole('button', { name: 'Solve' }).click(); await p.waitForFunction(() => document.querySelector('.sv-grid')?.classList.contains('sv-done'), null, { timeout: 15000 }); } });
};
