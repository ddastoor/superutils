// Point to Any Place & Find Each Other (#/pointto, Mobile only; potentials #238): an arrow along the great circle to any
// place — a city, coordinates, a DIGIPIN or Plus Code, a map link, or a friend's "I am here" link; share your own link,
// meet halfway. The geodesy and the link/compass helpers are unit-tested in pointto.test.mjs; here we drive the GPS and a
// dispatched compass reading in the browser.
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer', 'clipboard-read', 'clipboard-write'];
const DELHI = { latitude: 28.6139, longitude: 77.2090, accuracy: 10 };

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'pointto');

  // ---- the phone at Delhi, GPS + motion granted
  const ph = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: DELHI });
  await ph.addInitScript(() => { try { Object.defineProperty(navigator, 'share', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await ph.goto(`${base}#/pointto`);
  const evName = await ph.evaluate(() => ('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'));
  const orient = (alpha) => ph.evaluate(([n, a]) => dispatchEvent(Object.assign(new Event(n), { absolute: true, alpha: a, beta: 0, gamma: 0 })), [evName, alpha]);
  const panel = ph.locator('.pt-guide');
  const dist = () => ph.locator('.pt-dist').textContent();
  const dir = () => ph.locator('.pt-dir').textContent();
  const pointBtn = ph.locator('.pt-row').first().getByRole('button', { name: 'Point', exact: true });
  const arrowVisible = () => ph.locator('.pt-arrow').evaluate((d) => getComputedStyle(d).visibility === 'visible');

  await ph.locator('.pt-row').first().waitFor();
  ok(!(await panel.evaluate((e) => getComputedStyle(e).display !== 'none')), 'the arrow panel is hidden before a place is chosen');

  // ---- point at a city (London, thousands of km from Delhi)
  await ph.locator('.pt-in').first().fill('London');
  await pointBtn.click();
  await panel.waitFor({ state: 'visible', timeout: 8000 });
  await ph.waitForTimeout(200);
  ok(/km/.test(await dist()), `London is thousands of km away (${await dist()})`);
  ok(/London/.test(await dir()), `the line names London (${await dir()})`);

  // ---- a dispatched compass reading shows the arrow and turns it
  await orient(90); await ph.waitForTimeout(80);
  ok(await arrowVisible(), 'with a compass reading the arrow shows');
  ok(/turn until the arrow points up/.test(await dir()), 'the words tell you to turn until the arrow points up');

  // ---- point at coordinates (Paris)
  await ph.locator('.pt-in').first().fill('48.8566, 2.3522');
  await pointBtn.click();
  await ph.waitForTimeout(250);
  ok(/km/.test(await dist()), `Paris coordinates resolve to a distance (${await dist()})`);

  // ---- a whole Plus Code
  await ph.locator('.pt-in').first().fill('7JWVJ675+HJ');
  await pointBtn.click();
  await ph.waitForTimeout(250);
  ok(!ph.errors.length && (await panel.isVisible()), 'a Plus Code points too');

  // ---- share where I am → a #/pointto?at= link on the clipboard
  await ph.getByRole('button', { name: 'Share where I am', exact: true }).click();
  await ph.waitForTimeout(200);
  const link = await ph.evaluate(() => navigator.clipboard.readText());
  ok(/#\/pointto\?at=28\.6139\d*,77\.209\d*&n=Me/.test(link), `Share gives a #/pointto?at=…&n=Me link (${link})`);

  // ---- meet halfway (between Delhi and the current target)
  await ph.getByRole('button', { name: 'Meet halfway', exact: true }).click();
  await ph.waitForTimeout(100);
  ok(/Halfway:/.test(await ph.locator('.pt-shareout').textContent()), 'Meet halfway shows the midpoint');
  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // ---- a friend's link, pasted (the mode chooser is a radiogroup)
  await ph.getByRole('radio', { name: 'A friend’s link', exact: true }).click();
  await ph.locator('.pt-row').last().getByRole('textbox').fill(`${base}#/pointto?at=51.5074,-0.1278&n=Asha`);
  await ph.locator('.pt-row').last().getByRole('button', { name: 'Point', exact: true }).click();
  await ph.waitForTimeout(250);
  ok(/Asha/.test(await dir()) && /km/.test(await dist()), `a friend's link points at Asha (${await dir()})`);

  // ---- leaving is clean
  await ph.goto(`${base}#/`); await ph.locator('.tile').first().waitFor();
  ok(!ph.errors.length, `leaving is clean ${ph.errors.join(' | ')}`);

  // ---- a friend's link opened directly restores the target
  const kept = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: DELHI });
  await kept.goto(`${base}#/pointto?at=51.5074,-0.1278&n=Asha`);
  await kept.locator('.pt-guide').waitFor({ state: 'visible', timeout: 8000 });
  await kept.waitForTimeout(250);
  ok(/Asha/.test(await kept.locator('.pt-dir').textContent()), 'a #/pointto?at= link opened directly points at the friend');

  // ---- a place that is not found says so
  const bad = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: DELHI });
  await bad.goto(`${base}#/pointto`);
  await bad.locator('.pt-in').first().fill('qwptzzzx not a place');
  await bad.locator('.pt-row').first().getByRole('button', { name: 'Point', exact: true }).click();
  await bad.locator('.pt-status .note-warn').waitFor({ timeout: 8000 });
  ok(/cannot find|type a city/i.test(await bad.locator('.pt-status').textContent()), 'nonsense → a worded problem');

  // ---- no Geolocation at all: the "sorry … doesn't support" note
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/pointto`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ---- WCAG 2.2 A / AA, both themes
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: DELHI, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/pointto`); await ax.locator('.pt-row').first().waitFor();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'pointto', { ready: '.pt-share', buttons: ['Share where I am'] });
};
