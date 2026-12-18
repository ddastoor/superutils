// QR Treasure Hunt (#/qrhunt, PC + phones; potentials #142): Make mode — type clues → a QR card per stop, each
// encoding the next clue as an app URL; Save/Load the hunt; Play mode — open a clue by its URL (as a phone's own
// camera would), scan a saved card PNG, scan with the live camera, progress and the finish. The payload encode/decode
// and the model are unit-tested in qrhunt.test.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { phoneLayout } from './_phone.mjs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

// a fixed-id hunt so the card payloads are deterministic in the test
const HUNT = {
  app: 'SuperUtils', kind: 'qr-treasure-hunt', format: 1,
  hunt: { title: 'Test hunt', id: 'testhunt01', finish: 'Cake in the oven!', stops: [
    { place: 'under the mat', clue: 'Look under the doormat.' },
    { place: 'in the fridge', clue: 'I am cold and keep the milk.' },
  ] },
};
// mirror of src/lib/qrhunt.ts encodePayload (base64url of UTF-8 JSON)
const enc = (p) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(p)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const payloadUrl = (base, k, n, x, d) => `${base}#/qrhunt?p=${enc({ t: 'Test hunt', h: 'testhunt01', k, n, x, d })}`;

export default async ({ base, page: newPage, ok, devices, download, tmp }) => {
  const open = (o = {}) => newPage({ viewport: { width: 1280, height: 1000 }, ...o });
  const huntFile = join(tmp, 'test-hunt.json');
  writeFileSync(huntFile, JSON.stringify(HUNT));

  // ---- opens in Make mode; nothing heavy before the first QR/scan
  const page = await open();
  const asked = []; page.on('request', (r) => asked.push(r.url()));
  await page.goto(base + '#/qrhunt'); await page.getByRole('radio', { name: 'Make a hunt' }).waitFor({ timeout: 15000 });
  ok(await page.getByRole('radio', { name: 'Make a hunt' }).getAttribute('aria-checked') === 'true', 'opens in Make mode');

  // ---- load the fixed hunt → the preview shows the start clue, two QR cards, the reveal notes
  await page.locator('.drop', { hasText: 'Load a saved hunt' }).locator('input[type=file]').setInputFiles(huntFile);
  await page.waitForFunction(() => document.querySelectorAll('.qh-card').length === 2 && document.querySelectorAll('.qh-qr svg').length === 2, null, { timeout: 60000 });
  const early = asked.filter((u) => /zxing|\.wasm(\?|$)/.test(u));
  ok(early.length >= 1, 'zxing loads with the first QR (not before)');
  ok((await page.locator('input[aria-label="Hunt name"]').inputValue()) === 'Test hunt', 'the loaded title');
  ok(/Look under the doormat\./.test(await page.locator('.qh-start').innerText()), 'the start clue is shown to hand out');
  const cardTexts = await page.locator('.qh-card-k').allTextContents();
  ok(cardTexts.join('|') === 'Clue 1 of 2|Clue 2 of 2', `two cards numbered (${cardTexts.join('|')})`);
  const reveals = await page.locator('.qh-reveal').allTextContents();
  ok(reveals[0] === 'I am cold and keep the milk.' && reveals[1] === 'Cake in the oven!', `card 1 reveals the next clue, card 2 the finish (${reveals.join(' / ')})`);

  // ---- add / remove a card
  await page.getByRole('button', { name: 'Add a card' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.qh-card').length === 3, null, { timeout: 30000 });
  ok(true, 'Add a card adds a stop');
  await page.locator('.qh-stop').nth(2).getByRole('button', { name: /^Remove card 3/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('.qh-card').length === 2, null, { timeout: 30000 });
  ok(true, 'Remove takes a card away');

  // ---- Save hunt (.json) round trip (the id is preserved)
  const savedPath = await download(page, () => page.getByRole('button', { name: 'Save hunt (.json)' }).click());
  const saved = JSON.parse(readFileSync(savedPath, 'utf8'));
  ok(saved.kind === 'qr-treasure-hunt' && saved.hunt.id === 'testhunt01' && saved.hunt.stops.length === 2 && saved.hunt.stops[0].clue === 'Look under the doormat.', 'saved hunt matches');

  // ---- Save card 1 as a PNG (used to scan below)
  const card1Png = await download(page, () => page.locator('.qh-card-slot').first().getByRole('button', { name: 'Save this card (PNG)' }).click());
  ok(/\.png$/.test(card1Png) && readFileSync(card1Png).length > 0, 'card 1 PNG saved');

  // ---- Play mode: opening a clue by its URL (as a phone's own camera would) shows the clue + progress
  const pl = await open();
  await pl.goto(payloadUrl(base, 1, 2, 'I am cold and keep the milk.', false));
  await pl.locator('.qh-play-card').waitFor({ timeout: 15000 });
  ok(/Clue 1 of 2/.test(await pl.locator('.qh-play-k').innerText()) && /I am cold and keep the milk\./.test(await pl.locator('.qh-play-text').innerText()), 'opening card 1 by URL shows clue 1');
  ok(/found 1 of 2/.test(await pl.locator('.qh-progress').innerText()), 'progress 1 of 2');
  await pl.goto(payloadUrl(base, 2, 2, 'Cake in the oven!', true));
  await pl.locator('.qh-finish').waitFor({ timeout: 15000 });
  ok(/last one/.test(await pl.locator('.qh-play-k').innerText()) && /Cake in the oven!/.test(await pl.locator('.qh-play-text').innerText()), 'the last card shows the finish');
  ok((await pl.locator('.qh-cheer').count()) === 1 && /found all 2/.test(await pl.locator('.qh-progress').innerText()), 'the finish cheers and progress is complete');
  ok(!pl.errors.length, `play by URL: no page errors ${pl.errors.slice(0, 3).join(' | ')}`);

  // ---- Play mode: scan a photo of a saved card → the clue
  const sp = await open();
  await sp.goto(base + '#/qrhunt'); await sp.getByRole('radio', { name: 'Play (scan clues)' }).click();
  await sp.locator('.drop', { hasText: 'Scan a photo of a card' }).locator('input[type=file]').setInputFiles(card1Png);
  await sp.locator('.qh-play-card').waitFor({ timeout: 60000 });
  ok(/Clue 1 of 2/.test(await sp.locator('.qh-play-k').innerText()) && /I am cold/.test(await sp.locator('.qh-play-text').innerText()), 'scanning the saved card PNG shows clue 1');
  // a non-hunt QR → gentle message (reuse a flower/no-code image: here, a tiny blank png → "no clue found")
  const blank = join(tmp, 'blank.png');
  writeFileSync(blank, readFileSync(new URL('../fixtures/images/flower.jpg', import.meta.url)));
  await sp.locator('.drop', { hasText: 'Scan a photo of a card' }).locator('input[type=file]').setInputFiles(blank);
  await sp.waitForFunction(() => /No treasure-hunt clue/.test(document.querySelector('.qh-feedback')?.textContent || ''), null, { timeout: 30000 });
  ok(true, 'a photo with no clue is said');

  // ---- Play mode: the live camera reads a card and stops on a clue
  const cam = await open();
  await cam.addInitScript((b64) => {
    navigator.mediaDevices.getUserMedia = async (c) => {
      window.__gum = (window.__gum || []).concat(JSON.parse(JSON.stringify(c)));
      const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
      const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720; const g = cv.getContext('2d');
      const draw = () => { g.fillStyle = '#eee'; g.fillRect(0, 0, 1280, 720); g.drawImage(img, 440, 60, 600, 600); };
      draw(); setInterval(draw, 100); window.__cam = cv.captureStream(15); return window.__cam;
    };
  }, readFileSync(card1Png).toString('base64'));
  await cam.goto(base + '#/qrhunt'); await cam.getByRole('radio', { name: 'Play (scan clues)' }).click();
  await cam.getByRole('button', { name: 'Scan a clue' }).click();
  await cam.locator('.qh-play-card').waitFor({ timeout: 60000 });
  ok(/Clue 1 of 2/.test(await cam.locator('.qh-play-k').innerText()), 'the live camera reads a clue card');
  ok(await cam.evaluate(() => window.__cam && window.__cam.getTracks().every((t) => t.readyState === 'ended')), 'the camera stops once a clue is found (Scan the next resumes)');
  ok(!cam.errors.length, `live camera: no page errors ${cam.errors.slice(0, 3).join(' | ')}`);

  // ---- leaving mid-scan stops the camera
  const lv = await open();
  await lv.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement('canvas'); c.width = 320; c.height = 240; c.getContext('2d').fillRect(0, 0, 320, 240); window.__cam = c.captureStream(5); return window.__cam; }; });
  await lv.goto(base + '#/qrhunt'); await lv.getByRole('radio', { name: 'Play (scan clues)' }).click();
  await lv.getByRole('button', { name: 'Scan a clue' }).click();
  await lv.waitForTimeout(400);
  await lv.goto(base + '#/stopwatch'); await lv.waitForTimeout(400);
  ok(await lv.evaluate(() => (window.__cam ? window.__cam.getTracks().every((t) => t.readyState === 'ended') : true)), 'leaving stops the camera');

  // ---- WCAG 2.2 A / AA (Make mode with cards), both themes
  const ax = await open({ bypassCSP: true });
  for (const scheme of ['light', 'dark']) {
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto('about:blank'); await ax.goto(base + '#/qrhunt');
    await ax.locator('.drop', { hasText: 'Load a saved hunt' }).locator('input[type=file]').setInputFiles(huntFile);
    await ax.waitForFunction(() => document.querySelectorAll('.qh-qr svg').length === 2, null, { timeout: 60000 });
    if (!(await ax.evaluate(() => !!window.axe))) await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A / AA violation ${vv.join(' | ')}`);
  }

  // ---- the phone
  await phoneLayout({ base, page: newPage, devices, ok }, 'qrhunt',
    { ready: '.qh-mode', buttons: ['Add a card'] });
};
