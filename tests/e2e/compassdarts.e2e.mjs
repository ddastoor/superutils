// Compass Darts (#/compassdarts, Mobile only; potentials #240): a game — aim at a place and tap Drop; the dart lands at
// your heading and the game scores how far off the true bearing (geo.wasm) you were. The angular error, scoring and the
// target data are unit-tested in compassdarts.test.mjs. Here the aim is driven by tapping the dial at a known bearing
// (deterministic geometry); the tab's shown error/points are cross-checked against the lib's formulas.
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
// the lib's formulas, inlined for the cross-check
const angErr = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const score = (e) => Math.max(0, Math.round(100 - Math.abs(e) * (100 / 90)));

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'compassdarts');

  const ph = await newPage({ ...devices['Pixel 7'] });
  await ph.goto(`${base}#/compassdarts`);
  await ph.locator('.cd-controls').waitFor();
  ok(/Compass Darts/.test(await ph.locator('.cd-prompt').textContent()), 'the setup screen shows the title');

  // tap the dial at a known bearing (0 = up = N, clockwise)
  const aimAt = async (deg) => {
    const box = await ph.locator('.cd-dial').boundingBox();
    const a = (deg - 90) * Math.PI / 180, rr = box.width * 0.3;
    await ph.locator('.cd-dial').click({ position: { x: box.width / 2 + Math.cos(a) * rr, y: box.height / 2 + Math.sin(a) * rr } });
  };

  // ---- a round of cities
  await ph.getByLabel('Round of').selectOption('city');
  await ph.getByRole('button', { name: 'Start the round', exact: true }).click();
  await ph.getByRole('button', { name: 'Drop the dart', exact: true }).waitFor();
  ok(/Point to .+!/.test(await ph.locator('.cd-prompt').textContent()), 'the first target is shown ("Point to …!")');

  let expectedTotal = 0;
  for (let i = 0; i < 5; i++) {
    ok(/Target \d+ of 5/.test(await ph.locator('.cd-score').textContent()), `target ${i + 1}: the score line counts the round`);
    await aimAt((i * 53 + 20) % 360); // a different aim each time
    await ph.getByRole('button', { name: 'Drop the dart', exact: true }).click();
    await ph.locator('.cd-feedback').waitFor();
    const aimed = +(/You aimed (\d+)°/.exec(await ph.locator('.cd-feedback').textContent())?.[1]);
    const truth = +(/is at (\d+)°/.exec(await ph.locator('.cd-feedback').textContent())?.[1]);
    const off = +(/Off by (\d+)°/.exec(await ph.locator('.cd-feedback').textContent())?.[1]);
    const pts = +(/\+(\d+)/.exec(await ph.locator('.cd-rating').textContent())?.[1]);
    ok(isFinite(aimed) && isFinite(truth) && isFinite(off), `feedback shows the aim, the true bearing and the error (${aimed}°, ${truth}°, off ${off}°)`);
    ok(Math.abs(off - angErr(aimed, truth)) <= 2, `the shown error matches angularError (${off} vs ${angErr(aimed, truth)})`);
    ok(Math.abs(pts - score(off)) <= 1, `the points match the score for ${off}° off (+${pts}, score≈${score(off)})`);
    ok(/km away/.test(await ph.locator('.cd-feedback').textContent()), 'the distance to the place is shown');
    expectedTotal += pts;
    await ph.getByRole('button', { name: i < 4 ? 'Next place' : 'See your score', exact: true }).click();
    if (i < 4) await ph.getByRole('button', { name: 'Drop the dart', exact: true }).waitFor();
  }

  // ---- round over: the total is the sum of the points
  await ph.getByRole('button', { name: 'Play again', exact: true }).waitFor();
  const over = await ph.locator('.cd-prompt').textContent();
  ok(new RegExp(`Round over — ${expectedTotal} of 500`).test(over), `the round total is the sum of the points (${over}, expected ${expectedTotal})`);
  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // ---- Play again starts a fresh round
  await ph.getByRole('button', { name: 'Play again', exact: true }).click();
  await ph.getByRole('button', { name: 'Drop the dart', exact: true }).waitFor();
  ok(/Target 1 of 5/.test(await ph.locator('.cd-score').textContent()) && /Score 0/.test(await ph.locator('.cd-score').textContent()), 'Play again resets to target 1, score 0');

  // ---- the compass path: an orientation reading lets you aim by turning
  const cp = await newPage({ ...devices['Pixel 7'], permissions: ['accelerometer', 'gyroscope', 'magnetometer'] });
  await cp.goto(`${base}#/compassdarts`);
  await cp.locator('.cd-controls').waitFor();
  await cp.getByRole('button', { name: 'Start the round', exact: true }).click();
  await cp.getByRole('button', { name: 'Drop the dart', exact: true }).waitFor();
  const evName = await cp.evaluate(() => ('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'));
  await cp.evaluate((n) => dispatchEvent(Object.assign(new Event(n), { absolute: true, alpha: 123, beta: 0, gamma: 0 })), evName);
  await cp.waitForTimeout(80);
  ok(/Turn to aim/.test(await cp.locator('.cd-sub').textContent()), 'with a compass reading the hint says to turn to aim');
  await cp.getByRole('button', { name: 'Drop the dart', exact: true }).click();
  await cp.locator('.cd-feedback').waitFor();
  ok(/You aimed \d+°/.test(await cp.locator('.cd-feedback').textContent()), 'dropping with the compass heading scores a result');

  // ---- WCAG 2.2 A / AA, both themes (mid-aim)
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/compassdarts`); await ax.locator('.cd-controls').waitFor();
    await ax.getByRole('button', { name: 'Start the round', exact: true }).click();
    await ax.getByRole('button', { name: 'Drop the dart', exact: true }).waitFor();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'compassdarts', { ready: '.cd-controls', buttons: ['Start the round'] });
};
