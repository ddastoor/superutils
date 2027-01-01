// Tab 4 ("Settings") — All saved presets, custom Projects Folder, Comfort & Appearance,
// Personal Pronunciation Helper, YouTube Helper / Voices / Updates, and Google Drive Two-Way Sync
// with built-in Step-by-Step Google Cloud Console setup instructions.
import { PAUSE_PRESETS, type VideoResolution, type VideoTransition } from '../../../src/lib/program';
import {
  DESKTOP_ACCENT_WARMTHS,
  type AppTheme,
  type GDriveStatus,
  type HandoutLayout,
  type PaperSize,
  type RelayConfigSummary,
  type RelayTestResult,
  type TextScale,
  type ToolingStatus,
  type TutorialVideoStatus,
  type YtBrowserCookies,
} from '../../../src/lib/program-desktop';
import { createSyncedPaceControl, el, renderInlineProgress, type AppCtx } from './app-ctx';
import { hideTooltipNow } from './tooltips';

let cachedTooling: ToolingStatus | null = null;
let cachedGDrive: GDriveStatus | null = null;
let cachedTutorials: TutorialVideoStatus[] | null = null;
let cachedRelayConfig: RelayConfigSummary | null = null;
let relayConfigFetching = false;
let lastRelayTest: RelayTestResult | null = null;
let relayTesting = false;
let downloadingAllTutorials = false;
let loadedOnce = false;

export function renderSettingsTab(ctx: AppCtx): HTMLElement {
  const s = ctx.settings;
  const root = el('div', { class: 'col', style: 'max-width:980px;margin:0 auto' });

  if (!loadedOnce) {
    loadedOnce = true;
    relayConfigFetching = true;
    Promise.all([
      ctx.bridge.getToolingStatus(),
      ctx.bridge.getGDriveStatus(),
      ctx.bridge.listTutorials(),
      ctx.bridge.getRelayConfig(),
    ])
      .then(([t, g, tuts, rc]) => {
        cachedTooling = t;
        cachedGDrive = g;
        cachedTutorials = tuts;
        cachedRelayConfig = rc;
        relayConfigFetching = false;
        ctx.render();
      })
      .catch(() => { relayConfigFetching = false; });
  } else if (!cachedRelayConfig && !relayConfigFetching) {
    relayConfigFetching = true;
    ctx.bridge.getRelayConfig()
      .then((rc) => {
        cachedRelayConfig = rc;
        relayConfigFetching = false;
        ctx.render();
      })
      .catch(() => { relayConfigFetching = false; });
  }

  const update = async (patch: Partial<typeof s>, reRender = false) => {
    ctx.settings = await ctx.bridge.saveSettings(patch);
    if (patch.theme !== undefined || patch.textScale !== undefined || patch.simpleMode !== undefined || reRender) {
      ctx.render();
    }
  };

  // ---- Card 1: Projects Folder & Organization ----
  root.append(
    el('section', { class: 'card col' },
      el('div', { class: 'row-between' },
        el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '1. Where Your Music Programs Are Saved'),
        el('button', {
          type: 'button',
          class: 'howto-link',
          'data-howto-lesson': '08_usb_transfer_sync_updates',
          'data-tip': 'Watch Guided Video: Settings, Folders, Google Drive Cloud Sync, Tooltips, USB Delivery & Updates.',
          onclick: () => ctx.openQuickGuideModal('08_usb_transfer_sync_updates'),
        }, '▶ Watch Guide'),
      ),
      el('p', { class: 'muted', style: 'margin:0' }, 'Each concert program lives in its own self-contained folder containing all numbered files, handouts, photos, and uploads.'),
      el('div', { class: 'row' },
        el('input', { class: 'input', style: 'flex:1;min-width:260px', value: s.projectsDir, readonly: true, 'data-tip': 'The main folder on your computer where all your music programs are kept.' }),
        el('button', {
          type: 'button',
          class: 'btn primary',
          'data-tip': 'Pick a different folder on your computer where new concert programs will be saved.',
          onclick: async () => {
            const picked = await ctx.bridge.chooseProjectsFolder();
            if (picked) {
              ctx.settings = await ctx.bridge.getSettings();
              ctx.toast(`Projects folder changed to: ${picked}`, 'ok');
              ctx.render();
            }
          },
        }, 'Choose Folder…'),
        el('button', {
          type: 'button',
          class: 'btn',
          'data-tip': 'Open your main Music Programs folder in Windows Explorer / your file manager.',
          onclick: () => void ctx.bridge.openProjectFolderInOs(s.projectsDir),
        }, 'Open Folder'),
        el('button', {
          type: 'button',
          class: 'btn',
          'data-tip': 'Browse anywhere on your PC to open a concert folder stored outside your default folder.',
          onclick: async () => {
            const st = await ctx.bridge.browseAndOpenProject();
            if (st) {
              ctx.loaded = st;
              ctx.activeTab = 'program';
              ctx.toast(`Opened "${st.project.title}"`, 'ok');
              ctx.render();
            }
          },
        }, 'Load Program from Anywhere…'),
      ),
      el('div', { class: 'row' },
        el('strong', null, 'New Program Folder Name Style:'),
        el('select', {
          class: 'select',
          'data-tip': 'Choose whether new concert folders start with the concert date (e.g. 2026-12-28 - Beethoven) or use only the concert name.',
          onchange: (e: Event) => void update({ folderNaming: (e.target as HTMLSelectElement).value as 'date-name' | 'name-only' }),
        },
          el('option', { value: 'date-name', selected: s.folderNaming === 'date-name' }, 'Date + Program Name (e.g. 2026-12-28 - Evening with Beethoven)'),
          el('option', { value: 'name-only', selected: s.folderNaming === 'name-only' }, 'Program Name Only (e.g. Evening with Beethoven)'),
        ),
      ),
    ),
  );

  // ---- Card 2: Saved Defaults for New Programs & Items ----
  const installedVoices = ctx.voices.filter((v) => v.installed);
  const voiceList = installedVoices.length ? installedVoices : ctx.voices.filter((v) => v.starter);

  root.append(
    el('section', { class: 'card col' },
      el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '2. Default Presets for New Programs & Segments'),
      el('p', { class: 'muted', style: 'margin:0' }, 'Set your favourite voice, pause length, presenter name, and export choices once—every new program inherits them automatically.'),
      el('div', { class: 'row' },
        el('label', { class: 'col', style: 'flex:1;min-width:220px;gap:5px' },
          el('strong', null, 'Your Name (for Handout Cover & Closing Slide):'),
          el('input', {
            class: 'input', placeholder: 'e.g. Presented by Mr. Dastoor', value: s.defaultPresenterName || '',
            onchange: (e: Event) => void update({ defaultPresenterName: (e.target as HTMLInputElement).value }),
          }),
        ),
        el('label', { class: 'col', style: 'flex:1;min-width:220px;gap:5px' },
          el('strong', null, 'Usual Concert Venue / Hall:'),
          el('input', {
            class: 'input', placeholder: 'e.g. Community Music Room', value: s.defaultVenue || '',
            onchange: (e: Event) => void update({ defaultVenue: (e.target as HTMLInputElement).value }),
          }),
        ),
      ),
      el('div', { class: 'row' },
        el('label', { class: 'col', style: 'flex:1;min-width:260px;gap:5px' },
          el('strong', null, 'Default Announcement Voice:'),
          el('select', {
            class: 'select',
            onchange: (e: Event) => void update({ defaultVoiceId: (e.target as HTMLSelectElement).value }),
          }, ...voiceList.map((v) => el('option', { value: v.id, selected: s.defaultVoiceId === v.id }, v.label))),
        ),
        el('label', { class: 'col', style: 'min-width:220px;gap:5px' },
          el('strong', null, 'Default Indian Accent Warmth:'),
          el('select', {
            class: 'select',
            onchange: (e: Event) => void update({ defaultAccentWarmth: Number((e.target as HTMLSelectElement).value) }),
          }, ...DESKTOP_ACCENT_WARMTHS.map(([val, lbl]) => el('option', { value: val, selected: Math.abs(s.defaultAccentWarmth - Number(val)) < 0.03 }, lbl))),
        ),
        el('label', { class: 'col', style: 'min-width:150px;gap:5px' },
          el('strong', null, 'Default Pause:'),
          el('select', {
            class: 'select',
            onchange: (e: Event) => void update({ defaultPauseSeconds: Number((e.target as HTMLSelectElement).value) }),
          }, ...PAUSE_PRESETS.map((p) => el('option', { value: String(p), selected: s.defaultPauseSeconds === p }, `${p} seconds`))),
        ),
      ),
      el('div', { class: 'row' },
        el('div', { class: 'col', style: 'gap:5px' },
          el('strong', null, 'Default Speaking Pace (for New Spoken Segments):'),
          createSyncedPaceControl({
            value: s.defaultSpeed || 0.96,
            onChange: (sp) => { s.defaultSpeed = sp; },
            onCommit: (sp) => void update({ defaultSpeed: sp }),
          }),
        ),
      ),
      el('div', { class: 'row' },
        el('label', { class: 'col', style: 'min-width:200px;gap:5px' },
          el('strong', null, 'Default Video Quality:'),
          el('select', {
            class: 'select',
            onchange: (e: Event) => void update({ defaultVideoResolution: (e.target as HTMLSelectElement).value as VideoResolution }),
          },
            el('option', { value: '720', selected: s.defaultVideoResolution === '720' }, 'Clear HD (720p · Recommended)'),
            el('option', { value: '1080', selected: s.defaultVideoResolution === '1080' }, 'Full HD (1080p)'),
            el('option', { value: 'keep', selected: s.defaultVideoResolution === 'keep' }, 'Keep Original'),
          ),
        ),
        el('label', { class: 'col', style: 'min-width:210px;gap:5px' },
          el('strong', null, 'Default Clip Transition:'),
          el('select', {
            class: 'select',
            onchange: (e: Event) => void update({ defaultTransition: (e.target as HTMLSelectElement).value as VideoTransition }),
          },
            el('option', { value: 'crossfade', selected: s.defaultTransition === 'crossfade' }, 'Smooth blend'),
            el('option', { value: 'fadeblack', selected: s.defaultTransition === 'fadeblack' }, 'Fade through black'),
            el('option', { value: 'cut', selected: s.defaultTransition === 'cut' }, 'Clean cut'),
          ),
        ),
        el('label', { class: 'col', style: 'min-width:170px;gap:5px' },
          el('strong', null, 'Default Paper Size:'),
          el('select', {
            class: 'select',
            onchange: (e: Event) => void update({ defaultPaperSize: (e.target as HTMLSelectElement).value as PaperSize }),
          },
            el('option', { value: 'A4', selected: s.defaultPaperSize === 'A4' }, 'A4'),
            el('option', { value: 'Letter', selected: s.defaultPaperSize === 'Letter' }, 'US Letter'),
          ),
        ),
        el('label', { class: 'col', style: 'min-width:210px;gap:5px' },
          el('strong', null, 'Default Handout Layout:'),
          el('select', {
            class: 'select',
            onchange: (e: Event) => void update({ defaultHandoutLayout: (e.target as HTMLSelectElement).value as HandoutLayout }),
          },
            el('option', { value: 'standard', selected: s.defaultHandoutLayout === 'standard' }, 'Standard Full-Page'),
            el('option', { value: 'large-print', selected: s.defaultHandoutLayout === 'large-print' }, 'Large-Print (14pt)'),
            el('option', { value: 'booklet', selected: s.defaultHandoutLayout === 'booklet' }, 'Folded Booklet (2-up)'),
          ),
        ),
      ),
      el('div', { class: 'row' },
        el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Automatically level volume across new segments so quiet tracks and loud tracks play evenly.' }, el('input', { type: 'checkbox', checked: s.defaultEvenVolume, onchange: (e: Event) => void update({ defaultEvenVolume: (e.target as HTMLInputElement).checked }) }), 'Even out volume on new segments'),
        el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Add a smooth half-second fade at the start and end of new segments so tracks never begin or end abruptly.' }, el('input', { type: 'checkbox', checked: s.defaultFadeInOut, onchange: (e: Event) => void update({ defaultFadeInOut: (e.target as HTMLInputElement).checked }) }), 'Gentle fade in & out'),
        el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'When checked, Concert Mode pauses after every single piece by default until someone clicks PLAY or presses Spacebar.' }, el('input', { type: 'checkbox', checked: s.defaultConcertWaitBetween, onchange: (e: Event) => void update({ defaultConcertWaitBetween: (e.target as HTMLInputElement).checked }) }), 'Concert Mode waits for Spacebar after each piece'),
      ),
      el('div', { class: 'row' },
        el('label', { class: 'col', style: 'flex:1;min-width:260px;gap:5px' },
          el('strong', null, 'Closing Curtain Slide Note (optional, e.g. Next Concert Date):'),
          el('input', {
            class: 'input', placeholder: 'e.g. Join us next month for "An Evening with Mozart"', value: s.nextProgramTeaser || '',
            'data-tip': 'Optional message displayed on the Thank-You closing screen at the end of Concert Mode.',
            onchange: (e: Event) => void update({ nextProgramTeaser: (e.target as HTMLInputElement).value }),
          }),
        ),
      ),
      el('div', { class: 'row-between', style: 'padding-top:6px;border-top:1px solid var(--border)' },
        el('div', { class: 'col', style: 'gap:2px;flex:1' },
          el('strong', null, 'Default Soft Lobby Music (optional — plays softly while guests arrive):'),
          el('span', { class: 'muted' }, s.lobbyMusicPath ? `Saved default: ${s.lobbyMusicPath.split(/[\\/]/).pop()}` : 'None selected — you can also pick an MP3 right on the Concert Mode Lobby screen.'),
        ),
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Pick a calm default MP3 song from your computer to play softly on the Concert Mode Lobby screen while guests take their seats.',
            onclick: async () => {
              const res = await ctx.bridge.chooseDefaultLobbyMusic();
              if (res) {
                ctx.settings = await ctx.bridge.getSettings();
                ctx.toast(`Saved "${res.name}" as your default Lobby Music!`, 'ok');
                ctx.render();
              }
            },
          }, s.lobbyMusicPath ? 'Change Default MP3…' : 'Choose Lobby Music (.mp3)…'),
          s.lobbyMusicPath && el('button', {
            type: 'button',
            class: 'btn sm danger',
            'data-tip': 'Remove your saved default Lobby Music file.',
            onclick: async () => {
              ctx.settings = await ctx.bridge.clearDefaultLobbyMusic();
              ctx.toast('Cleared default Lobby Music.', 'info');
              ctx.render();
            },
          }, 'Clear'),
        ),
      ),
    ),
  );

  // ---- Card 3: Comfort & Appearance ----
  const tooltipsOn = s.showTooltips !== false;
  root.append(
    el('section', { class: 'card col' },
      el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '3. Comfort & Concert Hall Theme'),
      el('div', { class: 'row' },
        el('strong', null, 'Workspace Mode:'),
        el('button', { type: 'button', class: `btn sm ${s.simpleMode ? 'primary' : ''}`, 'data-tip': 'Shows only the calm everyday essentials so the screen stays clean and uncluttered.', onclick: () => void update({ simpleMode: true }, true) }, 'Simple View (Calm essentials)'),
        el('button', { type: 'button', class: `btn sm ${!s.simpleMode ? 'primary' : ''}`, 'data-tip': 'Shows every concert studio option including Display Cards, Speaking Notes, and Sound/Video Polish.', onclick: () => void update({ simpleMode: false }, true) }, 'All Features (Full Concert Studio)'),
      ),
      el('div', { class: 'row' },
        el('strong', null, 'Theme:'),
        ...([['light', 'Daylight Concert Hall (Oak & Parchment)', 'Warm bright parchment & aged oak look — best in well-lit rooms.'], ['dark', 'Evening Concert Hall (Dark Smoked Oak)', 'Gentle dark oak look — easier on the eyes in dim rooms or concert halls.']] as Array<[AppTheme, string, string]>).map(([t, lbl, tip]) =>
          el('button', { type: 'button', class: `btn sm ${s.theme === t ? 'primary' : ''}`, 'data-tip': tip, onclick: () => void update({ theme: t }, true) }, lbl),
        ),
      ),
      el('div', { class: 'row' },
        el('strong', null, 'Text Size:'),
        ...([['normal', 'Comfortable (17px)', 'Clear, comfortably readable standard font size.'], ['large', 'Large (20px)', 'Larger buttons and words across the whole app for effortless reading.'], ['xlarge', 'Extra Large (22px)', 'Extra-large print throughout the app for maximum comfort.']] as Array<[TextScale, string, string]>).map(([sc, lbl, tip]) =>
          el('button', { type: 'button', class: `btn sm ${s.textScale === sc ? 'primary' : ''}`, 'data-tip': tip, onclick: () => void update({ textScale: sc }, true) }, lbl),
        ),
      ),
      el('div', { class: 'row' },
        el('strong', null, 'Show Helpful Tooltips:'),
        el('button', {
          type: 'button',
          class: `btn sm ${tooltipsOn ? 'primary' : ''}`,
          'data-tooltips-on': '1',
          'data-tip': 'Shows large pale-yellow explanations whenever you rest your mouse over any button, menu choice, or setting.',
          onclick: () => void update({ showTooltips: true }, true),
        }, 'On (Recommended)'),
        el('button', {
          type: 'button',
          class: `btn sm ${!tooltipsOn ? 'primary' : ''}`,
          'data-tooltips-off': '1',
          'data-tip': 'Hides hover tooltips once you already know your way around every button.',
          onclick: () => { hideTooltipNow(); void update({ showTooltips: false }, true); },
        }, 'Off'),
      ),
    ),
  );

  // ---- Card 4: Personal Pronunciation Helper ----
  const pronBox = el('section', { class: 'card col' },
    el('div', { class: 'row-between' },
      el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '4. Voice Pronunciation Helper ("Say It Like This")'),
      el('label', { class: 'row', style: 'cursor:pointer;font-weight:700' },
        el('input', { type: 'checkbox', checked: s.pronunciationEnabled, onchange: (e: Event) => void update({ pronunciationEnabled: (e.target as HTMLInputElement).checked }) }),
        'Enabled for Spoken Announcements',
      ),
    ),
    el('p', { class: 'muted', style: 'margin:0' }, 'Helps the spoken voice pronounce composer names and musical terms naturally—without changing your printed Program Notes!'),
  );
  const prList = el('div', { class: 'col', style: 'gap:6px;max-height:260px;overflow-y:auto;padding-right:6px' });
  s.pronunciationRules.forEach((rule, idx) => {
    prList.append(
      el('div', { class: 'row' },
        el('input', { type: 'checkbox', checked: rule.enabled, onchange: (e: Event) => { rule.enabled = (e.target as HTMLInputElement).checked; void update({ pronunciationRules: s.pronunciationRules }); } }),
        el('input', { class: 'input', style: 'width:180px', placeholder: 'Written word', value: rule.find, onchange: (e: Event) => { rule.find = (e.target as HTMLInputElement).value; void update({ pronunciationRules: s.pronunciationRules }); } }),
        el('span', { class: 'muted' }, '→ speak as →'),
        el('input', { class: 'input', style: 'flex:1;min-width:180px', placeholder: 'Spoken sound', value: rule.speakAs, onchange: (e: Event) => { rule.speakAs = (e.target as HTMLInputElement).value; void update({ pronunciationRules: s.pronunciationRules }); } }),
        el('button', {
          type: 'button',
          class: 'btn sm danger',
          'data-tip': 'Delete this custom pronunciation rule.',
          'aria-label': 'Remove pronunciation rule',
          onclick: () => {
            const liveRules = ctx.settings.pronunciationRules;
            const rIdx = liveRules.findIndex((r) => r.id === rule.id);
            if (rIdx >= 0) liveRules.splice(rIdx, 1);
            else if (idx < liveRules.length) liveRules.splice(idx, 1);
            ctx.toast('Removed pronunciation rule', 'info');
            void update({ pronunciationRules: liveRules }, true);
          },
        }, '✕'),
      ),
    );
  });
  pronBox.append(
    prList,
    el('button', {
      type: 'button',
      class: 'btn sm',
      style: 'align-self:flex-start',
      'data-tip': 'Add a new composer name or musical term with how you want the voice announcer to pronounce it.',
      onclick: () => {
        s.pronunciationRules.push({ id: `pr_${Date.now().toString(36)}`, find: '', speakAs: '', enabled: true });
        void update({ pronunciationRules: s.pronunciationRules }, true);
      },
    }, '+ Add Word / Composer Name'),
  );
  root.append(pronBox);

  // ---- Card 5: YouTube Helper, Voices & Updates ----
  root.append(
    el('section', { class: 'card col' },
      el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '5. YouTube Helper, English Voices & Updates'),
      el('div', { class: 'row' },
        el('strong', null, 'YouTube Login Helper (only if YouTube asks to sign in):'),
        el('select', {
          class: 'select',
          'data-tip': 'Leave on Anonymous normally. If YouTube ever blocks a clip asking for login, switch to Edge or Chrome to reuse your browser sign-in automatically.',
          onchange: (e: Event) => void update({ ytCookiesBrowser: (e.target as HTMLSelectElement).value as YtBrowserCookies }),
        },
          el('option', { value: 'none', selected: s.ytCookiesBrowser === 'none' }, 'Anonymous (Recommended default)'),
          el('option', { value: 'edge', selected: s.ytCookiesBrowser === 'edge' }, 'Use my Microsoft Edge YouTube login'),
          el('option', { value: 'chrome', selected: s.ytCookiesBrowser === 'chrome' }, 'Use my Google Chrome YouTube login'),
        ),
      ),
      el('div', { class: 'row' },
        el('span', { class: 'badge' }, `YouTube helper: ${cachedTooling?.ytDlpVersion || (cachedTooling?.ytDlpInstalled ? 'Installed' : 'Not installed yet')}`),
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-tip': 'Download the latest YouTube helper update automatically if YouTube changes something on their website.',
          onclick: async () => {
            const res = await ctx.bridge.updateYtDlp();
            cachedTooling = await ctx.bridge.getToolingStatus();
            ctx.toast(res.message, 'ok');
            ctx.render();
          },
        }, 'Check & Update YouTube Helper'),
        el('button', {
          type: 'button',
          class: 'btn sm primary',
          'data-tip': 'Browse, download, or remove extra English studio voices (Indian, British, American) saved offline on your PC.',
          onclick: () => ctx.openVoiceManagerModal(),
        }, `Open Voice Manager (${(ctx.voicesTotalBytes / 1048576).toFixed(0)} MB on disk)…`),
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-tip': 'Open the internal Program Builder tools and settings folder on your computer.',
          onclick: () => void ctx.bridge.openToolsFolder(),
        }, 'Open App Data Folder'),
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-tip': 'Check online right now if a newer version of Program Builder Desktop is available to install.',
          onclick: async () => {
            const upd = await ctx.bridge.checkAppUpdate();
            if (upd.updateAvailable) {
              if (await ctx.confirm(
                'New App Version Available',
                `Program Builder ${upd.latestVersion} is ready (you have ${upd.currentVersion}).\n\nAll your saved programs, voices, and settings stay 100% safe. Download and install automatically right now?`,
                'Download & Install Now',
              )) {
                void ctx.installAppUpdateNow(upd.downloadUrl, upd.latestVersion);
              }
            } else {
              ctx.toast(`Program Builder ${upd.currentVersion} is up to date!`, 'ok');
            }
          },
        }, 'Check for App Updates'),
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-settings-about-btn': '1',
          'data-tip': 'Open the scrollable About dialog with your installed version, build commit hash, direct download links, and all Program Builder release notes.',
          onclick: () => ctx.openAboutModal(),
        }, 'About & Release Notes…'),
      ),
    ),
  );

  // ---- Card 6: Guided Video Tutorials (Offline Library) ----
  const tutList = cachedTutorials || [];
  const tutCachedCount = tutList.filter((t) => t.cached).length;
  const tutOutdatedCount = tutList.filter((t) => t.updateAvailable).length;
  const tutTotalMb = (tutList.reduce((sum, t) => sum + (t.sizeBytes || 0), 0) / 1048576).toFixed(1);
  const tutTotalCount = tutList.length || 8;
  root.append(
    el('section', { class: 'card col', 'data-settings-tutorials-card': '1' },
      el('div', { class: 'row-between' },
        el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, `6. Guided Video Tutorials (${tutTotalCount} Short Lessons)`),
        tutCachedCount === tutTotalCount && tutOutdatedCount === 0
          ? el('span', { class: 'badge ok' }, `All ${tutTotalCount} saved offline ✓ (${tutTotalMb} MB)`)
          : el('span', { class: 'badge' }, `${tutCachedCount} of ${tutTotalCount} saved offline${tutCachedCount > 0 ? ` (${tutTotalMb} MB)` : ''}`),
      ),
      el('p', { class: 'muted', style: 'margin:0' },
        tutOutdatedCount > 0
          ? `${tutOutdatedCount} tutorial video${tutOutdatedCount === 1 ? '' : 's'} have newer recordings matching recent app improvements. Click Download All to refresh them for offline viewing.`
          : 'Rewatch any of the 8 calm, narrated walkthrough lessons anytime — click "▶ Tutorials" in the top bar, or pre-download all 8 right here so they play instantly with zero internet.',
      ),
      el('div', { class: 'row' },
        el('button', {
          type: 'button',
          class: 'btn sm primary',
          'data-settings-open-tutorials': '1',
          'data-tip': 'Open the Guided Video Tours player to watch any of the 8 short narrated lessons right inside the app.',
          onclick: () => ctx.openQuickGuideModal(),
        }, '▶ Open Video Tutorials Gallery'),
        el('button', {
          type: 'button',
          class: 'btn sm ok',
          disabled: downloadingAllTutorials || (tutCachedCount === tutTotalCount && tutOutdatedCount === 0),
          'data-settings-download-tutorials': '1',
          'data-tip': 'Download (or refresh) all 8 guided tutorial videos onto this computer so you can watch them offline anytime.',
          onclick: async () => {
            downloadingAllTutorials = true;
            ctx.render();
            try {
              const list = await ctx.bridge.listTutorials();
              cachedTutorials = list;
              const todo = list.filter((t) => !t.cached || t.updateAvailable);
              for (let i = 0; i < todo.length; i++) {
                const t = todo[i];
                ctx.setLocalProgress({
                  jobId: `tut_dl_${i}`,
                  kind: 'setup',
                  title: `Downloading Tutorial ${t.number} of ${list.length}: ${t.title}`,
                  detail: 'Saving locally for instant offline playback',
                  pct: Math.round((i / Math.max(1, todo.length)) * 100),
                });
                const updated = await ctx.bridge.downloadTutorialVideo(t.id, Boolean(t.updateAvailable));
                cachedTutorials = (cachedTutorials || list).map((x) => (x.id === t.id ? updated : x));
              }
              ctx.setLocalProgress({ jobId: 'tut_dl_done', kind: 'setup', title: `All ${list.length} Video Tutorials saved offline!`, detail: '', pct: 100, done: true });
              ctx.toast(`Saved all ${list.length} guided video lessons offline!`, 'ok');
            } catch (e: any) {
              ctx.setLocalProgress(null);
              ctx.toast(e?.message || 'Could not download all tutorial videos right now.', 'err');
            } finally {
              downloadingAllTutorials = false;
              ctx.render();
            }
          },
        }, downloadingAllTutorials ? 'Downloading All…' : (tutOutdatedCount > 0 ? 'Refresh Updated Videos' : `Download All ${tutTotalCount} for Offline`)),
        el('button', {
          type: 'button',
          class: 'btn sm',
          disabled: downloadingAllTutorials,
          'data-tip': 'Check whether any tutorial videos have newer recordings matching recent app updates.',
          onclick: async () => {
            cachedTutorials = await ctx.bridge.listTutorials();
            const outdated = cachedTutorials.filter((t) => t.updateAvailable).length;
            ctx.toast(outdated > 0 ? `${outdated} updated video lesson${outdated === 1 ? '' : 's'} ready to refresh!` : 'Your tutorial video catalog is up to date!', 'ok');
            ctx.render();
          },
        }, 'Check for Updated Videos'),
        tutCachedCount > 0 && el('button', {
          type: 'button',
          class: 'btn sm',
          disabled: downloadingAllTutorials,
          'data-tip': 'Remove locally cached tutorial videos to free up disk space (you can re-download any lesson anytime).',
          onclick: async () => {
            await ctx.bridge.clearTutorialCache();
            cachedTutorials = await ctx.bridge.listTutorials();
            ctx.toast('Cleared offline tutorial video cache.', 'info');
            ctx.render();
          },
        }, 'Clear Offline Cache'),
      ),
    ),
  );

  // ---- Card 7: Google Drive Two-Way Sync & Auto-Backup ----
  const gd = cachedGDrive;
  const hasBuiltIn = Boolean(gd?.builtInCredentials);
  const cidIn = el('input', { class: 'input', style: 'flex:1;min-width:260px', placeholder: 'Google OAuth Desktop Client ID (…apps.googleusercontent.com)' }) as HTMLInputElement;
  const secIn = el('input', { class: 'input', style: 'flex:1;min-width:220px', type: 'password', placeholder: 'Client Secret (optional)' }) as HTMLInputElement;

  const importJsonBtn = (label: string, cls: string) => el('button', {
    type: 'button',
    class: cls,
    'data-tip': 'Choose a Google Cloud Desktop OAuth JSON file if you want to connect using your own custom Google project credentials.',
    onclick: async () => {
      try {
        const r = await ctx.bridge.importGDriveCredentialsJson();
        if (r) {
          cachedGDrive = await ctx.bridge.getGDriveStatus();
          ctx.toast(`Loaded Google credentials (${r.clientIdPreview})! Click "Sign in with Google" next.`, 'ok');
          ctx.render();
        }
      } catch (e: any) { ctx.toast(e?.message || 'Could not read credentials JSON.', 'err'); }
    },
  }, label);

  const gdCard = el('section', { class: 'card col', 'data-gdrive-section': '1' },
    el('div', { class: 'row-between' },
      el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '7. Google Drive Two-Way Sync & Auto-Backup'),
      gd?.signedIn
        ? el('span', { class: 'badge ok' }, `Connected: ${gd.accountEmail || 'Google Drive'}`)
        : el('span', { class: 'badge' }, hasBuiltIn ? 'Ready — click Sign in with Google' : (gd?.configured ? 'Credentials saved — ready to sign in' : 'Not connected yet')),
    ),
    el('p', { class: 'muted', style: 'margin:0' },
      'Automatically backs up and syncs all past & present programs into a clean "Program Builder" folder on your Google Drive. Only accesses its own folder—never your private Gmail, Photos, or other Drive files.',
    ),
    gd?.lastError && el('div', { class: 'whisper-banner' }, gd.lastError),
    el('div', { class: 'row' },
      !hasBuiltIn && importJsonBtn('1. Import Google Credentials JSON…', 'btn primary'),
      !gd?.signedIn && el('button', {
        type: 'button',
        class: 'btn ok',
        disabled: !gd?.configured,
        'data-gdrive-signin-btn': '1',
        'data-tip': 'Sign in with your Google account so all your concerts back up safely to Google Drive and sync automatically across computers.',
        onclick: async (e: Event) => {
          const btn = e.currentTarget as HTMLButtonElement;
          btn.disabled = true;
          ctx.setLocalProgress({ jobId: 'gd_signin', kind: 'gdrive', title: 'Sign in with Google in your browser…', detail: 'Complete sign-in in the browser tab that just opened', pct: -1 });
          try {
            cachedGDrive = await ctx.bridge.signInGDrive();
            ctx.setLocalProgress({ jobId: 'gd_signin', kind: 'gdrive', title: 'Connected to Google Drive!', detail: cachedGDrive.accountEmail || '', pct: 100, done: true });
            void ctx.refreshGDriveHeaderState();

            if (s.gdriveAutoSync) {
              const prog = renderInlineProgress({ jobId: 'gd_sync', kind: 'gdrive', title: 'Syncing your concerts with Google Drive…', detail: 'Checking changed files…', pct: -1, cancellable: true }, () => ctx.cancelActiveJob());
              btn.closest('.card')?.append(prog);
              try {
                const res = await ctx.bridge.syncGDriveNow('post-signin');
                cachedGDrive = await ctx.bridge.getGDriveStatus();
                if (res.conflicts.length) {
                  for (const cf of res.conflicts) {
                    const useLocal = await ctx.confirm(
                      `Sync Conflict: "${cf.projectTitle}"`,
                      `This program was edited on BOTH this computer and "${cf.remoteDevice}" before syncing.\n\nClick "Keep Both Copies" (safest — keeps both!) or Cancel to keep Google Drive's copy.`,
                      'Keep Both Separate Copies',
                    );
                    await ctx.bridge.resolveGDriveConflict(cf.projectFolderName, useLocal ? 'keep-both' : 'keep-remote');
                  }
                }
                if (res.downloaded > 0 || res.newProjectsPulled.length > 0) {
                  try {
                    if (ctx.loaded) {
                      ctx.loaded = await ctx.bridge.openProject(ctx.loaded.dir);
                    } else {
                      const all = (await ctx.bridge.listProjects()).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
                      if (all.length > 0) {
                        ctx.loaded = await ctx.bridge.openProject(all[0].dir);
                        ctx.activeItemId = ctx.loaded.project.items[0]?.id || null;
                        ctx.activeTab = 'program';
                      }
                    }
                  } catch { /* non-fatal */ }
                }
                ctx.toast(
                  res.uploaded === 0 && res.downloaded === 0
                    ? `Connected to Google Drive (${cachedGDrive.accountEmail || 'ready'}) — all programs up to date ✓`
                    : `Connected & synced! ${res.uploaded} uploaded, ${res.downloaded} downloaded.`,
                  'ok',
                );
              } catch (syncErr: any) {
                ctx.toast(`Connected to Google Drive, but initial sync paused: ${syncErr?.message || 'try Sync Now'}`, 'info');
              } finally {
                prog.remove();
              }
            } else {
              ctx.toast(`Connected to Google Drive (${cachedGDrive.accountEmail || 'ready'})!`, 'ok');
            }
            void ctx.refreshGDriveHeaderState();
            ctx.render();
          } catch (err: any) {
            btn.disabled = false;
            ctx.setLocalProgress({ jobId: 'gd_signin', kind: 'gdrive', title: 'Sign-in did not complete', detail: err?.message || '', pct: 100, done: true, error: err?.message });
            ctx.toast(err?.message || 'Sign-in did not complete.', 'err');
          }
        },
      }, hasBuiltIn ? 'Sign in with Google' : '2. Sign in with Google'),
      gd?.signedIn && el('button', {
        type: 'button',
        class: 'btn ok',
        'data-gdrive-sync-now-btn': '1',
        'data-tip': 'Upload any new changes to Google Drive and download any updates made on your other computer right now.',
        onclick: async (e: Event) => {
          const btn = e.currentTarget as HTMLButtonElement;
          btn.disabled = true;
          const prog = renderInlineProgress({ jobId: 'gd_sync', kind: 'gdrive', title: 'Syncing with Google Drive…', detail: 'Checking changed files…', pct: -1, cancellable: true }, () => ctx.cancelActiveJob());
          btn.closest('.card')?.append(prog);
          try {
            const res = await ctx.bridge.syncGDriveNow('manual');
            cachedGDrive = await ctx.bridge.getGDriveStatus();
            if (res.conflicts.length) {
              for (const cf of res.conflicts) {
                const useLocal = await ctx.confirm(
                  `Sync Conflict: "${cf.projectTitle}"`,
                  `This program was edited on BOTH this computer and "${cf.remoteDevice}" before syncing.\n\nClick "Keep Both Copies" (safest — keeps both!) or Cancel to keep Google Drive's copy.`,
                  'Keep Both Separate Copies',
                );
                await ctx.bridge.resolveGDriveConflict(cf.projectFolderName, useLocal ? 'keep-both' : 'keep-remote');
              }
            }
            ctx.toast(`Synced! ${res.uploaded} uploaded, ${res.downloaded} downloaded, ${res.skipped} up to date.`, 'ok');
            if ((res.downloaded > 0 || res.newProjectsPulled.length > 0)) {
              try {
                if (ctx.loaded) {
                  ctx.loaded = await ctx.bridge.openProject(ctx.loaded.dir);
                } else {
                  const all = (await ctx.bridge.listProjects()).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
                  if (all.length > 0) {
                    ctx.loaded = await ctx.bridge.openProject(all[0].dir);
                    ctx.activeItemId = ctx.loaded.project.items[0]?.id || null;
                    ctx.activeTab = 'program';
                  }
                }
              } catch { /* non-fatal */ }
            }
            void ctx.refreshGDriveHeaderState();
            ctx.render();
          } catch (e: any) { ctx.toast(e?.message || 'Google Drive sync failed.', 'err'); }
          finally { prog.remove(); btn.disabled = false; }
        },
      }, 'Sync with Google Drive Now'),
      gd?.signedIn && el('button', {
        type: 'button',
        class: 'btn danger sm',
        'data-tip': 'Disconnect Google Drive from this computer (all your local programs stay safely on your hard disk).',
        onclick: async () => {
          cachedGDrive = await ctx.bridge.signOutGDrive();
          ctx.toast('Disconnected Google Drive.', 'info');
          void ctx.refreshGDriveHeaderState();
          ctx.render();
        },
      }, 'Sign Out'),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Automatically syncs changed concert files to Google Drive on startup, 30 seconds after edits, and after delivery.' },
        el('input', { type: 'checkbox', checked: s.gdriveAutoSync, onchange: (e: Event) => void update({ gdriveAutoSync: (e.target as HTMLInputElement).checked }) }),
        'Auto-sync automatically (on startup, 30 seconds after edits, & whenever a program is delivered)',
      ),
      gd?.lastSyncedAt && el('span', { class: 'muted' }, `Last synced: ${new Date(gd.lastSyncedAt).toLocaleString()}`),
    ),
    el('details', { class: 'collapsible', open: !gd?.configured },
      el('summary', { 'data-tip': 'Optional advanced setup for using a personal Google Cloud OAuth key.' }, el('span', null, hasBuiltIn ? 'Advanced: Use a Custom Google Cloud Key (optional)' : 'Step-by-Step Guide & Manual Key Entry (One-Time Setup)'), el('span', { class: 'muted' }, 'Click to open')),
      el('div', { class: 'collapsible-body' },
        hasBuiltIn && el('div', { class: 'row' }, importJsonBtn('Import Custom Google Credentials JSON…', 'btn sm')),
        el('div', { class: 'row' }, cidIn, secIn, el('button', {
          type: 'button',
          class: 'btn sm primary',
          'data-tip': 'Save the custom Google Cloud Client ID and Secret entered above.',
          onclick: async () => {
            try {
              await ctx.bridge.saveGDriveCredentials(cidIn.value, secIn.value);
              cachedGDrive = await ctx.bridge.getGDriveStatus();
              ctx.toast('Saved Google Client ID!', 'ok');
              ctx.render();
            } catch (e: any) { ctx.toast(e?.message || 'Invalid Client ID.', 'err'); }
          },
        }, 'Save')),
        el('ol', { style: 'margin:0;padding-left:22px;display:flex;flex-direction:column;gap:7px' },
          el('li', null, 'Open ', el('strong', null, 'console.cloud.google.com'), ' → ', el('strong', null, 'New Project'), ' → ', el('strong', null, 'APIs & Services → Library'), ' → enable ', el('strong', null, 'Google Drive API'), '.'),
          el('li', null, 'In ', el('strong', null, 'Google Auth Platform → Branding'), ', fill App name, Support email, Homepage/Privacy URL, and Authorized domain, then under ', el('strong', null, 'Audience'), ' click ', el('strong', null, 'Publish app'), ' (for permanent login without 7-day expiry).'),
          el('li', null, 'Under ', el('strong', null, 'Data Access'), ', add only ', el('code', null, 'https://www.googleapis.com/auth/drive.file'), ', then under ', el('strong', null, 'Clients → + Create client → Desktop app'), ' click ', el('strong', null, 'Download JSON'), ' and import it above.'),
        ),
        el('button', {
          type: 'button',
          class: 'btn sm',
          style: 'align-self:flex-start',
          'data-tip': 'Open Google Cloud Console in your web browser.',
          onclick: () => void ctx.bridge.openExternalUrl('https://console.cloud.google.com/'),
        }, 'Open Google Cloud Console in Browser ↗'),
      ),
    ),
  );
  root.append(gdCard);

  // ---- Card 8: Live Concert Cloud Relay (Phone Remote & Audience Live Cards) ----
  const rc: RelayConfigSummary = cachedRelayConfig || {
    relayUrl: s.relayUrl || '',
    hasAdminSecret: false,
    defaultMaxAudience: s.relayDefaultMaxAudience || 50,
  };
  const relayUrlIn = el('input', {
    class: 'input',
    style: 'flex:1;min-width:260px',
    placeholder: 'https://34.xx.yy.zz (your Google Cloud e2-micro Static IPv4)',
    value: rc.relayUrl || '',
    'data-relay-url-input': '1',
    'data-tip': 'Enter the HTTPS address of your Google Cloud e2-micro Concert Relay server (for example https://34.xx.yy.zz).',
  }) as HTMLInputElement;
  const relaySecretIn = el('input', {
    class: 'input',
    type: 'password',
    style: 'flex:1;min-width:240px',
    placeholder: rc.hasAdminSecret ? '•••••••• (saved encrypted — leave blank to keep)' : 'Paste your 64-char RELAY_ADMIN_SECRET',
    value: '',
    'data-relay-secret-input': '1',
    'data-tip': 'Your private 256-bit Admin Secret from your e2-micro VM. Stored encrypted in your OS Credential Vault (never saved in plain text).',
  }) as HTMLInputElement;
  const relayMaxIn = el('input', {
    class: 'input',
    type: 'number',
    min: 5,
    max: 200,
    style: 'width:100px',
    value: String(rc.defaultMaxAudience || 50),
    'data-relay-max-audience-input': '1',
    'data-tip': 'Default maximum number of audience guests who can follow Live Concert Cards simultaneously (configurable 5–200, default 50).',
  }) as HTMLInputElement;

  const isDev = Boolean(s.developerMode);
  const isRelayConfigured = Boolean(rc.relayUrl && rc.hasAdminSecret);

  const openImportSetupFromSettings = (reason?: 'unconfigured' | 'rotated401') => {
    ctx.openImportRelaySetupModal({
      reason,
      onImported: () => {
        cachedRelayConfig = null;
        lastRelayTest = null;
        void ctx.bridge.getRelayConfig().then((fresh) => {
          cachedRelayConfig = fresh;
          ctx.render();
        }).catch(() => ctx.render());
      },
    });
  };

  if (!isDev) {
    // ---- Normal Mode (Calm, zero-jargon default for Dad & Mom!) ----
    const normalBadge = lastRelayTest
      ? el(
          'span',
          {
            class: `badge ${lastRelayTest.ok ? 'ok' : (lastRelayTest.authFailed401 ? 'warn' : 'err')}`,
            'data-relay-status-badge': '1',
          },
          lastRelayTest.ok
            ? 'Live Concert Relay Connected ✓ · Ready for Concerts'
            : (lastRelayTest.authFailed401 ? 'Relay Key Updated — Import New Setup' : lastRelayTest.message),
        )
      : (isRelayConfigured
          ? el('span', { class: 'badge ok', 'data-relay-status-badge': '1' }, 'Live Concert Relay Connected ✓')
          : el('span', { class: 'badge', 'data-relay-status-badge': '1' }, 'Not connected yet'));

    root.append(
      el('section', { class: 'card col', 'data-relay-settings-card': '1', 'data-relay-normal-mode': '1' },
        el('div', { class: 'row-between' },
          el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '8. Live Concert Cloud Relay (Phone Remote & Audience Live Cards)'),
          normalBadge,
        ),
        el('p', { class: 'muted', style: 'margin:0' },
          isRelayConfigured
            ? 'This laptop is connected and ready for Dad’s Phone Remote and Audience Live Concert Cards over a SIM mobile-data dongle (zero hall Wi-Fi needed).'
            : 'Connect once using the Encrypted Setup Pack (.pbrelay file, WhatsApp code, or QR image) and spoken family passcode from your family admin.',
        ),
        lastRelayTest?.authFailed401 && el(
          'div',
          {
            class: 'row-between',
            'data-relay-401-settings-bar': '1',
            style: 'padding:10px 12px;border-radius:10px;border:1px solid var(--warn);background:var(--warn-bg);gap:10px',
          },
          el('div', { style: 'flex:1;min-width:220px;font-size:0.92em' },
            el('strong', null, 'Security Key Updated: '),
            'Your family admin rotated the Cloud Relay key. Click Import Updated Setup to reconnect this laptop.',
          ),
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-relay-401-settings-import': '1',
            'data-tip': 'Import the updated encrypted .pbrelay file, QR image, or WhatsApp code to reconnect after a key rotation.',
            onclick: () => openImportSetupFromSettings('rotated401'),
          }, 'Import Updated Setup…'),
        ),
        el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
          el('button', {
            type: 'button',
            class: isRelayConfigured ? 'btn' : 'btn primary',
            'data-relay-import-setup-btn': '1',
            'data-tip': 'Import a private encrypted .pbrelay file, QR code image, or WhatsApp setup code using your spoken family passcode.',
            onclick: () => openImportSetupFromSettings(isRelayConfigured ? undefined : 'unconfigured'),
          }, isRelayConfigured ? 'Update Relay Setup…' : 'Import Encrypted Relay Setup…'),
          isRelayConfigured && el('button', {
            type: 'button',
            class: 'btn ok',
            disabled: relayTesting,
            'data-relay-test-btn': '1',
            'data-tip': 'Check that your laptop can reach the Live Concert Cloud Relay cleanly right now.',
            onclick: async () => {
              relayTesting = true;
              ctx.render();
              try {
                lastRelayTest = await ctx.bridge.testRelayConnection();
                ctx.toast(
                  lastRelayTest.ok ? 'Live Concert Cloud Relay connected ✓ Ready for concerts!' : lastRelayTest.message,
                  lastRelayTest.ok ? 'ok' : 'err',
                );
              } catch (e: any) {
                lastRelayTest = { ok: false, message: e?.message || 'Connection test failed.' };
                ctx.toast(lastRelayTest.message, 'err');
              } finally {
                relayTesting = false;
                ctx.render();
              }
            },
          }, relayTesting ? 'Testing…' : 'Test Connection'),
          ctx.loaded && isRelayConfigured && el('button', {
            type: 'button',
            class: 'btn',
            'data-relay-open-qrs-from-settings': '1',
            'data-tip': 'Projector-safe! Open ONLY the Audience Live Concert Cards QR & WhatsApp PNG poster card for the currently open concert (never shows Dad’s private PIN).',
            onclick: () => ctx.openAudienceQrModal(),
          }, 'Audience Live Cards QR…'),
          ctx.loaded && isRelayConfigured && el('button', {
            type: 'button',
            class: 'btn',
            'data-relay-open-operator-from-settings': '1',
            'data-tip': 'Private! Open Dad’s 1:1 Operator Phone Remote QR & 6-digit PIN (starts behind a projector-safety privacy curtain).',
            onclick: () => ctx.openOperatorRemoteModal(),
          }, 'Dad’s Private Remote QR…'),
        ),
      ),
    );
  } else {
    // ---- Developer / Admin Mode (Full Senior-Dev Control Panel + Provisioning Generator) ----
    const relayStatusBadge = lastRelayTest
      ? el(
          'span',
          {
            class: `badge ${!lastRelayTest.ok ? 'err' : (lastRelayTest.updateAvailable ? 'warn' : 'ok')}`,
            'data-relay-status-badge': '1',
          },
          lastRelayTest.message,
        )
      : (isRelayConfigured
          ? el('span', { class: 'badge ok', 'data-relay-status-badge': '1' }, 'Configured ✓ — click Test Connection')
          : el('span', { class: 'badge', 'data-relay-status-badge': '1' }, 'Not configured yet'));

    const saveRelayNow = async (silent = false) => {
      const saved = await ctx.bridge.saveRelayConfig({
        relayUrl: relayUrlIn.value.trim(),
        ...(relaySecretIn.value.trim() ? { adminSecret: relaySecretIn.value.trim() } : {}),
        defaultMaxAudience: Math.max(5, Math.min(200, Math.round(Number(relayMaxIn.value) || 50))),
      });
      cachedRelayConfig = saved;
      ctx.settings = await ctx.bridge.getSettings();
      relaySecretIn.value = '';
      if (!silent) ctx.toast('Saved Live Concert Cloud Relay settings!', 'ok');
      return saved;
    };

    root.append(
      el('section', { class: 'card col', 'data-relay-settings-card': '1', 'data-relay-dev-mode': '1' },
        el('div', { class: 'row-between' },
          el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '8. Live Concert Cloud Relay (Developer / Admin Panel)'),
          relayStatusBadge,
        ),
        el('p', { class: 'muted', style: 'margin:0' },
          'Works over a SIM mobile-data dongle with zero hall Wi-Fi: gives Dad a full 1:1 Operator Phone Remote (QR + private 6-digit PIN) and lets up to 50 guests follow live synchronized Concert Cards on their phones (strictly zero video/audio streaming, < 1.5 MB per concert).',
        ),
        lastRelayTest?.ok && lastRelayTest.updateAvailable && el(
          'div',
          {
            class: 'row-between',
            'data-relay-update-bar': '1',
            style: 'padding:10px 12px;border-radius:10px;border:1px solid var(--warn);background:var(--warn-bg);gap:10px',
          },
          el('div', { style: 'flex:1;min-width:220px;font-size:0.92em' },
            el('strong', null, 'Relay VM Update Available: '),
            `Your cloud relay is running v${lastRelayTest.relayVersion || '1.0.0'}${lastRelayTest.relayCommit ? ` (${lastRelayTest.relayCommit})` : ''}`,
            lastRelayTest.latestRelayVersion
              ? ` and v${lastRelayTest.latestRelayVersion}${lastRelayTest.latestRelayCommit ? ` (${lastRelayTest.latestRelayCommit})` : ''} is ready on GitHub.`
              : ' and a newer v2+ release is ready on GitHub.',
          ),
          el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
            el('button', {
              type: 'button',
              class: 'btn sm primary',
              'data-relay-copy-update-cmd': '1',
              'data-tip': 'Copy the 1-line Linux/Kubuntu relay-ctl update command to your clipboard to upgrade your Google Cloud relay VM safely.',
              onclick: async () => {
                const cmd = lastRelayTest?.updateCommand || 'relay-ctl update';
                await ctx.bridge.writeClipboardText(cmd);
                ctx.toast(`Copied "${cmd}" to clipboard!`, 'ok');
              },
            }, 'Copy Update Command'),
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-relay-open-actions-btn': '1',
              'data-tip': 'Open the Deploy Concert Relay Server GitHub Actions workflow in your browser to run a 1-click keyless VM update, status check, or rollback.',
              onclick: () => void ctx.bridge.openExternalUrl('https://github.com/ddastoor/superutils/actions/workflows/concert-relay-deploy.yml'),
            }, 'Open GitHub Actions Deploy ↗'),
          ),
        ),
        el('div', { class: 'row' },
          el('label', { class: 'col', style: 'flex:1;min-width:260px;gap:5px' },
            el('strong', null, 'Relay Server URL (HTTPS):'),
            relayUrlIn,
          ),
          el('label', { class: 'col', style: 'min-width:170px;gap:5px' },
            el('strong', null, 'Default Max Guests (5–200):'),
            relayMaxIn,
          ),
        ),
        el('div', { class: 'row' },
          el('label', { class: 'col', style: 'flex:1;min-width:260px;gap:5px' },
            el('strong', null, 'Relay Admin Secret (Encrypted in OS Vault):'),
            relaySecretIn,
          ),
        ),
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn primary',
            'data-relay-save-btn': '1',
            'data-tip': 'Save your Cloud Relay URL, encrypted Admin Secret, and default maximum guest limit.',
            onclick: async () => {
              try {
                await saveRelayNow(false);
                lastRelayTest = null;
                ctx.render();
              } catch (e: any) {
                ctx.toast(e?.message || 'Could not save Relay settings.', 'err');
              }
            },
          }, 'Save Relay Settings'),
          el('button', {
            type: 'button',
            class: 'btn ok',
            disabled: relayTesting,
            'data-relay-test-btn': '1',
            'data-tip': 'Save and test HTTPS reachability + Admin Secret authentication against your Google Cloud e2-micro Concert Relay server.',
            onclick: async () => {
              relayTesting = true;
              ctx.render();
              try {
                await saveRelayNow(true);
                lastRelayTest = await ctx.bridge.testRelayConnection();
                ctx.toast(lastRelayTest.message, lastRelayTest.ok ? 'ok' : 'err');
              } catch (e: any) {
                lastRelayTest = { ok: false, message: e?.message || 'Connection test failed.' };
                ctx.toast(lastRelayTest.message, 'err');
              } finally {
                relayTesting = false;
                ctx.render();
              }
            },
          }, relayTesting ? 'Testing…' : 'Test Connection'),
          ctx.loaded && isRelayConfigured && el('button', {
            type: 'button',
            class: 'btn',
            'data-relay-open-qrs-from-settings': '1',
            'data-tip': 'Projector-safe! Open ONLY the Audience Live Concert Cards QR & WhatsApp PNG poster card for the currently open concert (never shows Dad’s private PIN).',
            onclick: () => ctx.openAudienceQrModal(),
          }, 'Audience Live Cards QR…'),
          ctx.loaded && isRelayConfigured && el('button', {
            type: 'button',
            class: 'btn',
            'data-relay-open-operator-from-settings': '1',
            'data-tip': 'Private! Open Dad’s 1:1 Operator Phone Remote QR & 6-digit PIN (starts behind a projector-safety privacy curtain).',
            onclick: () => ctx.openOperatorRemoteModal(),
          }, 'Dad’s Private Remote QR…'),
          rc.hasAdminSecret && el('button', {
            type: 'button',
            class: 'btn sm danger',
            'data-relay-clear-secret-btn': '1',
            'data-tip': 'Remove the saved encrypted Relay Admin Secret from this computer.',
            onclick: async () => {
              cachedRelayConfig = await ctx.bridge.saveRelayConfig({ clearAdminSecret: true });
              lastRelayTest = null;
              ctx.toast('Cleared saved Relay Admin Secret.', 'info');
              ctx.render();
            },
          }, 'Clear Secret'),
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Open the complete step-by-step manual Google Cloud Always Free e2-micro setup & security hardening guide in your browser.',
            onclick: () => void ctx.bridge.openExternalUrl('https://github.com/ddastoor/superutils/blob/main/docs/CONCERT-RELAY-GCP-SETUP.md'),
          }, 'Step-by-Step GCP e2-micro Setup Guide ↗'),
        ),
        // Provision Dad's & Mom's Laptops sub-card
        el('div', {
          class: 'card col',
          style: 'background:var(--surface-2);gap:8px;padding:12px 14px',
          'data-relay-dev-provision-card': '1',
        },
          el('div', { class: 'row-between' },
            el('strong', { style: 'font-family:var(--font-serif);font-size:1.02em' }, 'Provision Dad’s & Mom’s Laptops (Encrypted Setup Pack)'),
            rc.hasSavedSetupPassphrase
              ? el('span', { class: 'badge ok' }, 'Family Passcode Saved ✓')
              : el('span', { class: 'badge' }, 'Private WhatsApp / USB'),
          ),
          el('p', { class: 'muted', style: 'margin:0;font-size:0.9em' },
            'Encrypt your Relay URL & 256-bit Admin Secret into a private .pbrelay file, 1-line WhatsApp code, and scannable QR PNG protected by a spoken family passcode. Regenerate anytime after rotating secrets or changing IPs!',
          ),
          el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
            el('button', {
              type: 'button',
              class: 'btn primary',
              disabled: !isRelayConfigured,
              'data-relay-export-setup-btn': '1',
              'data-tip': 'Generate or regenerate a private AES-256-GCM encrypted .pbrelay file, 1-line WhatsApp code, and QR PNG poster for Dad’s and Mom’s laptops.',
              onclick: () => ctx.openExportRelaySetupModal(),
            }, 'Create / Regenerate Encrypted Setup Pack…'),
            el('button', {
              type: 'button',
              class: 'btn',
              'data-relay-import-setup-btn': '1',
              'data-tip': 'Import an encrypted .pbrelay file, QR code image, or WhatsApp setup code onto this laptop using the spoken passcode.',
              onclick: () => openImportSetupFromSettings(),
            }, 'Import Encrypted Setup Pack…'),
          ),
        ),
        el('details', { class: 'collapsible' },
          el('summary', { 'data-tip': 'View the 4 Always Free Tier guardrails for running your e2-micro Concert Relay at $0/month.' },
            el('span', null, 'Quick $0/Month Google Cloud Always Free e2-micro Checklist'),
            el('span', { class: 'muted' }, 'Click to open'),
          ),
          el('div', { class: 'collapsible-body' },
            el('ol', { style: 'margin:0;padding-left:22px;display:flex;flex-direction:column;gap:6px' },
              el('li', null, 'Region MUST be ', el('strong', null, 'us-west1'), ', ', el('strong', null, 'us-central1'), ', or ', el('strong', null, 'us-east1'), ' with machine type ', el('strong', null, 'e2-micro'), '.'),
              el('li', null, 'Boot disk MUST be ', el('strong', null, 'Standard persistent disk (pd-standard)'), ', ≤ 30 GB (not Balanced or SSD).'),
              el('li', null, 'Reserve a ', el('strong', null, 'Static IPv4'), ' attached to the running VM, keep Network Tier on ', el('strong', null, 'Premium'), ', and lock ', el('code', null, 'default-allow-ssh'), ' strictly to ', el('code', null, '35.235.240.0/20'), ' (Google IAP only).'),
              el('li', null, 'Caddy automatically obtains free Let’s Encrypt HTTPS directly for your Static IPv4 — no custom domain or DNS account needed!'),
              el('li', null, 'Run ', el('code', null, 'setup-gcp-cd.sh'), ' once from Linux to enable keyless GitHub Actions auto-deploy (~45 s updates, zero VM RAM compilation, active-concert guard & instant rollback).'),
            ),
          ),
        ),
      ),
    );
  }

  // ---- Card 9: App Mode (Normal Mode vs. Developer / Admin Mode) ----
  root.append(
    el('section', { class: 'card col', 'data-developer-mode-card': '1' },
      el('div', { class: 'row-between' },
        el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '9. App Mode — Normal vs. Developer / Admin Mode'),
        el('span', { class: `badge ${isDev ? 'warn' : 'ok'}`, 'data-developer-mode-badge': '1' },
          isDev ? 'Developer / Admin Mode Active' : 'Normal Mode (Calm Default for Dad & Mom)',
        ),
      ),
      el('p', { class: 'muted', style: 'margin:0' },
        'Normal Mode keeps cloud server URLs, 64-character keys, and VM deployment tools tucked away so Dad and Mom see only calm everyday controls. Turn on Developer / Admin Mode on your own maintenance laptop to configure the relay server and generate encrypted setup packs.',
      ),
      el('label', {
        class: 'row',
        style: 'cursor:pointer;font-weight:700;gap:10px;align-self:flex-start',
        'data-tip': 'Switch between calm Normal Mode (for Dad and Mom) and Developer / Admin Mode (shows raw Relay URL/Secret, VM update checks, and Encrypted Setup Pack Generator).',
      },
        el('input', {
          type: 'checkbox',
          checked: isDev,
          'data-developer-mode-toggle': '1',
          onchange: async (e: Event) => {
            const next = (e.target as HTMLInputElement).checked;
            cachedRelayConfig = null;
            await update({ developerMode: next }, true);
            ctx.toast(next ? 'Developer / Admin Mode enabled.' : 'Switched back to calm Normal Mode.', 'info');
          },
        }),
        'Enable Developer / Admin Mode (Server Setup & Encrypted Pack Generator)',
      ),
    ),
  );

  return root;
}
