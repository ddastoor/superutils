// Optional LAN-only Phone / Tablet Remote Control server for Concert Mode.
// Starts ONLY while Concert Mode is active, uses a random per-session token embedded in a QR code,
// serves a giant-button mobile remote page with live private speaking notes, and stops on exit.
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import qrcode from 'qrcode-generator';
import type { RemoteStatus } from '../../../src/lib/program-desktop';

export interface RemoteShowState {
  programTitle: string;
  currentIndex: number;
  totalItems: number;
  itemSerial: string;
  itemTitle: string;
  artist: string;
  playing: boolean;
  elapsedSec: number;
  durationSec: number;
  speakingNotes: string;
  nextItemTitle: string;
  cardIndex: number;
  cardTotal: number;
  showSideCard: boolean;
  isVideo: boolean;
  waitBetween: boolean;
  remainingSec?: number;
  estimatedFinishLabel?: string;
}

export function pickLanIpv4(): string {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const iface of nets[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return '127.0.0.1';
}

export function makeQrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
}

function renderMobileRemotePage(token: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<title>Concert Remote — Program Builder</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; font-family: system-ui, -apple-system, sans-serif;
    background: #1b1410; color: #f7efe2; padding: 16px;
    max-width: 540px; margin-inline: auto;
  }
  .head { border-bottom: 2px solid #c99d52; padding-bottom: 10px; margin-bottom: 14px; }
  .prog { font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; color: #e0b86a; font-weight: 700; }
  .now { font-size: 23px; font-weight: 800; margin: 4px 0 2px; line-height: 1.2; }
  .sub { font-size: 15px; color: #d6c4ae; font-weight: 600; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 14px 0; }
  button {
    border: 2px solid #c99d52; border-radius: 16px; padding: 20px 14px;
    font-size: 20px; font-weight: 800; color: #fff8ee; background: #3e2719;
    cursor: pointer; touch-action: manipulation; min-height: 74px;
  }
  button:active { transform: scale(0.97); }
  .big { grid-column: 1 / -1; background: #7d2632; font-size: 25px; min-height: 88px; }
  .big.paused { background: #256b45; }
  .back5 { grid-column: 1 / -1; background: #523421; }
  .card-row { display: none; grid-column: 1 / -1; grid-template-columns: 1fr 1fr; gap: 12px; }
  .card-row.on { display: grid; }
  .notes {
    margin-top: 16px; background: #291f18; border: 1.5px solid #594333;
    border-radius: 14px; padding: 14px 16px;
  }
  .notes h3 { margin: 0 0 8px; font-size: 14px; text-transform: uppercase; color: #e0b86a; letter-spacing: 0.06em; }
  .notes p { margin: 0; font-size: 18px; line-height: 1.5; white-space: pre-wrap; }
  .next { margin-top: 12px; font-size: 15px; color: #d6c4ae; text-align: center; font-weight: 600; }
</style>
</head>
<body>
  <div class="head">
    <div class="prog" id="prog">Program Builder Remote</div>
    <div class="now" id="now">Waiting for Concert Mode…</div>
    <div class="sub" id="sub"></div>
    <div class="sub" id="fin" style="color:#e0b86a;margin-top:4px;display:none"></div>
  </div>
  <div class="grid">
    <button class="big" id="btnToggle" onclick="cmd('toggle')">⏸ Pause (Smooth Fade)</button>
    <button class="back5" onclick="cmd('back5')">↺ Rewind 5s &amp; Resume</button>
    <button onclick="cmd('prev')">⏮ Previous</button>
    <button onclick="cmd('next')">Next ⏭</button>
    <div class="card-row" id="cardRow">
      <button onclick="cmd('prevCard')">◀ Prev Card</button>
      <button onclick="cmd('nextCard')">Next Card ▶</button>
    </div>
  </div>
  <div class="notes" id="notesBox" style="display:none">
    <h3>My Speaking Notes</h3>
    <p id="notesText"></p>
  </div>
  <div class="next" id="nextUp"></div>
<script>
  const TOKEN = ${JSON.stringify(token)};
  async function cmd(action) {
    try {
      await fetch('/api/cmd?token=' + encodeURIComponent(TOKEN), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action })
      });
    } catch {}
  }
  function fmt(s) {
    s = Math.max(0, Math.round(s || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function apply(st) {
    document.getElementById('prog').textContent = st.programTitle || 'Concert Remote';
    document.getElementById('now').textContent = (st.itemSerial ? st.itemSerial + '. ' : '') + (st.itemTitle || 'Ready');
    document.getElementById('sub').textContent = [st.artist, st.durationSec ? fmt(st.elapsedSec) + ' / ' + fmt(st.durationSec) : ''].filter(Boolean).join(' · ');
    const finEl = document.getElementById('fin');
    if (st.estimatedFinishLabel) {
      finEl.textContent = st.estimatedFinishLabel;
      finEl.style.display = 'block';
    } else {
      finEl.style.display = 'none';
    }
    const btn = document.getElementById('btnToggle');
    btn.textContent = st.playing ? '⏸ Pause (Smooth Fade)' : '▶ Resume Playing';
    btn.className = st.playing ? 'big' : 'big paused';
    const cr = document.getElementById('cardRow');
    cr.className = st.cardTotal > 1 ? 'card-row on' : 'card-row';
    const nb = document.getElementById('notesBox');
    if (st.speakingNotes && st.speakingNotes.trim()) {
      nb.style.display = 'block';
      document.getElementById('notesText').textContent = st.speakingNotes;
    } else {
      nb.style.display = 'none';
    }
    document.getElementById('nextUp').textContent = st.nextItemTitle ? 'Up next: ' + st.nextItemTitle : 'Final piece of the program';
  }
  async function poll() {
    try {
      const r = await fetch('/api/state?token=' + encodeURIComponent(TOKEN));
      if (r.ok) apply(await r.json());
    } catch {}
  }
  poll();
  setInterval(poll, 700);
</script>
</body>
</html>`;
}

export class PhoneRemoteServer {
  private server: http.Server | null = null;
  private token = '';
  private url = '';
  private qrSvg = '';
  private clients = new Set<string>();
  private state: RemoteShowState = {
    programTitle: '',
    currentIndex: 0,
    totalItems: 0,
    itemSerial: '',
    itemTitle: '',
    artist: '',
    playing: false,
    elapsedSec: 0,
    durationSec: 0,
    speakingNotes: '',
    nextItemTitle: '',
    cardIndex: 0,
    cardTotal: 0,
    showSideCard: false,
    isVideo: false,
    waitBetween: false,
  };
  private onCommand: (cmd: { action: string; index?: number }) => void;

  constructor(onCommand: (cmd: { action: string; index?: number }) => void) {
    this.onCommand = onCommand;
  }

  async start(bindHost = '0.0.0.0'): Promise<RemoteStatus> {
    if (this.server) return this.getStatus();
    this.token = randomBytes(6).toString('hex');
    this.clients.clear();

    this.server = http.createServer((req, res) => {
      const parsed = new URL(req.url || '/', 'http://localhost');
      const tok = parsed.searchParams.get('token') || '';
      if (tok !== this.token) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden: scan the Concert Mode QR code to connect.');
        return;
      }

      if (req.socket.remoteAddress) this.clients.add(req.socket.remoteAddress);

      if (req.method === 'GET' && parsed.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(renderMobileRemotePage(this.token));
        return;
      }
      if (req.method === 'GET' && parsed.pathname === '/api/state') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(this.state));
        return;
      }
      if (req.method === 'POST' && parsed.pathname === '/api/cmd') {
        let body = '';
        req.on('data', (c) => { body += c.toString().slice(0, 1024); });
        req.on('end', () => {
          try {
            const msg = JSON.parse(body || '{}');
            const allowed = new Set(['toggle', 'back5', 'prev', 'next', 'prevCard', 'nextCard', 'blackout', 'jump']);
            if (typeof msg.action === 'string' && allowed.has(msg.action)) {
              this.onCommand({ action: msg.action, index: Number.isFinite(msg.index) ? Number(msg.index) : undefined });
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: true }));
              return;
            }
          } catch { /* fall through */ }
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false }));
        });
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise<void>((resolveP, rejectP) => {
      this.server!.once('error', rejectP);
      this.server!.listen(0, bindHost, () => resolveP());
    });

    const addr = this.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const host = bindHost === '127.0.0.1' ? '127.0.0.1' : pickLanIpv4();
    this.url = `http://${host}:${port}/?token=${this.token}`;
    this.qrSvg = makeQrSvg(this.url);
    return this.getStatus();
  }

  updateState(patch: Partial<RemoteShowState>): void {
    this.state = { ...this.state, ...patch };
  }

  getStatus(): RemoteStatus {
    return {
      running: Boolean(this.server),
      url: this.url,
      qrSvg: this.qrSvg,
      token: this.token,
      connectedClients: this.clients.size,
    };
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    this.url = '';
    this.qrSvg = '';
    this.token = '';
    this.clients.clear();
    await new Promise<void>((resolveP) => srv.close(() => resolveP()));
  }
}
