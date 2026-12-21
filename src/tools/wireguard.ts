// WireGuard Config Generator (potentials #27) — Software, PC only.
// Generates authentic RFC 7748 X25519 keypairs and 256-bit PresharedKeys using libsodium.js (official libsodium 1.0.22
// WASM already on the site), builds valid server (wg0.conf) + multi-peer client .conf files with optional IPv6 ULA and
// iptables/nftables NAT hooks, renders scannable QR codes for the WireGuard phone app (zxing-cpp via qrdraw.ts), zips
// the whole bundle (fflate), and includes a standalone keypair / `wg pubkey` derivation utility.
// Zero heavy assets fetched on tab open; everything runs locally on this computer.
import {
  h, card, button, segmented, toggle, field, input, select, textarea, note, clear, copy,
  downloadBlob, errMsg, type Mount,
} from '../ui';
import type { StreamCrypto } from '../wasm/libsodium';
import {
  generateBundle, genKeypair, genPsk, derivePublicKey,
  type GeneratedBundle, type NatMode, type TunnelMode,
} from '../lib/wireguard';
import './wireguard.css';

export const mount: Mount = (root) => {
  let sod: StreamCrypto | null = null;
  let gone = false;
  let bundle: GeneratedBundle | null = null;
  const loadSod = async () => (sod ||= await (await import('../wasm/libsodium')).libsodium());

  // ---- Card 1: VPN Configuration ----
  const endpointIn = input({ value: 'vpn.example.com', placeholder: 'vpn.example.com or 203.0.113.10', attrs: { class: 'input', 'aria-label': 'Server public endpoint host' } }) as HTMLInputElement;
  const portIn = input({ type: 'number', value: 51820, min: 1, max: 65535, step: 1, attrs: { class: 'input wg-num', 'aria-label': 'Server listen port' } }) as HTMLInputElement;
  const subnet4In = input({ value: '10.8.0.0/24', placeholder: '10.8.0.0/24', attrs: { class: 'input mono', 'aria-label': 'IPv4 VPN subnet (CIDR)' } }) as HTMLInputElement;
  const subnet6In = input({ value: '', placeholder: 'Optional e.g. fd42:42:42::/64', attrs: { class: 'input mono', 'aria-label': 'IPv6 ULA prefix (optional)' } }) as HTMLInputElement;
  const dnsIn = input({ value: '1.1.1.1, 1.0.0.1', placeholder: '1.1.1.1, 9.9.9.9 (blank = none)', attrs: { class: 'input mono', 'aria-label': 'Client DNS servers' } }) as HTMLInputElement;
  const mtuIn = input({ type: 'number', value: '', min: 1280, max: 1500, step: 1, placeholder: 'Auto (1420)', attrs: { class: 'input wg-num', 'aria-label': 'MTU (optional)' } }) as HTMLInputElement;
  const keepaliveIn = input({ type: 'number', value: 25, min: 0, max: 65535, step: 1, attrs: { class: 'input wg-num', 'aria-label': 'PersistentKeepalive seconds' } }) as HTMLInputElement;
  const wanIn = input({ value: 'eth0', placeholder: 'eth0', attrs: { class: 'input mono', 'aria-label': 'Server WAN interface' } }) as HTMLInputElement;
  const ifaceIn = input({ value: 'wg0', placeholder: 'wg0', attrs: { class: 'input mono', 'aria-label': 'WireGuard interface name' } }) as HTMLInputElement;
  const peersIn = input({ value: 'phone, laptop', placeholder: 'phone, laptop, tablet', attrs: { class: 'input', 'aria-label': 'Client peer names (comma-separated)' } }) as HTMLInputElement;

  let tunnelMode: TunnelMode = 'full';
  const customAllowedIn = input({ value: '10.8.0.0/24, 192.168.1.0/24', placeholder: '10.8.0.0/24, 192.168.1.0/24', attrs: { class: 'input mono', 'aria-label': 'Custom AllowedIPs' } }) as HTMLInputElement;
  const customAllowedField = field('Custom AllowedIPs', customAllowedIn);
  customAllowedField.hidden = true;

  const tunnelSeg = segmented<TunnelMode>(
    [['full', 'Full tunnel (all traffic)'], ['split', 'Split tunnel (VPN subnet only)'], ['custom', 'Custom CIDRs']],
    tunnelMode,
    (v) => { tunnelMode = v; customAllowedField.hidden = v !== 'custom'; },
  );

  let natMode: NatMode = 'iptables';
  const natSel = select<NatMode>(
    [['iptables', 'Linux iptables NAT (PostUp/PostDown)'], ['nftables', 'Linux nftables NAT'], ['none', 'None (no PostUp/PostDown)']],
    natMode,
    (v) => { natMode = v; },
    'Server NAT rules',
  );

  let usePsk = true;
  const pskTog = toggle('Add per-peer PresharedKey (extra post-quantum symmetric security)', usePsk, (v) => { usePsk = v; });

  const genBtn = button('Generate keys & configs', () => void doGenerate(), { variant: 'primary', icon: 'KeyRound' });
  const zipBtn = button('Download all (.zip)', () => void doZip(), { icon: 'Download', disabled: true });
  const statusBox = h('div', { class: 'wg-status', role: 'status', 'aria-live': 'polite' });
  const resultsBox = h('div', { class: 'wg-results' });

  // ---- Card 2: Quick Keypair & `wg pubkey` Tool ----
  const keyPrivIn = input({ placeholder: 'Paste a 44-char WireGuard private key or click New keypair', attrs: { class: 'input mono', 'aria-label': 'WireGuard private key' } }) as HTMLInputElement;
  const keyPubOut = input({ attrs: { class: 'input mono', readonly: true, 'aria-label': 'Derived WireGuard public key' } }) as HTMLInputElement;
  const keyPskOut = input({ attrs: { class: 'input mono', readonly: true, 'aria-label': 'Generated PresharedKey' } }) as HTMLInputElement;
  const keyStatus = h('div', { class: 'wg-status', role: 'status', 'aria-live': 'polite' });

  const newKpBtn = button('New keypair + PSK', async () => {
    clear(keyStatus);
    try {
      const s = await loadSod();
      if (gone) return;
      const kp = genKeypair(s);
      keyPrivIn.value = kp.privateKey;
      keyPubOut.value = kp.publicKey;
      keyPskOut.value = genPsk(s);
    } catch (e) { clear(keyStatus).append(note(errMsg(e), 'err')); }
  }, { icon: 'RefreshCw', small: true });

  const deriveBtn = button('Derive public key', async () => {
    clear(keyStatus);
    try {
      const s = await loadSod();
      if (gone) return;
      keyPubOut.value = derivePublicKey(s, keyPrivIn.value);
      clear(keyStatus).append(note('Derived exact Curve25519 (X25519) public key.', 'ok'));
    } catch (e) { keyPubOut.value = ''; clear(keyStatus).append(note(errMsg(e), 'err')); }
  }, { icon: 'KeyRound', small: true });

  // ---- Actions ----
  async function doGenerate() {
    clear(statusBox);
    clear(resultsBox);
    bundle = null;
    zipBtn.disabled = true;
    try {
      const s = await loadSod();
      if (gone) return;
      const peerNames = peersIn.value.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
      const mtuVal = mtuIn.value.trim() === '' ? null : Number(mtuIn.value);
      bundle = generateBundle(s, {
        endpoint: endpointIn.value,
        listenPort: Number(portIn.value),
        subnet4: subnet4In.value,
        subnet6: subnet6In.value,
        dns: dnsIn.value,
        mtu: mtuVal,
        keepalive: Number(keepaliveIn.value) || 0,
        tunnelMode,
        customAllowedIps: customAllowedIn.value,
        usePsk,
        natMode,
        wanIface: wanIn.value,
        ifaceName: ifaceIn.value,
        peerNames,
      });
    } catch (e) {
      statusBox.append(note(errMsg(e), 'err'));
      return;
    }

    zipBtn.disabled = false;
    statusBox.append(note(`Generated ${bundle.server.filename} + ${bundle.peers.length} client ${bundle.peers.length === 1 ? 'config' : 'configs'} with fresh X25519 keys${usePsk ? ' & per-peer PresharedKeys' : ''}.`, 'ok'));
    for (const w of bundle.warnings) statusBox.append(note(w, 'info'));

    // Server config block
    const srvTa = textarea({ rows: 12, readonly: true, mono: true, value: bundle.server.conf });
    srvTa.setAttribute('aria-label', `Server config ${bundle.server.filename}`);
    resultsBox.append(
      h('div', { class: 'wg-conf-card' },
        h('div', { class: 'wg-conf-head' },
          h('div', null,
            h('strong', null, `Server: ${bundle.server.filename}`),
            h('div', { class: 'muted small mono' }, `PublicKey: ${bundle.server.publicKey}`),
          ),
          h('div', { class: 'wg-conf-btns' },
            button('Copy', async () => { await copy(bundle!.server.conf); clear(statusBox).append(note(`Copied ${bundle!.server.filename}.`, 'ok')); }, { icon: 'Copy', small: true }),
            button(`Save ${bundle.server.filename}`, () => downloadBlob(new Blob([bundle!.server.conf], { type: 'text/plain;charset=utf-8' }), bundle!.server.filename), { icon: 'Download', small: true }),
          ),
        ),
        srvTa,
      ),
    );

    // Peer config cards with lazy scannable QR codes for the WireGuard mobile app
    for (const peer of bundle.peers) {
      const qrWrap = h('div', { class: 'wg-qr-wrap', hidden: true });
      const qrImg = h('div', { class: 'wg-qr', role: 'img', 'aria-label': `WireGuard QR code for ${peer.name}` });
      let cachedSvg = '';
      const dlQrBtn = button('Save QR (PNG)', async () => {
        if (!cachedSvg) return;
        const { svgToPng } = await import('../lib/qrdraw');
        downloadBlob(await svgToPng(cachedSvg, 1024), `${peer.name}-wireguard-qr.png`);
      }, { icon: 'Download', small: true });
      qrWrap.append(qrImg, dlQrBtn);

      const qrBtn = button('Show QR for phone app', async () => {
        if (!qrWrap.hidden) { qrWrap.hidden = true; qrBtn.setLabel('Show QR for phone app'); return; }
        qrWrap.hidden = false;
        qrBtn.setLabel('Hide QR');
        if (!cachedSvg) {
          qrImg.textContent = 'Generating QR…';
          try {
            const { qrSvg } = await import('../lib/qrdraw');
            const svg = await qrSvg(peer.conf);
            if (!gone) { cachedSvg = svg; qrImg.innerHTML = svg; }
          } catch (e) { qrImg.textContent = errMsg(e); }
        }
      }, { icon: 'QrCode', small: true });

      const peerTa = textarea({ rows: 10, readonly: true, mono: true, value: peer.conf });
      peerTa.setAttribute('aria-label', `Client config ${peer.filename}`);
      resultsBox.append(
        h('div', { class: 'wg-conf-card' },
          h('div', { class: 'wg-conf-head' },
            h('div', null,
              h('strong', null, `Client: ${peer.filename}`),
              h('div', { class: 'muted small mono' }, `${peer.ip4}${peer.ip6 ? ` · ${peer.ip6}` : ''}`),
            ),
            h('div', { class: 'wg-conf-btns' },
              button('Copy', async () => { await copy(peer.conf); clear(statusBox).append(note(`Copied ${peer.filename}.`, 'ok')); }, { icon: 'Copy', small: true }),
              button(`Save ${peer.filename}`, () => downloadBlob(new Blob([peer.conf], { type: 'text/plain;charset=utf-8' }), peer.filename), { icon: 'Download', small: true }),
              qrBtn,
            ),
          ),
          h('div', { class: 'wg-peer-body' }, peerTa, qrWrap),
        ),
      );
    }
  }

  async function doZip() {
    if (!bundle) return;
    const { zipSync, strToU8 } = await import('fflate');
    const files: Record<string, Uint8Array> = {
      [bundle.server.filename]: strToU8(bundle.server.conf),
    };
    for (const p of bundle.peers) files[p.filename] = strToU8(p.conf);
    const zipped = zipSync(files, { level: 6 });
    downloadBlob(new Blob([new Uint8Array(zipped)], { type: 'application/zip' }), 'wireguard-configs.zip');
  }

  root.append(
    card('WireGuard Server & Peer Configs',
      h('div', { class: 'wg-grid' },
        field('Server public endpoint (host or IP)', endpointIn),
        field('Listen port (UDP)', portIn),
        field('IPv4 VPN subnet (CIDR)', subnet4In),
        field('IPv6 ULA prefix (optional)', subnet6In),
        field('Client peer names (comma-separated)', peersIn, 'Server gets .1; peers get .2, .3, …'),
        field('Client DNS', dnsIn),
        field('PersistentKeepalive (s)', keepaliveIn, '25 s keeps NAT holes open; 0 omits'),
        field('MTU (optional)', mtuIn, 'Blank = WireGuard default (1420)'),
        field('Server NAT rules', natSel),
        field('Server WAN interface', wanIn, 'Used in NAT PostUp/PostDown'),
        field('WireGuard interface name', ifaceIn),
      ),
      h('div', { class: 'wg-route-row' }, field('Client traffic routing', tunnelSeg), customAllowedField),
      h('div', { class: 'wg-psk-row' }, pskTog),
      h('div', { class: 'wg-actions' }, genBtn, zipBtn),
      statusBox,
      resultsBox,
    ),
    card('Quick Keypair & Public Key (wg genkey / wg pubkey)',
      h('div', { class: 'wg-kp-grid' },
        field('Private key (Base64, 32 bytes)', keyPrivIn),
        field('Public key (Curve25519 / X25519)', keyPubOut),
        field('PresharedKey (256-bit random)', keyPskOut),
      ),
      h('div', { class: 'wg-actions' },
        newKpBtn,
        deriveBtn,
        button('Copy private', () => keyPrivIn.value && copy(keyPrivIn.value), { icon: 'Copy', small: true, variant: 'ghost' }),
        button('Copy public', () => keyPubOut.value && copy(keyPubOut.value), { icon: 'Copy', small: true, variant: 'ghost' }),
      ),
      keyStatus,
    ),
    note('All Curve25519 (X25519) private keys and 256-bit PresharedKeys are generated locally in WebAssembly (libsodium 1.0.22). Private keys never leave your browser and are never stored.'),
  );

  return () => { gone = true; };
};
