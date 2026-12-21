// Code Screenshot (potentials #60) — Software, PC only.
// Turn code into styled, syntax-highlighted Retina PNG (1×/2×/3×, optimized via @jsquash/oxipng WASM) or
// standalone vector SVG (zero <foreignObject>, optimized via svgo.wasm) — 18 languages + auto-detect, 8 themes,
// 10 backdrops, window chrome, line numbers, focus/diff line highlights (`3, 6-8, +10, -4`), and clipboard PNG copy.
// Zero heavy WASM loaded on open.
import {
  h, card, button, toggle, field, input, select, textarea, clear, copy, fmtBytes,
  downloadBlob, toast, errMsg, type Mount,
} from '../ui';
import {
  LANGUAGES, CODE_THEMES, BACKDROPS, MONO_FONT_STACK,
  computeShotLayout, buildCodeShotSvg,
  type CodeLanguage, type WindowChrome, type RenderOptions,
} from '../lib/codeshot';
import './codeshot.css';

const SAMPLE_CODE = `// Pure WebAssembly SHA-256 verification helper
export async function verifyChecksum(
  file: Uint8Array,
  expectedHex: string,
): Promise<boolean> {
  const digest = await crypto.subtle.digest('SHA-256', file);
  const actual = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return actual === expectedHex.trim().toLowerCase();
}`;

/** Render the exact same layout directly onto a 2D Canvas at `scale` (1×/2×/3×) for sharp Retina PNG export. */
function renderToCanvas(opts: RenderOptions, scale: number): HTMLCanvasElement {
  const L = computeShotLayout(opts);
  const { theme, backdrop, totalW, totalH, winX, winY, winW, winH, barH, lineHeight, gutterW, codePadX, codePadY, startLine, marks } = L;
  const fontSize = Math.max(11, Math.min(24, opts.fontSize || 14));

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(totalW * scale);
  canvas.height = Math.round(totalH * scale);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.scale(scale, scale);

  // Backdrop
  if (!backdrop.transparent) {
    if (backdrop.stops.length >= 2) {
      const grad = g.createLinearGradient(0, 0, totalW, totalH);
      for (const [s, col] of backdrop.stops) grad.addColorStop(s, col);
      g.fillStyle = grad;
    } else {
      g.fillStyle = backdrop.css;
    }
    g.fillRect(0, 0, totalW, totalH);
  }

  // Drop shadow + window shell
  g.save();
  if (opts.shadow) {
    g.shadowColor = 'rgba(0, 0, 0, 0.42)';
    g.shadowBlur = 38;
    g.shadowOffsetX = 0;
    g.shadowOffsetY = 18;
  }
  g.beginPath();
  g.roundRect(winX, winY, winW, winH, 12);
  g.fillStyle = theme.bg;
  g.fill();
  g.restore();

  // Clipped window interior
  g.save();
  g.beginPath();
  g.roundRect(winX, winY, winW, winH, 12);
  g.clip();

  if (barH > 0) {
    g.fillStyle = theme.barBg;
    g.fillRect(winX, winY, winW, barH);
    g.strokeStyle = theme.border;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(winX, winY + barH + 0.5);
    g.lineTo(winX + winW, winY + barH + 0.5);
    g.stroke();

    const cy = winY + barH / 2;
    if (opts.chrome === 'macos' || opts.chrome === 'macos-mono') {
      const cols = opts.chrome === 'macos' ? ['#ff5f56', '#ffbd2e', '#27c93f'] : [theme.gutter, theme.gutter, theme.gutter];
      cols.forEach((c, idx) => {
        g.beginPath();
        g.arc(winX + 20 + idx * 20, cy, 6, 0, Math.PI * 2);
        g.fillStyle = c;
        g.fill();
      });
    } else if (opts.chrome === 'windows') {
      const rx = winX + winW - 22;
      g.strokeStyle = theme.gutter;
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(rx - 44, cy); g.lineTo(rx - 34, cy);
      g.strokeRect(rx - 24, cy - 4.5, 9, 9);
      g.moveTo(rx - 4, cy - 4.5); g.lineTo(rx + 5, cy + 4.5);
      g.moveTo(rx + 5, cy - 4.5); g.lineTo(rx - 4, cy + 4.5);
      g.stroke();
    }

    if (opts.filename.trim()) {
      g.fillStyle = theme.title;
      g.font = '500 13px system-ui, -apple-system, Segoe UI, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(opts.filename.trim(), winX + winW / 2, cy);
    }
  }

  // Highlighted / diff line backgrounds
  const codeTop = winY + barH + codePadY;
  L.tokensByLine.forEach((_, idx) => {
    const ln = startLine + idx;
    const mark = marks.get(ln);
    if (!mark) return;
    const y = codeTop + idx * lineHeight;
    g.fillStyle = mark === 'add' ? theme.addBg : mark === 'del' ? theme.delBg : theme.hlBg;
    g.fillRect(winX, y, winW, lineHeight);
    g.fillStyle = mark === 'add' ? theme.tokens.add : mark === 'del' ? theme.tokens.del : theme.tokens.fn;
    g.fillRect(winX, y, 3.5, lineHeight);
  });

  // Code text & line numbers
  g.font = `${fontSize}px ${MONO_FONT_STACK}`;
  g.textBaseline = 'alphabetic';
  L.tokensByLine.forEach((toks, idx) => {
    const ln = startLine + idx;
    const mark = marks.get(ln);
    const baselineY = Math.round(codeTop + idx * lineHeight + fontSize * 1.15);
    if (opts.showLineNumbers) {
      g.textAlign = 'right';
      const gx = Math.round(winX + codePadX + gutterW - L.charWidth * 1.6);
      const lnText = mark === 'add' ? `+${ln}` : mark === 'del' ? `-${ln}` : String(ln);
      g.fillStyle = mark === 'add' ? theme.tokens.add : mark === 'del' ? theme.tokens.del : theme.gutter;
      g.fillText(lnText, gx, baselineY);
    }
    g.textAlign = 'left';
    let x = Math.round(winX + codePadX + gutterW);
    for (const t of toks) {
      g.fillStyle = theme.tokens[t.kind];
      g.fillText(t.text, x, baselineY);
      x += g.measureText(t.text).width;
    }
  });
  g.restore();

  // Crisp window border
  g.beginPath();
  g.roundRect(winX + 0.5, winY + 0.5, winW - 1, winH - 1, 12);
  g.strokeStyle = theme.border;
  g.lineWidth = 1;
  g.stroke();

  if (opts.watermark.trim()) {
    g.fillStyle = backdrop.transparent ? theme.gutter : (backdrop.id === 'paper' ? '#374151' : 'rgba(255,255,255,0.85)');
    g.font = '500 12px system-ui, -apple-system, Segoe UI, sans-serif';
    g.textAlign = 'right';
    g.textBaseline = 'alphabetic';
    g.fillText(opts.watermark.trim(), totalW - Math.max(16, L.pad), totalH - 12);
  }

  return canvas;
}

export const mount: Mount = (root) => {
  const opts: RenderOptions = {
    code: SAMPLE_CODE,
    language: 'auto',
    filename: 'verify.ts',
    themeId: 'onedark',
    backdropId: 'indigo',
    chrome: 'macos',
    showLineNumbers: true,
    startLine: 1,
    highlightSpec: '6, +10',
    padding: 40,
    fontSize: 14,
    tabWidth: 2,
    shadow: true,
    watermark: '',
  };
  let exportScale = 2;
  let busy = false;

  // ---- Controls ----
  const langSel = select<CodeLanguage>(
    LANGUAGES.map(([k, v]) => [k, v]),
    opts.language,
    (v) => { opts.language = v; renderPreview(); },
    'Syntax language',
  );
  const themeSel = select<string>(
    CODE_THEMES.map((t) => [t.id, t.name]),
    opts.themeId,
    (v) => { opts.themeId = v; renderPreview(); },
    'Editor colour theme',
  );
  const chromeSel = select<WindowChrome>(
    [['macos', 'macOS (colour dots)'], ['macos-mono', 'macOS (monochrome)'], ['windows', 'Windows minimal'], ['none', 'None (borderless)']],
    opts.chrome,
    (v) => { opts.chrome = v; renderPreview(); },
    'Window header style',
  );
  const padSel = select<string>(
    [['0', '0 px (tight)'], ['20', '20 px'], ['40', '40 px'], ['64', '64 px']],
    String(opts.padding),
    (v) => { opts.padding = Number(v); renderPreview(); },
    'Backdrop padding',
  );
  const fontSel = select<string>(
    [['12', '12 px'], ['14', '14 px'], ['16', '16 px'], ['18', '18 px']],
    String(opts.fontSize),
    (v) => { opts.fontSize = Number(v); renderPreview(); },
    'Font size',
  );
  const scaleSel = select<string>(
    [['1', '1× (Standard)'], ['2', '2× (Retina)'], ['3', '3× (Ultra HiDPI)']],
    String(exportScale),
    (v) => { exportScale = Number(v); updateMeta(); },
    'PNG export scale',
  );

  const fileIn = input({
    value: opts.filename, placeholder: 'e.g. app.ts',
    attrs: { class: 'input', 'aria-label': 'Window title or filename' },
    onInput: (v) => { opts.filename = v; renderPreview(); },
  }) as HTMLInputElement;
  const hlIn = input({
    value: opts.highlightSpec, placeholder: 'e.g. 2, 5-7, +9, -4',
    attrs: { class: 'input', 'aria-label': 'Highlight or diff lines' },
    onInput: (v) => { opts.highlightSpec = v; renderPreview(); },
  }) as HTMLInputElement;
  const startIn = input({
    type: 'number', value: String(opts.startLine),
    attrs: { class: 'input', min: '1', max: '99999', 'aria-label': 'Starting line number' },
    onInput: (v) => { opts.startLine = Math.max(1, parseInt(v, 10) || 1); renderPreview(); },
  }) as HTMLInputElement;
  const wmIn = input({
    value: opts.watermark, placeholder: 'Optional subtle caption',
    attrs: { class: 'input', 'aria-label': 'Optional bottom-right caption' },
    onInput: (v) => { opts.watermark = v; renderPreview(); },
  }) as HTMLInputElement;

  const lnTog = toggle('Line numbers', opts.showLineNumbers, (v) => { opts.showLineNumbers = v; renderPreview(); });
  const shTog = toggle('Drop shadow', opts.shadow, (v) => { opts.shadow = v; renderPreview(); });

  const swatchRow = h('div', { class: 'cs-swatches', role: 'group', 'aria-label': 'Backdrop colour preset' });
  const renderSwatches = () => {
    clear(swatchRow);
    for (const bp of BACKDROPS) {
      const btn = h('button', {
        type: 'button',
        class: `cs-swatch${bp.id === opts.backdropId ? ' is-active' : ''}${bp.transparent ? ' cs-swatch-trans' : ''}`,
        title: bp.name,
        'aria-label': `Backdrop: ${bp.name}`,
        'aria-pressed': String(bp.id === opts.backdropId),
        onClick: () => { opts.backdropId = bp.id; renderSwatches(); renderPreview(); },
      });
      if (!bp.transparent) btn.style.background = bp.css;
      swatchRow.append(btn);
    }
  };
  renderSwatches();

  const codeTa = textarea({
    rows: 10, mono: true, value: opts.code,
    placeholder: 'Paste your code snippet here…',
    onInput: (v) => { opts.code = v; renderPreview(); },
  });
  codeTa.setAttribute('aria-label', 'Code input');
  codeTa.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = codeTa.selectionStart, end = codeTa.selectionEnd;
      const ins = ' '.repeat(opts.tabWidth);
      codeTa.value = codeTa.value.slice(0, s) + ins + codeTa.value.slice(end);
      codeTa.selectionStart = codeTa.selectionEnd = s + ins.length;
      opts.code = codeTa.value;
      renderPreview();
    }
  });

  // ---- Preview & Export ----
  const metaLine = h('div', { class: 'muted small cs-meta', role: 'status', 'aria-live': 'polite' }, '');
  const previewStage = h('div', { class: 'cs-preview-wrap', tabindex: '0', role: 'region', 'aria-label': 'Code screenshot preview' });
  const previewCanvasHolder = h('div', { class: 'cs-preview-inner' });
  previewStage.append(previewCanvasHolder);

  let latestLayout = computeShotLayout(opts);
  const updateMeta = () => {
    const pw = Math.round(latestLayout.totalW * exportScale);
    const ph = Math.round(latestLayout.totalH * exportScale);
    const langLabel = LANGUAGES.find(([k]) => k === latestLayout.resolvedLang)?.[1] || latestLayout.resolvedLang;
    metaLine.textContent = `Language: ${langLabel} · Output: ${pw} × ${ph} px (${exportScale}× PNG) · ${latestLayout.totalW} × ${latestLayout.totalH} SVG`;
  };

  function renderPreview() {
    latestLayout = computeShotLayout(opts);
    const previewCanvas = renderToCanvas(opts, Math.min(2, window.devicePixelRatio || 2));
    previewCanvas.className = 'cs-canvas';
    previewCanvas.style.maxWidth = `${latestLayout.totalW}px`;
    previewStage.classList.toggle('is-transparent', Boolean(latestLayout.backdrop.transparent));
    clear(previewCanvasHolder).append(previewCanvas);
    updateMeta();
  }

  async function buildPngBlob(): Promise<Blob> {
    const c = renderToCanvas(opts, exportScale);
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const id = g.getImageData(0, 0, c.width, c.height);
    const { encodeImg } = await import('../lib/imgio');
    return encodeImg({ data: id.data, width: c.width, height: c.height }, 'png', 100);
  }

  async function buildSvgText(): Promise<string> {
    let { svg } = buildCodeShotSvg(opts);
    try {
      const { svgo } = await import('../wasm/svgo');
      const opt = (await svgo()).optimise(svg, { safe: true });
      if (opt && opt.includes('<svg')) svg = opt;
    } catch { /* fallback to unminified SVG */ }
    return svg;
  }

  const baseStem = () => (opts.filename.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'code-screenshot');

  const dlPngBtn = button('Download PNG', async () => {
    if (busy) return;
    busy = true; dlPngBtn.disabled = true;
    try {
      const blob = await buildPngBlob();
      downloadBlob(blob, `${baseStem()}.png`);
      toast(`Saved ${baseStem()}.png (${fmtBytes(blob.size)})`, 'ok');
    } catch (e) { toast(errMsg(e), 'err'); }
    finally { busy = false; dlPngBtn.disabled = false; }
  }, { variant: 'primary', icon: 'Download' });

  const copyPngBtn = button('Copy PNG', async () => {
    if (busy) return;
    busy = true; copyPngBtn.disabled = true;
    try {
      const blob = await buildPngBlob();
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        throw new Error('Image clipboard copy is not supported in this browser — use Download PNG.');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast(`Copied PNG to clipboard (${fmtBytes(blob.size)})`, 'ok');
    } catch (e) { toast(errMsg(e), 'err'); }
    finally { busy = false; copyPngBtn.disabled = false; }
  }, { variant: 'secondary', icon: 'Copy' });

  const dlSvgBtn = button('Download SVG', async () => {
    if (busy) return;
    busy = true; dlSvgBtn.disabled = true;
    try {
      const svg = await buildSvgText();
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      downloadBlob(blob, `${baseStem()}.svg`);
      toast(`Saved ${baseStem()}.svg (${fmtBytes(blob.size)})`, 'ok');
    } catch (e) { toast(errMsg(e), 'err'); }
    finally { busy = false; dlSvgBtn.disabled = false; }
  }, { variant: 'secondary', icon: 'Download' });

  const copySvgBtn = button('Copy SVG', async () => {
    if (busy) return;
    busy = true; copySvgBtn.disabled = true;
    try {
      const svg = await buildSvgText();
      await copy(svg);
    } catch (e) { toast(errMsg(e), 'err'); }
    finally { busy = false; copySvgBtn.disabled = false; }
  }, { variant: 'secondary', icon: 'Copy' });

  const controlsCard = card('Style & Layout',
    h('div', { class: 'cs-grid-3' },
      field('Language', langSel),
      field('Theme', themeSel),
      field('Window bar', chromeSel),
    ),
    h('div', { class: 'cs-grid-4' },
      field('Filename / title', fileIn),
      field('Highlight / diff lines', hlIn),
      field('Start line', startIn),
      field('Caption (optional)', wmIn),
    ),
    h('div', { class: 'cs-grid-3' },
      field('Padding', padSel),
      field('Font size', fontSel),
      field('PNG scale', scaleSel),
    ),
    h('div', { class: 'cs-backdrop-row' },
      h('span', { class: 'cs-lbl muted small' }, 'Backdrop'),
      swatchRow,
    ),
    h('div', { class: 'cs-toggles' }, lnTog, shTog),
  );

  const editorCard = card('Code', field('Source code (Tab inserts spaces)', codeTa));

  const previewCard = card('Preview & Export',
    metaLine,
    previewStage,
    h('div', { class: 'cs-export-bar' }, dlPngBtn, copyPngBtn, dlSvgBtn, copySvgBtn),
  );

  root.append(previewCard, controlsCard, editorCard);
  renderPreview();
};
