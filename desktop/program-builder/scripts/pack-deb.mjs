// Fast, zero-fpm native Debian (.deb) packager using system /usr/bin/dpkg-deb
// Packages release/linux-unpacked/ into release/Program-Builder-Linux.deb.
//
// Linux reliability engineering:
// - Space-free install directory `/opt/program-builder-desktop/` (eliminates .desktop/KIO/AppArmor quoting bugs)
// - Smart `/usr/bin/program-builder-desktop` wrapper auto-detecting Wayland vs X11, setting consistent
//   `--class=program-builder-desktop` for KDE Plasma & GNOME taskbar pinning, and falling back cleanly
//   to `--no-sandbox` when Ubuntu 24.04+/26.04 AppArmor or KDE systemd `NoNewPrivs=1` scopes block setuid sandbox
// - Official Ubuntu 24.04+/26.04 AppArmor profile (`/etc/apparmor.d/program-builder-desktop`, abi/4.0) installed
//   conditionally in postinst ONLY when the host ships `/etc/apparmor.d/abi/4.0` (safe on Ubuntu 22.04/Debian too!)
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const APP_ID = 'program-builder-desktop';
const OPT_DIR = `/opt/${APP_ID}`;
const BIN_PATH = `${OPT_DIR}/${APP_ID}`;
const WRAPPER_PATH = `/usr/bin/${APP_ID}`;

function dirSizeKb(dir) {
  let bytes = 0;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) bytes += dirSizeKb(full) * 1024;
    else if (ent.isFile()) bytes += statSync(full).size;
  }
  return Math.ceil(bytes / 1024);
}

export function buildLinuxLauncherScript() {
  return `#!/bin/sh
# Program Builder Desktop — Smart Linux Launcher (Wayland/X11 auto-detect + Ubuntu 24/26 sandbox guard)
set -e

APP_BIN="\${PB_APP_BIN:-${BIN_PATH}}"
SANDBOX_BIN="\${PB_SANDBOX_BIN:-${OPT_DIR}/chrome-sandbox}"
APPARMOR_PROFILE="\${PB_APPARMOR_PROFILE:-/etc/apparmor.d/${APP_ID}}"

# Respect explicit user override if --ozone-platform* or --no-sandbox already passed
HAS_OZONE=0
HAS_SANDBOX_FLAG=0
for arg in "$@"; do
  case "$arg" in
    --ozone-platform=*|--ozone-platform-hint=*) HAS_OZONE=1 ;;
    --no-sandbox) HAS_SANDBOX_FLAG=1 ;;
  esac
done

# 1. Auto-detect Wayland vs X11 cleanly (verifying live Wayland socket before enabling Wayland!)
OZONE_FLAGS=""
if [ "$HAS_OZONE" = "0" ]; then
  LIVE_WAYLAND=0
  if [ -n "\${WAYLAND_DISPLAY:-}" ]; then
    case "\${WAYLAND_DISPLAY}" in
      /*) [ -S "\${WAYLAND_DISPLAY}" ] && LIVE_WAYLAND=1 ;;
      *)
        RUNTIME_DIR="\${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
        [ -S "\${RUNTIME_DIR}/\${WAYLAND_DISPLAY}" ] && LIVE_WAYLAND=1
        ;;
    esac
  fi

  if [ "\${XDG_SESSION_TYPE:-}" = "wayland" ] && [ "$LIVE_WAYLAND" = "1" -o -z "\${DISPLAY:-}" ]; then
    OZONE_FLAGS="--ozone-platform-hint=auto --enable-features=UseOzonePlatform,WaylandWindowDecorations --enable-wayland-ime"
  elif [ "\${XDG_SESSION_TYPE:-}" != "x11" ] && [ "$LIVE_WAYLAND" = "1" ]; then
    OZONE_FLAGS="--ozone-platform-hint=auto --enable-features=UseOzonePlatform,WaylandWindowDecorations --enable-wayland-ime"
  else
    OZONE_FLAGS="--ozone-platform=x11"
  fi
fi

# 2. Prevent silent Chromium SIGTRAP sandbox aborts when launched from KDE/GNOME pinned taskbar scopes
#    on Ubuntu 24.04+/26.04 (apparmor_restrict_unprivileged_userns=1 or NoNewPrivs=1)
SANDBOX_FLAG=""
if [ "$HAS_SANDBOX_FLAG" = "0" ]; then
  NO_NEW_PRIVS=0
  if grep -qs '^NoNewPrivs:[[:space:]]*1' "\${PB_PROC_STATUS:-/proc/self/status}" 2>/dev/null; then
    NO_NEW_PRIVS=1
  fi

  USERNS_RESTRICTED=0
  USERNS_SYSCTL="\${PB_USERNS_SYSCTL:-/proc/sys/kernel/apparmor_restrict_unprivileged_userns}"
  if [ -r "$USERNS_SYSCTL" ] && [ "$(cat "$USERNS_SYSCTL" 2>/dev/null)" = "1" ]; then
    USERNS_RESTRICTED=1
  fi

  HAS_SUID_SANDBOX=0
  if [ -u "$SANDBOX_BIN" ] && [ "$(stat -c '%u' "$SANDBOX_BIN" 2>/dev/null || echo 1)" = "0" ] && [ "$NO_NEW_PRIVS" = "0" ]; then
    HAS_SUID_SANDBOX=1
  fi

  if [ "$USERNS_RESTRICTED" = "1" ]; then
    # On Ubuntu 24/26, if AppArmor profile is missing OR NoNewPrivs blocks SUID sandbox fallback, use --no-sandbox
    if [ ! -f "$APPARMOR_PROFILE" ] && [ "$HAS_SUID_SANDBOX" = "0" ]; then
      SANDBOX_FLAG="--no-sandbox"
    elif [ "$NO_NEW_PRIVS" = "1" ] && [ ! -f "$APPARMOR_PROFILE" ]; then
      SANDBOX_FLAG="--no-sandbox"
    fi
  elif [ "$HAS_SUID_SANDBOX" = "0" ]; then
    CLONE_SYSCTL="\${PB_CLONE_SYSCTL:-/proc/sys/kernel/unprivileged_userns_clone}"
    if [ -r "$CLONE_SYSCTL" ] && [ "$(cat "$CLONE_SYSCTL" 2>/dev/null)" = "0" ]; then
      SANDBOX_FLAG="--no-sandbox"
    fi
  fi
fi

# 3. Always bind consistent WM_CLASS / Wayland xdg_toplevel app_id matching program-builder-desktop.desktop
# shellcheck disable=SC2086
exec "$APP_BIN" --class=${APP_ID} $OZONE_FLAGS $SANDBOX_FLAG "$@"
`;
}

function runPackDeb() {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const unpackedDir = join(root, 'release', 'linux-unpacked');
  const outDeb = join(root, 'release', 'Program-Builder-Linux.deb');
  const stageDir = join(root, 'release', '.deb-stage');

  if (!existsSync(unpackedDir)) {
    throw new Error(`Missing ${unpackedDir}. Run electron-builder --linux AppImage --x64 first.`);
  }

  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(join(stageDir, 'DEBIAN'), { recursive: true });
  mkdirSync(join(stageDir, 'opt', APP_ID), { recursive: true });
  mkdirSync(join(stageDir, 'usr', 'bin'), { recursive: true });
  mkdirSync(join(stageDir, 'usr', 'share', 'applications'), { recursive: true });
  mkdirSync(join(stageDir, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps'), { recursive: true });

  cpSync(unpackedDir, join(stageDir, 'opt', APP_ID), { recursive: true, preserveTimestamps: true });
  copyFileSync(
    join(root, 'build', 'icon.png'),
    join(stageDir, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps', `${APP_ID}.png`),
  );

  const wrapperDest = join(stageDir, 'usr', 'bin', APP_ID);
  writeFileSync(wrapperDest, buildLinuxLauncherScript(), 'utf8');
  chmodSync(wrapperDest, 0o755);

  const desktopEntry = `[Desktop Entry]
Version=1.0
Type=Application
Name=Program Builder
GenericName=Concert & Music Program Studio
Comment=Music & Concert Program Studio with Program Notes and Attendance Tracker
Exec=${WRAPPER_PATH} %U
TryExec=${WRAPPER_PATH}
Terminal=false
Icon=${APP_ID}
StartupWMClass=${APP_ID}
StartupNotify=true
Categories=AudioVideo;Audio;Music;
Keywords=concert;music;program;audio;video;presentation;
`;
  writeFileSync(join(stageDir, 'usr', 'share', 'applications', `${APP_ID}.desktop`), desktopEntry, 'utf8');

  const installedKb = dirSizeKb(join(stageDir, 'opt', APP_ID));
  const control = `Package: ${APP_ID}
Version: ${pkg.version}
Architecture: amd64
Maintainer: ddastoor <ddastoor@users.noreply.github.com>
Installed-Size: ${installedKb}
Depends: libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0, libuuid1, libsecret-1-0
Recommends: libappindicator3-1
Section: sound
Priority: optional
Homepage: ${pkg.homepage}
Description: Music & Concert Program Studio with Program Notes and Attendance Tracker
 Program Builder Desktop — self-contained concert and music appreciation
 program studio for Windows and Linux.
`;
  writeFileSync(join(stageDir, 'DEBIAN', 'control'), control, 'utf8');

  const postinst = `#!/bin/bash
set -e

if [ -f "${OPT_DIR}/chrome-sandbox" ]; then
  chown root:root "${OPT_DIR}/chrome-sandbox" || true
  chmod 4755 "${OPT_DIR}/chrome-sandbox" || true
fi

# Install & load Ubuntu 24.04+/26.04 AppArmor userns profile ONLY when host supports abi/4.0
if [ -f /etc/apparmor.d/abi/4.0 ] && [ -d /etc/apparmor.d ]; then
  cat > /etc/apparmor.d/${APP_ID} <<'AAEOF'
# Allows Program Builder Desktop (Electron/Chromium) to use unprivileged user namespaces on Ubuntu 24.04+/26.04+
abi <abi/4.0>,
include <tunables/global>

profile ${APP_ID} ${BIN_PATH} flags=(unconfined) {
  userns,

  include if exists <local/${APP_ID}>
}
AAEOF
  chmod 0644 /etc/apparmor.d/${APP_ID} || true
  if command -v apparmor_parser >/dev/null 2>&1; then
    apparmor_parser -r -T -W /etc/apparmor.d/${APP_ID} || true
  fi
fi

# Compatibility shim so any pinned taskbar shortcut from pre-v1.0.23 pointing at '/opt/Program Builder/program-builder-desktop'
# transparently launches through our smart Wayland/X11 wrapper instead of breaking!
mkdir -p "/opt/Program Builder"
ln -sf "${WRAPPER_PATH}" "/opt/Program Builder/${APP_ID}" || true

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q /usr/share/icons/hicolor || true
fi
`;

  const postrm = `#!/bin/bash
set -e
if [ "$1" = "remove" ] || [ "$1" = "purge" ]; then
  rm -f "/opt/Program Builder/${APP_ID}" || true
  rmdir "/opt/Program Builder" 2>/dev/null || true
  if [ -f /etc/apparmor.d/${APP_ID} ]; then
    rm -f /etc/apparmor.d/${APP_ID} || true
    if command -v apparmor_parser >/dev/null 2>&1; then
      apparmor_parser -R /etc/apparmor.d/${APP_ID} 2>/dev/null || true
    fi
  fi
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
`;
  writeFileSync(join(stageDir, 'DEBIAN', 'postinst'), postinst, 'utf8');
  writeFileSync(join(stageDir, 'DEBIAN', 'postrm'), postrm, 'utf8');
  chmodSync(join(stageDir, 'DEBIAN', 'postinst'), 0o755);
  chmodSync(join(stageDir, 'DEBIAN', 'postrm'), 0o755);

  rmSync(outDeb, { force: true });
  execFileSync('dpkg-deb', ['--build', '--root-owner-group', '-Zgzip', stageDir, outDeb], { stdio: 'inherit' });
  rmSync(stageDir, { recursive: true, force: true });
  console.log(`Built ${outDeb}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runPackDeb();
}
