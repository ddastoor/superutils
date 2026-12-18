// Walk, Run & Ride Tracker (#/track, Mobile only; potentials #229): a GPS-recorded walk/run/ride → distance, pace,
// kilometre splits, moving time, climb, the route drawn; Follow it back (an arrow, the compass); a GPX to follow /
// race as a ghost; GPX / KML / CSV + a day's trips as Excel. Playwright's setGeolocation sets lat/lon/accuracy but NOT
// altitude or doppler speed (so climb is 0 here — it is unit-tested in track.test.mjs), and gives fixes real
// wall-clock timestamps, so moves are spaced in real time at a believable speed (as the Speedo suite does). The
// compass (Follow it back) needs the motion permissions Playwright gates it behind, as compassdarts does.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const MPERMS = ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer'];
const M_PER_DEG = 111319.49;

export default async (ctx) => {
  const { base, page: newPage, ok, devices, download, tmp } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'track');

  // ---- the phone: GPS + motion granted, starting at Bengaluru
  const lat0 = 12.9716, lon0 = 77.5946;
  const ph = await newPage({ ...devices['Pixel 7'], permissions: MPERMS, geolocation: { latitude: lat0, longitude: lon0, accuracy: 5 } });
  await ph.goto(`${base}#/track`);
  await ph.locator('.tk-bigdist').waitFor({ timeout: 6000 });

  const bigDist = () => ph.locator('.tk-bigdist').textContent();
  const metric = (label) => ph.evaluate((label) => {
    const el = [...document.querySelectorAll('.tk-metric')].find((m) => m.querySelector('.tk-mlabel').textContent === label);
    return el ? el.querySelector('.tk-mval').textContent : null;
  }, label);
  const splitCount = () => ph.locator('.tk-split').count();
  let lat = lat0;
  const move = async (metres, acc = 5, dt = 320) => { lat += metres / M_PER_DEG; await ph.waitForTimeout(dt); await ph.context().setGeolocation({ latitude: lat, longitude: lon0, accuracy: acc }); await ph.waitForTimeout(90); };

  ok((await bigDist()) === '0 m', 'the distance starts at 0 m');

  await ph.getByRole('button', { name: 'Start', exact: true }).click();
  await ph.waitForTimeout(200); // the first fix — sets the anchor, nothing counted yet

  // drive north ~25 m every ~0.32 s (≈ 78 m/s — under the glitch cap; a believable ride) until past 1 km
  for (let i = 0; i < 80; i++) { await move(25); if ((await bigDist()).includes('km')) break; }
  const dist1 = await bigDist();
  ok(/km/.test(dist1), `the distance passes 1 km while driving (${dist1})`);
  ok((await splitCount()) >= 1, `at least one kilometre split was emitted (${await splitCount()})`);
  ok(/\/km/.test(await metric('Pace')) && (await metric('Pace')) !== '— /km', `a pace is shown (${await metric('Pace')})`);
  ok((await metric('Moving time')) !== '0 s', `moving time ran (${await metric('Moving time')})`);
  ok(/km\/h/.test(await metric('Avg speed')), `an average speed is shown (${await metric('Avg speed')})`);
  ok(await ph.evaluate(() => { const c = document.querySelector('.tk-canvas'); return !!c && c.width > 0; }), 'the route canvas is drawn');

  // ---- a split card shows a kilometre and a pace
  const split0 = await ph.locator('.tk-split').first();
  ok(/km \d/.test(await split0.locator('.tk-splitkm').textContent()) && /\/km/.test(await split0.locator('.tk-splitpace').textContent()), 'a split card shows its kilometre and pace');

  // ---- Follow it back: the compass arrow points back to the start, with a distance
  await ph.getByRole('button', { name: 'Follow it back', exact: true }).click();
  await ph.waitForTimeout(300); // let startOrient's motion-permission resolve and attach the listener
  const evName = await ph.evaluate(() => ('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'));
  for (let i = 0; i < 2; i++) { await ph.evaluate((n) => dispatchEvent(Object.assign(new Event(n), { absolute: true, alpha: 0, beta: 0, gamma: 0 })), evName); await ph.waitForTimeout(120); }
  ok(/back to the start/.test(await ph.locator('.tk-backline').textContent()), `Follow it back shows the way back (${await ph.locator('.tk-backline').textContent()})`);
  ok(await ph.locator('.tk-arrow').evaluate((a) => getComputedStyle(a).visibility === 'visible'), 'the back-arrow is visible once the compass has a heading');
  await ph.getByRole('button', { name: 'Stop following back', exact: true }).click();

  // ---- Stop, then the exports
  await ph.getByRole('button', { name: 'Stop', exact: true }).click();
  await ph.waitForTimeout(100);
  const gpx = readFileSync(await download(ph, () => ph.getByRole('button', { name: 'GPX', exact: true }).click()), 'utf8');
  ok(/<trk>/.test(gpx) && (gpx.match(/<trkpt /g) || []).length > 10, `GPX export is a track of many points (${(gpx.match(/<trkpt /g) || []).length})`);
  const kml = readFileSync(await download(ph, () => ph.getByRole('button', { name: 'KML', exact: true }).click()), 'utf8');
  ok(/<LineString>/.test(kml), 'KML export is a LineString');
  const csv = readFileSync(await download(ph, () => ph.getByRole('button', { name: 'CSV', exact: true }).click()), 'utf8');
  ok(/Latitude,Longitude/.test(csv) && csv.trim().split('\n').length > 10, 'CSV export has a header and many rows');

  // ---- save the trip, export the day as Excel
  await ph.getByRole('button', { name: 'Save this trip', exact: true }).click();
  ok((await ph.locator('.tk-trip').count()) === 1, 'the trip is saved to the day’s list');
  const xlsxPath = await download(ph, () => ph.getByRole('button', { name: 'Today’s trips → Excel', exact: true }).click());
  const head = readFileSync(xlsxPath);
  ok(head[0] === 0x50 && head[1] === 0x4B, 'the Excel file is a real .xlsx (PK zip)');

  // ---- a GPX loaded to follow / ghost
  {
    const g2 = await newPage({ ...devices['Pixel 7'], permissions: MPERMS, geolocation: { latitude: lat0, longitude: lon0, accuracy: 5 } });
    await g2.goto(`${base}#/track`);
    await g2.locator('.tk-bigdist').waitFor();
    const gpxText = `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>` +
      Array.from({ length: 11 }, (_, i) => `<trkpt lat="${(lat0 + i * 200 / M_PER_DEG).toFixed(7)}" lon="${lon0}"><time>2026-12-18T06:0${i < 10 ? '0' : ''}${i}:00Z</time></trkpt>`).join('') +
      `</trkseg></trk></gpx>`;
    const gfile = join(tmp, 'ref.gpx'); writeFileSync(gfile, gpxText);
    await g2.locator('.tk-gpxin').setInputFiles(gfile);
    await g2.locator('.tk-gpxstatus', { hasText: 'Following' }).waitFor({ timeout: 3000 });
    ok(/Following/.test(await g2.locator('.tk-gpxstatus').textContent()), 'a loaded GPX is shown as a route to follow');
    await g2.getByRole('button', { name: 'Start', exact: true }).click();
    await g2.waitForTimeout(200);
    let glat = lat0;
    for (let i = 0; i < 6; i++) { glat += 40 / M_PER_DEG; await g2.waitForTimeout(300); await g2.context().setGeolocation({ latitude: glat, longitude: lon0, accuracy: 5 }); await g2.waitForTimeout(90); }
    ok(/ahead|behind|level/i.test(await g2.locator('.tk-ghost').textContent()), `the ghost runner shows ahead/behind/level (${await g2.locator('.tk-ghost').textContent()})`);
    ok(!g2.errors.length, `no page errors ${g2.errors.join(' | ')}`);
  }

  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // ---- WCAG 2.2 A / AA, both themes
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: MPERMS, geolocation: { latitude: lat0, longitude: lon0, accuracy: 5 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/track`); await ax.locator('.tk-bigdist').waitFor();
    await ax.getByRole('button', { name: 'Start', exact: true }).click();
    let la = lat0; for (let i = 0; i < 3; i++) { la += 25 / M_PER_DEG; await ax.waitForTimeout(250); await ax.context().setGeolocation({ latitude: la, longitude: lon0, accuracy: 5 }); await ax.waitForTimeout(80); }
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'track', { ready: '.tk-recrow', buttons: ['Start'] });
};
