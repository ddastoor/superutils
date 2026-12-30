// Program Builder (#/program, Media, PC only) — OS-Auto-Detecting Desktop App Download Landing Page.
// All shared program, notes, voice, and media libraries remain in src/lib/program*.ts & src/lib/speech.ts
// for the self-contained Electron desktop app (desktop/program-builder/). Zero WASM or models loaded on web.
import { detectVisitorPlatform } from '../lib/program-desktop';
import { h, type Mount } from '../ui';
import './program.css';

const DESKTOP_RELEASE_BASE = 'https://github.com/ddastoor/superutils/releases/download/program-builder-desktop';
const WINDOWS_URL = `${DESKTOP_RELEASE_BASE}/Program-Builder-Windows-Setup.exe`;
const LINUX_DEB_URL = `${DESKTOP_RELEASE_BASE}/Program-Builder-Linux.deb`;
const LINUX_APPIMAGE_URL = `${DESKTOP_RELEASE_BASE}/Program-Builder-Linux.AppImage`;
const UBUNTU_INSTALL_CMD = `curl -fSL -o /tmp/program-builder.deb ${LINUX_DEB_URL} && sudo apt install -y /tmp/program-builder.deb`;

function makeHeroDownloadBtn(opts: {
  cls: string;
  href: string;
  icon: string;
  title: string;
  subtitle: string;
}): HTMLElement {
  return h('a', {
    class: `pbd-dl-btn ${opts.cls}`,
    href: opts.href,
    target: '_blank',
    rel: 'noopener noreferrer',
  },
    h('span', { class: 'pbd-dl-icon', 'aria-hidden': 'true' }, opts.icon),
    h('span', { class: 'pbd-dl-text' },
      h('strong', null, opts.title),
      h('span', null, opts.subtitle),
    ),
  );
}

function makeAltLink(cls: string, href: string, label: string): HTMLElement {
  return h('a', {
    class: `pbd-alt-link ${cls}`,
    href,
    target: '_blank',
    rel: 'noopener noreferrer',
  }, label);
}

function makeLinuxTerminalBox(): HTMLElement {
  let resetTimer: number | null = null;
  const copyBtn = h('button', {
    type: 'button',
    class: 'pbd-copy-btn',
    'data-copy-linux-cmd': '1',
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(UBUNTU_INSTALL_CMD);
        copyBtn.textContent = 'Copied ✓';
      } catch {
        // Fallback selection copy for restricted contexts
        const ta = document.createElement('textarea');
        ta.value = UBUNTU_INSTALL_CMD;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.append(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        copyBtn.textContent = 'Copied ✓';
      }
      if (resetTimer) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => { copyBtn.textContent = 'Copy Command'; }, 2200);
    },
  }, 'Copy Command') as HTMLButtonElement;

  return h('div', { class: 'pbd-cmd-box', 'data-linux-cmd-box': '1' },
    h('div', { class: 'pbd-cmd-head' },
      h('span', { class: 'pbd-cmd-label' }, 'One-line Ubuntu / Debian install or upgrade (optional):'),
      copyBtn,
    ),
    h('pre', { class: 'pbd-cmd-pre', tabindex: '0', 'aria-label': 'Ubuntu and Debian terminal install command' }, h('code', null, UBUNTU_INSTALL_CMD)),
  );
}

export const mount: Mount = (root) => {
  const plat = detectVisitorPlatform();

  const winHeroBtn = makeHeroDownloadBtn({
    cls: 'pbd-dl-win',
    href: WINDOWS_URL,
    icon: '⊞',
    title: 'Download for Windows',
    subtitle: 'Windows Installer (.exe) · Choose any install folder',
  });

  const debHeroBtn = makeHeroDownloadBtn({
    cls: 'pbd-dl-linux pbd-deb-link',
    href: LINUX_DEB_URL,
    icon: '🐧',
    title: 'Download for Ubuntu / Debian (.deb)',
    subtitle: 'Native Linux Package (.deb) · Recommended for Ubuntu, Kubuntu & Debian',
  });

  let actionsBlock: HTMLElement;
  let linuxCmdBlock: HTMLElement | null = null;
  let altRow: HTMLElement;
  let tipLine: HTMLElement;

  if (plat.os === 'linux') {
    actionsBlock = h('div', { class: 'pbd-actions' }, debHeroBtn);
    linuxCmdBlock = makeLinuxTerminalBox();
    altRow = h('div', { class: 'pbd-alt-row' },
      h('span', { class: 'pbd-alt-label' }, 'Other platforms:'),
      makeAltLink('pbd-dl-appimage', LINUX_APPIMAGE_URL, 'Universal Linux (.AppImage for Fedora / Arch)'),
      h('span', { class: 'pbd-alt-sep', 'aria-hidden': 'true' }, '·'),
      makeAltLink('pbd-dl-win', WINDOWS_URL, 'Windows Installer (.exe)'),
    );
    tipLine = h('p', { class: 'pbd-note' },
      'Linux tip: install the .deb package once (double-click in Files/Discover or paste the command above). Every future release updates with 1 click right from the app’s top bar.',
    );
  } else if (plat.os === 'windows') {
    actionsBlock = h('div', { class: 'pbd-actions' }, winHeroBtn);
    altRow = h('div', { class: 'pbd-alt-row' },
      h('span', { class: 'pbd-alt-label' }, 'Other platforms:'),
      makeAltLink('pbd-deb-link', LINUX_DEB_URL, 'Ubuntu / Debian (.deb)'),
      h('span', { class: 'pbd-alt-sep', 'aria-hidden': 'true' }, '·'),
      makeAltLink('pbd-dl-appimage', LINUX_APPIMAGE_URL, 'Universal Linux (.AppImage)'),
    );
    tipLine = h('p', { class: 'pbd-note' },
      'Windows first-time tip: if Microsoft SmartScreen shows a blue prompt for a new download, click “More info” → “Run anyway” once to install. Launching the app afterwards never shows it again.',
    );
  } else {
    actionsBlock = h('div', { class: 'pbd-actions' }, winHeroBtn, debHeroBtn);
    altRow = h('div', { class: 'pbd-alt-row' },
      h('span', { class: 'pbd-alt-label' }, 'Other Linux distros:'),
      makeAltLink('pbd-dl-appimage', LINUX_APPIMAGE_URL, 'Universal Linux AppImage (.AppImage for Fedora / Arch) →'),
    );
    tipLine = h('p', { class: 'pbd-note' },
      'Windows first-time tip: if Microsoft SmartScreen shows a blue prompt for a new download, click “More info” → “Run anyway” once to install. Launching the app afterwards never shows it again.',
    );
  }

  const page = h('div', { class: 'pbd-landing', 'data-detected-os': plat.os },
    h('section', { class: 'pbd-hero' },
      h('div', { class: 'pbd-badge', 'data-detected-badge': '1' }, plat.badgeLabel),
      h('h1', { class: 'pbd-title' }, 'Program Builder'),
      h('p', { class: 'pbd-sub' },
        'Build complete, numbered music and concert programs (01_, 02_, 03_…) on your computer—point-and-click YouTube clips, spoken introductions, colorful audience display cards, printed Word program notes, attendance sheets, and full-screen Concert Mode.',
      ),
      actionsBlock,
      linuxCmdBlock,
      altRow,
      tipLine,
    ),
    h('section', { class: 'pbd-highlights', 'aria-label': 'What is included' },
      h('div', { class: 'pbd-card' },
        h('h2', null, 'Zero Command Line'),
        h('p', null, 'Automatically downloads and configures everything once on first launch with live progress bars. Clip one or multiple YouTube sections, add quiet pauses, or create natural offline spoken introductions.'),
      ),
      h('div', { class: 'pbd-card' },
        h('h2', null, 'Handout Notes & Attendance'),
        h('p', null, 'Edit or import Microsoft Word program notes with composer photos, print multi-copy handouts or folded booklets, and track WhatsApp RSVPs on a ready-to-print attendance sign-in sheet.'),
      ),
      h('div', { class: 'pbd-card' },
        h('h2', null, 'USB Disk, Concert Mode & Backup'),
        h('p', null, 'Copy clean numbered files to any USB drive, present directly in full-screen Concert Mode with a phone remote, and optionally turn on 1-click Google Drive backup in Settings.'),
      ),
    ),
  );

  root.replaceChildren(page);
};
