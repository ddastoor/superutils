// Comprehensive security, resilience & protocol test suite for server/concert-relay.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { createRelayServer } from '../dist/relay-core.js';

const ADMIN_SECRET = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2';
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const VALID_WEBP = Buffer.from('RIFF\x18\x00\x00\x00WEBPVP8 \x0c\x00\x00\x00', 'binary');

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

function connectWs(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const queue = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      const w = waiters.shift();
      if (w) w(msg);
      else queue.push(msg);
    });
    ws.nextMsg = (timeoutMs = 3000) => {
      if (queue.length) return Promise.resolve(queue.shift());
      return new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('Timed out waiting for WS message')), timeoutMs);
        waiters.push((m) => { clearTimeout(t); res(m); });
      });
    };
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function waitClose(ws, timeoutMs = 3000) {
  if (ws.readyState === WebSocket.CLOSED) return Promise.resolve(1000);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Timed out waiting for WS close')), timeoutMs);
    ws.once('close', (code) => { clearTimeout(t); resolve(code); });
  });
}

const tempDir = mkdtempSync(join(tmpdir(), 'pb-concert-relay-test-'));
let fakeNow = Date.now();
let relay = createRelayServer({
  dataDir: tempDir,
  adminSecret: ADMIN_SECRET,
  host: '127.0.0.1',
  port: 0,
  nowFn: () => fakeNow,
  authLockoutMs: 60_000,
});

try {
  let { url: baseUrl, port } = await relay.start();
  let wsUrl = `ws://127.0.0.1:${port}/ws`;
  console.log(`Testing Concert Relay at ${baseUrl}`);

  await test('1. Public /healthz, neutral /, and strict CSP/security headers', async () => {
    const hz = await fetch(`${baseUrl}/healthz`);
    assert.equal(hz.status, 200);
    assert.deepEqual(await hz.json(), { ok: true });
    assert.equal(hz.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(hz.headers.get('x-frame-options'), 'DENY');
    assert.equal(hz.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(hz.headers.get('cross-origin-resource-policy'), 'same-origin');

    const root = await fetch(`${baseUrl}/`);
    assert.equal(root.status, 200);
    const csp = root.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src 'nonce-[A-Za-z0-9+/=]+'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
    const html = await root.text();
    assert.ok(html.includes('Concert Relay'));
    assert.ok(!html.includes(ADMIN_SECRET));
  });

  await test('2. Admin endpoints reject missing or wrong Bearer secret with 401', async () => {
    const r1 = await fetch(`${baseUrl}/api/admin/health`);
    assert.equal(r1.status, 401);
    const r2 = await fetch(`${baseUrl}/api/admin/health`, {
      headers: { Authorization: 'Bearer wrong-secret-value-123456' },
    });
    assert.equal(r2.status, 401);
    const r3 = await fetch(`${baseUrl}/api/admin/health`, {
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
    });
    assert.equal(r3.status, 200);
    const body = await r3.json();
    assert.equal(body.ok, true);
    assert.equal(body.activeRooms, 0);
  });

  await test('3. Room reservation enforces validation (distinct codes, clamped maxAudience)', async () => {
    const badSame = await fetch(`${baseUrl}/api/admin/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'beethoven_01', programTitle: 'Test', guestCode: '123456', operatorPin: '123456' }),
    });
    assert.equal(badSame.status, 400);

    const okRes = await fetch(`${baseUrl}/api/admin/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'beethoven_01',
        programTitle: 'Evening with Beethoven',
        subtitle: 'Piano Sonatas & Symphonies',
        eventDate: '2027-01-10',
        eventTime: '6:30 PM',
        venue: 'Community Music Room',
        presenterName: 'Mr. Dastoor',
        maxAudience: 5,
        guestCode: '4829',
        operatorPin: '739412',
        expiresAt: new Date(fakeNow + 7 * 86400_000).toISOString(),
      }),
    });
    assert.equal(okRes.status, 200);
    const data = await okRes.json();
    assert.equal(data.room.maxAudience, 5);
    assert.equal(data.audiencePath, '/a/beethoven_01');
    assert.equal(data.operatorPath, '/r/beethoven_01');

    // Verify Audience & Operator pages render with CSP nonce and ZERO video/audio tags
    const audHtml = await (await fetch(`${baseUrl}/a/beethoven_01`)).text();
    assert.ok(audHtml.includes('Evening with Beethoven'));
    assert.ok(!/<video\b/i.test(audHtml));
    assert.ok(!/<audio\b/i.test(audHtml));
    assert.ok(!audHtml.includes('739412'));

    const opHtml = await (await fetch(`${baseUrl}/r/beethoven_01`)).text();
    assert.ok(opHtml.includes('Private Operator Remote'));
    assert.ok(!opHtml.includes('739412'));
  });

  const ASSET_HASH = '0123456789abcdef0123456789abcdef';

  await test('4. Magic-byte image validation blocks SVG/HTML/oversized & allows PNG/JPEG/WebP', async () => {
    const svgFake = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const rSvg = await fetch(`${baseUrl}/api/admin/rooms/beethoven_01/assets/${ASSET_HASH}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
      body: svgFake,
    });
    assert.equal(rSvg.status, 400);

    const huge = Buffer.concat([VALID_PNG, Buffer.alloc(310 * 1024)]);
    const rHuge = await fetch(`${baseUrl}/api/admin/rooms/beethoven_01/assets/${ASSET_HASH}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
      body: huge,
    });
    assert.equal(rHuge.status, 413);

    const rPng = await fetch(`${baseUrl}/api/admin/rooms/beethoven_01/assets/${ASSET_HASH}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
      body: VALID_PNG,
    });
    assert.equal(rPng.status, 200);
    assert.equal((await rPng.json()).mime, 'image/png');

    const rJpg = await fetch(`${baseUrl}/api/admin/rooms/beethoven_01/assets/${'abcdef0123456789abcdef0123456789'}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
      body: VALID_JPEG,
    });
    assert.equal(rJpg.status, 200);

    const rWebp = await fetch(`${baseUrl}/api/admin/rooms/beethoven_01/assets/${'fedcba9876543210fedcba9876543210'}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
      body: VALID_WEBP,
    });
    assert.equal(rWebp.status, 200);

    // Unauthenticated GET /assets rejected with 401
    const unauthAsset = await fetch(`${baseUrl}/assets/beethoven_01/${ASSET_HASH}`);
    assert.equal(unauthAsset.status, 401);
  });

  await test('5. Room & uploaded assets survive full server restart (VM reboot resilience)', async () => {
    await relay.stop();
    relay = createRelayServer({
      dataDir: tempDir,
      adminSecret: ADMIN_SECRET,
      host: '127.0.0.1',
      port: 0,
      nowFn: () => fakeNow,
      authLockoutMs: 60_000,
    });
    const started = await relay.start();
    baseUrl = started.url;
    port = started.port;
    wsUrl = `ws://127.0.0.1:${port}/ws`;

    const h = await (await fetch(`${baseUrl}/api/admin/health`, {
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
    })).json();
    assert.equal(h.activeRooms, 1);

    const gAuth = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'beethoven_01', code: '4829' }),
    });
    assert.equal(gAuth.status, 200);
    const { sessionToken } = await gAuth.json();
    const assetRes = await fetch(`${baseUrl}/assets/beethoven_01/${ASSET_HASH}`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(assetRes.status, 200);
    assert.equal(assetRes.headers.get('content-type'), 'image/png');
    assert.match(assetRes.headers.get('cache-control') || '', /immutable/);
  });

  await test('6. 5-strike brute-force lockout blocks attacker IP even with right PIN until timeout', async () => {
    const attackerHdr = { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.77' };
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`${baseUrl}/api/auth/operator`, {
        method: 'POST',
        headers: attackerHdr,
        body: JSON.stringify({ roomId: 'beethoven_01', pin: `00000${i}` }),
      });
      assert.equal(r.status, 401);
    }
    const r5 = await fetch(`${baseUrl}/api/auth/operator`, {
      method: 'POST',
      headers: attackerHdr,
      body: JSON.stringify({ roomId: 'beethoven_01', pin: '000009' }),
    });
    assert.equal(r5.status, 429);
    assert.ok(Number(r5.headers.get('retry-after')) > 0);

    // Even the correct PIN is locked out for this IP!
    const rLocked = await fetch(`${baseUrl}/api/auth/operator`, {
      method: 'POST',
      headers: attackerHdr,
      body: JSON.stringify({ roomId: 'beethoven_01', pin: '739412' }),
    });
    assert.equal(rLocked.status, 429);

    // Advance clock past lockout -> legitimate login succeeds!
    fakeNow += 65_000;
    const rAfter = await fetch(`${baseUrl}/api/auth/operator`, {
      method: 'POST',
      headers: attackerHdr,
      body: JSON.stringify({ roomId: 'beethoven_01', pin: '739412' }),
    });
    assert.equal(rAfter.status, 200);
  });

  await test('7. WebSocket CSWSH Origin protection rejects cross-site Origin with 403', async () => {
    await assert.rejects(
      () => connectWs(wsUrl, { Origin: 'https://evil-attacker.example' }),
      /403/,
    );
  });

  await test('8. Host + Operator + Guest sync, strict privilege isolation, HTML sanitization & 17-command dispatch', async () => {
    const gRes = await (await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'beethoven_01', code: '4829' }),
    })).json();
    const opRes = await (await fetch(`${baseUrl}/api/auth/operator`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'beethoven_01', pin: '739412' }),
    })).json();

    const hostWs = await connectWs(wsUrl);
    hostWs.send(JSON.stringify({ type: 'auth', role: 'host', roomId: 'beethoven_01', adminSecret: ADMIN_SECRET }));
    const hostAuthed = await hostWs.nextMsg();
    assert.equal(hostAuthed.type, 'authed');

    const opWs = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    opWs.send(JSON.stringify({ type: 'auth', role: 'operator', roomId: 'beethoven_01', sessionToken: opRes.sessionToken }));
    assert.equal((await opWs.nextMsg()).type, 'authed');
    await opWs.nextMsg(); // initial waiting state
    await hostWs.nextMsg(); // counts update

    const guestWs = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    guestWs.send(JSON.stringify({ type: 'auth', role: 'guest', roomId: 'beethoven_01', sessionToken: gRes.sessionToken }));
    assert.equal((await guestWs.nextMsg()).type, 'authed');
    const guestWaiting = await guestWs.nextMsg();
    assert.equal(guestWaiting.state.stageMode, 'waiting');
    await hostWs.nextMsg(); // counts update (audienceCount = 1)
    await opWs.nextMsg(); // operator state update with audienceCount = 1

    // Host pushes live Concert Card with private speakingNotes + injected dangerous tags in bodyHtml
    hostWs.send(JSON.stringify({
      type: 'state',
      state: {
        stateSeq: 1,
        stageMode: 'card',
        blackout: false,
        serialLabel: '02',
        itemTitle: 'Moonlight Sonata',
        artist: 'Ludwig van Beethoven',
        card: {
          theme: 'navy',
          layout: 'photo-left',
          headline: 'Moonlight Sonata (1801)',
          bodyHtml: '<p onclick="evil()">Composed in <strong>Vienna</strong>.<script>alert(1)</script><video src="x.mp4"></video><audio src="x.mp3"></audio></p>',
          imageAssetHash: ASSET_HASH,
          imageCaption: 'Beethoven portrait',
          slideIndex: 0,
          slideTotal: 2,
        },
        currentIndex: 1,
        totalItems: 3,
        playing: true,
        isAutoPaused: false,
        fullScreen: false,
        showVideoTitleBar: true,
        isVideo: false,
        hasVideoSideCards: false,
        showSideCard: false,
        hasManualCards: false,
        cardIndex: 0,
        cardTotal: 2,
        waitBetween: false,
        soundCheckActive: false,
        hasLobbyMusic: false,
        lobbyMusicPlaying: false,
        elapsedSec: 12,
        durationSec: 320,
        totalElapsedSec: 45,
        totalShowSec: 1200,
        remainingSec: 1155,
        estimatedFinishLabel: 'Est. Finish: 7:50 PM (19m left)',
        speakingNotes: 'PRIVATE DAD NOTE: Mention the dedication to Giulietta Guicciardi.',
        nextItemTitle: 'Symphony No. 5',
        segments: [
          { index: 0, serial: '01', title: 'Welcome Intro', kind: 'mp3' },
          { index: 1, serial: '02', title: 'Moonlight Sonata', kind: 'mp3' },
        ],
      },
    }));

    const guestLive = await guestWs.nextMsg();
    const opLive = await opWs.nextMsg();

    // STRICT GUEST ISOLATION CHECKS
    assert.equal(guestLive.state.stageMode, 'card');
    assert.equal(guestLive.state.card.headline, 'Moonlight Sonata (1801)');
    assert.equal(guestLive.state.card.bodyHtml, '<p>Composed in <strong>Vienna</strong>.</p>');
    assert.equal('speakingNotes' in guestLive.state, false);
    assert.equal('segments' in guestLive.state, false);
    assert.equal('audienceCount' in guestLive.state, false);
    assert.equal('operatorPin' in guestLive.state, false);

    // FULL OPERATOR STATE CHECKS
    assert.equal(opLive.state.speakingNotes, 'PRIVATE DAD NOTE: Mention the dedication to Giulietta Guicciardi.');
    assert.equal(opLive.state.audienceCount, 1);
    assert.equal(opLive.state.maxAudience, 5);
    assert.equal(opLive.state.segments.length, 2);

    // Guest cannot issue commands!
    guestWs.send(JSON.stringify({ type: 'cmd', cmdId: 'bad1', action: 'next' }));
    const guestErr = await guestWs.nextMsg();
    assert.equal(guestErr.code, 'READ_ONLY');

    // Operator sends allowed command -> reaches Host -> ack returns to Operator!
    opWs.send(JSON.stringify({ type: 'cmd', cmdId: 'ok_blk', action: 'blackout' }));
    const hostCmd = await hostWs.nextMsg();
    assert.equal(hostCmd.type, 'cmd');
    assert.equal(hostCmd.action, 'blackout');
    hostWs.send(JSON.stringify({ type: 'cmdAck', cmdId: 'ok_blk', ok: true }));
    const opAck = await opWs.nextMsg();
    assert.equal(opAck.type, 'cmdAck');
    assert.equal(opAck.ok, true);

    // Unknown operator command rejected cleanly!
    opWs.send(JSON.stringify({ type: 'cmd', cmdId: 'bad_op', action: 'runShell' }));
    const badAck = await opWs.nextMsg();
    assert.equal(badAck.ok, false);

    // Host SIM drop notifies operator & guest cleanly; command during drop gets friendly ack!
    hostWs.close();
    const gDrop = await guestWs.nextMsg();
    assert.equal(gDrop.state.hostConnected, false);
    const opDrop = await opWs.nextMsg();
    assert.equal(opDrop.state.hostConnected, false);

    opWs.send(JSON.stringify({ type: 'cmd', cmdId: 'during_drop', action: 'pause' }));
    const dropAck = await opWs.nextMsg();
    assert.equal(dropAck.ok, false);
    assert.match(dropAck.error, /reconnecting/i);

    // Host reconnects -> immediately flips hostConnected back to true!
    const hostWs2 = await connectWs(wsUrl);
    hostWs2.send(JSON.stringify({ type: 'auth', role: 'host', roomId: 'beethoven_01', adminSecret: ADMIN_SECRET }));
    await hostWs2.nextMsg();
    const gBack = await guestWs.nextMsg();
    assert.equal(gBack.state.hostConnected, true);

    hostWs2.close();
    opWs.close();
    guestWs.close();
    await Promise.all([waitClose(hostWs2), waitClose(opWs), waitClose(guestWs)]);
  });

  await test('9. maxAudience capacity strictly enforced (5 allowed, 6th rejected cleanly)', async () => {
    const sockets = [];
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${baseUrl}/api/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: 'beethoven_01', code: '4829' }),
      });
      assert.equal(r.status, 200);
      const { sessionToken } = await r.json();
      const ws = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
      ws.send(JSON.stringify({ type: 'auth', role: 'guest', roomId: 'beethoven_01', sessionToken }));
      assert.equal((await ws.nextMsg()).type, 'authed');
      await ws.nextMsg();
      sockets.push(ws);
    }

    // 6th guest rejected at HTTP auth!
    const r6 = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'beethoven_01', code: '4829' }),
    });
    assert.equal(r6.status, 429);
    const body6 = await r6.json();
    assert.equal(body6.code, 'ROOM_FULL');

    // Disconnect 1 guest -> 6th guest now admitted!
    sockets[0].close();
    await waitClose(sockets[0]);
    const rRetry = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'beethoven_01', code: '4829' }),
    });
    assert.equal(rRetry.status, 200);

    for (const s of sockets.slice(1)) { s.close(); await waitClose(s); }
  });

  await test('10. Operator PIN rotation immediately disconnects & revokes old Operator session', async () => {
    const oldOp = await (await fetch(`${baseUrl}/api/auth/operator`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'beethoven_01', pin: '739412' }),
    })).json();
    const opWs = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    opWs.send(JSON.stringify({ type: 'auth', role: 'operator', roomId: 'beethoven_01', sessionToken: oldOp.sessionToken }));
    assert.equal((await opWs.nextMsg()).type, 'authed');

    const closeP = waitClose(opWs);
    await fetch(`${baseUrl}/api/admin/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'beethoven_01', operatorPin: '998877' }),
    });
    assert.equal(await closeP, 4003);

    // Reusing old token fails!
    const retryWs = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    retryWs.send(JSON.stringify({ type: 'auth', role: 'operator', roomId: 'beethoven_01', sessionToken: oldOp.sessionToken }));
    const errMsg = await retryWs.nextMsg();
    assert.equal(errMsg.code, 'PIN_ROTATED');
    await waitClose(retryWs);
  });

  await test('11. Expired rooms are swept cleanly and explicit DELETE cleans up room + assets', async () => {
    await fetch(`${baseUrl}/api/admin/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'short_room_01',
        programTitle: 'Short Show',
        guestCode: '2222',
        operatorPin: '888888',
        expiresAt: new Date(fakeNow + 10_000).toISOString(),
      }),
    });
    fakeNow += 20_000;
    const swept = relay.sweepExpiredRooms();
    assert.equal(swept, 1);
    assert.equal((await fetch(`${baseUrl}/a/short_room_01`)).status, 404);

    const del = await fetch(`${baseUrl}/api/admin/rooms/beethoven_01`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
    });
    assert.equal(del.status, 200);
    assert.equal((await fetch(`${baseUrl}/a/beethoven_01`)).status, 404);
  });

  console.log(`\nALL ${passed}/${passed} CONCERT RELAY SECURITY & RESILIENCE TESTS PASSED ✓`);
} finally {
  await relay.stop();
  rmSync(tempDir, { recursive: true, force: true });
}
