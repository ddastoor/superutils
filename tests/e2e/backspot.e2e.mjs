// Back to My Spot (#/backspot, Mobile only; potentials #163): mark a spot from the GPS, then an arrow (the compass) and
// the distance (geo.wasm's g_inverse) lead back; a kept link restores the spot. The arrow angle, the link encoding and
// the distance wording are unit-tested in backspot.test.mjs. Playwright's setGeolocation drives the fixes; dispatched
// deviceorientationabsolute events drive the compass (as the Compass suite does).
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer', 'clipboard-read', 'clipboard-write'];

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'backspot');

  // ---- the phone (Android: orientation fires without a permission prompt), GPS granted, starting at (0,0)
  const ph = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: 0, longitude: 0, accuracy: 5 } });
  await ph.addInitScript(() => { try { Object.defineProperty(navigator, 'share', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await ph.goto(`${base}#/backspot`);
  const evName = await ph.evaluate(() => ('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'));
  const orient = (alpha) => ph.evaluate(([n, a]) => dispatchEvent(Object.assign(new Event(n), { absolute: true, alpha: a, beta: 0, gamma: 0 })), [evName, alpha]);
  const arrow = () => ph.locator('.bk-arrow');
  const arrowDeg = () => ph.locator('.bk-arrow').evaluate((d) => { const m = /rotate\(([-\d.e]+)deg\)/.exec(d.style.transform); return m ? ((+m[1] % 360) + 360) % 360 : null; });
  const arrowVisible = () => ph.locator('.bk-arrow').evaluate((d) => getComputedStyle(d).visibility === 'visible');
  const dist = () => ph.locator('.bk-dist').textContent();
  const dir = () => ph.locator('.bk-dir').textContent();

  await ph.locator('.bk-controls').waitFor();
  ok(await ph.getByRole('button', { name: 'Mark this spot', exact: true }).isVisible(), 'starts with "Mark this spot"');
  ok(!(await ph.locator('.bk-guide').evaluate((e) => getComputedStyle(e).display !== 'none')), 'the guide panel is hidden before a spot');

  // ---- mark the spot (several fixes at ~(0,0) → averaged; finishes early on ≥4 good fixes)
  await ph.getByRole('button', { name: 'Mark this spot', exact: true }).click();
  for (let i = 1; i <= 5; i++) { await ph.context().setGeolocation({ latitude: 0, longitude: i * 1e-7, accuracy: 5 }); await ph.waitForTimeout(90); }
  await ph.getByRole('button', { name: 'Copy link to this spot', exact: true }).waitFor({ state: 'visible', timeout: 6000 });
  ok(/Spot marked/.test(await ph.locator('.note-ok').first().textContent()) && /± 5 m/.test(await ph.locator('.note-ok').first().textContent()), 'the spot is marked with its accuracy');
  ok(!(await ph.getByRole('button', { name: 'Mark this spot', exact: true }).isVisible()) &&
     await ph.getByRole('button', { name: 'Copy link to this spot', exact: true }).isVisible(), 'after marking: Mark hidden, Copy link shown');

  // ---- walk 111 m north of the spot → ~111 m away, the spot due south
  await ph.context().setGeolocation({ latitude: 0.001, longitude: 0, accuracy: 5 });
  await ph.waitForTimeout(150);
  const m = parseFloat(await dist());
  ok(isFinite(m) && m > 95 && m < 125, `the distance back is shown (≈ 111 m) (${await dist()})`);
  ok(/\bS\b/.test(await dir()), `the direction to the spot is south (${await dir()})`);

  // ---- the compass: facing east (heading 270? no — alpha 90 → heading 270) the arrow turns; facing south it points up
  await orient(90); await ph.waitForTimeout(60); // heading = (360−90) = 270
  ok(await arrowVisible(), 'with a compass reading the arrow shows');
  const a1 = await arrowDeg(); // arrowAngle(180, 270) = (180−270+360) = 270
  ok(a1 != null && Math.abs(((a1 - 270 + 540) % 360) - 180) < 3, `the arrow points to the spot relative to the heading (${a1}° ≈ 270°)`);
  await orient(180); await ph.waitForTimeout(60); // heading = 180 (south) → arrowAngle(180,180) = 0 → points up
  const a2 = await arrowDeg();
  ok(a2 != null && (a2 < 3 || a2 > 357), `turning to face the spot points the arrow up (${a2}° ≈ 0°)`);

  // ---- arrive: within the "here" radius
  await ph.context().setGeolocation({ latitude: 0, longitude: 0, accuracy: 5 });
  await ph.waitForTimeout(150);
  ok(/here/i.test(await dist()), `at the spot it says "You're here" (${await dist()})`);
  ok(!(await arrowVisible()), 'the arrow is hidden at the spot');

  // ---- copy the kept link (share stubbed out → the clipboard)
  await ph.getByRole('button', { name: 'Copy link to this spot', exact: true }).click();
  await ph.waitForTimeout(100);
  const link = await ph.evaluate(() => navigator.clipboard.readText());
  ok(/#\/backspot\?at=0\.000000,0\.000000/.test(link), `Copy link gives a #/backspot?at=… link (${link})`);
  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // ---- clear the spot
  await ph.getByRole('button', { name: 'Clear the spot', exact: true }).click();
  ok(await ph.getByRole('button', { name: 'Mark this spot', exact: true }).isVisible(), 'Clear brings "Mark this spot" back');

  // ---- leaving stops the watch (no errors on the home page)
  await ph.goto(`${base}#/`); await ph.locator('.tile').first().waitFor();
  ok(!ph.errors.length, `leaving is clean ${ph.errors.join(' | ')}`);

  // ---- a kept link restores the spot and offers "Guide me back"
  const kept = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: 12.5, longitude: 77.5, accuracy: 8 } });
  await kept.goto(`${base}#/backspot?at=12.500000,77.500000&n=Car%20park`);
  await kept.locator('.bk-controls').waitFor();
  ok(await kept.getByRole('button', { name: 'Guide me back', exact: true }).isVisible() &&
     !(await kept.getByRole('button', { name: 'Mark this spot', exact: true }).isVisible()), 'a kept link restores the spot: "Guide me back" shown, not "Mark"');
  ok(/Car park/.test(await kept.locator('.bk-spotinfo').textContent()), 'the spot name from the link is shown');
  await kept.getByRole('button', { name: 'Guide me back', exact: true }).click();
  await kept.context().setGeolocation({ latitude: 12.6, longitude: 77.5, accuracy: 8 });
  await kept.waitForTimeout(200);
  ok(parseFloat(await kept.locator('.bk-dist').textContent()) > 1, 'guiding from the kept link shows a distance');
  ok(!kept.errors.length, `kept-link page clean ${kept.errors.join(' | ')}`);

  // ---- no Geolocation at all: the "sorry your phone doesn't support" note
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/backspot`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ---- WCAG 2.2 A / AA, both themes (a spot restored + guiding)
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: 0, longitude: 0, accuracy: 5 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/backspot?at=0.001,0`); await ax.locator('.bk-controls').waitFor();
    await ax.getByRole('button', { name: 'Guide me back', exact: true }).click(); await ax.waitForTimeout(120);
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'backspot',
    { ready: '.bk-controls', buttons: ['Mark this spot'] });
};
