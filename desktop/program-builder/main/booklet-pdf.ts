// Folded Booklet 2-up saddle-stitch PDF imposition via pdf-lib.
// Pads any N-page half-sheet PDF (A5 or Half-Letter) to a multiple of 4 and pairs
// [N, 1], [2, N-1], [N-2, 3], [4, N-3], ... on landscape A4/Letter sheets so printing
// double-sided (flip on short edge) and folding in half yields pages 1..N in exact order!
import { PDFDocument } from 'pdf-lib';
import type { PaperSize } from '../../../src/lib/program-desktop';

/** Pure imposition page pairing math: returns [leftPage1Based | 0, rightPage1Based | 0] per output sheet side. */
export function computeBookletPairs(pageCount: number): Array<[number, number]> {
  const n = Math.max(1, Math.floor(pageCount));
  const padded = Math.ceil(n / 4) * 4;
  const pairs: Array<[number, number]> = [];
  let left = padded;
  let right = 1;
  while (right < left) {
    // Front of sheet: [last, first]
    pairs.push([left <= n ? left : 0, right <= n ? right : 0]);
    right++;
    left--;
    // Back of sheet: [second, second-to-last]
    pairs.push([right <= n ? right : 0, left <= n ? left : 0]);
    right++;
    left--;
  }
  return pairs;
}

export async function imposeBookletPdf(singlePagePdfBytes: Uint8Array, paperSize: PaperSize = 'A4'): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(singlePagePdfBytes);
  const totalPages = srcDoc.getPageCount();
  const pairs = computeBookletPairs(totalPages);
  const outDoc = await PDFDocument.create();

  // Landscape A4 (841.89 × 595.28 pt) or Landscape Letter (792 × 612 pt)
  const sheetW = paperSize === 'Letter' ? 792 : 841.89;
  const sheetH = paperSize === 'Letter' ? 612 : 595.28;
  const halfW = sheetW / 2;

  // Guard completely empty pages (e.g. accidental double page breaks) so pdf-lib never throws MissingPageContentsEmbeddingError
  for (const p of srcDoc.getPages()) {
    if (!p.node.Contents()) p.drawRectangle({ x: 0, y: 0, width: 0.01, height: 0.01, opacity: 0 });
  }
  const embedded = await outDoc.embedPages(srcDoc.getPages());

  for (const [leftIdx, rightIdx] of pairs) {
    const page = outDoc.addPage([sheetW, sheetH]);
    if (leftIdx > 0) {
      const ep = embedded[leftIdx - 1];
      const scale = Math.min(halfW / ep.width, sheetH / ep.height);
      const dw = ep.width * scale;
      const dh = ep.height * scale;
      page.drawPage(ep, { x: (halfW - dw) / 2, y: (sheetH - dh) / 2, width: dw, height: dh });
    }
    if (rightIdx > 0) {
      const ep = embedded[rightIdx - 1];
      const scale = Math.min(halfW / ep.width, sheetH / ep.height);
      const dw = ep.width * scale;
      const dh = ep.height * scale;
      page.drawPage(ep, { x: halfW + (halfW - dw) / 2, y: (sheetH - dh) / 2, width: dw, height: dh });
    }
  }
  return await outDoc.save();
}
