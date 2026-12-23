// Program Builder (#/program, Media, PC only) — Clean Desktop App Download Landing Page.
// All shared program, notes, voice, and media libraries remain in src/lib/program*.ts & src/lib/speech.ts
// for the self-contained Electron desktop app (desktop/program-builder/). Zero WASM or models loaded on web.
import { h, type Mount } from '../ui';
import './program.css';

const DESKTOP_RELEASE_BASE = 'https://github.com/ddastoor/superutils/releases/download/program-builder-desktop';
const WINDOWS_URL = `${DESKTOP_RELEASE_BASE}/Program-Builder-Windows-Setup.exe`;
const LINUX_APPIMAGE_URL = `${DESKTOP_RELEASE_BASE}/Program-Builder-Linux.AppImage`;
const LINUX_DEB_URL = `${DESKTOP_RELEASE_BASE}/Program-Builder-Linux.deb`;

export const mount: Mount = (root) => {
  const winBtn = h('a', {
    class: 'pbd-dl-btn pbd-dl-win',
    href: WINDOWS_URL,
    target: '_blank',
    rel: 'noopener noreferrer',
  },
    h('span', { class: 'pbd-dl-icon', 'aria-hidden': 'true' }, '⊞'),
    h('span', { class: 'pbd-dl-text' },
      h('strong', null, 'Download for Windows'),
      h('span', null, 'Windows Installer (.exe) · Choose any install folder'),
    ),
  );

  const linuxBtn = h('a', {
    class: 'pbd-dl-btn pbd-dl-linux',
    href: LINUX_APPIMAGE_URL,
    target: '_blank',
    rel: 'noopener noreferrer',
  },
    h('span', { class: 'pbd-dl-icon', 'aria-hidden': 'true' }, '🐧'),
    h('span', { class: 'pbd-dl-text' },
      h('strong', null, 'Download for Linux'),
      h('span', null, 'Universal Linux AppImage (x86_64)'),
    ),
  );

  const debLink = h('a', {
    class: 'pbd-deb-link',
    href: LINUX_DEB_URL,
    target: '_blank',
    rel: 'noopener noreferrer',
  }, 'Ubuntu / Debian user? Download the .deb package instead →');

  const page = h('div', { class: 'pbd-landing' },
    h('section', { class: 'pbd-hero' },
      h('div', { class: 'pbd-badge' }, 'Desktop App for Windows & Linux'),
      h('h1', { class: 'pbd-title' }, 'Program Builder'),
      h('p', { class: 'pbd-sub' },
        'Build complete, numbered music and concert programs (01_, 02_, 03_…) on your computer—point-and-click YouTube clips, spoken introductions, colorful audience display cards, printed Word program notes, attendance sheets, and full-screen Concert Mode.',
      ),
      h('div', { class: 'pbd-actions' }, winBtn, linuxBtn),
      h('div', { class: 'pbd-alt-row' }, debLink),
      h('p', { class: 'pbd-note' },
        'Windows first-time tip: if Microsoft SmartScreen shows a blue prompt for a new download, click “More info” → “Run anyway” once to install. Launching the app afterwards never shows it again.',
      ),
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
