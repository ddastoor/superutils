// Unit + real Rust/WASM compilation tests for Typst Studio (#104).
// Verifies self-hosted fonts on disk, offline package mounts & online-package refusal,
// diagnostic parsing, safe filenames, real Typst WASM compilation of all 5 built-in templates
// to vector SVG + PDF (cross-checked with pdftotext), virtual asset embedding, and error diagnostics.
import { readFileSync, existsSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initCompiler, { TypstCompilerBuilder } from '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler.mjs';
import initRenderer, { TypstRendererBuilder } from '@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer.mjs';
import {
  TYPST_FONTS,
  OFFLINE_TYPST_PACKAGES,
  TYPST_TEMPLATES,
  TYPST_SNIPPETS,
  buildOfflinePackageMounts,
  resolveOfflinePackageRoot,
  parseTypstDiagnostics,
  safeTypstFilename,
  sanitizeTypstSvg,
} from '../../src/lib/typst.ts';

export default async ({ ok, eq }) => {
  // ---- 1. Pure metadata, fonts, offline package registry & helpers ----
  eq(TYPST_FONTS.length, 15, '15 self-hosted local fonts registered');
  for (const f of TYPST_FONTS) {
    const p = join(process.cwd(), 'public', f.path);
    ok(existsSync(p), `font present locally: public/${f.path}`);
  }

  eq(OFFLINE_TYPST_PACKAGES.length, 4, '4 curated offline packages bundled');
  const mounts = buildOfflinePackageMounts();
  eq(mounts.length, 4, '4 offline package mounts generated');
  eq(resolveOfflinePackageRoot({ namespace: 'local', name: 'callout', version: '1.0.0' }), '/pkg/callout-1.0.0', 'resolves @local/callout:1.0.0');
  eq(resolveOfflinePackageRoot({ namespace: 'local', name: 'slides', version: '1.0.0' }), '/pkg/slides-1.0.0', 'resolves @local/slides:1.0.0');
  eq(resolveOfflinePackageRoot({ namespace: 'preview', name: 'cetz', version: '0.2.0' }), undefined, 'refuses online @preview/* packages');
  eq(resolveOfflinePackageRoot({ namespace: 'local', name: 'nonexistent', version: '1.0.0' }), undefined, 'refuses unknown local package');

  eq(TYPST_TEMPLATES.length, 5, '5 starter templates (report, letter, resume, invoice, slides)');
  ok(TYPST_SNIPPETS.length >= 6, 'at least 6 quick-insert snippets');
  eq(safeTypstFilename('My Report!.typ', 'pdf'), 'My-Report.pdf', 'sanitizes .typ -> .pdf filename');
  eq(safeTypstFilename('   ', 'svg'), 'document.svg', 'falls back to document.svg');

  const parsedObj = parseTypstDiagnostics([
    { path: '/main.typ', range: '4:12-4:18', severity: 'error', message: 'unknown variable: foo' },
    { path: '/main.typ', range: '0:8-0:28', severity: 'error', message: 'package not found (searched for @preview/cetz:0.2.0)' },
  ]);
  eq(parsedObj.length, 2, 'parses 2 structured diagnostics');
  eq(parsedObj[0].line, 5, 'converts 0-indexed range line to 1-indexed');
  eq(parsedObj[0].col, 13, 'converts 0-indexed range col to 1-indexed');
  ok(Boolean(parsedObj[1].hint && parsedObj[1].hint.includes('@local/callout:1.0.0')), 'adds offline package hint on @preview error');

  const parsedStr = parseTypstDiagnostics(['/main.typ:3:9: warning: unused variable']);
  eq(parsedStr[0].severity, 'warning', 'parses string warning severity');
  eq(parsedStr[0].line, 3, 'parses string line number');

  // ---- 2. Boot real Typst Rust WebAssembly compiler & renderer offline ----
  await initCompiler({
    module_or_path: readFileSync(join(process.cwd(), 'node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm')),
  });
  await initRenderer({
    module_or_path: readFileSync(join(process.cwd(), 'node_modules/@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm')),
  });

  const cb = new TypstCompilerBuilder();
  cb.set_dummy_access_model();
  for (const f of TYPST_FONTS) {
    await cb.add_raw_font(new Uint8Array(readFileSync(join(process.cwd(), 'public', f.path))));
  }
  await cb.set_package_registry({}, (spec) => resolveOfflinePackageRoot(spec));
  const compiler = await cb.build();
  for (const m of mounts) {
    for (const file of m.files) compiler.add_source(file.path, file.content);
  }
  const renderer = await new TypstRendererBuilder().build();

  // ---- 3. Compile ALL 5 templates to BOTH SVG and PDF & verify via pdftotext ----
  const dir = mkdtempSync(join(tmpdir(), 'su-typst-unit-'));
  try {
    const expectedChecks = {
      report: { minPages: 1, text: ['Offline Typesetting with Typst', 'Mathematical Formulation', 'gauss_sum'] },
      letter: { minPages: 1, text: ['Aarav Mehta', 'Hiring Committee', 'Senior Systems Engineer'] },
      resume: { minPages: 1, text: ['Priya Nair', 'Meridian Tools', 'TECHNICAL SKILLS'] },
      invoice: { minPages: 1, text: ['INVOICE', 'INV-2026-048', '$4566.60'] },
      slides: { minPages: 3, text: ['Local-First Engineering', 'Core Architecture Principles', 'Speedup'] },
    };

    for (const tpl of TYPST_TEMPLATES) {
      compiler.add_source('/main.typ', tpl.source);
      const vec = compiler.compile('/main.typ', undefined, 'vector', 3);
      ok(!vec.hasError && vec.result?.length > 100, `template "${tpl.id}" compiles cleanly to vector (${vec.diagnostics ? JSON.stringify(vec.diagnostics) : '0 diags'})`);

      const sess = renderer.session_from_artifact(vec.result, 'vector');
      const pages = sess.pages_info.page_count;
      const svg = sanitizeTypstSvg(renderer.svg_data(sess));
      sess.free();
      ok(pages >= expectedChecks[tpl.id].minPages, `template "${tpl.id}" renders >= ${expectedChecks[tpl.id].minPages} page(s) (got ${pages})`);
      ok(svg.startsWith('<svg') && svg.includes('class="typst-doc"') && !/<script/i.test(svg), `template "${tpl.id}" outputs clean script-free SVG (${svg.length} chars)`);

      const pdf = compiler.compile('/main.typ', undefined, 'pdf', 3);
      ok(!pdf.hasError && pdf.result?.length > 4000, `template "${tpl.id}" compiles cleanly to PDF (${pdf.result?.length} B)`);
      const hdr = Buffer.from(pdf.result.slice(0, 5)).toString();
      eq(hdr, '%PDF-', `template "${tpl.id}" has valid %PDF- magic`);

      const pdfFile = join(dir, `${tpl.id}.pdf`);
      writeFileSync(pdfFile, pdf.result);
      const extracted = execFileSync('pdftotext', [pdfFile, '-'], { encoding: 'utf8' });
      for (const needle of expectedChecks[tpl.id].text) {
        ok(extracted.includes(needle), `template "${tpl.id}" PDF text contains "${needle}"`);
      }
    }

    // ---- 4. Virtual attached asset embedding (#image("badge.svg")) ----
    const badgeSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#2563eb"/></svg>';
    compiler.map_shadow('/badge.svg', new TextEncoder().encode(badgeSvg));
    compiler.add_source('/main.typ', '= With Asset\n#image("badge.svg", width: 80pt)');
    const imgRes = compiler.compile('/main.typ', undefined, 'pdf', 3);
    ok(!imgRes.hasError && imgRes.result?.length > 2000, 'embedded attached SVG asset compiles cleanly into PDF');
    compiler.unmap_shadow('/badge.svg');

    // ---- 5. Syntax error diagnostic & online @preview refusal ----
    compiler.add_source('/main.typ', '= Broken\n#let x = (1 +');
    const bad = compiler.compile('/main.typ', undefined, 'vector', 3);
    ok(bad.hasError, 'syntax error sets hasError=true without throwing');
    const badDiags = parseTypstDiagnostics(bad.diagnostics);
    ok(badDiags.length >= 1 && badDiags[0].line === 2, `reports 1-indexed line 2 diagnostic (got ${JSON.stringify(badDiags)})`);

    compiler.add_source('/main.typ', '#import "@preview/cetz:0.2.0": *\n= Test');
    const online = compiler.compile('/main.typ', undefined, 'vector', 3);
    ok(online.hasError, 'refuses online @preview package cleanly');
    const onlineDiags = parseTypstDiagnostics(online.diagnostics);
    ok(Boolean(onlineDiags[0]?.hint?.includes('Online package downloads are disabled')), 'returns helpful offline package guidance');
  } finally {
    rmSync(dir, { recursive: true, force: true });
    compiler.free();
    renderer.free();
  }
};
