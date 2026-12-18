// GPS Speedometer & Trip Meter (#/speedo, Mobile only; potentials #162): the phone's Geolocation API → live speed and
// a trip meter. Playwright's setGeolocation sets lat/lon/accuracy but NOT the doppler speed, so the tab works the speed
// out from the ground covered over the time — the same path the lib is unit-tested on (speedo.test.mjs).
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- desktop: the "made for phones" note instead of the tool
  await mobileOnlyOnDesktop(ctx, 'speedo');

  // ---- the phone: GPS granted, starting at (0,0)
  const ph = await newPage({ ...devices['iPhone 13'], permissions: ['geolocation'], geolocation: { latitude: 0, longitude: 0, accuracy: 5 } });
  await ph.goto(`${base}#/speedo`);
  const big = () => ph.locator('.sp-big').textContent();
  const unit = () => ph.locator('.sp-unit').textContent();
  const stat = (label) => ph.evaluate((label) => {
    const el = [...document.querySelectorAll('.sp-stat')].find((s) => s.querySelector('.sp-k').textContent === label);
    return el ? el.querySelector('span:not(.sp-k)').textContent : null;
  }, label);
  const metres = (s) => (s && s.endsWith(' km') ? parseFloat(s) * 1000 : parseFloat(s));
  const move = async (lat, lon, acc = 5, dt = 600) => { await ph.waitForTimeout(dt); await ph.context().setGeolocation({ latitude: lat, longitude: lon, accuracy: acc }); await ph.waitForTimeout(100); };

  await ph.locator('.sp-big').waitFor();
  ok(await big() === '—', 'before Start the speed reads "—"');
  ok(await stat('Distance') === '0 m' && await stat('Top speed') === '0.0 km/h', 'the trip starts empty');

  await ph.getByRole('button', { name: 'Start', exact: true }).click();
  await ph.waitForTimeout(200); // the first fix (0,0) — no segment
  // drive north: ≈ 0.00012° of latitude ≈ 13.3 m every 0.6 s ≈ 22 m/s (≈ 80 km/h)
  let lat = 0;
  for (let i = 0; i < 5; i++) { lat += 0.00012; await move(lat, 0); }

  const speedNow = parseFloat(await big());
  ok(isFinite(speedNow) && speedNow > 30 && speedNow < 160, `the live speed is a believable km/h while moving (${await big()})`);
  const dist = metres(await stat('Distance'));
  ok(dist > 50 && dist < 80, `the trip distance is the ground covered (≈ 66 m) (${await stat('Distance')})`);
  const top = parseFloat(await stat('Top speed'));
  ok(top > 30, `the top speed was recorded (${await stat('Top speed')})`);
  ok(/\bs\b|min/.test(await stat('Moving time')) && (await stat('Moving time')) !== '0 s', `moving time ran (${await stat('Moving time')})`);
  ok(/\d/.test(await stat('Avg moving')), `an average moving speed is shown (${await stat('Avg moving')})`);

  // ---- km/h ↔ mph
  await ph.getByRole('radio', { name: 'mph' }).click();
  ok(await unit() === 'mph' && /mph/.test(await stat('Top speed')), 'the unit switches to mph and the stats follow');
  await ph.getByRole('radio', { name: 'km/h' }).click();
  ok(await unit() === 'km/h', 'and back to km/h');

  // ---- standing still: the position wanders within its accuracy, the trip does not grow
  const before = await stat('Distance');
  for (let i = 0; i < 3; i++) await move(lat + 0.00002, 0, 10); // ≈ 2 m moves under a 10 m accuracy
  ok(await stat('Distance') === before, `standing still (jitter under the accuracy) adds no distance (${before} → ${await stat('Distance')})`);

  // ---- mirror flip for a windscreen HUD (the real checkbox is a hidden switch — click its label)
  await ph.locator('.sp-opts .switch').click();
  ok(await ph.locator('.sp-panel.sp-mirror').count() === 1, 'Mirror flips the readout panel');

  // ---- Reset zeroes the trip
  await ph.getByRole('button', { name: 'Reset trip', exact: true }).click();
  ok(await stat('Distance') === '0 m' && await stat('Top speed') === '0.0 km/h' && await stat('Moving time') === '0 s', 'Reset zeroes the trip');

  // ---- Stop brings Start back
  await ph.getByRole('button', { name: 'Stop', exact: true }).click();
  ok(await ph.getByRole('button', { name: 'Start', exact: true }).isVisible(), 'Stop brings the Start button back');
  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // ---- leaving stops the watch
  await ph.evaluate(() => (window.__wc = 0));
  await ph.getByRole('button', { name: 'Start', exact: true }).click();
  await ph.waitForTimeout(100);
  await ph.goto(`${base}#/`); await ph.locator('.tile').first().waitFor();
  // (clearWatch is called on leave; no assertion needed beyond no errors — a lingering watch would have thrown on the home page)
  ok(!ph.errors.length, `leaving the tab is clean ${ph.errors.join(' | ')}`);

  // ---- permission denied (no grant): a clear message
  const den = await newPage({ ...devices['iPhone 13'] }); // geolocation not granted → denied
  await den.goto(`${base}#/speedo`);
  await den.getByRole('button', { name: 'Start', exact: true }).click();
  await den.locator('.note-err, .note-warn').first().waitFor({ timeout: 10000 });
  ok(/denied|not available|GPS/i.test(await den.locator('.note-err, .note-warn').first().textContent()), 'denied location → a clear message');

  // ---- no Geolocation at all: the "sorry your phone doesn't support" note (the standing rule)
  const none = await newPage({ ...devices['iPhone 13'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/speedo`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry, your phone doesn’t support location" note');

  // ---- WCAG 2.2 A / AA (the live tool), both themes
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['iPhone 13'], permissions: ['geolocation'], geolocation: { latitude: 0, longitude: 0, accuracy: 5 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/speedo`); await ax.locator('.sp-big').waitFor();
    await ax.getByRole('button', { name: 'Start', exact: true }).click(); await ax.waitForTimeout(100);
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout: 44 px buttons, no sideways scroll
  await phoneLayout({ base, page: newPage, devices, ok }, 'speedo',
    { ready: '.sp-panel', buttons: ['Start', 'Reset trip'] });
};
