// Bundles Electron main process (main/index.ts -> dist-main/index.cjs) and preload (main/preload.ts -> dist-main/preload.cjs)
// plus copies self-hosted offline fonts (Literata + Noto Sans) into renderer/public/fonts/.
import { build } from 'esbuild';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const repoRoot = resolve(root, '../..');

// Ensure offline fonts are available in renderer/public/fonts/ for dist-renderer
const srcFonts = join(repoRoot, 'public/vendor/fonts');
const dstFonts = join(root, 'renderer/public/fonts');
if (existsSync(srcFonts)) {
  mkdirSync(dstFonts, { recursive: true });
  for (const f of readdirSync(srcFonts)) {
    if (/^(Literata|NotoSans).*\.(ttf|woff2)$/i.test(f)) {
      copyFileSync(join(srcFonts, f), join(dstFonts, f));
    }
  }
}

if (process.argv.includes('--fonts-only')) {
  process.exit(0);
}

mkdirSync(join(root, 'dist-main'), { recursive: true });

await Promise.all([
  build({
    entryPoints: [join(root, 'main/index.ts')],
    outfile: join(root, 'dist-main/index.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    define: {
      __PB_GDRIVE_CLIENT_ID__: JSON.stringify((process.env.PB_GDRIVE_CLIENT_ID || '').trim()),
      __PB_GDRIVE_CLIENT_SECRET__: JSON.stringify((process.env.PB_GDRIVE_CLIENT_SECRET || '').trim()),
    },
    sourcemap: false,
  }),
  build({
    entryPoints: [join(root, 'main/preload.ts')],
    outfile: join(root, 'dist-main/preload.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    sourcemap: false,
  }),
]);

console.log('Built dist-main/index.cjs and dist-main/preload.cjs');
