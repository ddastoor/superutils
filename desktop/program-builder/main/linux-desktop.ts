// Linux desktop runtime helpers:
// 1) Automatic Wayland vs X11 detection (validating Wayland socket presence so stale env vars fall back to X11)
// 2) Consistent WM_CLASS / Wayland xdg-toplevel app_id (`program-builder-desktop`) for KDE & GNOME taskbar pinning
// 3) Persistent .AppImage desktop entry registration (so pinning an AppImage never points at ephemeral /tmp/.mount_*)
// 4) Automatic cleanup of stale user-local .desktop overrides when running the system .deb install
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, posix } from 'node:path';

export const LINUX_DESKTOP_ID = 'program-builder-desktop';
export const LINUX_DESKTOP_FILENAME = `${LINUX_DESKTOP_ID}.desktop`;

export interface LinuxDisplayDecision {
  session: 'wayland' | 'x11';
  switches: Array<[string, string?]>;
}

/**
 * Resolves the Wayland display socket path (if any) and decides whether to launch Electron on
 * native Wayland (with crisp decorations & IME) or cleanly on X11.
 */
export function detectLinuxDisplaySession(
  env: NodeJS.ProcessEnv = process.env,
  socketExists: (p: string) => boolean = existsSync,
): LinuxDisplayDecision {
  const sessionType = String(env.XDG_SESSION_TYPE || '').trim().toLowerCase();
  const waylandDisplay = String(env.WAYLAND_DISPLAY || '').trim();
  const runtimeDir = String(env.XDG_RUNTIME_DIR || '').trim();

  let hasLiveWaylandSocket = false;
  if (waylandDisplay) {
    if (waylandDisplay.startsWith('/')) {
      hasLiveWaylandSocket = socketExists(waylandDisplay);
    } else if (runtimeDir) {
      hasLiveWaylandSocket = socketExists(posix.join(runtimeDir, waylandDisplay));
    } else {
      // No XDG_RUNTIME_DIR set (rare container/custom session): trust explicit sessionType === 'wayland'
      hasLiveWaylandSocket = sessionType === 'wayland';
    }
  }

  const wantsWayland = (sessionType === 'wayland' && (hasLiveWaylandSocket || !env.DISPLAY))
    || (sessionType !== 'x11' && hasLiveWaylandSocket);

  if (wantsWayland) {
    return {
      session: 'wayland',
      switches: [
        ['ozone-platform-hint', 'auto'],
        ['enable-features', 'UseOzonePlatform,WaylandWindowDecorations'],
        ['enable-wayland-ime'],
      ],
    };
  }

  return {
    session: 'x11',
    switches: [['ozone-platform', 'x11']],
  };
}

/** Quotes an executable path safely for Freedesktop Desktop Entry `Exec=` lines. */
export function formatDesktopExecPath(absPath: string): string {
  if (/^[/0-9A-Za-z._-]+$/.test(absPath)) return absPath;
  const escaped = absPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$').replace(/`/g, '\\`');
  return `"${escaped}"`;
}

/** Generates a standards-compliant Freedesktop `.desktop` file for Program Builder on Linux. */
export function buildLinuxDesktopEntry(opts: {
  execLine: string;
  tryExec?: string;
  iconName?: string;
}): string {
  const lines = [
    '[Desktop Entry]',
    'Version=1.0',
    'Type=Application',
    'Name=Program Builder',
    'GenericName=Concert & Music Program Studio',
    'Comment=Music & Concert Program Studio with Program Notes and Attendance Tracker',
    `Exec=${opts.execLine}`,
    ...(opts.tryExec ? [`TryExec=${opts.tryExec}`] : []),
    'Terminal=false',
    `Icon=${opts.iconName || LINUX_DESKTOP_ID}`,
    `StartupWMClass=${LINUX_DESKTOP_ID}`,
    'StartupNotify=true',
    'Categories=AudioVideo;Audio;Music;',
    'Keywords=concert;music;program;audio;video;presentation;',
  ];
  return lines.join('\n') + '\n';
}

/**
 * Keeps user-local `~/.local/share/applications/program-builder-desktop.desktop` healthy on Linux:
 * - When launched from a portable `.AppImage` (`env.APPIMAGE`), registers the REAL persistent `.AppImage`
 *   path + icon so pinning to KDE Plasma / GNOME taskbar works permanently after closing!
 * - When launched from the installed `.deb` (no `APPIMAGE`), automatically removes any stale user-local
 *   `.desktop` override pointing at a missing path (e.g., an old `/tmp/.mount_*` or moved `/opt/Program Builder`).
 */
export function syncLinuxDesktopIntegration(opts: {
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  iconSourcePath?: string;
  systemDesktopExists?: boolean;
}): { action: 'appimage-registered' | 'stale-override-removed' | 'noop'; desktopPath: string } {
  const env = opts.env || process.env;
  const home = opts.homeDir || homedir();
  const appsDir = join(home, '.local', 'share', 'applications');
  const iconsDir = join(home, '.local', 'share', 'icons', 'hicolor', '512x512', 'apps');
  const desktopPath = join(appsDir, LINUX_DESKTOP_FILENAME);
  const iconDest = join(iconsDir, `${LINUX_DESKTOP_ID}.png`);

  const appImage = String(env.APPIMAGE || '').trim();
  if (appImage && existsSync(appImage)) {
    mkdirSync(appsDir, { recursive: true });
    mkdirSync(iconsDir, { recursive: true });
    if (opts.iconSourcePath && existsSync(opts.iconSourcePath)) {
      try { copyFileSync(opts.iconSourcePath, iconDest); } catch { /* ignore */ }
    }
    const execLine = `${formatDesktopExecPath(appImage)} --class=${LINUX_DESKTOP_ID} --ozone-platform-hint=auto --no-sandbox %U`;
    const entry = buildLinuxDesktopEntry({
      execLine,
      tryExec: appImage,
      iconName: existsSync(iconDest) ? iconDest : LINUX_DESKTOP_ID,
    });
    const prev = existsSync(desktopPath) ? readFileSync(desktopPath, 'utf8') : '';
    if (prev !== entry) writeFileSync(desktopPath, entry, 'utf8');
    return { action: 'appimage-registered', desktopPath };
  }

  // Running installed .deb (not AppImage): remove stale user-local override if it points to a deleted binary/path
  const hasSysDesktop = opts.systemDesktopExists ?? existsSync(`/usr/share/applications/${LINUX_DESKTOP_FILENAME}`);
  if (hasSysDesktop && existsSync(desktopPath)) {
    try {
      const content = readFileSync(desktopPath, 'utf8');
      const m = content.match(/^Exec=(.+)$/m);
      const execVal = (m?.[1] || '').trim();
      const pointsToTmpMount = execVal.includes('/tmp/.mount_');
      const pointsToOldSpaceOpt = execVal.includes('/opt/Program Builder/');
      const targetMatch = execVal.match(/^"([^"]+)"/) || execVal.match(/^(\S+)/);
      const targetBin = targetMatch?.[1] || '';
      const targetMissing = Boolean(targetBin && targetBin.startsWith('/') && !existsSync(targetBin));
      if (pointsToTmpMount || pointsToOldSpaceOpt || targetMissing) {
        rmSync(desktopPath, { force: true });
        return { action: 'stale-override-removed', desktopPath };
      }
    } catch { /* ignore */ }
  }

  return { action: 'noop', desktopPath };
}
