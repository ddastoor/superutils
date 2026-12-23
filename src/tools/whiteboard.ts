// Whiteboard / Sketch Diagrams (potentials #21 — Documents, PC only).
// Hand-drawn diagramming canvas powered by roughjs (MIT, 170 KB) with full .excalidraw v2 JSON open/save,
// shapes, arrows, freehand pen, sticky notes, inline labels, pan/zoom, undo/redo, 2× OxiPNG & SVGO SVG export.
import rough from 'roughjs';
import {
  h, card, stack, row, button, select, toggle,
  downloadBlob, toast, fmtBytes, errMsg,
  type Mount,
} from '../ui';
import {
  WHITEBOARD_TEMPLATES, WhiteboardHistory,
  nextElementId, nextSeed, cloneElements, getElementBounds, getSceneBounds,
  hitTestScene, snapValue, exportExcalidrawJson, importExcalidrawJson,
  type ToolKind, type ElementKind, type FillStyle, type SketchElement,
} from '../lib/whiteboard';
import './whiteboard.css';

const TOOLS: Array<{ id: ToolKind; label: string; key: string }> = [
  { id: 'select',    label: 'Select',    key: 'V' },
  { id: 'rectangle', label: 'Box',       key: 'R' },
  { id: 'ellipse',   label: 'Ellipse',   key: 'O' },
  { id: 'diamond',   label: 'Diamond',   key: 'D' },
  { id: 'arrow',     label: 'Arrow',     key: 'A' },
  { id: 'line',      label: 'Line',      key: 'L' },
  { id: 'freedraw',  label: 'Pen',       key: 'P' },
  { id: 'sticky',    label: 'Sticky',    key: 'S' },
  { id: 'text',      label: 'Text',      key: 'T' },
];

const STROKE_SWATCHES = ['#1e293b', '#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c'];
const FILL_SWATCHES = ['transparent', '#dbeafe', '#dcfce7', '#fef08a', '#fee2e2', '#f3e8ff'];

function drawArrowhead(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string, sw: number) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.max(11, sw * 4.5);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = sw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - len * Math.cos(ang - 0.45), y2 - len * Math.sin(ang - 0.45));
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - len * Math.cos(ang + 0.45), y2 - len * Math.sin(ang + 0.45));
  ctx.stroke();
  ctx.restore();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  maxW: number,
  fontSize: number,
  color: string,
  align: 'center' | 'left',
) {
  const lines = text.split('\n');
  const lh = fontSize * 1.28;
  ctx.save();
  ctx.font = `600 ${fontSize}px "Comic Sans MS", "Segoe Print", "Bradley Hand", system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const startY = align === 'center' ? cy - ((lines.length - 1) * lh) / 2 : cy + fontSize * 0.55;
  lines.forEach((line, i) => {
    ctx.fillText(line, cx, startY + i * lh, Math.max(24, maxW));
  });
  ctx.restore();
}

function drawElementCanvas(rc: ReturnType<typeof rough.canvas>, ctx: CanvasRenderingContext2D, el: SketchElement) {
  ctx.save();
  ctx.globalAlpha = Math.max(0.1, Math.min(1, el.opacity / 100));
  const opts = {
    stroke: el.strokeColor,
    fill: el.backgroundColor !== 'transparent' ? el.backgroundColor : undefined,
    fillStyle: el.fillStyle,
    strokeWidth: el.strokeWidth,
    roughness: el.roughness,
    seed: el.seed,
  };
  const b = getElementBounds(el);

  if (el.type === 'rectangle' || el.type === 'sticky') {
    if (el.type === 'sticky') {
      ctx.save();
      ctx.shadowColor = 'rgba(15, 23, 42, 0.16)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = el.backgroundColor === 'transparent' ? '#fef08a' : el.backgroundColor;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.restore();
      rc.rectangle(b.x, b.y, b.w, b.h, { ...opts, fill: undefined, strokeWidth: 1.5, roughness: Math.min(1, el.roughness) });
    } else {
      rc.rectangle(b.x, b.y, b.w, b.h, opts);
    }
    if (el.text) {
      drawWrappedText(ctx, el.text, b.x + b.w / 2, b.y + b.h / 2, b.w - 16, el.fontSize, el.strokeColor, 'center');
    }
  } else if (el.type === 'ellipse') {
    rc.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w, b.h, opts);
    if (el.text) {
      drawWrappedText(ctx, el.text, b.x + b.w / 2, b.y + b.h / 2, b.w * 0.78, el.fontSize, el.strokeColor, 'center');
    }
  } else if (el.type === 'diamond') {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    rc.polygon([[cx, b.y], [b.x + b.w, cy], [cx, b.y + b.h], [b.x, cy]], opts);
    if (el.text) {
      drawWrappedText(ctx, el.text, cx, cy, b.w * 0.62, el.fontSize, el.strokeColor, 'center');
    }
  } else if ((el.type === 'line' || el.type === 'arrow') && el.points && el.points.length >= 2) {
    const pts: Array<[number, number]> = el.points.map(([px, py]) => [el.x + px, el.y + py]);
    rc.linearPath(pts, { ...opts, fill: undefined });
    if (el.type === 'arrow') {
      const [x1, y1] = pts[pts.length - 2];
      const [x2, y2] = pts[pts.length - 1];
      drawArrowhead(ctx, x1, y1, x2, y2, el.strokeColor, el.strokeWidth);
    }
  } else if (el.type === 'freedraw' && el.points && el.points.length >= 2) {
    ctx.strokeStyle = el.strokeColor;
    ctx.lineWidth = el.strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(el.x + el.points[0][0], el.y + el.points[0][1]);
    for (let i = 1; i < el.points.length; i++) {
      ctx.lineTo(el.x + el.points[i][0], el.y + el.points[i][1]);
    }
    ctx.stroke();
  } else if (el.type === 'text') {
    drawWrappedText(ctx, el.text || 'Text', b.x, b.y, 1200, el.fontSize, el.strokeColor, 'left');
  }
  ctx.restore();
}

function buildStandaloneSvg(elements: SketchElement[], background: string): string {
  const bounds = getSceneBounds(elements, 28);
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('xmlns', svgNS);
  svg.setAttribute('width', String(bounds.w));
  svg.setAttribute('height', String(bounds.h));
  svg.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`);

  const bgRect = document.createElementNS(svgNS, 'rect');
  bgRect.setAttribute('x', String(bounds.x));
  bgRect.setAttribute('y', String(bounds.y));
  bgRect.setAttribute('width', String(bounds.w));
  bgRect.setAttribute('height', String(bounds.h));
  bgRect.setAttribute('fill', background);
  svg.appendChild(bgRect);

  const rs = rough.svg(svg);
  const addText = (text: string, x: number, y: number, fontSize: number, color: string, anchor: 'middle' | 'start') => {
    const lines = text.split('\n');
    const lh = fontSize * 1.28;
    const startY = anchor === 'middle' ? y - ((lines.length - 1) * lh) / 2 : y + fontSize;
    lines.forEach((line, i) => {
      const t = document.createElementNS(svgNS, 'text');
      t.setAttribute('x', String(Math.round(x)));
      t.setAttribute('y', String(Math.round(startY + i * lh)));
      t.setAttribute('fill', color);
      t.setAttribute('font-family', 'system-ui, sans-serif');
      t.setAttribute('font-size', String(fontSize));
      t.setAttribute('font-weight', '600');
      t.setAttribute('text-anchor', anchor);
      t.setAttribute('dominant-baseline', 'middle');
      t.textContent = line;
      svg.appendChild(t);
    });
  };

  for (const el of elements) {
    const g = document.createElementNS(svgNS, 'g');
    if (el.opacity < 100) g.setAttribute('opacity', String(el.opacity / 100));
    const opts = {
      stroke: el.strokeColor,
      fill: el.backgroundColor !== 'transparent' ? el.backgroundColor : undefined,
      fillStyle: el.fillStyle,
      strokeWidth: el.strokeWidth,
      roughness: el.roughness,
      seed: el.seed,
    };
    const b = getElementBounds(el);
    if (el.type === 'rectangle' || el.type === 'sticky') {
      if (el.type === 'sticky') {
        const bg = document.createElementNS(svgNS, 'rect');
        bg.setAttribute('x', String(b.x));
        bg.setAttribute('y', String(b.y));
        bg.setAttribute('width', String(b.w));
        bg.setAttribute('height', String(b.h));
        bg.setAttribute('fill', el.backgroundColor === 'transparent' ? '#fef08a' : el.backgroundColor);
        g.appendChild(bg);
        g.appendChild(rs.rectangle(b.x, b.y, b.w, b.h, { ...opts, fill: undefined, strokeWidth: 1.5 }));
      } else {
        g.appendChild(rs.rectangle(b.x, b.y, b.w, b.h, opts));
      }
      svg.appendChild(g);
      if (el.text) addText(el.text, b.x + b.w / 2, b.y + b.h / 2, el.fontSize, el.strokeColor, 'middle');
    } else if (el.type === 'ellipse') {
      g.appendChild(rs.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w, b.h, opts));
      svg.appendChild(g);
      if (el.text) addText(el.text, b.x + b.w / 2, b.y + b.h / 2, el.fontSize, el.strokeColor, 'middle');
    } else if (el.type === 'diamond') {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      g.appendChild(rs.polygon([[cx, b.y], [b.x + b.w, cy], [cx, b.y + b.h], [b.x, cy]], opts));
      svg.appendChild(g);
      if (el.text) addText(el.text, cx, cy, el.fontSize, el.strokeColor, 'middle');
    } else if ((el.type === 'line' || el.type === 'arrow') && el.points && el.points.length >= 2) {
      const pts: Array<[number, number]> = el.points.map(([px, py]) => [el.x + px, el.y + py]);
      g.appendChild(rs.linearPath(pts, { ...opts, fill: undefined }));
      if (el.type === 'arrow') {
        const [x1, y1] = pts[pts.length - 2];
        const [x2, y2] = pts[pts.length - 1];
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const len = Math.max(11, el.strokeWidth * 4.5);
        const head = document.createElementNS(svgNS, 'path');
        head.setAttribute('d', `M${x2 - len * Math.cos(ang - 0.45)} ${y2 - len * Math.sin(ang - 0.45)} L${x2} ${y2} L${x2 - len * Math.cos(ang + 0.45)} ${y2 - len * Math.sin(ang + 0.45)}`);
        head.setAttribute('fill', 'none');
        head.setAttribute('stroke', el.strokeColor);
        head.setAttribute('stroke-width', String(el.strokeWidth));
        head.setAttribute('stroke-linecap', 'round');
        g.appendChild(head);
      }
      svg.appendChild(g);
    } else if (el.type === 'freedraw' && el.points && el.points.length >= 2) {
      const p = document.createElementNS(svgNS, 'path');
      p.setAttribute('d', el.points.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${el.x + px} ${el.y + py}`).join(' '));
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', el.strokeColor);
      p.setAttribute('stroke-width', String(el.strokeWidth));
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      g.appendChild(p);
      svg.appendChild(g);
    } else if (el.type === 'text') {
      svg.appendChild(g);
      addText(el.text || 'Text', b.x, b.y, el.fontSize, el.strokeColor, 'start');
    }
  }
  return new XMLSerializer().serializeToString(svg);
}

export const mount: Mount = (root) => {
  let tool: ToolKind = 'select';
  let elements: SketchElement[] = cloneElements(WHITEBOARD_TEMPLATES[0].elements);
  let selectedId: string | null = null;
  let strokeColor = '#1e293b';
  let backgroundColor = '#dbeafe';
  let fillStyle: FillStyle = 'hachure';
  let strokeWidth = 2;
  let roughness = 1;
  let fontSize = 17;
  let gridOn = true;
  let canvasBg = '#ffffff';
  let zoom = 1;
  let panX = 24;
  let panY = 24;

  const history = new WhiteboardHistory(60);

  // Pointer interaction state
  let mode: 'idle' | 'drawing' | 'moving' | 'panning' = 'idle';
  let draftEl: SketchElement | null = null;
  let startWx = 0, startWy = 0;
  let moveStartX = 0, moveStartY = 0;
  let panStartX = 0, panStartY = 0;

  const live = h('div', { class: 'wb-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  // ---- Tool Strip ----
  const toolBar = h('div', { class: 'wb-tools', role: 'group', 'aria-label': 'Drawing tools' });
  function renderToolButtons() {
    toolBar.replaceChildren(...TOOLS.map((t) =>
      h('button', {
        type: 'button',
        class: ['wb-tool-btn', tool === t.id && 'is-on'],
        'aria-pressed': String(tool === t.id),
        title: `${t.label} (${t.key})`,
        onclick: () => { tool = t.id; if (tool !== 'select') selectedId = null; renderToolButtons(); syncInspector(); redraw(); },
      }, t.label),
    ));
  }

  // ---- Style & Action Bar ----
  const strokeSwatches = h('div', { class: 'wb-swatches', role: 'group', 'aria-label': 'Stroke color' },
    ...STROKE_SWATCHES.map((col) =>
      h('button', {
        type: 'button',
        class: 'wb-swatch',
        style: `background:${col}`,
        'aria-label': `Stroke color ${col}`,
        onclick: () => applyStyle({ strokeColor: col }),
      }),
    ),
  );
  const fillSwatches = h('div', { class: 'wb-swatches', role: 'group', 'aria-label': 'Fill color' },
    ...FILL_SWATCHES.map((col) =>
      h('button', {
        type: 'button',
        class: ['wb-swatch', col === 'transparent' && 'is-none'],
        style: col === 'transparent' ? '' : `background:${col}`,
        'aria-label': col === 'transparent' ? 'No fill (transparent)' : `Fill color ${col}`,
        onclick: () => applyStyle({ backgroundColor: col }),
      }),
    ),
  );

  const fillStyleSel = select<FillStyle>(
    [['hachure', 'Sketch hatch'], ['solid', 'Solid fill'], ['cross-hatch', 'Cross-hatch']],
    fillStyle,
    (v) => applyStyle({ fillStyle: v }),
    'Fill style',
  );
  const roughSel = select<string>(
    [['0', 'Crisp (0)'], ['1', 'Artist (1)'], ['2', 'Sketchy (2)']],
    String(roughness),
    (v) => applyStyle({ roughness: Number(v) }),
    'Sketchiness',
  );
  const swSel = select<string>(
    [['1', 'Thin (1px)'], ['2', 'Normal (2px)'], ['4', 'Bold (4px)']],
    String(strokeWidth),
    (v) => applyStyle({ strokeWidth: Number(v) }),
    'Stroke width',
  );

  const tplSel = h('select', { class: 'input wb-compact-sel', 'aria-label': 'Load diagram template' }) as HTMLSelectElement;
  tplSel.appendChild(h('option', { value: '' }, 'Templates…'));
  for (const t of WHITEBOARD_TEMPLATES) tplSel.appendChild(h('option', { value: t.id }, t.name));
  tplSel.addEventListener('change', () => {
    const pick = WHITEBOARD_TEMPLATES.find((t) => t.id === tplSel.value);
    tplSel.value = '';
    if (!pick) return;
    history.push(elements);
    elements = cloneElements(pick.elements);
    selectedId = null;
    panX = 24; panY = 24; zoom = 1;
    syncInspector();
    redraw();
    toast(`Loaded template: ${pick.name}`, 'ok');
    announce(`Loaded template ${pick.name} with ${elements.length} elements.`);
  });

  const gridToggle = toggle('Grid', gridOn, (v) => { gridOn = v; redraw(); });
  const zoomBadge = h('span', { class: 'mono small wb-zoom-lbl' }, '100%');
  const btnZoomOut = button('−', () => setZoom(zoom - 0.15), { small: true, variant: 'ghost', title: 'Zoom out' });
  const btnZoomReset = button('Reset view', () => { zoom = 1; panX = 24; panY = 24; zoomBadge.textContent = '100%'; redraw(); }, { small: true, variant: 'ghost' });
  const btnZoomIn = button('+', () => setZoom(zoom + 0.15), { small: true, variant: 'ghost', title: 'Zoom in' });

  const btnUndo = button('Undo', () => doUndo(), { small: true, icon: 'Undo2' });
  const btnRedo = button('Redo', () => doRedo(), { small: true, icon: 'Redo2' });
  const btnClear = button('Clear', () => {
    if (!elements.length) return;
    history.push(elements);
    elements = [];
    selectedId = null;
    syncInspector();
    redraw();
    toast('Canvas cleared (Undo to restore)', 'info');
  }, { small: true, variant: 'ghost', icon: 'Trash2' });

  // File Open / Save / Export buttons
  const openInput = h('input', { type: 'file', accept: '.excalidraw,.json,application/json', hidden: true, 'aria-label': 'Open .excalidraw file' }) as HTMLInputElement;
  openInput.addEventListener('change', async () => {
    const f = openInput.files?.[0];
    openInput.value = '';
    if (!f) return;
    try {
      const scene = importExcalidrawJson(await f.text());
      history.push(elements);
      elements = scene.elements;
      canvasBg = scene.background;
      gridOn = scene.grid;
      gridToggle.checked = gridOn;
      selectedId = null;
      syncInspector();
      redraw();
      toast(`Opened ${f.name} (${elements.length} shapes)`, 'ok');
      announce(`Opened ${f.name} with ${elements.length} elements.`);
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  });

  const btnOpenEx = button('Open .excalidraw', () => openInput.click(), { small: true, icon: 'Upload' });
  const btnSaveEx = button('Save .excalidraw', () => {
    const json = exportExcalidrawJson({ elements, background: canvasBg, grid: gridOn });
    downloadBlob(new Blob([json], { type: 'application/json' }), 'sketch-diagram.excalidraw');
    toast(`Saved sketch-diagram.excalidraw (${fmtBytes(json.length)})`, 'ok');
  }, { small: true, icon: 'Save' });
  const btnExportPng = button('Export PNG', () => void exportPng(), { small: true, variant: 'primary', icon: 'Image' });
  const btnExportSvg = button('Export SVG', () => void exportSvg(), { small: true, icon: 'FileCode' });

  // ---- Selected Element Inspector Bar ----
  const labelIn = h('input', { type: 'text', class: 'input wb-label-in', placeholder: 'Shape label (use \\n for new line)…', 'aria-label': 'Selected shape label' }) as HTMLInputElement;
  labelIn.addEventListener('input', () => {
    const el = getSelected();
    if (!el) return;
    el.text = labelIn.value.replace(/\\n/g, '\n');
    redraw();
  });
  const btnFwd = button('Front', () => reorderSelected(1), { small: true, variant: 'ghost' });
  const btnBack = button('Back', () => reorderSelected(-1), { small: true, variant: 'ghost' });
  const btnDup = button('Duplicate', () => duplicateSelected(), { small: true, variant: 'ghost', icon: 'Copy' });
  const btnDel = button('Delete', () => deleteSelected(), { small: true, variant: 'ghost', icon: 'Trash2' });

  const selBar = h('div', { class: 'wb-selbar' },
    h('span', { class: 'small muted' }, 'Selected:'),
    labelIn,
    btnFwd, btnBack, btnDup, btnDel,
  );
  selBar.hidden = true;

  // ---- Interactive Canvas Stage ----
  const canvas = h('canvas', {
    class: 'wb-canvas',
    width: '960',
    height: '540',
    tabindex: '0',
    role: 'img',
    'aria-label': 'Hand-drawn whiteboard sketch canvas',
  }) as HTMLCanvasElement;
  const stage = h('div', { class: 'wb-stage' }, canvas);
  const countBadge = h('span', { class: 'muted small mono' }, '');

  function getSelected(): SketchElement | null {
    return selectedId ? elements.find((e) => e.id === selectedId) || null : null;
  }

  function applyStyle(patch: Partial<SketchElement>) {
    if (patch.strokeColor !== undefined) strokeColor = patch.strokeColor;
    if (patch.backgroundColor !== undefined) backgroundColor = patch.backgroundColor;
    if (patch.fillStyle !== undefined) fillStyle = patch.fillStyle;
    if (patch.strokeWidth !== undefined) strokeWidth = patch.strokeWidth;
    if (patch.roughness !== undefined) roughness = patch.roughness;
    const sel = getSelected();
    if (sel) {
      history.push(elements);
      Object.assign(sel, patch);
      redraw();
    }
  }

  function syncInspector() {
    btnUndo.disabled = !history.canUndo();
    btnRedo.disabled = !history.canRedo();
    countBadge.textContent = `${elements.length} shape${elements.length === 1 ? '' : 's'}`;
    const sel = getSelected();
    selBar.hidden = !sel;
    if (sel) {
      labelIn.value = (sel.text || '').replace(/\n/g, '\\n');
    }
  }

  function setZoom(z: number) {
    zoom = Math.max(0.25, Math.min(3, Math.round(z * 100) / 100));
    zoomBadge.textContent = `${Math.round(zoom * 100)}%`;
    redraw();
  }

  function doUndo() {
    const prev = history.undo(elements);
    if (!prev) return;
    elements = prev;
    selectedId = null;
    syncInspector();
    redraw();
  }

  function doRedo() {
    const next = history.redo(elements);
    if (!next) return;
    elements = next;
    selectedId = null;
    syncInspector();
    redraw();
  }

  function reorderSelected(dir: 1 | -1) {
    const idx = elements.findIndex((e) => e.id === selectedId);
    if (idx < 0) return;
    history.push(elements);
    const [el] = elements.splice(idx, 1);
    if (dir > 0) elements.push(el);
    else elements.unshift(el);
    syncInspector();
    redraw();
  }

  function duplicateSelected() {
    const sel = getSelected();
    if (!sel) return;
    history.push(elements);
    const copy: SketchElement = {
      ...sel,
      id: nextElementId(),
      x: sel.x + 24,
      y: sel.y + 24,
      points: sel.points ? sel.points.map(([px, py]) => [px, py]) : undefined,
      seed: nextSeed(),
    };
    elements.push(copy);
    selectedId = copy.id;
    syncInspector();
    redraw();
  }

  function deleteSelected() {
    if (!selectedId) return;
    history.push(elements);
    elements = elements.filter((e) => e.id !== selectedId);
    selectedId = null;
    syncInspector();
    redraw();
  }

  function screenToWorld(clientX: number, clientY: number): [number, number] {
    const r = canvas.getBoundingClientRect();
    const sx = ((clientX - r.left) / Math.max(1, r.width)) * canvas.width;
    const sy = ((clientY - r.top) / Math.max(1, r.height)) * canvas.height;
    return [(sx - panX) / zoom, (sy - panY) / zoom];
  }

  function redraw() {
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = canvasBg;
    ctx.fillRect(0, 0, W, H);

    // Light dot grid
    if (gridOn) {
      const step = 20 * zoom;
      if (step >= 8) {
        ctx.fillStyle = '#cbd5e1';
        const ox = ((panX % step) + step) % step;
        const oy = ((panY % step) + step) % step;
        for (let x = ox; x < W; x += step) {
          for (let y = oy; y < H; y += step) {
            ctx.fillRect(Math.round(x), Math.round(y), 1.5, 1.5);
          }
        }
      }
    }

    ctx.save();
    ctx.translate(panX, panY);
    ctx.scale(zoom, zoom);
    const rc = rough.canvas(canvas);
    for (const el of elements) drawElementCanvas(rc, ctx, el);
    if (draftEl) drawElementCanvas(rc, ctx, draftEl);

    // Selection bounding box
    const sel = getSelected();
    if (sel) {
      const b = getElementBounds(sel);
      ctx.save();
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 1.5 / zoom;
      ctx.setLineDash([5 / zoom, 4 / zoom]);
      ctx.strokeRect(b.x - 5, b.y - 5, b.w + 10, b.h + 10);
      ctx.restore();
    }
    ctx.restore();
  }

  // ---- Pointer & Keyboard Events ----
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    const [wx, wy] = screenToWorld(e.clientX, e.clientY);
    if (e.button === 1 || e.shiftKey && tool === 'select' && !hitTestScene(elements, wx, wy)) {
      mode = 'panning';
      panStartX = e.clientX - panX;
      panStartY = e.clientY - panY;
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    if (tool === 'select') {
      const hit = hitTestScene(elements, wx, wy, 10 / zoom);
      selectedId = hit ? hit.id : null;
      syncInspector();
      if (hit) {
        history.push(elements);
        mode = 'moving';
        startWx = wx; startWy = wy;
        moveStartX = hit.x; moveStartY = hit.y;
        canvas.setPointerCapture(e.pointerId);
      }
      redraw();
      return;
    }

    const sx = snapValue(wx, gridOn && tool !== 'freedraw');
    const sy = snapValue(wy, gridOn && tool !== 'freedraw');

    if (tool === 'text') {
      history.push(elements);
      const el: SketchElement = {
        id: nextElementId(),
        type: 'text',
        x: sx, y: sy, width: 160, height: 32,
        text: 'Label',
        strokeColor, backgroundColor: 'transparent', fillStyle: 'solid',
        strokeWidth, roughness: 0, opacity: 100, fontSize, seed: nextSeed(),
      };
      elements.push(el);
      selectedId = el.id;
      tool = 'select';
      renderToolButtons();
      syncInspector();
      redraw();
      labelIn.focus();
      labelIn.select();
      return;
    }

    mode = 'drawing';
    startWx = sx; startWy = sy;
    const kind = tool as ElementKind;
    draftEl = {
      id: nextElementId(),
      type: kind,
      x: sx, y: sy, width: 1, height: 1,
      points: (kind === 'line' || kind === 'arrow' || kind === 'freedraw') ? [[0, 0], [1, 1]] : undefined,
      text: kind === 'sticky' ? 'Note' : undefined,
      strokeColor,
      backgroundColor: kind === 'sticky' ? '#fef08a' : backgroundColor,
      fillStyle: kind === 'sticky' ? 'solid' : fillStyle,
      strokeWidth, roughness, opacity: 100, fontSize, seed: nextSeed(),
    };
    canvas.setPointerCapture(e.pointerId);
    redraw();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (mode === 'idle') return;
    if (mode === 'panning') {
      panX = e.clientX - panStartX;
      panY = e.clientY - panStartY;
      redraw();
      return;
    }
    const [wx, wy] = screenToWorld(e.clientX, e.clientY);
    if (mode === 'moving') {
      const sel = getSelected();
      if (!sel) return;
      sel.x = snapValue(moveStartX + (wx - startWx), gridOn);
      sel.y = snapValue(moveStartY + (wy - startWy), gridOn);
      redraw();
      return;
    }
    if (mode === 'drawing' && draftEl) {
      if (draftEl.type === 'freedraw') {
        draftEl.points!.push([wx - draftEl.x, wy - draftEl.y]);
      } else if (draftEl.type === 'line' || draftEl.type === 'arrow') {
        const ex = snapValue(wx, gridOn) - draftEl.x;
        const ey = snapValue(wy, gridOn) - draftEl.y;
        draftEl.points = [[0, 0], [ex, ey]];
        draftEl.width = Math.abs(ex);
        draftEl.height = Math.abs(ey);
      } else {
        const ex = snapValue(wx, gridOn);
        const ey = snapValue(wy, gridOn);
        draftEl.width = ex - startWx;
        draftEl.height = ey - startWy;
      }
      redraw();
    }
  });

  canvas.addEventListener('pointerup', () => {
    if (mode === 'drawing' && draftEl) {
      // Normalize negative drag width/height; give single-click shapes a sensible default size
      if (draftEl.type !== 'line' && draftEl.type !== 'arrow' && draftEl.type !== 'freedraw') {
        if (Math.abs(draftEl.width) < 12 && Math.abs(draftEl.height) < 12) {
          draftEl.width = draftEl.type === 'sticky' ? 170 : 140;
          draftEl.height = draftEl.type === 'sticky' ? 120 : 80;
        } else {
          if (draftEl.width < 0) { draftEl.x += draftEl.width; draftEl.width = Math.abs(draftEl.width); }
          if (draftEl.height < 0) { draftEl.y += draftEl.height; draftEl.height = Math.abs(draftEl.height); }
        }
      }
      history.push(elements);
      elements.push(draftEl);
      selectedId = draftEl.id;
      draftEl = null;
      syncInspector();
    }
    mode = 'idle';
    redraw();
  });

  canvas.addEventListener('dblclick', () => {
    if (getSelected()) {
      labelIn.focus();
      labelIn.select();
    }
  });

  canvas.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom(zoom + (e.deltaY < 0 ? 0.12 : -0.12));
  }, { passive: false });

  const onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) doRedo(); else doUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) { e.preventDefault(); deleteSelected(); return; }
    const hit = TOOLS.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
    if (hit && !e.ctrlKey && !e.metaKey && !e.altKey) {
      tool = hit.id;
      renderToolButtons();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // ---- Export PNG (2× Retina via OxiPNG) & SVG (via svgo.wasm) ----
  async function exportPng() {
    if (!elements.length) { toast('Draw at least one shape first.', 'err'); return; }
    const b = getSceneBounds(elements, 28);
    const scale = 2;
    const off = document.createElement('canvas');
    off.width = Math.min(4096, b.w * scale);
    off.height = Math.min(4096, b.h * scale);
    const ctx = off.getContext('2d')!;
    ctx.fillStyle = canvasBg;
    ctx.fillRect(0, 0, off.width, off.height);
    ctx.scale(off.width / b.w, off.height / b.h);
    ctx.translate(-b.x, -b.y);
    const rc = rough.canvas(off);
    for (const el of elements) drawElementCanvas(rc, ctx, el);
    const imgData = ctx.getImageData(0, 0, off.width, off.height);
    try {
      const { encodeImg } = await import('../lib/imgio');
      const blob = await encodeImg({ data: imgData.data, width: off.width, height: off.height }, 'png', 100);
      downloadBlob(blob, 'sketch-diagram.png');
      toast(`Saved sketch-diagram.png (${off.width}×${off.height}, ${fmtBytes(blob.size)})`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  }

  async function exportSvg() {
    if (!elements.length) { toast('Draw at least one shape first.', 'err'); return; }
    const rawSvg = buildStandaloneSvg(elements, canvasBg);
    let finalSvg = rawSvg;
    try {
      const { svgo } = await import('../wasm/svgo');
      const opt = await svgo();
      const res = opt.optimise(rawSvg, { safe: true });
      if (res && res.length > 40) finalSvg = res;
    } catch { /* fall back to clean raw SVG */ }
    const blob = new Blob([finalSvg], { type: 'image/svg+xml' });
    downloadBlob(blob, 'sketch-diagram.svg');
    toast(`Saved sketch-diagram.svg (${fmtBytes(blob.size)})`, 'ok');
  }

  renderToolButtons();
  syncInspector();
  redraw();

  root.replaceChildren(
    card(null, stack(
      h('div', { class: 'wb-top' }, toolBar, h('div', { class: 'wb-file-bar' }, tplSel, btnOpenEx, btnSaveEx, btnExportSvg, btnExportPng, openInput)),
      h('div', { class: 'wb-stylebar' },
        h('span', { class: 'small muted' }, 'Stroke:'), strokeSwatches,
        h('span', { class: 'small muted' }, 'Fill:'), fillSwatches,
        fillStyleSel, roughSel, swSel,
        gridToggle,
        btnUndo, btnRedo, btnClear,
      ),
      selBar,
      stage,
      h('div', { class: 'wb-foot' },
        countBadge,
        row(btnZoomOut, zoomBadge, btnZoomIn, btnZoomReset),
      ),
      live,
    )),
  );

  return () => {
    window.removeEventListener('keydown', onKeyDown);
  };
};
