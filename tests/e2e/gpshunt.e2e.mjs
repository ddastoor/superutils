// GPS Treasure Hunt (#/gpshunt, Mobile only; potentials #239): the organiser marks spots (GPS-averaged) with clues and
// seals them into one encrypted link / QR (libsodium.js in the crypto worker); players open it with the password and are
// led spot to spot by "warmer / colder" and an arrow (geo.wasm's g_inverse + the compass); a clue opens within 12 m.
// The hunt model, the bands and the link payload are unit-tested in gpshunt.test.mjs; here the whole round trip runs in
// the browser — real encrypt, real decrypt, real QR decode — with Playwright driving the GPS and the compass.
import { phoneLayout } from './_phone.mjs';
import { mobileOnlyOnDesktop } from './_mobileonly.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const PERMS = ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer', 'clipboard-read', 'clipboard-write'];
const S1 = { latitude: 12.9716, longitude: 77.5946 };
const S2 = { latitude: 12.9726, longitude: 77.5946 }; // ~111 m north of S1
const FAR = { latitude: 12.9606, longitude: 77.5946 }; // ~1.2 km south — the player starts here, not on a spot

export default async (ctx) => {
  const { base, page: newPage, ok, devices, download } = ctx;

  // ---- desktop: the "made for phones" note
  await mobileOnlyOnDesktop(ctx, 'gpshunt');

  // ================================================================ MAKE a hunt
  const mk = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { ...S1, accuracy: 5 } });
  await mk.addInitScript(() => { try { Object.defineProperty(navigator, 'share', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await mk.goto(`${base}#/gpshunt`);
  await mk.locator('.gh-spots').waitFor();
  ok(await mk.getByRole('radio', { name: 'Make a hunt' }).isVisible(), 'opens on Make a hunt');

  const markSpot = async (n, at) => {
    await mk.context().setGeolocation({ ...at, accuracy: 5 });
    await mk.locator('.gh-spot').nth(n).getByRole('button', { name: /Mark here|Re-mark here/ }).click();
    for (let i = 0; i < 5; i++) { await mk.context().setGeolocation({ ...at, accuracy: 5 }); await mk.waitForTimeout(90); }
    await mk.locator('.gh-spot').nth(n).locator('.gh-spot-status.ok').waitFor({ timeout: 6000 });
  };

  // spot 1
  await markSpot(0, S1);
  ok(/marked/.test(await mk.locator('.gh-spot').nth(0).locator('.gh-spot-status').textContent()), 'spot 1 is marked after averaging GPS fixes');
  await mk.getByPlaceholder('The clue that opens when players reach this spot…').first().fill('Look under the mango tree.');

  // spot 2
  await mk.getByRole('button', { name: 'Add a spot' }).click();
  await markSpot(1, S2);
  await mk.locator('.gh-spot').nth(1).locator('.textarea').fill('Behind the blue pot — the treasure!');
  ok((await mk.locator('.gh-spot').count()) === 2, 'two spots');

  // the password (typed twice)
  await mk.locator('input[aria-label="Password"]').fill('acorn');
  await mk.locator('input[aria-label="Repeat password"]').fill('acorn');

  // make it → the sealed link + QR
  await mk.getByRole('button', { name: 'Make the hunt' }).click();
  await mk.locator('.gh-makeout .note-ok').waitFor({ timeout: 20000 });
  const link = await mk.locator('.gh-makeout textarea').inputValue();
  ok(/#\/gpshunt\?h=[A-Za-z0-9\-_]{40,}/.test(link), `Make produces a sealed #/gpshunt?h=… link (${link.slice(0, 60)}…)`);
  await mk.locator('.gh-qr-img').waitFor({ timeout: 10000 });
  ok(await mk.locator('.gh-qr-img').isVisible(), 'the hunt QR is drawn');
  ok(!mk.errors.length, `Make is clean ${mk.errors.join(' | ')}`);

  // save the QR PNG (to scan it back later)
  const qrPath = await download(mk, () => mk.getByRole('button', { name: 'Save QR (PNG)' }).click());

  // ================================================================ PLAY via the link
  const play = async (geo) => {
    const p = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { ...geo, accuracy: 5 } });
    await p.addInitScript(() => { try { Object.defineProperty(navigator, 'share', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
    return p;
  };
  const pg = await play(FAR); // start away from the spots, so the guide shows before we walk onto spot 1
  await pg.goto(link);
  // a link opens straight on the "enter the password" step
  await pg.getByRole('button', { name: 'Open the hunt', exact: true }).waitFor({ timeout: 8000 });
  ok(await pg.getByRole('radio', { name: 'Play' }).isVisible(), 'a hunt link opens in Play mode');

  // wrong password → it stays on the ask step (wait for the decrypt attempt to finish — the button un-busies)
  const notBusy = () => pg.waitForFunction(() => { const b = [...document.querySelectorAll('button')].find((x) => /Open the hunt/.test(x.textContent || '')); return b && !b.disabled && !b.classList.contains('busy'); }, null, { timeout: 20000 });
  await pg.locator('input[aria-label="Password"]').fill('wrong');
  await pg.getByRole('button', { name: 'Open the hunt', exact: true }).click();
  await notBusy();
  ok(await pg.getByRole('button', { name: 'Open the hunt', exact: true }).isVisible(), 'a wrong password keeps you on the password step');

  // right password → the guide
  await pg.locator('input[aria-label="Password"]').fill('acorn');
  await pg.getByRole('button', { name: 'Open the hunt', exact: true }).click();
  await pg.locator('.gh-guide').waitFor({ timeout: 20000 });
  ok(/Spot 1 of 2/.test(await pg.locator('.gh-find').textContent()), 'the hunt opens and leads to spot 1 of 2');

  // stand far from spot 1 → cold; the arrow turns with the compass
  await pg.context().setGeolocation({ latitude: 12.9606, longitude: 77.5946, accuracy: 5 }); // ~1.2 km south
  await pg.waitForTimeout(250);
  ok(/Cold|Cool/.test(await pg.locator('.gh-band').textContent()), `far away → a cold band (${await pg.locator('.gh-band').textContent()})`);
  const evName = await pg.evaluate(() => ('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'));
  await pg.evaluate(([n]) => dispatchEvent(Object.assign(new Event(n), { absolute: true, alpha: 180, beta: 0, gamma: 0 })), [evName]);
  await pg.waitForTimeout(120);
  ok(await pg.locator('.gh-arrow').evaluate((d) => getComputedStyle(d).visibility === 'visible'), 'with a compass reading the arrow shows');

  // walk onto spot 1 → found, the clue opens
  await pg.context().setGeolocation({ ...S1, accuracy: 4 });
  await pg.waitForTimeout(300);
  await pg.locator('.gh-found').waitFor({ timeout: 4000 });
  ok(/mango tree/.test(await pg.locator('.gh-cluetext').textContent()), `reaching spot 1 opens its clue (${await pg.locator('.gh-cluetext').textContent()})`);

  // on to spot 2 → found → the hunt completes
  await pg.getByRole('button', { name: /Next spot/ }).click();
  await pg.locator('.gh-find').waitFor();
  ok(/Spot 2 of 2/.test(await pg.locator('.gh-find').textContent()), 'Next spot leads to spot 2 of 2');
  await pg.context().setGeolocation({ ...S2, accuracy: 4 });
  await pg.waitForTimeout(300);
  await pg.locator('.gh-cheer').waitFor({ timeout: 4000 });
  ok(/treasure|Behind the blue pot/.test(await pg.locator('.gh-cluetext').textContent()) && /complete/i.test(await pg.locator('.gh-cheer').textContent()), 'reaching the last spot finishes the hunt');
  ok(!pg.errors.length, `Play is clean ${pg.errors.join(' | ')}`);

  // ================================================================ load by scanning the saved QR photo
  const sc = await play(S1);
  await sc.goto(`${base}#/gpshunt`);
  await sc.getByRole('radio', { name: 'Play' }).click();
  await sc.locator('input[type=file]').first().setInputFiles(qrPath);
  await sc.getByRole('button', { name: 'Open the hunt', exact: true }).waitFor({ timeout: 10000 });
  ok(true, 'scanning a photo of the hunt QR loads it (the password step appears)');

  // ================================================================ paste the link
  const ps = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { ...S1, accuracy: 5 } });
  await ps.goto(`${base}#/gpshunt`);
  await ps.getByRole('radio', { name: 'Play' }).click();
  await ps.getByPlaceholder('Paste the hunt link here…').fill(link);
  await ps.getByRole('button', { name: 'Open the pasted link' }).click();
  ok(await ps.getByRole('button', { name: 'Open the hunt', exact: true }).isVisible(), 'pasting the link reaches the password step');

  // ================================================================ no Geolocation → the "sorry" note
  const none = await newPage({ ...devices['Pixel 7'] });
  await none.addInitScript(() => { try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => undefined }); } catch { /* ignore */ } });
  await none.goto(`${base}#/gpshunt`);
  await none.locator('.note-warn').first().waitFor();
  ok(/doesn’t support|does not support|support location/i.test(await none.locator('.note-warn').first().textContent()), 'no Geolocation → the "sorry…" note');

  // ================================================================ WCAG 2.2 A / AA, both themes (Make view, and a Play guide)
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], permissions: PERMS, geolocation: { ...FAR, accuracy: 5 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/gpshunt`); await ax.locator('.gh-spots').waitFor();
    await ax.addScriptTag({ content: AXE });
    const v1 = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!v1.length, `${scheme} theme (Make): no WCAG 2.2 A / AA violation ${v1.join(' | ')}`);
    // the play guide
    await ax.goto(link); await ax.getByRole('button', { name: 'Open the hunt', exact: true }).waitFor({ timeout: 8000 });
    await ax.locator('input[aria-label="Password"]').fill('acorn');
    await ax.getByRole('button', { name: 'Open the hunt', exact: true }).click();
    await ax.locator('.gh-guide').waitFor({ timeout: 20000 });
    await ax.addScriptTag({ content: AXE });
    const v2 = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!v2.length, `${scheme} theme (Play guide): no WCAG 2.2 A / AA violation ${v2.join(' | ')}`);
  }

  // ================================================================ phone layout
  await phoneLayout({ base, page: newPage, devices, ok }, 'gpshunt', { ready: '.gh-spots', buttons: ['Make the hunt'] });
};
