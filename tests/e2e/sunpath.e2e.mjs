// Sun Path AR (#/sunpath, Mobile only; potentials #166): the sun's path drawn over the live back-camera view, from the
// phone's GPS, orientation and mathcore's m_sun_pos. The projection geometry is unit-tested from first principles in
// sunpath.test.mjs; here we check the facts panel, that the camera + a dispatched orientation reading drive the overlay
// (via the canvas's data-ar hook), and the graceful fallbacks. The harness runs with a fake camera device.
import { readFileSync } from 'node:fs';
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation'];
const MPERMS = ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer'];
const DELHI = { latitude: 28.6139, longitude: 77.2090, accuracy: 8 };

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'sunpath');

  // ---- the phone, GPS granted, at Delhi — the facts panel
  const ph = await newPage({ ...devices['Pixel 7'], permissions: MPERMS, geolocation: DELHI });
  await ph.goto(`${base}#/sunpath`);
  await ph.locator('.sa-row', { hasText: 'Sunrise' }).waitFor({ timeout: 6000 });
  ok(await ph.locator('.sa-row', { hasText: 'Sunrise' }).count() === 1 && await ph.locator('.sa-row', { hasText: 'Sunset' }).count() === 1, 'today\'s sunrise and sunset are shown');
  ok(await ph.getByText('Highest', { exact: true }).count() === 1, 'the sun\'s high point is shown');
  ok(/in the [NESW]/.test(await ph.locator('.sa-row', { hasText: 'Sunrise' }).textContent()), 'sunrise names its compass bearing');
  ok(await ph.locator('.sa-row', { hasText: 'Morning' }).count() === 1 && await ph.locator('.sa-row', { hasText: 'Evening' }).count() === 1, 'the golden/blue hours are shown (morning and evening)');
  ok(await ph.locator('.sa-row', { hasText: 'June (longest)' }).count() === 1 && await ph.locator('.sa-row', { hasText: 'December (shortest)' }).count() === 1, 'the two solstices are shown');

  // 12/24-hour toggle
  await ph.getByRole('button', { name: '24-hour clock' }).click();
  ok(/\d{1,2}:\d\d/.test(await ph.locator('.sa-row', { hasText: 'Sunrise' }).first().textContent()), 'the 24-hour clock is applied');

  // ---- the AR overlay: the camera + a dispatched orientation reading drive the projection (the data-ar hook)
  const evName = await ph.evaluate(() => ('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'));
  await ph.getByRole('button', { name: /show the sky in ar/i }).click();
  await ph.locator('.sa-canvas').waitFor({ timeout: 6000 });
  ok(await ph.locator('.sa-video').isVisible() && await ph.locator('.sa-canvas').isVisible(), 'the camera view and overlay are shown');

  const feed = async (a, b, g) => { await ph.evaluate(({ n, a, b, g }) => dispatchEvent(Object.assign(new Event(n), { absolute: true, alpha: a, beta: b, gamma: g })), { n: evName, a, b, g }); await ph.waitForTimeout(120); };
  const arData = async () => JSON.parse(await ph.locator('.sa-canvas').getAttribute('data-ar'));

  // the back camera held vertical, facing north (alpha 0, beta 90): N is dead ahead, E to the right, W to the left, S behind
  await feed(0, 90, 0);
  let d = await arData();
  ok(d.cardinals.N.infront && Math.abs(d.cardinals.N.x) < 0.05, `facing north: N is centred (${d.cardinals.N.x})`);
  ok(d.cardinals.E.x > 0 && d.cardinals.W.x < 0, 'facing north: east is to the right, west to the left');
  ok(!d.cardinals.S.infront, 'facing north: south is behind the camera');
  ok(typeof d.sun.el === 'number' && isFinite(d.sun.el), 'the current sun position is projected (its elevation is a number)');

  // turn to face east (alpha 270, beta 90): E dead ahead, N to the left
  await feed(270, 90, 0);
  d = await arData();
  ok(d.cardinals.E.infront && Math.abs(d.cardinals.E.x) < 0.05, `facing east: E is centred (${d.cardinals.E.x})`);
  ok(d.cardinals.N.x < 0, 'facing east: north is to the left');
  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // hide the AR view again
  await ph.getByRole('button', { name: /hide the ar view/i }).click();
  ok(await ph.locator('.sa-canvas').isHidden(), 'the AR view hides again');

  // ---- southern hemisphere: the facts still render (highest due north there)
  const south = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: -33.87, longitude: 151.21, accuracy: 8 } });
  await south.goto(`${base}#/sunpath`);
  await south.getByText('Highest', { exact: true }).waitFor({ timeout: 6000 });
  const sHigh = south.locator('.sa-row').filter({ has: south.getByText('Highest', { exact: true }) });
  ok(/due north/i.test(await sHigh.textContent()), 'in the southern hemisphere the midday sun is due north');

  // ---- no camera: the facts still work, with a note
  const nocam = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: DELHI });
  await nocam.addInitScript(() => { try { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('x'), { name: 'NotFoundError' })); } catch { /* ignore */ } });
  await nocam.goto(`${base}#/sunpath`);
  await nocam.locator('.sa-row', { hasText: 'Sunrise' }).waitFor({ timeout: 6000 });
  await nocam.getByRole('button', { name: /show the sky in ar/i }).click();
  await nocam.locator('.sa-arnote', { hasText: /camera/i }).waitFor({ timeout: 6000 });
  ok(/no camera|still work/i.test(await nocam.locator('.sa-arnote').textContent()), 'no camera → a note, the facts still work');

  // ---- no Geolocation at all: the "sorry … doesn't support" note
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/sunpath`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ---- WCAG 2.2 A / AA, both themes (facts panel)
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: DELHI, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/sunpath`); await ax.locator('.sa-row', { hasText: 'Sunrise' }).waitFor({ timeout: 6000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'sunpath', { ready: '.sa-findrow', buttons: ['Use my location'] });
};
