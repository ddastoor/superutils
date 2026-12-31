// Self-contained, mobile-first, CSP-nonce-hardened HTML pages for:
// 1. Audience Live Concert Cards (/a/:roomId) — ZERO video/audio streaming, synced Concert Cards ONLY!
// 2. Dad's Full 1:1 Operator Phone Remote (/r/:roomId) — Mirrors EVERY Concert Mode button + Speaking Notes!
// Follows modern-web-guidance: per-request CSP nonce, zero inline event handlers, dvh viewport units,
// clamp() fluid typography, aspect-ratio image frames, Wake Lock API, and safe DOM rendering only.
import { escHtml } from './sanitize.js';
import type { RelayRoomRecord } from './types.js';

function formatFriendlyDateServer(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function renderLandingPage(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>Program Builder Concert Relay</title>
<style nonce="${nonce}">
  *{box-sizing:border-box}
  body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:#1a130e;color:#f7efe2;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
  .box{max-width:440px;width:100%;background:#261b14;border:1.5px solid #c99d52;border-radius:18px;padding:28px;text-align:center}
  h1{margin:0 0 10px;font-family:Georgia,serif;color:#f3c778;font-size:clamp(1.35rem,1rem + 2vw,1.8rem)}
  p{margin:0;color:#d6c4ae;line-height:1.55}
</style>
</head>
<body>
  <main class="box">
    <h1>Program Builder Concert Relay</h1>
    <p>Please scan your concert QR code to open tonight’s live Concert Cards or Operator Remote.</p>
  </main>
</body>
</html>`;
}

export function renderNotFoundPage(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>Concert Room Not Active</title>
<style nonce="${nonce}">
  *{box-sizing:border-box}
  body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:#1a130e;color:#f7efe2;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
  .box{max-width:460px;width:100%;background:#261b14;border:1.5px solid #c99d52;border-radius:18px;padding:28px;text-align:center}
  h1{margin:0 0 10px;font-family:Georgia,serif;color:#f3c778;font-size:clamp(1.3rem,1rem + 2vw,1.7rem)}
  p{margin:0;color:#d6c4ae;line-height:1.55}
</style>
</head>
<body>
  <main class="box">
    <h1>Concert Room Unavailable</h1>
    <p>This concert session has ended or the link is no longer active. Please check with the concert host for tonight’s QR code.</p>
  </main>
</body>
</html>`;
}

// =========================================================================
// 1. AUDIENCE LIVE CONCERT CARDS PAGE (/a/:roomId) — STRICTLY ZERO VIDEO/AUDIO!
// =========================================================================
export function renderAudiencePage(room: RelayRoomRecord, nonce: string): string {
  const friendlyDate = formatFriendlyDateServer(room.eventDate);
  const metaLine = [friendlyDate, room.eventTime, room.venue].filter(Boolean).join(' · ');
  const bootstrapJson = JSON.stringify({
    roomId: room.roomId,
    programTitle: room.programTitle,
    subtitle: room.subtitle,
    eventDate: friendlyDate,
    eventTime: room.eventTime,
    venue: room.venue,
    presenterName: room.presenterName,
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="theme-color" content="#1a130e" />
<title>${escHtml(room.programTitle)} — Live Concert Cards</title>
<style nonce="${nonce}">
  :root{--scale:1}
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;min-height:100dvh;background:#140f0b;color:#f7efe2;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;-webkit-font-smoothing:antialiased}
  body{display:flex;flex-direction:column;min-height:100dvh}
  .gate{min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:20px;background:radial-gradient(circle at top,#2f1f14 0%,#140f0b 70%)}
  .gate-card{width:100%;max-width:440px;background:#241913;border:1.5px solid #c99d52;border-radius:20px;padding:26px 22px;box-shadow:0 18px 50px rgba(0,0,0,0.45);text-align:center}
  .kicker{font-size:0.78rem;letter-spacing:0.14em;text-transform:uppercase;color:#e3b863;font-weight:800;margin-bottom:8px}
  .gate-title{margin:0 0 8px;font-family:Georgia,serif;font-size:clamp(1.45rem,1.1rem + 1.8vw,2rem);line-height:1.2;color:#fff8ec}
  .gate-meta{margin:0 0 18px;color:#d6c4ae;font-size:0.96rem;line-height:1.45}
  .gate-form{display:flex;flex-direction:column;gap:12px}
  .pin-input{width:100%;padding:14px 16px;font-size:1.35rem;font-weight:800;letter-spacing:0.22em;text-align:center;text-transform:uppercase;border-radius:14px;border:2px solid #c99d52;background:#160f0b;color:#fff8ec;outline:none}
  .pin-input:focus{border-color:#f3c778;box-shadow:0 0 0 3px rgba(243,199,120,0.25)}
  .btn-primary{width:100%;padding:15px 18px;border:none;border-radius:14px;font-size:1.08rem;font-weight:800;background:#8c2d38;color:#fff8ec;cursor:pointer;touch-action:manipulation;min-height:52px}
  .btn-primary:active{transform:scale(0.98)}
  .btn-primary:disabled{opacity:0.6;cursor:default}
  .err-msg{color:#ffb4a9;background:rgba(160,36,36,0.25);border:1px solid rgba(255,150,140,0.4);border-radius:10px;padding:10px 12px;font-size:0.94rem;display:none}
  .err-msg.show{display:block}
  .note-small{margin-top:14px;font-size:0.84rem;color:#bfa991;line-height:1.4}

  .live-shell{display:none;flex-direction:column;min-height:100dvh;position:relative}
  .live-shell.active{display:flex}
  .topbar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;background:rgba(20,15,11,0.92);border-bottom:1px solid rgba(201,157,82,0.3);position:sticky;top:0;z-index:5}
  .status-pill{display:inline-flex;align-items:center;gap:6px;font-size:0.8rem;font-weight:700;color:#d6c4ae;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .dot{width:9px;height:9px;border-radius:50%;background:#d69e2e;flex-shrink:0}
  .dot.ok{background:#34c759}
  .dot.err{background:#ff6b5b}
  .bar-actions{display:flex;align-items:center;gap:6px;flex-shrink:0}
  .mini-btn{border:1px solid rgba(201,157,82,0.45);background:#261b14;color:#f7efe2;border-radius:10px;padding:6px 10px;font-size:0.82rem;font-weight:700;cursor:pointer;min-height:36px;touch-action:manipulation}
  .mini-btn.on{background:#3f2a1b;border-color:#f3c778;color:#f3c778}

  .stage-main{flex:1;display:flex;align-items:stretch;justify-content:center;padding:12px;transition:opacity 0.35s ease}
  .card-frame{width:100%;max-width:760px;margin:auto;border-radius:20px;padding:clamp(18px,3.5vw,32px);border:1.5px solid rgba(227,184,99,0.42);box-shadow:0 16px 40px rgba(0,0,0,0.4);transition:background 0.45s ease,color 0.35s ease,opacity 0.35s ease;font-size:calc(1rem * var(--scale))}
  .card-frame.fade{opacity:0.2}
  .theme-navy{background:linear-gradient(145deg,#10203a 0%,#1d3557 55%,#0e1a2e 100%);color:#fdf7ea;--c-muted:#d5c7a9;--c-accent:#e3b863;--c-surf:rgba(255,250,238,0.08)}
  .theme-burgundy{background:linear-gradient(145deg,#3a0f1c 0%,#631d2e 55%,#2b0a14 100%);color:#fff7ee;--c-muted:#e6c9be;--c-accent:#e8c07d;--c-surf:rgba(255,245,235,0.08)}
  .theme-cream{background:linear-gradient(145deg,#fbf4e4 0%,#f3e6cc 100%);color:#261a12;--c-muted:#5d4736;--c-accent:#8c3b2b;--c-surf:rgba(92,58,33,0.06);border-color:rgba(139,98,60,0.45)}
  .theme-emerald{background:linear-gradient(145deg,#0d2b22 0%,#1a4a3a 55%,#0a2019 100%);color:#f5fbf7;--c-muted:#c2ded0;--c-accent:#dfc174;--c-surf:rgba(246,255,250,0.08)}
  .theme-amber{background:linear-gradient(145deg,#3c210e 0%,#6b3b18 55%,#2b1608 100%);color:#fff8ec;--c-muted:#ecd3b0;--c-accent:#f5bd5b;--c-surf:rgba(255,248,235,0.09)}
  .theme-plum{background:linear-gradient(145deg,#241335 0%,#3f215c 55%,#190d26 100%);color:#fcf6ff;--c-muted:#d8c5e8;--c-accent:#e6a8b8;--c-surf:rgba(255,246,255,0.08)}
  .theme-oak{background:linear-gradient(145deg,#261a12 0%,#3b281c 60%,#1c130d 100%);color:#fff8ec;--c-muted:#d6c4ae;--c-accent:#e3b863;--c-surf:rgba(255,248,235,0.07)}

  .c-kicker{font-size:0.8em;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:var(--c-accent);margin-bottom:8px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
  .c-head{margin:0 0 12px;font-family:Georgia,serif;font-size:clamp(1.35em,1.1em + 1.5vw,2.05em);line-height:1.22}
  .c-sub{margin:0 0 14px;font-style:italic;color:var(--c-muted);font-size:1.05em;line-height:1.45}
  .c-photo-wrap{margin:12px 0 14px;text-align:center}
  .c-photo{width:100%;max-height:340px;object-fit:contain;border-radius:14px;border:1.5px solid var(--c-accent);background:rgba(0,0,0,0.2);aspect-ratio:16 / 10}
  .c-caption{margin-top:6px;font-size:0.86em;color:var(--c-muted);font-style:italic}
  .c-body{font-size:1.04em;line-height:1.62;color:inherit}
  .c-body p{margin:0 0 10px}
  .c-body ul,.c-body ol{margin:0 0 10px;padding-left:22px}
  .c-body blockquote{margin:10px 0;padding:8px 14px;border-left:3px solid var(--c-accent);background:var(--c-surf);border-radius:0 10px 10px 0;font-style:italic}
  .c-foot{margin-top:16px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.14);font-size:0.85em;color:var(--c-muted);display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
  .theme-cream .c-foot{border-top-color:rgba(92,58,33,0.22)}
  .waiting-badge{display:inline-flex;align-items:center;gap:8px;margin-top:14px;padding:10px 16px;border-radius:999px;background:rgba(227,184,99,0.14);border:1px solid rgba(227,184,99,0.45);color:#f3c778;font-weight:700;font-size:0.92em}
  .blackout-screen{position:fixed;inset:0;background:#000;z-index:20;display:none;align-items:center;justify-content:center;padding:24px;text-align:center}
  .blackout-screen.on{display:flex}
  .blackout-screen span{color:rgba(255,255,255,0.18);font-size:0.85rem;letter-spacing:0.1em;text-transform:uppercase}
</style>
</head>
<body>
  <section class="gate" id="gate" data-audience-gate="1">
    <div class="gate-card">
      <div class="kicker">Live Concert Cards</div>
      <h1 class="gate-title" id="gateTitle">${escHtml(room.programTitle)}</h1>
      <p class="gate-meta" id="gateMeta">${escHtml(metaLine || 'Enter the Concert Access Code from your invitation')}</p>
      <form class="gate-form" id="authForm">
        <input class="pin-input" id="codeInput" type="text" inputmode="text" autocomplete="one-time-code" maxlength="16" placeholder="ENTER CODE" aria-label="Concert Access Code" required />
        <button class="btn-primary" id="joinBtn" type="submit">Open Live Concert Cards</button>
        <div class="err-msg" id="errMsg" role="alert"></div>
      </form>
      <p class="note-small">Synced program cards &amp; composer stories only — no audio or video is streamed to your phone, so it stays silent and uses minimal mobile data.</p>
    </div>
  </section>

  <section class="live-shell" id="liveShell" data-audience-live="1">
    <header class="topbar">
      <div class="status-pill"><span class="dot" id="connDot"></span><span id="connText">Connecting…</span></div>
      <div class="bar-actions">
        <button type="button" class="mini-btn" id="btnFontDown" aria-label="Smaller text">A−</button>
        <button type="button" class="mini-btn" id="btnFontUp" aria-label="Larger text">A+</button>
        <button type="button" class="mini-btn" id="btnWake" aria-pressed="false">Screen Awake</button>
      </div>
    </header>
    <main class="stage-main">
      <article class="card-frame theme-oak" id="cardFrame" data-audience-card="1" aria-live="polite"></article>
    </main>
    <div class="blackout-screen" id="blackoutScreen" data-audience-blackout="1" aria-hidden="true">
      <span>Concert Screen Dimmed</span>
    </div>
  </section>

<script nonce="${nonce}">
(function(){
  const BOOT = ${bootstrapJson};
  const SESS_KEY = 'pb_aud_sess_' + BOOT.roomId;
  const SCALE_KEY = 'pb_aud_scale';
  const gate = document.getElementById('gate');
  const liveShell = document.getElementById('liveShell');
  const authForm = document.getElementById('authForm');
  const codeInput = document.getElementById('codeInput');
  const joinBtn = document.getElementById('joinBtn');
  const errMsg = document.getElementById('errMsg');
  const connDot = document.getElementById('connDot');
  const connText = document.getElementById('connText');
  const cardFrame = document.getElementById('cardFrame');
  const blackoutScreen = document.getElementById('blackoutScreen');
  const btnFontDown = document.getElementById('btnFontDown');
  const btnFontUp = document.getElementById('btnFontUp');
  const btnWake = document.getElementById('btnWake');

  let sessionToken = '';
  try { sessionToken = sessionStorage.getItem(SESS_KEY) || ''; } catch {}
  let scale = 1;
  try { const s = parseFloat(localStorage.getItem(SCALE_KEY) || '1'); if (s >= 0.85 && s <= 1.55) scale = s; } catch {}
  document.documentElement.style.setProperty('--scale', String(scale));

  function setScale(next) {
    scale = Math.max(0.85, Math.min(1.55, Math.round(next * 100) / 100));
    document.documentElement.style.setProperty('--scale', String(scale));
    try { localStorage.setItem(SCALE_KEY, String(scale)); } catch {}
  }
  btnFontDown.addEventListener('click', () => setScale(scale - 0.1));
  btnFontUp.addEventListener('click', () => setScale(scale + 0.1));

  // Wake Lock API (keeps phone gently awake during concert; auto-reacquires on visibilitychange)
  let wakeLock = null;
  let wakeWanted = true;
  async function requestWake() {
    if (!wakeWanted || !('wakeLock' in navigator)) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      btnWake.classList.add('on');
      btnWake.setAttribute('aria-pressed', 'true');
      btnWake.textContent = 'Awake ✓';
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
        if (!wakeWanted) {
          btnWake.classList.remove('on');
          btnWake.setAttribute('aria-pressed', 'false');
          btnWake.textContent = 'Screen Awake';
        }
      });
    } catch {}
  }
  btnWake.addEventListener('click', async () => {
    if (wakeLock) {
      wakeWanted = false;
      try { await wakeLock.release(); } catch {}
      wakeLock = null;
      btnWake.classList.remove('on');
      btnWake.setAttribute('aria-pressed', 'false');
      btnWake.textContent = 'Screen Awake';
    } else {
      wakeWanted = true;
      await requestWake();
    }
  });
  if (!('wakeLock' in navigator)) btnWake.style.display = 'none';

  // Safe DOM node builder for sanitized card HTML (ZERO innerHTML sinks!)
  const SAFE_TAGS = new Set(['P','BR','B','STRONG','I','EM','UL','OL','LI','BLOCKQUOTE']);
  function appendSafeHtml(container, html) {
    if (!html) return;
    const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    const root = doc.body.firstChild;
    if (!root) return;
    function cloneClean(node) {
      if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent || '');
      if (node.nodeType !== Node.ELEMENT_NODE) return null;
      const tag = node.tagName.toUpperCase();
      if (!SAFE_TAGS.has(tag)) {
        const frag = document.createDocumentFragment();
        for (const ch of node.childNodes) {
          const c = cloneClean(ch);
          if (c) frag.appendChild(c);
        }
        return frag;
      }
      const el = document.createElement(tag.toLowerCase());
      for (const ch of node.childNodes) {
        const c = cloneClean(ch);
        if (c) el.appendChild(c);
      }
      return el;
    }
    for (const ch of root.childNodes) {
      const c = cloneClean(ch);
      if (c) container.appendChild(c);
    }
  }

  function mk(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  let lastVisualSig = '';

  function renderState(st) {
    const isBlack = Boolean(st.blackout || st.stageMode === 'blackout');
    blackoutScreen.classList.toggle('on', isBlack);
    blackoutScreen.setAttribute('aria-hidden', String(!isBlack));

    const sig = JSON.stringify({
      m: st.stageMode,
      k: st.kicker,
      s: st.serialLabel,
      t: st.itemTitle,
      a: st.artist,
      ss: st.slideSubtitle,
      cov: st.coverAssetHash,
      c: st.card,
    });
    if (sig === lastVisualSig) return;
    lastVisualSig = sig;

    const theme = st.stageMode === 'card' && st.card ? ('theme-' + (st.card.theme || 'navy')) : 'theme-oak';
    cardFrame.className = 'card-frame ' + theme + ' fade';

    const frag = document.createDocumentFragment();
    if (st.stageMode === 'waiting') {
      frag.appendChild(mk('div', 'c-kicker', 'Concert Program'));
      frag.appendChild(mk('h1', 'c-head', st.programTitle || BOOT.programTitle));
      if (st.subtitle) frag.appendChild(mk('p', 'c-sub', st.subtitle));
      const meta = [st.eventDate || BOOT.eventDate, st.eventTime || BOOT.eventTime, st.venue || BOOT.venue].filter(Boolean).join(' · ');
      if (meta) frag.appendChild(mk('p', 'c-body', meta));
      if (st.presenterName) frag.appendChild(mk('p', 'c-caption', 'Presented by ' + st.presenterName));
      frag.appendChild(mk('div', 'waiting-badge', 'Waiting for concert to begin — cards will appear here automatically'));
    } else if (st.stageMode === 'card' && st.card) {
      const c = st.card;
      const kickerRow = mk('div', 'c-kicker');
      const leftTxt = [st.serialLabel, st.programTitle].filter(Boolean).join(' · ');
      kickerRow.appendChild(mk('span', '', leftTxt || 'Concert Card'));
      if (c.slideTotal > 1) kickerRow.appendChild(mk('span', '', 'Card ' + (c.slideIndex + 1) + ' of ' + c.slideTotal));
      frag.appendChild(kickerRow);
      if (c.imageAssetHash) {
        const pw = mk('div', 'c-photo-wrap');
        const img = document.createElement('img');
        img.className = 'c-photo';
        img.alt = c.imageCaption || c.headline || 'Concert card photo';
        img.src = '/assets/' + encodeURIComponent(BOOT.roomId) + '/' + encodeURIComponent(c.imageAssetHash);
        pw.appendChild(img);
        if (c.imageCaption) pw.appendChild(mk('div', 'c-caption', c.imageCaption));
        frag.appendChild(pw);
      }
      frag.appendChild(mk('h1', 'c-head', c.headline || st.itemTitle));
      if (st.artist && c.headline !== st.artist) frag.appendChild(mk('p', 'c-sub', st.artist));
      if (c.bodyHtml) {
        const bodyDiv = mk('div', 'c-body');
        appendSafeHtml(bodyDiv, c.bodyHtml);
        frag.appendChild(bodyDiv);
      }
      const foot = mk('div', 'c-foot');
      foot.appendChild(mk('span', '', st.itemTitle || ''));
      if (c.isSideCard) foot.appendChild(mk('span', '', 'Program Side Card'));
      frag.appendChild(foot);
    } else if (st.stageMode === 'lobby') {
      frag.appendChild(mk('div', 'c-kicker', st.kicker || 'Welcome'));
      if (st.coverAssetHash) {
        const pw = mk('div', 'c-photo-wrap');
        const img = document.createElement('img');
        img.className = 'c-photo';
        img.alt = st.programTitle || 'Concert cover';
        img.src = '/assets/' + encodeURIComponent(BOOT.roomId) + '/' + encodeURIComponent(st.coverAssetHash);
        pw.appendChild(img);
        frag.appendChild(pw);
      }
      frag.appendChild(mk('h1', 'c-head', st.programTitle || BOOT.programTitle));
      if (st.subtitle) frag.appendChild(mk('p', 'c-sub', st.subtitle));
      const meta = [st.eventDate || BOOT.eventDate, st.venue || BOOT.venue, st.presenterName ? ('Presented by ' + st.presenterName) : ''].filter(Boolean).join(' · ');
      if (meta) frag.appendChild(mk('p', 'c-body', meta));
    } else if (st.stageMode === 'curtain') {
      frag.appendChild(mk('div', 'c-kicker', st.kicker || 'Thank You for Attending'));
      frag.appendChild(mk('h1', 'c-head', st.programTitle || BOOT.programTitle));
      if (st.slideSubtitle) frag.appendChild(mk('p', 'c-sub', st.slideSubtitle));
      if (st.presenterName) frag.appendChild(mk('p', 'c-caption', 'Presented by ' + st.presenterName));
    } else if (st.stageMode === 'slide') {
      frag.appendChild(mk('div', 'c-kicker', st.kicker || 'Intermission'));
      frag.appendChild(mk('h1', 'c-head', st.itemTitle || st.programTitle));
      if (st.slideSubtitle) frag.appendChild(mk('p', 'c-sub', st.slideSubtitle));
    } else {
      const top = [st.serialLabel, st.programTitle].filter(Boolean).join(' · ');
      frag.appendChild(mk('div', 'c-kicker', st.kicker || top || 'Now Playing'));
      frag.appendChild(mk('h1', 'c-head', st.itemTitle || st.programTitle));
      if (st.artist) frag.appendChild(mk('p', 'c-sub', st.artist));
    }

    cardFrame.replaceChildren(frag);
    requestAnimationFrame(() => cardFrame.classList.remove('fade'));
  }

  let ws = null;
  let retryAttempt = 0;
  let retryTimer = null;
  let pingTimer = null;

  function setConn(state, text) {
    connDot.className = 'dot ' + (state === 'ok' ? 'ok' : state === 'err' ? 'err' : '');
    connText.textContent = text;
  }

  function showGateError(msg) {
    errMsg.textContent = msg;
    errMsg.classList.add('show');
  }

  function enterLive() {
    gate.style.display = 'none';
    liveShell.classList.add('active');
    requestWake();
    connectWs();
  }

  function backToGate(reason) {
    try { sessionStorage.removeItem(SESS_KEY); } catch {}
    sessionToken = '';
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    if (ws) { try { ws.close(); } catch {} ws = null; }
    liveShell.classList.remove('active');
    gate.style.display = 'flex';
    if (reason) showGateError(reason);
  }

  function scheduleReconnect() {
    if (!sessionToken || retryTimer) return;
    const base = Math.min(15000, 1000 * Math.pow(2, Math.min(retryAttempt, 4)));
    const jitter = Math.round(Math.random() * 500);
    retryAttempt++;
    setConn('warn', 'Reconnecting…');
    retryTimer = setTimeout(() => { retryTimer = null; connectWs(); }, base + jitter);
  }

  function connectWs() {
    if (!sessionToken) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(proto + '//' + location.host + '/ws');
    ws.addEventListener('open', () => {
      retryAttempt = 0;
      ws.send(JSON.stringify({ type: 'auth', role: 'guest', roomId: BOOT.roomId, sessionToken }));
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
      }, 20000);
    });
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'authed') {
        setConn('ok', 'Live Cards Synced');
      } else if (msg.type === 'state' && msg.state) {
        setConn(msg.state.hostConnected ? 'ok' : 'warn', msg.state.hostConnected ? 'Live Concert Synced' : 'Waiting for Concert');
        renderState(msg.state);
      } else if (msg.type === 'roomEnded') {
        backToGate(msg.message || 'This concert has ended. Thank you for attending!');
      } else if (msg.type === 'error') {
        if (msg.code === 'UNAUTHORIZED' || msg.code === 'CODE_ROTATED' || msg.code === 'ROOM_NOT_FOUND' || msg.code === 'ROOM_FULL') {
          backToGate(msg.message || 'Please re-enter the concert code.');
        }
      }
    });
    ws.addEventListener('close', (ev) => {
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      ws = null;
      if (ev.code === 4003 || ev.code === 4004 || ev.code === 4008 || ev.code === 4010) return;
      scheduleReconnect();
    });
    ws.addEventListener('error', () => {});
  }

  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    errMsg.classList.remove('show');
    const code = (codeInput.value || '').trim();
    if (!code) return;
    joinBtn.disabled = true;
    try {
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: BOOT.roomId, code }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showGateError(data.error || 'Could not join concert.');
        return;
      }
      sessionToken = data.sessionToken;
      try { sessionStorage.setItem(SESS_KEY, sessionToken); } catch {}
      enterLive();
    } catch {
      showGateError('Could not reach concert server. Check your mobile signal and try again.');
    } finally {
      joinBtn.disabled = false;
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && sessionToken) {
      requestWake();
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        retryAttempt = 0;
        connectWs();
      }
    }
  });
  window.addEventListener('online', () => {
    if (sessionToken) { retryAttempt = 0; connectWs(); }
  });

  if (sessionToken) enterLive();
})();
</script>
</body>
</html>`;
}

// =========================================================================
// 2. DAD'S FULL 1:1 OPERATOR PHONE REMOTE (/r/:roomId)
// =========================================================================
export function renderOperatorPage(room: RelayRoomRecord, nonce: string): string {
  const bootstrapJson = JSON.stringify({
    roomId: room.roomId,
    programTitle: room.programTitle,
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="theme-color" content="#1b1410" />
<title>${escHtml(room.programTitle)} — Operator Remote</title>
<style nonce="${nonce}">
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;min-height:100dvh;background:#1b1410;color:#f7efe2;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
  .gate{min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:20px}
  .gate-card{width:100%;max-width:420px;background:#261b14;border:2px solid #c99d52;border-radius:20px;padding:26px 22px;text-align:center}
  .kicker{font-size:0.78rem;letter-spacing:0.14em;text-transform:uppercase;color:#f3c778;font-weight:800;margin-bottom:8px}
  .gate-title{margin:0 0 8px;font-family:Georgia,serif;font-size:1.55rem;color:#fff8ec}
  .pin-input{width:100%;padding:14px;font-size:1.5rem;font-weight:800;letter-spacing:0.25em;text-align:center;border-radius:14px;border:2px solid #c99d52;background:#140e0a;color:#fff8ec;margin:14px 0 12px}
  .btn-login{width:100%;padding:15px;border:none;border-radius:14px;background:#256b45;color:#fff;font-size:1.1rem;font-weight:800;cursor:pointer;min-height:54px}
  .err-msg{margin-top:10px;color:#ffb4a9;background:rgba(160,36,36,0.28);border:1px solid rgba(255,150,140,0.45);border-radius:10px;padding:10px;font-size:0.92rem;display:none}
  .err-msg.show{display:block}

  .app{display:none;max-width:600px;margin:0 auto;padding:12px 14px 28px;flex-direction:column;gap:12px}
  .app.active{display:flex}
  .status-strip{display:flex;flex-wrap:wrap;gap:6px;justify-content:space-between;align-items:center}
  .pill{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;background:#2b1f17;border:1px solid #594333;font-size:0.82rem;font-weight:700;color:#e6d4ba}
  .pill.ok{border-color:#34c759;color:#a8f0bc}
  .pill.warn{border-color:#e3b863;color:#f8dfa4}
  .head{background:#261b14;border:1.5px solid #c99d52;border-radius:16px;padding:12px 14px}
  .prog{font-size:0.78rem;text-transform:uppercase;letter-spacing:0.1em;color:#e3b863;font-weight:800}
  .now{font-size:clamp(1.2rem,1rem + 1.5vw,1.5rem);font-weight:800;margin:4px 0 3px;line-height:1.22}
  .sub{font-size:0.92rem;color:#d6c4ae;font-weight:600}
  .eta{font-size:0.9rem;color:#f3c778;font-weight:700;margin-top:4px}
  .cue{margin-top:8px;background:#3a2815;border:1px solid #c99d52;border-radius:10px;padding:8px 10px;font-size:0.88rem;color:#fde6b0;display:none}
  .cue.show{display:block}

  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}
  button.ctrl{border:2px solid #8a6c48;border-radius:14px;padding:14px 10px;font-size:1rem;font-weight:800;color:#fff8ee;background:#38261b;cursor:pointer;touch-action:manipulation;min-height:60px;line-height:1.2}
  button.ctrl:active{transform:scale(0.97)}
  button.ctrl:disabled{opacity:0.45;cursor:default}
  button.ctrl.play{background:#1f6840;border-color:#49b879;font-size:1.22rem;min-height:78px}
  button.ctrl.play.active{background:#25804d;box-shadow:0 0 0 3px rgba(73,184,121,0.35)}
  button.ctrl.pause{background:#6e4214;border-color:#e3b863;font-size:1.22rem;min-height:78px}
  button.ctrl.pause.active{background:#945819;box-shadow:0 0 0 3px rgba(243,199,120,0.4)}
  button.ctrl.black.active{background:#090909;border-color:#f3c778;color:#f3c778}
  button.ctrl.on{background:#4f3320;border-color:#f3c778;color:#fde6b0}
  button.ctrl.danger{background:#6b1e28;border-color:#c95b67}
  button.ctrl.sm{min-height:46px;padding:10px 8px;font-size:0.9rem}
  .hidden{display:none!important}

  .notes{background:#261b14;border:1.5px solid #594333;border-left:4px solid #e3b863;border-radius:14px;padding:12px 14px}
  .notes h3{margin:0 0 6px;font-size:0.8rem;text-transform:uppercase;color:#e3b863;letter-spacing:0.08em}
  .notes p{margin:0;font-size:1.06rem;line-height:1.5;white-space:pre-wrap}
  .next{text-align:center;font-size:0.92rem;color:#d6c4ae;font-weight:700}

  details.panel{background:#241913;border:1.5px solid #594333;border-radius:14px;padding:10px 12px}
  details.panel summary{cursor:pointer;font-weight:800;color:#e3b863;font-size:0.95rem}
  .jump-list{display:flex;flex-direction:column;gap:6px;margin-top:10px;max-height:240px;overflow-y:auto}
  .jump-item{text-align:left;padding:10px 12px;border-radius:10px;border:1px solid #594333;background:#31231a;color:#f7efe2;font-size:0.92rem;font-weight:700;cursor:pointer}
  .jump-item.cur{border-color:#f3c778;background:#4b331d;color:#fff8ec}

  .lock-bar{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 12px;border-radius:12px;background:#2b1f17;border:1px solid #594333}
  .lock-bar.locked{border-color:#f3c778;background:#3a2815}
  .toast{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:#110c09;border:1.5px solid #e3b863;color:#fff8ec;padding:10px 16px;border-radius:12px;font-weight:700;font-size:0.9rem;z-index:30;display:none;max-width:92vw;text-align:center}
  .toast.show{display:block}
</style>
</head>
<body>
  <section class="gate" id="gate" data-operator-gate="1">
    <div class="gate-card">
      <div class="kicker">Private Operator Remote</div>
      <h1 class="gate-title">${escHtml(room.programTitle)}</h1>
      <p class="sub">Enter your private 6-digit Operator PIN</p>
      <form id="authForm">
        <input class="pin-input" id="pinInput" type="password" inputmode="numeric" autocomplete="one-time-code" maxlength="12" placeholder="••••••" aria-label="6-Digit Operator PIN" required />
        <button class="btn-login" id="loginBtn" type="submit">Unlock Operator Controls</button>
        <div class="err-msg" id="errMsg" role="alert"></div>
      </form>
    </div>
  </section>

  <main class="app" id="app" data-operator-live="1">
    <div class="status-strip">
      <span class="pill" id="pillHost">Laptop SIM: Checking…</span>
      <span class="pill" id="pillAudience" data-op-audience-count="1">Audience: 0 / ${room.maxAudience}</span>
    </div>

    <div class="lock-bar" id="lockBar">
      <span id="lockLabel" style="font-size:0.88rem;font-weight:700">Controls Active</span>
      <button type="button" class="ctrl sm" id="btnLock" style="min-width:132px">🔒 Pocket Lock</button>
    </div>

    <section class="head">
      <div class="prog" id="prog">${escHtml(room.programTitle)}</div>
      <div class="now" id="now" data-op-now="1">Connecting to Concert Mode…</div>
      <div class="sub" id="sub"></div>
      <div class="eta" id="eta"></div>
      <div class="cue" id="cue"></div>
    </section>

    <div class="grid2">
      <button type="button" class="ctrl play" id="btnPlay" data-op-cmd="play">▶ PLAY</button>
      <button type="button" class="ctrl pause" id="btnPause" data-op-cmd="pause">⏸ PAUSE</button>
    </div>

    <div class="grid3">
      <button type="button" class="ctrl" id="btnPrev" data-op-cmd="prev">⏮ Prev</button>
      <button type="button" class="ctrl" id="btnBack5" data-op-cmd="back5">↺ -5s</button>
      <button type="button" class="ctrl" id="btnNext" data-op-cmd="next">Next ⏭</button>
    </div>

    <div class="grid2">
      <button type="button" class="ctrl black" id="btnBlackout" data-op-cmd="blackout">■ Black Screen</button>
      <button type="button" class="ctrl" id="btnFullscreen" data-op-cmd="fullscreen">⤢ Full Screen</button>
    </div>

    <div class="grid2">
      <button type="button" class="ctrl sm hidden" id="btnSideCard" data-op-cmd="sideCard">Hide Card ›</button>
      <button type="button" class="ctrl sm hidden" id="btnTitleBar" data-op-cmd="titleBar">Title Bar: On</button>
      <button type="button" class="ctrl sm hidden" id="btnPrevCard" data-op-cmd="prevCard">◀ Prev Card</button>
      <button type="button" class="ctrl sm hidden" id="btnNextCard" data-op-cmd="nextCard">Next Card ▶</button>
      <button type="button" class="ctrl sm hidden" id="btnSoundCheck" data-op-cmd="soundCheck">Sound Check</button>
      <button type="button" class="ctrl sm hidden" id="btnLobbyMusic" data-op-cmd="lobbyMusic">Lobby Music</button>
    </div>

    <div class="grid2">
      <button type="button" class="ctrl sm" id="btnWait" data-op-cmd="waitBetween">Wait After Piece: Off</button>
      <button type="button" class="ctrl sm danger" id="btnExit" data-op-cmd="exit">Exit Concert…</button>
    </div>

    <section class="notes hidden" id="notesBox" data-op-notes="1">
      <h3>My Private Speaking Notes</h3>
      <p id="notesText"></p>
    </section>

    <div class="next" id="nextUp"></div>

    <details class="panel" id="jumpPanel">
      <summary>Jump to Any Segment</summary>
      <div class="jump-list" id="jumpList"></div>
    </details>
  </main>

  <div class="toast" id="toast" role="status"></div>

<script nonce="${nonce}">
(function(){
  const BOOT = ${bootstrapJson};
  const SESS_KEY = 'pb_op_sess_' + BOOT.roomId;
  const gate = document.getElementById('gate');
  const app = document.getElementById('app');
  const authForm = document.getElementById('authForm');
  const pinInput = document.getElementById('pinInput');
  const loginBtn = document.getElementById('loginBtn');
  const errMsg = document.getElementById('errMsg');
  const pillHost = document.getElementById('pillHost');
  const pillAudience = document.getElementById('pillAudience');
  const lockBar = document.getElementById('lockBar');
  const lockLabel = document.getElementById('lockLabel');
  const btnLock = document.getElementById('btnLock');
  const nowEl = document.getElementById('now');
  const subEl = document.getElementById('sub');
  const etaEl = document.getElementById('eta');
  const cueEl = document.getElementById('cue');
  const btnPlay = document.getElementById('btnPlay');
  const btnPause = document.getElementById('btnPause');
  const btnPrev = document.getElementById('btnPrev');
  const btnBack5 = document.getElementById('btnBack5');
  const btnNext = document.getElementById('btnNext');
  const btnBlackout = document.getElementById('btnBlackout');
  const btnFullscreen = document.getElementById('btnFullscreen');
  const btnSideCard = document.getElementById('btnSideCard');
  const btnTitleBar = document.getElementById('btnTitleBar');
  const btnPrevCard = document.getElementById('btnPrevCard');
  const btnNextCard = document.getElementById('btnNextCard');
  const btnSoundCheck = document.getElementById('btnSoundCheck');
  const btnLobbyMusic = document.getElementById('btnLobbyMusic');
  const btnWait = document.getElementById('btnWait');
  const btnExit = document.getElementById('btnExit');
  const notesBox = document.getElementById('notesBox');
  const notesText = document.getElementById('notesText');
  const nextUp = document.getElementById('nextUp');
  const jumpList = document.getElementById('jumpList');
  const toastEl = document.getElementById('toast');

  let sessionToken = '';
  try { sessionToken = sessionStorage.getItem(SESS_KEY) || ''; } catch {}
  let ws = null;
  let retryAttempt = 0;
  let retryTimer = null;
  let pingTimer = null;
  let locked = false;
  let exitArmedUntil = 0;
  let toastTimer = null;
  let renderedSegmentsSig = '';

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  function fmt(s) {
    s = Math.max(0, Math.round(s || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  const actionButtons = [btnPlay, btnPause, btnPrev, btnBack5, btnNext, btnBlackout, btnFullscreen, btnSideCard, btnTitleBar, btnPrevCard, btnNextCard, btnSoundCheck, btnLobbyMusic, btnWait, btnExit];
  function applyLockUi() {
    lockBar.classList.toggle('locked', locked);
    lockLabel.textContent = locked ? '🔒 Buttons Locked (Safe in Pocket)' : 'Controls Active';
    btnLock.textContent = locked ? '🔓 Unlock Buttons' : '🔒 Pocket Lock';
    for (const b of actionButtons) b.disabled = locked;
  }
  btnLock.addEventListener('click', () => {
    locked = !locked;
    applyLockUi();
  });

  function sendCmd(action, index) {
    if (locked) return;
    if (action === 'exit') {
      const now = Date.now();
      if (now > exitArmedUntil) {
        exitArmedUntil = now + 4500;
        btnExit.textContent = 'Tap Again to Exit!';
        showToast('Tap Exit Concert once more within 4 seconds to confirm.');
        setTimeout(() => { if (Date.now() >= exitArmedUntil) btnExit.textContent = 'Exit Concert…'; }, 4600);
        return;
      }
      exitArmedUntil = 0;
      btnExit.textContent = 'Exit Concert…';
    }
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      showToast('Reconnecting to relay — please tap again in a second.');
      connectWs();
      return;
    }
    const cmdId = 'op_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5);
    ws.send(JSON.stringify({ type: 'cmd', cmdId, action, ...(index !== undefined ? { index } : {}) }));
  }

  for (const btn of actionButtons) {
    const act = btn.getAttribute('data-op-cmd');
    if (act) btn.addEventListener('click', () => sendCmd(act));
  }

  function applyState(st) {
    pillHost.textContent = st.hostConnected ? 'Laptop SIM: Connected ✓' : 'Laptop SIM: Reconnecting…';
    pillHost.className = 'pill ' + (st.hostConnected ? 'ok' : 'warn');
    pillAudience.textContent = 'Audience: ' + (st.audienceCount || 0) + ' / ' + (st.maxAudience || 50);

    nowEl.textContent = (st.serialLabel ? st.serialLabel + '. ' : '') + (st.itemTitle || 'Ready');
    const clockParts = [st.artist, st.durationSec > 0 ? (fmt(st.elapsedSec) + ' / ' + fmt(st.durationSec)) : ''].filter(Boolean);
    subEl.textContent = clockParts.join(' · ');
    etaEl.textContent = st.estimatedFinishLabel || '';
    etaEl.style.display = st.estimatedFinishLabel ? 'block' : 'none';

    if (st.pauseCueBanner) {
      cueEl.textContent = st.pauseCueBanner;
      cueEl.classList.add('show');
    } else {
      cueEl.classList.remove('show');
    }

    const paused = !st.playing || st.isAutoPaused;
    btnPlay.textContent = st.stageMode === 'lobby' ? '▶ BEGIN' : (st.isAutoPaused ? '▶ CONTINUE' : '▶ PLAY');
    btnPlay.classList.toggle('active', !paused);
    btnPause.textContent = paused ? '⏸ PAUSED' : '⏸ PAUSE';
    btnPause.classList.toggle('active', paused);

    btnBlackout.textContent = st.blackout ? '☀ Restore Screen' : '■ Black Screen';
    btnBlackout.classList.toggle('active', Boolean(st.blackout));

    btnFullscreen.textContent = st.fullScreen ? '⤡ Exit Full Screen' : '⤢ Full Screen';
    btnFullscreen.classList.toggle('on', Boolean(st.fullScreen));

    btnSideCard.classList.toggle('hidden', !st.hasVideoSideCards);
    if (st.hasVideoSideCards) {
      btnSideCard.textContent = st.showSideCard ? 'Hide Card ›' : '‹ Side Card';
      btnSideCard.classList.toggle('on', Boolean(st.showSideCard));
    }

    btnTitleBar.classList.toggle('hidden', !st.isVideo);
    if (st.isVideo) {
      btnTitleBar.textContent = st.showVideoTitleBar ? 'Title Bar: On' : 'Title Bar: Off';
      btnTitleBar.classList.toggle('on', Boolean(st.showVideoTitleBar));
    }

    btnPrevCard.classList.toggle('hidden', !st.hasManualCards);
    btnNextCard.classList.toggle('hidden', !st.hasManualCards);

    const onLobby = st.currentIndex === -1;
    btnSoundCheck.classList.toggle('hidden', !onLobby && !st.soundCheckActive);
    btnSoundCheck.textContent = st.soundCheckActive ? 'Stop Sound Check' : 'Sound Check';
    btnSoundCheck.classList.toggle('on', Boolean(st.soundCheckActive));

    btnLobbyMusic.classList.toggle('hidden', !(onLobby && st.hasLobbyMusic));
    btnLobbyMusic.textContent = st.lobbyMusicPlaying ? 'Pause Lobby Music' : 'Play Lobby Music';
    btnLobbyMusic.classList.toggle('on', Boolean(st.lobbyMusicPlaying));

    btnWait.textContent = st.waitBetween ? 'Wait After Piece: On' : 'Wait After Piece: Off';
    btnWait.classList.toggle('on', Boolean(st.waitBetween));

    if (st.speakingNotes && st.speakingNotes.trim()) {
      notesBox.classList.remove('hidden');
      notesText.textContent = st.speakingNotes;
    } else {
      notesBox.classList.add('hidden');
    }
    nextUp.textContent = st.nextItemTitle ? ('Up Next: ' + st.nextItemTitle) : '';

    const segs = Array.isArray(st.segments) ? st.segments : [];
    const sig = JSON.stringify(segs) + '|' + st.currentIndex;
    if (sig !== renderedSegmentsSig) {
      renderedSegmentsSig = sig;
      const frag = document.createDocumentFragment();
      for (const s of segs) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'jump-item' + (s.index === st.currentIndex ? ' cur' : '');
        b.textContent = (s.serial ? s.serial + '. ' : '') + s.title;
        b.addEventListener('click', () => sendCmd('jump', s.index));
        frag.appendChild(b);
      }
      jumpList.replaceChildren(frag);
    }
  }

  function showGateError(msg) {
    errMsg.textContent = msg;
    errMsg.classList.add('show');
  }

  function enterApp() {
    gate.style.display = 'none';
    app.classList.add('active');
    applyLockUi();
    connectWs();
  }

  function backToGate(reason) {
    try { sessionStorage.removeItem(SESS_KEY); } catch {}
    sessionToken = '';
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    if (ws) { try { ws.close(); } catch {} ws = null; }
    app.classList.remove('active');
    gate.style.display = 'flex';
    if (reason) showGateError(reason);
  }

  function scheduleReconnect() {
    if (!sessionToken || retryTimer) return;
    const base = Math.min(15000, 1000 * Math.pow(2, Math.min(retryAttempt, 4)));
    retryAttempt++;
    pillHost.textContent = 'Relay Reconnecting…';
    pillHost.className = 'pill warn';
    retryTimer = setTimeout(() => { retryTimer = null; connectWs(); }, base + Math.round(Math.random() * 400));
  }

  function connectWs() {
    if (!sessionToken) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(proto + '//' + location.host + '/ws');
    ws.addEventListener('open', () => {
      retryAttempt = 0;
      ws.send(JSON.stringify({ type: 'auth', role: 'operator', roomId: BOOT.roomId, sessionToken }));
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
      }, 20000);
    });
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'state' && msg.state) {
        applyState(msg.state);
      } else if (msg.type === 'cmdAck' && !msg.ok && msg.error) {
        showToast(msg.error);
      } else if (msg.type === 'roomEnded') {
        backToGate(msg.message || 'Concert session ended.');
      } else if (msg.type === 'error') {
        if (msg.code === 'UNAUTHORIZED' || msg.code === 'PIN_ROTATED' || msg.code === 'ROOM_NOT_FOUND') {
          backToGate(msg.message || 'Please re-enter Operator PIN.');
        }
      }
    });
    ws.addEventListener('close', (ev) => {
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      ws = null;
      if (ev.code === 4003 || ev.code === 4004 || ev.code === 4010) return;
      scheduleReconnect();
    });
    ws.addEventListener('error', () => {});
  }

  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    errMsg.classList.remove('show');
    const pin = (pinInput.value || '').trim();
    if (!pin) return;
    loginBtn.disabled = true;
    try {
      const res = await fetch('/api/auth/operator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: BOOT.roomId, pin }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showGateError(data.error || 'Incorrect Operator PIN.');
        return;
      }
      sessionToken = data.sessionToken;
      try { sessionStorage.setItem(SESS_KEY, sessionToken); } catch {}
      enterApp();
    } catch {
      showGateError('Could not reach concert server. Check mobile signal and try again.');
    } finally {
      loginBtn.disabled = false;
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && sessionToken && (!ws || ws.readyState !== WebSocket.OPEN)) {
      retryAttempt = 0;
      connectWs();
    }
  });
  window.addEventListener('online', () => {
    if (sessionToken) { retryAttempt = 0; connectWs(); }
  });

  if (sessionToken) enterApp();
})();
</script>
</body>
</html>`;
}
