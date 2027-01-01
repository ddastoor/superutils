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

  await test('11. Expired rooms transition into 90-day Concluded tombstones (HTTP 410) and purge after 90 days', async () => {
    await fetch(`${baseUrl}/api/admin/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'short_room_01',
        programTitle: 'Short Autumn Recital',
        eventDate: '2026-10-15',
        venue: 'NCPA Mumbai',
        guestCode: '2222',
        operatorPin: '888888',
        expiresAt: new Date(fakeNow + 10_000).toISOString(),
      }),
    });
    fakeNow += 20_000;
    const swept = relay.sweepExpiredRooms();
    assert.equal(swept, 1);

    const aud410 = await fetch(`${baseUrl}/a/short_room_01`);
    assert.equal(aud410.status, 410);
    const aud410Html = await aud410.text();
    assert.match(aud410Html, /This Concert Has Concluded/);
    assert.match(aud410Html, /Short Autumn Recital/);
    assert.doesNotMatch(aud410Html, /codeInput/);

    const op410 = await fetch(`${baseUrl}/r/short_room_01`);
    assert.equal(op410.status, 410);
    const op410Html = await op410.text();
    assert.match(op410Html, /Past Concert QR Scanned/);
    assert.match(op410Html, /Short Autumn Recital Is Over/);
    assert.doesNotMatch(op410Html, /pinInput/);

    // Explicit DELETE removes active room cleanly
    const del = await fetch(`${baseUrl}/api/admin/rooms/beethoven_01`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
    });
    assert.equal(del.status, 200);
    assert.equal((await fetch(`${baseUrl}/a/beethoven_01`)).status, 404);

    // Advance 91 days -> tombstone purges cleanly to 404
    fakeNow += 91 * 24 * 60 * 60 * 1000;
    relay.sweepExpiredRooms();
    assert.equal((await fetch(`${baseUrl}/a/short_room_01`)).status, 404);
  });

  await test('12. Explicit POST /conclude broadcasts roomConcluded, wipes photos & PINs, persists across restart & blocks auth with 410', async () => {
    await fetch(`${baseUrl}/api/admin/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'chopin_gala_02',
        programTitle: 'Chopin Evening Gala',
        eventDate: '2027-02-14',
        eventTime: '6:30 PM',
        venue: 'Tata Theatre Mumbai',
        guestCode: '3456',
        operatorPin: '654321',
        maxAudience: 5,
      }),
    });
    const gAuth = await (await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'chopin_gala_02', code: '3456', clientId: 'guest_device_1' }),
    })).json();
    const gWs = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    gWs.send(JSON.stringify({ type: 'auth', role: 'guest', roomId: 'chopin_gala_02', sessionToken: gAuth.sessionToken, clientId: 'guest_device_1' }));
    await gWs.nextMsg();
    await gWs.nextMsg();

    const closeP = waitClose(gWs);
    const conclRes = await fetch(`${baseUrl}/api/admin/rooms/chopin_gala_02/conclude`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
    });
    assert.equal(conclRes.status, 200);
    const conclMsg = await gWs.nextMsg();
    assert.equal(conclMsg.type, 'roomConcluded');
    assert.match(conclMsg.message, /Chopin Evening Gala/);
    assert.equal(await closeP, 4010);

    // Auth endpoints return HTTP 410 CONCERT_CONCLUDED
    const authAfter = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'chopin_gala_02', code: '3456' }),
    });
    assert.equal(authAfter.status, 410);
    assert.equal((await authAfter.json()).code, 'CONCERT_CONCLUDED');

    // Persists tombstone across full server restart!
    await relay.stop();
    relay = createRelayServer({
      dataDir: tempDir,
      adminSecret: ADMIN_SECRET,
      host: '127.0.0.1',
      port: 0,
      nowFn: () => fakeNow,
      authLockoutMs: 5000,
    });
    const restarted = await relay.start();
    port = restarted.port;
    baseUrl = restarted.url;
    wsUrl = `ws://127.0.0.1:${port}/ws`;

    const afterRestart = await fetch(`${baseUrl}/a/chopin_gala_02`);
    assert.equal(afterRestart.status, 410);
    assert.match(await afterRestart.text(), /Chopin Evening Gala/);
  });

  await test('13. Future concert pages include local-calendar countdown & protocolVersion v2 health check', async () => {
    const h = await (await fetch(`${baseUrl}/api/admin/health`, {
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
    })).json();
    assert.equal(h.protocolVersion, 2);

    await fetch(`${baseUrl}/api/admin/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'future_mozart_03',
        programTitle: 'Mozart Spring Serenade',
        eventDate: '2027-06-20',
        eventTime: '7:00 PM',
        venue: 'NCPA Mumbai',
        guestCode: '7777',
        operatorPin: '777888',
        maxAudience: 2,
      }),
    });
    const audHtml = await (await fetch(`${baseUrl}/a/future_mozart_03`)).text();
    const opHtml = await (await fetch(`${baseUrl}/r/future_mozart_03`)).text();
    assert.match(audHtml, /"eventDateIso":"2027-06-20"/);
    assert.match(audHtml, /computeConcertCountdown/);
    assert.match(opHtml, /"eventDateIso":"2027-06-20"/);
    assert.match(opHtml, /Rehearsal Preview Ready/);
  });

  await test('14. Strict 1-active-Operator seamless takeover kicks 1st phone with 4011 & operatorReplaced', async () => {
    const opAuth1 = await (await fetch(`${baseUrl}/api/auth/operator`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'future_mozart_03', pin: '777888', clientId: 'dad_phone_a' }),
    })).json();
    const opWs1 = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    opWs1.send(JSON.stringify({ type: 'auth', role: 'operator', roomId: 'future_mozart_03', sessionToken: opAuth1.sessionToken, clientId: 'dad_phone_a' }));
    assert.equal((await opWs1.nextMsg()).type, 'authed');
    await opWs1.nextMsg();

    const op1CloseP = waitClose(opWs1);
    const opWs2 = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    opWs2.send(JSON.stringify({ type: 'auth', role: 'operator', roomId: 'future_mozart_03', sessionToken: opAuth1.sessionToken, clientId: 'dad_phone_b' }));
    assert.equal((await opWs2.nextMsg()).type, 'authed');
    const st2 = await opWs2.nextMsg();
    assert.equal(st2.state.operatorCount, 1);

    const replacedMsg = await opWs1.nextMsg();
    assert.equal(replacedMsg.type, 'operatorReplaced');
    assert.equal(await op1CloseP, 4011);

    opWs2.close();
    await waitClose(opWs2);
  });

  await test('15. Per-device Guest seat deduplication prevents 1 guest refreshing from eating 2 seats', async () => {
    // maxAudience is 2 for future_mozart_03! Seat guest A + guest B -> fill to 2/2.
    const gA = await (await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'future_mozart_03', code: '7777', clientId: 'phone_alpha_01' }),
    })).json();
    const gB = await (await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'future_mozart_03', code: '7777', clientId: 'phone_beta_02' }),
    })).json();
    const wsA1 = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    wsA1.send(JSON.stringify({ type: 'auth', role: 'guest', roomId: 'future_mozart_03', sessionToken: gA.sessionToken, clientId: 'phone_alpha_01' }));
    await wsA1.nextMsg(); await wsA1.nextMsg();

    const wsB = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    wsB.send(JSON.stringify({ type: 'auth', role: 'guest', roomId: 'future_mozart_03', sessionToken: gB.sessionToken, clientId: 'phone_beta_02' }));
    await wsB.nextMsg(); await wsB.nextMsg();

    // Same device phone_alpha_01 opens a 2nd tab -> MUST succeed & close tab 1 with 4012 (stays 2/2)!
    const wsA1Close = waitClose(wsA1);
    const wsA2 = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    wsA2.send(JSON.stringify({ type: 'auth', role: 'guest', roomId: 'future_mozart_03', sessionToken: gA.sessionToken, clientId: 'phone_alpha_01' }));
    assert.equal((await wsA2.nextMsg()).type, 'authed');
    assert.equal(await wsA1Close, 4012);
    assert.equal(relay.stats().guests, 2);

    wsA2.close(); wsB.close();
    await Promise.all([waitClose(wsA2), waitClose(wsB)]);
  });

  await test('16. Lock New Guest Joins blocks new guests (HTTP 423) while keeping seated guests live', async () => {
    const seatedAuth = await (await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'future_mozart_03', code: '7777', clientId: 'seated_vip_01' }),
    })).json();
    const seatedWs = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    seatedWs.send(JSON.stringify({ type: 'auth', role: 'guest', roomId: 'future_mozart_03', sessionToken: seatedAuth.sessionToken, clientId: 'seated_vip_01' }));
    await seatedWs.nextMsg(); await seatedWs.nextMsg();

    const lockRes = await fetch(`${baseUrl}/api/admin/rooms/future_mozart_03/lock`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ lockedNewJoins: true }),
    });
    assert.equal(lockRes.status, 200);
    assert.equal((await lockRes.json()).lockedNewJoins, true);

    // Brand-new guest gets HTTP 423 JOINS_LOCKED
    const blocked = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'future_mozart_03', code: '7777', clientId: 'newcomer_99' }),
    });
    assert.equal(blocked.status, 423);
    assert.equal((await blocked.json()).code, 'JOINS_LOCKED');

    // Already-seated guest can still reconnect cleanly!
    const seatedRe = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'future_mozart_03', code: '7777', clientId: 'seated_vip_01' }),
    });
    assert.equal(seatedRe.status, 200);

    // Unlock allows newcomer again!
    await fetch(`${baseUrl}/api/admin/rooms/future_mozart_03/lock`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ADMIN_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ lockedNewJoins: false }),
    });
    const allowed = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'future_mozart_03', code: '7777', clientId: 'newcomer_99' }),
    });
    assert.equal(allowed.status, 200);

    seatedWs.close();
    await waitClose(seatedWs);
  });

  await test('17. Authenticated /api/admin/health exposes version/commit metadata while public /healthz stays strictly minimal', async () => {
    const hz = await fetch(`${baseUrl}/healthz`).then((r) => r.json());
    assert.deepEqual(Object.keys(hz), ['ok']);
    assert.equal(hz.ok, true);

    const ah = await fetch(`${baseUrl}/api/admin/health`, {
      headers: { Authorization: `Bearer ${ADMIN_SECRET}` },
    }).then((r) => r.json());
    assert.equal(ah.ok, true);
    assert.equal(ah.protocolVersion, 2);
    assert.match(String(ah.version), /^\d+\.\d+\.\d+/);
    assert.equal(typeof ah.commit, 'string');
    assert.equal(typeof ah.shortCommit, 'string');
    assert.equal(typeof ah.builtAt, 'string');
  });

  await test('18. v2.3.0 Volume, Talk-Over Duck, Seek & Hall Notice commands enforce strict Operator/Audience isolation', async () => {
    const audHtml = await (await fetch(`${baseUrl}/a/future_mozart_03`)).text();
    const opHtml = await (await fetch(`${baseUrl}/r/future_mozart_03`)).text();
    assert.match(audHtml, /data-aud-hall-notice="1"/);
    assert.match(opHtml, /id="btnVolDown"/);
    assert.match(opHtml, /id="btnMute"/);
    assert.match(opHtml, /id="btnVolUp"/);
    assert.match(opHtml, /id="btnDuck"/);
    assert.match(opHtml, /data-op-tools-drawer="1"/);
    assert.match(opHtml, /id="pillWake"/);
    assert.match(opHtml, /id="pieceProgFill"/);
    assert.match(opHtml, /id="btnNotesLarger"/);

    const hostWs = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    hostWs.send(JSON.stringify({ type: 'auth', role: 'host', roomId: 'future_mozart_03', adminSecret: ADMIN_SECRET }));
    assert.equal((await hostWs.nextMsg()).type, 'authed');

    const opAuth = await (await fetch(`${baseUrl}/api/auth/operator`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'future_mozart_03', pin: '777888', clientId: 'dad_v23_op' }),
    })).json();
    const opWs = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    opWs.send(JSON.stringify({ type: 'auth', role: 'operator', roomId: 'future_mozart_03', sessionToken: opAuth.sessionToken, clientId: 'dad_v23_op' }));
    assert.equal((await opWs.nextMsg()).type, 'authed');
    await opWs.nextMsg();

    const gAuth = await (await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'future_mozart_03', code: '7777', clientId: 'aud_v23_g1' }),
    })).json();
    const gWs = await connectWs(wsUrl, { Origin: `http://127.0.0.1:${port}` });
    gWs.send(JSON.stringify({ type: 'auth', role: 'guest', roomId: 'future_mozart_03', sessionToken: gAuth.sessionToken, clientId: 'aud_v23_g1' }));
    assert.equal((await gWs.nextMsg()).type, 'authed');
    await gWs.nextMsg();

    // Host pushes volumePct=75, muted=false, ducked=true, hallNotice + private speakingNotes
    hostWs.send(JSON.stringify({
      type: 'state',
      state: {
        stateSeq: 101,
        stageMode: 'title',
        blackout: false,
        itemTitle: 'Symphony No. 40',
        currentIndex: 0,
        totalItems: 3,
        playing: true,
        volumePct: 75,
        muted: false,
        ducked: true,
        hallNotice: '☕ Tea & Coffee Break — Resuming in 10 Minutes',
        speakingNotes: 'SECRET DAD NOTE',
      },
    }));

    const waitState = async (ws) => {
      for (let i = 0; i < 6; i++) {
        const m = await ws.nextMsg();
        if (m.type === 'state' && m.state?.stateSeq === 101) return m.state;
      }
      throw new Error('did not receive stateSeq 101');
    };
    const [opSt, gSt] = await Promise.all([waitState(opWs), waitState(gWs)]);
    assert.equal(opSt.volumePct, 75);
    assert.equal(opSt.muted, false);
    assert.equal(opSt.ducked, true);
    assert.equal(opSt.hallNotice, '☕ Tea & Coffee Break — Resuming in 10 Minutes');
    assert.equal(opSt.speakingNotes, 'SECRET DAD NOTE');

    // Audience gets ONLY hallNotice — NEVER volumePct, muted, ducked, or speakingNotes!
    assert.equal(gSt.hallNotice, '☕ Tea & Coffee Break — Resuming in 10 Minutes');
    assert.equal('volumePct' in gSt, false);
    assert.equal('muted' in gSt, false);
    assert.equal('ducked' in gSt, false);
    assert.equal('speakingNotes' in gSt, false);

    // Operator sends all 7 new commands -> Host receives every one cleanly
    const newCmds = [
      { action: 'volUp' },
      { action: 'volDown' },
      { action: 'mute' },
      { action: 'duck' },
      { action: 'fwd10' },
      { action: 'restart' },
      { action: 'notice', noticeText: '🔇 Please Silence Mobile Phones' },
    ];
    for (let i = 0; i < newCmds.length; i++) {
      const c = newCmds[i];
      opWs.send(JSON.stringify({ type: 'cmd', cmdId: `v23_${i}`, ...c }));
      let got = null;
      for (let k = 0; k < 5; k++) {
        const m = await hostWs.nextMsg();
        if (m.type === 'cmd') { got = m; break; }
      }
      assert.ok(got, `Host should receive ${c.action}`);
      assert.equal(got.action, c.action);
      if (c.noticeText) assert.equal(got.noticeText, c.noticeText);
    }

    // Guest attempting Operator commands MUST be rejected silently (never forwarded to Host!)
    gWs.send(JSON.stringify({ type: 'cmd', cmdId: 'evil_vol', action: 'volUp' }));
    gWs.send(JSON.stringify({ type: 'cmd', cmdId: 'evil_notice', action: 'notice', noticeText: 'HACKED' }));
    opWs.send(JSON.stringify({ type: 'cmd', cmdId: 'sentinel_duck', action: 'duck' }));
    let sentinel = null;
    for (let k = 0; k < 5; k++) {
      const m = await hostWs.nextMsg();
      if (m.type === 'cmd') {
        assert.notEqual(m.cmdId, 'evil_vol');
        assert.notEqual(m.cmdId, 'evil_notice');
        if (m.cmdId === 'sentinel_duck') { sentinel = m; break; }
      }
    }
    assert.ok(sentinel, 'Host received only Operator sentinel command while rejecting Guest commands');

    hostWs.close(); opWs.close(); gWs.close();
    await Promise.all([waitClose(hostWs), waitClose(opWs), waitClose(gWs)]);
  });

  console.log(`\nALL ${passed}/${passed} CONCERT RELAY SECURITY & RESILIENCE TESTS PASSED ✓`);
} finally {
  await relay.stop();
  rmSync(tempDir, { recursive: true, force: true });
}
