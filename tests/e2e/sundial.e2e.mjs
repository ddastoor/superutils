// Solar Time & Sundial Maker (#/sundial, PC + mobile; potentials #245): the sun's own time where you stand, the equation
// of time, and a printable horizontal sundial for a latitude. The sun/EoT reckoning and the dial geometry are unit-tested
// in solar.test.mjs; here we drive the tab — the live readout, the chart, the dial that follows the latitude, the PDF
// (read back by MuPDF), Use-my-location, and the 12/24-hour toggle.
import { phoneLayout } from './_phone.mjs';
import { pdfInfo } from '../lib/pdfcheck.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

export default async (ctx) => {
  const { base, page: newPage, ok, devices, download } = ctx;

  const p = await newPage({ permissions: ['geolocation'], geolocation: { latitude: 51.5074, longitude: -0.1278, accuracy: 20 } });
  await p.goto(`${base}#/sundial`);
  const big = p.locator('.sd-big');
  await big.waitFor();
  // the sun's time now (mathcore loaded)
  await p.waitForFunction(() => { const t = document.querySelector('.sd-big'); return t && t.textContent && t.textContent !== '—'; }, null, { timeout: 15000 });
  ok(/\d:\d\d\s*(am|pm)/i.test(await big.textContent()), `the sun's time shows as a clock (${await big.textContent()})`);
  ok(/your clock says .* the sun says/i.test(await p.locator('.sd-nowcivil').textContent()), 'shows both the clock time and the sun time');
  const eot = await p.locator('.sd-eot').textContent();
  ok(/ahead|behind|almost/.test(eot) && /equation of time [+−]?\d/.test(eot), `the equation of time is shown in words (${eot})`);
  ok(/Sun highest/.test(await p.locator('.sd-rows').textContent()), 'solar-noon row present');
  ok(/Sunrise|stays up|stays down/.test(await p.locator('.sd-rows').textContent()), 'a sunrise/sunset row present');

  // the year chart drew, with a meaningful aria-label
  const chartLbl = await p.locator('.sd-chart').getAttribute('aria-label');
  ok(/equation of time/i.test(chartLbl) && /behind|ahead/.test(chartLbl), `the chart has a descriptive label (${chartLbl?.slice(0, 60)}…)`);
  ok(await p.locator('.sd-chart').evaluate((c) => c.width > 0 && c.height > 0), 'the chart canvas is drawn');

  // the default view is London (set by geolocation on open? no — fields keep the Delhi example until "Use my location")
  ok((await p.locator('input[aria-label=Latitude]').inputValue()) === '28.6139', 'starts at the Delhi example latitude');
  const aim0 = await p.locator('.sd-dialinfo').textContent();
  ok(/Aim the noon line at.*true north/is.test(aim0), 'a northern-hemisphere dial aims the noon line at true north');

  // --- change the latitude → the dial follows ---
  await p.locator('input[aria-label=Latitude]').fill('51.5');
  await p.waitForTimeout(100);
  const info = await p.locator('.sd-dialinfo').textContent();
  ok(/51\.5/.test(info) && /Gnomon.*51\.5°/s.test(info), `the gnomon angle equals the latitude (${/Gnomon[^·]*51\.5°/s.test(info)})`);
  ok(await p.locator('.sd-dial').evaluate((c) => c.width > 0), 'the dial preview is drawn');

  // --- southern hemisphere: the noon line aims true south, and a near-equator latitude warns ---
  await p.locator('input[aria-label=Latitude]').fill('-33.87');
  await p.waitForTimeout(100);
  ok(/true south/i.test(await p.locator('.sd-dialinfo').textContent()), 'a southern dial aims the noon line at true south');
  await p.locator('input[aria-label=Latitude]').fill('5');
  await p.waitForTimeout(100);
  ok(/crowd together|equatorial/i.test(await p.locator('.sd-dialinfo').textContent()), 'near the equator the flat dial is warned to read poorly');

  // --- Use my location → London ---
  await p.getByRole('button', { name: 'Use my location', exact: true }).click();
  await p.waitForFunction(() => document.querySelector('input[aria-label=Latitude]')?.value?.startsWith('51.5'), null, { timeout: 10000 });
  ok((await p.locator('input[aria-label=Longitude]').inputValue()).startsWith('-0.1'), 'Use my location fills in the longitude');
  ok(/Located:/.test(await p.locator('.sd-locstatus').textContent()), 'the location status is shown');
  // the WMM declination note loads once a real location is set (deferred, so geo.wasm is not an open download)
  await p.waitForFunction(() => /declination/i.test(document.querySelector('.sd-dialinfo')?.textContent || ''), null, { timeout: 10000 });
  ok(/turn .*(west|east).*from the compass/i.test(await p.locator('.sd-dialinfo').textContent()), 'the true-north declination note appears after setting a location');

  // --- 24-hour toggle ---
  const before = await big.textContent();
  await p.getByRole('button', { name: '24-hour', exact: true }).click();
  await p.waitForTimeout(50);
  const after = await big.textContent();
  ok(!/am|pm/i.test(after) && /^\d{1,2}:\d\d$/.test(after.trim()), `24-hour drops am/pm (${before} → ${after})`);

  // --- Save the sundial PDF, read it back with MuPDF ---
  // back to a known northern latitude for the readback
  await p.getByRole('button', { name: '12-hour', exact: true }).click();
  await p.locator('input[aria-label=Latitude]').fill('28.61');
  await p.locator('input[aria-label=Longitude]').fill('77.21');
  await p.waitForTimeout(150);
  const pdf = await download(p, () => p.getByRole('button', { name: 'Save the sundial (PDF)', exact: true }).click());
  const bytes = readFileSync(pdf);
  ok(bytes.slice(0, 5).toString() === '%PDF-' && bytes.length > 3000, `a valid PDF was saved (${bytes.length} bytes)`);
  const info2 = await pdfInfo(pdf);
  ok(info2.pages === 1, 'the sundial PDF is one page');
  ok(Math.abs(info2.list[0].w - 595) < 3 && Math.abs(info2.list[0].h - 842) < 3, `A4 portrait (${info2.list[0].w}×${info2.list[0].h} pt)`);
  const txt = info2.list[0].text;
  ok(/Horizontal sundial/i.test(txt), 'the PDF is titled "Horizontal sundial"');
  ok(/28\.6/.test(txt), 'the PDF names the latitude');
  ok(/\b12\b/.test(txt) && /\bnoon line\b/i.test(txt), 'the PDF has the hour labels and the noon line');
  ok(/Gnomon/i.test(txt) && /true north/i.test(txt), 'the PDF has the gnomon template and the true-north note');
  ok(/Saved sundial-28\.6N\.pdf/.test(await p.locator('.sd-saved').textContent()), 'the saved note names the file');

  ok(!p.errors.length, `no page errors ${p.errors.join(' | ')}`);

  // ---- WCAG 2.2 A / AA, both themes ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/sundial`); await ax.locator('.sd-big').waitFor();
    await ax.waitForFunction(() => document.querySelector('.sd-big')?.textContent !== '—', null, { timeout: 15000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'sundial', { ready: '.sd-big', buttons: ['Save the sundial (PDF)'] });
};
