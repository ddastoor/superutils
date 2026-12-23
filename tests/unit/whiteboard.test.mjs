// Exhaustive unit tests for Whiteboard / Sketch Diagrams (#/whiteboard, potentials #21):
// Tests bounding boxes, hit testing (rectangle, ellipse, diamond, polyline/arrow), grid snapping,
// undo/redo history stack, .excalidraw v2 lossless export & external Excalidraw v2 import (including
// bound container text labels, sticky notes, deleted element filtering & corrupt JSON errors), and templates.
export default async (t, { load }) => {
  const wb = await load('/src/lib/whiteboard.ts');

  // ---- 1. Built-in templates & scene bounds ----
  t.eq(wb.WHITEBOARD_TEMPLATES.length, 4, '4 built-in whiteboard templates');
  const arch = wb.WHITEBOARD_TEMPLATES[0].elements;
  t.ok(arch.length >= 6, 'System Architecture template has shapes + arrows');
  const sb = wb.getSceneBounds(arch, 20);
  t.ok(sb.w > 500 && sb.h > 200, `scene bounds enclose full architecture (${sb.w}x${sb.h})`);
  t.eq(wb.getSceneBounds([]).w, 800, 'empty scene returns sensible default bounds');

  // ---- 2. Hit testing across all shape geometries ----
  const rect = { id: 'r1', type: 'rectangle', x: 100, y: 100, width: 120, height: 80, strokeColor: '#000', backgroundColor: 'transparent', fillStyle: 'hachure', strokeWidth: 2, roughness: 1, opacity: 100, fontSize: 16, seed: 1 };
  const ell = { ...rect, id: 'e1', type: 'ellipse', x: 300, y: 100, width: 100, height: 100 };
  const dia = { ...rect, id: 'd1', type: 'diamond', x: 500, y: 100, width: 100, height: 100 };
  const arr = { ...rect, id: 'a1', type: 'arrow', x: 50, y: 300, width: 100, height: 0, points: [[0, 0], [100, 0]] };

  t.eq(wb.hitTestElement(rect, 150, 140), true, 'rectangle interior hit');
  t.eq(wb.hitTestElement(rect, 50, 50), false, 'rectangle exterior miss');
  t.eq(wb.hitTestElement(ell, 350, 150), true, 'ellipse center hit');
  t.eq(wb.hitTestElement(ell, 300, 100, 0), false, 'ellipse corner outside radius misses');
  t.eq(wb.hitTestElement(dia, 550, 150), true, 'diamond center hit');
  t.eq(wb.hitTestElement(dia, 502, 102, 0), false, 'diamond corner misses');
  t.eq(wb.hitTestElement(arr, 100, 304, 6), true, 'arrow segment near-hit');
  t.eq(wb.hitTestElement(arr, 100, 340, 6), false, 'arrow far-miss');
  t.eq(wb.hitTestScene([rect, ell], 350, 150)?.id, 'e1', 'hitTestScene returns topmost matching element');
  t.eq(wb.snapValue(27, true, 20), 20, 'snapValue snaps to 20px grid');
  t.eq(wb.snapValue(27, false, 20), 27, 'snapValue leaves raw coords when grid off');

  // ---- 3. Undo / Redo immutable history stack ----
  {
    const hist = new wb.WhiteboardHistory(5);
    t.eq(hist.canUndo(), false, 'fresh history cannot undo');
    const s0 = [rect];
    const s1 = [rect, ell];
    hist.push(s0);
    t.eq(hist.canUndo(), true, 'canUndo after push');
    const undone = hist.undo(s1);
    t.eq(undone.length, 1, 'undo restores previous 1-element snapshot');
    t.eq(hist.canRedo(), true, 'canRedo after undo');
    const redone = hist.redo(undone);
    t.eq(redone.length, 2, 'redo restores 2-element snapshot');
  }

  // ---- 4. Excalidraw v2 export & lossless round-trip import (incl. sticky notes & labels) ----
  {
    const brainstorm = wb.WHITEBOARD_TEMPLATES[2].elements;
    const all = [...arch, ...brainstorm];
    const json = wb.exportExcalidrawJson({ elements: all, background: '#fafafa', grid: true });
    const parsedRaw = JSON.parse(json);
    t.eq(parsedRaw.type, 'excalidraw', 'exports type="excalidraw"');
    t.eq(parsedRaw.version, 2, 'exports Excalidraw schema version 2');
    t.ok(parsedRaw.elements.some((e) => e.type === 'text' && e.containerId), 'attaches standard bound text elements for external Excalidraw compatibility');

    const re = wb.importExcalidrawJson(json);
    t.eq(re.elements.length, all.length, `round-trip preserves exact element count (${all.length})`);
    t.eq(re.background, '#fafafa', 'round-trip preserves viewBackgroundColor');
    t.eq(re.grid, true, 'round-trip preserves grid flag');
    t.eq(re.elements.find((e) => e.id === 's-1')?.type, 'sticky', 'round-trip preserves sticky note type');
    t.ok(re.elements.find((e) => e.id === 't-web')?.text?.includes('Web Client'), 'round-trip preserves shape text label');
  }

  // ---- 5. External Excalidraw v2 file with containerId text & isDeleted filtering ----
  {
    const ext = JSON.stringify({
      type: 'excalidraw',
      version: 2,
      elements: [
        { id: 'box1', type: 'rectangle', x: 10, y: 20, width: 100, height: 60, strokeColor: '#000', backgroundColor: '#fff', isDeleted: false },
        { id: 'lbl1', type: 'text', containerId: 'box1', text: 'External Label', fontSize: 20, x: 15, y: 35, width: 80, height: 24, isDeleted: false },
        { id: 'gone', type: 'ellipse', x: 0, y: 0, width: 50, height: 50, isDeleted: true },
      ],
      appState: { viewBackgroundColor: '#ffffff', gridSize: null },
    });
    const imp = wb.importExcalidrawJson(ext);
    t.eq(imp.elements.length, 1, 'merges bound container text and ignores isDeleted elements');
    t.eq(imp.elements[0].text, 'External Label', 'external bound label attached to parent box');
    t.eq(imp.grid, false, 'null gridSize maps to grid=false');
  }

  // ---- 6. Error paths ----
  t.throws(() => wb.importExcalidrawJson('{not json'), /valid JSON/i, 'corrupt JSON rejected');
  t.throws(() => wb.importExcalidrawJson('{"foo":1}'), /excalidraw/i, 'missing elements array rejected');
};
