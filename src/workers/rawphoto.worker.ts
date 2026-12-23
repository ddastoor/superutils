// Dedicated Web Worker for RAW Photo Developer (#/rawphoto, potentials #38):
// Combines official single-threaded LibRaw 0.22.1 WebAssembly (@colorhythm/libraw-wasm, MIT + LGPL-2.1/CDDL-1.0,
// 853 KB, zero SharedArrayBuffer, zero CDN) with our compact 6.2 KB C99 rawtone.wasm for real-time 16-bit linear
// photo grading & 64-bin RGB/Luma histogram analysis.
import { LibRaw } from '@colorhythm/libraw-wasm';
import librawWasmUrl from '@colorhythm/libraw-wasm/libraw.wasm?url';
import { getRawTone, type RawToneEngine } from '../wasm/rawtone';
import {
  computePreviewDims, packDevelopParams,
  type RawDecodeOptions, type RawDevelopParams, type RawPhotoMetadata,
} from '../lib/rawphoto';

let initPromise: Promise<void> | null = null;
let tonePromise: Promise<RawToneEngine> | null = null;

// Cached RAW session inside this worker so slider drags & re-decodes never re-transfer the raw file
let currentRawBuf: ArrayBuffer | null = null;
let full16: Uint16Array | null = null;
let fullW = 0;
let fullH = 0;
let fullWasHalfSize = false;
let prev16: Uint16Array | null = null;
let prevW = 0;
let prevH = 0;
let cachedThumb: { bytes: Uint8Array; mime: string } | null = null;
let cachedMeta: RawPhotoMetadata | null = null;

async function ensureEngines(): Promise<RawToneEngine> {
  if (!initPromise) {
    initPromise = (async () => {
      const res = await fetch(librawWasmUrl);
      if (!res.ok) throw new Error(`Could not fetch LibRaw WASM (${res.status})`);
      await LibRaw.initialize(await res.arrayBuffer());
    })();
  }
  if (!tonePromise) tonePromise = getRawTone();
  const [, tone] = await Promise.all([initPromise, tonePromise]);
  return tone;
}

function bytesToU16LE(data: Uint8Array): Uint16Array {
  // LibRaw processed 16-bit mem_image is native little-endian on wasm32
  if (data.byteOffset % 2 === 0) {
    return new Uint16Array(data.buffer, data.byteOffset, data.byteLength >> 1);
  }
  const copy = data.slice();
  return new Uint16Array(copy.buffer, 0, copy.byteLength >> 1);
}

async function runLibRawDecode(
  rawBuf: ArrayBuffer,
  decodeOpts: RawDecodeOptions,
  extractThumb: boolean,
): Promise<{ meta: RawPhotoMetadata; thumb: { bytes: Uint8Array; mime: string } | null; rgb16: Uint16Array; w: number; h: number }> {
  const tone = await ensureEngines();
  const lr = new LibRaw();
  await lr.waitUntilReady();

  try {
    lr.open(rawBuf);
    const ip = lr.getIParams();
    const other = lr.getImgOther();
    const lens = lr.getLensInfo();

    let thumb: { bytes: Uint8Array; mime: string } | null = null;
    let thumbW = 0, thumbH = 0, thumbFmt = '';
    if (extractThumb) {
      try {
        lr.unpackThumb();
        const th = lr.dcrawMakeMemThumb();
        if (th && th.data && th.data.length > 0 && th.type_ === 'LIBRAW_IMAGE_JPEG') {
          thumb = { bytes: new Uint8Array(th.data), mime: 'image/jpeg' };
          thumbW = th.width;
          thumbH = th.height;
          thumbFmt = 'JPEG';
        }
      } catch {
        // Many synthetic or stripped DNGs do not embed a JPEG preview — totally normal
      }
    }

    // Configure 16-bit linear demosaicing for full dynamic-range grading in rawtone.wasm
    lr.setOutputBps(16);
    lr.setGamma(0, 1.0);
    lr.setGamma(1, 1.0);
    lr.setNoAutoBright(1);
    lr.setOutputColor(decodeOpts.outputColor);
    lr.setHalfSize(decodeOpts.halfSize ? 1 : 0);
    lr.setHighlight(decodeOpts.highlightMode);
    lr.setDemosaic(decodeOpts.demosaic);
    lr.setFbddNoiserd(decodeOpts.fbddNoise);

    if (decodeOpts.wbMode === 'camera') {
      lr.setUseCameraWb(1);
    } else if (decodeOpts.wbMode === 'daylight') {
      lr.setUseCameraWb(0);
      // Apply LibRaw's camera daylight pre_mul when valid
      const m0 = lr.getPreMul(0), m1 = lr.getPreMul(1), m2 = lr.getPreMul(2), m3 = lr.getPreMul(3);
      if (m0 > 0 && m1 > 0 && m2 > 0) {
        lr.setUserMul(0, m0);
        lr.setUserMul(1, m1);
        lr.setUserMul(2, m2);
        lr.setUserMul(3, m3 > 0 ? m3 : m1);
      }
    } else {
      // Auto WB: LibRaw computes grey-world auto WB when use_camera_wb=0 and no user_mul
      lr.setUseCameraWb(0);
    }

    lr.unpack();
    lr.dcrawProcess();
    const img = lr.dcrawMakeMemImage();
    if (!img || !img.data || img.width <= 0 || img.height <= 0 || img.colors !== 3) {
      throw new Error('LibRaw could not decode RGB pixels from this RAW file.');
    }

    const rgb16 = bytesToU16LE(img.data);
    const lensName = (lens.Lens || lens.makernotes?.Lens || '').trim();
    const meta: RawPhotoMetadata = {
      make: (ip.make || ip.normalized_make || '').trim(),
      model: (ip.model || ip.normalized_model || '').trim(),
      lens: lensName,
      software: (ip.software || '').trim(),
      iso: Math.round(other.iso_speed || 0),
      shutter: other.shutter || 0,
      aperture: other.aperture || 0,
      focalLength: other.focal_len || 0,
      focalLength35: lens.FocalLengthIn35mmFormat || lens.makernotes?.FocalLengthIn35mmFormat || 0,
      timestamp: Number(other.timestamp || 0n),
      rawWidth: lr.getRawWidth(),
      rawHeight: lr.getRawHeight(),
      activeWidth: lr.getActiveWidth() || img.width,
      activeHeight: lr.getActiveHeight() || img.height,
      outputWidth: img.width,
      outputHeight: img.height,
      cdesc: (ip.cdesc || '').trim(),
      colors: ip.colors || 3,
      blackLevel: lr.getBlack(),
      whiteLevel: lr.getColorMaximum() || lr.getDataMaximum(),
      isDng: (ip.dng_version || 0) > 0,
      hasThumb: !!thumb || (cachedThumb !== null && !extractThumb),
      thumbWidth: thumbW || cachedMeta?.thumbWidth || 0,
      thumbHeight: thumbH || cachedMeta?.thumbHeight || 0,
      thumbFormat: thumbFmt || cachedMeta?.thumbFormat || '',
      librawVersion: LibRaw.version(),
      cameraCount: LibRaw.cameraCount(),
    };

    // Build crisp 16-bit preview copy inside worker for instant slider updates
    const pDims = computePreviewDims(img.width, img.height, 1400);
    prevW = pDims.width;
    prevH = pDims.height;
    prev16 = pDims.scaled ? tone.downsample16(rgb16, img.width, img.height, pDims.width, pDims.height) : rgb16;

    return { meta, thumb, rgb16, w: img.width, h: img.height };
  } finally {
    lr.dispose();
  }
}

self.onmessage = async (ev: MessageEvent<any>) => {
  const { id, op } = ev.data;
  try {
    if (op === 'decode') {
      const { buf, decodeOpts, developParams } = ev.data as {
        buf: ArrayBuffer;
        decodeOpts: RawDecodeOptions;
        developParams: RawDevelopParams;
      };
      if (!buf || buf.byteLength === 0) throw new Error('File is empty (0 bytes).');
      const t0 = performance.now();
      currentRawBuf = buf;
      cachedThumb = null;
      cachedMeta = null;

      const { meta, thumb, rgb16, w, h } = await runLibRawDecode(buf, decodeOpts, true);
      full16 = rgb16;
      fullW = w;
      fullH = h;
      fullWasHalfSize = !!decodeOpts.halfSize;
      cachedThumb = thumb;
      cachedMeta = meta;

      const tone = await ensureEngines();
      const graded = tone.develop(prev16!, prevW, prevH, packDevelopParams(developParams));
      const decodeMs = Math.round(performance.now() - t0);

      const tr: Transferable[] = [graded.rgba.buffer];
      (self as any).postMessage({
        id,
        result: {
          meta,
          decodeMs,
          preview: { rgba: graded.rgba, width: graded.width, height: graded.height },
          histogram: graded.histogram,
        },
      }, tr);
      return;
    }

    if (op === 'redecode') {
      if (!currentRawBuf) throw new Error('No RAW photo loaded.');
      const { decodeOpts, developParams } = ev.data as {
        decodeOpts: RawDecodeOptions;
        developParams: RawDevelopParams;
      };
      const t0 = performance.now();
      const { meta, rgb16, w, h } = await runLibRawDecode(currentRawBuf, decodeOpts, false);
      full16 = rgb16;
      fullW = w;
      fullH = h;
      fullWasHalfSize = !!decodeOpts.halfSize;
      cachedMeta = meta;

      const tone = await ensureEngines();
      const graded = tone.develop(prev16!, prevW, prevH, packDevelopParams(developParams));
      const decodeMs = Math.round(performance.now() - t0);

      const tr: Transferable[] = [graded.rgba.buffer];
      (self as any).postMessage({
        id,
        result: {
          meta,
          decodeMs,
          preview: { rgba: graded.rgba, width: graded.width, height: graded.height },
          histogram: graded.histogram,
        },
      }, tr);
      return;
    }

    if (op === 'develop') {
      if (!prev16) throw new Error('No RAW photo loaded.');
      const { developParams } = ev.data as { developParams: RawDevelopParams };
      const t0 = performance.now();
      const tone = await ensureEngines();
      const graded = tone.develop(prev16, prevW, prevH, packDevelopParams(developParams));
      const gradeMs = Math.round(performance.now() - t0);

      const tr: Transferable[] = [graded.rgba.buffer];
      (self as any).postMessage({
        id,
        result: {
          gradeMs,
          preview: { rgba: graded.rgba, width: graded.width, height: graded.height },
          histogram: graded.histogram,
        },
      }, tr);
      return;
    }

    if (op === 'export') {
      if (!full16 || !currentRawBuf) throw new Error('No RAW photo loaded.');
      const { decodeOpts, developParams, forceFullRes } = ev.data as {
        decodeOpts: RawDecodeOptions;
        developParams: RawDevelopParams;
        forceFullRes?: boolean;
      };
      let target16 = full16;
      let tw = fullW;
      let th = fullH;
      if (forceFullRes && fullWasHalfSize) {
        const res = await runLibRawDecode(currentRawBuf, { ...decodeOpts, halfSize: false }, false);
        target16 = res.rgb16;
        tw = res.w;
        th = res.h;
      }
      const tone = await ensureEngines();
      const graded = tone.develop(target16, tw, th, packDevelopParams(developParams));
      const tr: Transferable[] = [graded.rgba.buffer];
      (self as any).postMessage({
        id,
        result: { rgba: graded.rgba, width: graded.width, height: graded.height },
      }, tr);
      return;
    }

    if (op === 'thumb') {
      if (!cachedThumb) throw new Error('This RAW file has no embedded JPEG thumbnail.');
      const copy = cachedThumb.bytes.slice();
      (self as any).postMessage({ id, result: { bytes: copy, mime: cachedThumb.mime } }, [copy.buffer]);
      return;
    }

    if (op === 'reset') {
      currentRawBuf = null;
      full16 = null;
      prev16 = null;
      cachedThumb = null;
      cachedMeta = null;
      (self as any).postMessage({ id, result: true });
      return;
    }

    throw new Error(`Unknown rawphoto worker op: ${op}`);
  } catch (e: any) {
    (self as any).postMessage({ id, error: e?.message || String(e) });
  }
};
