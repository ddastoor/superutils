// Whiteboard / Sketch Diagrams core (potentials #21 — Documents, PC only).
// Pure zero-DOM scene model, hit testing, bounding boxes, immutable undo/redo stack,
// Excalidraw v2 (.excalidraw) lossless export/import, and 4 hand-drawn starter templates.

export type ToolKind = 'select' | 'rectangle' | 'ellipse' | 'diamond' | 'line' | 'arrow' | 'freedraw' | 'sticky' | 'text';
export type ElementKind = Exclude<ToolKind, 'select'>;
export type FillStyle = 'hachure' | 'solid' | 'cross-hatch';

export interface SketchElement {
  id: string;
  type: ElementKind;
  x: number;
  y: number;
  width: number;
  height: number;
  points?: Array<[number, number]>; // relative to (x, y) for line, arrow, freedraw
  text?: string;
  strokeColor: string;
  backgroundColor: string; // 'transparent' or '#rrggbb'
  fillStyle: FillStyle;
  strokeWidth: number;
  roughness: number; // 0, 1, 2
  opacity: number;   // 10..100
  fontSize: number;
  seed: number;
}

export interface WhiteboardScene {
  elements: SketchElement[];
  background: string;
  grid: boolean;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

let uidSeq = 1;
export function nextElementId(): string {
  return `wb-${Date.now().toString(36)}-${uidSeq++}`;
}

export function nextSeed(): number {
  return Math.floor(Math.random() * 2147483640) + 1;
}

export function cloneElements(els: SketchElement[]): SketchElement[] {
  return els.map((e) => ({ ...e, points: e.points ? e.points.map(([px, py]) => [px, py] as [number, number]) : undefined }));
}

export function getElementBounds(el: SketchElement): Rect {
  if ((el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw') && el.points && el.points.length) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [px, py] of el.points) {
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    return {
      x: el.x + minX,
      y: el.y + minY,
      w: Math.max(8, maxX - minX),
      h: Math.max(8, maxY - minY),
    };
  }
  const x = el.width >= 0 ? el.x : el.x + el.width;
  const y = el.height >= 0 ? el.y : el.y + el.height;
  return { x, y, w: Math.max(8, Math.abs(el.width)), h: Math.max(8, Math.abs(el.height)) };
}

export function getSceneBounds(elements: SketchElement[], padding = 32): Rect {
  if (!elements.length) return { x: 0, y: 0, w: 800, h: 500 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of elements) {
    const b = getElementBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }
  return {
    x: Math.floor(minX - padding),
    y: Math.floor(minY - padding),
    w: Math.max(120, Math.ceil(maxX - minX + padding * 2)),
    h: Math.max(120, Math.ceil(maxY - minY + padding * 2)),
  };
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function hitTestElement(el: SketchElement, wx: number, wy: number, tol = 10): boolean {
  if ((el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw') && el.points && el.points.length >= 2) {
    for (let i = 0; i < el.points.length - 1; i++) {
      const [ax, ay] = el.points[i];
      const [bx, by] = el.points[i + 1];
      if (distToSegment(wx, wy, el.x + ax, el.y + ay, el.x + bx, el.y + by) <= tol + el.strokeWidth) {
        return true;
      }
    }
    return false;
  }
  const b = getElementBounds(el);
  if (el.type === 'ellipse') {
    const rx = Math.max(4, b.w / 2) + tol;
    const ry = Math.max(4, b.h / 2) + tol;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    return ((wx - cx) ** 2) / (rx * rx) + ((wy - cy) ** 2) / (ry * ry) <= 1;
  }
  if (el.type === 'diamond') {
    const hw = Math.max(4, b.w / 2) + tol;
    const hh = Math.max(4, b.h / 2) + tol;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    return Math.abs(wx - cx) / hw + Math.abs(wy - cy) / hh <= 1;
  }
  return wx >= b.x - tol && wx <= b.x + b.w + tol && wy >= b.y - tol && wy <= b.y + b.h + tol;
}

export function hitTestScene(elements: SketchElement[], wx: number, wy: number, tol = 10): SketchElement | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    if (hitTestElement(elements[i], wx, wy, tol)) return elements[i];
  }
  return null;
}

export function snapValue(v: number, enabled: boolean, grid = 20): number {
  return enabled ? Math.round(v / grid) * grid : Math.round(v);
}

// =========================================================================
// UNDO / REDO HISTORY STACK
// =========================================================================
export class WhiteboardHistory {
  private undoStack: SketchElement[][] = [];
  private redoStack: SketchElement[][] = [];
  private maxLen: number;

  constructor(maxLen = 60) {
    this.maxLen = maxLen;
  }

  push(snapshot: SketchElement[]): void {
    this.undoStack.push(cloneElements(snapshot));
    if (this.undoStack.length > this.maxLen) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  canUndo(): boolean { return this.undoStack.length > 0; }
  canRedo(): boolean { return this.redoStack.length > 0; }

  undo(current: SketchElement[]): SketchElement[] | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    this.redoStack.push(cloneElements(current));
    return cloneElements(prev);
  }

  redo(current: SketchElement[]): SketchElement[] | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.undoStack.push(cloneElements(current));
    return cloneElements(next);
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}

// =========================================================================
// EXCALIDRAW V2 (.excalidraw) SERIALIZER & IMPORTER
// =========================================================================
export function exportExcalidrawJson(scene: WhiteboardScene): string {
  const outEls: any[] = [];
  for (const el of scene.elements) {
    const isSticky = el.type === 'sticky';
    const exType = isSticky ? 'rectangle' : el.type;
    const base: any = {
      id: el.id,
      type: exType,
      x: Math.round(el.x * 100) / 100,
      y: Math.round(el.y * 100) / 100,
      width: Math.round(Math.abs(el.width) * 100) / 100,
      height: Math.round(Math.abs(el.height) * 100) / 100,
      angle: 0,
      strokeColor: el.strokeColor,
      backgroundColor: el.backgroundColor,
      fillStyle: el.fillStyle,
      strokeWidth: el.strokeWidth,
      strokeStyle: 'solid',
      roughness: el.roughness,
      opacity: el.opacity,
      seed: el.seed,
      version: 1,
      versionNonce: el.seed,
      isDeleted: false,
      groupIds: [],
      boundElements: null,
      link: null,
      locked: false,
    };
    if (el.points) base.points = el.points.map(([px, py]) => [Math.round(px * 100) / 100, Math.round(py * 100) / 100]);
    if (el.type === 'arrow') {
      base.startArrowhead = null;
      base.endArrowhead = 'arrow';
    }
    if (el.type === 'text') {
      base.text = el.text || '';
      base.fontSize = el.fontSize;
      base.fontFamily = 1;
      base.textAlign = 'left';
      base.verticalAlign = 'top';
    } else if (el.text) {
      base.customData = { superutilsType: isSticky ? 'sticky' : el.type, label: el.text, fontSize: el.fontSize };
      // Also attach a standard bound text element so external Excalidraw displays the label cleanly
      const tid = `${el.id}-label`;
      base.boundElements = [{ id: tid, type: 'text' }];
      outEls.push(base);
      outEls.push({
        id: tid,
        type: 'text',
        x: Math.round((el.x + 10) * 100) / 100,
        y: Math.round((el.y + Math.max(8, el.height / 2 - el.fontSize * 0.65)) * 100) / 100,
        width: Math.max(20, Math.round(el.width - 20)),
        height: Math.round(el.fontSize * 1.4),
        angle: 0,
        strokeColor: el.strokeColor,
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: 1,
        strokeStyle: 'solid',
        roughness: 0,
        opacity: el.opacity,
        seed: el.seed + 1,
        version: 1,
        versionNonce: el.seed + 1,
        isDeleted: false,
        groupIds: [],
        containerId: el.id,
        text: el.text,
        fontSize: el.fontSize,
        fontFamily: 1,
        textAlign: 'center',
        verticalAlign: 'middle',
      });
      continue;
    } else if (isSticky) {
      base.customData = { superutilsType: 'sticky' };
    }
    outEls.push(base);
  }

  return JSON.stringify({
    type: 'excalidraw',
    version: 2,
    source: 'https://ddastoor.github.io/superutils/#/whiteboard',
    elements: outEls,
    appState: {
      viewBackgroundColor: scene.background,
      gridSize: scene.grid ? 20 : null,
    },
    files: {},
  }, null, 2);
}

const VALID_EX_TYPES = new Set(['rectangle', 'ellipse', 'diamond', 'line', 'arrow', 'freedraw', 'text']);

export function importExcalidrawJson(rawText: string): WhiteboardScene {
  let data: any;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error('File is not valid JSON.');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.elements)) {
    throw new Error('File is not a valid .excalidraw scene (missing elements array).');
  }

  // Gather bound container text labels first so shapes keep their embedded labels cleanly
  const containerLabels = new Map<string, { text: string; fontSize: number }>();
  for (const raw of data.elements) {
    if (raw && !raw.isDeleted && raw.type === 'text' && typeof raw.containerId === 'string' && raw.containerId) {
      containerLabels.set(raw.containerId, {
        text: String(raw.text || ''),
        fontSize: Number(raw.fontSize) || 18,
      });
    }
  }

  const elements: SketchElement[] = [];
  for (const raw of data.elements) {
    if (!raw || raw.isDeleted) continue;
    if (raw.type === 'text' && raw.containerId) continue; // merged into parent shape
    if (!VALID_EX_TYPES.has(raw.type)) continue;

    const customType = raw.customData?.superutilsType;
    const type: ElementKind = customType === 'sticky' ? 'sticky' : (raw.type as ElementKind);
    const bound = containerLabels.get(raw.id);
    const labelText = typeof raw.customData?.label === 'string'
      ? raw.customData.label
      : (raw.type === 'text' ? String(raw.text || '') : bound?.text);

    const points = Array.isArray(raw.points)
      ? raw.points.filter((pt: any) => Array.isArray(pt) && pt.length >= 2).map((pt: any) => [Number(pt[0]) || 0, Number(pt[1]) || 0] as [number, number])
      : undefined;

    elements.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : nextElementId(),
      type,
      x: Number(raw.x) || 0,
      y: Number(raw.y) || 0,
      width: Number(raw.width) || (type === 'text' ? 140 : 120),
      height: Number(raw.height) || (type === 'text' ? 32 : 80),
      points: points && points.length >= 2 ? points : undefined,
      text: labelText || undefined,
      strokeColor: typeof raw.strokeColor === 'string' ? raw.strokeColor : '#1e293b',
      backgroundColor: typeof raw.backgroundColor === 'string' ? raw.backgroundColor : 'transparent',
      fillStyle: raw.fillStyle === 'solid' || raw.fillStyle === 'cross-hatch' ? raw.fillStyle : 'hachure',
      strokeWidth: Math.max(1, Math.min(8, Number(raw.strokeWidth) || 2)),
      roughness: Math.max(0, Math.min(3, Number(raw.roughness ?? 1))),
      opacity: Math.max(10, Math.min(100, Number(raw.opacity ?? 100))),
      fontSize: Number(raw.customData?.fontSize || bound?.fontSize || raw.fontSize || 18),
      seed: Number(raw.seed) || nextSeed(),
    });
  }

  return {
    elements,
    background: typeof data.appState?.viewBackgroundColor === 'string' ? data.appState.viewBackgroundColor : '#ffffff',
    grid: data.appState?.gridSize !== null,
  };
}

// =========================================================================
// 4 BUILT-IN STARTER TEMPLATES
// =========================================================================
export interface WhiteboardTemplate {
  id: string;
  name: string;
  elements: SketchElement[];
}

const mk = (partial: Partial<SketchElement> & Pick<SketchElement, 'id' | 'type' | 'x' | 'y' | 'width' | 'height'>): SketchElement => ({
  strokeColor: '#1e293b',
  backgroundColor: 'transparent',
  fillStyle: 'hachure',
  strokeWidth: 2,
  roughness: 1,
  opacity: 100,
  fontSize: 17,
  seed: 100 + partial.id.length * 37,
  ...partial,
});

export const WHITEBOARD_TEMPLATES: WhiteboardTemplate[] = [
  {
    id: 'architecture',
    name: 'System Architecture',
    elements: [
      mk({ id: 't-web', type: 'rectangle', x: 60, y: 140, width: 160, height: 84, backgroundColor: '#dbeafe', text: 'Web Client\n(Browser)', seed: 101 }),
      mk({ id: 't-a1', type: 'arrow', x: 224, y: 182, width: 82, height: 0, points: [[0, 0], [82, 0]], seed: 102 }),
      mk({ id: 't-api', type: 'rectangle', x: 312, y: 140, width: 170, height: 84, backgroundColor: '#e0e7ff', text: 'API Gateway\n(Auth + Rate)', seed: 103 }),
      mk({ id: 't-a2', type: 'arrow', x: 486, y: 162, width: 92, height: -54, points: [[0, 0], [92, -54]], seed: 104 }),
      mk({ id: 't-a3', type: 'arrow', x: 486, y: 202, width: 92, height: 54, points: [[0, 0], [92, 54]], seed: 105 }),
      mk({ id: 't-cache', type: 'ellipse', x: 584, y: 66, width: 164, height: 84, backgroundColor: '#fef3c7', text: 'Redis Cache', seed: 106 }),
      mk({ id: 't-db', type: 'rectangle', x: 584, y: 214, width: 164, height: 84, backgroundColor: '#dcfce7', text: 'Primary DB\n(Postgres)', seed: 107 }),
    ],
  },
  {
    id: 'flowchart',
    name: 'Decision Flowchart',
    elements: [
      mk({ id: 'f-start', type: 'ellipse', x: 280, y: 36, width: 150, height: 64, backgroundColor: '#dcfce7', text: 'Start', seed: 201 }),
      mk({ id: 'f-a1', type: 'arrow', x: 355, y: 102, width: 0, height: 46, points: [[0, 0], [0, 46]], seed: 202 }),
      mk({ id: 'f-dec', type: 'diamond', x: 270, y: 152, width: 170, height: 112, backgroundColor: '#fef3c7', text: 'Checks\nPass?', seed: 203 }),
      mk({ id: 'f-a2', type: 'arrow', x: 444, y: 208, width: 96, height: 0, points: [[0, 0], [96, 0]], seed: 204 }),
      mk({ id: 'f-fix', type: 'rectangle', x: 544, y: 172, width: 150, height: 72, backgroundColor: '#fee2e2', text: 'Fix Issues', seed: 205 }),
      mk({ id: 'f-a3', type: 'arrow', x: 355, y: 268, width: 0, height: 48, points: [[0, 0], [0, 48]], seed: 206 }),
      mk({ id: 'f-ship', type: 'rectangle', x: 275, y: 320, width: 160, height: 70, backgroundColor: '#dbeafe', text: 'Ship Release', seed: 207 }),
    ],
  },
  {
    id: 'brainstorm',
    name: 'Sticky-Note Brainstorm',
    elements: [
      mk({ id: 's-1', type: 'sticky', x: 70, y: 70, width: 180, height: 140, backgroundColor: '#fef08a', fillStyle: 'solid', text: 'Goals\n- Fast offline UX\n- Zero login', seed: 301 }),
      mk({ id: 's-2', type: 'sticky', x: 280, y: 70, width: 180, height: 140, backgroundColor: '#bbf7d0', fillStyle: 'solid', text: 'Ideas\n- Sketch export\n- SVG + PNG', seed: 302 }),
      mk({ id: 's-3', type: 'sticky', x: 490, y: 70, width: 180, height: 140, backgroundColor: '#bfdbfe', fillStyle: 'solid', text: 'Next Steps\n- Review layout\n- Ship v1', seed: 303 }),
      mk({ id: 's-4', type: 'sticky', x: 175, y: 245, width: 190, height: 130, backgroundColor: '#fbcfe8', fillStyle: 'solid', text: 'Risks\n- Keep file size\n  compact', seed: 304 }),
    ],
  },
  {
    id: 'blank',
    name: 'Blank Canvas',
    elements: [],
  },
];
