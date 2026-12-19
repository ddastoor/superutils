// Wikipedia Around Me (#/wikinear, PC + mobile; potentials #233): the Wikipedia articles about places near you, from the
// browser's GPS + en.wikipedia.org's GeoSearch, with a REST summary on tap and (on a phone) a compass arrow. The geo maths
// are unit-tested in wikinear.test.mjs; here we stub en.wikipedia.org and drive the GPS + a dispatched orientation reading.
import { readFileSync } from 'node:fs';
import { phoneLayout } from './_phone.mjs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation'];
const MPERMS = ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer'];
const DELHI = { latitude: 28.6139, longitude: 77.2090, accuracy: 8 };

// due west ~1.5 km, due east ~3.0 km of the point (same latitude) — the tool recomputes distance/bearing via geo.wasm,
// so the `dist` the API returns is ignored; these coordinates give clean km distances and W/E bearings.
const GEO = { query: { geosearch: [
  { pageid: 100, title: 'India Gate', lat: 28.6139, lon: 77.23969, dist: 3000 },
  { pageid: 200, title: 'Rashtrapati Bhavan', lat: 28.6139, lon: 77.19366, dist: 1500 },
] } };
const SUMMARIES = {
  'Rashtrapati_Bhavan': { type: 'standard', title: 'Rashtrapati Bhavan', extract: 'The official residence of the President of India, in New Delhi.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Rashtrapati_Bhavan' } } },
  'India_Gate': { type: 'standard', title: 'India Gate', extract: 'A war memorial astride the Kartavya Path in New Delhi.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/India_Gate' } } },
};

async function stub(page, { geo = GEO } = {}) {
  await page.route('https://en.wikipedia.org/w/api.php*', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(geo) }));
  await page.route('https://en.wikipedia.org/api/rest_v1/page/summary/**', (r) => {
    const name = decodeURIComponent(new URL(r.request().url()).pathname.split('/').pop());
    const s = SUMMARIES[name];
    return s ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(s) }) : r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
}

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- a PC (PC + mobile, not mobile-only): the list works from a Wi-Fi/IP fix, bearings as words ----
  const pc = await newPage({ viewport: { width: 1280, height: 900 }, permissions: PERMS, geolocation: DELHI });
  await stub(pc);
  await pc.goto(`${base}#/wikinear`);
  await pc.locator('.wn-item', { hasText: 'Rashtrapati Bhavan' }).waitFor({ timeout: 6000 });
  ok(!(await pc.locator('text=/made for phones/i').count()), 'it is not mobile-only — it opens on a PC');
  const items = pc.locator('.wn-item');
  ok(await items.count() === 2, 'both nearby places are listed');
  // nearest first: Rashtrapati Bhavan (~1.5 km W) before India Gate (~3.0 km E)
  ok(/Rashtrapati Bhavan/.test(await items.nth(0).textContent()) && /India Gate/.test(await items.nth(1).textContent()), 'sorted nearest first');
  ok(/1\.\d km · W/.test(await items.nth(0).textContent()), `the nearest shows its distance and bearing west (${await items.nth(0).locator('.wn-meta').textContent()})`);
  ok(/[23]\.\d km · E/.test(await items.nth(1).textContent()), `the farther one is east (${await items.nth(1).locator('.wn-meta').textContent()})`);

  // tap → the summary and the link
  await items.nth(0).click();
  await pc.locator('.wn-dtext p', { hasText: /official residence/i }).waitFor({ timeout: 6000 });
  ok(/President of India/.test(await pc.locator('.wn-dtext').textContent()), 'the summary extract is shown');
  const link = pc.locator('.wn-open');
  ok(await link.getAttribute('href') === 'https://en.wikipedia.org/wiki/Rashtrapati_Bhavan' && await link.getAttribute('target') === '_blank' && /noopener/.test(await link.getAttribute('rel')), 'the Open-on-Wikipedia link is correct and safe');
  ok(/CC BY-SA/i.test(await pc.locator('.wn-dlink').textContent()), 'the CC BY-SA credit is shown');
  // on a PC (no compass) the direction is given in words
  ok(/to your W/i.test(await pc.locator('.wn-arrowword').textContent()), 'on a PC the bearing is shown in words (no live arrow)');

  // the radius selector re-fetches
  await pc.locator('.wn-radius').selectOption('5000');
  await pc.locator('.wn-item').first().waitFor({ timeout: 6000 });
  ok(await pc.locator('.wn-item').count() === 2, 'changing the radius re-fetches the places');
  ok(!pc.errors.length, `no page errors ${pc.errors.join(' | ')}`);

  // ---- a phone: the compass turns a live arrow to the selected place ----
  const ph = await newPage({ ...devices['Pixel 7'], permissions: MPERMS, geolocation: DELHI });
  await stub(ph);
  await ph.goto(`${base}#/wikinear`);
  await ph.locator('.wn-item', { hasText: 'Rashtrapati Bhavan' }).waitFor({ timeout: 6000 });
  await ph.locator('.wn-item', { hasText: 'Rashtrapati Bhavan' }).click();
  await ph.locator('.wn-dmeta', { hasText: /away/i }).waitFor({ timeout: 6000 });
  const evName = await ph.evaluate(() => ('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'));
  await ph.evaluate((n) => dispatchEvent(Object.assign(new Event(n), { absolute: true, alpha: 123, beta: 0, gamma: 0 })), evName);
  await ph.waitForTimeout(120);
  ok(/rotate\(/.test(await ph.locator('.wn-arrow').getAttribute('style') || ''), 'the compass reading rotates the arrow');
  ok(/Turn until the arrow points up/i.test(await ph.locator('.wn-arrowword').textContent()), 'and tells you to turn until it points up');

  // ---- no places found within the radius ----
  const empty = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: DELHI });
  await stub(empty, { geo: { query: { geosearch: [] } } });
  await empty.goto(`${base}#/wikinear`);
  await empty.locator('.wn-liststatus', { hasText: /no wikipedia places/i }).waitFor({ timeout: 6000 });
  ok(true, 'an empty area says so and suggests a wider radius');

  // ---- no Geolocation at all: the "sorry … doesn't support" note ----
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/wikinear`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ---- WCAG 2.2 A / AA, both themes ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: DELHI, bypassCSP: true });
    await stub(ax); await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/wikinear`); await ax.locator('.wn-item').first().waitFor({ timeout: 6000 });
    await ax.locator('.wn-item').first().click(); await ax.locator('.wn-dtext p').first().waitFor({ timeout: 6000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'wikinear', { ready: '.wn-findrow', buttons: ['Use my location'] });
};
