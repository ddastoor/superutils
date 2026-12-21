// Auto & Taxi Fare Meter (#/faremeter, Mobile only; potentials #161):
// Verifies desktop "made for phones" note, lazy loading (0 wasm on open), live mocked GPS ride with geo.wasm geodesic
// legs, traffic waiting, GPS glitch rejection, night surcharge toggle, driver-meter comparison, pause/resume/end/reset,
// receipt copy, bookmarkable tariff link restore (zero localStorage), manual ride calculator, no-GPS fallback,
// layout geometry, WCAG 2.2 A/AA light & dark, and phone layout.
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('button, input, select, .fm-stat')) {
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

  // ---- 1. Desktop: standard "made for phones" notice ----
  await mobileOnlyOnDesktop(ctx, 'faremeter');

  // ---- 2. Mobile live ride with mocked GPS (real geo.wasm geodesic distance) ----
  const ph = await newPage({ ...devices['Pixel 7'], permissions: ['clipboard-read', 'clipboard-write'] });
  const fetched = [];
  ph.on('request', (req) => fetched.push(req.url()));
  await ph.addInitScript(() => {
    const cbs = new Map();
    let nextId = 1;
    window.__pushRide = (coords, ts) => {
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

  await ph.goto(`${base}#/faremeter`);
  await ph.locator('.fm-big').waitFor();
  ok(!fetched.some((u) => /\.wasm/.test(u)), 'no geo.wasm fetched on open');
  ok(/₹30/.test(await ph.locator('.fm-big').textContent()), 'starts at default base fare ₹30');

  // Start ride -> loads geo.wasm
  await ph.getByRole('button', { name: 'Start ride', exact: true }).click();
  await ph.getByRole('button', { name: 'End ride', exact: true }).waitFor({ state: 'visible' });

  // Push a ~5.0 km north ride + 10 min stopped in traffic + 1 GPS glitch
  // 0.045 deg latitude at 12.97°N ≈ 4.98 km -> 2 km base (₹30) + ~2.98 km * ₹15 (₹44.7) + 5 min billable wait (₹5) ≈ ₹79.7
  await ph.evaluate(() => {
    window.__pushRide({ latitude: 12.9716, longitude: 77.5946, speed: 0, accuracy: 8 }, 100_000);
    // 10 min stopped at signal (jitter 2 m inside accuracy 8 m -> 600 s waiting = 10 min total -> 5 min billable = ₹5)
    window.__pushRide({ latitude: 12.97161, longitude: 77.5946, speed: 0, accuracy: 8 }, 700_000);
    // Drive 0.045 deg north (~4.98 km) in 500 s (~10 m/s)
    window.__pushRide({ latitude: 13.01661, longitude: 77.5946, speed: 10, accuracy: 8 }, 1_200_000);
    // Wild GPS glitch (100 km in 1 s) -> ignored
    window.__pushRide({ latitude: 13.92, longitude: 77.5946, speed: null, accuracy: 10 }, 1_201_000);
  });
  await ph.waitForTimeout(150);

  const statsText = await ph.locator('.fm-stats').textContent();
  ok(/4\.9[5-9] km|5\.0[0-2] km/.test(statsText), `geo.wasm geodesic distance ≈ 4.98 km (${statsText})`);
  ok(/10 min/.test(statsText), `waiting time = 10 min (${statsText})`);
  const dayFareStr = await ph.locator('.fm-big').textContent();
  const dayFare = parseFloat(dayFareStr.replace(/[^0-9.]/g, ''));
  ok(dayFare >= 78 && dayFare <= 82, `day fare ≈ ₹79.7 (got ${dayFareStr})`);

  // Night fare toggle (+50%): ~₹79.7 * 1.5 ≈ ₹119.5
  await ph.locator('.switch').click();
  ok(await ph.locator('.fm-pill').isVisible(), 'night fare pill shown when active');
  const nightFareStr = await ph.locator('.fm-big').textContent();
  const nightFare = parseFloat(nightFareStr.replace(/[^0-9.]/g, ''));
  ok(nightFare >= 117 && nightFare <= 123, `night fare +50% ≈ ₹119.5 (got ${nightFareStr})`);
  await ph.locator('.switch').click(); // back to day

  // Compare with driver's meter: close match vs inflated
  const drvIn = ph.getByRole('spinbutton', { name: 'Driver’s meter reading' });
  await drvIn.fill('82');
  ok(await ph.locator('.fm-compare-out .note-ok').isVisible(), '₹82 vs ~₹80 shows close-match ok note');
  await drvIn.fill('140');
  ok(await ph.locator('.fm-compare-out .note-warn').isVisible(), '₹140 vs ~₹80 shows overcharge warning');

  // Pause -> Resume -> End ride -> Copy breakdown
  await ph.getByRole('button', { name: 'Pause', exact: true }).click();
  ok(await ph.getByRole('button', { name: 'Resume', exact: true }).isVisible(), 'Pause switches button to Resume');
  await ph.getByRole('button', { name: 'Resume', exact: true }).click();
  await ph.getByRole('button', { name: 'End ride', exact: true }).click();
  ok(await ph.getByRole('button', { name: 'Start ride', exact: true }).isVisible(), 'End ride restores Start ride');
  await ph.getByRole('button', { name: 'Copy breakdown', exact: true }).click();
  const copied = await ph.evaluate(() => navigator.clipboard.readText());
  ok(/Auto & Taxi Fare Estimate/.test(copied) && /Driver’s meter/.test(copied), 'Copy breakdown copies receipt text');

  // Manual distance & waiting check
  await ph.getByRole('spinbutton', { name: 'Check distance' }).fill('6');
  await ph.getByRole('spinbutton', { name: 'Check waiting minutes' }).fill('10');
  ok(/₹95/.test(await ph.locator('.fm-sim-out').textContent()), 'manual 6 km + 10 min wait = ₹30 + ₹60 + ₹5 = ₹95');

  // ---- 3. Custom city tariff + bookmarkable link round-trip (zero localStorage) ----
  await ph.getByRole('textbox', { name: 'Tariff label (optional)' }).fill('Airport Cab');
  await ph.getByRole('textbox', { name: 'Currency symbol' }).fill('$');
  await ph.getByRole('radio', { name: 'miles' }).click();
  await ph.getByRole('spinbutton', { name: 'Base / minimum fare' }).fill('5');
  await ph.getByRole('spinbutton', { name: 'Rate per extra km or mile' }).fill('3');
  await ph.getByRole('button', { name: 'Copy link for this tariff', exact: true }).click();
  const tariffUrl = await ph.evaluate(() => navigator.clipboard.readText());
  ok(/#\/faremeter\?/.test(tariffUrl) && /u=mi/.test(tariffUrl), `Copy link produces #/faremeter?… (${tariffUrl})`);

  const restored = await newPage({ ...devices['Pixel 7'] });
  await restored.goto(tariffUrl);
  await restored.locator('.fm-big').waitFor();
  ok(/\$5/.test(await restored.locator('.fm-big').textContent()), 'bookmark link restores $5 base fare');
  ok(/Airport Cab/.test(await restored.locator('.fm-badge').textContent()), 'bookmark link restores tariff label');
  ok(!restored.errors.length, `restored tariff page clean ${restored.errors.join(' | ')}`);

  // Reset & leave
  await ph.getByRole('button', { name: 'Reset', exact: true }).click();
  ok(/0\.00 mi/.test(await ph.locator('.fm-stats').textContent()), 'Reset clears distance to 0.00');
  await ph.goto(`${base}#/`);
  await ph.locator('.tile').first().waitFor();
  ok(!ph.errors.length, `ride & leave clean ${ph.errors.join(' | ')}`);

  // ---- 4. Missing Geolocation API ----
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/faremeter`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support location/i.test(await none.locator('.note-warn').first().textContent()), 'missing Geolocation shows sorry note');

  // ---- 5. WCAG 2.2 A/AA & geometry both themes ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/faremeter`);
    await ax.locator('.fm-big').waitFor();
    await ax.locator('.switch').click(); // activate night pill too
    await ax.getByRole('spinbutton', { name: 'Driver’s meter reading' }).fill('100');
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `mobile ${scheme}`);
  }

  // ---- 6. Phone layout check ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'faremeter', { ready: '.fm-big', buttons: ['Start ride'] });
};
