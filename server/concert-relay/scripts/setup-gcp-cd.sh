#!/usr/bin/env bash
# Program Builder Concert Relay — One-Time Keyless GitHub Actions CD & VM Migration Bootstrap
#
# Run ONCE from your Kubuntu / Linux machine where `gcloud` is authenticated as the GCP Project Owner.
# Safe & idempotent — can be re-run anytime (even on a brand-new Linux distro!).
#
# What this script does end-to-end:
#   1. Enables GCP IAM, IAM Credentials, IAP, and OS Login APIs.
#   2. Creates Workload Identity Pool (`github-pool`) & OIDC Provider (`github-provider`)
#      locked strictly to `ddastoor/superutils` on `refs/heads/main`.
#   3. Creates least-privilege Service Account `concert-relay-deployer` with:
#        - roles/iam.workloadIdentityUser (scoped to ddastoor/superutils)
#        - roles/compute.osLogin (non-root, scoped strictly to `concert-relay` VM)
#        - roles/iap.tunnelResourceAccessor + roles/compute.viewer
#        - roles/iam.serviceAccountUser on the VM's attached compute SA (if any)
#   4. Installs `/usr/local/bin/concert-relay-ctl` + zero-wildcard `/etc/sudoers.d/concert-relay-deploy`
#      on your live VM over IAP SSH, and IMMEDIATELY upgrades your VM from legacy v1 -> latest
#      pre-built v2+ tarball (enabling the 10-min catch-up timer & freeing 121 MB `/opt/concert-relay/repo`).
#   5. Enables GCP OS Login (`enable-oslogin=TRUE`) on `concert-relay` and verifies both your
#      OS Login IAP SSH and live public HTTPS `/healthz`.
#   6. Installs `~/.local/bin/relay-ctl` locally for effortless 2-word VM commands.
#   7. Sets the 5 non-secret GitHub Actions variables via `gh` (if authenticated locally) OR prints them cleanly.
set -euo pipefail

GCP_PROJECT="${GCP_PROJECT:-concert-relay-mumbai}"
GCP_ZONE="${GCP_ZONE:-us-west1-a}"
GCP_VM="${GCP_VM:-concert-relay}"
GH_REPO="${GH_REPO:-ddastoor/superutils}"
WIF_POOL="${WIF_POOL:-github-pool}"
WIF_PROVIDER="${WIF_PROVIDER:-github-provider}"
SA_NAME="${SA_NAME:-concert-relay-deployer}"
RAW_BASE="https://raw.githubusercontent.com/${GH_REPO}/main/server/concert-relay/scripts"

c_step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
c_ok()   { printf '\033[1;32m  ✓ %s\033[0m\n' "$*"; }
c_warn() { printf '\033[1;33m  ! %s\033[0m\n' "$*"; }

command -v gcloud >/dev/null 2>&1 || { echo "ERROR: gcloud CLI is not installed." >&2; exit 1; }
command -v curl >/dev/null 2>&1 || { echo "ERROR: curl is not installed." >&2; exit 1; }

c_step "1/7 Verifying gcloud authentication & enabling required GCP APIs"
ACTIVE_ACCT=$(gcloud auth list --filter=status:ACTIVE --format='value(account)' | head -n 1 || true)
if [[ -z "$ACTIVE_ACCT" ]]; then
  echo "ERROR: Not logged into gcloud. Run: gcloud auth login" >&2
  exit 1
fi
gcloud config set project "$GCP_PROJECT" >/dev/null
PROJECT_NUM=$(gcloud projects describe "$GCP_PROJECT" --format='value(projectNumber)')
VM_EXT_IP=$(gcloud compute instances describe "$GCP_VM" --zone="$GCP_ZONE" --format='value(networkInterfaces[0].accessConfigs[0].natIP)')
VM_SA=$(gcloud compute instances describe "$GCP_VM" --zone="$GCP_ZONE" --format='value(serviceAccounts[0].email)' || true)
c_ok "Account: ${ACTIVE_ACCT} | Project: ${GCP_PROJECT} (#${PROJECT_NUM}) | VM: ${GCP_VM} (${VM_EXT_IP})"

gcloud services enable \
  iam.googleapis.com \
  iamcredentials.googleapis.com \
  iap.googleapis.com \
  oslogin.googleapis.com \
  --project="$GCP_PROJECT" --quiet
c_ok "Required GCP APIs enabled"

c_step "2/7 Creating Workload Identity Pool & GitHub OIDC Provider (locked to ${GH_REPO}@main)"
if ! gcloud iam workload-identity-pools describe "$WIF_POOL" --location=global --project="$GCP_PROJECT" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$WIF_POOL" \
    --location=global \
    --project="$GCP_PROJECT" \
    --display-name="GitHub Actions Pool" \
    --quiet
fi

ATTR_COND="assertion.repository=='${GH_REPO}' && assertion.ref=='refs/heads/main'"
if ! gcloud iam workload-identity-pools providers describe "$WIF_PROVIDER" \
  --workload-identity-pool="$WIF_POOL" --location=global --project="$GCP_PROJECT" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers create-oidc "$WIF_PROVIDER" \
    --workload-identity-pool="$WIF_POOL" \
    --location=global \
    --project="$GCP_PROJECT" \
    --display-name="GitHub Actions OIDC (${GH_REPO})" \
    --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.actor=assertion.actor,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition="$ATTR_COND" \
    --quiet
else
  gcloud iam workload-identity-pools providers update-oidc "$WIF_PROVIDER" \
    --workload-identity-pool="$WIF_POOL" \
    --location=global \
    --project="$GCP_PROJECT" \
    --attribute-condition="$ATTR_COND" \
    --quiet
fi
WIF_PROVIDER_FULL="projects/${PROJECT_NUM}/locations/global/workloadIdentityPools/${WIF_POOL}/providers/${WIF_PROVIDER}"
c_ok "WIF Provider ready: ${WIF_PROVIDER_FULL}"

c_step "3/7 Creating least-privilege Deployer Service Account & binding IAM roles"
DEPLOYER_SA="${SA_NAME}@${GCP_PROJECT}.iam.gserviceaccount.com"
if ! gcloud iam service-accounts describe "$DEPLOYER_SA" --project="$GCP_PROJECT" >/dev/null 2>&1; then
  gcloud iam service-accounts create "$SA_NAME" \
    --project="$GCP_PROJECT" \
    --display-name="Concert Relay GitHub Actions Deployer" \
    --quiet
  sleep 4
fi

SA_UNIQUE_ID=""
for _ in $(seq 1 10); do
  SA_UNIQUE_ID=$(gcloud iam service-accounts describe "$DEPLOYER_SA" --project="$GCP_PROJECT" --format='value(uniqueId)' 2>/dev/null || true)
  [[ -n "$SA_UNIQUE_ID" ]] && break
  sleep 2
done
if [[ -z "$SA_UNIQUE_ID" ]]; then
  echo "ERROR: Could not read uniqueId for ${DEPLOYER_SA}" >&2
  exit 1
fi
DEPLOYER_LINUX_USER="sa_${SA_UNIQUE_ID}"

# Allow GitHub Actions OIDC (ddastoor/superutils) to impersonate ONLY this deployer SA
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER_SA" \
  --project="$GCP_PROJECT" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUM}/locations/global/workloadIdentityPools/${WIF_POOL}/attribute.repository/${GH_REPO}" \
  --quiet >/dev/null

# Non-root OS Login scoped strictly to the concert-relay VM instance
gcloud compute instances add-iam-policy-binding "$GCP_VM" \
  --project="$GCP_PROJECT" \
  --zone="$GCP_ZONE" \
  --role="roles/compute.osLogin" \
  --member="serviceAccount:${DEPLOYER_SA}" \
  --quiet >/dev/null

# IAP tunneling + read-only compute metadata lookup (required by `gcloud compute ssh --tunnel-through-iap`)
gcloud projects add-iam-policy-binding "$GCP_PROJECT" \
  --role="roles/iap.tunnelResourceAccessor" \
  --member="serviceAccount:${DEPLOYER_SA}" \
  --quiet >/dev/null

gcloud projects add-iam-policy-binding "$GCP_PROJECT" \
  --role="roles/compute.viewer" \
  --member="serviceAccount:${DEPLOYER_SA}" \
  --quiet >/dev/null

# If VM has an attached Compute SA, OS Login requires iam.serviceAccountUser on that VM SA
if [[ -n "$VM_SA" ]]; then
  gcloud iam service-accounts add-iam-policy-binding "$VM_SA" \
    --project="$GCP_PROJECT" \
    --role="roles/iam.serviceAccountUser" \
    --member="serviceAccount:${DEPLOYER_SA}" \
    --quiet >/dev/null
fi
c_ok "Deployer SA ready: ${DEPLOYER_SA} (OS Login user: ${DEPLOYER_LINUX_USER})"

c_step "4/7 Bootstrapping concert-relay-ctl, strict sudoers & upgrading live VM to latest tarball"
REMOTE_SCRIPT=$(cat <<EOF
set -euo pipefail
echo "--> Installing /usr/local/bin/concert-relay-ctl..."
sudo curl -fsSL "${RAW_BASE}/concert-relay-ctl" -o /usr/local/bin/concert-relay-ctl.new
sudo chmod 0755 /usr/local/bin/concert-relay-ctl.new
sudo chown root:root /usr/local/bin/concert-relay-ctl.new
sudo mv -f /usr/local/bin/concert-relay-ctl.new /usr/local/bin/concert-relay-ctl

echo "--> Installing zero-wildcard sudoers policy for ${DEPLOYER_LINUX_USER}..."
sudo tee /etc/sudoers.d/concert-relay-deploy.tmp >/dev/null <<'SUDOEOF'
Defaults!/usr/local/bin/concert-relay-ctl env_reset
${DEPLOYER_LINUX_USER} ALL=(root) NOPASSWD: /usr/local/bin/concert-relay-ctl update, /usr/local/bin/concert-relay-ctl update --force, /usr/local/bin/concert-relay-ctl rollback, /usr/local/bin/concert-relay-ctl rollback --force, /usr/local/bin/concert-relay-ctl status, /usr/local/bin/concert-relay-ctl health, /usr/local/bin/concert-relay-ctl doctor, /usr/local/bin/concert-relay-ctl logs
SUDOEOF
sudo chmod 0440 /etc/sudoers.d/concert-relay-deploy.tmp
sudo chown root:root /etc/sudoers.d/concert-relay-deploy.tmp
sudo visudo -cf /etc/sudoers.d/concert-relay-deploy.tmp
sudo mv -f /etc/sudoers.d/concert-relay-deploy.tmp /etc/sudoers.d/concert-relay-deploy

echo "--> Migrating & upgrading live Concert Relay VM to latest verified GitHub Release tarball..."
sudo /usr/local/bin/concert-relay-ctl update
EOF
)

gcloud compute ssh "$GCP_VM" \
  --project="$GCP_PROJECT" \
  --zone="$GCP_ZONE" \
  --tunnel-through-iap \
  --command="$REMOTE_SCRIPT"
c_ok "VM migrated to atomic tarball releases & upgraded cleanly!"

c_step "5/7 Enabling GCP OS Login on ${GCP_VM} & verifying SSH + HTTPS"
gcloud compute instances add-metadata "$GCP_VM" \
  --project="$GCP_PROJECT" \
  --zone="$GCP_ZONE" \
  --metadata=enable-oslogin=TRUE \
  --quiet
sleep 3

# Verify your interactive OS Login IAP SSH works immediately
gcloud compute ssh "$GCP_VM" \
  --project="$GCP_PROJECT" \
  --zone="$GCP_ZONE" \
  --tunnel-through-iap \
  --command="whoami && sudo /usr/local/bin/concert-relay-ctl status"

if [[ -n "$VM_EXT_IP" ]]; then
  curl -fsSL -w "\n  Live HTTPS: Connect %{time_connect}s | TLS %{time_appconnect}s | Total %{time_starttransfer}s\n" "https://${VM_EXT_IP}/healthz"
fi
c_ok "OS Login & live HTTPS verified!"

c_step "6/7 Installing local ~/.local/bin/relay-ctl helper"
mkdir -p "${HOME}/.local/bin"
curl -fsSL "${RAW_BASE}/relay-ctl.sh" -o "${HOME}/.local/bin/relay-ctl"
chmod 0755 "${HOME}/.local/bin/relay-ctl"
c_ok "Installed ${HOME}/.local/bin/relay-ctl (try: relay-ctl doctor)"

c_step "7/7 Configuring GitHub Actions Repository Variables (5 non-secret values)"
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  gh variable set GCP_WIF_PROVIDER --repo "$GH_REPO" --body "$WIF_PROVIDER_FULL"
  gh variable set GCP_DEPLOY_SA    --repo "$GH_REPO" --body "$DEPLOYER_SA"
  gh variable set GCP_PROJECT      --repo "$GH_REPO" --body "$GCP_PROJECT"
  gh variable set GCP_ZONE         --repo "$GH_REPO" --body "$GCP_ZONE"
  gh variable set GCP_VM_NAME      --repo "$GH_REPO" --body "$GCP_VM"
  c_ok "All 5 GitHub Actions variables configured automatically on ${GH_REPO}!"
else
  c_warn "gh CLI not authenticated on this machine — set these 5 non-secret Variables on ${GH_REPO}"
  c_warn "(GitHub -> Settings -> Secrets and variables -> Actions -> Variables, or paste these lines to Antigravity):"
  cat <<VAREOF

GCP_WIF_PROVIDER=${WIF_PROVIDER_FULL}
GCP_DEPLOY_SA=${DEPLOYER_SA}
GCP_PROJECT=${GCP_PROJECT}
GCP_ZONE=${GCP_ZONE}
GCP_VM_NAME=${GCP_VM}

VAREOF
fi

printf '\n\033[1;32mALL DONE ✓ Your Concert Relay VM is upgraded and ready for keyless GitHub Actions auto-deploy!\033[0m\n'
