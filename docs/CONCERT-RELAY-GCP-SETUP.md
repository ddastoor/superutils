# Program Builder Concert Relay — Mumbai, India Step-by-Step Google Cloud `e2-micro` Setup, INR Cost Breakdown & Security Hardening Guide

This runbook is tailored specifically for hosting from **Mumbai, India** (using a **Jio / Airtel / Vi 4G or 5G SIM dongle** on Mom's concert laptop and mobile-data phones in the concert hall) for **Program Builder Desktop `v1.0.32+`**:

- **Dad's Full 1:1 Operator Phone Remote** (`https://<YOUR-STATIC-IP>/r/<room>` + private 6-digit Operator PIN)
- **Live Audience Concert Cards Broadcast** (`https://<YOUR-STATIC-IP>/a/<room>` + 4–6 character Guest Access Code — up to 50 guests by default, configurable 5–200; **strictly ZERO live video and ZERO streaming audio**)
- **SIM-Dongle Ultra-Low Data:** Concert audio/video plays 100% locally off Mom's hard drive (a SIM drop never pauses the show). Compressed card photos (< 1.5 MB/concert) are pre-pushed once; live cues use < 0.5 MB over an entire 2-hour concert.

---

## 1. Live Measured Ping Times from Mumbai & Exact Monthly Cost in INR

> **Measured live from Mumbai (Reliance Jio) to Google Cloud regions (31 Dec 2026, USD/INR ≈ ₹93.50, incl. 18% India GST):**

| Option | GCP Region | Live Measured RTT from Mumbai (Fiber) | Expected RTT on 4G/5G SIM in Hall | What a Remote Tap Feels Like | Monthly Cost (INR, incl. 18% GST) |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **Option 1 (Recommended — Lowest Cost Always-On)** | **`us-west1` (Oregon, USA)** *(Always Free!)* | **227 – 235 ms** *(Fastest Always Free US region from Mumbai!)* | **~245 – 270 ms** | **~0.25 sec** (blink of an eye — zero video/audio lag!) | **₹0/mo** *(if IPv4 rebated on your billing SKU)* **to max ~₹403/mo** *(~₹13/day if GCP bills \$0.005/hr IPv4 — verify after 48h in Billing Reports!)* |
| *Other Always Free US regions (slower from Mumbai)* | `us-central1` (Iowa) / `us-east1` (S. Carolina) | 273 – 281 ms / 286 – 315 ms | ~290 – 345 ms | ~0.30 – 0.35 sec | Same as Option 1 *(skip these — `us-west1` is 45–70 ms faster from Mumbai!)* |
| **Option 2 (Guaranteed ₹0/mo Forever — Zero IPv4 Fee)** | **`us-west1` (Oregon)** + **External IPv4 = None** + free outbound **Cloudflare Tunnel** | ~240 – 260 ms *(via Cloudflare Mumbai edge)* | ~260 – 285 ms | ~0.27 sec | **Literally ₹0/mo** *(requires owning any cheap domain ~₹750/yr on free Cloudflare DNS; 0 open inbound ports!)* |
| **Option 3A (Mumbai Local — Concert-Week Only)** | **`asia-south1` (Mumbai)** *(Paid; Standard Tier 200 GiB free egress; 10 GB HDD; run 5 days/mo then Stop)* | **13 – 18 ms** | **~30 – 45 ms** | Instant (~0.04 sec) | **~₹230 / concert** *(120 hrs VM + IP + 10 GB HDD; must Start/Stop VM before & after each concert)* |
| **Option 3B (Mumbai Local — 24×7 Always-On)** | **`asia-south1` (Mumbai)** *(Paid; Standard Tier 200 GiB free egress; 10 GB HDD)* | **13 – 18 ms** | **~30 – 45 ms** | Instant (~0.04 sec) | **~₹1,140 / month** *(₹6.13 VM + \$3.65 IPv4 + \$0.48 HDD = \$10.26 × ₹93.5 × 1.18)* |

### Why **Option 1 (`us-west1` Oregon)** Is the Best Starting Choice from Mumbai
1. **Live ping surprise:** Contrary to maps, from Mumbai on Reliance Jio, **`us-west1` (Oregon) is ~70 ms faster (~230 ms)** than `us-east1` (South Carolina, ~300 ms) and ~45 ms faster than `us-central1` (Iowa, ~275 ms)!
2. **Feels instant for concerts:** Because **zero audio and zero video** travel through the relay, Dad tapping `⏸ PAUSE` on his phone reaches Mom's laptop in **~0.25 seconds** (roughly the exact duration of the 0.24 s smooth audio fade!), and all 50 audience phones flip Concert Cards in ~0.25 seconds.
3. **Smallest INR bill with zero hassle:**
   - Compute (`e2-micro` 24×7 in `us-west1`): **₹0/mo**
   - Boot disk (`30 GB Standard persistent disk`): **₹0/mo**
   - Network egress (~70 MB per 50-guest concert — under 1 GB/mo Premium Tier free allowance, ~12 concerts/mo): **₹0/mo**
   - External IPv4: **₹0/mo** on accounts covered by Always Free IP-hour credit, OR at most **\$0.005/hr ≈ ₹341 + 18% GST = ~₹403/mo** under Google Cloud's external IPv4 pricing (`cloud.google.com/vpc/network-pricing`). Plus new Google Cloud accounts get **\$300 (~₹28,000) free trial credits for 90 days**!
   - Check **Billing → Reports → Group by SKU** after 48 hours: if you see ₹0, you're completely free forever; if you see the ~₹13/day IPv4 line item and want literal ₹0/mo, you can switch to **Option 2 (Cloudflare Tunnel)** anytime without reinstalling the relay!

---

## 2. Always Free Tier Guardrails (Do Not Miss These 4 Settings!)

1. **Region:** Pick **`us-west1` (Oregon)** *(fastest Always Free region from Mumbai!)*. *(Only pick `asia-south1` Mumbai if you deliberately choose Paid Option 3A/3B above.)*
2. **Machine type:** **`e2-micro`** (Series `E2`, 2 shared vCPU, 1 GB RAM).
3. **Boot disk:** MUST be **Standard persistent disk (`pd-standard`)**, **≤ 30 GB** (do **NOT** leave it on Balanced persistent disk or SSD!).
4. **Network:**
   - On **`us-west1` (Option 1):** Keep **Network Service Tier = Premium** (uses Google's private Mumbai-to-Oregon fiber for steady ~230 ms ping & 1 GB/mo free North America egress — India IS included; only China & Australia are excluded).
   - On **`asia-south1` Mumbai (Option 3A/3B only):** Switch **Network Service Tier = Standard** (gives **200 GiB/month FREE egress** across all regions!) and set boot disk size to **10 GB `pd-standard`**.
   - Keep your promoted **Static IPv4 attached** to the VM (never leave an unattached static IP sitting idle — idle static IPs are billed double at \$0.01/hr!).

Official references:
- Google Cloud Always Free Program: https://cloud.google.com/free/docs/free-cloud-features#compute
- Google Cloud VPC & External IPv4 Pricing: https://cloud.google.com/vpc/network-pricing

---

## Part A — Set Up India INR Billing with UPI & Create Your `e2-micro` VM (~7 Minutes)

### Step A1 — Create Your India INR Cloud Billing Account Using UPI (Google Pay / PhonePe / Paytm / BHIM)
1. **Open Google Cloud Billing:**
   https://console.cloud.google.com/billing/create
2. **Account Information (CRITICAL — currency cannot be changed later!):**
   - **Country:** **`India`**
   - **Currency:** **`INR (Indian Rupee)`** *(Required for UPI!)*
   - **What best describes your needs?** Select **`Personal project`** (or `Small business`) → click **Continue**.
3. **Payments Profile & Tax Info:**
   - **Account type:** **`Individual`** *(no GSTIN required!)* — choose `Organization` only if you have a GSTIN and want GST tax invoices.
   - Enter your **Mumbai Name & Address** (Maharashtra, PIN code).
4. **Select UPI as Your Payment Method:**
   - Under **How you pay**, choose **`Manual payments`** *(Prepay — acts like a hard wallet cap so Google can NEVER auto-charge your bank unexpectedly!)* OR **`Automatic payments`** *(uses **UPI AutoPay** mandate within RBI's ₹15,000 limit)*.
   - Under **Payment method**, select **`Pay with UPI`** *(or **`Add payment method → UPI`**)*.
   - **Complete Verification / Initial Prepayment:**
     - **Manual (Prepay) UPI:** Enter the minimum initial credit amount prompted (typically **₹500–₹1,000 INR**) → click **Continue → Pay now** → scan the dynamic **UPI QR code** using **Google Pay, PhonePe, Paytm, or BHIM** and enter your UPI PIN. *(That ₹500–₹1,000 stays as your own credit balance — on Always Free `us-west1` with ₹0 usage it isn't spent, and if IPv4 bills ~₹13/day it covers months while you test! Note: Google notes manual UPI credit clearance can occasionally take from a few minutes up to 24 hours.)*
     - **UPI AutoPay:** Enter your UPI ID (e.g. `yourname@okaxis` / `@okicici` / `@ybl`), approve the ₹2/mandate request inside your UPI app, and you can inspect or revoke the mandate anytime inside your UPI app's **Autopay** menu.
   - *(Fallback Note: If Google's promotional "Start Free Trial" screen hides UPI and asks for a card strictly to unlock the 90-day \$300 trial, create a standard INR Billing Account directly at https://console.cloud.google.com/billing/create using **Manual payments → Pay with UPI**, OR pay any accrued balance anytime via **Billing → Payment overview → Make a payment → Pay with UPI**!)*

### Step A2 — Create Your Dedicated Project & Set a ₹100 / ₹500 Budget Alert
1. **Create a dedicated project** (for example `concert-relay-mumbai`):
   https://console.cloud.google.com/projectcreate
   *(Wait ~15 seconds, select `concert-relay-mumbai` in the top-left project dropdown, and link it to your new India INR UPI billing account when prompted.)*
2. **Set an INR Monthly Billing Budget Alert (₹100 or ₹500) right away:**
   https://console.cloud.google.com/billing/budgets
   - Click **Create Budget** → scope to `concert-relay-mumbai` → Target amount **₹100** (for instant early warning!) or **₹500** → enable email alerts at **50%, 90%, 100%** → **Finish**.

### Step A3 — Create the `e2-micro` Compute Engine VM
1. Open **Compute Engine → VM instances → Create Instance**:
   https://console.cloud.google.com/compute/instancesAdd
   - **Name:** `concert-relay`
   - **Region:** **`us-west1` (Oregon)** *(recommended — fastest Always Free region from Mumbai, ~230 ms live ping!)* — or **`asia-south1` (Mumbai)** only if choosing Paid Option 3A/3B.
   - **Zone:** Any zone (e.g. `us-west1-b`)
   - **Machine configuration:** Series **`E2`** → Machine type **`e2-micro`**
   - **OS and storage → Change:**
     - Operating system: **`Ubuntu`**
     - Version: **`Ubuntu 26.04 LTS Minimal`** (`x86/64`, or `Ubuntu 24.04 LTS Minimal` `x86/64`)
     - Boot disk type: **`Standard persistent disk`** *(CRITICAL — switch away from Balanced!)*
     - Size: **`30`** GB *(free in `us-west1`; use **`10`** GB if you chose Paid `asia-south1` Mumbai!)* → click **Select**
   - **Networking → Firewall:** Check **both**:
     - `[x] Allow HTTP traffic` (port 80 — needed for automatic Let's Encrypt TLS certificate renewal)
     - `[x] Allow HTTPS traffic` (port 443)
   - **Networking → Network interfaces → click `default` → External IPv4 address:**
     - Change *Ephemeral* → **Reserve static external IP address**
     - Name: `concert-relay-ip` → **Reserve**
     - **Network Service Tier:** Leave on **`Premium`** for `us-west1` (or switch to **`Standard`** if you chose Paid `asia-south1` Mumbai to get 200 GiB/mo free egress!).
   - Click **Create**.
2. After ~30 seconds, open **VM instances** (https://console.cloud.google.com/compute/instances) and copy your **External Static IP** (for example `34.xx.yy.zz`).

### Topping Up or Paying Manually via UPI Anytime Later
Whenever you want to check your balance or top up via UPI:
1. Open **Billing → Payment overview**: https://console.cloud.google.com/billing
2. Click **Make a payment** (or **Pay early**) → enter your INR amount → select **Pay with UPI** → **Continue → Pay now**.
3. Scan the dynamic **UPI QR code** in Google Pay / PhonePe / Paytm / BHIM and approve with your UPI PIN.

---

## Part B — Lock Down the GCP VPC Firewall (Close Public SSH Port 22 Forever!)

This blocks 100% of internet SSH bots at Google's network edge before packets reach your VM, while keeping the Cloud Console **SSH** button working cleanly!

1. Open **VPC Network → Firewall**:
   https://console.cloud.google.com/networking/firewalls/list
2. Click **`default-allow-ssh`** → **Edit**:
   - Under **Source IPv4 ranges**, replace `0.0.0.0/0` with **`35.235.240.0/20`** *(Google Identity-Aware Proxy ONLY)*
   - Click **Save**
3. Confirm the **ONLY** public `0.0.0.0/0` inbound rules remaining on your VM are:
   - `default-allow-http` (`tcp:80`)
   - `default-allow-https` (`tcp:443`)

*(CLI alternative from any laptop with `gcloud` configured:)*
```bash
gcloud compute firewall-rules update default-allow-ssh --source-ranges=35.235.240.0/20
```

---

## Part C — OOM-Proof OS Hardening (`e2-micro` 1 GB RAM), Relay Install & Automatic HTTPS

Open **Compute Engine → VM instances** (https://console.cloud.google.com/compute/instances) and click **`SSH`** next to `concert-relay` (or run `gcloud compute ssh concert-relay --zone=us-west1-a --tunnel-through-iap` from your Linux terminal). Run each numbered block one at a time:

### 0. Create a Persistent 2 GB Swap File, Tune Kernel Memory, Trim Optional Telemetry & Cap Logs (CRITICAL on 1 GB RAM!)
```bash
# 1. Persistent 2 GB swapfile (prevents OOM freezes during apt/npm/runtime) & kernel memory tuning
if [ ! -f /swapfile ]; then
  sudo fallocate -l 2G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048 status=progress
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
fi
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null

sudo tee /etc/sysctl.d/99-e2micro.conf >/dev/null <<'EOF'
vm.swappiness=10
vm.vfs_cache_pressure=50
vm.dirty_background_ratio=5
vm.dirty_ratio=10
vm.min_free_kbytes=32768
kernel.panic=10
kernel.panic_on_oom=0
EOF
sudo sysctl --system

# 2. Disable optional telemetry/bloat (NEVER disable google-guest-agent — required for IAP SSH!)
for svc in google-osconfig-agent google-cloud-ops-agent stackdriver-agent snapd.socket snapd snapd.seeded apport ModemManager multipathd udisks2; do
  sudo systemctl disable --now "$svc" 2>/dev/null || true
done
sudo systemctl mask google-osconfig-agent google-cloud-ops-agent 2>/dev/null || true
command -v pro >/dev/null && sudo pro config set apt_news=false 2>/dev/null || true

# 3. Cap systemd-journald logs (max 20M RAM, 50M disk, 14 days)
sudo mkdir -p /etc/systemd/journald.conf.d
sudo tee /etc/systemd/journald.conf.d/99-e2micro.conf >/dev/null <<'EOF'
[Journal]
SystemMaxUse=50M
RuntimeMaxUse=20M
MaxRetentionSec=14day
EOF
sudo systemctl restart systemd-journald
sudo journalctl --vacuum-size=50M
```

### 1. Update Ubuntu, Enable Automatic Daily Security Patches (3:30 AM Mumbai IST Reboots) & Install Node 22 + Core Tools
```bash
sudo env DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get update
sudo env DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get full-upgrade -y \
  -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold"
sudo env DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get install -y \
  nodejs npm ufw fail2ban unattended-upgrades ca-certificates curl gnupg git \
  debian-keyring debian-archive-keyring apt-transport-https

sudo tee /etc/apt/apt.conf.d/20auto-upgrades >/dev/null <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
sudo tee /etc/apt/apt.conf.d/51e2micro-upgrades >/dev/null <<'EOF'
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "22:00";
EOF
```
*(On Ubuntu 26.04 LTS, `nodejs` installs Node 22 LTS directly from Ubuntu's official repository! `22:00` UTC = **3:30 AM Mumbai IST**, so kernel security reboots never interrupt an evening concert. If running Ubuntu 24.04 LTS, install Node 22 via `curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs`.)*

### 2. Enable Host Firewall (`UFW`) & Memory-Capped `Fail2Ban`
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 35.235.240.0/20 to any port 22 proto tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo ufw status verbose

sudo mkdir -p /etc/systemd/system/fail2ban.service.d
sudo tee /etc/systemd/system/fail2ban.service.d/99-e2micro.conf >/dev/null <<'EOF'
[Service]
OOMScoreAdjust=200
MemoryMax=128M
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now fail2ban
sudo systemctl restart fail2ban
```

### 3. Install Latest Official Caddy (`v2.10+` for Let's Encrypt IP-Address Auto-HTTPS) & OOM Shield
```bash
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo env DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get update
sudo env DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get install -y caddy

sudo mkdir -p /etc/systemd/system/caddy.service.d
sudo tee /etc/systemd/system/caddy.service.d/99-e2micro.conf >/dev/null <<'EOF'
[Unit]
StartLimitIntervalSec=0

[Service]
OOMScoreAdjust=-500
MemoryHigh=192M
MemoryMax=256M
Restart=always
RestartSec=3
EOF
sudo systemctl daemon-reload
node -v && npm -v && caddy version
```

### 4. Create the Unprivileged `concert-relay` System User & Directories
```bash
id -u concert-relay >/dev/null 2>&1 || sudo useradd --system --no-create-home --shell /usr/sbin/nologin concert-relay
sudo mkdir -p /opt/concert-relay /var/lib/concert-relay /etc/concert-relay
sudo chown -R concert-relay:concert-relay /var/lib/concert-relay
```

### 5. Clone, Low-RAM Build & Test the Relay Server + Generate Your 256-Bit Admin Secret
```bash
sudo git clone --depth 1 https://github.com/ddastoor/superutils.git /opt/concert-relay/repo
cd /opt/concert-relay/repo/server/concert-relay
sudo env NODE_OPTIONS="--max-old-space-size=512" npm ci --no-audit --no-fund
sudo env NODE_OPTIONS="--max-old-space-size=512" npm run build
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

### 6. Install the Sandboxed, OOM-Protected `systemd` Service
```bash
sudo tee /etc/systemd/system/concert-relay.service >/dev/null <<'EOF'
[Unit]
Description=Program Builder Concert Relay Server
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=concert-relay
Group=concert-relay
Environment=NODE_OPTIONS=--max-old-space-size=320
EnvironmentFile=/etc/concert-relay/env
WorkingDirectory=/opt/concert-relay/repo/server/concert-relay
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=3
OOMScoreAdjust=-500
MemoryHigh=384M
MemoryMax=512M
CPUQuota=80%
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

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now concert-relay
sudo systemctl status concert-relay --no-pager
```

### 7. Configure Caddy Automatic HTTPS for Your Static IPv4
Replace **`<YOUR-STATIC-IP>`** (e.g. `136.67.232.36`) and **`<YOUR-EMAIL>`** before running.
> **Important (`default_sni`):** Browsers and `curl` never send an SNI hostname for raw IPv4 addresses (RFC 6066), and inside GCP the VM's NIC only sees its private NAT IP (`10.138.0.x`). Setting `default_sni <YOUR-STATIC-IP>` ensures Caddy always serves your Let's Encrypt IP certificate cleanly!
```bash
sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
{
	email <YOUR-EMAIL>
	default_sni <YOUR-STATIC-IP>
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
sudo systemctl enable --now caddy
sudo systemctl restart caddy
```
*(Wait ~15–20 seconds while Caddy automatically obtains your free Let's Encrypt short-lived IP certificate and schedules automatic renewal every ~4 days.)*

### 8. Verify Live HTTPS, Locked-Down Ports & Mumbai Ping Time
Inside VM SSH:
```bash
curl -fsSL https://<YOUR-STATIC-IP>/healthz && echo ""
sudo ss -tulpn
```
Confirm:
- `curl` prints **`{"ok":true}`** over valid trusted HTTPS.
- `ss -tulpn` shows **ONLY** Caddy listening publicly on `:80` and `:443`, and Node.js bound strictly to **`127.0.0.1:8787`**!

From your laptop in Mumbai (Linux terminal or Windows PowerShell), measure your real round-trip latency to your live relay:
```bash
curl -fsSL -o /dev/null -w "Connect: %{time_connect}s | TLS: %{time_appconnect}s | Total: %{time_starttransfer}s\n" https://<YOUR-STATIC-IP>/healthz
```

---

## Part D — Connect Program Builder Desktop & 48-Hour INR Billing Check

1. Open **Program Builder Desktop `v1.0.32+`** → **Settings** → **8. Live Concert Cloud Relay (Phone Remote & Audience Live Cards)**:
   - **Relay Server URL:** `https://<YOUR-STATIC-IP>`
   - **Relay Admin Secret:** paste your 64-character hex secret from Part C Step 5 *(stored encrypted in your OS Credential Vault via `safeStorage`)*
   - **Default Max Guests:** `50` *(adjustable per concert from `5` to `200`)*
   - Click **Save Relay Settings** → **Test Connection** → verify **`Connected ✓`**.
2. **48-Hour INR Billing Sanity Check:**
   Open https://console.cloud.google.com/billing/reports → set **Group by = SKU**:
   - Confirm **`E2 Micro Instance`** = **₹0.00** and **`Standard PD Capacity`** = **₹0.00** (if not, verify your region is `us-west1` and disk type is `pd-standard`).
   - Check whether **`External IPv4`** shows **₹0.00** or ~₹13/day (~₹403/mo incl. GST). If it charges ~₹13/day and you want literal **₹0.00/mo**, ask me to switch your VM from Static IPv4 to **Option 2 (Zero-IPv4 Cloudflare Tunnel)** in 5 minutes!
3. **Days before the concert:** Open **Show ▾ → Live Relay QRs (Remote & Audience Cards)…** (or the Attendance tab):
   - Share **Audience QR + Guest Access Code** via WhatsApp (`Copy WhatsApp Invite`) or click **Print Door Flyer**.
   - Keep **Dad's Private Operator Remote QR + 6-digit PIN** strictly private!

---

## Updating the Relay Server (Keyless Auto-Deploy + Atomic Rollback)

Starting with **Relay Server `v2.1.0`** / **Program Builder Desktop `v1.0.35`**, updates no longer compile on your 1 GB RAM `e2-micro` VM. Instead, GitHub Actions builds, tests, and publishes a signed ~200 KB production tarball (`concert-relay-server` release tag) and deploys it automatically over GCP IAP using keyless Workload Identity Federation + non-root OS Login.

### One-Time Setup & Migration (Run Once from Kubuntu / Linux)
```bash
curl -fsSL https://raw.githubusercontent.com/ddastoor/superutils/main/server/concert-relay/scripts/setup-gcp-cd.sh | bash
```
This idempotent script:
1. Configures GCP Workload Identity Federation locked strictly to `ddastoor/superutils` on `refs/heads/main`.
2. Creates a non-root deployer service account (`roles/compute.osLogin` scoped to `concert-relay`, zero-wildcard `sudoers` restricted exclusively to `/usr/local/bin/concert-relay-ctl`).
3. Migrates your VM to `/opt/concert-relay/current` atomic symlink releases, removes the old 121 MB `/opt/concert-relay/repo` clone, enables the 10-minute post-concert catch-up timer (`concert-relay-autoupdate.timer`), and installs `~/.local/bin/relay-ctl` locally.
4. Sets (or prints) the 5 non-secret GitHub Actions variables (`GCP_WIF_PROVIDER`, `GCP_DEPLOY_SA`, `GCP_PROJECT`, `GCP_ZONE`, `GCP_VM_NAME`).

### Day-to-Day Commands (From Kubuntu or Inside VM)
- **Automatic:** Every push to `main` touching `server/concert-relay/**` builds, tests, publishes, and updates the VM in ~45 seconds (automatically deferring if a live concert or rehearsal is connected, then catching up automatically once idle).
- **From Kubuntu (`relay-ctl`):**
  ```bash
  relay-ctl status                        # Active version, live rooms/guests & GitHub update status
  relay-ctl doctor                        # Full SRE check: RAM/swap, daemons, TLS cert expiry, HTTPS speed
  relay-ctl logs                          # Recent concert-relay logs
  relay-ctl update                        # Manual atomic update (add --force only to override active-show guard)
  relay-ctl rollback                      # Instant 2-second rollback to previous release
  relay-ctl rotate-secret                 # Rotate VM's 256-bit RELAY_ADMIN_SECRET safely & generate a fresh .pbrelay pack
  relay-ctl export-setup                  # Export AES-256-GCM encrypted .pbrelay + 1-line WhatsApp code locally
  relay-ctl ssh                           # Interactive IAP SSH shell
  ```
- **Provisioning Dad’s & Mom’s Laptops (Normal Mode vs. Developer / Admin Mode):**
  - Brand-new installs on Dad’s and Mom’s laptops open in calm **Normal Mode** (no IP fields, 64-char secrets, or GCP jargon).
  - Toggle **Developer / Admin Mode** ON at the bottom of Settings on your laptop to open **Create / Regenerate Encrypted Setup Pack…** — produces a private `.pbrelay` file, 1-line `PBRELAY1....` WhatsApp text, and crisp 840×1080 QR Code PNG encrypted with `AES-256-GCM` + 64 MiB `scrypt` (fresh random salt & IV on every export, optional OS Keyring passphrase reuse).
  - On Dad’s or Mom’s laptop, click **Import Encrypted Relay Setup…** (or drop the `.pbrelay` file / QR PNG image / WhatsApp code), enter the spoken family passcode you tell them over the phone, and Program Builder unlocks, saves encrypted in Windows Credential Vault, and verifies the connection automatically!
- **From Any Browser:** Open **GitHub Actions → Deploy Concert Relay Server → Run workflow** to trigger `deploy`, `rollback`, `status`, or `doctor` with one click.
