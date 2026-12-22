// Text-to-Speech — "Offline on this PC" (owner, 21 Nov 2026; upgraded 22 Dec 2026; PC only — tab stays PC + mobile):
// Large voices that run on the user's own computer, not in the browser. Writes a reusable script for Windows (.cmd) or
// Linux (.sh) that holds the text, chosen voices & driver.py, creates a local listen.html A/B comparison player, saves a
// permanent speak-again launcher for offline drag-and-drop / CLI reuse, and remembers choices in SuperUtils Settings.
import { h, card, field, row, button, segmented, toggle, note, stack, toast, copy, downloadBlob, slider, select } from '../ui';
import catalogue from '../lib/offline-tts/catalogue.json';
import driver from '../lib/offline-tts/driver.py?raw';
import {
  detectOS, planOf, scriptFor, presetsOf, estimateRunTime, fmtDurationShort, fmtMB, matches, rankIndian, strength,
  ACCENT_WORDS, SCRIPT_NAME, TORCH_MB, FAST_INDIAN_STARTERS,
  type Catalogue, type CVoice, type OS, type OutputFormat, type Bitrate,
} from '../lib/offline-tts/plan';
import { ttsOfflineSettings } from '../settings';
import './tts-offline.css';

const cat = catalogue as unknown as Catalogue;
const VALID_IDS = new Set(cat.voices.map((v) => v.id));
const SITE = 'https://ddastoor.github.io/superutils/#/tts';
const SEXES: Array<[string, string]> = [['', 'Any voice'], ['f', 'Women'], ['m', 'Men']];

/** Default fresh-visit starter voices: fast, zero Hugging Face account needed (~616 MB total models). */
export const STARTERS = FAST_INDIAN_STARTERS;

export interface OfflinePanelOpts {
  text: () => string;
  speed: number;
  onSpeedChange?: (speed: number) => void;
  onReady?: (hooks: { onTextChange: () => void; dispose: () => void; speed: number }) => void;
}

export function offlinePanel(o: OfflinePanelOpts): HTMLElement {
  const saved = ttsOfflineSettings.get();
  const initialIds = saved.voices === null ? STARTERS : saved.voices.filter((id) => VALID_IDS.has(id));
  const chosen = new Set<string>(initialIds);

  const detected = detectOS(navigator.userAgent, (navigator as any).userAgentData?.platform || '');
  let os: OS = saved.os ?? detected ?? 'windows';
  let format: OutputFormat = saved.format;
  let bitrate: Bitrate = saved.bitrate;
  let normalize = saved.normalize;
  let speed = saved.voices === null && saved.speed === 1 ? o.speed : saved.speed;
  let group = 'in', engine = '', sex = '', query = '', accepted = false;
  let onlyNoAccount = false, onlyFastCpu = false, onlyOpenLic = false, onlySelected = false;

  const persist = () => {
    ttsOfflineSettings.set({
      voices: [...chosen],
      os: os === (detected ?? 'windows') && saved.os === null ? null : os,
      format,
      bitrate,
      normalize,
      speed,
    });
  };

  // ---- OS selector
  const osSeg = segmented<OS>([['windows', 'Windows'], ['linux', 'Linux']], os, (v) => {
    os = v;
    ttsOfflineSettings.set({ os: v });
    render();
  });
  const osLine = h('div', { class: 'muted small' }, detected
    ? `This computer: ${detected === 'windows' ? 'Windows' : 'Linux'}.`
    : 'This computer is neither Windows nor Linux: the scripts are made for those two.');

  // ---- Curated 1-click voice presets
  const presets = presetsOf(cat);
  const presetBar = h('div', { class: 'otts-presets', role: 'group', 'aria-label': 'Starter voice packs' },
    h('span', { class: 'muted small otts-presets-lbl' }, 'Quick packs:'),
    ...presets.map((pr) => button(pr.name, () => {
      chosen.clear();
      for (const id of pr.voices) chosen.add(id);
      if (pr.id === 'us-uk') group = '';
      else if (pr.id.endsWith('-in')) group = 'in';
      persist();
      syncGroupBtns();
      list();
      render();
      toast(`Selected ${pr.name} (${pr.voices.length} voices)`, 'ok');
    }, { small: true, variant: 'ghost', title: pr.hint })),
  );

  // ---- Accent group tabs with live chosen-count indicator
  const groupDefs: Array<[string, string]> = [
    ['', 'All'],
    ...cat.groups.map(([g, n]) => [g, n.replace(' English', '').replace(' — accent not documented', ' (accent not documented)')] as [string, string]),
  ];
  const groupSeg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Accent group' });
  function syncGroupBtns() {
    const counts = new Map<string, number>();
    for (const v of cat.voices) if (chosen.has(v.id)) counts.set(v.group, (counts.get(v.group) || 0) + 1);
    groupSeg.replaceChildren(...groupDefs.map(([val, label]) => {
      const cnt = val ? (counts.get(val) || 0) : 0;
      const btn = h('button', {
        type: 'button',
        role: 'radio',
        'aria-checked': String(group === val),
        class: ['seg-btn', group === val && 'on'],
        onclick: () => { group = val; syncGroupBtns(); list(); },
      }, label, cnt ? h('span', { class: 'otts-tab-cnt', 'aria-label': `, ${cnt} chosen` }, ` (${cnt})`) : null);
      return btn;
    }));
  }

  // ---- Engine / Sex / Search + Quick filter chips
  const engineSel = select<string>([['', 'Every engine'], ...Object.entries(cat.engines).map(([k, e]) => [k, e.name] as [string, string])], '', (v) => { engine = v; list(); }, 'Engine');
  const sexSel = select<string>(SEXES, '', (v) => { sex = v; list(); }, 'Voices to show');
  const search = h('input', { type: 'search', class: 'input', placeholder: 'Search the voices (name, accent, model)', 'aria-label': 'Search the voices' }) as HTMLInputElement;
  let searchTimer = 0;
  search.addEventListener('input', () => {
    query = search.value;
    if (searchTimer) clearTimeout(searchTimer);
    if (!query) { list(); return; }
    searchTimer = window.setTimeout(() => { searchTimer = 0; list(); }, 70);
  });

  const makeFilterChip = (label: string, title: string, get: () => boolean, set: (v: boolean) => void) => {
    const btn = h('button', {
      type: 'button',
      class: 'otts-qchip',
      'aria-pressed': 'false',
      title,
      onclick: () => {
        const next = !get();
        set(next);
        btn.classList.toggle('on', next);
        btn.setAttribute('aria-pressed', String(next));
        list();
      },
    }, label) as HTMLButtonElement;
    return btn;
  };
  const chipNoAcc = makeFilterChip('No account needed', 'Hide gated models that require a Hugging Face account/token', () => onlyNoAccount, (v) => { onlyNoAccount = v; });
  const chipFast = makeFilterChip('Fast on CPU', 'Hide slow/large GPU-heavy models (>1.5 GB PyTorch)', () => onlyFastCpu, (v) => { onlyFastCpu = v; });
  const chipOpen = makeFilterChip('Open licence', 'Hide personal / non-commercial voices', () => onlyOpenLic, (v) => { onlyOpenLic = v; });
  const chipSel = makeFilterChip('Selected only', 'Show only the voices you have ticked across all groups', () => onlySelected, (v) => { onlySelected = v; });
  const quickFilters = h('div', { class: 'otts-qfilters', role: 'group', 'aria-label': 'Quick filters' }, chipNoAcc, chipFast, chipOpen, chipSel);

  const listBox = h('div', { class: 'otts-list', role: 'group', 'aria-label': 'Offline voices', tabindex: '0' });
  const shown = h('div', { class: 'muted small', 'aria-live': 'polite' });
  const summary = h('div', { class: 'otts-summary', 'aria-live': 'polite' });
  const timeEstEl = h('div', { class: 'otts-est muted small' });
  const emptyTextNote = h('div');
  const needs = h('div', { class: 'stack' });
  const steps = h('ol', { class: 'otts-steps' });
  const linuxCmdBox = h('div', { class: 'otts-cmd-bar' });
  const scriptPreviewPre = h('pre', { class: 'otts-preview', tabindex: '0', role: 'region', 'aria-label': 'Generated script preview' });
  const scriptPreviewSummary = h('summary', { onclick: () => { if (!scriptPreviewDetails.open) updateScriptPreview(); } }, 'Inspect generated script before downloading');
  const scriptPreviewDetails = h('details', { class: 'otts-preview-wrap' },
    scriptPreviewSummary,
    scriptPreviewPre,
  ) as HTMLDetailsElement;
  scriptPreviewDetails.addEventListener('toggle', () => {
    if (scriptPreviewDetails.open) updateScriptPreview();
  });

  const dl = button('Download the script', () => download(), { icon: 'Download', variant: 'primary' });

  const tag = (text: string, cls = '') => h('span', { class: `otts-tag ${cls}` }, text);
  function modelLine(mid: string): HTMLElement {
    const m = cat.models[mid], e = cat.engines[m.engine];
    return h('div', { class: 'otts-model' }, h('strong', null, m.name), ` · ${fmtMB(m.mb)} · ${e.name}`,
      m.personal ? tag('personal use only', 'warn') : null, m.gated ? tag('free Hugging Face account', 'info') : null,
      e.torch && m.mb > 1500 ? tag('slow without a graphics card') : null,
      m.untried ? h('span', { class: 'otts-tag', title: m.untried }, 'not run by SuperUtils yet') : null,
      h('span', { class: 'muted small' }, ` ${m.licence}`),
      m.page ? h('a', { href: m.page, target: '_blank', rel: 'noopener', class: 'small' }, /piper-samples|spaces|kyutai/.test(m.page) ? 'listen' : 'about it') : null);
  }

  function passesFilters(v: CVoice): boolean {
    if (onlySelected) {
      if (!chosen.has(v.id)) return false;
    } else if (group && v.group !== group) {
      return false;
    }
    const m = cat.models[v.model], e = cat.engines[m.engine];
    if (engine && m.engine !== engine) return false;
    if (sex && v.sex !== sex) return false;
    if (onlyNoAccount && m.gated) return false;
    if (onlyFastCpu && (e.slow || (e.torch && m.mb > 1500))) return false;
    if (onlyOpenLic && (m.personal || v.personal)) return false;
    return matches(cat, v, query);
  }

  function list() {
    const vs = cat.voices.filter(passesFilters);
    const frag = document.createDocumentFragment();
    let last = '';
    for (const v of vs) {
      if (v.model !== last) { frag.append(modelLine(v.model)); last = v.model; }
      frag.append(voiceBox(v));
    }
    if (!vs.length) frag.append(h('div', { class: 'muted' }, 'No voice matches.'));
    listBox.replaceChildren(frag);
    shown.textContent = `${vs.length} of ${cat.voices.length} voices shown`;
  }

  function voiceBox(v: CVoice): HTMLElement {
    const cb = h('input', { type: 'checkbox', value: v.id }) as HTMLInputElement;
    cb.checked = chosen.has(v.id);
    cb.addEventListener('change', () => {
      if (cb.checked) chosen.add(v.id);
      else chosen.delete(v.id);
      persist();
      syncGroupBtns();
      if (onlySelected) list();
      render();
    });
    return h('label', { class: 'otts-voice' }, cb, h('span', null, v.label));
  }

  /** Upgraded Indian accents ranking modal (with sex, fast/no-account, and search filters). */
  const rankBtn = button('Indian accents, lightest first', () => openRanking(), { icon: 'ListOrdered', small: true, title: 'Every Indian English voice ranked from the most British-sounding to the strongest Indian accent' });
  function openRanking() {
    const { measured, unmeasured } = rankIndian(cat), survey = cat.accentSurvey;
    const lo = Math.min(...measured.map((v) => v.heard!.indian)), hi = Math.max(...measured.map((v) => v.heard!.indian));
    const name = (v: CVoice) => v.label.split(' — ')[0], about = (v: CVoice) => v.label.split(' — ').slice(1).join(' — ');

    let rSex = '', rFast = false, rQ = '';
    const tbody = h('tbody');
    const rCount = h('div', { class: 'muted small' });

    const tick = (v: CVoice) => {
      const cb = h('input', { type: 'checkbox', value: v.id, 'aria-label': `Choose ${v.label}` }) as HTMLInputElement;
      cb.checked = chosen.has(v.id);
      cb.addEventListener('change', () => {
        if (cb.checked) chosen.add(v.id); else chosen.delete(v.id);
        persist();
        syncGroupBtns();
        list();
        render();
      });
      return cb;
    };

    const renderRows = () => {
      const q = rQ.trim().toLowerCase();
      const filtered = measured.filter((v) => {
        if (rSex && v.sex !== rSex) return false;
        const m = cat.models[v.model], e = cat.engines[m.engine];
        if (rFast && (m.gated || e.slow || (e.torch && m.mb > 1500))) return false;
        if (q && !`${v.label} ${m.name} ${e.name} ${ACCENT_WORDS[v.heard!.like] || v.heard!.like}`.toLowerCase().includes(q)) return false;
        return true;
      });
      const frag = document.createDocumentFragment();
      filtered.forEach((v, i) => {
        const m = cat.models[v.model], e = cat.engines[m.engine], x = v.heard!;
        const w = hi > lo ? 8 + (92 * (x.indian - lo)) / (hi - lo) : 50;
        const isFast = !m.gated && !e.slow && !(e.torch && m.mb > 1500);
        frag.append(h('tr', { 'data-id': v.id },
          h('td', { class: 'otts-rank-n' }, String(i + 1)),
          h('td', null, tick(v)),
          h('td', null,
            h('div', { class: 'otts-rank-voice' }, name(v), isFast ? h('span', { class: 'otts-tag otts-tag-fast' }, 'fast') : null),
            h('div', { class: 'muted small' }, [about(v), m.name].filter(Boolean).join(' · '))),
          h('td', null, h('div', { class: 'otts-rank-bar', role: 'img', 'aria-label': `Indian accent: ${strength(x.indian)}` }, h('span', { style: `width:${w.toFixed(0)}%` })), h('div', { class: 'small' }, strength(x.indian))),
          h('td', { class: 'small' }, ACCENT_WORDS[x.like] || x.like)));
      });
      if (!filtered.length) frag.append(h('tr', null, h('td', { colspan: '5', class: 'muted' }, 'No ranked Indian voices match these filters.')));
      tbody.replaceChildren(frag);
      rCount.textContent = `${filtered.length} of ${measured.length} ranked voices`;
    };

    const rSexSel = select<string>(SEXES, '', (v) => { rSex = v; renderRows(); }, 'Filter ranked voices by sex');
    const rSearch = h('input', { type: 'search', class: 'input', placeholder: 'Filter ranked voices…', 'aria-label': 'Filter ranked voices' }) as HTMLInputElement;
    rSearch.addEventListener('input', () => { rQ = rSearch.value; renderRows(); });
    const rFastCb = h('input', { type: 'checkbox' }) as HTMLInputElement;
    rFastCb.addEventListener('change', () => { rFast = rFastCb.checked; renderRows(); });
    const rFastLbl = h('label', { class: 'otts-rank-fast-lbl small' }, rFastCb, ' Fast & no account only');

    const dlg = h('dialog', { class: 'otts-rank', 'aria-labelledby': 'otts-rank-title' }) as HTMLDialogElement;
    const close = () => dlg.close();
    dlg.append(
      h('div', { class: 'otts-rank-head' }, h('h3', { id: 'otts-rank-title' }, 'Indian English voices — lightest accent first'),
        h('button', { type: 'button', class: 'otts-rank-x', 'aria-label': 'Close', onclick: close }, '✕')),
      h('p', { class: 'muted small' }, 'Top: the most British-sounding; bottom: the strongest Indian accent. Measured here: every voice read the same ',
        survey ? `${survey.texts.length} British sentences` : 'British sentences', ', and an accent-recognition model (', survey?.tool || 'SpeechBrain CommonAccent',
        ') judged how Indian each sounds and what it sounds like otherwise. A guide, not a verdict — listen before you choose. A tick chooses the voice.'),
      h('div', { class: 'otts-rank-tools' }, rSexSel, rSearch, rFastLbl, rCount),
      h('table', { class: 'otts-rank-table', tabindex: '0' },
        h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, h('span', { class: 'sr-only' }, 'Choose')), h('th', null, 'Voice · model'), h('th', null, 'Indian accent'), h('th', null, 'Otherwise sounds'))),
        tbody),
      ...(unmeasured.length ? [h('details', { class: 'otts-rank-not' }, h('summary', null, `Not measured — ${unmeasured.reduce((n, u) => n + u.voices.length, 0)} voices of ${unmeasured.length} models`),
        ...unmeasured.map((u) => h('div', { class: 'small' }, h('strong', null, cat.models[u.model].name), ` (${u.voices.length} voice${u.voices.length > 1 ? 's' : ''}): ${u.reason}`)))] : []),
      h('div', { class: 'otts-rank-foot' }, button('Close', close)));
    renderRows();
    dlg.addEventListener('close', () => { dlg.remove(); rankBtn.focus(); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
    document.body.append(dlg);
    dlg.showModal();
  }

  // ---- Output format, bitrate, normalization & speed controls
  const fmtSeg = segmented<OutputFormat>(
    [['both', 'MP3 + WAV'], ['mp3', 'MP3 only'], ['wav', 'WAV only']],
    format,
    (v) => {
      format = v;
      bitrateField.hidden = format === 'wav';
      persist();
      render();
    },
  );
  const bitrateSel = select<string>(
    [['64', '64 kbps (compact speech)'], ['128', '128 kbps (balanced)'], ['192', '192 kbps (high quality)']],
    String(bitrate),
    (v) => {
      bitrate = +v as Bitrate;
      persist();
      if (scriptPreviewDetails.open) updateScriptPreview();
    },
    'MP3 bitrate',
  );
  const bitrateField = field('MP3 bitrate', bitrateSel);
  bitrateField.hidden = format === 'wav';

  const normToggle = toggle('Normalize volume across voices (−1 dBFS)', normalize, (v) => {
    normalize = v;
    persist();
    if (scriptPreviewDetails.open) updateScriptPreview();
  });

  const speedSl = slider({
    label: 'Speed',
    min: 0.5,
    max: 2,
    step: 0.05,
    value: speed,
    fmt: (v) => `${+v.toFixed(2)}×`,
    onInput: (v) => {
      speed = v;
      o.onSpeedChange?.(v);
      updateTimeEstimate();
    },
    onChange: (v) => {
      speed = v;
      persist();
      if (scriptPreviewDetails.open) updateScriptPreview();
    },
  });

  function currentScript(): string | null {
    const text = o.text().trim();
    const p = planOf(cat, chosen);
    if (!text || !p.voices.length) return null;
    if (p.accept.includes('cpml') && !accepted) return null;
    const made = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    return scriptFor(os, cat, p, {
      text,
      speed,
      mp3: format !== 'wav',
      wav: format !== 'mp3',
      bitrate,
      normalize,
      driver,
      made,
      site: SITE,
    });
  }

  function updateScriptPreview() {
    const s = currentScript();
    if (!s) {
      scriptPreviewPre.textContent = 'Enter text and pick at least one voice (accepting any required licence) to preview the generated script.';
      return;
    }
    // Truncate huge base64 driver body in visual preview so it stays snappy & scannable while showing real shell commands
    const clean = s.replace(/(SUPERUTILS_DRIVER\r?\n)[\s\S]*?(\r?\nSUPERUTILS_DRIVER)/, '$1<driver.py embedded as Base64 — full file included in download>$2');
    scriptPreviewPre.textContent = clean.length > 24000 ? `${clean.slice(0, 24000)}\n… (${clean.length.toLocaleString()} chars total)` : clean;
  }

  function updateTimeEstimate() {
    const text = o.text().trim();
    const p = planOf(cat, chosen);
    emptyTextNote.replaceChildren(
      text ? h('span') : note('Type or open some text above before downloading the script.', 'warn'),
    );
    if (!p.voices.length || !text) {
      timeEstEl.textContent = '';
      return;
    }
    const words = text.split(/\s+/).length;
    const est = estimateRunTime(cat, p, words, speed);
    timeEstEl.textContent = est.hasGpuBoost
      ? `Estimated synthesis for ${words.toLocaleString()} words (${fmtDurationShort(est.audioSec)} per voice): ${fmtDurationShort(est.cpuSec)} on CPU · ${fmtDurationShort(est.gpuSec)} with an NVIDIA GPU (after first-time download).`
      : `Estimated synthesis for ${words.toLocaleString()} words (${fmtDurationShort(est.audioSec)} per voice): ${fmtDurationShort(est.cpuSec)} on CPU (after first-time download).`;
  }

  function render() {
    const p = planOf(cat, chosen);
    chipSel.textContent = `Selected only (${chosen.size})`;
    dl.setLabel(`Download the script for ${os === 'windows' ? 'Windows (.cmd)' : 'Linux (.sh)'}`);

    if (!p.voices.length) {
      summary.replaceChildren(
        h('div', { class: 'otts-sum-head' },
          h('div', null, h('strong', null, 'No voice chosen yet.'), ' Pick a Quick Pack or tick one or more voices above.'),
          button('Reset defaults', () => resetDefaults(), { small: true, variant: 'ghost', icon: 'RotateCcw' }),
        ),
      );
    } else {
      summary.replaceChildren(
        h('div', { class: 'otts-sum-head' },
          h('div', null,
            h('strong', null, `${p.voices.length} voice${p.voices.length > 1 ? 's' : ''} chosen`),
            ` · ${p.models.length} model${p.models.length > 1 ? 's' : ''}, ${fmtMB(p.modelMB)} · programs about ${fmtMB(p.programMB)}` +
            (p.programMBcuda !== p.programMB ? ` (${fmtMB(p.programMBcuda)} with an NVIDIA graphics card)` : '') +
            ' — downloaded the first time only.'),
          h('div', { class: 'otts-sum-acts' },
            button('Clear all', () => {
              chosen.clear();
              onlySelected = false;
              chipSel.classList.remove('on');
              chipSel.setAttribute('aria-pressed', 'false');
              persist();
              syncGroupBtns();
              list();
              render();
            }, { small: true, variant: 'ghost', icon: 'Trash2' }),
            button('Reset defaults', () => resetDefaults(), { small: true, variant: 'ghost', icon: 'RotateCcw' }),
          ),
        ),
        h('div', { class: 'chips' }, ...p.voices.map((v) => {
          const short = `${v.label.split(' — ')[0]} · ${cat.engines[cat.models[v.model].engine].name}`;
          return h('button', {
            type: 'button', class: 'chip chip-btn', title: `Remove ${v.label}`, 'aria-label': `${short} — remove`,
            onclick: () => { chosen.delete(v.id); persist(); syncGroupBtns(); list(); render(); },
          }, short, h('span', { 'aria-hidden': 'true' }, ' ✕'));
        })),
      );
    }

    const n: Node[] = [];
    if (p.accept.includes('cpml')) {
      const t = toggle('I accept the Coqui Public Model License: XTTS-v2 may be used for non-commercial purposes only', accepted, (v) => { accepted = v; render(); });
      n.push(stack(t, h('div', { class: 'muted small' }, 'The licence: ', h('a', { href: 'https://coqui.ai/cpml', target: '_blank', rel: 'noopener' }, 'coqui.ai/cpml'), '. The voices taken from recordings use clips their speakers gave for this (CC0) or VCTK’s (CC BY 4.0).')));
    }
    if (p.gated.length) {
      n.push(note(h('span', null, `${p.gated.join(', ')} ${p.gated.length > 1 ? 'are' : 'is'} free, but Hugging Face asks for an account first. `,
        'Before running the script: sign in at huggingface.co, open ', ...p.gated.flatMap((r, i) => [i ? ', ' : '', h('a', { href: `https://huggingface.co/${r}`, target: '_blank', rel: 'noopener' }, r)]),
        ' and accept its conditions, and make a token with the “Read” permission (', h('a', { href: 'https://huggingface.co/settings/tokens', target: '_blank', rel: 'noopener' }, 'Settings → Access Tokens'),
        '). The script asks for the token once and keeps it in its folder; it is sent only to Hugging Face.'), 'info'));
    }
    if (p.personal) n.push(note('Some chosen voices are licensed for personal, non-commercial use only (marked above).', 'warn'));
    const and = (xs: string[]) => xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0];
    if (p.noSpeed.length) n.push(note(`${and(p.noSpeed)} cannot change speed: ${p.noSpeed.length > 1 ? 'their' : 'its'} voices speak at their own pace.`, 'info'));
    if (p.slow.length) n.push(note(`${and(p.slow)} ${p.slow.length > 1 ? 'are' : 'is'} large: on a processor alone they take several times as long as the speech lasts (Parler-TTS about 5×, Qwen3-TTS 0.6B about 4×). With an NVIDIA graphics card they run many times faster — the script uses one by itself.`, 'info'));
    needs.replaceChildren(...n);

    dl.disabled = !p.voices.length || (p.accept.includes('cpml') && !accepted);
    updateTimeEstimate();

    const fmtDesc = format === 'both' ? 'MP3 and WAV' : format === 'mp3' ? 'MP3' : 'WAV';
    if (os === 'windows') {
      linuxCmdBox.hidden = true;
      steps.replaceChildren(
        h('li', null, 'Download the script (', h('code', null, SCRIPT_NAME.windows), ') and double-click it. If Chrome asks whether to keep the file, choose ', h('em', null, 'Keep'), '; if Windows asks whether to run it, choose ', h('em', null, 'More info → Run anyway'), ' (you can inspect the script below or open it in Notepad first).'),
        h('li', null, `The first run downloads the programs and voices (about ${fmtMB(p.modelMB + p.programMB)}) into `, h('code', null, 'SuperUtils-TTS'), ' in your user folder; later runs reuse them.'),
        h('li', null, `When finished, `, h('code', null, 'listen.html'), ` opens in your browser so you can compare all voices side by side (${fmtDesc} files are saved in the same folder).`),
        h('li', null, 'Reuse offline without the website: drag any ', h('code', null, '.txt'), ' or ', h('code', null, '.md'), ' file onto ', h('code', null, 'SuperUtils-TTS\\speak-again.cmd'), ' (or double-click it to type new text). To remove everything, delete the SuperUtils-TTS folder.'),
      );
    } else {
      const cmdLine = `bash ~/Downloads/${SCRIPT_NAME.linux}`;
      linuxCmdBox.hidden = false;
      linuxCmdBox.replaceChildren(
        h('code', { class: 'otts-cmd-code' }, cmdLine),
        button('Copy command', () => void copy(cmdLine), { icon: 'Copy', small: true }),
      );
      steps.replaceChildren(
        h('li', null, 'Download the script (', h('code', null, SCRIPT_NAME.linux), ') and run it in a terminal: ', h('code', null, cmdLine), '.'),
        h('li', null, `The first run downloads the programs and voices (about ${fmtMB(p.modelMB + p.programMB)}) into `, h('code', null, '~/SuperUtils-TTS'), '; later runs reuse them. Needs curl or wget; nothing is installed into the system.'),
        h('li', null, `When finished, `, h('code', null, 'listen.html'), ` opens in your browser to compare every voice side by side (${fmtDesc} files are in the same folder).`),
        h('li', null, 'Reuse offline without the website: run ', h('code', null, 'bash ~/SuperUtils-TTS/speak-again.sh article.txt'), ', ', h('code', null, '--text "Hello"'), ', or run it with no arguments to type text interactively. Delete ', h('code', null, '~/SuperUtils-TTS'), ' to remove everything.'),
      );
    }
    if (scriptPreviewDetails.open) updateScriptPreview();
  }

  function resetDefaults() {
    chosen.clear();
    for (const id of STARTERS) chosen.add(id);
    os = detected ?? 'windows';
    format = 'both';
    bitrate = 128;
    normalize = true;
    speed = 1;
    onlySelected = false;
    osSeg.value = os;
    fmtSeg.value = format;
    chipSel.classList.remove('on');
    chipSel.setAttribute('aria-pressed', 'false');
    bitrateSel.value = '128';
    bitrateField.hidden = false;
    normToggle.checked = true;
    speedSl.value = 1;
    o.onSpeedChange?.(1);
    ttsOfflineSettings.set({ voices: null, os: null, format: 'both', bitrate: 128, normalize: true, speed: 1 });
    syncGroupBtns();
    list();
    render();
    toast('Offline TTS reset to defaults', 'ok');
  }

  function download() {
    const text = o.text().trim();
    if (!text) { toast('Type or open some text first.', 'info'); return; }
    const p = planOf(cat, chosen);
    if (!p.voices.length) { toast('Choose at least one voice.', 'info'); return; }
    if (p.accept.includes('cpml') && !accepted) { toast('Accept XTTS-v2’s licence first, or untick its voices.', 'info'); return; }
    const s = currentScript();
    if (!s) return;
    downloadBlob(new Blob([s], { type: os === 'windows' ? 'application/octet-stream' : 'text/x-shellscript' }), SCRIPT_NAME[os]);
    toast(`${SCRIPT_NAME[os]} downloaded — ${p.voices.length} voice${p.voices.length > 1 ? 's' : ''}.`, 'ok');
  }

  // Follow changes from Settings page or another open browser tab
  const offOfflineSettings = ttsOfflineSettings.on((local) => {
    if (local) return;
    const v = ttsOfflineSettings.get();
    chosen.clear();
    for (const id of (v.voices === null ? STARTERS : v.voices)) if (VALID_IDS.has(id)) chosen.add(id);
    os = v.os ?? detected ?? 'windows';
    format = v.format;
    bitrate = v.bitrate;
    normalize = v.normalize;
    speed = v.speed;
    osSeg.value = os;
    fmtSeg.value = format;
    bitrateSel.value = String(bitrate);
    bitrateField.hidden = format === 'wav';
    normToggle.checked = normalize;
    speedSl.value = speed;
    o.onSpeedChange?.(speed);
    syncGroupBtns();
    list();
    render();
  });

  const el = stack(
    note('Large voices that run on this computer instead of in the browser. This page writes a reusable script with your text and chosen voices; the script downloads models from Hugging Face into one folder, opens a local A/B comparison player (listen.html), and saves a speak-again launcher for future offline runs.', 'info'),
    card('This computer', stack(field('System', osSeg), osLine)),
    card('Voices', stack(
      presetBar,
      h('div', { class: 'otts-groups' }, groupSeg, rankBtn),
      h('div', { class: 'otts-filters' }, engineSel, sexSel, search),
      quickFilters,
      shown,
      listBox,
      h('div', { class: 'muted small' }, 'Sizes are downloads (MB = 1,000,000 bytes); voices of one model share its download. ',
        `PyTorch, which most engines need, is about ${fmtMB(TORCH_MB.cpu)} (${fmtMB(TORCH_MB.cuda)} for an NVIDIA graphics card).`),
    )),
    card('Your choice', stack(
      summary,
      timeEstEl,
      emptyTextNote,
      needs,
      speedSl,
      field('Output format', fmtSeg),
      bitrateField,
      normToggle,
      row(dl),
    )),
    card('How to run it', stack(linuxCmdBox, steps, scriptPreviewDetails)),
  );

  syncGroupBtns();
  list();
  render();
  o.onReady?.({
    speed,
    onTextChange: () => { updateTimeEstimate(); if (scriptPreviewDetails.open) updateScriptPreview(); },
    dispose: () => { offOfflineSettings(); if (searchTimer) clearTimeout(searchTimer); },
  });
  return el;
}
