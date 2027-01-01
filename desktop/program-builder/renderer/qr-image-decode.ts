// Offline QR code image decoder powered by zxing-cpp WebAssembly (zxing-wasm/reader).
// Lazy-loaded on demand so app startup pays zero WASM/JS overhead until Dad/Mom drop or pick a QR image.
let zxingReady: Promise<typeof import('zxing-wasm/reader')> | null = null;

async function loadZxingReader() {
  if (!zxingReady) {
    zxingReady = (async () => {
      const [mod, wasmMod] = await Promise.all([
        import('zxing-wasm/reader'),
        import('zxing-wasm/reader/zxing_reader.wasm?url'),
      ]);
      const wasmUrl = wasmMod.default;
      await mod.prepareZXingModule({
        overrides: {
          locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? wasmUrl : prefix + p),
        },
        fireImmediately: true,
      });
      return mod;
    })();
  }
  return zxingReady;
}

async function blobToCanvasImageData(blob: Blob, maxDim = 1600): Promise<ImageData> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Decodes a QR code from any PNG / JPEG / WebP Blob or File 100% offline via zxing-wasm.
 * Returns the decoded text (preferring any result containing `PBRELAY1.`) or null if no QR is found.
 */
export async function decodeQrFromImageBlob(blob: Blob): Promise<string | null> {
  const mod = await loadZxingReader();
  const imgData = await blobToCanvasImageData(blob, 1600);
  const results = await mod.readBarcodes(imgData, {
    formats: ['QRCode'],
    tryHarder: true,
    tryRotate: true,
    tryInvert: true,
    tryDownscale: true,
    maxNumberOfSymbols: 4,
  });
  if (!Array.isArray(results) || results.length === 0) return null;
  const preferred = results.find((r) => typeof r.text === 'string' && r.text.includes('PBRELAY1.'));
  return (preferred?.text || results[0]?.text || '').trim() || null;
}
