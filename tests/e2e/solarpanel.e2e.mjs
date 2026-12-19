// Solar Panel Helper (#/solarpanel, Mobile only; potentials #165): the best tilt and direction for a fixed solar panel
// where you are (from mathcore's m_sun_pos over the year), a live check when the phone is laid on a panel (orientation),
// and the sun's path today. The sun maths are unit-tested against astral in solar.test.mjs and the panel geometry in
// solarpanel.test.mjs; here we drive the GPS and a dispatched orientation reading and check the tool wires lib → DOM.
import { readFileSync } from 'node:fs';
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation'];
const MPERMS = ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer']; // Playwright gates orientation behind these
const DELHI = { latitude: 28.6139, longitude: 77.2090, accuracy: 8 };

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'solarpanel');

  // ---- the phone, GPS granted, at Delhi (lat ≈ 28.6° N → face south, tilt ≈ latitude)
  const ph = await newPage({ ...devices['Pixel 7'], permissions: MPERMS, geolocation: DELHI });
  await ph.goto(`${base}#/solarpanel`);
  await ph.locator('.sp-ba-num').waitFor({ timeout: 6000 });

  const baNum = await ph.locator('.sp-ba-num').textContent();
  const tm = /Tilt\s+(\d+)°/.exec(baNum);
  const target = tm ? parseInt(tm[1], 10) : NaN;
  ok(target >= 15 && target <= 35, `Delhi best tilt is near the latitude (${baNum})`);
  ok(/facing south/i.test(baNum), `a northern-hemisphere panel faces south (${baNum})`);
  ok(/catches about \d+% more/i.test(await ph.locator('.sp-rows').first().textContent()), 'the computed tilt shows its gain over flat');
  ok(/≈ your latitude/i.test(await ph.locator('.sp-row', { hasText: 'Rule of thumb' }).textContent()), 'the rule of thumb is shown');
  ok(await ph.locator('.sp-row', { hasText: 'Summer / equinox / winter' }).count() === 1, 'the seasonal tilts are shown');

  // ---- check a panel: a dispatched orientation reading drives the live tilt and the advice
  const evName = await ph.evaluate(() => ('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'));
  await ph.getByRole('button', { name: /check a panel/i }).click();
  await ph.waitForTimeout(60);
  const feed = async (beta) => { await ph.evaluate(({ n, b }) => dispatchEvent(Object.assign(new Event(n), { absolute: true, alpha: 0, beta: b, gamma: 0 })), { n: evName, b: beta }); await ph.waitForTimeout(70); };

  // a flat-ish panel (tilt = target) → the tilt is good
  await feed(target);
  let read = await ph.locator('.sp-liveread').textContent();
  ok(new RegExp(`tilt\\s+${target}°`).test(read), `the live read shows the dispatched tilt (${read})`);
  ok(/tilt is good|spot on/i.test(await ph.locator('.sp-advice').textContent()), 'a panel at the target tilt (and facing ~south) reads as well aligned');

  // much flatter than the target → "steeper"
  const low = Math.max(0, target - 20);
  await feed(low);
  read = await ph.locator('.sp-liveread').textContent();
  ok(new RegExp(`tilt\\s+${low}°`).test(read), `the live read follows the new tilt (${read})`);
  ok(/steeper/i.test(await ph.locator('.sp-advice').textContent()), 'a flat panel is told to raise it steeper');

  // much steeper than the target → "flatter"
  const high = Math.min(90, target + 25);
  await feed(high);
  ok(/flatter/i.test(await ph.locator('.sp-advice').textContent()), 'a steep panel is told to lay it flatter');

  // the direction advice is present and well-formed (its geometry is unit-tested in solarpanel.test.mjs)
  ok(/Direction:/.test(await ph.locator('.sp-advice').textContent()), 'the direction advice is shown');
  ok(/(direction is good|to the left \(anticlockwise\)|to the right \(clockwise\))/i.test(await ph.locator('.sp-advice').textContent()), 'the direction advice is one of the valid forms');
  ok(/facing [NESW]/.test(await ph.locator('.sp-liveread').textContent()), 'the live read names the compass direction the panel faces');

  // ---- the sun today: the chart and the rows
  ok(await ph.locator('.sp-sun').isVisible(), 'the sun-today chart is drawn');
  ok(/above the horizon/i.test(await ph.locator('.sp-sun').getAttribute('aria-label') || ''), 'the chart has a descriptive label');
  ok(await ph.locator('.sp-row', { hasText: 'Highest (solar noon)' }).count() === 1, 'the sun card shows solar noon');
  ok(await ph.locator('.sp-row', { hasText: 'Sunrise' }).count() === 1 && await ph.locator('.sp-row', { hasText: 'Sunset' }).count() === 1, 'sunrise and sunset are shown');
  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // ---- southern hemisphere: face north
  const south = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: -33.87, longitude: 151.21, accuracy: 8 } });
  await south.goto(`${base}#/solarpanel`);
  await south.locator('.sp-ba-num').waitFor({ timeout: 6000 });
  ok(/facing north/i.test(await south.locator('.sp-ba-num').textContent()), 'a southern-hemisphere panel faces north');

  // ---- no Geolocation at all: the "sorry … doesn't support" note
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/solarpanel`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ---- WCAG 2.2 A / AA, both themes
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: DELHI, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/solarpanel`); await ax.locator('.sp-ba-num').waitFor({ timeout: 6000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'solarpanel', { ready: '.sp-findrow', buttons: ['Use my location'] });
};
