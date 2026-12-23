// Exhaustive unit tests for RAW Photo Developer (#/rawphoto, potentials #38):
// Tests BOTH:
//  1) Our 6.2 KB C99 rawtone.wasm 16-bit linear tone mapper & 4x64-bin histogram directly in Node
//  2) Real LibRaw 0.22.1 WebAssembly (@colorhythm/libraw-wasm) decoding synthetic 16-bit RGGB Bayer CFA Adobe DNGs
//     (full-res, half-size, EXIF tags, color-chart accuracy, and corrupt/empty input errors)
//  3) Pure src/lib/rawphoto.ts formatters, magic sniffer, presets, parameter clamping & preview sizing.
import { LibRaw } from '@colorhythm/libraw-wasm';

export default async (t, { load, wasm }) => {
  const { bindRawTone } = await load('/src/wasm/rawtone.ts');
  const rp = await load('/src/lib/rawphoto.ts');
  const tone = bindRawTone(await wasm('rawtone'));

  const makeSolid16 = (w, h, r, g, b) => {
    const out = new Uint16Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      out[i * 3] = Math.round(r * 65535);
      out[i * 3 + 1] = Math.round(g * 65535);
      out[i * 3 + 2] = Math.round(b * 65535);
    }
    return out;
  };
  const meanRgb = (rgba) => {
    let r = 0, g = 0, b = 0;
    const n = rgba.length / 4;
    for (let i = 0; i < rgba.length; i += 4) { r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; }
    return [r / n, g / n, b / n];
  };

  // ---- 1. rawtone.wasm exact IEC 61966-2-1 sRGB encoding & histogram sum ----
  {
    const gray18 = makeSolid16(16, 16, 0.18, 0.18, 0.18);
    const res = tone.develop(gray18, 16, 16, rp.packDevelopParams({ filmic: false }));
    const [r, g, b] = meanRgb(res.rgba);
    // 0.18 linear -> ~0.4613 sRGB -> ~118/255
    t.ok(Math.abs(r - 118) <= 2 && Math.abs(g - 118) <= 2 && Math.abs(b - 118) <= 2, `18% linear gray -> ~118 sRGB (got ${r.toFixed(1)},${g.toFixed(1)},${b.toFixed(1)})`);
    const sumR = res.histogram.r.reduce((a, v) => a + v, 0);
    const sumL = res.histogram.luma.reduce((a, v) => a + v, 0);
    t.eq(sumR, 256, 'R histogram bin sum equals pixel count');
    t.eq(sumL, 256, 'Luma histogram bin sum equals pixel count');
    t.eq(res.histogram.clippedShadows, 0, 'mid-gray has 0 shadow clips');
    t.eq(res.histogram.clippedHighlights, 0, 'mid-gray has 0 highlight clips');
  }

  // ---- 2. Exposure EV (+1 EV brighter, -1 EV darker) ----
  {
    const base = makeSolid16(8, 8, 0.15, 0.15, 0.15);
    const n0 = meanRgb(tone.develop(base, 8, 8, rp.packDevelopParams({ exposure: 0, filmic: false })).rgba)[0];
    const p1 = meanRgb(tone.develop(base, 8, 8, rp.packDevelopParams({ exposure: 1, filmic: false })).rgba)[0];
    const m1 = meanRgb(tone.develop(base, 8, 8, rp.packDevelopParams({ exposure: -1, filmic: false })).rgba)[0];
    t.ok(p1 > n0 + 30, `+1 EV raises luminance substantially (${n0.toFixed(1)} -> ${p1.toFixed(1)})`);
    t.ok(m1 < n0 - 25, `-1 EV lowers luminance substantially (${n0.toFixed(1)} -> ${m1.toFixed(1)})`);
  }

  // ---- 3. White Balance Temperature & Tint ----
  {
    const neutral = makeSolid16(8, 8, 0.2, 0.2, 0.2);
    const warm = meanRgb(tone.develop(neutral, 8, 8, rp.packDevelopParams({ temperature: 80, filmic: false })).rgba);
    const cool = meanRgb(tone.develop(neutral, 8, 8, rp.packDevelopParams({ temperature: -80, filmic: false })).rgba);
    t.ok(warm[0] > warm[2] + 35, `Warm temperature shifts R > B (${warm[0].toFixed(0)} vs ${warm[2].toFixed(0)})`);
    t.ok(cool[2] > cool[0] + 35, `Cool temperature shifts B > R (${cool[2].toFixed(0)} vs ${cool[0].toFixed(0)})`);

    const mag = meanRgb(tone.develop(neutral, 8, 8, rp.packDevelopParams({ tint: 80, filmic: false })).rgba);
    const grn = meanRgb(tone.develop(neutral, 8, 8, rp.packDevelopParams({ tint: -80, filmic: false })).rgba);
    t.ok(mag[0] > mag[1] + 15 && mag[2] > mag[1] + 15, `Positive tint shifts toward magenta (${mag.map((v) => v.toFixed(0)).join(',')})`);
    t.ok(grn[1] > grn[0] + 15 && grn[1] > grn[2] + 15, `Negative tint shifts toward green (${grn.map((v) => v.toFixed(0)).join(',')})`);
  }

  // ---- 4. Filmic shoulder & Highlight/Shadow recovery ----
  {
    const bright = makeSolid16(8, 8, 0.9, 0.9, 0.9);
    const hardClip = tone.develop(bright, 8, 8, rp.packDevelopParams({ exposure: 1.5, filmic: false }));
    const filmic = tone.develop(bright, 8, 8, rp.packDevelopParams({ exposure: 1.5, filmic: true }));
    t.eq(hardClip.histogram.clippedHighlights, 64, 'non-filmic +1.5 EV clips bright highlights to 255');
    t.eq(filmic.histogram.clippedHighlights, 0, 'filmic shoulder prevents hard clipping on +1.5 EV highlights');

    const recovered = meanRgb(tone.develop(bright, 8, 8, rp.packDevelopParams({ highlights: -90, filmic: false })).rgba)[0];
    const unrecovered = meanRgb(tone.develop(bright, 8, 8, rp.packDevelopParams({ highlights: 0, filmic: false })).rgba)[0];
    t.ok(recovered < unrecovered - 25, `Highlights -90 pulls down bright area (${unrecovered.toFixed(0)} -> ${recovered.toFixed(0)})`);

    const dark = makeSolid16(8, 8, 0.03, 0.03, 0.03);
    const lifted = meanRgb(tone.develop(dark, 8, 8, rp.packDevelopParams({ shadows: 90, filmic: false })).rgba)[0];
    const baseD = meanRgb(tone.develop(dark, 8, 8, rp.packDevelopParams({ shadows: 0, filmic: false })).rgba)[0];
    t.ok(lifted > baseD + 20, `Shadows +90 lifts dark area (${baseD.toFixed(0)} -> ${lifted.toFixed(0)})`);
  }

  // ---- 5. Saturation -100 monochrome, Vibrance selectivity, Sharpen & Downsample16 ----
  {
    const color = makeSolid16(8, 8, 0.5, 0.15, 0.05);
    const mono = tone.develop(color, 8, 8, rp.packDevelopParams({ saturation: -100, filmic: false })).rgba;
    let maxChroma = 0;
    for (let i = 0; i < mono.length; i += 4) {
      maxChroma = Math.max(maxChroma, Math.abs(mono[i] - mono[i + 1]), Math.abs(mono[i + 1] - mono[i + 2]));
    }
    t.eq(maxChroma, 0, 'Saturation -100 produces exact monochrome (R === G === B)');

    const muted = makeSolid16(4, 4, 0.24, 0.20, 0.18);
    const mBase = meanRgb(tone.develop(muted, 4, 4, rp.packDevelopParams({ vibrance: 0, filmic: false })).rgba);
    const mVib = meanRgb(tone.develop(muted, 4, 4, rp.packDevelopParams({ vibrance: 90, filmic: false })).rgba);
    t.ok((mVib[0] - mVib[2]) > (mBase[0] - mBase[2]) + 4, 'Vibrance boosts chroma of muted tones');

    // Step edge sharpen test
    const step16 = new Uint16Array(8 * 8 * 3);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const v = x < 4 ? 10000 : 30000;
      const o = (y * 8 + x) * 3;
      step16[o] = step16[o + 1] = step16[o + 2] = v;
    }
    const noSh = tone.develop(step16, 8, 8, rp.packDevelopParams({ sharpen: 0, filmic: false })).rgba;
    const hiSh = tone.develop(step16, 8, 8, rp.packDevelopParams({ sharpen: 90, filmic: false })).rgba;
    const edgeDiff0 = noSh[(4 * 8 + 4) * 4] - noSh[(4 * 8 + 3) * 4];
    const edgeDiff1 = hiSh[(4 * 8 + 4) * 4] - hiSh[(4 * 8 + 3) * 4];
    t.ok(edgeDiff1 > edgeDiff0 + 10, `Unsharp mask increases edge contrast (${edgeDiff0} -> ${edgeDiff1})`);

    // Box downsample16 (4x4 -> 2x2): left half 10000, right half 30000
    const src4 = new Uint16Array(4 * 4 * 3);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const v = x < 2 ? 10000 : 30000;
      const o = (y * 4 + x) * 3;
      src4[o] = src4[o + 1] = src4[o + 2] = v;
    }
    const ds = tone.downsample16(src4, 4, 4, 2, 2);
    t.eq(ds.length, 2 * 2 * 3, 'downsample16 returns exact dst length');
    t.eq(ds[0], 10000, 'downsample16 preserves left quadrant exact value');
    t.eq(ds[3], 30000, 'downsample16 preserves right quadrant exact value');
  }

  // ---- 6. rawtone.wasm error paths ----
  t.throws(() => tone.develop(new Uint16Array(10), 4, 4, rp.packDevelopParams({})), /too small/i, 'undersized 16-bit buffer throws');
  t.throws(() => tone.develop(new Uint16Array(48), 0, 4, rp.packDevelopParams({})), /Invalid/i, 'zero width throws');
  t.throws(() => tone.downsample16(new Uint16Array(48), 4, 4, 0, 2), /Invalid/i, 'zero downsample dim throws');

  // ---- 7. Real LibRaw 0.22.1 WebAssembly decode on synthetic 16-bit Bayer CFA Adobe DNGs ----
  await LibRaw.initialize();
  t.ok(LibRaw.version().includes('0.22'), `LibRaw version is 0.22.x (${LibRaw.version()})`);
  t.ok(LibRaw.cameraCount() > 1000, `LibRaw supports > 1000 cameras (${LibRaw.cameraCount()})`);

  {
    const dng = rp.makeSampleDng('sunset', 128, 88);
    t.ok(dng.length > 20000, `synthetic sunset DNG generated (${dng.length} B)`);
    const lr = new LibRaw();
    await lr.waitUntilReady();
    try {
      lr.open(dng.buffer);
      const ip = lr.getIParams();
      const other = lr.getImgOther();
      t.eq(ip.make.trim(), 'SuperUtils', 'DNG EXIF Make read by LibRaw');
      t.eq(ip.model.trim(), 'Sunset HDR RAW 16', 'DNG EXIF Model read by LibRaw');
      t.ok(ip.dng_version > 0, 'DNG version flag recognized by LibRaw');
      t.eq(Math.round(other.iso_speed), 200, 'DNG EXIF ISO=200 read by LibRaw');
      t.eq(rp.formatShutter(other.shutter), '1/250 s', 'DNG EXIF Shutter=1/250 s');
      t.eq(rp.formatAperture(other.aperture), 'f/2.8', 'DNG EXIF Aperture=f/2.8');
      t.eq(rp.formatFocal(other.focal_len), '50 mm', 'DNG EXIF Focal=50 mm');

      lr.setOutputBps(16);
      lr.setGamma(0, 1.0);
      lr.setGamma(1, 1.0);
      lr.setNoAutoBright(1);
      lr.setOutputColor(1);
      lr.setUseCameraWb(1);
      lr.unpack();
      lr.dcrawProcess();
      const img = lr.dcrawMakeMemImage();
      t.eq(img.width, 128, 'full-res LibRaw output width=128');
      t.eq(img.height, 88, 'full-res LibRaw output height=88');
      t.eq(img.bits, 16, 'LibRaw output is 16-bit');
      t.eq(img.colors, 3, 'LibRaw output has 3 channels');

      // Half-size re-decode check
      lr.recycle();
      lr.open(dng.buffer);
      lr.setHalfSize(1);
      lr.setOutputBps(16);
      lr.setOutputColor(1);
      lr.unpack();
      lr.dcrawProcess();
      const half = lr.dcrawMakeMemImage();
      t.eq(half.width, 64, 'half-size LibRaw output width=64');
      t.eq(half.height, 44, 'half-size LibRaw output height=44');
    } finally {
      lr.dispose();
    }
  }

  // ---- 8. Color Chart DNG -> LibRaw 16-bit -> rawtone.wasm RGB accuracy check ----
  {
    const chart = rp.makeSampleDng('colorchart', 120, 80);
    const lr = new LibRaw();
    await lr.waitUntilReady();
    try {
      lr.open(chart.buffer);
      lr.setOutputBps(16);
      lr.setGamma(0, 1.0);
      lr.setGamma(1, 1.0);
      lr.setNoAutoBright(1);
      lr.setOutputColor(1);
      lr.setUseCameraWb(1);
      lr.unpack();
      lr.dcrawProcess();
      const img = lr.dcrawMakeMemImage();
      const u16 = new Uint16Array(img.data.buffer, img.data.byteOffset, img.data.byteLength >> 1);
      const dev = tone.develop(u16, img.width, img.height, rp.packDevelopParams({ filmic: false }));
      const samplePatch = (col, row) => {
        const cx = Math.round(((col + 0.5) / 6) * img.width);
        const cy = Math.round(((row + 0.5) / 4) * img.height);
        const o = (cy * img.width + cx) * 4;
        return [dev.rgba[o], dev.rgba[o + 1], dev.rgba[o + 2]];
      };
      // Row 2: col 0 = blue, col 1 = green, col 2 = red
      const blueP = samplePatch(0, 2);
      const greenP = samplePatch(1, 2);
      const redP = samplePatch(2, 2);
      t.ok(blueP[2] > blueP[0] + 60, `ColorChart blue patch demosaiced cleanly (${blueP.join(',')})`);
      t.ok(greenP[1] > greenP[0] + 40 && greenP[1] > greenP[2] + 30, `ColorChart green patch demosaiced cleanly (${greenP.join(',')})`);
      t.ok(redP[0] > redP[2] + 60, `ColorChart red patch demosaiced cleanly (${redP.join(',')})`);

      // Row 3: 6-step gray ramp strictly increases from col 0 -> col 5
      const g0 = samplePatch(0, 3)[1];
      const g3 = samplePatch(3, 3)[1];
      const g5 = samplePatch(5, 3)[1];
      t.ok(g0 < g3 && g3 < g5, `ColorChart gray ramp strictly monotonic (${g0} < ${g3} < ${g5})`);
    } finally {
      lr.dispose();
    }
  }

  // ---- 9. Corrupt & empty RAW files rejected by LibRaw ----
  {
    const lr = new LibRaw();
    await lr.waitUntilReady();
    try {
      t.throws(() => lr.open(new Uint8Array(0).buffer), /empty/i, '0-byte buffer rejected by LibRaw');
      t.throws(() => lr.open(new TextEncoder().encode('not a camera raw file').buffer), /.+/, 'corrupt bytes rejected by LibRaw');
    } finally {
      lr.dispose();
    }
  }

  // ---- 10. Pure helpers, format sniffer, presets & clamping ----
  t.eq(rp.RAW_PRESETS.length, 6, '6 studio develop presets defined');
  t.eq(rp.detectRawFormat('IMG_1234.CR3').ext, 'cr3', 'CR3 extension recognized');
  t.eq(rp.detectRawFormat('DSC0001.ARW').recognized, true, 'ARW extension recognized');
  t.eq(rp.detectRawFormat('unknown.bin', new Uint8Array([0x46, 0x55, 0x4a, 0x49, 0, 0, 0, 0, 0, 0, 0, 0])).ext, 'raf', 'Fujifilm RAF magic detected');
  t.eq(rp.detectRawFormat('unknown.bin', new Uint8Array([0x46, 0x4f, 0x56, 0x62, 0, 0, 0, 0, 0, 0, 0, 0])).ext, 'x3f', 'Sigma X3F magic detected');
  t.eq(rp.detectRawFormat('unknown.bin', new Uint8Array([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 0x63, 0x72, 0x78, 0])).ext, 'cr3', 'Canon CR3 ftypcrx magic detected');
  t.eq(rp.computePreviewDims(6000, 4000, 1400).width, 1400, 'preview scales 6000x4000 -> 1400 wide');
  t.eq(rp.computePreviewDims(800, 600, 1400).scaled, false, 'small image stays unscaled');
  t.eq(rp.formatCameraName('Canon', 'Canon EOS R5'), 'Canon EOS R5', 'camera name avoids duplicate make prefix');
  t.eq(rp.formatCameraName('Sony', 'ILCE-7M4'), 'Sony ILCE-7M4', 'camera name joins make + model');
  t.eq(rp.formatShutter(2.0), '2 s', 'long shutter formatted in seconds');
  t.eq(rp.formatFocal(50, 75), '50 mm (75 mm eq.)', '35mm equiv focal shown when crop sensor');
  const clamped = rp.packDevelopParams({ exposure: 99, contrast: -500, sharpen: -20 });
  t.eq(clamped[0], 4, 'exposure clamped to +4 EV');
  t.eq(clamped[3], -100, 'contrast clamped to -100');
  t.eq(clamped[10], 0, 'sharpen clamped to 0');
};
