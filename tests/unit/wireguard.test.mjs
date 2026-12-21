// Exhaustive unit tests for WireGuard Config Generator (potentials #27):
// 1. Official RFC 7748 section 6.1 X25519 test vectors (Alice & Bob private -> public key) via real libsodium.js WASM.
// 2. WireGuard keypair clamping (wg genkey bit masks: priv[0]&7==0, priv[31]&128==0, priv[31]&64==64) & PSK entropy.
// 3. IPv4 CIDR / IPv6 ULA prefix parsing, host allocation, broadcast/subnet overflow rejection.
// 4. Full-tunnel, split-tunnel, custom AllowedIPs, IPv4+IPv6 dual-stack, iptables / nftables / none NAT rules,
//    per-peer PresharedKey matching between server & client, duplicate peer name deduplication, endpoint/port/MTU validation.
import _sodium from 'libsodium-wrappers-sumo';

export default async (t, { load }) => {
  const { bindLibsodium } = await load('/src/wasm/libsodium.ts');
  const wg = await load('/src/lib/wireguard.ts');

  const rawSod = _sodium.default ?? _sodium;
  await rawSod.ready;
  const sod = bindLibsodium(rawSod);

  const hexToB64 = (hex) => wg.toB64(Uint8Array.from(hex.match(/../g).map((x) => parseInt(x, 16))));

  // ---- 1. RFC 7748 §6.1 official X25519 test vectors ----
  const alicePrivB64 = hexToB64('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a');
  const alicePubWant = hexToB64('8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a');
  t.eq(wg.derivePublicKey(sod, alicePrivB64), alicePubWant, 'RFC 7748 Alice X25519 public key matches exact vector');

  const bobPrivB64 = hexToB64('5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb');
  const bobPubWant = hexToB64('de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f');
  t.eq(wg.derivePublicKey(sod, bobPrivB64), bobPubWant, 'RFC 7748 Bob X25519 public key matches exact vector');

  // Invalid private key rejected
  const throws = (fn) => { try { fn(); return false; } catch { return true; } };
  t.ok(throws(() => wg.derivePublicKey(sod, 'not-a-key')), 'short/invalid private key throws');
  t.ok(throws(() => wg.derivePublicKey(sod, 'A'.repeat(44))), 'non-padded 44-char key throws');

  // ---- 2. wg genkey Curve25519 clamping & PSK ----
  const kp1 = wg.genKeypair(sod);
  const kp2 = wg.genKeypair(sod);
  t.ok(kp1.privateKey.length === 44 && kp1.privateKey.endsWith('='), 'privateKey is 44-char standard Base64');
  t.ok(kp1.publicKey.length === 44 && kp1.publicKey.endsWith('='), 'publicKey is 44-char standard Base64');
  t.ok(kp1.privateKey !== kp2.privateKey, 'consecutive keypairs are distinct');
  t.eq(wg.derivePublicKey(sod, kp1.privateKey), kp1.publicKey, 'derivePublicKey matches generated keypair');
  const rawPriv = wg.fromB64Key(kp1.privateKey);
  t.eq(rawPriv[0] & 7, 0, 'Curve25519 clamp: low 3 bits of byte 0 cleared');
  t.eq(rawPriv[31] & 128, 0, 'Curve25519 clamp: high bit of byte 31 cleared');
  t.eq(rawPriv[31] & 64, 64, 'Curve25519 clamp: bit 6 of byte 31 set');
  const psk = wg.genPsk(sod);
  t.ok(wg.fromB64Key(psk) !== null && psk !== kp1.privateKey, 'genPsk yields 32-byte Base64 key');

  // ---- 3. CIDR4 & Prefix6 parsing ----
  const c24 = wg.parseCidr4('10.8.0.55/24');
  t.eq(c24.canonical, '10.8.0.0/24', 'masks host bits to canonical network');
  t.eq(c24.maxHosts, 254, '/24 has 254 usable hosts');
  t.eq(wg.parseCidr4('10.8.0.0/30').maxHosts, 2, '/30 has 2 usable hosts');
  t.eq(wg.parseCidr4('10.8.0.0/31'), null, '/31 rejected (no server+peer pool)');
  t.eq(wg.parseCidr4('999.0.0.0/24'), null, 'octet > 255 rejected');
  t.eq(wg.parsePrefix6('fd42:42:42::/64').canonical, 'fd42:42:42::/64', 'valid ULA /64 parsed');
  t.eq(wg.parsePrefix6('not-ipv6'), null, 'bad IPv6 prefix rejected');

  // ---- 4. Full dual-stack bundle with PSK & iptables ----
  const baseSpec = {
    endpoint: 'vpn.example.com',
    listenPort: 51820,
    subnet4: '10.8.0.0/24',
    subnet6: 'fd42:42:42::/64',
    dns: '1.1.1.1, 1.0.0.1',
    mtu: 1420,
    keepalive: 25,
    tunnelMode: 'full',
    customAllowedIps: '',
    usePsk: true,
    natMode: 'iptables',
    wanIface: 'eth0',
    ifaceName: 'wg0',
    peerNames: ['phone', 'laptop', 'phone'], // duplicate name tests dedup -> phone-2
  };
  const b = wg.generateBundle(sod, baseSpec);
  t.eq(b.server.filename, 'wg0.conf', 'server filename = wg0.conf');
  t.eq(b.server.ip4, '10.8.0.1', 'server gets .1');
  t.eq(b.server.ip6, 'fd42:42:42::1', 'server gets ::1');
  t.eq(b.peers.length, 3, '3 peers generated');
  t.eq(b.peers[0].name, 'phone', 'peer 1 named phone');
  t.eq(b.peers[2].name, 'phone-2', 'duplicate peer name deduplicated to phone-2');
  t.eq(b.peers[0].ip4, '10.8.0.2', 'peer 1 gets .2');
  t.eq(b.peers[1].ip4, '10.8.0.3', 'peer 2 gets .3');
  t.eq(b.peers[2].ip6, 'fd42:42:42::4', 'peer 3 gets ::4');

  // Server conf contains every peer's exact public key & matching PSK
  for (const peer of b.peers) {
    t.ok(b.server.conf.includes(`PublicKey = ${peer.publicKey}`), `server conf contains ${peer.name} publicKey`);
    t.ok(b.server.conf.includes(`PresharedKey = ${peer.presharedKey}`), `server conf contains ${peer.name} matching PSK`);
    t.ok(peer.conf.includes(`PrivateKey = ${peer.privateKey}`), `${peer.name} conf has its privateKey`);
    t.ok(peer.conf.includes(`PublicKey = ${b.server.publicKey}`), `${peer.name} conf references server publicKey`);
    t.ok(peer.conf.includes(`PresharedKey = ${peer.presharedKey}`), `${peer.name} conf has matching PSK`);
    t.ok(peer.conf.includes('Endpoint = vpn.example.com:51820'), `${peer.name} conf has endpoint:port`);
    t.ok(peer.conf.includes('AllowedIPs = 0.0.0.0/0, ::/0'), `${peer.name} full tunnel routes IPv4 + IPv6`);
    t.ok(peer.conf.includes('PersistentKeepalive = 25'), `${peer.name} has keepalive`);
    t.ok(peer.conf.includes('MTU = 1420'), `${peer.name} has MTU`);
  }
  t.ok(b.server.conf.includes('iptables -t nat -A POSTROUTING -o eth0 -j MASQUERADE'), 'iptables IPv4 NAT present');
  t.ok(b.server.conf.includes('ip6tables -t nat -A POSTROUTING -o eth0 -j MASQUERADE'), 'ip6tables IPv6 NAT present');

  // Split tunnel + nftables + no PSK + IPv4 only
  const splitB = wg.generateBundle(sod, {
    ...baseSpec, subnet6: '', usePsk: false, tunnelMode: 'split', natMode: 'nftables', keepalive: 0, mtu: null, dns: '', peerNames: ['office'],
  });
  t.ok(splitB.peers[0].conf.includes('AllowedIPs = 10.8.0.0/24'), 'split tunnel uses subnet CIDR');
  t.ok(!splitB.peers[0].conf.includes('PresharedKey'), 'no PSK when disabled');
  t.ok(!splitB.peers[0].conf.includes('PersistentKeepalive'), 'keepalive omitted when 0');
  t.ok(!splitB.peers[0].conf.includes('DNS ='), 'DNS omitted when blank');
  t.ok(splitB.server.conf.includes('nft add table inet wg_wg0'), 'nftables NAT rules present');

  // Custom routing + bracketed IPv6 endpoint + no NAT
  const customB = wg.generateBundle(sod, {
    ...baseSpec, endpoint: '[2001:db8::10]', natMode: 'none', tunnelMode: 'custom', customAllowedIps: '10.8.0.0/24, 192.168.10.0/24', peerNames: ['dev'],
  });
  t.ok(customB.peers[0].conf.includes('Endpoint = [2001:db8::10]:51820'), 'bracketed IPv6 endpoint preserved');
  t.ok(customB.peers[0].conf.includes('AllowedIPs = 10.8.0.0/24, 192.168.10.0/24'), 'custom AllowedIPs applied');
  t.ok(!customB.server.conf.includes('PostUp'), 'no PostUp when natMode=none');

  // Boundary refusals
  t.ok(throws(() => wg.generateBundle(sod, { ...baseSpec, subnet4: '10.8.0.0/30', peerNames: ['a', 'b'] })), '/30 rejects server + 2 peers (only 2 hosts)');
  t.ok(throws(() => wg.generateBundle(sod, { ...baseSpec, listenPort: 70000 })), 'port > 65535 throws');
  t.ok(throws(() => wg.generateBundle(sod, { ...baseSpec, endpoint: 'bad host name' })), 'endpoint with space throws');
  t.ok(throws(() => wg.generateBundle(sod, { ...baseSpec, mtu: 900 })), 'MTU < 1280 throws');
  t.ok(throws(() => wg.generateBundle(sod, { ...baseSpec, tunnelMode: 'custom', customAllowedIps: '' })), 'empty custom AllowedIPs throws');
};
