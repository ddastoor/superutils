#!/usr/bin/env bash
# Program Builder Concert Relay — Local Kubuntu / Linux Control Wrapper (relay-ctl)
# Wraps `gcloud compute ssh ... --tunnel-through-iap` so you never have to remember flags.
#
# Usage:
#   relay-ctl status | doctor | health | logs | update [--force] | rollback [--force] | ssh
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
  status|doctor|health|logs)
    exec "${ssh_base[@]}" --command="sudo /usr/local/bin/concert-relay-ctl ${CMD}"
    ;;
  -h|--help)
    cat <<'EOF'
Usage: relay-ctl <command>
  status              Show live VM relay version, active rooms/guests & GitHub update status
  doctor              Full SRE report (RAM/swap, disk, daemons, Let's Encrypt expiry, HTTPS speed)
  health              Print authenticated /api/admin/health JSON from the VM
  logs                Show the last 60 lines of concert-relay logs
  update [--force]    Pull & atomically deploy latest verified tarball (refuses restart if show is live unless --force)
  rollback [--force]  Instantly switch back to the previous release on the VM
  ssh                 Open an interactive IAP SSH shell on the concert-relay VM
EOF
    ;;
  *)
    echo "Unknown command: $CMD (run: relay-ctl --help)" >&2
    exit 2
    ;;
esac
