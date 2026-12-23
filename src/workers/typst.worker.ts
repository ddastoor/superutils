// Dedicated lazy Web Worker for Typst Studio (#104).
// Runs official @myriaddreamin/typst-ts-web-compiler + @myriaddreamin/typst-ts-renderer (Rust -> WASM)
// with 100% self-hosted fonts and local offline packages (zero CDN, zero online package registry).
import initCompiler, { TypstCompilerBuilder, type TypstCompiler } from '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler.mjs';
import compilerWasmUrl from '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url';
import initRenderer, { TypstRendererBuilder, type TypstRenderer } from '@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer.mjs';
import rendererWasmUrl from '@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm?url';
import {
  TYPST_FONTS,
  buildOfflinePackageMounts,
  resolveOfflinePackageRoot,
  parseTypstDiagnostics,
  sanitizeTypstSvg,
} from '../lib/typst';

let compiler: TypstCompiler | null = null;
let renderer: TypstRenderer | null = null;
let loadedAssetPaths = new Set<string>();

interface AssetInput {
  name: string;
  data: Uint8Array;
  isText?: boolean;
}

async function ensureReady(baseUrl: string, id: number) {
  if (compiler && renderer) return;
  const postStage = (stage: string) => self.postMessage({ id, type: 'progress', stage });

  postStage('Loading Typst WebAssembly compiler & renderer…');
  await Promise.all([
    initCompiler({ module_or_path: compilerWasmUrl }),
    initRenderer({ module_or_path: rendererWasmUrl }),
  ]);

  postStage(`Loading ${TYPST_FONTS.length} self-hosted fonts…`);
  const fontBufs = await Promise.all(
    TYPST_FONTS.map(async (f) => {
      const url = new URL(f.path, baseUrl).href;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to load local font ${f.path} (${res.status})`);
      return new Uint8Array(await res.arrayBuffer());
    }),
  );

  postStage('Initializing offline Typst workspace…');
  const cb = new TypstCompilerBuilder();
  cb.set_dummy_access_model();
  for (const buf of fontBufs) {
    await cb.add_raw_font(buf);
  }
  await cb.set_package_registry({}, (spec: { namespace?: string; name?: string; version?: string }) => {
    return resolveOfflinePackageRoot(spec);
  });

  const c = await cb.build();
  // Mount all bundled offline @local/* packages into the virtual compiler workspace
  for (const mount of buildOfflinePackageMounts()) {
    for (const file of mount.files) {
      c.add_source(file.path, file.content);
    }
  }
  const r = await new TypstRendererBuilder().build();
  compiler = c;
  renderer = r;
}

function syncAssets(c: TypstCompiler, assets: AssetInput[]) {
  const next = new Set<string>();
  const dec = new TextDecoder();
  for (const a of assets) {
    const p = a.name.startsWith('/') ? a.name : `/${a.name}`;
    next.add(p);
    if (a.isText || /\.typ$/i.test(p)) {
      c.add_source(p, dec.decode(a.data));
    } else {
      c.map_shadow(p, a.data);
    }
  }
  for (const old of loadedAssetPaths) {
    if (!next.has(old)) {
      try { c.unmap_shadow(old); } catch { /* ignore if source-only */ }
    }
  }
  loadedAssetPaths = next;
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  const id: number = msg.id;
  try {
    if (msg.op === 'init') {
      await ensureReady(msg.baseUrl, id);
      self.postMessage({ id, ok: true, result: { ready: true } });
      return;
    }
    if (msg.op === 'compile') {
      await ensureReady(msg.baseUrl, id);
      const c = compiler!;
      const r = renderer!;
      const t0 = performance.now();
      syncAssets(c, msg.assets || []);
      c.add_source('/main.typ', msg.source);

      // Format 3 gives structured diagnostics without throwing on syntax errors
      const vec = c.compile('/main.typ', undefined, 'vector', 3);
      const diagnostics = parseTypstDiagnostics(vec?.diagnostics);

      if (vec?.hasError || !vec?.result) {
        self.postMessage({
          id,
          ok: true,
          result: {
            hasError: true,
            diagnostics,
            svg: null,
            pdf: null,
            pageCount: 0,
            widthPt: 0,
            heightPt: 0,
            compileMs: Math.round(performance.now() - t0),
          },
        });
        return;
      }

      const sess = r.session_from_artifact(vec.result, 'vector');
      let svg = '';
      let pageCount = 0;
      let widthPt = 0;
      let heightPt = 0;
      try {
        svg = sanitizeTypstSvg(r.svg_data(sess));
        pageCount = sess.pages_info.page_count;
        widthPt = Math.round(sess.doc_width);
        heightPt = Math.round(sess.doc_height);
      } finally {
        sess.free();
      }

      let pdf: Uint8Array | null = null;
      if (msg.wantPdf) {
        const pdfRes = c.compile('/main.typ', undefined, 'pdf', 3);
        if (pdfRes?.result) {
          pdf = pdfRes.result instanceof Uint8Array ? pdfRes.result : new Uint8Array(pdfRes.result);
        }
      }

      const compileMs = Math.round(performance.now() - t0);
      const transfer: Transferable[] = pdf ? [pdf.buffer as ArrayBuffer] : [];
      (self as unknown as { postMessage(msg: unknown, transfer?: Transferable[]): void }).postMessage(
        {
          id,
          ok: true,
          result: {
            hasError: false,
            diagnostics,
            svg,
            pdf,
            pageCount,
            widthPt,
            heightPt,
            compileMs,
          },
        },
        transfer,
      );
      return;
    }
    throw new Error(`Unknown op: ${msg.op}`);
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
