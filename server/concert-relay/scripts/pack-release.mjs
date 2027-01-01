#!/usr/bin/env node
// Deterministic, production-only release packager + isolated smoke tester for Concert Relay Server.
// Produces:
//   - concert-relay-linux.tar.gz (~200 KB: dist/, production ws node_modules/, release.json, bin/, systemd/)
//   - relay-latest.json (machine-readable manifest with version, protocolVersion, commit, sha256)
//   - SHA256SUMS.txt (standard sha256sum file verified on VM before symlink swap)
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RELAY_DIR = resolve(__dirname, '..');

function parseArgs(argv) {
  const out = {
    outDir: join(RELAY_DIR, 'release-dist'),
    commit: '',
    version: '',
    skipSmoke: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out-dir' && argv[i + 1]) out.outDir = resolve(argv[++i]);
    else if (a === '--commit' && argv[i + 1]) out.commit = argv[++i].trim();
    else if (a === '--version' && argv[i + 1]) out.version = argv[++i].trim();
    else if (a === '--skip-smoke') out.skipSmoke = true;
  }
  return out;
}

function resolveCommit(explicit) {
  if (explicit) return explicit;
  if (process.env.GITHUB_SHA && /^[a-f0-9]{7,40}$/i.test(process.env.GITHUB_SHA.trim())) {
    return process.env.GITHUB_SHA.trim();
  }
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: RELAY_DIR, encoding: 'utf8' }).trim();
  } catch {
    return 'local';
  }
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
  });
}

async function runIsolatedSmokeTest(tarballPath, expectedRelease) {
  const smokeRoot = mkdtempSync(join(tmpdir(), 'concert-relay-smoke-'));
  const appDir = join(smokeRoot, 'app');
  const dataDir = join(smokeRoot, 'data');
  mkdirSync(appDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });

  let child = null;
  try {
    execFileSync('tar', ['-xzf', tarballPath, '-C', appDir], { stdio: 'inherit' });

    // Confirm production-only dependencies (ws present, typescript devDependency absent)
    assert.ok(existsSync(join(appDir, 'node_modules', 'ws', 'package.json')), 'ws production dep missing in tarball');
    assert.ok(!existsSync(join(appDir, 'node_modules', 'typescript')), 'typescript devDependency leaked into tarball');
    assert.ok(existsSync(join(appDir, 'bin', 'concert-relay-ctl')), 'bin/concert-relay-ctl missing in tarball');
    assert.ok(existsSync(join(appDir, 'systemd', 'concert-relay.service')), 'systemd/concert-relay.service missing in tarball');
    assert.ok(existsSync(join(appDir, 'systemd', 'concert-relay-autoupdate.timer')), 'systemd/concert-relay-autoupdate.timer missing in tarball');

    // Syntax check entrypoint
    execFileSync(process.execPath, ['--check', join(appDir, 'dist', 'index.js')], { stdio: 'inherit' });

    const port = await getFreePort();
    const secret = randomBytes(32).toString('hex');
    let stderr = '';
    child = spawn(process.execPath, [join(appDir, 'dist', 'index.js')], {
      cwd: appDir,
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(port),
        RELAY_DATA_DIR: dataDir,
        RELAY_ADMIN_SECRET: secret,
        NODE_OPTIONS: '--max-old-space-size=256',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });

    const baseUrl = `http://127.0.0.1:${port}`;
    let ok = false;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 150));
      try {
        const hz = await fetch(`${baseUrl}/healthz`);
        if (hz.status === 200) {
          const j = await hz.json();
          assert.deepEqual(j, { ok: true }, '/healthz must return strictly {ok:true}');
          ok = true;
          break;
        }
      } catch { /* retry until listening */ }
    }
    assert.ok(ok, `Packed relay server failed to start in smoke test. stderr:\n${stderr}`);

    const ah = await fetch(`${baseUrl}/api/admin/health`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    assert.equal(ah.status, 200, 'Authenticated /api/admin/health failed in smoke test');
    const health = await ah.json();
    assert.equal(health.ok, true);
    assert.equal(health.version, expectedRelease.version);
    assert.equal(health.commit, expectedRelease.commit);
    assert.equal(health.shortCommit, expectedRelease.shortCommit);
    assert.equal(health.protocolVersion, expectedRelease.protocolVersion);

    const exitCode = await new Promise((resolveExit) => {
      child.once('exit', (code) => resolveExit(code));
      child.kill('SIGTERM');
    });
    assert.equal(exitCode, 0, `Expected clean SIGTERM exit 0, got ${exitCode}`);
    child = null;
    console.log(`  ✓ Isolated tarball smoke test passed (v${health.version} @ ${health.shortCommit}, protocol v${health.protocolVersion})`);
  } finally {
    if (child && !child.killed) {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }
    rmSync(smokeRoot, { recursive: true, force: true });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const pkg = JSON.parse(readFileSync(join(RELAY_DIR, 'package.json'), 'utf8'));
  const distIndex = join(RELAY_DIR, 'dist', 'index.js');
  if (!existsSync(distIndex)) {
    throw new Error('dist/index.js not found — run `npm run build` first.');
  }
  const ctlSrc = join(RELAY_DIR, 'scripts', 'concert-relay-ctl');
  const systemdSrc = join(RELAY_DIR, 'systemd');
  if (!existsSync(ctlSrc)) throw new Error(`Missing ${ctlSrc}`);
  if (!existsSync(join(systemdSrc, 'concert-relay.service'))) throw new Error(`Missing ${systemdSrc}/concert-relay.service`);

  const version = args.version || pkg.version;
  const commit = resolveCommit(args.commit);
  const shortCommit = commit === 'local' ? 'local' : commit.slice(0, 7);
  const builtAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const releaseMeta = {
    version,
    protocolVersion: 2,
    commit,
    shortCommit,
    builtAt,
    nodeMinMajor: 22,
  };

  const stageRoot = mkdtempSync(join(tmpdir(), 'concert-relay-stage-'));
  try {
    cpSync(join(RELAY_DIR, 'dist'), join(stageRoot, 'dist'), { recursive: true });
    copyFileSync(join(RELAY_DIR, 'package.json'), join(stageRoot, 'package.json'));
    copyFileSync(join(RELAY_DIR, 'package-lock.json'), join(stageRoot, 'package-lock.json'));
    writeFileSync(join(stageRoot, 'release.json'), JSON.stringify(releaseMeta, null, 2) + '\n');

    mkdirSync(join(stageRoot, 'bin'), { recursive: true });
    copyFileSync(ctlSrc, join(stageRoot, 'bin', 'concert-relay-ctl'));
    chmodSync(join(stageRoot, 'bin', 'concert-relay-ctl'), 0o755);

    cpSync(systemdSrc, join(stageRoot, 'systemd'), { recursive: true });

    // Install production-only dependencies (literally ws) cleanly from lockfile
    execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts'], {
      cwd: stageRoot,
      stdio: 'inherit',
    });

    mkdirSync(args.outDir, { recursive: true });
    const assetName = 'concert-relay-linux.tar.gz';
    const tarballPath = join(args.outDir, assetName);
    rmSync(tarballPath, { force: true });

    execFileSync('tar', ['-czf', tarballPath, '-C', stageRoot, '.'], { stdio: 'inherit' });

    const tarBytes = readFileSync(tarballPath);
    const sha256 = createHash('sha256').update(tarBytes).digest('hex');
    const sizeBytes = statSync(tarballPath).size;

    const latestManifest = {
      ...releaseMeta,
      asset: assetName,
      sha256,
      sizeBytes,
    };

    writeFileSync(join(args.outDir, 'SHA256SUMS.txt'), `${sha256}  ${assetName}\n`);
    writeFileSync(join(args.outDir, 'relay-latest.json'), JSON.stringify(latestManifest, null, 2) + '\n');

    console.log(`Packed ${assetName}: ${(sizeBytes / 1024).toFixed(1)} KB (sha256=${sha256.slice(0, 12)}…)`);

    if (!args.skipSmoke) {
      await runIsolatedSmokeTest(tarballPath, releaseMeta);
    }
  } finally {
    rmSync(stageRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('pack-release failed:', err);
  process.exit(1);
});
