// WireGuard Config Generator (potentials #27) — pure key encoding, IPv4/IPv6 CIDR allocation, NAT rules,
// and server/peer .conf generation around libsodium.js (official libsodium 1.0.22 WASM X25519 + CSPRNG).
// No DOM, so Node unit suites verify every config field, CIDR boundary, and RFC 7748 key derivation directly.
import type { StreamCrypto } from '../wasm/libsodium';

export type NatMode = 'iptables' | 'nftables' | 'none';
export type TunnelMode = 'full' | 'split' | 'custom';

export interface KeyPair {
  privateKey: string; // standard 44-char Base64 (32 bytes)
  publicKey: string;  // standard 44-char Base64 (32 bytes)
}

export interface PeerSpec {
  name: string;
  privateKey: string;
  publicKey: string;
  presharedKey?: string;
  ip4: string;      // e.g. 10.8.0.2
  ip6?: string;     // e.g. fd42:42:42::2
}

export interface NetworkSpec {
  endpoint: string;         // e.g. vpn.example.com or 203.0.113.10 or [2001:db8::1]
  listenPort: number;       // 1..65535, default 51820
  subnet4: string;          // e.g. 10.8.0.0/24
  subnet6: string;          // optional /64 prefix, e.g. fd42:42:42::/64 (empty = IPv4 only)
  dns: string;              // e.g. 1.1.1.1, 1.0.0.1 (empty = omit)
  mtu: number | null;       // 1280..1500 or null (omit)
  keepalive: number;        // 0 = omit, e.g. 25
  tunnelMode: TunnelMode;   // 'full' (0.0.0.0/0, ::/0), 'split' (subnet only), or 'custom'
  customAllowedIps: string; // used when tunnelMode === 'custom'
  usePsk: boolean;          // per-peer PresharedKey (post-quantum symmetric layer)
  natMode: NatMode;         // 'iptables' | 'nftables' | 'none'
  wanIface: string;         // e.g. eth0
  ifaceName: string;        // e.g. wg0
  peerNames: string[];      // e.g. ['phone', 'laptop']
}

export interface GeneratedBundle {
  server: KeyPair & { ip4: string; ip6?: string; conf: string; filename: string };
  peers: Array<PeerSpec & { conf: string; filename: string }>;
  warnings: string[];
}

export function toB64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}

export function fromB64Key(s: string): Uint8Array | null {
  const t = s.trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(t)) return null;
  try {
    const bin = atob(t);
    if (bin.length !== 32) return null;
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function genKeypair(sod: StreamCrypto): KeyPair {
  const kp = sod.x25519Keypair();
  return { privateKey: toB64(kp.privateKey), publicKey: toB64(kp.publicKey) };
}

export function genPsk(sod: StreamCrypto): string {
  return toB64(sod.random(32));
}

export function derivePublicKey(sod: StreamCrypto, privateKeyB64: string): string {
  const raw = fromB64Key(privateKeyB64);
  if (!raw) throw new Error('Not a valid WireGuard private key (expected 44-character Base64 encoding of 32 bytes).');
  return toB64(sod.x25519PublicKey(raw));
}

// ---- IPv4 / IPv6 Subnet Parsing ----

export interface ParsedCidr4 {
  network: number; // unsigned 32-bit network address
  prefix: number;  // 8..30
  maxHosts: number;
  canonical: string;
}

export function parseCidr4(raw: string): ParsedCidr4 | null {
  const m = /^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})\s*$/.exec(raw);
  if (!m) return null;
  const oct = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  const prefix = Number(m[5]);
  if (oct.some((x) => x < 0 || x > 255) || prefix < 8 || prefix > 30) return null;
  const ip = (((oct[0] << 24) | (oct[1] << 16) | (oct[2] << 8) | oct[3]) >>> 0);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ip & mask) >>> 0;
  const totalAddrs = Math.pow(2, 32 - prefix);
  const maxHosts = Math.max(0, totalAddrs - 2); // exclude network & broadcast
  return { network, prefix, maxHosts, canonical: `${fmtIp4(network)}/${prefix}` };
}

export function fmtIp4(u: number): string {
  return `${(u >>> 24) & 255}.${(u >>> 16) & 255}.${(u >>> 8) & 255}.${u & 255}`;
}

/** Parse a clean IPv6 ULA/prefix ending in ::/64 (or any valid /48../120 prefix ending in ::). */
export function parsePrefix6(raw: string): { base: string; prefix: number; canonical: string } | null {
  const t = raw.trim();
  if (!t) return null;
  const m = /^([0-9a-fA-F:]+)::\/(\d{1,3})$/.exec(t);
  if (!m) return null;
  const prefix = Number(m[2]);
  if (prefix < 48 || prefix > 120) return null;
  const groups = m[1].split(':');
  if (groups.length < 1 || groups.length > 6 || groups.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) return null;
  const base = groups.map((g) => g.toLowerCase()).join(':');
  return { base, prefix, canonical: `${base}::/${prefix}` };
}

export function sanitizePeerName(name: string, index: number): string {
  const clean = name.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return clean || `peer${index + 1}`;
}

export function validateEndpointHost(raw: string): string | null {
  const t = raw.trim();
  if (!t || /\s/.test(t)) return null;
  // Bracketed IPv6 literal, IPv4, or DNS hostname
  if (/^\[[0-9a-fA-F:]+\]$/.test(t)) return t;
  if (/^[A-Za-z0-9.-]+$/.test(t) && !t.startsWith('-') && !t.endsWith('-')) return t;
  return null;
}

export function validateIface(raw: string, fallback: string): string {
  const clean = raw.trim().replace(/[^A-Za-z0-9._-]+/g, '').slice(0, 15);
  return clean || fallback;
}

/** Generate complete server + peer WireGuard configs with real libsodium X25519 keys. */
export function generateBundle(sod: StreamCrypto, spec: NetworkSpec): GeneratedBundle {
  const warnings: string[] = [];
  const cidr4 = parseCidr4(spec.subnet4);
  if (!cidr4) throw new Error('Invalid IPv4 VPN subnet (expected e.g. 10.8.0.0/24 with prefix /8 to /30).');

  let p6: ReturnType<typeof parsePrefix6> = null;
  if (spec.subnet6.trim()) {
    p6 = parsePrefix6(spec.subnet6);
    if (!p6) throw new Error('Invalid IPv6 prefix (expected e.g. fd42:42:42::/64).');
  }

  const port = Math.trunc(Number(spec.listenPort));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Listen port must be between 1 and 65535.');

  const endpointHost = validateEndpointHost(spec.endpoint);
  if (!endpointHost) throw new Error('Enter a valid server public hostname or IP address (e.g. vpn.example.com or 203.0.113.10).');

  const peerNamesRaw = spec.peerNames.length ? spec.peerNames : ['peer1'];
  if (peerNamesRaw.length > 50) throw new Error('Maximum 50 peers per generated bundle.');
  if (peerNamesRaw.length + 1 > cidr4.maxHosts) {
    throw new Error(`Subnet ${cidr4.canonical} only holds ${cidr4.maxHosts} hosts (need ${peerNamesRaw.length + 1} for server + ${peerNamesRaw.length} peers).`);
  }

  const mtu = spec.mtu != null && Number.isFinite(spec.mtu) ? Math.trunc(spec.mtu) : null;
  if (mtu != null && (mtu < 1280 || mtu > 1500)) throw new Error('MTU must be between 1280 and 1500 (or left blank).');

  const keepalive = Math.trunc(Number(spec.keepalive) || 0);
  if (keepalive < 0 || keepalive > 65535) throw new Error('PersistentKeepalive must be 0 to 65535 seconds.');

  const iface = validateIface(spec.ifaceName, 'wg0');
  const wan = validateIface(spec.wanIface, 'eth0');
  const dns = spec.dns.split(',').map((s) => s.trim()).filter(Boolean).join(', ');

  if (spec.tunnelMode === 'custom' && !spec.customAllowedIps.trim()) {
    throw new Error('Enter AllowedIPs for Custom routing mode (e.g. 10.8.0.0/24, 192.168.1.0/24).');
  }

  // Server keys & addresses (.1 and ::1)
  const srvKeys = genKeypair(sod);
  const srvIp4 = fmtIp4((cidr4.network + 1) >>> 0);
  const srvIp6 = p6 ? `${p6.base}::1` : undefined;
  const srvAddr = srvIp6 ? `${srvIp4}/${cidr4.prefix}, ${srvIp6}/${p6!.prefix}` : `${srvIp4}/${cidr4.prefix}`;

  // Peers (.2, .3, ...)
  const usedNames = new Set<string>();
  const peers: Array<PeerSpec & { conf: string; filename: string }> = [];

  for (let i = 0; i < peerNamesRaw.length; i++) {
    let baseName = sanitizePeerName(peerNamesRaw[i], i);
    let name = baseName;
    let dup = 2;
    while (usedNames.has(name.toLowerCase())) name = `${baseName}-${dup++}`;
    usedNames.add(name.toLowerCase());

    const kp = genKeypair(sod);
    const psk = spec.usePsk ? genPsk(sod) : undefined;
    const ip4 = fmtIp4((cidr4.network + 2 + i) >>> 0);
    const ip6 = p6 ? `${p6.base}::${(i + 2).toString(16)}` : undefined;
    const peerAddr = ip6 ? `${ip4}/32, ${ip6}/128` : `${ip4}/32`;

    let clientAllowed: string;
    if (spec.tunnelMode === 'full') {
      clientAllowed = ip6 ? '0.0.0.0/0, ::/0' : '0.0.0.0/0';
    } else if (spec.tunnelMode === 'split') {
      clientAllowed = p6 ? `${cidr4.canonical}, ${p6.canonical}` : cidr4.canonical;
    } else {
      clientAllowed = spec.customAllowedIps.split(',').map((s) => s.trim()).filter(Boolean).join(', ');
    }

    const clines = [
      `# WireGuard client config — ${name}`,
      '[Interface]',
      `PrivateKey = ${kp.privateKey}`,
      `Address = ${peerAddr}`,
    ];
    if (dns) clines.push(`DNS = ${dns}`);
    if (mtu != null) clines.push(`MTU = ${mtu}`);
    clines.push('', '[Peer]', `PublicKey = ${srvKeys.publicKey}`);
    if (psk) clines.push(`PresharedKey = ${psk}`);
    clines.push(`Endpoint = ${endpointHost}:${port}`);
    clines.push(`AllowedIPs = ${clientAllowed}`);
    if (keepalive > 0) clines.push(`PersistentKeepalive = ${keepalive}`);
    clines.push('');

    peers.push({
      name,
      privateKey: kp.privateKey,
      publicKey: kp.publicKey,
      presharedKey: psk,
      ip4,
      ip6,
      conf: clines.join('\n'),
      filename: `${name}.conf`,
    });
  }

  // Server config
  const slines = [
    `# WireGuard server config — ${iface}.conf`,
    '[Interface]',
    `Address = ${srvAddr}`,
    `ListenPort = ${port}`,
    `PrivateKey = ${srvKeys.privateKey}`,
  ];
  if (mtu != null) slines.push(`MTU = ${mtu}`);
  if (spec.natMode === 'iptables') {
    slines.push(
      `PostUp = iptables -A FORWARD -i %i -j ACCEPT; iptables -t nat -A POSTROUTING -o ${wan} -j MASQUERADE`,
      `PostDown = iptables -D FORWARD -i %i -j ACCEPT; iptables -t nat -D POSTROUTING -o ${wan} -j MASQUERADE`,
    );
    if (p6) {
      slines.push(
        `PostUp = ip6tables -A FORWARD -i %i -j ACCEPT; ip6tables -t nat -A POSTROUTING -o ${wan} -j MASQUERADE`,
        `PostDown = ip6tables -D FORWARD -i %i -j ACCEPT; ip6tables -t nat -D POSTROUTING -o ${wan} -j MASQUERADE`,
      );
    }
  } else if (spec.natMode === 'nftables') {
    slines.push(
      `PostUp = nft add table inet wg_${iface}; nft add chain inet wg_${iface} postrouting { type nat hook postrouting priority srcnat\\; }; nft add rule inet wg_${iface} postrouting oifname "${wan}" masquerade`,
      `PostDown = nft delete table inet wg_${iface}`,
    );
  }

  for (const peer of peers) {
    const srvPeerAllowed = peer.ip6 ? `${peer.ip4}/32, ${peer.ip6}/128` : `${peer.ip4}/32`;
    slines.push('', `# ${peer.name}`, '[Peer]', `PublicKey = ${peer.publicKey}`);
    if (peer.presharedKey) slines.push(`PresharedKey = ${peer.presharedKey}`);
    slines.push(`AllowedIPs = ${srvPeerAllowed}`);
  }
  slines.push('');

  if (spec.natMode !== 'none') {
    warnings.push(`Remember to enable IP forwarding on the Linux server (sysctl -w net.ipv4.ip_forward=1${p6 ? ' && sysctl -w net.ipv6.conf.all.forwarding=1' : ''}) and open UDP port ${port} in your firewall.`);
  }

  return {
    server: {
      ...srvKeys,
      ip4: srvIp4,
      ip6: srvIp6,
      conf: slines.join('\n'),
      filename: `${iface}.conf`,
    },
    peers,
    warnings,
  };
}
