// True North (#/truenorth, Mobile only; potentials #244): the magnetic declination at your GPS location (geo.wasm's
// World Magnetic Model) turns the phone's compass into a true-north compass — a live dial and a magnetic↔true converter.
// The WMM is unit-tested against pygeomag in truenorth.test.mjs; here we drive the GPS and a dispatched compass reading.
import { readFileSync } from 'node:fs';
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation'];
const MPERMS = ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer']; // Playwright gates the compass behind these
const declOf = (txt) => { const m = /([\d.]+)°\s*([EW])?/.exec(txt); return m ? (m[2] === 'W' ? -1 : 1) * parseFloat(m[1]) : NaN; };

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'truenorth');

  // ---- the phone, GPS granted, at Delhi (declination ~+1.3° E)
  const ph = await newPage({ ...devices['Pixel 7'], permissions: MPERMS, geolocation: { latitude: 28.6139, longitude: 77.2090, accuracy: 8 } });
  await ph.goto(`${base}#/truenorth`);
  await ph.locator('.tn-big', { hasText: '°' }).waitFor({ timeout: 6000 });

  const declText = await ph.locator('.tn-big').textContent();
  const d = declOf(declText);
  ok(d > 0.5 && d < 2.5 && /E/.test(declText), `Delhi declination is a small east value (${declText})`);
  ok(/east of true north/i.test(await ph.locator('.tn-words').textContent()) && /add/i.test(await ph.locator('.tn-words').textContent()), 'the words say magnetic north is east and to add');
  ok(/WMM-2025/.test(await ph.locator('.tn-where').textContent()), 'the model and location are shown');
  ok(await ph.locator('.tn-canvas').isVisible(), 'the true-north dial is shown');

  // ---- the converter is consistent with the shown declination (magnetic 90 → true ≈ 90 + declination)
  await ph.locator('.tn-in').first().fill('90');
  await ph.waitForTimeout(50);
  const trueV = parseInt(await ph.locator('.tn-in').nth(1).inputValue(), 10);
  ok(Math.abs(trueV - (90 + Math.round(d))) <= 1, `magnetic 90° → true ${trueV}° (≈ 90 + ${d.toFixed(1)})`);
  // and the other way: true 0 → magnetic ≈ -declination
  await ph.locator('.tn-in').nth(1).fill('0');
  await ph.waitForTimeout(50);
  const magV = parseInt(await ph.locator('.tn-in').first().inputValue(), 10);
  ok(Math.abs(((magV - Math.round(-d)) % 360 + 360) % 360) <= 1 || Math.abs(magV - ((Math.round(-d) % 360 + 360) % 360)) <= 1, `true 0° → magnetic ${magV}° (≈ −declination)`);

  // ---- a dispatched compass reading updates the "facing" line and the dial
  const evName = await ph.evaluate(() => ('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'));
  await ph.evaluate((n) => dispatchEvent(Object.assign(new Event(n), { absolute: true, alpha: 123, beta: 0, gamma: 0 })), evName);
  await ph.waitForTimeout(80);
  const facing = await ph.locator('.tn-facing').textContent();
  ok(/Facing .*true/.test(facing) && /magnetic/.test(facing), `the compass reading shows the true and magnetic heading (${facing})`);
  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // ---- a west-declination location says "subtract"
  const west = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: 0, longitude: 0, accuracy: 8 } });
  await west.goto(`${base}#/truenorth`);
  await west.locator('.tn-big', { hasText: '°' }).waitFor({ timeout: 6000 });
  ok(/W/.test(await west.locator('.tn-big').textContent()) && /subtract/i.test(await west.locator('.tn-words').textContent()), 'a west declination says subtract');

  // ---- location denied → the error note
  const denied = await newPage({ ...devices['Pixel 7'] }); // no geolocation permission
  await denied.goto(`${base}#/truenorth`);
  await denied.locator('.tn-locstatus .note-err').waitFor({ timeout: 6000 });
  ok(/denied|allow it/i.test(await denied.locator('.tn-locstatus').textContent()), 'denied location → an error note');

  // ---- no Geolocation at all: the "sorry … doesn't support" note
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/truenorth`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ---- WCAG 2.2 A / AA, both themes
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: 28.6139, longitude: 77.2090, accuracy: 8 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/truenorth`); await ax.locator('.tn-big', { hasText: '°' }).waitFor({ timeout: 6000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'truenorth', { ready: '.tn-findrow', buttons: ['Find my location'] });
};
