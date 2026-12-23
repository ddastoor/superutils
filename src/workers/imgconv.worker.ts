// Dedicated Web Worker for Any-Format Image Converter (#/imgconv, potentials #39):
// Runs official @imagemagick/magick-wasm (ImageMagick 7.1.2-37 Q8, Apache-2.0, 278 formats, single-threaded
// 15 MB dist/x86/magick.wasm, zero SharedArrayBuffer, zero CDN) lazily on first conversion.
import {
  initializeImageMagick, ImageMagick, MagickFormat, MagickColor,
  MagickGeometry, MagickImageCollection, MagickReadSettings, AlphaAction,
} from '@imagemagick/magick-wasm';
import magickWasmUrl from '@imagemagick/magick-wasm/magick.wasm?url';
import {
  TARGET_BY_ID, buildConvertedName,
  type ImgConvOptions, type TargetFormatId, type ConvertedOutput, type ImgConvPreview,
} from '../lib/imgconv';

let ready: Promise<void> | null = null;

async function ensureMagick(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const res = await fetch(magickWasmUrl);
      if (!res.ok) throw new Error(`Could not load ImageMagick WASM (${res.status})`);
      await initializeImageMagick(await res.arrayBuffer());
    })();
  }
  return ready;
}

const FORMAT_MAP: Record<TargetFormatId, MagickFormat> = {
  PNG:  MagickFormat.Png,
  JPEG: MagickFormat.Jpeg,
  WEBP: MagickFormat.WebP,
  AVIF: MagickFormat.Avif,
  JXL:  MagickFormat.Jxl,
  GIF:  MagickFormat.Gif,
  PDF:  MagickFormat.Pdf,
  TIFF: MagickFormat.Tiff,
  PSD:  MagickFormat.Psd,
  ICO:  MagickFormat.Ico,
  BMP:  MagickFormat.Bmp,
  TGA:  MagickFormat.Tga,
  DDS:  MagickFormat.Dds,
  QOI:  MagickFormat.Qoi,
  PPM:  MagickFormat.Ppm,
  HDR:  MagickFormat.Hdr,
};

// Headerless formats (like TGA v1, PCX, XBM, CUR/ICO) need an explicit read format hint when filename tells us
const EXT_READ_HINT: Record<string, MagickFormat> = {
  tga: MagickFormat.Tga,
  pcx: MagickFormat.Pcx,
  xbm: MagickFormat.Xbm,
  xpm: MagickFormat.Xpm,
  ico: MagickFormat.Ico,
  cur: MagickFormat.Cur,
  ppm: MagickFormat.Ppm,
  pgm: MagickFormat.Pgm,
  pbm: MagickFormat.Pbm,
  dds: MagickFormat.Dds,
  hdr: MagickFormat.Hdr,
  qoi: MagickFormat.Qoi,
};

function readSettingsFor(filename: string): MagickReadSettings | undefined {
  const ext = (filename.split('.').pop() || '').toLowerCase();
  const fmt = EXT_READ_HINT[ext];
  if (!fmt) return undefined;
  const s = new MagickReadSettings();
  s.format = fmt;
  return s;
}

function readCollectionWithHint(bytes: Uint8Array, filename: string, fn: (col: any) => void): void {
  const hint = readSettingsFor(filename);
  if (hint) {
    try {
      ImageMagick.readCollection(bytes, hint, fn);
      return;
    } catch {
      // Fall back to magic-byte detection if file was misnamed (e.g. JPEG saved as .tga)
    }
  }
  ImageMagick.readCollection(bytes, fn);
}

function createCollectionWithHint(bytes: Uint8Array, filename: string) {
  const col = MagickImageCollection.create();
  const hint = readSettingsFor(filename);
  if (hint) {
    try {
      col.read(bytes, hint);
      return col;
    } catch {
      col.dispose();
    }
  }
  return MagickImageCollection.create(bytes);
}

function makePreviewRgba(img: any, maxSide = 240): ImgConvPreview {
  return img.clone((clone: any) => {
    if (clone.width > maxSide || clone.height > maxSide) {
      const g = new MagickGeometry(maxSide, maxSide);
      g.greater = true;
      clone.resize(g);
    }
    const w = Math.max(1, clone.width);
    const h = Math.max(1, clone.height);
    const raw: Uint8Array = clone.getPixels((px: any) => px.toByteArray(0, 0, w, h, 'RGBA'));
    return { rgba: new Uint8ClampedArray(raw.slice()), width: w, height: h };
  });
}

function applyTransforms(img: any, opts: ImgConvOptions, spec: typeof TARGET_BY_ID[TargetFormatId]) {
  // Effective resize cap: honour ICO's 256px max side alongside user maxSide
  let cap = opts.maxSide > 0 ? opts.maxSide : 0;
  if (spec.maxSide && (cap === 0 || cap > spec.maxSide)) cap = spec.maxSide;
  if (cap > 0 && (img.width > cap || img.height > cap)) {
    const g = new MagickGeometry(cap, cap);
    g.greater = true;
    img.resize(g);
  }
  if (opts.stripMetadata) {
    img.strip();
  }
  if (!spec.supportsAlpha || opts.flattenAlpha) {
    if (img.hasAlpha) {
      img.backgroundColor = new MagickColor(opts.bgColor || '#ffffff');
      img.alpha(AlphaAction.Remove);
    }
  }
  if (spec.supportsQuality) {
    img.quality = Math.max(10, Math.min(100, Math.round(opts.quality)));
  }
}

self.onmessage = async (ev: MessageEvent<any>) => {
  const { id, op } = ev.data;
  try {
    await ensureMagick();

    if (op === 'convert') {
      const { buf, filename, opts } = ev.data as { buf: ArrayBuffer; filename: string; opts: ImgConvOptions };
      if (!buf || buf.byteLength === 0) throw new Error('File is empty (0 bytes).');
      const t0 = performance.now();
      const inputBytes = new Uint8Array(buf);
      const spec = TARGET_BY_ID[opts.target];
      const magickFmt = FORMAT_MAP[opts.target];

      let sourceFormat = 'IMAGE';
      let sourceWidth = 0;
      let sourceHeight = 0;
      let sourcePages = 1;
      let hasAlpha = false;
      let preview: ImgConvPreview = { rgba: new Uint8ClampedArray(4), width: 1, height: 1 };
      const outputs: ConvertedOutput[] = [];

      readCollectionWithHint(inputBytes, filename, (col) => {
        if (!col.length) throw new Error('ImageMagick found no readable image frames in this file.');
        const first = col[0];
        sourceFormat = String(first.format || 'IMAGE').toUpperCase();
        sourceWidth = first.width;
        sourceHeight = first.height;
        sourcePages = col.length;
        hasAlpha = !!first.hasAlpha;
        preview = makePreviewRgba(first, 240);

        // In 'auto' mode, PSD frame 0 is the merged composite preview (frames 1..N are separate layers).
        // For multi-page TIFF/GIF/ICO, 'auto' preserves all pages.
        const useFirstOnly =
          opts.multiPage === 'first' ||
          (opts.multiPage === 'auto' && (sourceFormat === 'PSD' || sourceFormat === 'PSB'));

        if (useFirstOnly || col.length === 1) {
          applyTransforms(first, opts, spec);
          const bytes = first.write(magickFmt, (d) => new Uint8Array(d));
          outputs.push({
            name: buildConvertedName(filename, opts.target),
            mime: spec.mime,
            bytes,
            width: first.width,
            height: first.height,
            pages: 1,
          });
        } else if (spec.supportsMultiPage) {
          for (let i = 0; i < col.length; i++) {
            applyTransforms(col[i], opts, spec);
          }
          const bytes = col.write(magickFmt, (d) => new Uint8Array(d));
          outputs.push({
            name: buildConvertedName(filename, opts.target),
            mime: spec.mime,
            bytes,
            width: col[0].width,
            height: col[0].height,
            pages: col.length,
          });
        } else {
          // Multi-page input -> single-page format (e.g. 5-page TIFF -> 5 PNGs)
          for (let i = 0; i < col.length; i++) {
            const frame = col[i];
            applyTransforms(frame, opts, spec);
            const bytes = frame.write(magickFmt, (d) => new Uint8Array(d));
            outputs.push({
              name: buildConvertedName(filename, opts.target, i, col.length),
              mime: spec.mime,
              bytes,
              width: frame.width,
              height: frame.height,
              pages: 1,
            });
          }
        }
      });

      const ms = Math.round(performance.now() - t0);
      const tr: Transferable[] = [preview.rgba.buffer, ...outputs.map((o) => o.bytes.buffer)];
      (self as any).postMessage({
        id,
        result: { sourceFormat, sourceWidth, sourceHeight, sourcePages, hasAlpha, preview, outputs, ms },
      }, tr);
      return;
    }

    if (op === 'merge') {
      const { files, target, opts } = ev.data as {
        files: Array<{ buf: ArrayBuffer; name: string }>;
        target: 'PDF' | 'TIFF';
        opts: ImgConvOptions;
      };
      if (!files || !files.length) throw new Error('No images to merge.');
      const t0 = performance.now();
      const spec = TARGET_BY_ID[target];
      const magickFmt = FORMAT_MAP[target];
      const merged = MagickImageCollection.create();
      try {
        for (const f of files) {
          const col = createCollectionWithHint(new Uint8Array(f.buf), f.name);
          try {
            if (!col.length) continue;
            const fmt = String(col[0].format || '').toUpperCase();
            const take = fmt === 'PSD' || fmt === 'PSB' ? 1 : col.length;
            const kept = col.splice(0, take);
            for (const frame of kept) {
              applyTransforms(frame, { ...opts, target }, spec);
              merged.push(frame);
            }
          } finally {
            col.dispose();
          }
        }
        if (!merged.length) throw new Error('No valid images found to merge.');
        const bytes = merged.write(magickFmt, (d) => new Uint8Array(d));
        const pages = merged.length;
        const ms = Math.round(performance.now() - t0);
        (self as any).postMessage({
          id,
          result: { bytes, pages, mime: spec.mime, ext: spec.ext, ms },
        }, [bytes.buffer]);
      } finally {
        merged.dispose();
      }
      return;
    }

    throw new Error(`Unknown imgconv worker op: ${op}`);
  } catch (e: any) {
    (self as any).postMessage({ id, error: e?.message || String(e) });
  }
};
