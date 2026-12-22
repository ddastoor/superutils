// Text-to-Speech, "Offline on this PC" (PC only; upgraded 22 Dec 2026):
// Verifies lazy loading, fast no-account Indian starter pack default, 1-click Curated Voice Packs, quick filter chips
// (No account needed, Fast on CPU, Open licence, Selected only), accent-tab counts, Clear all & Reset defaults,
// localStorage persistence across reload, speed sync with word-count readout, output format (MP3+WAV / MP3 only / WAV only),
// bitrate (64/128/192 kbps) & peak volume normalization in decoded Linux (.sh) & Windows (.cmd) scripts, bash -n syntax,
// ASCII/CRLF Windows check, speak-again + listen.html hooks, Linux Copy command & Inspect script preview, upgraded Indian
// accent ranking dialog (sex/fast/search filters), WCAG 2.2 A/AA light & dark, split-screen geometry, and phone exclusion.
import { readFileSync } from 'node:fs';
import { spawnSync } from '../lib/child.mjs';

const CAT = JSON.parse(readFileSync(new URL('../../src/lib/offline-tts/catalogue.json', import.meta.url), 'utf8'));
const SEX = new Map(CAT.voices.map((v) => [v.id, v.sex]));
const inGroup = (g) => CAT.voices.filter((v) => v.group === g).length;

const dec = (s) => Buffer.from(s.replace(/\s+/g, ''), 'base64').toString('utf8');
const jobOfSh = (sh) => JSON.parse(dec(sh.split(`<<'SUPERUTILS_JOB'\n`)[1].split('\nSUPERUTILS_JOB\n')[0]));
const jobOfCmd = (cmd) => JSON.parse(dec(/job\.json'\), \[Convert\]::FromBase64String\('([A-Za-z0-9+/=]+)'\)/.exec(cmd)[1]));

export default async ({ base, page: newPage, ok, download, devices }) => {
  const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (${JSON.stringify(a)})`);
  const page = await newPage({ viewport: { width: 1280, height: 1000 } });
  const reqs = [];
  page.on('request', (r) => reqs.push(r.url()));
  await page.goto(`${base}#/tts`);
  await page.getByLabel('Text to read').waitFor();
  ok(!reqs.some((u) => /tts-offline/.test(u)), 'the offline mode is not fetched with the tab');
  const TEXT = 'Offline speech test. Sagar Chakraborty met Dr. Rao in Bengaluru — ₹500, “quotes”, $HOME and `id`.';
  await page.getByLabel('Text to read').fill(TEXT);
  const before = reqs.length;
  await page.getByRole('radio', { name: 'Offline on this PC' }).click();
  await page.locator('.otts-list .otts-voice').first().waitFor();
  ok(await page.locator('.actions').getByRole('button', { name: 'Speak' }).isHidden(), 'offline: the browser’s Speak button is hidden');
  ok(reqs.slice(before).every((u) => u.startsWith(base.replace(/#.*$/, '')) && /\.(js|css)(\?|$)/.test(u)), `offline: only the mode’s own code and CSS are fetched (${reqs.slice(before).map((u) => u.split('/').pop()).join(', ')})`);

  // ---- 1. Fresh visit default: Fast, no-account Indian starter pack (~616 MB, zero HF account note) ----
  const n = async () => page.locator('.otts-list .otts-voice').count();
  eq(await n(), inGroup('in'), `the Indian group lists all ${inGroup('in')} Indian voices of the catalogue`);
  const ticked = () => page.locator('.otts-list input:checked').evaluateAll((els) => els.map((e) => e.value));
  eq((await ticked()).sort(), ['goonj-en-arjun', 'goonj-en-priya', 'indictiny-female', 'melo-en-india'], 'fresh visit ticks 4 fast no-account Indian starters');
  ok(/4 voices chosen · 3 models, 617 MB/.test(await page.locator('.otts-summary').innerText()), `fast default summary: 4 voices, 3 models, 617 MB (${await page.locator('.otts-summary').innerText()})`);
  ok(await page.getByText('ai4bharat/indic-parler-tts is free').count() === 0, 'fresh visit needs no Hugging Face account');
  ok(/Estimated synthesis for/.test(await page.locator('.otts-est').innerText()), 'shows CPU/GPU synthesis time estimate for the pasted text');

  // ---- 2. Curated Quick Packs (Studio Indian enables Indic Parler + HF account note; Best US & UK switches packs) ----
  await page.getByRole('button', { name: 'Studio Indian (HF account)' }).click();
  eq((await ticked()).sort(), ['goonj-en-arjun', 'goonj-en-priya', 'indic-parler-mary', 'indic-parler-thoma'], 'Studio Indian pack picks Indic Parler + goonj');
  ok(await page.getByText('ai4bharat/indic-parler-tts is free, but Hugging Face asks for an account first').isVisible(), 'Studio Indian pack shows the Hugging Face account note');

  await page.getByRole('button', { name: 'Fast Indian (no account)' }).click();
  eq((await ticked()).sort(), ['goonj-en-arjun', 'goonj-en-priya', 'indictiny-female', 'melo-en-india'], 'Fast Indian pack restores fast no-account starters');

  // ---- 3. Quick filter chips (No account needed, Fast on CPU, Open licence, Selected only) + Search ----
  await page.getByRole('radio', { name: /^All$/ }).click();
  eq(await n(), CAT.voices.length, `All: ${CAT.voices.length} voices`);
  await page.getByRole('button', { name: 'No account needed' }).click();
  const noAccN = await n();
  ok(noAccN < CAT.voices.length && noAccN > 1000, `No account needed hides gated models (${noAccN} of ${CAT.voices.length})`);
  await page.getByRole('button', { name: 'Fast on CPU' }).click();
  const fastN = await n();
  ok(fastN < noAccN && fastN > 50, `Fast on CPU hides large slow models (${fastN} voices)`);
  await page.getByRole('button', { name: 'Open licence' }).click();
  const openN = await n();
  ok(openN <= fastN && openN > 20, `Open licence hides personal-use models (${openN} voices)`);
  // Turn those 3 filters back off, test Selected only
  await page.getByRole('button', { name: 'No account needed' }).click();
  await page.getByRole('button', { name: 'Fast on CPU' }).click();
  await page.getByRole('button', { name: 'Open licence' }).click();
  await page.getByRole('button', { name: /^Selected only/ }).click();
  eq(await n(), 4, 'Selected only shows exactly the 4 ticked voices');
  await page.getByRole('button', { name: /^Selected only/ }).click();

  await page.getByLabel('Engine').selectOption('pocket');
  const pocketN = CAT.voices.filter((v) => CAT.models[v.model].engine === 'pocket').length;
  eq(await n(), pocketN, `Pocket TTS: ${pocketN} voices`);
  await page.getByLabel('Engine').selectOption('');
  await page.getByLabel('Voices to show').selectOption('f');
  await page.getByLabel('Search the voices').fill('indian');
  await page.waitForTimeout(120);
  const women = await page.locator('.otts-list .otts-voice input').evaluateAll((els) => els.map((e) => e.value));
  ok(women.length >= 3 && women.every((id) => SEX.get(id) === 'f'), `women, "indian": ${women.length} voices, all women`);
  await page.getByLabel('Search the voices').fill('zzzz');
  await page.waitForTimeout(120);
  ok(await page.getByText('No voice matches.').isVisible(), 'a search that finds nothing says so');
  await page.getByLabel('Search the voices').fill('');
  await page.getByLabel('Voices to show').selectOption('');

  // ---- 4. Chip remove, adding a voice, output format/bitrate/normalization & Linux script ----
  await page.getByRole('button', { name: 'MeloTTS Indian · MeloTTS — remove' }).click().catch(async () => {
    await page.locator('.otts-summary .chip-btn', { hasText: 'MeloTTS' }).click();
  });
  await page.getByLabel('Search the voices').fill('p376');
  await page.waitForTimeout(120);
  await page.locator('.otts-voice input[value="piper-vctk-p376"]').check();
  await page.getByLabel('Search the voices').fill('');

  // Output format -> MP3 only, 192 kbps, normalization ON (default)
  await page.getByRole('radio', { name: 'MP3 only' }).click();
  await page.getByLabel('MP3 bitrate').selectOption('192');
  await page.getByRole('radio', { name: 'Linux' }).click();
  ok(await page.getByRole('button', { name: 'Copy command' }).isVisible(), 'Linux shows Copy command button');

  // Inspect generated script preview drawer
  await page.getByText('Inspect generated script before downloading').click();
  await page.locator('.otts-preview', { hasText: '#!/usr/bin/env bash' }).waitFor({ timeout: 5000 });
  ok((await page.locator('.otts-preview').innerText()).includes('#!/usr/bin/env bash'), 'Inspect script preview displays generated bash script');

  let f = await download(page, () => page.getByRole('button', { name: 'Download the script for Linux (.sh)' }).click());
  ok(f.endsWith('superutils-speech.sh'), 'Linux: superutils-speech.sh');
  const sh = readFileSync(f, 'utf8');
  const syn = spawnSync('bash', ['-n', f], { encoding: 'utf8' });
  ok(syn.status === 0, `bash -n reads it (${syn.stderr.trim()})`);
  ok(sh.includes('https://ddastoor.github.io/superutils/#/tts'), 'Linux script references updated /superutils/ URL');
  ok(sh.includes('speak-again.sh') && sh.includes('listen.html') && sh.includes('--finalize'), 'Linux script includes speak-again.sh reuse and listen.html finalize');
  let job = jobOfSh(sh);
  eq(job.text, TEXT, 'the text inside, untouched');
  eq(job.voices.map((v) => v.id).sort(), ['goonj-en-arjun', 'goonj-en-priya', 'indictiny-female', 'piper-vctk-p376'], 'the ticked voices inside');
  eq([job.mp3, job.wav, job.bitrate, job.normalize, job.speed], [true, false, 192, true, 1], 'Linux job carries MP3-only, 192 kbps, normalize=true, speed 1');

  // ---- 5. Persistence across page reload ----
  await page.reload();
  await page.getByLabel('Text to read').waitFor();
  await page.getByRole('radio', { name: 'Offline on this PC' }).click();
  await page.locator('.otts-list .otts-voice').first().waitFor();
  ok((await page.locator('.otts-summary').innerText()).includes('4 voices chosen') && await page.locator('.otts-summary .chip-btn', { hasText: 'Piper' }).count() === 1, 'persisted voice selection survives reload');
  ok(await page.getByRole('radio', { name: 'MP3 only' }).getAttribute('aria-checked') === 'true', 'persisted MP3-only format survives reload');

  // ---- 6. XTTS-v2 licence gate + Windows script + speed sync + WAV only + normalize OFF ----
  await page.getByLabel('Text to read').fill(TEXT);
  await page.getByLabel('Search the voices').fill('Vinith');
  await page.waitForTimeout(120);
  await page.locator('.otts-voice input[value="xtts-clip-vinith"]').check();
  const dlL = page.getByRole('button', { name: 'Download the script for Linux (.sh)' });
  ok(await dlL.isDisabled(), 'an XTTS-v2 voice: the download waits for its licence');
  await page.getByText('I accept the Coqui Public Model License').click();
  ok(await dlL.isEnabled(), 'licence accepted: the download is back');

  await page.getByRole('radio', { name: 'Windows' }).click();
  await page.getByRole('radio', { name: 'WAV only' }).click();
  ok(await page.getByLabel('MP3 bitrate').isHidden(), 'MP3 bitrate selector hidden in WAV-only mode');
  await page.getByText('Normalize volume across voices').click();
  const sl = page.locator('.card', { hasText: 'Your choice' }).getByLabel('Speed');
  const countBefore = await page.locator('.tool-body .muted.small').nth(1).innerText();
  await sl.fill('0.5');
  const countAfter = await page.locator('.tool-body .muted.small').nth(1).innerText();
  ok(countBefore !== countAfter, `offline speed slider syncs duration readout (${countBefore} -> ${countAfter})`);
  await sl.fill('0.8');

  f = await download(page, () => page.getByRole('button', { name: 'Download the script for Windows (.cmd)' }).click());
  ok(f.endsWith('superutils-speech.cmd'), 'Windows: superutils-speech.cmd');
  const cmd = readFileSync(f, 'latin1');
  ok(/^[\x00-\x7f]*$/.test(cmd) && !/[^\r]\n/.test(cmd) && cmd.startsWith('<# : '), 'ASCII, CRLF, the cmd / PowerShell hybrid');
  ok(cmd.includes('https://ddastoor.github.io/superutils/#/tts') && cmd.includes('speak-again.cmd') && cmd.includes('listen.html'), 'Windows script has /superutils/ URL, speak-again.cmd & listen.html');
  job = jobOfCmd(cmd);
  eq(job.text, TEXT, 'Windows: the text inside, untouched');
  ok(job.voices.some((v) => v.id === 'xtts-clip-vinith' && v.clip?.file?.includes('Vinith')) && job.speed === 0.8 && job.mp3 === false && job.wav === true && job.normalize === false, 'Windows: XTTS clip, speed 0.8, WAV only, normalize off');
  ok(cmd.includes("$env:COQUI_TOS_AGREED = '1'"), 'Windows: XTTS licence setting');

  // ---- 7. Clear all & Reset defaults ----
  await page.getByRole('button', { name: 'Clear all' }).click();
  ok(/No voice chosen yet/.test(await page.locator('.otts-summary').innerText()) && await page.getByRole('button', { name: /Download the script/ }).isDisabled(), 'Clear all empties selection and disables download');
  await page.getByRole('button', { name: 'Reset defaults' }).click();
  ok(/4 voices chosen · 3 models, 617 MB/.test(await page.locator('.otts-summary').innerText()), 'Reset defaults restores fast starter pack');

  // ---- 8. Upgraded Indian accents ranking pop-up (with sex, fast/no-account, and search filters) ----
  const meas = CAT.voices.filter((v) => v.group === 'in' && v.heard).sort((a, b) => a.heard.indian - b.heard.indian);
  const rankB = page.getByRole('button', { name: 'Indian accents, lightest first' });
  await rankB.click();
  const dlg = page.getByRole('dialog', { name: 'Indian English voices — lightest accent first' });
  await dlg.waitFor();
  const rows = dlg.locator('tbody tr');
  eq(await rows.count(), meas.length, 'the pop-up ranks every measured Indian voice');
  eq(await rows.evaluateAll((rs) => rs.map((r) => r.dataset.id)), meas.map((v) => v.id), 'lightest first, in the order of the measured accent');

  // Test sex & fast-only filters inside the ranking pop-up
  await dlg.getByLabel('Filter ranked voices by sex').selectOption('m');
  const menRows = await rows.count();
  ok(menRows > 0 && menRows < meas.length, `ranking dialog sex filter shows men only (${menRows} of ${meas.length})`);
  await dlg.getByText('Fast & no account only').click();
  const fastMenRows = await rows.count();
  ok(fastMenRows > 0 && fastMenRows <= menRows, `ranking dialog Fast & no account filter works (${fastMenRows} rows)`);
  await dlg.getByText('Fast & no account only').click();
  await dlg.getByLabel('Filter ranked voices by sex').selectOption('');

  const first = rows.first().locator('input');
  const wasChecked = await first.isChecked();
  if (wasChecked) await first.uncheck(); else await first.check();
  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'detached' });
  ok(await page.evaluate(() => document.activeElement?.textContent?.includes('Indian accents, lightest first')), 'Esc closes dialog and restores focus');

  // Back to browser mode
  await page.getByRole('radio', { name: 'In this browser' }).click();
  ok(await page.locator('.actions').getByRole('button', { name: 'Speak' }).isVisible() && await page.locator('.otts-list').isHidden(), 'back: browser mode as it was');
  ok(!page.errors.length, `no page errors ${page.errors.join(' | ')}`);

  // ---- 9. WCAG 2.2 A/AA light & dark themes (fresh context per theme) + split-screen 768px geometry ----
  const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
  for (const colorScheme of ['light', 'dark']) {
    const a = await newPage({ viewport: { width: 1366, height: 900 }, colorScheme, bypassCSP: true });
    await a.goto(`${base}#/tts`);
    await a.getByRole('radio', { name: 'Offline on this PC' }).click();
    await a.locator('.otts-list .otts-voice').first().waitFor();
    await a.getByLabel('Search the voices').fill('Vinith');
    await a.waitForTimeout(120);
    await a.locator('.otts-voice input[value="xtts-clip-vinith"]').check();
    await a.addScriptTag({ content: AXE });
    const v = await a.evaluate(async () => (await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations
      .map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(', ')}`));
    ok(!v.length, `${colorScheme}: no WCAG 2.2 A/AA violation in offline panel ${v.join(' | ')}`);
    await a.getByRole('button', { name: 'Indian accents, lightest first' }).click();
    await a.getByRole('dialog').waitFor();
    const vd = await a.evaluate(async () => (await window.axe.run(document.querySelector('dialog'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations
      .map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(', ')}`));
    ok(!vd.length, `${colorScheme}: no WCAG 2.2 A/AA violation in accent pop-up ${vd.join(' | ')}`);
    await a.close();
  }

  // Split-screen narrow desktop window (768x900): zero horizontal overflow
  const sp = await newPage({ viewport: { width: 768, height: 900 } });
  await sp.goto(`${base}#/tts`);
  await sp.getByRole('radio', { name: 'Offline on this PC' }).click();
  await sp.locator('.otts-list .otts-voice').first().waitFor();
  const ov = await sp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(ov <= 1, `split-screen 768px desktop: zero horizontal overflow (${ov} px)`);
  await sp.close();

  // Phones: no offline mode
  const ph = await newPage(devices['iPhone 13']);
  await ph.goto(`${base}#/tts`);
  await ph.getByLabel('Text to read').waitFor();
  ok(await ph.getByRole('radio', { name: 'Offline on this PC' }).count() === 0, 'phone: the offline mode is not offered');
  ok(!ph.errors.length, `phone: no page errors ${ph.errors.join(' | ')}`);
};
