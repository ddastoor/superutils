// Pure zero-DOM core for Typst Studio (#104 — Documents, PC only).
// Curated self-hosted offline Typst packages, 5 ready-to-edit templates (report, letter, résumé,
// invoice, 16:9 slides), quick-insert snippets, self-hosted font manifest, and diagnostic parsing.

export interface TypstFontSpec {
  readonly path: string; // relative to site base URL
  readonly family: string;
  readonly style: string;
}

/** 15 self-hosted local fonts (7 official Typst defaults in models/typst-fonts/ + 8 shared in vendor/fonts/). */
export const TYPST_FONTS: readonly TypstFontSpec[] = [
  { path: 'models/typst-fonts/LibertinusSerif-Regular.otf', family: 'Libertinus Serif', style: 'Regular' },
  { path: 'models/typst-fonts/LibertinusSerif-Bold.otf', family: 'Libertinus Serif', style: 'Bold' },
  { path: 'models/typst-fonts/LibertinusSerif-Italic.otf', family: 'Libertinus Serif', style: 'Italic' },
  { path: 'models/typst-fonts/LibertinusSerif-BoldItalic.otf', family: 'Libertinus Serif', style: 'Bold Italic' },
  { path: 'models/typst-fonts/NewCMMath-Regular.otf', family: 'New Computer Modern Math', style: 'Math' },
  { path: 'models/typst-fonts/DejaVuSansMono.ttf', family: 'DejaVu Sans Mono', style: 'Regular' },
  { path: 'models/typst-fonts/DejaVuSansMono-Bold.ttf', family: 'DejaVu Sans Mono', style: 'Bold' },
  { path: 'vendor/fonts/NotoSans_400Regular.ttf', family: 'Noto Sans', style: 'Regular' },
  { path: 'vendor/fonts/NotoSans_700Bold.ttf', family: 'Noto Sans', style: 'Bold' },
  { path: 'vendor/fonts/NotoSans_400Regular_Italic.ttf', family: 'Noto Sans', style: 'Italic' },
  { path: 'vendor/fonts/NotoSans_700Bold_Italic.ttf', family: 'Noto Sans', style: 'Bold Italic' },
  { path: 'vendor/fonts/Literata_400Regular.ttf', family: 'Literata', style: 'Regular' },
  { path: 'vendor/fonts/Literata_700Bold.ttf', family: 'Literata', style: 'Bold' },
  { path: 'vendor/fonts/Literata_400Regular_Italic.ttf', family: 'Literata', style: 'Italic' },
  { path: 'vendor/fonts/Literata_700Bold_Italic.ttf', family: 'Literata', style: 'Bold Italic' },
];

export interface OfflineTypstPackage {
  readonly namespace: 'local';
  readonly name: string;
  readonly version: string;
  readonly summary: string;
  readonly exports: readonly string[];
  readonly lib: string;
}

/** Curated offline Typst packages hosted locally inside the app (no runtime typst.app registry downloads). */
export const OFFLINE_TYPST_PACKAGES: readonly OfflineTypstPackage[] = [
  {
    namespace: 'local',
    name: 'callout',
    version: '1.0.0',
    summary: 'Styled callout / admonition boxes (note, tip, warn, danger)',
    exports: ['note', 'tip', 'warn', 'danger'],
    lib: `#let _box(title, accent, bg, body) = block(
  width: 100%,
  fill: bg,
  stroke: (left: 3pt + accent, rest: 0.5pt + accent.lighten(60%)),
  inset: (x: 11pt, y: 9pt),
  radius: 3pt,
  breakable: true,
)[
  #text(weight: "bold", fill: accent)[#title]
  #v(2pt)
  #body
]

#let note(title: "Note", body) = _box(title, rgb("#2563eb"), rgb("#eff6ff"), body)
#let tip(title: "Tip", body) = _box(title, rgb("#15803d"), rgb("#f0fdf4"), body)
#let warn(title: "Warning", body) = _box(title, rgb("#b45309"), rgb("#fffbeb"), body)
#let danger(title: "Caution", body) = _box(title, rgb("#b91c1c"), rgb("#fef2f2"), body)
`,
  },
  {
    namespace: 'local',
    name: 'resume',
    version: '1.0.0',
    summary: 'Clean ATS-friendly résumé header, sections, entries, and skill rows',
    exports: ['cv-header', 'cv-section', 'cv-entry', 'cv-skill'],
    lib: `#let cv-header(name, role, contact, accent: rgb("#1d4ed8")) = {
  text(size: 21pt, weight: "bold", fill: rgb("#0f172a"))[#name]
  v(2pt)
  text(size: 11pt, weight: "medium", fill: accent)[#role]
  v(4pt)
  text(size: 9pt, fill: rgb("#475569"))[#contact]
  v(6pt)
  line(length: 100%, stroke: 1.2pt + accent)
  v(6pt)
}

#let cv-section(title, accent: rgb("#1d4ed8")) = {
  v(8pt)
  text(size: 11pt, weight: "bold", fill: accent, tracking: 0.6pt)[#upper(title)]
  v(2pt)
  line(length: 100%, stroke: 0.6pt + rgb("#cbd5e1"))
  v(4pt)
}

#let cv-entry(role, org, period, location: "", body) = {
  grid(
    columns: (1fr, auto),
    column-gutter: 8pt,
    [*#role* — #org],
    align(right, text(size: 9pt, fill: rgb("#475569"))[#period #if location != "" [· #location]]),
  )
  v(2pt)
  body
  v(5pt)
}

#let cv-skill(label, items) = {
  [*#label:* ]
  items
  linebreak()
}
`,
  },
  {
    namespace: 'local',
    name: 'invoice',
    version: '1.0.0',
    summary: 'Clean itemized invoice table with automatic subtotal, tax, and total',
    exports: ['invoice-table'],
    lib: `#let _money(currency, val) = {
  let cents = calc.round(val * 100)
  let whole = calc.quo(cents, 100)
  let frac = calc.rem(cents, 100)
  let pad = if frac < 10 { "0" + str(frac) } else { str(frac) }
  currency + str(whole) + "." + pad
}

#let invoice-table(items, currency: "$", tax-rate: 0.0, accent: rgb("#1e293b")) = {
  let sub = 0.0
  for it in items { sub += it.qty * it.rate }
  let tax = sub * tax-rate
  let grand = sub + tax

  table(
    columns: (1fr, auto, auto, auto),
    inset: 8pt,
    align: (left, right, right, right),
    stroke: (x, y) => if y == 0 { (bottom: 1.2pt + accent) } else { (bottom: 0.4pt + rgb("#cbd5e1")) },
    fill: (_, y) => if y == 0 { rgb("#f1f5f9") } else { none },
    [*Description*], [*Qty*], [*Rate*], [*Amount*],
    ..items.map(it => (
      it.desc,
      str(it.qty),
      _money(currency, it.rate),
      _money(currency, it.qty * it.rate),
    )).flatten(),
  )
  v(6pt)
  align(right, block(width: 220pt)[
    #grid(
      columns: (1fr, auto),
      row-gutter: 5pt,
      [Subtotal], align(right)[#_money(currency, sub)],
      [Tax (#calc.round(tax-rate * 100, digits: 1)%)], align(right)[#_money(currency, tax)],
      grid.hline(stroke: 1pt + accent),
      [*Total Due*], align(right)[*#_money(currency, grand)*],
    )
  ])
}
`,
  },
  {
    namespace: 'local',
    name: 'slides',
    version: '1.0.0',
    summary: 'Widescreen 16:9 presentation slides with title slide and numbered footer',
    exports: ['slide-deck', 'title-slide', 'slide'],
    lib: `#let slide-deck(footer-text: "", accent: rgb("#2563eb"), body) = {
  set page(
    width: 720pt,
    height: 405pt,
    margin: (x: 44pt, top: 42pt, bottom: 36pt),
    footer: context {
      line(length: 100%, stroke: 0.5pt + rgb("#cbd5e1"))
      v(4pt)
      grid(
        columns: (1fr, auto),
        text(size: 9pt, fill: rgb("#64748b"))[#footer-text],
        text(size: 9pt, fill: accent, weight: "bold")[#counter(page).display("1 / 1", both: true)],
      )
    },
  )
  set text(font: "Noto Sans", size: 15pt, fill: rgb("#0f172a"))
  body
}

#let title-slide(title, subtitle: "", author: "", accent: rgb("#1e3a8a")) = {
  page(fill: accent, footer: none, margin: 54pt)[
    #v(1fr)
    #text(size: 32pt, weight: "bold", fill: white)[#title]
    #if subtitle != "" {
      v(10pt)
      text(size: 16pt, fill: rgb("#bfdbfe"))[#subtitle]
    }
    #v(24pt)
    #line(length: 90pt, stroke: 2.5pt + rgb("#60a5fa"))
    #v(12pt)
    #if author != "" {
      text(size: 12pt, fill: rgb("#e2e8f0"))[#author]
    }
    #v(1fr)
  ]
}

#let slide(title, accent: rgb("#1d4ed8"), body) = {
  pagebreak(weak: true)
  text(size: 22pt, weight: "bold", fill: accent)[#title]
  v(4pt)
  line(length: 100%, stroke: 1.2pt + accent.lighten(55%))
  v(12pt)
  body
}
`,
  },
];

export interface PackageMount {
  readonly specKey: string;
  readonly virtualRoot: string;
  readonly files: ReadonlyArray<{ path: string; content: string }>;
}

/** Builds deterministic virtual filesystem mounts for all bundled offline packages. */
export function buildOfflinePackageMounts(): PackageMount[] {
  return OFFLINE_TYPST_PACKAGES.map((pkg) => {
    const virtualRoot = `/pkg/${pkg.name}-${pkg.version}`;
    const toml = `[package]\nname = "${pkg.name}"\nversion = "${pkg.version}"\nentrypoint = "lib.typ"\n`;
    return {
      specKey: `@${pkg.namespace}/${pkg.name}:${pkg.version}`,
      virtualRoot,
      files: [
        { path: `${virtualRoot}/typst.toml`, content: toml },
        { path: `${virtualRoot}/lib.typ`, content: pkg.lib },
      ],
    };
  });
}

export function resolveOfflinePackageRoot(spec: { namespace?: string; name?: string; version?: string }): string | undefined {
  if (!spec || spec.namespace !== 'local') return undefined;
  const hit = OFFLINE_TYPST_PACKAGES.find((p) => p.name === spec.name && p.version === spec.version);
  return hit ? `/pkg/${hit.name}-${hit.version}` : undefined;
}

export interface TypstTemplate {
  readonly id: string;
  readonly name: string;
  readonly filename: string;
  readonly source: string;
}

export const TYPST_TEMPLATES: readonly TypstTemplate[] = [
  {
    id: 'report',
    name: 'Technical Report (Math & Code)',
    filename: 'technical-report',
    source: `#import "@local/callout:1.0.0": tip

#set page(paper: "a4", margin: 22mm, numbering: "1")
#set text(font: "Libertinus Serif", size: 11pt, fill: rgb("#1e293b"))
#set heading(numbering: "1.1")
#set par(justify: true, leading: 0.65em)

#align(center)[
  #text(size: 20pt, weight: "bold")[Offline Typesetting with Typst] \\
  #v(4pt)
  #text(size: 10.5pt, fill: rgb("#475569"))[SuperUtils Engineering Note · December 2026]
]

#v(10pt)

= Introduction
Typst compiles clean markup directly into publication-quality vector PDFs in milliseconds — right inside your browser via Rust WebAssembly.

#tip(title: "100% Private & Offline")[
  All fonts (Libertinus Serif, Noto Sans, Literata, New Computer Modern Math, and DejaVu Sans Mono) and helper packages under \`@local/*\` are hosted locally. Nothing leaves your computer.
]

= Mathematical Formulation
The Gaussian integral relates exponential decay to $pi$:

$ integral_(-oo)^oo e^(-x^2) dif x = sqrt(pi), quad text("and") quad sum_(k=1)^n k = (n(n + 1)) / 2 $

= Benchmark Summary
#table(
  columns: (1fr, auto, auto),
  inset: 7pt,
  fill: (_, y) => if y == 0 { rgb("#f1f5f9") } else { none },
  stroke: 0.5pt + rgb("#cbd5e1"),
  [*Document Type*], [*Pages*], [*Compile Time*],
  [Technical Report], [2], [< 25 ms],
  [Modern Résumé], [1], [< 15 ms],
  [Slide Deck (16:9)], [3], [< 20 ms],
)

= Code Listing
\`\`\`rust
fn gauss_sum(n: u64) -> u64 {
    n * (n + 1) / 2
}
\`\`\`
`,
  },
  {
    id: 'letter',
    name: 'Formal Letter',
    filename: 'formal-letter',
    source: `#set page(paper: "a4", margin: (x: 25mm, y: 24mm))
#set text(font: "Libertinus Serif", size: 11pt, fill: rgb("#0f172a"))
#set par(leading: 0.7em)

#align(right)[
  *Aarav Mehta* \\
  42 Indiranagar 100ft Road \\
  Bengaluru 560038 \\
  aarav.mehta\\@example.com \\
  #v(6pt)
  23 December 2026
]

#v(14pt)

*Hiring Committee* \\
Aurora Systems Pvt. Ltd. \\
Outer Ring Road, Bengaluru

#v(12pt)

*Subject: Application for Senior Systems Engineer*

#v(8pt)

Dear Hiring Committee,

I am writing to express my interest in the Senior Systems Engineer role at Aurora Systems. Over the past six years, I have designed reliable offline-first developer tools in Rust, TypeScript, and WebAssembly with a focus on predictable performance and clean user experiences.

In my current role, I led the migration of our document layout pipeline to WebAssembly, cutting median export latency by 80% while keeping sensitive customer documents entirely on the client device.

I would welcome the opportunity to discuss how my background aligns with your upcoming platform roadmap. Thank you for your time and consideration.

#v(14pt)

Sincerely,

#v(18pt)

*Aarav Mehta*
`,
  },
  {
    id: 'resume',
    name: 'Modern Résumé / CV',
    filename: 'resume',
    source: `#import "@local/resume:1.0.0": cv-header, cv-section, cv-entry, cv-skill

#set page(paper: "a4", margin: 16mm)
#set text(font: "Noto Sans", size: 9.8pt, fill: rgb("#1e293b"))
#set par(leading: 0.58em)

#cv-header(
  "Priya Nair",
  "Principal Frontend & WebAssembly Engineer",
  "Bengaluru, India · priya.nair@example.com · github.com/priyanair",
)

#cv-section("Experience")

#cv-entry("Staff Software Engineer", "Meridian Tools", "2023 – Present", location: "Bengaluru")[
  - Architected a browser-native document and media toolkit powered by Rust and C WebAssembly workers.
  - Reduced cold-start bundle transfer below 100 KB through strict lazy engine loading and zero-CDN asset pinning.
  - Built automated Playwright accessibility (WCAG 2.2 AA) and multi-viewport regression suites.
]

#cv-entry("Senior Software Engineer", "VectorWorks Labs", "2020 – 2023", location: "Remote")[
  - Delivered real-time vector canvas editors and deterministic PDF/SVG exporters used by 40k+ weekly users.
  - Implemented zero-copy Web Worker pipelines for image tone-mapping and audio DSP.
]

#cv-section("Technical Skills")
#cv-skill("Languages", "TypeScript, Rust, C99, Python, SQL, Typst")
#cv-skill("Platforms", "WebAssembly (WASI / wasm-bindgen), Web Workers, Canvas / SVG, Playwright")

#cv-section("Education")
#cv-entry("B.Tech in Computer Science", "NIT Surathkal", "2016 – 2020")[
  Focus on Compilers, Computer Graphics, and Distributed Systems.
]
`,
  },
  {
    id: 'invoice',
    name: 'Itemized Invoice',
    filename: 'invoice',
    source: `#import "@local/invoice:1.0.0": invoice-table

#set page(paper: "a4", margin: 20mm)
#set text(font: "Noto Sans", size: 10pt, fill: rgb("#0f172a"))

#grid(
  columns: (1fr, auto),
  [
    #text(size: 20pt, weight: "bold", fill: rgb("#1d4ed8"))[INVOICE] \\
    #text(size: 9.5pt, fill: rgb("#475569"))[Invoice #strong[\\#INV-2026-048] · Issued 23 Dec 2026 · Due 07 Jan 2027]
  ],
  align(right)[
    *Northstar Studio* \\
    hello\\@northstar.example \\
    Tax ID: 29ABCDE1234F1Z5
  ],
)

#v(14pt)
#line(length: 100%, stroke: 0.6pt + rgb("#cbd5e1"))
#v(10pt)

*Bill To:* \\
Summit Digital Media \\
78 MG Road, Bengaluru 560001

#v(14pt)

#invoice-table(
  currency: "$",
  tax-rate: 0.18,
  (
    (desc: "Architecture & WASM Performance Audit", qty: 12, rate: 110.0),
    (desc: "Automated PDF / Typst Export Pipeline", qty: 18, rate: 110.0),
    (desc: "Accessibility & Cross-Device QA Pass", qty: 6, rate: 95.0),
  ),
)

#v(16pt)
#text(size: 9pt, fill: rgb("#475569"))[
  Payment via bank transfer within 15 days. Please quote invoice number *\\#INV-2026-048* on remittance.
]
`,
  },
  {
    id: 'slides',
    name: '16:9 Presentation Slides',
    filename: 'presentation-slides',
    source: `#import "@local/slides:1.0.0": slide-deck, title-slide, slide
#import "@local/callout:1.0.0": note

#show: slide-deck.with(footer-text: "SuperUtils · Offline Typst Studio")

#title-slide(
  "Local-First Engineering",
  subtitle: "Shipping fast, private utilities in pure WebAssembly",
  author: "Product Architecture Review · Dec 2026",
)

#slide("Core Architecture Principles")[
  - *Privacy by default:* user files stay inside browser memory; zero server uploads.
  - *Lazy engines:* every WebAssembly module loads only when the user actually runs it.
  - *Deterministic builds:* pinned SHA-256 models, fonts, and reproducible unit + E2E tests.

  #v(8pt)
  #note(title: "Why Typst?")[
    Single binary compiler, modern scripting, instant live preview, and crisp vector PDFs without a 175 MB TeX Live distribution.
  ]
]

#slide("Latency & Quality Comparison")[
  #table(
    columns: (1fr, auto, auto),
    inset: 10pt,
    stroke: 0.6pt + rgb("#cbd5e1"),
    fill: (_, y) => if y == 0 { rgb("#eff6ff") } else { none },
    [*Pipeline*], [*Compile Latency*], [*PDF Quality*],
    [Typst (Rust → WASM)], [~20 ms], [Native vector],
    [LaTeX (TeX Live)], [2–8 s], [Native vector],
    [HTML → Print], [~200 ms], [Browser-dependent],
  )
  #v(10pt)
  $ "Speedup" = T_"LaTeX" / T_"Typst" approx 100 times $
]
`,
  },
];

export interface TypstSnippet {
  readonly label: string;
  readonly code: string;
}

export const TYPST_SNIPPETS: readonly TypstSnippet[] = [
  { label: '+ Heading', code: '\n= Section Title\n' },
  { label: '+ Equation', code: '\n$ E = m c^2, quad sum_(i=1)^n x_i $\n' },
  {
    label: '+ Table',
    code: '\n#table(\n  columns: (1fr, auto),\n  inset: 7pt,\n  [*Item*], [*Value*],\n  [Alpha], [100],\n  [Beta], [250],\n)\n',
  },
  { label: '+ Code', code: '\n```ts\nexport const add = (a: number, b: number) => a + b;\n```\n' },
  { label: '+ Callout', code: '\n#import "@local/callout:1.0.0": note\n#note[Important detail here.]\n' },
  { label: '+ Page break', code: '\n#pagebreak()\n' },
];

export interface TypstDiagnostic {
  readonly severity: 'error' | 'warning';
  readonly path: string;
  readonly line: number | null; // 1-indexed
  readonly col: number | null;  // 1-indexed
  readonly message: string;
  readonly hint?: string;
}

/** Parses structured Typst diagnostics (diagnostics_format=3) or plain string fallback lines. */
export function parseTypstDiagnostics(raw: unknown): TypstDiagnostic[] {
  if (!Array.isArray(raw)) return [];
  const out: TypstDiagnostic[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const m = item.match(/^([^:]+):(\d+):(\d+):\s*(error|warning):\s*(.+)$/i);
      if (m) {
        const msg = m[5].trim();
        out.push({
          severity: m[4].toLowerCase() === 'warning' ? 'warning' : 'error',
          path: m[1],
          line: Number(m[2]),
          col: Number(m[3]),
          message: msg,
          hint: offlinePkgHint(msg),
        });
      } else {
        out.push({ severity: 'error', path: '/main.typ', line: null, col: null, message: item, hint: offlinePkgHint(item) });
      }
      continue;
    }
    if (item && typeof item === 'object') {
      const d = item as Record<string, unknown>;
      const msg = String(d.message || 'Compilation error');
      const range = typeof d.range === 'string' ? d.range : '';
      const rm = range.match(/^(\d+):(\d+)/);
      const sev = String(d.severity || 'error').toLowerCase() === 'warning' ? 'warning' : 'error';
      out.push({
        severity: sev,
        path: String(d.path || '/main.typ'),
        line: rm ? Number(rm[1]) + 1 : null,
        col: rm ? Number(rm[2]) + 1 : null,
        message: msg,
        hint: offlinePkgHint(msg),
      });
    }
  }
  return out;
}

function offlinePkgHint(message: string): string | undefined {
  if (/package not found|@preview\//i.test(message)) {
    const names = OFFLINE_TYPST_PACKAGES.map((p) => `@${p.namespace}/${p.name}:${p.version}`).join(', ');
    return `Online package downloads are disabled for offline privacy. Bundled local packages: ${names}.`;
  }
  return undefined;
}

export function safeTypstFilename(name: string, ext: 'typ' | 'pdf' | 'svg'): string {
  const clean = name
    .replace(/\.(typ|pdf|svg)$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${clean || 'document'}.${ext}`;
}

/** Strips typst-ts-renderer's inline interactive <script> block so the SVG is pure XML-valid & CSP-safe. */
export function sanitizeTypstSvg(svg: string): string {
  return svg.replace(/<script[\s\S]*?<\/script>/gi, '');
}
