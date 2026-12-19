// Train Stop Alarm (#/trainalarm, Mobile only; potentials #159): set a stop (here by coordinates, so no towns are
// fetched), then the GPS (Playwright's setGeolocation) watches you travel; within the chosen radius it rings — the
// alarm banner appears. The arrival test, the ETA and the trend are unit-tested in trainalarm.test.mjs; the distance and
// the bearing are geo.wasm's. Dispatched deviceorientationabsolute events drive the compass arrow (as the Compass suite).
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer', 'clipboard-read', 'clipboard-write'];

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'trainalarm');

  // ---- the phone: start at (0,0); the stop is ~3.3 km due north at (0.03, 0)
  const ph = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: 0, longitude: 0, accuracy: 8 } });
  await ph.addInitScript(() => { try { Object.defineProperty(navigator, 'share', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await ph.goto(`${base}#/trainalarm`);
  const evName = await ph.evaluate(() => ('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'));
  const orient = (alpha) => ph.evaluate(([n, a]) => dispatchEvent(Object.assign(new Event(n), { absolute: true, alpha: a, beta: 0, gamma: 0 })), [evName, alpha]);
  const arrowDeg = () => ph.locator('.ta-arrow').evaluate((d) => { const m = /rotate\(([-\d.e]+)deg\)/.exec(d.style.transform); return m ? ((+m[1] % 360) + 360) % 360 : null; });
  const arrowVisible = () => ph.locator('.ta-arrow').evaluate((d) => getComputedStyle(d).visibility === 'visible');
  const dist = () => ph.locator('.ta-dist').textContent();

  await ph.locator('.ta-setup').waitFor();
  ok(await ph.getByRole('button', { name: 'Set the stop', exact: true }).isVisible(), 'starts with the "Set the stop" form');
  ok(!(await ph.locator('.ta-panel').evaluate((e) => getComputedStyle(e).display !== 'none')), 'the live panel is hidden before a stop is set');

  // ---- set the stop by coordinates
  await ph.locator('.ta-dest').fill('0.03, 0');
  await ph.getByRole('button', { name: 'Set the stop', exact: true }).click();
  await ph.locator('.ta-stopinfo').waitFor({ state: 'visible' });
  ok(/Stop:/.test(await ph.locator('.ta-stopinfo').textContent()), 'the stop is set and shown');
  ok(await ph.getByRole('button', { name: 'Start', exact: true }).isVisible(), 'after setting the stop, Start is shown');

  // ---- start watching
  await ph.getByRole('button', { name: 'Start', exact: true }).click();
  await ph.waitForTimeout(200);
  ok(/3\.\d km/.test(await dist()), `approaching: the distance to the stop is shown (≈ 3.3 km) (${await dist()})`);
  ok(/approach|nearly|away|steady|closer|to your/i.test(await ph.locator('.ta-dir').textContent()), 'the direction/trend line shows');
  ok(await ph.getByRole('button', { name: 'Stop', exact: true }).isVisible() && !(await ph.getByRole('button', { name: 'Start', exact: true }).isVisible()), 'while running: Stop shown, Start hidden');

  // ---- the compass: facing north the arrow points up (stop due north); facing east it turns
  await orient(0); await ph.waitForTimeout(80);
  ok(await arrowVisible(), 'with a compass reading the arrow shows');
  const aUp = await arrowDeg(); // arrowAngle(0, ~0) ≈ 0 → up
  ok(aUp != null && (aUp < 5 || aUp > 355), `facing the stop (north) points the arrow up (${aUp}° ≈ 0°)`);
  await orient(90); await ph.waitForTimeout(80); // heading 270 → arrowAngle(0,270) = 90
  const aRight = await arrowDeg();
  ok(aRight != null && Math.abs(aRight - 90) < 6, `turning away turns the arrow (${aRight}° ≈ 90°)`);
  ok(/turn until the arrow points up/.test(await ph.locator('.ta-dir').textContent()), 'with the compass, the words say to turn until the arrow points up');

  // ---- travel to ~56 m from the stop → within the 1 km radius → the alarm
  ok(await ph.locator('.ta-alarm').evaluate((e) => e.hidden), 'the alarm banner is hidden while approaching');
  await ph.context().setGeolocation({ latitude: 0.0295, longitude: 0, accuracy: 8 });
  await ph.locator('.ta-alarm').waitFor({ state: 'visible', timeout: 4000 });
  ok(/your stop is near/i.test(await ph.locator('.ta-alarm-big').textContent()), 'arriving within the radius rings: the alarm banner shows');
  ok(/nearly there/i.test(await ph.locator('.ta-eta').textContent()), 'the ETA line says you are nearly there');
  const mNear = parseFloat(await dist());
  ok(isFinite(mNear) && mNear < 200, `the distance at the stop is small (${await dist()})`);

  // ---- stop the alarm
  await ph.getByRole('button', { name: 'Stop the alarm', exact: true }).click();
  ok(await ph.locator('.ta-alarm').evaluate((e) => e.hidden), 'Stop the alarm hides the banner');

  // ---- copy the kept link (share stubbed → the clipboard)
  await ph.getByRole('button', { name: 'Copy link to this stop', exact: true }).click();
  await ph.waitForTimeout(100);
  const link = await ph.evaluate(() => navigator.clipboard.readText());
  ok(/#\/trainalarm\?at=0\.030000,0\.000000/.test(link), `Copy link gives a #/trainalarm?at=… link (${link})`);

  // ---- stop, then change the stop → back to the form ("Change the stop" is hidden while running, by design)
  await ph.getByRole('button', { name: 'Stop', exact: true }).click();
  await ph.getByRole('button', { name: 'Change the stop', exact: true }).click();
  ok(await ph.getByRole('button', { name: 'Set the stop', exact: true }).isVisible(), 'Change the stop brings the form back');
  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // ---- leaving stops the watch
  await ph.goto(`${base}#/`); await ph.locator('.tile').first().waitFor();
  ok(!ph.errors.length, `leaving is clean ${ph.errors.join(' | ')}`);

  // ---- a kept link restores the stop and offers Start
  const kept = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: 12.9, longitude: 77.5, accuracy: 8 } });
  await kept.goto(`${base}#/trainalarm?at=12.971600,77.594600&n=Majestic`);
  await kept.locator('.ta-stopinfo').waitFor({ state: 'visible' });
  ok(/Majestic/.test(await kept.locator('.ta-stopinfo').textContent()), 'a kept link restores the stop by its name');
  ok(await kept.getByRole('button', { name: 'Start', exact: true }).isVisible() && !(await kept.getByRole('button', { name: 'Set the stop', exact: true }).isVisible()), 'a kept link shows Start, not the form');
  ok(!kept.errors.length, `kept-link page clean ${kept.errors.join(' | ')}`);

  // ---- no Geolocation at all: the "sorry your phone doesn't support" note
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/trainalarm`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ---- WCAG 2.2 A / AA, both themes (a stop set + running + the alarm showing)
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: 0, longitude: 0, accuracy: 8 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/trainalarm?at=0.0003,0`);
    await ax.locator('.ta-stopinfo').waitFor({ state: 'visible' });
    await ax.getByRole('button', { name: 'Start', exact: true }).click();
    await ax.waitForTimeout(250); // within ~33 m of the stop → the alarm shows
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'trainalarm',
    { ready: '.ta-setup', buttons: ['Set the stop'] });
};
