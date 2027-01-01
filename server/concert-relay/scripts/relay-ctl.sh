#!/usr/bin/env bash
# Program Builder Concert Relay — Local Kubuntu / Linux Control Wrapper (relay-ctl)
# Wraps `gcloud compute ssh ... --tunnel-through-iap` so you never have to remember flags,
# plus 1-command Admin Secret rotation (`rotate-secret`) & local AES-256-GCM encrypted setup pack
# generation (`export-setup`) where your spoken family passcode NEVER leaves your Kubuntu laptop!
#
# Usage:
#   relay-ctl status | doctor | health | logs | update [--force] | rollback [--force]
#   relay-ctl export-setup [output.pbrelay]
#   relay-ctl rotate-secret [--force]
#   relay-ctl ssh
set -euo pipefail

GCP_PROJECT="${GCP_PROJECT:-concert-relay-mumbai}"
GCP_ZONE="${GCP_ZONE:-us-west1-a}"
GCP_VM="${GCP_VM:-concert-relay}"

CMD="${1:-status}"
shift || true

ssh_base=(
  gcloud compute ssh "$GCP_VM"
  --project="$GCP_PROJECT"
  --zone="$GCP_ZONE"
  --tunnel-through-iap
)

# Local Node.js AES-256-GCM + 64 MiB scrypt PBRELAY1 encryptor (byte-for-byte identical to Program Builder Desktop!)
run_local_export_setup() {
  local out_file="${1:-Program_Builder_Relay_Setup.pbrelay}"
  local max_aud="${2:-50}"
  command -v node >/dev/null 2>&1 || { echo "ERROR: Node.js 22+ is required locally for export-setup." >&2; exit 1; }

  echo "Fetching Relay Static IP & Admin Secret securely over GCP IAP SSH..."
  local remote_meta
  remote_meta=$("${ssh_base[@]}" --command='
    set -euo pipefail
    IP=$(sudo grep -Eo "default_sni[[:space:]]+[0-9.]+" /etc/caddy/Caddyfile 2>/dev/null | awk "{print \$2}" | head -n 1 || true)
    SEC=$(sudo grep "^RELAY_ADMIN_SECRET=" /etc/concert-relay/env | head -n 1 | cut -d= -f2- | tr -d "\r")
    printf "URL=https://%s\nSECRET=%s\n" "$IP" "$SEC"
  ')

  local relay_url relay_secret
  relay_url=$(printf '%s\n' "$remote_meta" | grep '^URL=' | head -n 1 | cut -d= -f2-)
  relay_secret=$(printf '%s\n' "$remote_meta" | grep '^SECRET=' | head -n 1 | cut -d= -f2-)
  if [[ -z "$relay_url" || "$relay_url" == "https://" || ${#relay_secret} -lt 16 ]]; then
    echo "ERROR: Could not read Relay URL or RELAY_ADMIN_SECRET from VM." >&2
    exit 1
  fi

  local pass="${PB_SETUP_PASSPHRASE:-}"
  if [[ -z "$pass" ]]; then
    printf 'Enter spoken family passcode (press Enter to auto-generate one, input hidden): '
    read -r -s pass
    printf '\n'
  fi

  local generated_pass=""
  if [[ -z "$pass" ]]; then
    pass=$(node -e '
      const { randomInt } = require("node:crypto");
      const w = ["beethoven","mozart","chopin","vivaldi","bach","brahms","handel","verdi","sonata","prelude","nocturne","sitar","raga"];
      process.stdout.write(`${w[randomInt(0, w.length)]}-${randomInt(1000, 10000)}`);
    ')
    generated_pass="$pass"
  fi

  RELAY_URL="$relay_url" RELAY_SECRET="$relay_secret" RELAY_PASS="$pass" RELAY_MAX="$max_aud" OUT_FILE="$out_file" node -e '
    const crypto = require("node:crypto");
    const fs = require("node:fs");
    const pass = (process.env.RELAY_PASS || "").trim();
    if (pass.length < 4) { console.error("Passcode must be at least 4 characters."); process.exit(1); }
    const payloadObj = {
      u: process.env.RELAY_URL.trim(),
      s: process.env.RELAY_SECRET.trim(),
      m: Math.max(5, Math.min(200, Number(process.env.RELAY_MAX) || 50)),
      ts: Math.floor(Date.now() / 1000),
    };
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = crypto.scryptSync(pass, salt, 32, { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from("PBRELAY1", "utf8"));
    const ct = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(payloadObj), "utf8")), cipher.final()]);
    const tag = cipher.getAuthTag();
    const wire = Buffer.concat([Buffer.from([0x01]), salt, iv, tag, ct]);
    const b64u = wire.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    const token = `PBRELAY1.${b64u}`;
    const fileJson = JSON.stringify({
      format: "program-builder-relay-setup-v1",
      createdAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      hint: "Import this file in Program Builder Desktop -> Settings -> Live Concert Cloud Relay using the spoken family passcode.",
      payload: token,
    }, null, 2) + "\n";
    fs.writeFileSync(process.env.OUT_FILE, fileJson, { mode: 0o600 });
    console.log("");
    console.log("✓ Encrypted Setup Pack saved: " + process.env.OUT_FILE);
    console.log("");
    console.log("=== Copyable 1-Line WhatsApp Code (tell spoken passcode verbally!) ===");
    console.log(token);
  '

  if [[ -n "$generated_pass" ]]; then
    echo ""
    echo "=== Auto-Generated Spoken Family Passcode (tell Dad/Mom over phone!) ==="
    echo "  ${generated_pass}"
  fi
}

case "$CMD" in
  ssh)
    exec "${ssh_base[@]}"
    ;;
  update|rollback)
    if [[ "${1:-}" == "--force" ]]; then
      exec "${ssh_base[@]}" --command="sudo /usr/local/bin/concert-relay-ctl ${CMD} --force"
    elif [[ $# -eq 0 ]]; then
      exec "${ssh_base[@]}" --command="sudo /usr/local/bin/concert-relay-ctl ${CMD}"
    else
      echo "Usage: relay-ctl ${CMD} [--force]" >&2
      exit 2
    fi
    ;;
  rotate-secret)
    force_arg=""
    if [[ "${1:-}" == "--force" ]]; then
      force_arg=" --force"
    elif [[ $# -gt 0 ]]; then
      echo "Usage: relay-ctl rotate-secret [--force]" >&2
      exit 2
    fi
    "${ssh_base[@]}" --command="sudo /usr/local/bin/concert-relay-ctl rotate-secret${force_arg}"
    printf '\nGenerate an updated encrypted .pbrelay setup pack for Dad & Mom now? [Y/n] '
    read -r ans || ans="n"
    if [[ -z "$ans" || "$ans" =~ ^[Yy]$ ]]; then
      run_local_export_setup "Program_Builder_Relay_Setup.pbrelay" "50"
    fi
    ;;
  export-setup)
    run_local_export_setup "${1:-Program_Builder_Relay_Setup.pbrelay}" "${2:-50}"
    ;;
  status|doctor|health|logs)
    exec "${ssh_base[@]}" --command="sudo /usr/local/bin/concert-relay-ctl ${CMD}"
    ;;
  -h|--help)
    cat <<'EOF'
Usage: relay-ctl <command>
  status                        Show live VM relay version, active rooms/guests & GitHub update status
  doctor                        Full SRE report (RAM/swap, disk, daemons, Let's Encrypt expiry, HTTPS speed)
  health                        Print authenticated /api/admin/health JSON from the VM
  logs                          Show the last 60 lines of concert-relay logs
  update [--force]              Pull & atomically deploy latest verified tarball (refuses restart if show is live unless --force)
  rollback [--force]            Instantly switch back to the previous release on the VM
  rotate-secret [--force]       Rotate the VM's 256-bit RELAY_ADMIN_SECRET atomically & optionally export a new .pbrelay pack
  export-setup [out.pbrelay]    Encrypt VM URL + Secret locally (AES-256-GCM + scrypt) into .pbrelay + 1-line WhatsApp code
  ssh                           Open an interactive IAP SSH shell on the concert-relay VM
EOF
    ;;
  *)
    echo "Unknown command: $CMD (run: relay-ctl --help)" >&2
    exit 2
    ;;
esac
