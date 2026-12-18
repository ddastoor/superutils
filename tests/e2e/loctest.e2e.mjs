// Location Test (#/loctest, PC + mobile; potentials #246): a Geolocation diagnostic — the accuracy as it settles, the
// fixes as dots round their centre (a canvas), time to first fix, precise vs approximate, and the speed/heading/height
// as reported. The reckoning (project, summarise, accClass, ringStep, formatters) is unit-tested in loctest.test.mjs.
// Playwright's setGeolocation drives the fixes (it reports lat/lon/accuracy but no doppler speed/heading/altitude, so
// those read "—", which the tab shows honestly).
import { phoneLayout } from './_phone.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation', 'clipboard-read', 'clipboard-write'];

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- desktop (PC + mobile, not mobile-only): the tool works, no "made for phones" note
  const pc = await newPage({ permissions: PERMS, geolocation: { latitude: 12.9, longitude: 77.6, accuracy: 18 } });
  await pc.goto(`${base}#/loctest`);
  await pc.locator('.lt-controls').waitFor();
  ok((await pc.locator('.tool-body .note-warn').count()) === 0 || !/made for phones/.test((await pc.locator('.tool-body .note-warn').first().textContent().catch(() => '')) || ''), 'desktop: not a mobile-only "made for phones" note');
  ok(await pc.getByRole('button', { name: 'Start', exact: true }).isVisible(), 'desktop has a Start button');

  const val = (k) => pc.locator('.lt-kv', { hasText: k }).locator('.lt-v').textContent();

  // ---- Start → a fix arrives → accuracy + class + coordinates + fixes count
  await pc.getByRole('button', { name: 'Start', exact: true }).click();
  await pc.locator('.lt-big').filter({ hasText: /± \d/ }).waitFor({ timeout: 6000 });
  ok(/± 18 m/.test(await pc.locator('.lt-big').textContent()), `shows the current accuracy (${await pc.locator('.lt-big').textContent()})`);
  ok(/good|precise/i.test(await pc.locator('.lt-class').textContent()), `classes an 18 m fix as good/precise (${await pc.locator('.lt-class').textContent()})`);
  ok(/12\.900000, 77\.600000/.test(await val('Coordinates')), `shows the coordinates (${await val('Coordinates')})`);
  ok(/^\d+$/.test((await val('Fixes')).trim()), `counts the fixes (${await val('Fixes')})`);
  ok(/\bms\b|\bs\b/.test(await val('Time to first fix')), `shows a time to first fix (${await val('Time to first fix')})`);
  ok((await val('Speed')) === '—' && (await val('Heading')) === '—', 'speed and heading read "—" (Playwright reports none) — honest');
  // the scatter canvas is drawn with a scale legend
  ok(/Each ring is/.test(await pc.locator('.lt-scale').textContent()), 'the scatter shows a scale legend');
  ok(await pc.locator('.lt-canvas').evaluate((c) => c.width > 0 && c.height > 0), 'the canvas has pixels');

  // ---- accuracy settles: best accuracy tracks the smallest fix seen
  for (const a of [12, 8, 25]) { await pc.context().setGeolocation({ latitude: 12.9, longitude: 77.6, accuracy: a }); await pc.waitForTimeout(120); }
  ok(/± 8 m/.test(await val('Best accuracy')), `best accuracy keeps the smallest seen (${await val('Best accuracy')})`);
  ok(/± 25 m/.test(await pc.locator('.lt-big').textContent()), `the big number is the latest fix (${await pc.locator('.lt-big').textContent()})`);

  // ---- the point jumps around: feed a scattered fix → spread > 0
  await pc.context().setGeolocation({ latitude: 12.9003, longitude: 77.6, accuracy: 25 }); await pc.waitForTimeout(120);
  const spread = await val('Jumps around by');
  ok(/\d/.test(spread) && spread !== '0.0 m', `spread grows as the point jumps (${spread})`);

  // ---- Copy location → the clipboard has the coordinates
  await pc.getByRole('button', { name: 'Copy location', exact: true }).click();
  await pc.waitForTimeout(100);
  const clip = await pc.evaluate(() => navigator.clipboard.readText());
  ok(/12\.900\d*, 77\.6/.test(clip), `Copy location writes the coordinates (${clip})`);

  // ---- Start over resets the run (fixes back to a single new reading)
  await pc.getByRole('button', { name: 'Start over', exact: true }).click();
  await pc.waitForTimeout(150);
  ok(parseInt((await val('Fixes')).trim() || '0', 10) <= 3, `Start over restarts the run (${await val('Fixes')} fixes)`);
  ok(!pc.errors.length, `no page errors ${pc.errors.join(' | ')}`);

  // ---- the precise-location hint when the fix is only approximate
  const rough = await newPage({ permissions: ['geolocation'], geolocation: { latitude: 19, longitude: 73, accuracy: 1500 } });
  await rough.goto(`${base}#/loctest`);
  await rough.getByRole('button', { name: 'Start', exact: true }).click();
  await rough.locator('.lt-big').filter({ hasText: /km/ }).waitFor({ timeout: 6000 });
  ok(/approximate only/i.test(await rough.locator('.lt-class').textContent()), `a 1.5 km fix reads "approximate only" (${await rough.locator('.lt-class').textContent()})`);
  await rough.locator('.lt-hint .note-warn').waitFor({ timeout: 3000 });
  ok(/precise location/i.test(await rough.locator('.lt-hint').textContent()), 'the precise-location hint is shown for a rough fix');

  // ---- no Geolocation at all: the "sorry … doesn't support location" note
  const none = await newPage();
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/loctest`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ---- WCAG 2.2 A / AA, both themes (a run under way)
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ permissions: ['geolocation'], geolocation: { latitude: 12.9, longitude: 77.6, accuracy: 18 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/loctest`);
    await ax.getByRole('button', { name: 'Start', exact: true }).click();
    await ax.locator('.lt-big').filter({ hasText: /± \d/ }).waitFor({ timeout: 6000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout (it is PC + mobile)
  await phoneLayout({ base, page: newPage, devices, ok }, 'loctest', { ready: '.lt-controls', buttons: ['Start'] });
};
