// Renders desktop/program-builder/build/icon.svg into crisp PNG (512x512) + multi-size Windows ICO (16/32/48/64/256)
// using headless Chromium (via Playwright) so Windows NSIS and Linux AppImage/deb get a sharp Aged Oak & Gold icon.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const buildDir = resolve(import.meta.dirname, '../build');
const svg = readFileSync(join(buildDir, 'icon.svg'), 'utf8');

function packIco(pngs) {
  const count = pngs.length;
  const headerSize = 6 + count * 16;
  const totalBytes = headerSize + pngs.reduce((s, p) => s + p.buf.length, 0);
  const out = Buffer.alloc(totalBytes);
  out.writeUInt16LE(0, 0); // reserved
  out.writeUInt16LE(1, 2); // ICO type
  out.writeUInt16LE(count, 4);
  let offset = headerSize;
  for (let i = 0; i < count; i++) {
    const { size, buf } = pngs[i];
    const p = 6 + i * 16;
    out.writeUInt8(size >= 256 ? 0 : size, p);
    out.writeUInt8(size >= 256 ? 0 : size, p + 1);
    out.writeUInt8(0, p + 2);
    out.writeUInt8(0, p + 3);
    out.writeUInt16LE(1, p + 4);
    out.writeUInt16LE(32, p + 6);
    out.writeUInt32LE(buf.length, p + 8);
    out.writeUInt32LE(offset, p + 12);
    buf.copy(out, offset);
    offset += buf.length;
  }
  return out;
}

const browser = await chromium.launch({ headless: true });
try {
  const sizes = [512, 256, 64, 48, 32, 16];
  const pngs = [];
  for (const size of sizes) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden"><div style="width:${size}px;height:${size}px">${svg.replace('width="512" height="512"', `width="${size}" height="${size}"`)}</div></body></html>`);
    const buf = await page.screenshot({ type: 'png', omitBackground: true });
    if (size === 512) writeFileSync(join(buildDir, 'icon.png'), buf);
    else pngs.push({ size, buf });
    await page.close();
  }
  writeFileSync(join(buildDir, 'icon.ico'), packIco(pngs));
  console.log('Generated build/icon.png (512x512) and build/icon.ico (16/32/48/64/256)');
} finally {
  await browser.close();
}
