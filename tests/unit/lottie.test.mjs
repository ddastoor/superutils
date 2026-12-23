// Exhaustive unit tests for Lottie Viewer & Converter (#/lottie, potentials #57):
// Tests JSON + dotLottie v1/v2 ZIP parsing, multi-animation bundles, malformed/empty/non-Lottie error paths,
// metadata inspection, expression detection, 0..1 & 0..255 + solid-layer color extraction & immutable live remapping,
// dotLottie v1 packing round-trip + compression, JSON minification, and all built-in procedural samples.
import { zipSync } from 'fflate';

export default async (t, { load }) => {
  const lt = await load('/src/lib/lottie.ts');
  const te = new TextEncoder();

  // ---- 1. Built-in procedural samples are all spec-valid & inspectable ----
  t.eq(lt.LOTTIE_SAMPLES.length, 3, '3 built-in Lottie samples');
  for (const s of lt.LOTTIE_SAMPLES) {
    const valid = lt.validateLottieObject(s.json);
    t.ok(valid === s.json, `sample ${s.id} passes validateLottieObject`);
    const info = lt.inspectLottie(s.json, s.name);
    t.eq(info.width, 300, `sample ${s.id} width=300`);
    t.eq(info.height, 300, `sample ${s.id} height=300`);
    t.eq(info.fps, 30, `sample ${s.id} fps=30`);
    t.ok(info.totalFrames >= 45, `sample ${s.id} has >= 45 frames (${info.totalFrames})`);
    t.ok(info.colors.length >= 2, `sample ${s.id} exposes >= 2 solid vector colors`);
    t.eq(info.hasExpressions, false, `sample ${s.id} has no expressions`);
  }

  // ---- 2. parseLottieInput on plain Lottie JSON ----
  {
    const sample = lt.LOTTIE_SAMPLES[0];
    const bytes = te.encode(JSON.stringify(sample.json, null, 2));
    const parsed = lt.parseLottieInput(bytes, 'pulse-rings.json');
    t.eq(parsed.format, 'json', 'plain JSON detected as format=json');
    t.eq(parsed.animations.length, 1, 'plain JSON has 1 animation');
    t.eq(parsed.animations[0].id, 'pulse-rings', 'animation id derived from filename');
    t.eq(parsed.animations[0].json.w, 300, 'parsed width preserved');
  }

  // ---- 3. packDotLottie -> parseLottieInput round-trip & compression ----
  {
    const sample = lt.LOTTIE_SAMPLES[1];
    const pretty = te.encode(JSON.stringify(sample.json, null, 2));
    const packed = lt.packDotLottie(sample.json, 'orbit loader!');
    t.ok(lt.isZipMagic(packed), 'packDotLottie writes valid PK ZIP header');
    t.ok(packed.length < pretty.length, `packed .lottie (${packed.length} B) is smaller than pretty JSON (${pretty.length} B)`);

    const parsed = lt.parseLottieInput(packed, 'orbit.lottie');
    t.eq(parsed.format, 'dotlottie', 'packed archive parsed as dotlottie');
    t.eq(parsed.animations.length, 1, 'packed archive contains 1 animation');
    t.eq(parsed.animations[0].id, 'orbit_loader_', 'animation id sanitized cleanly');
    t.eq(parsed.animations[0].json.nm, 'Orbit Loader', 'round-trip animation name preserved');
  }

  // ---- 4. Multi-animation dotLottie v2 (`a/*.json` + manifest ordering) ----
  {
    const a1 = lt.LOTTIE_SAMPLES[0].json;
    const a2 = lt.LOTTIE_SAMPLES[2].json;
    const v2Zip = zipSync({
      'manifest.json': te.encode(JSON.stringify({
        version: '2.0',
        animations: [{ id: 'second' }, { id: 'first' }],
      })),
      'a/first.json': te.encode(JSON.stringify(a1)),
      'a/second.json': te.encode(JSON.stringify(a2)),
    });
    const parsed = lt.parseLottieInput(v2Zip, 'bundle.lottie');
    t.eq(parsed.format, 'dotlottie', 'v2 dotLottie detected');
    t.eq(parsed.animations.length, 2, 'multi-animation bundle extracts both animations');
    t.eq(parsed.animations[0].id, 'second', 'manifest ordering honored first');
    t.eq(parsed.animations[1].id, 'first', 'manifest ordering honored second');
    t.eq(parsed.animations[0].json.nm, 'Bouncing Badge', 'second animation JSON intact');
  }

  // ---- 5. dotLottie fallback directory scan when manifest.json is missing ----
  {
    const noManifestZip = zipSync({
      'animations/solo.json': te.encode(JSON.stringify(lt.LOTTIE_SAMPLES[0].json)),
    });
    const parsed = lt.parseLottieInput(noManifestZip, 'nomanifest.lottie');
    t.eq(parsed.animations.length, 1, 'directory fallback finds animations/solo.json');
    t.eq(parsed.animations[0].id, 'solo', 'fallback id extracted');
  }

  // ---- 6. Color extraction & immutable live remapping (0..1, 0..255, solid-layer `sc`) ----
  {
    const custom = {
      v: '5.7.4', fr: 30, ip: 0, op: 30, w: 200, h: 200, nm: 'ColorsTest', assets: [{ id: 'a0' }],
      layers: [
        { ty: 1, nm: 'BG', sc: '#112233', ip: 0, op: 30, st: 0, ks: { o: { a: 0, k: 100, x: 'value;' } } },
        {
          ty: 4, nm: 'Shapes', ip: 0, op: 30, st: 0,
          shapes: [
            { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] } },       // #ff0000 in 0..1 space
            { ty: 'st', c: { a: 0, k: [0, 255, 0, 1] } },     // #00ff00 in legacy 0..255 space
            { ty: 'fl', c: { a: 1, k: [{ t: 0, s: [0, 0, 1, 1] }] } }, // animated color ignored
          ],
        },
      ],
    };
    const info = lt.inspectLottie(custom);
    t.eq(info.layerCount, 2, 'counts 2 layers');
    t.eq(info.layerBreakdown.Solid, 1, 'counts 1 Solid layer');
    t.eq(info.layerBreakdown.Shape, 1, 'counts 1 Shape layer');
    t.eq(info.assetCount, 1, 'counts 1 asset');
    t.eq(info.hasExpressions, true, 'detects expression string `x`');
    const hexes = info.colors.map((c) => c.hex).sort();
    t.eq(hexes.join(','), '#00ff00,#112233,#ff0000', 'extracts solid-layer + 0..1 + 0..255 static colors and skips animated colors');

    const remapped = lt.remapLottieColors(custom, {
      '#112233': '#abcdef',
      '#ff0000': '#0000ff',
      '#00ff00': '#ffffff',
    });
    // Original object must remain untouched
    t.eq(custom.layers[0].sc, '#112233', 'remapLottieColors does not mutate original solid layer');
    t.eq(custom.layers[1].shapes[0].c.k[0], 1, 'remapLottieColors does not mutate original shape fill');
    // Remapped object carries new colors in original scale (0..1 vs 0..255)
    t.eq(remapped.layers[0].sc, '#abcdef', 'solid layer color remapped');
    t.eq(remapped.layers[1].shapes[0].c.k[0], 0, '0..1 red zeroed');
    t.eq(remapped.layers[1].shapes[0].c.k[2], 1, '0..1 blue set to 1');
    t.eq(remapped.layers[1].shapes[1].c.k[0], 255, '0..255 color preserved 0..255 scale');
    t.eq(remapped.layers[1].shapes[1].c.k[1], 255, '0..255 green=255');
    t.eq(remapped.layers[1].shapes[1].c.k[2], 255, '0..255 blue=255');
    t.eq(lt.extractLottieColors(remapped).map((c) => c.hex).sort().join(','), '#0000ff,#abcdef,#ffffff', 're-extracted colors match remapped palette');
  }

  // ---- 7. Minifier strips whitespace cleanly ----
  {
    const raw = lt.LOTTIE_SAMPLES[0].json;
    const min = lt.minifyLottieJson(raw);
    t.ok(!new TextDecoder().decode(min).includes('\n'), 'minified JSON has no newlines');
    t.eq(JSON.parse(new TextDecoder().decode(min)).nm, 'Pulse Rings', 'minified JSON round-trips');
  }

  // ---- 8. Exhaustive error-path edge cases ----
  t.throws(() => lt.parseLottieInput(new Uint8Array(0), 'empty.json'), /empty/i, '0-byte file throws');
  t.throws(() => lt.parseLottieInput(te.encode('not json'), 'bad.json'), /parse/i, 'corrupt JSON throws');
  t.throws(() => lt.parseLottieInput(te.encode('{"hello":1}'), 'not-lottie.json'), /missing required Lottie/i, 'non-Lottie JSON throws');
  t.throws(() => lt.parseLottieInput(te.encode('[]'), 'arr.json'), /not a valid Lottie/i, 'JSON array throws');
  t.throws(() => lt.validateLottieObject({ layers: [], fr: 0, ip: 0, op: 10, w: 100, h: 100 }), /invalid dimensions or frame rate/i, 'zero fps rejected');
  t.throws(() => lt.validateLottieObject({ layers: [], fr: 30, ip: 0, op: 10, w: 0, h: 100 }), /invalid dimensions or frame rate/i, 'zero width rejected');
  t.throws(() => lt.parseLottieInput(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 1, 2]), 'corrupt.lottie'), /ZIP/i, 'corrupt .lottie ZIP throws');
  const emptyZip = zipSync({ 'readme.txt': te.encode('hello') });
  t.throws(() => lt.parseLottieInput(emptyZip, 'no-anims.lottie'), /No valid Lottie/i, '.lottie without animation JSON throws');
  t.eq(lt.hexToNormalizedRgb('invalid'), null, 'invalid hex returns null');
};
