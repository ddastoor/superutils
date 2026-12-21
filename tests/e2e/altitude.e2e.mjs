// Altitude & Trek Helper (#/altitude, PC + mobile; potentials #243):
// Verifies lazy loading (0 heavy files on open), default Leh boiling point / oxygen / WMS planner,
// preset & coordinate EGM96 geoid lookup via real geo.wasm + public/models/geoid/egm96-15.pgm,
// unit toggle m <-> ft, mocked live GPS altitude with EGM96 correction, climb/descent hysteresis,
// glitch rejection, elevation profile canvas, no-altitude fix handling, no-geolocation fallback,
// layout geometry (zero overflow / clipping / overlap), WCAG 2.2 A/AA both themes, and phone layout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('button, input, select, summary, .alt-stat, .alt-metric')) {
      if (el.closest('details:not([open])') && !el.closest('summary')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > window.innerWidth + 2 || r.left < -2) {
        clipped.push(`${el.tagName}.${el.className}: [${Math.round(r.left)},${Math.round(r.right)}] > ${window.innerWidth}`);
      }
    }
    return { docOverflow, clipped };
  });
  ok(res.docOverflow <= 1, `${label}: zero horizontal page overflow (${res.docOverflow} px)`);
  ok(!res.clipped.length, `${label}: zero clipped controls ${res.clipped.join('; ')}`);
}

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  // ---- 1. Desktop open: zero heavy downloads at open, immediate Leh example useful ----
  const p = await newPage();
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/altitude`);
  await p.locator('.alt-big').waitFor();

  ok(!fetched.some((u) => /egm96|\.wasm/.test(u)), `no EGM96 grid or wasm fetched on open (${fetched.filter((u) => /egm96|\.wasm/.test(u)).join(', ')})`);
  ok(/3,500 m/.test(await p.locator('.alt-big').textContent()), 'default example altitude is Leh 3,500 m');
  ok(/88\.3 °C/.test(await p.locator('.alt-metrics').textContent()), 'water boiling point at 3,500 m ≈ 88.3 °C');
  ok(/64\.9%/.test(await p.locator('.alt-metrics').textContent()), 'oxygen at 3,500 m ≈ 64.9% of sea level');
  ok(/500 m/.test(await p.locator('.alt-band-box').textContent()), 'WMS 500 m/night rule shown at 3,500 m');
  ok((await p.locator('.alt-table tbody tr').count()) >= 5, 'WMS acclimatisation schedule table populated');
  ok(/not medical advice/i.test(await p.locator('main').textContent()), 'prominent "not medical advice" disclaimer shown');

  // ---- 2. Expand altitude sickness signs <details> ----
  await p.locator('.alt-summary').click();
  const signsText = await p.locator('.alt-signs').textContent();
  ok(/AMS/.test(signsText) && /HAPE/.test(signsText) && /HACE/.test(signsText), 'AMS, HAPE, HACE signs shown when expanded');

  // ---- 3. Preset click lazily loads EGM96 geoid & computes Bengaluru N = -86.4 m ----
  await p.getByRole('button', { name: /Bengaluru/ }).click();
  await p.locator('.alt-lookup-out .note-ok').waitFor({ timeout: 10000 });
  const lookupTxt = await p.locator('.alt-lookup-out').textContent();
  ok(/−86\.4 m|-86\.4 m/.test(lookupTxt), `Bengaluru EGM96 geoid N ≈ −86.4 m (${lookupTxt})`);
  ok(/920 m/.test(await p.locator('.alt-big').textContent()), 'Bengaluru preset sets 920 m');
  ok(/96\.9 °C|97\.0 °C/.test(await p.locator('.alt-metrics').textContent()), 'Bengaluru boiling point ≈ 96.9 °C');

  // ---- 4. Custom coordinate lookup + malformed coordinate warning ----
  await p.locator('.alt-coords').fill('4.7, 79.0');
  await p.getByRole('button', { name: 'Check EGM96 geoid here' }).click();
  await p.locator('.alt-lookup-out .note-ok').waitFor();
  ok(/−106\.9 m|-106\.9 m/.test(await p.locator('.alt-lookup-out').textContent()), 'Indian Ocean geoid low ≈ −106.9 m');

  await p.locator('.alt-coords').fill('not coordinates');
  await p.getByRole('button', { name: 'Check EGM96 geoid here' }).click();
  await p.locator('.alt-lookup-out .note-warn').waitFor();
  ok(/latitude and longitude/i.test(await p.locator('.alt-lookup-out').textContent()), 'malformed coords show clear warning');

  // ---- 5. Unit toggle Metres <-> Feet ----
  await p.getByRole('radio', { name: 'Feet (ft)' }).click();
  ok(/3,018 ft/.test(await p.locator('.alt-big').textContent()), '920 m switches cleanly to 3,018 ft');
  await p.getByRole('radio', { name: 'Metres (m)' }).click();
  ok(/920 m/.test(await p.locator('.alt-big').textContent()), 'switching back to metres restores 920 m');

  // ---- 6. Geometry check on desktop ----
  await checkGeometry(p, ok, 'desktop');
  ok(!p.errors.length, `desktop page clean ${p.errors.join(' | ')}`);

  // ---- 7. Mocked live GPS altitude on mobile: EGM96 correction + day's climb + glitch rejection + profile canvas ----
  const gps = await newPage({ ...devices['Pixel 7'] });
  await gps.addInitScript(() => {
    const cbs = new Map();
    let nextId = 1;
    window.__pushGps = (coords, ts) => {
      for (const { ok } of cbs.values()) ok({ coords, timestamp: ts });
    };
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition(okCb, errCb) { const id = nextId++; cbs.set(id, { ok: okCb, err: errCb }); return id; },
        clearWatch(id) { cbs.delete(id); },
      },
    });
  });
  await gps.goto(`${base}#/altitude`);
  await gps.getByRole('button', { name: 'Start GPS', exact: true }).click();
  await gps.getByRole('button', { name: 'Stop', exact: true }).waitFor({ state: 'visible', timeout: 10000 });

  // First fix: Bengaluru raw WGS-84 ellipsoid height = 833.6 m -> MSL = 833.6 - (-86.41) = 920.0 m
  await gps.evaluate(() => window.__pushGps({ latitude: 12.9716, longitude: 77.5946, altitude: 833.6, accuracy: 8, altitudeAccuracy: 4 }, 10000));
  await gps.waitForTimeout(100);
  ok(/920 m/.test(await gps.locator('.alt-big').textContent()), `GPS WGS-84 833.6 m in Bengaluru -> 920 m MSL (${await gps.locator('.alt-big').textContent()})`);
  ok(/EGM96 corrected/.test(await gps.locator('.alt-badge').textContent()), 'badge notes EGM96 correction');

  // Toggle EGM96 correction OFF -> shows raw 834 m; back ON -> 920 m
  await gps.locator('.switch').click();
  ok(/834 m/.test(await gps.locator('.alt-big').textContent()), 'disabling EGM96 toggle shows raw WGS-84 height 834 m');
  await gps.locator('.switch').click();
  ok(/920 m/.test(await gps.locator('.alt-big').textContent()), 're-enabling EGM96 toggle restores 920 m MSL');

  // Climb sequence: tiny wobble (+1.5 m ignored), +30 m climb, +40 m climb (total +70 m), -10 m descent, +600 m 1 s glitch ignored
  await gps.evaluate(() => {
    window.__pushGps({ latitude: 12.9716, longitude: 77.5946, altitude: 835.1, accuracy: 8, altitudeAccuracy: 4 }, 15000);
    window.__pushGps({ latitude: 12.9716, longitude: 77.5946, altitude: 863.6, accuracy: 8, altitudeAccuracy: 4 }, 30000);
    window.__pushGps({ latitude: 12.9716, longitude: 77.5946, altitude: 903.6, accuracy: 8, altitudeAccuracy: 4 }, 50000);
    window.__pushGps({ latitude: 12.9716, longitude: 77.5946, altitude: 893.6, accuracy: 8, altitudeAccuracy: 4 }, 70000);
    window.__pushGps({ latitude: 12.9716, longitude: 77.5946, altitude: 1493.6, accuracy: 8, altitudeAccuracy: 4 }, 71000); // glitch
  });
  await gps.waitForTimeout(100);
  const statsText = await gps.locator('.alt-stats').textContent();
  ok(/\+70 m/.test(statsText) && /−10 m/.test(statsText), `climb +70 m and descent −10 m tracked, jitter & glitch ignored (${statsText})`);
  ok(await gps.locator('.alt-profile-wrap').isVisible(), 'elevation profile canvas visible after multiple fixes');
  const nonEmptyCanvas = await gps.locator('.alt-profile').evaluate((c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
    return false;
  });
  ok(nonEmptyCanvas, 'elevation profile canvas actually drew pixels');

  // Reset climb
  await gps.getByRole('button', { name: 'Reset climb', exact: true }).click();
  ok(/\+0 m/.test(await gps.locator('.alt-stats').textContent()), 'Reset climb resets ascent to +0 m');

  // Fix with null altitude -> honest warning, no crash
  await gps.evaluate(() => window.__pushGps({ latitude: 12.9716, longitude: 77.5946, altitude: null, accuracy: 15, altitudeAccuracy: null }, 80000));
  ok(/no altitude/i.test(await gps.locator('.alt-status').textContent()), 'null altitude fix shows honest message');

  // Leaving tab cleans up
  await gps.goto(`${base}#/`);
  await gps.locator('.tile').first().waitFor();
  ok(!gps.errors.length, `live GPS & leave clean ${gps.errors.join(' | ')}`);

  // ---- 8. Missing Geolocation API: graceful degradation ----
  const none = await newPage();
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/altitude`);
  await none.locator('.alt-big').waitFor();
  ok(await none.getByRole('button', { name: 'Start GPS', exact: true }).isDisabled(), 'Start GPS disabled when geolocation unavailable');
  ok(/does not expose GPS/i.test(await none.locator('.alt-status').textContent()), 'clear note shown without geolocation');
  ok(!none.errors.length, `no-geolocation page clean ${none.errors.join(' | ')}`);

  // ---- 9. WCAG 2.2 A / AA (light & dark) ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/altitude`);
    await ax.locator('.alt-table').waitFor();
    await ax.locator('.alt-summary').click();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `mobile ${scheme}`);
  }

  // ---- 10. Phone layout check ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'altitude', { ready: '.alt-big', buttons: ['Start GPS'] });
};
