// Fast, zero-fpm native Debian (.deb) packager using system /usr/bin/dpkg-deb
// Packages release/linux-unpacked/ into release/Program-Builder-Linux.deb.
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const unpackedDir = join(root, 'release', 'linux-unpacked');
const outDeb = join(root, 'release', 'Program-Builder-Linux.deb');
const stageDir = join(root, 'release', '.deb-stage');

if (!existsSync(unpackedDir)) {
  throw new Error(`Missing ${unpackedDir}. Run electron-builder --linux AppImage --x64 first.`);
}

function dirSizeKb(dir) {
  let bytes = 0;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) bytes += dirSizeKb(full) * 1024;
    else if (ent.isFile()) bytes += statSync(full).size;
  }
  return Math.ceil(bytes / 1024);
}

rmSync(stageDir, { recursive: true, force: true });
mkdirSync(join(stageDir, 'DEBIAN'), { recursive: true });
mkdirSync(join(stageDir, 'opt', 'Program Builder'), { recursive: true });
mkdirSync(join(stageDir, 'usr', 'share', 'applications'), { recursive: true });
mkdirSync(join(stageDir, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps'), { recursive: true });

cpSync(unpackedDir, join(stageDir, 'opt', 'Program Builder'), { recursive: true, preserveTimestamps: true });
copyFileSync(
  join(root, 'build', 'icon.png'),
  join(stageDir, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps', 'program-builder-desktop.png'),
);

const desktopEntry = `[Desktop Entry]
Name=Program Builder
Comment=Music & Concert Program Studio with Program Notes and Attendance Tracker
Exec="/opt/Program Builder/program-builder-desktop" %U
Terminal=false
Type=Application
Icon=program-builder-desktop
StartupWMClass=program-builder-desktop
Categories=AudioVideo;Audio;Music;
`;
writeFileSync(join(stageDir, 'usr', 'share', 'applications', 'program-builder-desktop.desktop'), desktopEntry);

const installedKb = dirSizeKb(join(stageDir, 'opt', 'Program Builder'));
const control = `Package: program-builder-desktop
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
writeFileSync(join(stageDir, 'DEBIAN', 'control'), control);

const postinst = `#!/bin/bash
set -e
ln -sf "/opt/Program Builder/program-builder-desktop" /usr/bin/program-builder-desktop
if [ -f "/opt/Program Builder/chrome-sandbox" ]; then
  chmod 4755 "/opt/Program Builder/chrome-sandbox" || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q /usr/share/icons/hicolor || true
fi
`;
const postrm = `#!/bin/bash
set -e
rm -f /usr/bin/program-builder-desktop
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
`;
writeFileSync(join(stageDir, 'DEBIAN', 'postinst'), postinst);
writeFileSync(join(stageDir, 'DEBIAN', 'postrm'), postrm);
chmodSync(join(stageDir, 'DEBIAN', 'postinst'), 0o755);
chmodSync(join(stageDir, 'DEBIAN', 'postrm'), 0o755);

rmSync(outDeb, { force: true });
execFileSync('dpkg-deb', ['--build', '--root-owner-group', '-Zgzip', stageDir, outDeb], { stdio: 'inherit' });
rmSync(stageDir, { recursive: true, force: true });
console.log(`Built ${outDeb}`);
