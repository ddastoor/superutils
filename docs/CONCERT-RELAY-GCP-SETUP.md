# Program Builder Concert Relay — Step-by-Step Google Cloud `e2-micro` Setup & Security Hardening Guide

This runbook walks you step by step through setting up your **\$0/month Google Cloud Always Free `e2-micro`** Concert Relay Server for **Program Builder Desktop**:

- **Dad's Full 1:1 Operator Phone Remote** (`https://<YOUR-STATIC-IP>/r/<room>` + private 6-digit Operator PIN)
- **Live Audience Concert Cards Broadcast** (`https://<YOUR-STATIC-IP>/a/<room>` + 4–6 character Guest Access Code — up to 50 guests by default, configurable 5–200; **strictly ZERO live video and ZERO streaming audio**)
- **SIM Mobile-Data Dongle Ready:** Concert playback stays 100% local on the laptop hard drive; card photos (< 1.5 MB/show) are compressed & pre-pushed once, and live show cues use < 0.5 MB over an entire 2-hour concert.
- **Defense-in-Depth Hardening:** Direct free attached Static IPv4 + automatic Let's Encrypt IP-address HTTPS TLS 1.3 via Caddy (`profile shortlived`, zero third-party DNS accounts), public SSH port 22 closed to `0.0.0.0/0` (Google IAP browser SSH only), `UFW`, `Fail2Ban`, automatic security patches, unprivileged `systemd` sandbox, 256-bit Admin Secret, separate Operator vs. Guest PINs with 5-strike 15-minute lockout, and 24-hour automatic post-concert cleanup.

---

## Always Free Tier \$0/Month Checklist (Double-Check These 4 Settings!)

1. **Region MUST be one of:** `us-west1` (Oregon), `us-central1` (Iowa), or `us-east1` (South Carolina).
2. **Machine type MUST be:** `e2-micro` (Series `E2`, 2 vCPU, 1 GB RAM).
3. **Boot disk MUST be:** **Standard persistent disk (`pd-standard`)**, **≤ 30 GB** (do **NOT** leave it on Balanced persistent disk or SSD!).
4. **Network:** Keep **Network Service Tier = Premium** (the Always Free 1 GB/month North America egress applies to Premium Tier) and keep your promoted **Static External IPv4 attached** to the running `e2-micro` (always release the static IP if you ever delete or permanently stop the VM, because idle unattached static IPs are billed hourly).

Official Google Cloud Always Free documentation: https://cloud.google.com/free/docs/free-cloud-features#compute

---

## Part A — Create Your `e2-micro` VM in Google Cloud Console (~5 Minutes)

1. **Sign in to Google Cloud Console:**
   https://console.cloud.google.com/
2. **Create a dedicated project** (for example `concert-relay-studio`):
   https://console.cloud.google.com/projectcreate
   *(Wait ~15 seconds, then select your new project in the top-left project dropdown.)*
3. **Set a \$1 / \$5 Monthly Billing Budget Alert** (for 100% peace of mind):
   https://console.cloud.google.com/billing/budgets
   - Click **Create Budget** → scope to your new project → Target amount **\$5** (or \$1) → enable email alerts at 50%, 90%, 100% → **Finish**.
4. **Create the Always Free `e2-micro` Compute Engine VM:**
   https://console.cloud.google.com/compute/instancesAdd
   - **Name:** `concert-relay`
   - **Region:** **`us-west1` (Oregon)**, **`us-central1` (Iowa)**, or **`us-east1` (South Carolina)**
   - **Zone:** Any zone in that region (e.g. `us-west1-b`)
   - **Machine configuration:** Series **`E2`** → Machine type **`e2-micro`**
   - **OS and storage → Change:**
     - Operating system: **`Ubuntu`**
     - Version: **`Ubuntu 24.04 LTS Minimal`** (`x86/64`)
     - Boot disk type: **`Standard persistent disk`** *(CRITICAL — switch away from Balanced!)*
     - Size: **`30`** GB → click **Select**
   - **Networking → Firewall:** Check **both**:
     - `[x] Allow HTTP traffic` (required for automatic Let's Encrypt TLS certificate renewal on port 80)
     - `[x] Allow HTTPS traffic` (port 443)
   - **Networking → Network interfaces → click `default` → External IPv4 address:**
     - Change from *Ephemeral* to **Reserve static external IP address**
     - Name: `concert-relay-ip` → **Reserve** *(free while attached to this running `e2-micro`!)*
     - Confirm **Network Service Tier** is **`Premium`**
   - Click **Create**.
5. After ~30 seconds, open **VM instances** (https://console.cloud.google.com/compute/instances) and write down your **External IP** (for example `34.xx.yy.zz`).

---

## Part B — Lock Down the GCP VPC Firewall (Close Public SSH Port 22 Forever!)

This blocks 100% of internet SSH scanners and brute-force bots at the Google network edge before packets even reach your VM, while keeping the Google Cloud Console **SSH** button working cleanly!

1. Open **VPC Network → Firewall**:
   https://console.cloud.google.com/networking/firewalls/list
2. Click **`default-allow-ssh`** → click **Edit**:
   - Under **Source IPv4 ranges**, replace `0.0.0.0/0` with **`35.235.240.0/20`** *(Google Identity-Aware Proxy IP range only)*
   - Click **Save**
3. Confirm that on your project's firewall list, the **ONLY** public `0.0.0.0/0` inbound rules remaining are:
   - `default-allow-http` (`tcp:80`)
   - `default-allow-https` (`tcp:443`)

---

## Part C — Manual OS Hardening, Relay Install & Automatic HTTPS (Run in Browser SSH)

Open **Compute Engine → VM instances** (https://console.cloud.google.com/compute/instances) and click the **`SSH`** button next to `concert-relay`. Run each numbered block one at a time and inspect the output:

### 1. Update Ubuntu & Enable Automatic Daily Security Patches
```bash
sudo apt-get update && sudo apt-get full-upgrade -y
sudo apt-get install -y ufw fail2ban unattended-upgrades ca-certificates curl gnupg git
sudo dpkg-reconfigure -plow unattended-upgrades
```
*(Choose **Yes** when asked to automatically download and install stable updates.)*

### 2. Enable Host Firewall (`UFW`) & `Fail2Ban`
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 35.235.240.0/20 to any port 22 proto tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo ufw status verbose
sudo systemctl enable --now fail2ban
```

### 3. Install Node.js 22 LTS & Caddy (Official Repositories)
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update && sudo apt-get install -y caddy
node -v && caddy version
```

### 4. Create the Unprivileged `concert-relay` System User & Directories
```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin concert-relay
sudo mkdir -p /opt/concert-relay /var/lib/concert-relay /etc/concert-relay
sudo chown -R concert-relay:concert-relay /var/lib/concert-relay
```

### 5. Clone & Build the Relay Server + Generate Your 256-Bit Admin Secret
```bash
sudo git clone --depth 1 https://github.com/ddastoor/superutils.git /opt/concert-relay/repo
cd /opt/concert-relay/repo/server/concert-relay
sudo npm ci && sudo npm run build
sudo npm test
```
Verify you see **`ALL 11/11 CONCERT RELAY SECURITY & RESILIENCE TESTS PASSED ✓`**, then generate your private 256-bit Admin Secret:
```bash
ADMIN_SECRET=$(openssl rand -hex 32)
printf 'PORT=8787\nHOST=127.0.0.1\nRELAY_DATA_DIR=/var/lib/concert-relay\nRELAY_ADMIN_SECRET=%s\n' "$ADMIN_SECRET" | sudo tee /etc/concert-relay/env >/dev/null
sudo chown root:concert-relay /etc/concert-relay/env
sudo chmod 640 /etc/concert-relay/env
echo "=== COPY & SAVE THIS ADMIN SECRET FOR PROGRAM BUILDER SETTINGS ==="
echo "$ADMIN_SECRET"
```

### 6. Install the Sandboxed `systemd` Service
```bash
sudo tee /etc/systemd/system/concert-relay.service >/dev/null <<'EOF'
[Unit]
Description=Program Builder Concert Relay Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=concert-relay
Group=concert-relay
EnvironmentFile=/etc/concert-relay/env
WorkingDirectory=/opt/concert-relay/repo/server/concert-relay
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
LockPersonality=true
RestrictRealtime=true
RestrictNamespaces=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
ReadWritePaths=/var/lib/concert-relay
MemoryMax=512M
CPUQuota=80%

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now concert-relay
sudo systemctl status concert-relay --no-pager
```

### 7. Configure Caddy Automatic HTTPS for Your Free Static IPv4
Replace **`<YOUR-STATIC-IP>`** (e.g. `34.xx.yy.zz`) and **`<YOUR-EMAIL>`** before running:
```bash
sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
{
    email <YOUR-EMAIL>
}

https://<YOUR-STATIC-IP> {
    tls {
        issuer acme {
            profile shortlived
        }
    }
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        X-Frame-Options "DENY"
        Referrer-Policy "no-referrer"
        -Server
    }
    reverse_proxy 127.0.0.1:8787
}
EOF

sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```
*(Wait ~10–20 seconds while Caddy automatically obtains your free Let's Encrypt short-lived IP certificate and sets up automatic renewal every ~4 days.)*

### 8. Verify Live HTTPS & Locked-Down Ports
```bash
curl -fsSL https://<YOUR-STATIC-IP>/healthz
echo ""
sudo ss -tulpn
```
Confirm:
- `curl` prints **`{"ok":true}`** over valid trusted HTTPS (zero certificate warnings!).
- `ss -tulpn` shows **ONLY** Caddy listening publicly on `:80` and `:443`, and Node.js bound strictly to **`127.0.0.1:8787`**!

---

## Part D — Connect Program Builder Desktop (2 Minutes)

1. Open **Program Builder Desktop** on your preparation laptop (and later on Mom's concert laptop) → click **Settings** → scroll to **8. Live Concert Cloud Relay (Phone Remote & Audience Live Cards)**.
2. Paste:
   - **Relay Server URL:** `https://<YOUR-STATIC-IP>`
   - **Relay Admin Secret:** the 64-character hex secret from Part C Step 5 *(stored encrypted in your OS Credential Vault via `safeStorage` — never saved in plaintext JSON)*.
   - **Default Max Audience Guests:** `50` *(adjustable per concert from `5` to `200`)*.
3. Click **Save Relay Settings** → **Test Connection** → verify **`Connected ✓`**.
4. **Days before the concert:** Open **Show ▾ → Prepare Live Relay QRs (Remote & Audience)…** (or the Attendance tab):
   - Share the **Audience QR Code + Guest Access Code** via WhatsApp (`Copy WhatsApp Invite`) or click **Print Door Flyer**.
   - Guests who scan early see a warm **"Waiting for Concert to Begin…"** screen that automatically flips live the moment Concert Mode opens!
   - Keep **Dad's Private Operator Remote QR + 6-digit PIN** strictly private for operating the concert from Dad's phone.

---

## Updating the Relay Server in the Future
Whenever a newer version of `server/concert-relay/` is released on GitHub, open Browser SSH on `concert-relay` and run:
```bash
cd /opt/concert-relay/repo && sudo git pull --ff-only
cd /opt/concert-relay/repo/server/concert-relay && sudo npm ci && sudo npm run build && sudo npm test
sudo systemctl restart concert-relay
```
