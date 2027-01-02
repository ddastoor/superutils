// Bundles Electron main process (main/index.ts -> dist-main/index.cjs) and preload (main/preload.ts -> dist-main/preload.cjs)
// plus copies self-hosted offline fonts (Literata + Noto Sans) into renderer/public/fonts/.
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const repoRoot = resolve(root, '../..');

function resolveGitCommit() {
  const fromEnv = (process.env.GITHUB_SHA || '').trim();
  if (/^[0-9a-f]{7,40}$/i.test(fromEnv)) return fromEnv;
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}
const commitHash = resolveGitCommit();
const commitShort = commitHash.length >= 7 ? commitHash.slice(0, 7) : commitHash;
const buildDate = new Date().toISOString();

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

if (process.argv.includes('--player')) {
  mkdirSync(join(root, 'dist-player-main'), { recursive: true });
  mkdirSync(join(root, 'dist-player-renderer'), { recursive: true });
  const stageSrc = join(root, 'renderer/stage.html');
  if (existsSync(stageSrc)) {
    copyFileSync(stageSrc, join(root, 'dist-player-renderer/stage.html'));
  }
  await Promise.all([
    build({
      entryPoints: [join(root, 'player-main/index.ts')],
      outfile: join(root, 'dist-player-main/index.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      external: ['electron'],
      define: {
        __PB_COMMIT_HASH__: JSON.stringify(commitHash),
        __PB_COMMIT_SHORT__: JSON.stringify(commitShort),
        __PB_BUILD_DATE__: JSON.stringify(buildDate),
      },
      sourcemap: false,
    }),
    build({
      entryPoints: [join(root, 'player-main/preload.ts')],
      outfile: join(root, 'dist-player-main/preload.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      external: ['electron'],
      sourcemap: false,
    }),
  ]);
  console.log('Built dist-player-main/index.cjs, dist-player-main/preload.cjs & dist-player-renderer/stage.html');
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
      __PB_COMMIT_HASH__: JSON.stringify(commitHash),
      __PB_COMMIT_SHORT__: JSON.stringify(commitShort),
      __PB_BUILD_DATE__: JSON.stringify(buildDate),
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
