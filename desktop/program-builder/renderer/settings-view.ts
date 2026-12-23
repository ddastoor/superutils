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
  type TextScale,
  type ToolingStatus,
  type YtBrowserCookies,
} from '../../../src/lib/program-desktop';
import { el, renderInlineProgress, type AppCtx } from './app-ctx';

let cachedTooling: ToolingStatus | null = null;
let cachedGDrive: GDriveStatus | null = null;
let loadedOnce = false;

export function renderSettingsTab(ctx: AppCtx): HTMLElement {
  const s = ctx.settings;
  const root = el('div', { class: 'col', style: 'max-width:980px;margin:0 auto' });

  if (!loadedOnce) {
    loadedOnce = true;
    Promise.all([ctx.bridge.getToolingStatus(), ctx.bridge.getGDriveStatus()])
      .then(([t, g]) => { cachedTooling = t; cachedGDrive = g; ctx.render(); })
      .catch(() => {});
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
      el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '1. Where Your Music Programs Are Saved'),
      el('p', { class: 'muted', style: 'margin:0' }, 'Each concert program lives in its own self-contained folder containing all numbered files, handouts, photos, and uploads.'),
      el('div', { class: 'row' },
        el('input', { class: 'input', style: 'flex:1;min-width:260px', value: s.projectsDir, readonly: true }),
        el('button', {
          type: 'button', class: 'btn primary', onclick: async () => {
            const picked = await ctx.bridge.chooseProjectsFolder();
            if (picked) {
              ctx.settings = await ctx.bridge.getSettings();
              ctx.toast(`Projects folder changed to: ${picked}`, 'ok');
              ctx.render();
            }
          },
        }, 'Choose Folder…'),
        el('button', {
          type: 'button', class: 'btn', onclick: () => void ctx.bridge.openProjectFolderInOs(s.projectsDir),
        }, 'Open Folder'),
        el('button', {
          type: 'button', class: 'btn', onclick: async () => {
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
        el('label', { class: 'row', style: 'cursor:pointer' }, el('input', { type: 'checkbox', checked: s.defaultEvenVolume, onchange: (e: Event) => void update({ defaultEvenVolume: (e.target as HTMLInputElement).checked }) }), 'Even out volume on new segments'),
        el('label', { class: 'row', style: 'cursor:pointer' }, el('input', { type: 'checkbox', checked: s.defaultFadeInOut, onchange: (e: Event) => void update({ defaultFadeInOut: (e.target as HTMLInputElement).checked }) }), 'Gentle fade in & out'),
        el('label', { class: 'row', style: 'cursor:pointer' }, el('input', { type: 'checkbox', checked: s.defaultConcertWaitBetween, onchange: (e: Event) => void update({ defaultConcertWaitBetween: (e.target as HTMLInputElement).checked }) }), 'Concert Mode waits for Spacebar after each piece'),
      ),
      el('div', { class: 'row' },
        el('label', { class: 'col', style: 'flex:1;min-width:260px;gap:5px' },
          el('strong', null, 'Closing Curtain Slide Note (optional, e.g. Next Concert Date):'),
          el('input', {
            class: 'input', placeholder: 'e.g. Join us next month for "An Evening with Mozart"', value: s.nextProgramTeaser || '',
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
            type: 'button', class: 'btn sm', onclick: async () => {
              const res = await ctx.bridge.chooseDefaultLobbyMusic();
              if (res) {
                ctx.settings = await ctx.bridge.getSettings();
                ctx.toast(`Saved "${res.name}" as your default Lobby Music!`, 'ok');
                ctx.render();
              }
            },
          }, s.lobbyMusicPath ? 'Change Default MP3…' : 'Choose Lobby Music (.mp3)…'),
          s.lobbyMusicPath && el('button', {
            type: 'button', class: 'btn sm danger', onclick: async () => {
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
  root.append(
    el('section', { class: 'card col' },
      el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '3. Comfort & Concert Hall Theme'),
      el('div', { class: 'row' },
        el('strong', null, 'Workspace Mode:'),
        el('button', { type: 'button', class: `btn sm ${s.simpleMode ? 'primary' : ''}`, onclick: () => void update({ simpleMode: true }, true) }, 'Simple View (Calm essentials)'),
        el('button', { type: 'button', class: `btn sm ${!s.simpleMode ? 'primary' : ''}`, onclick: () => void update({ simpleMode: false }, true) }, 'All Features (Full Concert Studio)'),
      ),
      el('div', { class: 'row' },
        el('strong', null, 'Theme:'),
        ...([['light', 'Daylight Concert Hall (Oak & Parchment)'], ['dark', 'Evening Concert Hall (Dark Smoked Oak)']] as Array<[AppTheme, string]>).map(([t, lbl]) =>
          el('button', { type: 'button', class: `btn sm ${s.theme === t ? 'primary' : ''}`, onclick: () => void update({ theme: t }, true) }, lbl),
        ),
      ),
      el('div', { class: 'row' },
        el('strong', null, 'Text Size:'),
        ...([['normal', 'Comfortable (17px)'], ['large', 'Large (20px)'], ['xlarge', 'Extra Large (22px)']] as Array<[TextScale, string]>).map(([sc, lbl]) =>
          el('button', { type: 'button', class: `btn sm ${s.textScale === sc ? 'primary' : ''}`, onclick: () => void update({ textScale: sc }, true) }, lbl),
        ),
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
          title: 'Remove pronunciation rule',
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
      type: 'button', class: 'btn sm', style: 'align-self:flex-start', onclick: () => {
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
          type: 'button', class: 'btn sm', onclick: async () => {
            const res = await ctx.bridge.updateYtDlp();
            cachedTooling = await ctx.bridge.getToolingStatus();
            ctx.toast(res.message, 'ok');
            ctx.render();
          },
        }, 'Check & Update YouTube Helper'),
        el('button', { type: 'button', class: 'btn sm primary', onclick: () => ctx.openVoiceManagerModal() }, `Open Voice Manager (${(ctx.voicesTotalBytes / 1048576).toFixed(0)} MB on disk)…`),
        el('button', { type: 'button', class: 'btn sm', onclick: () => void ctx.bridge.openToolsFolder() }, 'Open App Data Folder'),
        el('button', {
          type: 'button', class: 'btn sm', onclick: async () => {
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
      ),
    ),
  );

  // ---- Card 6: Google Drive Two-Way Sync & Auto-Backup ----
  const gd = cachedGDrive;
  const hasBuiltIn = Boolean(gd?.builtInCredentials);
  const cidIn = el('input', { class: 'input', style: 'flex:1;min-width:260px', placeholder: 'Google OAuth Desktop Client ID (…apps.googleusercontent.com)' }) as HTMLInputElement;
  const secIn = el('input', { class: 'input', style: 'flex:1;min-width:220px', type: 'password', placeholder: 'Client Secret (optional)' }) as HTMLInputElement;

  const importJsonBtn = (label: string, cls: string) => el('button', {
    type: 'button', class: cls, onclick: async () => {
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
      el('h2', { style: 'margin:0;font-family:var(--font-serif)' }, '6. Google Drive Two-Way Sync & Auto-Backup'),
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
        type: 'button', class: 'btn ok', disabled: !gd?.configured, onclick: async () => {
          ctx.setLocalProgress({ jobId: 'gd_signin', kind: 'gdrive', title: 'Sign in with Google in your browser…', detail: 'Complete sign-in in the browser tab that just opened', pct: -1 });
          try {
            cachedGDrive = await ctx.bridge.signInGDrive();
            ctx.setLocalProgress({ jobId: 'gd_signin', kind: 'gdrive', title: 'Connected to Google Drive!', detail: cachedGDrive.accountEmail || '', pct: 100, done: true });
            ctx.toast(`Connected to Google Drive (${cachedGDrive.accountEmail || 'ready'})!`, 'ok');
            void ctx.refreshGDriveHeaderState();
            ctx.render();
          } catch (e: any) {
            ctx.setLocalProgress({ jobId: 'gd_signin', kind: 'gdrive', title: 'Sign-in did not complete', detail: e?.message || '', pct: 100, done: true, error: e?.message });
            ctx.toast(e?.message || 'Sign-in did not complete.', 'err');
          }
        },
      }, hasBuiltIn ? 'Sign in with Google' : '2. Sign in with Google'),
      gd?.signedIn && el('button', {
        type: 'button', class: 'btn ok', onclick: async (e: Event) => {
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
            void ctx.refreshGDriveHeaderState();
            ctx.render();
          } catch (e: any) { ctx.toast(e?.message || 'Google Drive sync failed.', 'err'); }
          finally { prog.remove(); btn.disabled = false; }
        },
      }, 'Sync with Google Drive Now'),
      gd?.signedIn && el('button', {
        type: 'button', class: 'btn danger sm', onclick: async () => {
          cachedGDrive = await ctx.bridge.signOutGDrive();
          ctx.toast('Disconnected Google Drive.', 'info');
          void ctx.refreshGDriveHeaderState();
          ctx.render();
        },
      }, 'Sign Out'),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row', style: 'cursor:pointer' },
        el('input', { type: 'checkbox', checked: s.gdriveAutoSync, onchange: (e: Event) => void update({ gdriveAutoSync: (e.target as HTMLInputElement).checked }) }),
        'Auto-sync automatically (on startup, 30 seconds after edits, & whenever a program is delivered)',
      ),
      gd?.lastSyncedAt && el('span', { class: 'muted' }, `Last synced: ${new Date(gd.lastSyncedAt).toLocaleString()}`),
    ),
    el('details', { class: 'collapsible', open: !gd?.configured },
      el('summary', null, el('span', null, hasBuiltIn ? 'Advanced: Use a Custom Google Cloud Key (optional)' : 'Step-by-Step Guide & Manual Key Entry (One-Time Setup)'), el('span', { class: 'muted' }, 'Click to open')),
      el('div', { class: 'collapsible-body' },
        hasBuiltIn && el('div', { class: 'row' }, importJsonBtn('Import Custom Google Credentials JSON…', 'btn sm')),
        el('div', { class: 'row' }, cidIn, secIn, el('button', {
          type: 'button', class: 'btn sm primary', onclick: async () => {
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
          type: 'button', class: 'btn sm', style: 'align-self:flex-start',
          onclick: () => void ctx.bridge.openExternalUrl('https://console.cloud.google.com/'),
        }, 'Open Google Cloud Console in Browser ↗'),
      ),
    ),
  );
  root.append(gdCard);

  return root;
}
