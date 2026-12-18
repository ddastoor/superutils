// Field Area by Walking (#/fieldarea, Mobile only; potentials #160): walk a field's boundary with the phone's GPS,
// tapping a corner at each turn; the geodesic area (geo.wasm's g_poly_*) and the perimeter are shown. geo.wasm's area
// is unit-tested against GeographicLib in fieldarea.test.mjs; here we walk a known field and read the result.
// Playwright's setGeolocation drives the fixes.
import { readFileSync } from 'node:fs';
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation'];
const REF = JSON.parse(readFileSync(new URL('../fixtures/fieldarea/reference.json', import.meta.url), 'utf8'));

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'fieldarea');

  const farm = REF.fields['farm-400x300-punjab']; // ~29.56 acres, ~1398 m perimeter
  const first = farm.points[0];
  const ph = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: first[0], longitude: first[1], accuracy: 8 } });
  await ph.goto(`${base}#/fieldarea`);
  await ph.locator('.fa-btnrow').waitFor();

  // ---- Start walking, then mark each corner in turn
  await ph.getByRole('button', { name: 'Start walking the boundary', exact: true }).click();
  await ph.waitForTimeout(150);
  const markAt = async ([lat, lon]) => {
    await ph.context().setGeolocation({ latitude: lat, longitude: lon, accuracy: 8 });
    await ph.waitForTimeout(120);
    await ph.getByRole('button', { name: 'Mark this corner', exact: true }).click();
    await ph.waitForTimeout(60);
  };
  await markAt(farm.points[0]);
  ok((await ph.locator('.fa-row').count()) === 1, 'the first corner is marked');
  await markAt(farm.points[1]);
  ok(/mark at least three/.test(await ph.locator('.fa-bigarea').textContent()), 'with two corners it asks for a third, no area yet');
  await markAt(farm.points[2]);
  await markAt(farm.points[3]);
  ok((await ph.locator('.fa-row').count()) === 4, 'four corners are marked');

  // ---- the area (geodesic) and perimeter, in acres (the default)
  const big = await ph.locator('.fa-bigarea').textContent();
  ok(/^29\.5\d acres$/.test(big.trim()), `the area is ~29.56 acres (GeographicLib: ${(farm.area / 4046.8564224).toFixed(4)}) — shown "${big}"`);
  const also = await ph.locator('.fa-also').textContent();
  ok(/11\.9\d hectares/.test(also) && /119,[0-9]00 square metres/.test(also), `the other units line shows hectares and m² (${also})`);
  const perim = await ph.locator('.fa-perim').textContent();
  ok(/Perimeter 1\.4 km/.test(perim) && /4 corners/.test(perim), `the perimeter is ~1.4 km over 4 corners (${perim})`);
  ok(/give or take/.test(perim), 'a rough GPS give-or-take is shown');
  ok(await ph.locator('.fa-canvas').isVisible(), 'the field is drawn on the canvas');

  // ---- change the unit → the big number re-reads in that unit
  await ph.locator('.fa-unitrow select').selectOption('hectare');
  ok(/^11\.9\d hectares$/.test((await ph.locator('.fa-bigarea').textContent()).trim()), 'switching the unit to hectares re-reads the big number');
  await ph.locator('.fa-unitrow select').selectOption('bigha');
  ok(/bigha/.test(await ph.locator('.fa-bigarea').textContent()), 'and to bigha');
  await ph.locator('.fa-unitrow select').selectOption('acre');

  // ---- Copy the result (read it back from the clipboard)
  const cp = await newPage({ ...devices['Pixel 7'], permissions: [...PERMS, 'clipboard-read', 'clipboard-write'], geolocation: { latitude: first[0], longitude: first[1], accuracy: 8 } });
  await cp.goto(`${base}#/fieldarea`); await cp.locator('.fa-btnrow').waitFor();
  await cp.getByRole('button', { name: 'Start walking the boundary', exact: true }).click();
  await cp.waitForTimeout(150);
  for (const pt of farm.points) { await cp.context().setGeolocation({ latitude: pt[0], longitude: pt[1], accuracy: 8 }); await cp.waitForTimeout(120); await cp.getByRole('button', { name: 'Mark this corner', exact: true }).click(); await cp.waitForTimeout(50); }
  await cp.getByRole('button', { name: 'Copy the result', exact: true }).click();
  const text = await cp.evaluate(() => navigator.clipboard.readText());
  ok(/Field area/.test(text) && /acres/.test(text) && /Perimeter/.test(text), 'Copy the result writes a summary with the area and perimeter');
  ok(farm.points.every((p) => text.includes(p[0].toFixed(6))), 'the summary lists every corner’s coordinates');
  ok(!cp.errors.length, `no page errors ${cp.errors.join(' | ')}`);

  // ---- Undo last corner, then Clear
  await ph.getByRole('button', { name: 'Undo last corner', exact: true }).click();
  ok((await ph.locator('.fa-row').count()) === 3, 'Undo removes the last corner');
  await ph.getByRole('button', { name: 'Clear', exact: true }).click();
  ok((await ph.locator('.fa-row').count()) === 0 && /No corners yet/.test(await ph.locator('.fa-bigarea').textContent()), 'Clear empties the field');
  ok(!ph.errors.length, `no page errors ${ph.errors.join(' | ')}`);

  // ---- no Geolocation at all: the "sorry … doesn't support" note
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/fieldarea`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ---- WCAG 2.2 A / AA, both themes (a field measured)
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { latitude: first[0], longitude: first[1], accuracy: 8 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/fieldarea`); await ax.locator('.fa-btnrow').waitFor();
    await ax.getByRole('button', { name: 'Start walking the boundary', exact: true }).click();
    await ax.waitForTimeout(120);
    for (const pt of farm.points) { await ax.context().setGeolocation({ latitude: pt[0], longitude: pt[1], accuracy: 8 }); await ax.waitForTimeout(100); await ax.getByRole('button', { name: 'Mark this corner', exact: true }).click(); await ax.waitForTimeout(40); }
    await ax.locator('.fa-row').first().waitFor();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'fieldarea', { ready: '.fa-btnrow', buttons: ['Start walking the boundary'] });
};
