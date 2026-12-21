// Favicon & App-Icon Maker (potentials #41) — Images, PC + mobile.
// Turn one logo (SVG, PNG, JPG, WebP, HEIC, webcam/camera photo, or pasted image) OR a text/emoji monogram into a
// complete multi-resolution favicon.ico (16/32/48 or +64/256), Apple Touch Icon (180), Android Chrome & W3C maskable
// PWA icons (192/512), Windows tile (150), optimized favicon.svg, site.webmanifest, and copyable HTML <head> snippet.
// Reuses @jsquash/resize (WASM Lanczos-3), @jsquash/oxipng (WASM PNG optimizer), svgo.wasm (OXVG SVG optimizer),
// fflate (ZIP), and imagePicker (camera/webcam) — ≈ 0 MB added, zero WASM fetched on open.
import {
  h, card, button, segmented, toggle, field, input, select, note, clear, copy, fmtBytes,
  downloadBlob, shareOrDownload, toast, errMsg, type Mount,
} from '../ui';
import { imagePicker } from '../lib/imgtools';
import type { Img } from '../wasm/imgproc';
import {
  ICON_SPECS, DEFAULT_ICO_SIZES, EXTENDED_ICO_SIZES,
  encodeIco, computePlacement, buildWebManifest, buildHtmlHeadSnippet,
  buildTextIconSvg, normalizeHexColor, packFaviconZip, utf8Bytes,
  type TextFontStyle,
} from '../lib/favicon';
import './favicon.css';

interface GeneratedAsset {
  name: string;
  label: string;
  sizeText: string;
  mime: string;
  bytes: Uint8Array;
  previewUrl?: string;
}

const EMOJI_PRESETS = ['🚀', '⚡', '🛠️', '🌿', '✨', '🔥', '🎧', '📦'];

function isSvgFile(file: File): boolean {
  return file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
}

/** Rasterize an SVG string to an RGBA Img at `side × side` via browser's native SVG renderer. */
async function rasterizeSvg(svgText: string, side = 1024): Promise<Img> {
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const el = new Image();
      el.onload = () => res(el);
      el.onerror = () => rej(new Error('Could not render this SVG file. Check that it is valid XML with a viewBox or width/height.'));
      el.src = url;
    });
    const natW = img.naturalWidth || side;
    const natH = img.naturalHeight || side;
    const scale = side / Math.max(natW, natH);
    const w = Math.max(1, Math.round(natW * scale));
    const hPx = Math.max(1, Math.round(natH * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = hPx;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.clearRect(0, 0, w, hPx);
    g.drawImage(img, 0, 0, w, hPx);
    const id = g.getImageData(0, 0, w, hPx);
    return { data: id.data, width: w, height: hPx };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Draw an Img into a square canvas with optional background fill, rounded mask, padding, and contain/cover fit. */
function renderMasterSquare(
  src: Img,
  size: number,
  opts: {
    bgTransparent: boolean;
    bgColor: string;
    paddingPct: number;
    radiusPct: number;
    fit: 'contain' | 'cover';
    opaque?: boolean;
    maskable?: boolean;
  },
): Img {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = src.width;
  srcCanvas.height = src.height;
  srcCanvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(src.data), src.width, src.height), 0, 0);

  const dst = document.createElement('canvas');
  dst.width = size;
  dst.height = size;
  const g = dst.getContext('2d', { willReadFrequently: true })!;
  g.clearRect(0, 0, size, size);

  const radius = opts.maskable ? 0 : Math.round((size * Math.max(0, Math.min(50, opts.radiusPct))) / 100);
  if (radius > 0) {
    g.save();
    g.beginPath();
    g.roundRect(0, 0, size, size, radius);
    g.clip();
  }

  if (opts.opaque || !opts.bgTransparent) {
    g.fillStyle = normalizeHexColor(opts.bgColor, '#ffffff');
    g.fillRect(0, 0, size, size);
  }

  const rect = computePlacement(src.width, src.height, size, opts.paddingPct, opts.fit, opts.maskable);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(srcCanvas, rect.sx, rect.sy, rect.sw, rect.sh, rect.dx, rect.dy, rect.dw, rect.dh);

  if (radius > 0) g.restore();
  const id = g.getImageData(0, 0, size, size);
  return { data: id.data, width: size, height: size };
}

export const mount: Mount = (root, ctx) => {
  let gone = false;
  let sourceMode: 'upload' | 'text' = 'upload';
  let sourceImg: Img | null = null;
  let sourceName = '';
  let sourceSvg: string | null = null;

  // Styling & export state
  let fit: 'contain' | 'cover' = 'contain';
  let bgTransparent = true;
  let bgColor = '#ffffff';
  let paddingPct = 8;
  let radiusPct = 0;
  let icoExtended = false;
  let showSafeGuide = true;

  // Text/emoji monogram state
  let monoText = 'SU';
  let monoBg1 = '#4f46e5';
  let monoBg2 = '#06b6d4';
  let monoGrad = true;
  let monoFg = '#ffffff';
  let monoFont: TextFontStyle = 'sans';
  let monoRadius = 22;

  // Manifest / HTML state
  let appName = 'My Web App';
  let shortName = 'MyApp';
  let themeColor = '#4f46e5';
  let basePath = '/';

  // Generated outputs
  let assets: GeneratedAsset[] = [];
  let previewUrls: string[] = [];
  let busy = false;

  const revokePreviews = () => {
    for (const u of previewUrls) URL.revokeObjectURL(u);
    previewUrls = [];
  };

  // ---- Mode switch ----
  const modeSeg = segmented<'upload' | 'text'>(
    [['upload', 'Upload / camera logo'], ['text', 'Create from text / emoji']],
    sourceMode,
    (v) => {
      sourceMode = v;
      syncMode();
      if (v === 'text') void refreshTextSource();
      else updatePreviews();
    },
  );

  // ---- Upload / camera picker (uses imagePicker so camera/webcam works on PC + mobile) ----
  const uploadInfo = h('div', { class: 'fav-source-info muted small', role: 'status', 'aria-live': 'polite' }, '');
  const handleFile = async (file: File) => {
    uploadInfo.textContent = `Loading ${file.name}…`;
    try {
      if (isSvgFile(file)) {
        const text = await file.text();
        sourceImg = await rasterizeSvg(text, 1024);
        sourceSvg = text;
      } else {
        const { loadImg } = await import('../lib/imgio');
        sourceImg = await loadImg(file);
        sourceSvg = null;
      }
      sourceName = file.name;
      uploadInfo.textContent = `Loaded ${file.name} (${sourceImg.width} × ${sourceImg.height} px${sourceSvg ? ' · vector SVG preserved' : ''})`;
      if (appName === 'My Web App') {
        const base = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
        if (base) {
          appName = base.slice(0, 32);
          shortName = base.slice(0, 12);
          appNameIn.value = appName;
          shortNameIn.value = shortName;
        }
      }
      updatePreviews();
    } catch (e) {
      uploadInfo.textContent = '';
      toast(`${file.name}: ${errMsg(e)}`, 'err');
    }
  };

  const picker = imagePicker({
    accept: 'image/*,.svg,.heic,.heif',
    label: 'Choose a logo or image',
    hint: 'SVG, PNG, JPG, WebP, HEIC — or drop / paste (Ctrl+V) · processed on your device',
    onFiles: async (files) => { if (files[0]) await handleFile(files[0]); },
  });

  const onPaste = (e: ClipboardEvent) => {
    if (sourceMode !== 'upload') return;
    const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
    if (f) { e.preventDefault(); void handleFile(f); }
  };
  addEventListener('paste', onPaste);

  const uploadPane = h('div', { class: 'fav-pane' }, picker, uploadInfo);

  // ---- Text / emoji generator pane ----
  const monoTextIn = input({ value: monoText, placeholder: '1–3 letters or emoji', attrs: { class: 'input', maxlength: '6', 'aria-label': 'Icon text or emoji' }, onInput: (v) => { monoText = v; void refreshTextSource(); } }) as HTMLInputElement;
  const monoBg1In = h('input', { type: 'color', class: 'fav-color', value: monoBg1, 'aria-label': 'Background colour', onInput: (e: Event) => { monoBg1 = (e.target as HTMLInputElement).value; themeColor = monoBg1; themeIn.value = monoBg1; bgColor = monoBg1; bgColorIn.value = monoBg1; void refreshTextSource(); } }) as HTMLInputElement;
  const monoBg2In = h('input', { type: 'color', class: 'fav-color', value: monoBg2, 'aria-label': 'Gradient second colour', onInput: (e: Event) => { monoBg2 = (e.target as HTMLInputElement).value; void refreshTextSource(); } }) as HTMLInputElement;
  const monoFgIn = h('input', { type: 'color', class: 'fav-color', value: monoFg, 'aria-label': 'Text colour', onInput: (e: Event) => { monoFg = (e.target as HTMLInputElement).value; void refreshTextSource(); } }) as HTMLInputElement;
  const monoGradTog = toggle('Diagonal gradient', monoGrad, (v) => { monoGrad = v; void refreshTextSource(); });
  const monoFontSel = select<TextFontStyle>(
    [['sans', 'Sans-serif'], ['rounded', 'Rounded'], ['serif', 'Serif'], ['mono', 'Monospace']],
    monoFont,
    (v) => { monoFont = v; void refreshTextSource(); },
    'Font style',
  );
  const monoRadVal = h('span', { class: 'muted small' }, `${monoRadius}%`);
  const monoRadIn = h('input', {
    type: 'range', min: '0', max: '50', value: String(monoRadius), 'aria-label': 'Text icon corner radius',
    onInput: (e: Event) => { monoRadius = Number((e.target as HTMLInputElement).value); monoRadVal.textContent = `${monoRadius}%`; void refreshTextSource(); },
  }) as HTMLInputElement;

  const emojiRow = h('div', { class: 'fav-emoji-row' },
    h('span', { class: 'muted small' }, 'Quick emoji:'),
    ...EMOJI_PRESETS.map((em) => h('button', {
      type: 'button', class: 'fav-emoji-btn', 'aria-label': `Use ${em} emoji`,
      onClick: () => { monoText = em; monoTextIn.value = em; void refreshTextSource(); },
    }, em)),
  );

  const textPane = h('div', { class: 'fav-pane' },
    h('div', { class: 'fav-grid-3' },
      field('Letters or emoji', monoTextIn),
      field('Font style', monoFontSel),
      field('Corner radius', h('div', { class: 'fav-range-row' }, monoRadIn, monoRadVal)),
    ),
    h('div', { class: 'fav-color-bar' },
      field('Background', monoBg1In),
      field('Gradient end', monoBg2In),
      field('Text', monoFgIn),
      h('div', { class: 'fav-tog-align' }, monoGradTog),
    ),
    emojiRow,
  );

  let textRenderSeq = 0;
  async function refreshTextSource() {
    const my = ++textRenderSeq;
    const svg = buildTextIconSvg({
      text: monoText,
      bgColor: monoBg1,
      bgColor2: monoBg2,
      useGradient: monoGrad,
      textColor: monoFg,
      fontStyle: monoFont,
      radiusPct: monoRadius,
    });
    const img = await rasterizeSvg(svg, 512);
    if (gone || my !== textRenderSeq || sourceMode !== 'text') return;
    sourceImg = img;
    sourceSvg = svg;
    sourceName = 'icon.svg';
    updatePreviews();
  }

  // ---- Styling & Manifest options card ----
  const fitSeg = segmented<'contain' | 'cover'>(
    [['contain', 'Contain (full logo)'], ['cover', 'Cover (crop square)']],
    fit,
    (v) => { fit = v; updatePreviews(); },
  );
  const bgSeg = segmented<'transparent' | 'solid'>(
    [['transparent', 'Transparent'], ['solid', 'Solid fill']],
    bgTransparent ? 'transparent' : 'solid',
    (v) => { bgTransparent = v === 'transparent'; updatePreviews(); },
  );
  const bgColorIn = h('input', {
    type: 'color', class: 'fav-color', value: bgColor, 'aria-label': 'Icon background colour',
    onInput: (e: Event) => { bgColor = (e.target as HTMLInputElement).value; updatePreviews(); },
  }) as HTMLInputElement;
  const padVal = h('span', { class: 'muted small' }, `${paddingPct}%`);
  const padIn = h('input', {
    type: 'range', min: '0', max: '30', value: String(paddingPct), 'aria-label': 'Logo padding percent',
    onInput: (e: Event) => { paddingPct = Number((e.target as HTMLInputElement).value); padVal.textContent = `${paddingPct}%`; updatePreviews(); },
  }) as HTMLInputElement;
  const radVal = h('span', { class: 'muted small' }, `${radiusPct}%`);
  const radIn = h('input', {
    type: 'range', min: '0', max: '50', value: String(radiusPct), 'aria-label': 'Icon corner radius percent',
    onInput: (e: Event) => { radiusPct = Number((e.target as HTMLInputElement).value); radVal.textContent = `${radiusPct}%`; updatePreviews(); },
  }) as HTMLInputElement;

  const appNameIn = input({ value: appName, placeholder: 'My Web App', attrs: { class: 'input', 'aria-label': 'App name for webmanifest' }, onInput: (v) => { appName = v; syncMockTitles(); } }) as HTMLInputElement;
  const shortNameIn = input({ value: shortName, placeholder: 'MyApp', attrs: { class: 'input', maxlength: '16', 'aria-label': 'Short name for home screen' }, onInput: (v) => { shortName = v; syncMockTitles(); } }) as HTMLInputElement;
  const themeIn = h('input', {
    type: 'color', class: 'fav-color', value: themeColor, 'aria-label': 'PWA theme colour',
    onInput: (e: Event) => { themeColor = (e.target as HTMLInputElement).value; },
  }) as HTMLInputElement;
  const basePathIn = input({ value: basePath, placeholder: '/', attrs: { class: 'input', 'aria-label': 'Icon URL path prefix' }, onInput: (v) => { basePath = v; } }) as HTMLInputElement;
  const icoExtTog = toggle('Include 64×64 & 256×256 inside favicon.ico (default: 16, 32, 48)', icoExtended, (v) => { icoExtended = v; });

  const optionsCard = card('Style & App Manifest',
    h('div', { class: 'fav-seg-row' }, fitSeg, bgSeg),
    h('div', { class: 'fav-grid-3' },
      field('Background / iOS fill', h('div', { class: 'fav-color-inline' }, bgColorIn, h('span', { class: 'muted small' }, 'Used for iOS & maskable'))),
      field('Padding', h('div', { class: 'fav-range-row' }, padIn, padVal)),
      field('Corner radius', h('div', { class: 'fav-range-row' }, radIn, radVal)),
    ),
    h('div', { class: 'fav-grid-4' },
      field('App name', appNameIn),
      field('Short name', shortNameIn),
      field('URL path', basePathIn),
      field('Theme colour', themeIn),
    ),
    h('div', { class: 'fav-opt-row' }, icoExtTog),
  );

  // ---- Live Preview Card ----
  const tabLightCanvas = h('canvas', { class: 'fav-tab-ic', width: '32', height: '32', 'aria-label': 'Light browser tab favicon preview' }) as HTMLCanvasElement;
  const tabDarkCanvas = h('canvas', { class: 'fav-tab-ic', width: '32', height: '32', 'aria-label': 'Dark browser tab favicon preview' }) as HTMLCanvasElement;
  const iosCanvas = h('canvas', { class: 'fav-ios-ic', width: '128', height: '128', 'aria-label': 'iOS home screen icon preview' }) as HTMLCanvasElement;
  const maskCircleCanvas = h('canvas', { class: 'fav-mask-ic', width: '128', height: '128', 'aria-label': 'Android circular maskable icon preview' }) as HTMLCanvasElement;
  const maskSquircleCanvas = h('canvas', { class: 'fav-mask-ic', width: '128', height: '128', 'aria-label': 'Android squircle maskable icon preview' }) as HTMLCanvasElement;

  const tabLightTitle = h('span', { class: 'fav-tab-title' }, appName);
  const tabDarkTitle = h('span', { class: 'fav-tab-title' }, appName);
  const iosLabel = h('span', { class: 'fav-home-label' }, shortName);
  const safeRing1 = h('span', { class: 'fav-safe-ring', 'aria-hidden': 'true' });
  const safeRing2 = h('span', { class: 'fav-safe-ring', 'aria-hidden': 'true' });
  const safeTog = toggle('Show W3C maskable 80% safe-zone guide', showSafeGuide, (v) => {
    showSafeGuide = v;
    safeRing1.hidden = !v;
    safeRing2.hidden = !v;
  });

  const syncMockTitles = () => {
    tabLightTitle.textContent = appName.trim() || 'My Web App';
    tabDarkTitle.textContent = appName.trim() || 'My Web App';
    iosLabel.textContent = shortName.trim() || appName.trim().slice(0, 12) || 'MyApp';
  };

  const previewEmpty = note('Choose a logo above (or switch to “Create from text / emoji”) to preview browser tabs, iOS home screen, and Android adaptive icons.', 'info');
  const previewStage = h('div', { class: 'fav-preview-stage' },
    h('div', { class: 'fav-mock-group' },
      h('div', { class: 'fav-mock-label muted small' }, 'Browser tabs (light & dark)'),
      h('div', { class: 'fav-tab-mock fav-tab-light' }, tabLightCanvas, tabLightTitle, h('span', { class: 'fav-tab-x', 'aria-hidden': 'true' }, '×')),
      h('div', { class: 'fav-tab-mock fav-tab-dark' }, tabDarkCanvas, tabDarkTitle, h('span', { class: 'fav-tab-x', 'aria-hidden': 'true' }, '×')),
    ),
    h('div', { class: 'fav-mock-group fav-mock-center' },
      h('div', { class: 'fav-mock-label muted small' }, 'iOS Home Screen (180×180)'),
      h('div', { class: 'fav-ios-wrap' }, iosCanvas, iosLabel),
    ),
    h('div', { class: 'fav-mock-group fav-mock-center' },
      h('div', { class: 'fav-mock-label muted small' }, 'Android Adaptive (maskable)'),
      h('div', { class: 'fav-mask-pair' },
        h('div', { class: 'fav-mask-shell fav-mask-circle' }, maskCircleCanvas, safeRing1),
        h('div', { class: 'fav-mask-shell fav-mask-squircle' }, maskSquircleCanvas, safeRing2),
      ),
    ),
  );
  previewStage.hidden = true;

  const genBtn = button('Generate full icon pack', () => void generatePack(), { variant: 'primary', icon: 'Sparkles' });
  const genStatus = h('div', { class: 'fav-status', role: 'status', 'aria-live': 'polite' });

  const previewCard = card('Live Previews & Generate',
    previewEmpty,
    previewStage,
    h('div', { class: 'fav-preview-footer' }, safeTog, genBtn),
    genStatus,
  );

  // ---- Output area ----
  const outEl = h('div', { class: 'fav-out' });

  function drawTo(canvas: HTMLCanvasElement, img: Img) {
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  }

  function updatePreviews() {
    if (!sourceImg) {
      previewEmpty.hidden = false;
      previewStage.hidden = true;
      return;
    }
    previewEmpty.hidden = true;
    previewStage.hidden = false;
    const common = {
      bgTransparent: sourceMode === 'text' ? true : bgTransparent,
      bgColor: sourceMode === 'text' ? monoBg1 : bgColor,
      paddingPct: sourceMode === 'text' ? 0 : paddingPct,
      radiusPct: sourceMode === 'text' ? 0 : radiusPct,
      fit,
    };
    const tabImg = renderMasterSquare(sourceImg, 32, common);
    drawTo(tabLightCanvas, tabImg);
    drawTo(tabDarkCanvas, tabImg);
    const iosImg = renderMasterSquare(sourceImg, 128, { ...common, opaque: true });
    drawTo(iosCanvas, iosImg);
    const maskImg = renderMasterSquare(sourceImg, 128, { ...common, opaque: true, maskable: true });
    drawTo(maskCircleCanvas, maskImg);
    drawTo(maskSquircleCanvas, maskImg);
  }

  async function generatePack() {
    if (busy) return;
    if (!sourceImg) {
      toast('Choose a logo image or switch to Create from text / emoji first.', 'info');
      return;
    }
    busy = true;
    genBtn.disabled = true;
    genStatus.textContent = 'Resizing with Lanczos-3 WASM and optimizing PNGs with OxiPNG WASM…';
    revokePreviews();
    clear(outEl);

    try {
      const { resizeImg, encodeImg } = await import('../lib/imgio');
      const common = {
        bgTransparent: sourceMode === 'text' ? true : bgTransparent,
        bgColor: sourceMode === 'text' ? monoBg1 : bgColor,
        paddingPct: sourceMode === 'text' ? 0 : paddingPct,
        radiusPct: sourceMode === 'text' ? 0 : radiusPct,
        fit,
      };

      // Build three crisp 512×512 masters (standard, opaque iOS, maskable Android) then Lanczos-3 downscale in WASM
      const masterStd = renderMasterSquare(sourceImg, 512, common);
      const masterOpaque = renderMasterSquare(sourceImg, 512, { ...common, opaque: true });
      const masterMaskable = renderMasterSquare(sourceImg, 512, { ...common, opaque: true, maskable: true });

      const pngBySize = new Map<number, Uint8Array>();
      const built: GeneratedAsset[] = [];

      const encodeAt = async (master: Img, size: number): Promise<Uint8Array> => {
        const resized = size === master.width ? master : await resizeImg(master, size, size);
        const blob = await encodeImg(resized, 'png', 100);
        return new Uint8Array(await blob.arrayBuffer());
      };

      for (const spec of ICON_SPECS) {
        if (gone) return;
        const master = spec.maskable ? masterMaskable : spec.opaque ? masterOpaque : masterStd;
        const bytes = await encodeAt(master, spec.size);
        if (!spec.opaque && !spec.maskable) pngBySize.set(spec.size, bytes);
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' }));
        previewUrls.push(url);
        built.push({ name: spec.name, label: spec.label, sizeText: `${spec.size}×${spec.size}`, mime: 'image/png', bytes, previewUrl: url });
      }

      // Build multi-resolution favicon.ico
      const icoSizes = icoExtended ? EXTENDED_ICO_SIZES : DEFAULT_ICO_SIZES;
      const icoFrames: Array<{ size: number; png: Uint8Array }> = [];
      for (const sz of icoSizes) {
        let png = pngBySize.get(sz);
        if (!png) png = await encodeAt(masterStd, sz);
        icoFrames.push({ size: sz, png });
      }
      const icoBytes = encodeIco(icoFrames);
      const icoPreviewUrl = built.find((a) => a.name === 'favicon-48x48.png')?.previewUrl;
      built.unshift({
        name: 'favicon.ico',
        label: `Multi-size ICO (${icoSizes.join('/')} px)`,
        sizeText: `${icoSizes.length} sizes`,
        mime: 'image/x-icon',
        bytes: icoBytes,
        previewUrl: icoPreviewUrl,
      });

      // Include optimized favicon.svg if vector source or text/emoji mode
      let hasSvg = false;
      if (sourceSvg) {
        let svgText = sourceSvg;
        try {
          const { svgo } = await import('../wasm/svgo');
          const opt = (await svgo()).optimise(svgText, { safe: true });
          if (opt && opt.includes('<svg')) svgText = opt;
        } catch { /* fall back to original SVG if OXVG rejects an unusual element */ }
        const svgBytes = utf8Bytes(svgText);
        const svgUrl = URL.createObjectURL(new Blob([svgBytes as BlobPart], { type: 'image/svg+xml' }));
        previewUrls.push(svgUrl);
        built.splice(1, 0, {
          name: 'favicon.svg',
          label: 'Scalable vector favicon',
          sizeText: 'Vector',
          mime: 'image/svg+xml',
          bytes: svgBytes,
          previewUrl: svgUrl,
        });
        hasSvg = true;
      }

      // site.webmanifest & HTML <head> snippet
      const manifestText = buildWebManifest({
        appName,
        shortName,
        themeColor,
        backgroundColor: sourceMode === 'text' ? monoBg1 : bgColor,
        basePath,
      });
      built.push({
        name: 'site.webmanifest',
        label: 'W3C PWA Web App Manifest',
        sizeText: 'JSON',
        mime: 'application/manifest+json',
        bytes: utf8Bytes(manifestText),
      });

      const htmlSnippet = buildHtmlHeadSnippet({
        basePath,
        themeColor,
        tileColor: sourceMode === 'text' ? monoBg1 : bgColor,
        includeSvg: hasSvg,
        appTitle: shortName || appName,
      });

      assets = built;
      const zipBytes = packFaviconZip(assets.map((a) => ({ name: a.name, bytes: a.bytes })));
      const totalUnzipped = assets.reduce((s, a) => s + a.bytes.length, 0);

      if (gone) return;
      genStatus.textContent = `Generated ${assets.length} files (${fmtBytes(totalUnzipped)} total, ${fmtBytes(zipBytes.length)} zipped).`;
      renderOutputs(assets, zipBytes, htmlSnippet, manifestText);
    } catch (e) {
      genStatus.textContent = '';
      toast(`Generation failed: ${errMsg(e)}`, 'err');
    } finally {
      busy = false;
      genBtn.disabled = false;
    }
  }

  function renderOutputs(built: GeneratedAsset[], zipBytes: Uint8Array, htmlSnippet: string, manifestText: string) {
    clear(outEl);
    const saveOne = async (a: GeneratedAsset) => {
      const blob = new Blob([a.bytes as BlobPart], { type: a.mime });
      if (ctx.isMobile) await shareOrDownload(blob, a.name);
      else downloadBlob(blob, a.name);
    };
    const icoAsset = built.find((a) => a.name === 'favicon.ico');

    const bundleCard = card('Generated Icon Pack',
      h('div', { class: 'fav-dl-bar' },
        button(`Download all — favicons.zip (${fmtBytes(zipBytes.length)})`, () => {
          downloadBlob(new Blob([zipBytes as BlobPart], { type: 'application/zip' }), 'favicons.zip');
          toast(`Downloaded favicons.zip (${built.length} files)`, 'ok');
        }, { variant: 'primary', icon: 'Download' }),
        icoAsset ? button(`Download favicon.ico (${fmtBytes(icoAsset.bytes.length)})`, () => void saveOne(icoAsset), { variant: 'secondary', icon: 'Download' }) : null,
      ),
      h('div', { class: 'fav-asset-grid' }, ...built.map((a) => h('div', { class: 'fav-asset-card' },
        a.previewUrl
          ? h('div', { class: 'fav-thumb-box' }, h('img', { src: a.previewUrl, alt: `${a.name} preview`, class: 'fav-thumb-img' }))
          : h('div', { class: 'fav-thumb-box fav-thumb-code' }, '{}'),
        h('div', { class: 'fav-asset-info' },
          h('strong', { class: 'fav-asset-name' }, a.name),
          h('span', { class: 'muted small' }, `${a.sizeText} · ${fmtBytes(a.bytes.length)}`),
          h('span', { class: 'muted small' }, a.label),
        ),
        button('Save', () => void saveOne(a), { variant: 'secondary', small: true, icon: 'Download' }),
      ))),
    );

    const htmlCard = card('HTML <head> tags',
      h('div', { class: 'fav-code-wrap', tabindex: '0', role: 'region', 'aria-label': 'HTML head tags snippet' },
        h('pre', { class: 'fav-code' }, h('code', null, htmlSnippet)),
      ),
      h('div', { class: 'fav-code-actions' },
        button('Copy HTML tags', () => void copy(htmlSnippet), { variant: 'secondary', icon: 'Copy' }),
      ),
    );

    const manifestCard = card('site.webmanifest',
      h('div', { class: 'fav-code-wrap', tabindex: '0', role: 'region', 'aria-label': 'Web app manifest JSON' },
        h('pre', { class: 'fav-code' }, h('code', null, manifestText)),
      ),
      h('div', { class: 'fav-code-actions' },
        button('Copy manifest JSON', () => void copy(manifestText), { variant: 'secondary', icon: 'Copy' }),
      ),
    );

    outEl.append(bundleCard, htmlCard, manifestCard);
  }

  function syncMode() {
    uploadPane.hidden = sourceMode !== 'upload';
    textPane.hidden = sourceMode !== 'text';
  }
  syncMode();

  const sourceCard = card('Source Icon',
    h('div', { class: 'fav-mode-bar' }, modeSeg),
    uploadPane,
    textPane,
  );

  root.append(sourceCard, optionsCard, previewCard, outEl);

  return () => {
    gone = true;
    removeEventListener('paste', onPaste);
    picker.camera?.dispose();
    revokePreviews();
  };
};
