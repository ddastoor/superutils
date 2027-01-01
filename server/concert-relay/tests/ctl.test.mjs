// Exhaustive sandboxed E2E test suite for pack-release.mjs + concert-relay-ctl:
//   1. Legacy /repo migration -> atomic /current symlink + old repo cleanup
//   2. Idempotent no-op when already on latest commit (zero restarts)
//   3. Active-concert safety guard (live WebSocket guest -> exit 75 DEFERRED, server untouched)
//   4. timer-tick defers silently during live show (exit 0) & auto-applies once idle
//   5. Corrupt SHA-256 tarball rejection (symlink untouched)
//   6. Broken release automatic rollback to previous healthy release
//   7. Manual rollback, status/health/doctor checks & 3-release pruning
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RELAY_DIR = resolve(__dirname, '..');
const CTL_SCRIPT = join(RELAY_DIR, 'scripts', 'concert-relay-ctl');
const PACK_SCRIPT = join(RELAY_DIR, 'scripts', 'pack-release.mjs');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

function getFreePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      const p = typeof a === 'object' && a ? a.port : 0;
      s.close(() => res(p));
    });
  });
}

function runCtl(env, args) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn('bash', [CTL_SCRIPT, ...args], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      rejectRun(new Error(`concert-relay-ctl ${args.join(' ')} timed out.\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    }, 30_000);
    child.on('error', (err) => { clearTimeout(timer); rejectRun(err); });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolveRun({ status, stdout, stderr });
    });
  });
}

const workRoot = mkdtempSync(join(tmpdir(), 'concert-relay-ctl-test-'));
const ctlRoot = join(workRoot, 'opt-relay');
const dataDir = join(workRoot, 'var-lib');
const systemdDir = join(workRoot, 'systemd');
const binDir = join(workRoot, 'bin');
const feedRoot = join(workRoot, 'feed');
const pidFile = join(workRoot, 'relay.pid');
const envFile = join(ctlRoot, 'env');
const fakeSystemctl = join(workRoot, 'fake-systemctl.sh');
const secret = randomBytes(32).toString('hex');

mkdirSync(ctlRoot, { recursive: true });
mkdirSync(dataDir, { recursive: true });
mkdirSync(systemdDir, { recursive: true });
mkdirSync(binDir, { recursive: true });
mkdirSync(feedRoot, { recursive: true });

// Create a mock legacy /opt/concert-relay/repo/.git clone to verify migration cleanup!
mkdirSync(join(ctlRoot, 'repo', '.git'), { recursive: true });
writeFileSync(join(ctlRoot, 'repo', 'README.txt'), 'legacy clone placeholder\n');

const relayPort = await getFreePort();
writeFileSync(
  envFile,
  `PORT=${relayPort}\nHOST=127.0.0.1\nRELAY_DATA_DIR=${dataDir}\nRELAY_ADMIN_SECRET=${secret}\n`,
);

// Build a real process-managing systemctl shim for the sandboxed concert-relay.service
writeFileSync(
  fakeSystemctl,
  `#!/usr/bin/env bash
set -euo pipefail
PIDFILE="${pidFile}"
CURRENT="${ctlRoot}/current"
ENVFILE="${envFile}"
NODE_BIN="${process.execPath}"

stop_proc() {
  if [[ -f "$PIDFILE" ]]; then
    local p
    p=$(cat "$PIDFILE" 2>/dev/null || true)
    if [[ -n "$p" ]] && kill -0 "$p" 2>/dev/null; then
      kill -TERM "$p" 2>/dev/null || true
      for _ in $(seq 1 20); do
        kill -0 "$p" 2>/dev/null || break
        sleep 0.1
      done
      kill -KILL "$p" 2>/dev/null || true
    fi
    rm -f "$PIDFILE"
  fi
}

start_proc() {
  stop_proc
  if [[ ! -f "$CURRENT/dist/index.js" ]]; then
    exit 1
  fi
  set -a
  source "$ENVFILE"
  set +a
  nohup "$NODE_BIN" "$CURRENT/dist/index.js" >/dev/null 2>&1 </dev/null 9>&- &
  echo $! > "$PIDFILE"
}

case "\${1:-}" in
  daemon-reload|enable) exit 0 ;;
  restart|start)
    if [[ "\${2:-}" == "concert-relay.service" || "\${2:-}" == "concert-relay" ]]; then
      start_proc
    fi
    exit 0
    ;;
  stop)
    if [[ "\${2:-}" == "concert-relay.service" || "\${2:-}" == "concert-relay" ]]; then
      stop_proc
    fi
    exit 0
    ;;
  is-active)
    shift
    [[ "\${1:-}" == "--quiet" ]] && shift
    svc="\${1:-}"
    if [[ "$svc" == "concert-relay.service" || "$svc" == "concert-relay" ]]; then
      if [[ -f "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE" 2>/dev/null || echo 0)" 2>/dev/null; then
        echo "active"
        exit 0
      fi
      echo "inactive"
      exit 3
    fi
    echo "active"
    exit 0
    ;;
  *) exit 0 ;;
esac
`,
);
chmodSync(fakeSystemctl, 0o755);

// Serve whatever files are placed in `activeFeedDir` over local HTTP (simulating GitHub Releases)
let activeFeedDir = feedRoot;
const feedServer = http.createServer((req, res) => {
  const name = (req.url || '/').replace(/^\/+/, '').split('?')[0];
  if (!name || name.includes('..') || name.includes('/')) {
    res.writeHead(404).end('not found');
    return;
  }
  const fp = join(activeFeedDir, name);
  if (!existsSync(fp)) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': name.endsWith('.json') ? 'application/json' : 'application/octet-stream' });
  res.end(readFileSync(fp));
});

await new Promise((res) => feedServer.listen(0, '127.0.0.1', res));
const feedPort = feedServer.address().port;
const feedBaseUrl = `http://127.0.0.1:${feedPort}`;

const ctlEnv = {
  CTL_TEST_MODE: '1',
  CTL_ROOT: ctlRoot,
  CTL_ENV_FILE: envFile,
  CTL_RELEASE_BASE_URL: feedBaseUrl,
  CTL_SYSTEMD_DIR: systemdDir,
  CTL_BIN_PATH: join(binDir, 'concert-relay-ctl'),
  CTL_SYSTEMCTL_BIN: fakeSystemctl,
  CTL_NODE_BIN: process.execPath,
};

function packFixture(subDir, version, commit) {
  const dir = join(workRoot, 'packs', subDir);
  execFileSync(process.execPath, [PACK_SCRIPT, '--out-dir', dir, '--version', version, '--commit', commit, '--skip-smoke'], {
    cwd: RELAY_DIR,
    stdio: 'pipe',
  });
  return dir;
}

const COMMIT_A = '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const COMMIT_B = '2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const COMMIT_C = '3333333ccccccccccccccccccccccccccccccccc';
const COMMIT_D = '4444444ddddddddddddddddddddddddddddddddd';
const COMMIT_BAD = '9999999eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

let liveWs = null;
try {
  console.log(`Testing concert-relay-ctl in isolated sandbox (${workRoot})`);

  // Pre-pack genuine tarballs
  const packA = packFixture('a', '2.1.0', COMMIT_A);
  const packB = packFixture('b', '2.1.1', COMMIT_B);

  await test('1. Legacy /repo migration installs tarball atomically, verifies health, syncs systemd & deletes old /repo', async () => {
    activeFeedDir = packA;
    const r = await runCtl(ctlEnv, ['update']);
    assert.equal(r.status, 0, `update failed:\n${r.stdout}\n${r.stderr}`);
    assert.ok(existsSync(join(ctlRoot, 'current', 'dist', 'index.js')));
    assert.ok(existsSync(join(systemdDir, 'concert-relay.service')));
    assert.ok(existsSync(join(systemdDir, 'concert-relay-autoupdate.timer')));
    assert.ok(existsSync(join(binDir, 'concert-relay-ctl')));
    assert.ok(!existsSync(join(ctlRoot, 'repo')), 'Legacy 121 MB /repo directory must be cleaned up after migration');

    const ah = await fetch(`http://127.0.0.1:${relayPort}/api/admin/health`, {
      headers: { Authorization: `Bearer ${secret}` },
    }).then((x) => x.json());
    assert.equal(ah.ok, true);
    assert.equal(ah.version, '2.1.0');
    assert.equal(ah.commit, COMMIT_A);
    assert.equal(ah.protocolVersion, 2);
  });

  await test('2. Idempotent re-run on same commit exits 0 without restarting live process', async () => {
    const pidBefore = readFileSync(pidFile, 'utf8').trim();
    const r = await runCtl(ctlEnv, ['update']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Already up to date/);
    const pidAfter = readFileSync(pidFile, 'utf8').trim();
    assert.equal(pidAfter, pidBefore, 'Idempotent update must not restart running service');
  });

  await test('3. Active-concert safety guard exits 75 (DEFERRED) while guest is connected & leaves live server untouched', async () => {
    // Reserve a concert room & connect a real audience WebSocket client
    const resRoom = await fetch(`http://127.0.0.1:${relayPort}/api/admin/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'show_guardtest01',
        title: 'Live Guard Concert',
        guestCode: '4321',
        operatorPin: '123456',
        maxAudience: 20,
      }),
    });
    assert.equal(resRoom.status, 200);
    const verifyRes = await fetch(`http://127.0.0.1:${relayPort}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'show_guardtest01', code: '4321', clientId: 'testclient_guard01' }),
    });
    assert.equal(verifyRes.status, 200);
    const { sessionToken } = await verifyRes.json();
    assert.ok(sessionToken, 'guest auth must return sessionToken');
    liveWs = new WebSocket(`ws://127.0.0.1:${relayPort}/ws`, {
      headers: { Origin: `http://127.0.0.1:${relayPort}` },
    });
    await new Promise((resolveOpen, rejectOpen) => {
      liveWs.once('open', resolveOpen);
      liveWs.once('error', rejectOpen);
    });
    const authedPromise = new Promise((resAuthed, rejAuthed) => {
      const t = setTimeout(() => rejAuthed(new Error('Timed out waiting for guest authed')), 3000);
      liveWs.once('message', (raw) => { clearTimeout(t); resAuthed(JSON.parse(raw.toString('utf8'))); });
    });
    liveWs.send(JSON.stringify({ type: 'auth', roomId: 'show_guardtest01', role: 'guest', sessionToken, clientId: 'testclient_guard01' }));
    assert.equal((await authedPromise).type, 'authed');

    // Switch GitHub feed to v2.1.1 (COMMIT_B)
    activeFeedDir = packB;
    const pidBefore = readFileSync(pidFile, 'utf8').trim();
    const r = await runCtl(ctlEnv, ['update']);
    assert.equal(r.status, 75, `Expected exit 75 DEFERRED during live concert, got ${r.status}:\n${r.stdout}\n${r.stderr}`);
    assert.match(r.stderr, /DEFERRED: Concert currently active/);
    assert.equal(readFileSync(pidFile, 'utf8').trim(), pidBefore, 'Live process PID must not change during active concert');
    assert.equal(liveWs.readyState, WebSocket.OPEN, 'Audience WebSocket must remain connected');

    // timer-tick during live concert exits 0 silently (so systemd timer stays green!)
    const tickActive = await runCtl(ctlEnv, ['timer-tick']);
    assert.equal(tickActive.status, 0, tickActive.stderr);
    assert.equal(readFileSync(pidFile, 'utf8').trim(), pidBefore);
  });

  await test('4. Once active concert disconnects, timer-tick automatically catches up to v2.1.1 (COMMIT_B)', async () => {
    liveWs.close();
    liveWs = null;
    await new Promise((r) => setTimeout(r, 250));

    const tickIdle = await runCtl(ctlEnv, ['timer-tick']);
    assert.equal(tickIdle.status, 0, `timer-tick failed:\n${tickIdle.stdout}\n${tickIdle.stderr}`);

    const ah = await fetch(`http://127.0.0.1:${relayPort}/api/admin/health`, {
      headers: { Authorization: `Bearer ${secret}` },
    }).then((x) => x.json());
    assert.equal(ah.version, '2.1.1');
    assert.equal(ah.commit, COMMIT_B);
  });

  await test('5. Corrupt SHA-256 tarball is rejected BEFORE touching live symlink', async () => {
    const badShaDir = join(workRoot, 'packs', 'corrupt');
    mkdirSync(badShaDir, { recursive: true });
    // Copy packA manifest/sums but tamper with tarball bytes and point to a new commit
    const manifest = JSON.parse(readFileSync(join(packA, 'relay-latest.json'), 'utf8'));
    manifest.commit = '5555555fffffffffffffffffffffffffffffffff';
    manifest.shortCommit = '5555555';
    writeFileSync(join(badShaDir, 'relay-latest.json'), JSON.stringify(manifest, null, 2));
    writeFileSync(join(badShaDir, 'SHA256SUMS.txt'), readFileSync(join(packA, 'SHA256SUMS.txt')));
    const origTar = readFileSync(join(packA, 'concert-relay-linux.tar.gz'));
    const tampered = Buffer.concat([origTar, Buffer.from('TAMPERED')]);
    writeFileSync(join(badShaDir, 'concert-relay-linux.tar.gz'), tampered);

    activeFeedDir = badShaDir;
    const linkBefore = readlinkSync(join(ctlRoot, 'current'));
    const r = await runCtl(ctlEnv, ['update']);
    assert.notEqual(r.status, 0, 'Tampered tarball must fail');
    assert.match(r.stderr, /SHA-256 checksum verification FAILED/);
    assert.equal(readlinkSync(join(ctlRoot, 'current')), linkBefore, 'Active symlink must remain untouched');
  });

  await test('6. Broken release triggers automatic rollback & restores healthy COMMIT_B', async () => {
    // Construct a properly signed tarball whose dist/index.js crashes on startup
    const brokenStage = join(workRoot, 'broken-stage');
    const brokenFeed = join(workRoot, 'packs', 'broken');
    mkdirSync(join(brokenStage, 'dist'), { recursive: true });
    mkdirSync(join(brokenStage, 'node_modules', 'ws'), { recursive: true });
    mkdirSync(brokenFeed, { recursive: true });
    writeFileSync(join(brokenStage, 'dist', 'index.js'), 'process.exit(42);\n');
    writeFileSync(join(brokenStage, 'node_modules', 'ws', 'package.json'), '{"name":"ws"}\n');
    const badMeta = {
      version: '2.1.2',
      protocolVersion: 2,
      commit: COMMIT_BAD,
      shortCommit: COMMIT_BAD.slice(0, 7),
      builtAt: new Date().toISOString(),
      nodeMinMajor: 22,
    };
    writeFileSync(join(brokenStage, 'release.json'), JSON.stringify(badMeta, null, 2));
    const tarPath = join(brokenFeed, 'concert-relay-linux.tar.gz');
    execFileSync('tar', ['-czf', tarPath, '-C', brokenStage, '.']);
    const sha = createHash('sha256').update(readFileSync(tarPath)).digest('hex');
    writeFileSync(join(brokenFeed, 'SHA256SUMS.txt'), `${sha}  concert-relay-linux.tar.gz\n`);
    writeFileSync(join(brokenFeed, 'relay-latest.json'), JSON.stringify({ ...badMeta, asset: 'concert-relay-linux.tar.gz', sha256: sha, sizeBytes: 100 }, null, 2));

    activeFeedDir = brokenFeed;
    const r = await runCtl(ctlEnv, ['update']);
    assert.notEqual(r.status, 0, 'Broken release must exit non-zero');
    assert.match(r.stderr, /Auto-rollback succeeded/);

    const ah = await fetch(`http://127.0.0.1:${relayPort}/api/admin/health`, {
      headers: { Authorization: `Bearer ${secret}` },
    }).then((x) => x.json());
    assert.equal(ah.ok, true);
    assert.equal(ah.commit, COMMIT_B, 'Server must automatically roll back to healthy COMMIT_B');
  });

  await test('7. Manual rollback switches back to COMMIT_A cleanly; status & health report accurately', async () => {
    activeFeedDir = packB;
    const rb = await runCtl(ctlEnv, ['rollback']);
    assert.equal(rb.status, 0, `rollback failed:\n${rb.stdout}\n${rb.stderr}`);
    assert.match(rb.stdout, /Rollback complete/);

    const ah = await fetch(`http://127.0.0.1:${relayPort}/api/admin/health`, {
      headers: { Authorization: `Bearer ${secret}` },
    }).then((x) => x.json());
    assert.equal(ah.commit, COMMIT_A);

    const st = await runCtl(ctlEnv, ['status']);
    assert.equal(st.status, 0, st.stderr);
    assert.match(st.stdout, /v2\.1\.0/);
    assert.match(st.stdout, /UPDATE AVAILABLE/);

    const hl = await runCtl(ctlEnv, ['health']);
    assert.equal(hl.status, 0, hl.stderr);
    assert.equal(JSON.parse(hl.stdout).commit, COMMIT_A);
  });

  await test('8. Release pruning keeps at most 3 releases while always preserving active release', async () => {
    const packC = packFixture('c', '2.1.2', COMMIT_C);
    const packD = packFixture('d', '2.1.3', COMMIT_D);
    await new Promise((r) => setTimeout(r, 1100)); // distinct timestamp suffix
    activeFeedDir = packC;
    assert.equal((await runCtl(ctlEnv, ['update'])).status, 0);
    await new Promise((r) => setTimeout(r, 1100));
    activeFeedDir = packD;
    assert.equal((await runCtl(ctlEnv, ['update'])).status, 0);

    const dirs = readdirSync(join(ctlRoot, 'releases'));
    assert.ok(dirs.length <= 3, `Expected <= 3 retained releases, found ${dirs.length}: ${dirs.join(', ')}`);
    const ah = await fetch(`http://127.0.0.1:${relayPort}/api/admin/health`, {
      headers: { Authorization: `Bearer ${secret}` },
    }).then((x) => x.json());
    assert.equal(ah.commit, COMMIT_D);
  });

  await test('9. rotate-secret atomically rotates RELAY_ADMIN_SECRET, revokes old secret (401) & passes live health with new secret', async () => {
    const rot = await runCtl(ctlEnv, ['rotate-secret']);
    assert.equal(rot.status, 0, `rotate-secret failed:\n${rot.stdout}\n${rot.stderr}`);
    assert.match(rot.stdout, /Rotated RELAY_ADMIN_SECRET cleanly/);

    const envAfter = readFileSync(envFile, 'utf8');
    const m = envAfter.match(/^RELAY_ADMIN_SECRET=([a-f0-9]{64})$/m);
    assert.ok(m, 'env file must contain new 64-char hex RELAY_ADMIN_SECRET');
    const newSecret = m[1];
    assert.notEqual(newSecret, secret, 'New rotated secret must differ from original secret');

    const oldAuth = await fetch(`http://127.0.0.1:${relayPort}/api/admin/health`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    assert.equal(oldAuth.status, 401, 'Old secret must be rejected with HTTP 401 after rotation');

    const newAuth = await fetch(`http://127.0.0.1:${relayPort}/api/admin/health`, {
      headers: { Authorization: `Bearer ${newSecret}` },
    });
    assert.equal(newAuth.status, 200, 'New rotated secret must authenticate cleanly');
    assert.equal((await newAuth.json()).ok, true);
  });

  console.log(`\nALL ${passed}/${passed} CONCERT-RELAY-CTL SANDBOX TESTS PASSED ✓`);
} finally {
  if (liveWs && liveWs.readyState === WebSocket.OPEN) {
    try { liveWs.close(); } catch { /* ignore */ }
  }
  try { spawnSync(fakeSystemctl, ['stop', 'concert-relay.service']); } catch { /* ignore */ }
  feedServer.close();
  rmSync(workRoot, { recursive: true, force: true });
}
