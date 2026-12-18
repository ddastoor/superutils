// Lightning Distance (#/lightning, PC + mobile; potentials #172): tap at the flash, tap at the thunder → the distance
// (the gap × the speed of sound). The reckoning is unit-tested in lightning.test.mjs; here we drive the two taps with a
// real wait and check the flow, the strikes list, the trend, the danger note and the temperature.
import { phoneLayout } from './_phone.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const metres = (s) => { const m = /(\d+(?:\.\d+)?)\s*(km|m)\b/.exec(s); return m ? (m[2] === 'km' ? parseFloat(m[1]) * 1000 : parseFloat(m[1])) : NaN; };

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;

  const p = await newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  await p.goto(`${base}#/lightning`);
  const tap = p.locator('.lt-tap');
  await tap.waitFor();
  ok(/see the flash/i.test(await tap.textContent()), 'starts with "I see the flash"');
  ok((await p.locator('.lt-dist').textContent()) === '—', 'no distance yet');

  // ---- a strike: flash, ~1 s, thunder
  await tap.click();
  ok(/hear the thunder/i.test(await tap.textContent()), 'after the flash the button becomes "I hear the thunder"');
  await p.waitForTimeout(1000);
  await tap.click();
  ok(/see the flash/i.test(await tap.textContent()), 'after the thunder it resets to "I see the flash"');
  const d1 = metres(await p.locator('.lt-dist').textContent());
  ok(d1 > 150 && d1 < 900, `a ~1 s gap gives a plausible distance (${await p.locator('.lt-dist').textContent()})`);
  ok(/mi$/.test(await p.locator('.lt-miles').textContent()), 'the distance is also shown in miles');
  ok((await p.locator('.lt-row').count()) === 1, 'one strike in the list');
  ok(/within .*seconds|striking range|go indoors/i.test(await p.locator('.lt-danger').textContent()), 'a close strike shows the 30-30 danger note');

  // ---- a second, further strike → the trend says receding
  await tap.click();
  await p.waitForTimeout(1900);
  await tap.click();
  ok((await p.locator('.lt-row').count()) === 2, 'two strikes listed');
  const trendTxt = await p.locator('.lt-trend').textContent();
  ok(/away|closer|distance/i.test(trendTxt), `the trend is shown with two strikes (${trendTxt})`);

  // ---- copy the strikes
  await p.getByRole('button', { name: 'Copy the strikes', exact: true }).click();
  await p.waitForTimeout(80);
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  ok(/\bm\b|\bkm\b/.test(clip) && clip.split('\n').length === 2, `Copy gives the two strikes (${clip.replace(/\n/g, ' | ')})`);

  // ---- the temperature changes the speed of sound shown
  const speedBefore = await p.locator('.lt-speed').textContent();
  await p.locator('input[type=range]').first().evaluate((el) => { el.value = '40'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  ok((await p.locator('.lt-speed').textContent()) !== speedBefore && /\d+ m\/s/.test(await p.locator('.lt-speed').textContent()), 'changing the temperature changes the shown speed of sound');

  // ---- start over clears the strikes
  await p.getByRole('button', { name: 'Start over', exact: true }).click();
  ok((await p.locator('.lt-row').count()) === 0, 'Start over empties the list');
  ok(!p.errors.length, `no page errors ${p.errors.join(' | ')}`);

  // ---- WCAG 2.2 A / AA, both themes
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/lightning`); await ax.locator('.lt-tap').waitFor();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'lightning', { ready: '.lt-tap', buttons: [] });
};
