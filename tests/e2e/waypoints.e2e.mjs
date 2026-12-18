// Waypoint Logger (#/waypoints, Mobile only; potentials #242): mark averaged GPS points with a name/note/photo, see the
// total distance (geo.wasm), and export CSV / Excel / KML / GPX. The averaging and the exports are unit-tested in
// waypoints.test.mjs. Playwright's setGeolocation drives the fixes; a tiny PNG stands in for a photo.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation'];
const IMG = fileURLToPath(new URL('../fixtures/snaps/colors-a.png', import.meta.url));
const noShare = () => { try { Object.defineProperty(navigator, 'share', { configurable: true, get: () => undefined }); Object.defineProperty(navigator, 'canShare', { configurable: true, get: () => undefined }); } catch { /* ignore */ } };

export default async (ctx) => {
  const { base, page: newPage, ok, devices, download } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'waypoints');

  // ---- the phone, GPS granted, starting near Bengaluru
  const ph = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: 12.9, longitude: 77.6, accuracy: 8 } });
  await ph.addInitScript(noShare);
  await ph.goto(`${base}#/waypoints`);
  await ph.locator('.wp-markrow').waitFor();

  const addPoint = async (lat, lon) => {
    await ph.context().setGeolocation({ latitude: lat, longitude: lon, accuracy: 8 });
    await ph.getByRole('button', { name: 'Add a point here', exact: true }).click();
    // jitter the longitude by 1e-7 to force fresh fixes; the averaged coords still round to the base at 6 decimals
    for (let i = 1; i <= 4; i++) { await ph.context().setGeolocation({ latitude: lat, longitude: lon + i * 1e-7, accuracy: 8 }); await ph.waitForTimeout(80); }
    await ph.getByRole('button', { name: 'Save point now', exact: true }).click();
    await ph.waitForTimeout(100);
  };

  // ---- mark the first point
  await addPoint(12.9, 77.6);
  ok((await ph.locator('.wp-row').count()) === 1, 'a point is logged');
  ok(/Point saved/.test(await ph.locator('.wp-status .note-ok').textContent()), 'it confirms the point was saved');
  const meta0 = await ph.locator('.wp-row').first().locator('.wp-meta').textContent();
  ok(/12\.900000, 77\.600000/.test(meta0) && /±\s*\d+ m/.test(meta0) && /fixes/.test(meta0), `the point shows coords, error and fixes (${meta0})`);

  // ---- rename it and add a note
  await ph.locator('.wp-row').first().locator('.wp-name').fill('Borewell');
  await ph.locator('.wp-row').first().locator('.wp-note').fill('east corner');

  // ---- attach a photo (a tiny PNG) → a thumbnail appears, the row's Photo button ticks
  await ph.locator('.wp-row').first().getByRole('button', { name: /^Photo/ }).click();
  await ph.locator('.wp-photohead').waitFor();
  ok(/Photo for “Borewell”/.test(await ph.locator('.wp-photohead').textContent()), 'the photo card targets the named point');
  await ph.locator('.wp-photocur, .wp-photohead').first().waitFor();
  await ph.locator('input[type=file]').first().setInputFiles(IMG);
  await ph.locator('.wp-thumb').waitFor({ timeout: 6000 });
  ok(await ph.locator('.wp-thumb').getAttribute('src').then((s) => /^data:image\/jpeg/.test(s)), 'the photo is downscaled to a JPEG thumbnail');
  ok(/Photo ✓/.test(await ph.locator('.wp-row').first().getByRole('button', { name: /Photo/ }).textContent()), 'the row marks that it has a photo');

  // ---- a second point → the summary shows the total distance (geo.wasm)
  await addPoint(12.901, 77.6); // ~111 m north
  ok((await ph.locator('.wp-row').count()) === 2, 'a second point is logged');
  await ph.locator('.wp-summary', { hasText: 'walked between them' }).waitFor({ timeout: 6000 });
  const sm = await ph.locator('.wp-summary').textContent();
  ok(/2 points/.test(sm) && /walked between them/.test(sm) && /\b\d+ m\b|\bkm\b/.test(sm), `the summary shows 2 points and the distance (${sm})`);

  // ---- name the survey (used for the file name + KML/GPX title)
  await ph.locator('.wp-survey').fill('Field survey');

  // ---- exports: CSV, GPX, KML (with the photo), Excel
  const csv = readFileSync(await download(ph, () => ph.getByRole('button', { name: 'CSV', exact: true }).click()), 'utf8');
  ok(csv.startsWith('\ufeff') && /Name,Latitude,Longitude/.test(csv) && /Borewell,12\.900000/.test(csv) && /east corner/.test(csv), 'the CSV holds the header and the named point');
  const gpx = readFileSync(await download(ph, () => ph.getByRole('button', { name: 'GPX', exact: true }).click()), 'utf8');
  ok(/<gpx /.test(gpx) && /<wpt lat="12\.900000\d" lon="77\.600000\d">/.test(gpx) && /<name>Borewell<\/name>/.test(gpx), 'the GPX holds a wpt with the point');
  const kml = readFileSync(await download(ph, () => ph.getByRole('button', { name: 'KML', exact: true }).click()), 'utf8');
  ok(/<coordinates>77\.600000\d,12\.900000\d/.test(kml) && /<name>Field survey<\/name>/.test(kml), 'the KML coordinates are lon,lat and the title is used');
  ok(/<img src="data:image\/jpeg/.test(kml), 'the photo rides along in the KML');
  const xlsxPath = await download(ph, () => ph.getByRole('button', { name: 'Excel', exact: true }).click());
  ok(readFileSync(xlsxPath).slice(0, 2).toString('latin1') === 'PK', 'the Excel file is a real .xlsx (zip)');
  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // ---- delete a point
  await ph.locator('.wp-row').first().getByRole('button', { name: 'Delete', exact: true }).click();
  ok((await ph.locator('.wp-row').count()) === 1, 'Delete removes a point');

  // ---- no Geolocation at all: the "sorry … doesn't support" note
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/waypoints`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ---- WCAG 2.2 A / AA, both themes (a point logged + the photo card open)
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: 12.9, longitude: 77.6, accuracy: 8 }, bypassCSP: true });
    await ax.addInitScript(noShare);
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/waypoints`); await ax.locator('.wp-markrow').waitFor();
    await ax.context().setGeolocation({ latitude: 12.9, longitude: 77.6, accuracy: 8 });
    await ax.getByRole('button', { name: 'Add a point here', exact: true }).click();
    await ax.waitForTimeout(120);
    await ax.getByRole('button', { name: 'Save point now', exact: true }).click();
    await ax.locator('.wp-row').first().waitFor();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'waypoints', { ready: '.wp-markrow', buttons: ['Add a point here'] });
};
