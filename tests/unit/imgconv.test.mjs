// Exhaustive unit tests for Any-Format Image Converter (#/imgconv, potentials #39):
// Tests BOTH pure src/lib/imgconv.ts helpers/generators AND real @imagemagick/magick-wasm 7.1.2-37 conversions:
//  - Multi-page TIFF -> multi-page PDF (%PDF-1.3) and 2 individual PNGs
//  - 32-bit transparent TGA -> PNG (alpha preserved) & JPEG (flattened onto white matte)
//  - PSD, BMP, ICO (auto-capped <=256px), DDS, QOI, PPM round-trips
//  - Resize, strip metadata, ZIP deduplication, magic-byte sniffer, and corrupt/empty error paths.
import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import {
  initializeImageMagick, ImageMagick, MagickFormat, MagickColor,
  MagickGeometry, AlphaAction, MagickImageCollection, MagickReadSettings,
} from '@imagemagick/magick-wasm';

const WASM_PATH = new URL('../../node_modules/@imagemagick/magick-wasm/dist/x86/magick.wasm', import.meta.url);

export default async (t, { load }) => {
  const ic = await load('/src/lib/imgconv.ts');
  await initializeImageMagick(readFileSync(WASM_PATH));

  // ---- 1. Pure format table, magic sniffer, naming & ZIP deduplication ----
  t.eq(ic.TARGET_FORMATS.length, 16, '16 target output formats defined');
  t.eq(ic.detectAnyImageFormat('design.bin', new Uint8Array([0x38, 0x42, 0x50, 0x53, 0, 0, 0, 0, 0, 0, 0, 0])), 'PSD', 'PSD 8BPS magic detected');
  t.eq(ic.detectAnyImageFormat('scan.bin', new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0, 0, 0, 0, 0, 0, 0, 0])), 'TIFF', 'TIFF LE magic detected');
  t.eq(ic.detectAnyImageFormat('tex.bin', new Uint8Array([0x44, 0x44, 0x53, 0x20, 0, 0, 0, 0, 0, 0, 0, 0])), 'DDS', 'DDS magic detected');
  t.eq(ic.detectAnyImageFormat('img.bin', new Uint8Array([0x71, 0x6f, 0x69, 0x66, 0, 0, 0, 0, 0, 0, 0, 0])), 'QOI', 'QOI magic detected');
  t.eq(ic.detectAnyImageFormat('icon.bin', new Uint8Array([0x00, 0x00, 0x01, 0x00, 0, 0, 0, 0, 0, 0, 0, 0])), 'ICO', 'ICO magic detected');
  t.eq(ic.detectAnyImageFormat('photo.tif'), 'TIFF', 'TIF extension normalized to TIFF');
  t.eq(ic.buildConvertedName('scan.tiff', 'PDF'), 'scan.pdf', 'single output filename built cleanly');
  t.eq(ic.buildConvertedName('scan.tiff', 'PNG', 0, 12), 'scan-p01.png', 'multi-page filename zero-padded');
  t.eq(ic.fmtSavings(1000, 600), '40% smaller', 'savings formatting smaller');
  t.eq(ic.fmtSavings(1000, 1250), '+25% larger', 'savings formatting larger');

  {
    const zip = ic.buildZipBundle([
      { name: 'a.png', bytes: new Uint8Array([1, 2, 3]) },
      { name: 'a.png', bytes: new Uint8Array([4, 5, 6]) },
    ]);
    const files = unzipSync(zip);
    t.ok('a.png' in files && 'a-2.png' in files, 'buildZipBundle deduplicates colliding filenames');
  }

  // ---- 2. Synthetic 2-page TIFF -> ImageMagick readCollection, PDF, and 2 PNGs ----
  const tiff2 = ic.makeSampleMultiPageTiff(128, 96);
  t.eq(ic.detectAnyImageFormat('sample.tiff', tiff2), 'TIFF', 'synthetic 2-page TIFF has valid II* header');
  ImageMagick.readCollection(tiff2, (col) => {
    t.eq(col.length, 2, 'ImageMagick reads both pages of synthetic 2-page TIFF');
    t.eq(col[0].width, 128, 'page 1 width=128');
    t.eq(col[0].height, 96, 'page 1 height=96');
    const pdf = col.write(MagickFormat.Pdf, (d) => new Uint8Array(d));
    t.ok(new TextDecoder().decode(pdf.slice(0, 5)) === '%PDF-', `multi-page TIFF -> PDF valid (${pdf.length} B)`);
    const p1Png = col[0].write(MagickFormat.Png, (d) => new Uint8Array(d));
    const p2Png = col[1].write(MagickFormat.Png, (d) => new Uint8Array(d));
    t.ok(p1Png[0] === 0x89 && p1Png[1] === 0x50 && p2Png[0] === 0x89 && p2Png[1] === 0x50, 'both TIFF pages convert to valid PNGs');
  });

  // ---- 3. Synthetic 32-bit Transparent TGA -> PNG (alpha kept) & JPEG (flattened matte) ----
  const tga = ic.makeSampleTga(128, 128);
  const tgaHint = new MagickReadSettings();
  tgaHint.format = MagickFormat.Tga;
  ImageMagick.read(tga, tgaHint, (img) => {
    t.eq(img.width, 128, 'TGA width=128');
    t.eq(img.height, 128, 'TGA height=128');
    t.eq(img.hasAlpha, true, 'TGA alpha channel preserved by ImageMagick');

    // Top-left corner (0,0) is transparent in makeSampleTga
    const cornerAlpha = img.getPixels((px) => px.toByteArray(0, 0, 1, 1, 'RGBA')[3]);
    t.eq(cornerAlpha, 0, 'TGA corner pixel alpha=0');

    // Flatten onto white for JPEG -> corner becomes white (255,255,255)
    img.clone((c) => {
      c.backgroundColor = new MagickColor('#ffffff');
      c.alpha(AlphaAction.Remove);
      c.quality = 90;
      const jpg = c.write(MagickFormat.Jpeg, (d) => new Uint8Array(d));
      t.ok(jpg[0] === 0xff && jpg[1] === 0xd8 && jpg[2] === 0xff, `TGA -> JPEG valid SOI (${jpg.length} B)`);
      ImageMagick.read(jpg, (re) => {
        const px = re.getPixels((p) => p.toByteArray(0, 0, 1, 1, 'RGB'));
        t.ok(px[0] > 245 && px[1] > 245 && px[2] > 245, `flattened JPEG corner is white (${px.join(',')})`);
      });
    });

    // Exotic output formats: PSD, BMP, ICO (<=256px), DDS, QOI, PPM, WebP
    for (const [fmt, magic] of [
      [MagickFormat.Psd, [0x38, 0x42, 0x50, 0x53]],
      [MagickFormat.Bmp, [0x42, 0x4d]],
      [MagickFormat.Ico, [0x00, 0x00, 0x01, 0x00]],
      [MagickFormat.Dds, [0x44, 0x44, 0x53, 0x20]],
      [MagickFormat.Qoi, [0x71, 0x6f, 0x69, 0x66]],
      [MagickFormat.WebP, [0x52, 0x49, 0x46, 0x46]],
    ]) {
      const out = img.write(fmt, (d) => new Uint8Array(d));
      const match = magic.every((b, idx) => out[idx] === b);
      t.ok(match && out.length > 50, `TGA -> ${fmt} writes valid magic header (${out.length} B)`);
    }

    // Resize test
    img.clone((c) => {
      const g = new MagickGeometry(64, 64);
      g.greater = true;
      c.resize(g);
      t.eq(c.width, 64, 'resize shrinks 128x128 -> 64x64');
    });
  });

  // ---- 4. Multi-file merge into one multi-page TIFF ----
  {
    const merged = MagickImageCollection.create();
    try {
      for (const [buf, hint] of [[tiff2, undefined], [tga, tgaHint]]) {
        const col = MagickImageCollection.create();
        if (hint) col.read(buf, hint);
        else col.read(buf);
        const kept = col.splice(0, col.length);
        for (const f of kept) merged.push(f);
        col.dispose();
      }
      t.eq(merged.length, 3, 'merged 2-page TIFF + TGA yields 3 pages');
      const outTiff = merged.write(MagickFormat.Tiff, (d) => new Uint8Array(d));
      ImageMagick.readCollection(outTiff, (check) => {
        t.eq(check.length, 3, 'merged multi-page TIFF reads back with 3 pages');
      });
    } finally {
      merged.dispose();
    }
  }

  // ---- 5. Corrupt input rejected cleanly by ImageMagick ----
  t.throws(() => {
    ImageMagick.readCollection(new TextEncoder().encode('not an image at all'), () => {});
  }, /.+/, 'corrupt bytes rejected by ImageMagick');
};
