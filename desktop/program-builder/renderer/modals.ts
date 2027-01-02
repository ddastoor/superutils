// Friendly senior-sized modals & drawers for Program Builder Desktop:
// - First-Run Setup Wizard (with live MB progress bars & Cancel)
// - My Programs Registry Drawer (New with Date/Time/Venue, Sample Concert, Rename, Duplicate, Open Folder, Checkpoints)
// - English-Only Voice Manager Drawer (Get More Voices & Accents, live progress, Delete)
// - Senior-Friendly Multi-Copy Print Box (default printer, giant - 20 + copies, smart Attendance tip)
// - Send Program to USB Disk Dialog (detected removable drives + checkboxes)
// - Wikipedia & Wikimedia Commons Portrait Search Modal
// - Search All Past Shows / Reuse Modal
// - Printable 1-Page ? Quick Guide Modal
import {
  computeAttendanceCounts,
  computeJoinedOutputKind,
  evaluateSegmentBuildStatus,
  getSegmentTypeMeta,
  todayIsoDate,
  type AboutAppInfo,
  type HandoutLayout,
  type HandoffShowInfo,
  type PaperSize,
  type PastShowMatch,
  type PortablePlayerDestination,
  type PortablePlayerExportEstimate,
  type PortablePlayerRuntimeStatus,
  type PortablePlayerTargetOs,
  type PrinterOption,
  type ProjectBuildEval,
  type ProjectSummary,
  type RelayRoomPrepared,
  type RelaySetupExportResult,
  type RemovableDrive,
  type RepertoireArchiveReport,
  type ToolingStatus,
  type TutorialVideoStatus,
  type UsbTargetSummary,
  type WikiSearchResult,
} from '../../../src/lib/program-desktop';
import { getBuildingBlockSourceIds, supportsOnScreenDisplayCards, type ProgramItem, type VideoTransition } from '../../../src/lib/program';
import { fmtHumanDuration, fmtMinSec, renderQuickGuideHtml } from '../../../src/lib/program-notes';
import { el, renderInlineProgress, type AppCtx } from './app-ctx';
import { decodeQrFromImageBlob } from './qr-image-decode';
import { hideTooltipNow } from './tooltips';

const modalStack: Array<{ backdrop: HTMLElement; close: () => void }> = [];
let modalEscBound = false;

function ensureModalEscHandler(): void {
  if (modalEscBound) return;
  modalEscBound = true;
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || modalStack.length === 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    hideTooltipNow();
    const top = modalStack[modalStack.length - 1];
    top?.close();
  }, true);
}

export function hasOpenModal(): boolean {
  return modalStack.length > 0;
}

/** Clamps a dropdown menu (.menu-pop) cleanly inside viewport bounds (auto-flipping upward near the bottom!) so items never clip off-screen. */
export function positionPopoverMenu(pop: HTMLElement | null, anchor: HTMLElement | null): void {
  if (!pop || !anchor || !pop.isConnected || !anchor.isConnected) return;
  const aRect = anchor.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 12;

  pop.style.position = 'fixed';
  pop.style.right = 'auto';
  pop.style.bottom = 'auto';
  const menuW = Math.min(Math.max(pop.offsetWidth || 360, 330), 430, vw - margin * 2);
  pop.style.width = `${Math.round(menuW)}px`;

  let left = aRect.right - menuW;
  if (left < margin) left = Math.min(aRect.left, vw - margin - menuW);
  left = Math.max(margin, Math.min(vw - margin - menuW, left));

  const clampedAnchorTop = Math.max(margin, Math.min(vh - margin, aRect.top));
  const clampedAnchorBot = Math.max(margin, Math.min(vh - margin, aRect.bottom));
  const spaceBelow = vh - clampedAnchorBot - 6 - margin;
  const spaceAbove = clampedAnchorTop - 6 - margin;
  const naturalH = Math.max(120, pop.scrollHeight || pop.offsetHeight || 280);

  // Open below if it fits (or below has more space); otherwise flip cleanly ABOVE the button!
  const openAbove = spaceBelow < Math.min(naturalH, 320) && spaceAbove > spaceBelow;
  if (openAbove) {
    const maxH = Math.max(120, Math.min(vh - margin * 2, spaceAbove));
    const usedH = Math.min(naturalH, maxH);
    const top = Math.max(margin, Math.min(vh - margin - usedH, clampedAnchorTop - 6 - usedH));
    pop.style.top = `${Math.round(top)}px`;
    pop.style.maxHeight = `${Math.round(maxH)}px`;
  } else {
    const top = Math.max(margin, Math.min(vh - margin - 120, clampedAnchorBot + 6));
    const maxH = Math.max(120, vh - top - margin);
    pop.style.top = `${Math.round(top)}px`;
    pop.style.maxHeight = `${Math.round(maxH)}px`;
  }

  pop.style.left = `${Math.round(left)}px`;
  pop.style.overflowY = 'auto';
}

export function showModal(title: string, body: HTMLElement, footerButtons: HTMLElement[], onClose?: () => void): () => void {
  ensureModalEscHandler();
  const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let closed = false;
  const entry = { backdrop: null as unknown as HTMLElement, close: () => {} };
  const close = () => {
    if (closed) return;
    closed = true;
    const idx = modalStack.indexOf(entry);
    if (idx >= 0) modalStack.splice(idx, 1);
    hideTooltipNow();
    backdrop.remove();
    if (prevFocus && prevFocus.isConnected) {
      try { prevFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
    }
    onClose?.();
  };
  const modalEl = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' },
    el('div', { class: 'modal-head' },
      el('h2', null, title),
      el('button', {
        type: 'button',
        class: 'oak-btn',
        style: 'min-height:36px;padding:4px 12px',
        'data-tip': 'Close this window (you can also press Escape or click outside this box).',
        onclick: close,
      }, '✕ Close'),
    ),
    el('div', { class: 'modal-body' }, body),
    footerButtons.length ? el('div', { class: 'modal-foot' }, ...footerButtons) : null,
  );
  const backdrop = el('div', {
    class: 'modal-backdrop',
    onclick: (e: MouseEvent) => { if (e.target === backdrop) close(); },
  }, modalEl);
  entry.backdrop = backdrop;
  entry.close = close;
  modalStack.push(entry);
  document.body.append(backdrop);
  modalEl.focus({ preventScroll: true });
  return close;
}

// ------------------------------------------------------------------ 1. First-Run Automatic Setup Wizard

export function showSetupModal(ctx: AppCtx, status: ToolingStatus, onReady: () => void): void {
  const hasFfmpeg = status.ffmpegInstalled && status.ffprobeInstalled;
  const isPartialUpgrade = status.ytDlpInstalled || hasFfmpeg || status.kokoroInstalled;
  const remainingMb = (status.ytDlpInstalled ? 0 : 35) + (hasFfmpeg ? 0 : 65) + (status.kokoroInstalled ? 0 : 100);
  const modalTitle = isPartialUpgrade ? 'Updating Studio Engine' : 'One-Time Automatic Studio Setup';
  const introText = isPartialUpgrade
    ? `Your saved programs, voices, and settings are completely untouched. This release includes an updated studio engine (~${remainingMb} MB) — downloading only what changed:`
    : 'Welcome to Program Builder! Before you begin, let’s automatically download and set up the free studio tools on your computer (one-time setup, ~175 MB):';

  const body = el('div', { class: 'col', 'data-setup-mode': isPartialUpgrade ? 'upgrade' : 'fresh' },
    el('p', { style: 'margin:0' }, introText),
    el('ul', { style: 'margin:0;padding-left:22px;display:flex;flex-direction:column;gap:6px' },
      el('li', null, status.ytDlpInstalled ? '✓ YouTube helper — installed' : '• YouTube helper (~22–39 MB)'),
      el('li', null, hasFfmpeg ? '✓ Audio & video studio — installed' : `• Audio & video studio (~65 MB)${isPartialUpgrade ? ' — updating engine' : ''}`),
      el('li', null, status.kokoroInstalled ? '✓ Natural English studio voices — installed' : '• Natural studio English voices — Ananya, Meera, Vikram, Emma, Heart & more (~100 MB)'),
    ),
  );
  const progLine = el('div', { class: 'muted' }, isPartialUpgrade ? 'Click below to finish updating the studio engine.' : 'Click the button below to start the automatic setup.');
  const fill = el('div', { class: 'progress-fill', style: 'width:0%' });
  const track = el('div', { class: 'progress-track', style: 'width:100%' }, fill);
  body.append(progLine, track);

  const off = ctx.bridge.onProgress((ev) => {
    if (ev.kind === 'setup') {
      progLine.textContent = `${ev.title}: ${ev.detail}`;
      fill.style.width = `${Math.max(4, ev.pct >= 0 ? ev.pct : 35)}%`;
    }
  });

  const startBtn = el('button', {
    type: 'button',
    class: 'btn ok',
    'data-tip': isPartialUpgrade
      ? 'Download only the updated studio engine component while keeping all your saved programs, voices, and settings untouched.'
      : 'Automatically download and set up the YouTube helper, audio/video studio, and natural English voices on your PC (one-time setup).',
    onclick: async () => {
      startBtn.disabled = true;
      startBtn.textContent = isPartialUpgrade ? 'Updating studio engine…' : 'Setting up your studio…';
      try {
        const res = await ctx.bridge.runFirstRunSetup();
        if (res.ready) {
          off();
          close();
          await ctx.refreshVoices();
          ctx.toast(isPartialUpgrade ? 'Studio engine updated cleanly!' : 'Your Program Builder studio is ready!', 'ok');
          onReady();
        }
      } catch (e: any) {
        progLine.textContent = e?.message || 'Setup paused — check internet and try again.';
        startBtn.disabled = false;
        startBtn.textContent = isPartialUpgrade ? 'Retry Update' : 'Retry Setup';
      }
    },
  }, isPartialUpgrade ? 'Update Studio Engine' : 'Download & Set Up Automatically') as HTMLButtonElement;

  const skipBtn = el('button', {
    type: 'button',
    class: 'btn',
    'data-tip': isPartialUpgrade
      ? 'Close this update notice for now — it will finish automatically the next time you build a segment.'
      : 'Close this setup box for now — you can run the studio setup anytime later.',
    onclick: () => { off(); close(); },
  }, 'Later');

  const close = showModal(modalTitle, body, [skipBtn, startBtn], () => off());
}

// ------------------------------------------------------------------ 2. My Programs Named Registry Drawer

export function showMyProgramsModal(ctx: AppCtx): void {
  const body = el('div', { class: 'col' });
  const listWrap = el('div', { class: 'col', style: 'gap:8px' }, el('span', { class: 'muted' }, 'Loading your saved programs…'));
  const programsPane = el('div', { class: 'col' });
  const archivePane = el('div', { class: 'col', style: 'display:none' });

  let modalTab: 'programs' | 'archive' = 'programs';
  let archiveSub: 'pieces' | 'concerts' = 'pieces';
  let archiveQuery = '';
  let cachedArchive: RepertoireArchiveReport | null = null;

  const tabProgramsBtn = el('button', {
    type: 'button',
    class: 'btn sm primary',
    'data-tip': 'View all your saved concert programs, create a new one, open folders, copy, or restore an earlier saved checkpoint.',
  }, 'My Programs') as HTMLButtonElement;
  const tabArchiveBtn = el('button', {
    type: 'button',
    class: 'btn sm',
    'data-tip': 'Search every song and video you have ever played across past concerts, see play dates, and reuse pieces in today’s show.',
  }, 'Repertoire & Past Concerts Archive') as HTMLButtonElement;

  const renderArchivePane = () => {
    if (!cachedArchive) {
      archivePane.replaceChildren(el('span', { class: 'muted' }, 'Loading your concert archive…'));
      return;
    }
    const ar = cachedArchive;
    const statsBar = el('div', { class: 'card row-between', style: 'background:var(--surface-2);padding:12px 14px' },
      el('div', { class: 'row' },
        el('span', { class: 'badge ok' }, `${ar.totalConcerts} Concert${ar.totalConcerts === 1 ? '' : 's'}`),
        el('span', { class: 'badge' }, `${ar.totalUniquePieces} Unique Piece${ar.totalUniquePieces === 1 ? '' : 's'}`),
        ar.totalAttendedSeats > 0 && el('span', { class: 'badge ok' }, `${ar.totalAttendedSeats} Guests Attended`),
      ),
      el('button', {
        type: 'button',
        class: 'btn sm ok',
        'data-tip': 'Print a neat binder list of every concert and piece in your archive.',
        onclick: () => { close(); ctx.openPrintModal('repertoire'); },
      }, 'Print Repertoire Archive…'),
    );

    const subBar = el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: `btn sm ${archiveSub === 'pieces' ? 'primary' : ''}`,
        'data-tip': 'Show every unique musical piece you have played, how many times, and on which concert dates.',
        onclick: () => { archiveSub = 'pieces'; renderArchivePane(); },
      }, `All Pieces Played (${ar.totalUniquePieces})`),
      el('button', {
        type: 'button',
        class: `btn sm ${archiveSub === 'concerts' ? 'primary' : ''}`,
        'data-tip': 'Show a chronological summary table of all your past concerts and how many guests attended.',
        onclick: () => { archiveSub = 'concerts'; renderArchivePane(); },
      }, `Past Concerts Summary (${ar.totalConcerts})`),
    );

    if (archiveSub === 'pieces') {
      const q = archiveQuery.trim().toLowerCase();
      const filtered = q
        ? ar.pieces.filter((p) => `${p.title} ${p.artist} ${p.dates.map((d) => `${d.date} ${d.projectTitle}`).join(' ')}`.toLowerCase().includes(q))
        : ar.pieces;
      const searchIn = el('input', {
        class: 'input',
        placeholder: 'Search any composer, singer, piece, or date (e.g. Beethoven, Sonata, 2026)…',
        value: archiveQuery,
        oninput: (e: Event) => {
          archiveQuery = (e.target as HTMLInputElement).value;
          const pos = (e.target as HTMLInputElement).selectionStart;
          renderArchivePane();
          const nextIn = archivePane.querySelector('input[data-archive-search]') as HTMLInputElement | null;
          if (nextIn) { nextIn.focus(); if (pos !== null) nextIn.setSelectionRange(pos, pos); }
        },
        'data-archive-search': '1',
      });
      const rows = filtered.length
        ? filtered.map((p) => {
            const latest = p.dates[0];
            const dateText = p.dates.map((d) => `${d.date || 'Undated'} — ${d.projectTitle}`).join(' · ');
            return el('div', { class: 'card row-between', style: 'padding:10px 14px' },
              el('div', { class: 'col', style: 'gap:2px;flex:1' },
                el('div', { class: 'row' },
                  el('strong', null, p.title),
                  p.artist && el('span', { class: 'muted' }, `— ${p.artist}`),
                  el('span', { class: 'badge' }, p.timesPlayed === 1 ? 'Played 1 time' : `Played ${p.timesPlayed} times`),
                ),
                el('span', { class: 'muted' }, dateText),
              ),
              ctx.loaded && latest && latest.projectDir !== ctx.loaded.dir && el('button', {
                type: 'button',
                class: 'btn sm primary',
                'data-tip': 'Copy this piece (including its audio/video, Display Cards, and Printed Booklet Note) straight into your current concert.',
                onclick: async () => {
                  ctx.loaded = await ctx.bridge.reuseItemFromPastShow(ctx.loaded!.dir, ctx.loaded!.project, latest.projectDir, latest.itemId);
                  ctx.activeItemId = ctx.loaded.project.items[ctx.loaded.project.items.length - 1]?.id || null;
                  close();
                  ctx.toast(`Copied "${p.title}" into today’s program!`, 'ok');
                  ctx.render();
                },
              }, '+ Reuse in Today’s Show'),
            );
          })
        : [el('span', { class: 'muted' }, 'No matching pieces found in your archive.')];
      archivePane.replaceChildren(statsBar, subBar, searchIn, el('div', { class: 'col', style: 'gap:8px' }, ...rows));
    } else {
      const tbl = el('table', { class: 'att-table' },
        el('thead', null,
          el('tr', null,
            el('th', null, 'Date'),
            el('th', null, 'Program & Venue'),
            el('th', null, 'Music'),
            el('th', null, 'Attendance'),
            el('th', null, ''),
          ),
        ),
        el('tbody', null,
          ...(ar.concerts.length
            ? ar.concerts.map((c) =>
                el('tr', null,
                  el('td', null, c.eventDate || '—'),
                  el('td', null, el('strong', null, c.title), c.venue && el('div', { class: 'muted' }, c.venue)),
                  el('td', null, `${c.musicCount} piece${c.musicCount === 1 ? '' : 's'}`),
                  el('td', null, c.attendedSeats > 0 ? `${c.attendedSeats} attended` : c.confirmedSeats > 0 ? `${c.confirmedSeats} confirmed` : '—'),
                  el('td', null, el('button', {
                    type: 'button',
                    class: 'btn sm',
                    'data-tip': 'Open this past concert in the workspace so you can view, edit, or present it.',
                    onclick: async () => {
                      ctx.loaded = await ctx.bridge.openProject(c.dir);
                      ctx.activeItemId = ctx.loaded.project.items[0]?.id || null;
                      ctx.activeTab = 'program';
                      close();
                      ctx.toast(`Opened "${c.title}"`, 'ok');
                      ctx.render();
                    },
                  }, 'Open')),
                ),
              )
            : [el('tr', null, el('td', { colspan: '5', class: 'muted', style: 'text-align:center;padding:18px' }, 'No past concerts recorded yet.'))]),
        ),
      );
      archivePane.replaceChildren(statsBar, subBar, el('div', { style: 'overflow-x:auto' }, tbl));
    }
  };

  const setModalTab = (next: 'programs' | 'archive') => {
    modalTab = next;
    tabProgramsBtn.className = `btn sm ${modalTab === 'programs' ? 'primary' : ''}`;
    tabArchiveBtn.className = `btn sm ${modalTab === 'archive' ? 'primary' : ''}`;
    programsPane.style.display = modalTab === 'programs' ? '' : 'none';
    archivePane.style.display = modalTab === 'archive' ? '' : 'none';
    if (modalTab === 'archive') {
      renderArchivePane();
      void ctx.bridge.getRepertoireArchive().then((ar) => {
        cachedArchive = ar;
        if (modalTab === 'archive') renderArchivePane();
      });
    }
  };
  tabProgramsBtn.onclick = () => setModalTab('programs');
  tabArchiveBtn.onclick = () => setModalTab('archive');

  // New Program form right at the top
  const titleIn = el('input', {
    class: 'input',
    style: 'flex:2;min-width:220px',
    placeholder: 'Program Title (e.g. Evening with Beethoven)',
    'data-tip': 'Type the name of your new music program (used for the folder name, cover page, and Concert Mode welcome screen).',
  }) as HTMLInputElement;
  const dateIn = el('input', {
    class: 'input',
    type: 'date',
    style: 'width:170px',
    value: todayIsoDate(),
    'data-tip': 'Pick the date of this concert (printed on Program Notes and Attendance sheets).',
  }) as HTMLInputElement;
  const timeIn = el('input', {
    class: 'input',
    style: 'width:130px',
    placeholder: 'e.g. 6:30 PM',
    'data-tip': 'Type the starting time of your program (optional).',
  }) as HTMLInputElement;
  const venueIn = el('input', {
    class: 'input',
    style: 'flex:1;min-width:170px',
    placeholder: 'Venue / Hall',
    value: ctx.settings.defaultVenue || '',
    'data-tip': 'Type the hall or room name where this concert will take place (optional).',
  }) as HTMLInputElement;

  const createBox = el('div', { class: 'card col', style: 'background:var(--surface-2);padding:14px' },
    el('strong', { style: 'font-family:var(--font-serif)' }, 'Start a Brand-New Music Program'),
    el('div', { class: 'row' }, titleIn, dateIn, timeIn, venueIn),
    el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'btn primary',
        'data-tip': 'Create a clean new folder for this concert and open it right away so you can start adding segments.',
        onclick: async () => {
          const st = await ctx.bridge.createProject({
            title: titleIn.value.trim() || 'My Music Program',
            eventDate: dateIn.value || todayIsoDate(),
            eventTime: timeIn.value.trim(),
            venue: venueIn.value.trim(),
          });
          ctx.loaded = st;
          ctx.activeItemId = null;
          ctx.activeTab = 'program';
          close();
          ctx.toast(`Created "${st.project.title}"!`, 'ok');
          ctx.render();
        },
      }, '+ Create New Program'),
      el('button', {
        type: 'button',
        class: 'btn ok',
        'data-tip': 'Bring in a finished concert from a USB stick, folder, single .zip file, or Google Drive onto this computer.',
        onclick: () => {
          close();
          ctx.openConcertHandoffModal();
        },
      }, 'Receive Ready Show (USB / Folder / Drive)…'),
      el('button', {
        type: 'button',
        class: 'btn',
        'data-tip': 'Create a ready-made Beethoven example program so you can freely try out Display Cards, Program Notes, and Concert Mode.',
        onclick: async () => {
          const st = await ctx.bridge.createProject({
            title: 'Sample Concert — Evening with Beethoven',
            eventDate: todayIsoDate(),
            seedSample: true,
          });
          ctx.loaded = st;
          ctx.activeItemId = st.project.items[0]?.id || null;
          ctx.activeTab = 'program';
          close();
          ctx.toast('Opened Sample Concert ("Evening with Beethoven")! Try Rehearse or Concert Mode.', 'ok');
          ctx.render();
        },
      }, 'Open Sample Concert ("Evening with Beethoven")'),
    ),
  );

  // Undo Checkpoints for the current program
  const cpBox = ctx.loaded?.history?.length
    ? el('details', { class: 'collapsible' },
        el('summary', { 'data-tip': 'Click to view older automatically saved snapshots of this program so you can safely roll back any mistake.' }, el('span', null, `Restore an Earlier Version of "${ctx.loaded.project.title}" (${ctx.loaded.history.length} checkpoints)`), el('span', { class: 'muted' }, 'Safe rollback')),
        el('div', { class: 'collapsible-body' },
          ...ctx.loaded.history.map((cp) =>
            el('div', { class: 'row-between' },
              el('span', null, `${cp.label} — ${new Date(cp.savedAt).toLocaleString()}`),
              el('button', {
                type: 'button',
                class: 'btn sm',
                'data-tip': 'Roll this program back to how it looked at this saved checkpoint.',
                onclick: async () => {
                  if (!(await ctx.confirm('Restore Earlier Version?', `Roll back "${ctx.loaded!.project.title}" to "${cp.label}"?`, 'Restore Version'))) return;
                  ctx.loaded = await ctx.bridge.restoreCheckpoint(ctx.loaded!.dir, cp.id);
                  close();
                  ctx.toast('Restored earlier version!', 'ok');
                  ctx.render();
                },
              }, 'Restore'),
            ),
          ),
        ),
      )
    : null;

  programsPane.append(
    createBox,
    el('div', { class: 'row-between' },
      el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, 'Your Saved Programs'),
      el('div', { class: 'row' },
        el('button', {
          type: 'button',
          class: 'btn sm ok',
          'data-tip': 'Import a complete ready-to-play concert from another computer via USB stick, exported folder, or .zip file.',
          onclick: () => {
            close();
            ctx.openConcertHandoffModal();
          },
        }, 'Import Ready Show (USB / Folder / .zip)…'),
        ctx.loaded && el('button', {
          type: 'button',
          class: 'btn sm primary',
          'data-tip': 'Pack this entire concert (all audio, video, Display Cards, Program Notes, and Attendance) into one single .zip Concert Package to share or move to another laptop running Program Builder.',
          onclick: () => {
            close();
            void ctx.exportConcertZipNow();
          },
        }, 'Export One-File Concert Package (.zip)…'),
      ),
    ),
    el('div', { class: 'row', style: 'font-size:0.9em' },
      el('span', { class: 'muted' }, 'Advanced / Recipe Only (no audio/video files):'),
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Browse anywhere on your hard disk to open an existing Program Builder folder.',
        onclick: async () => {
          const st = await ctx.bridge.browseAndOpenProject();
          if (st) { ctx.loaded = st; close(); ctx.render(); }
        },
      }, 'Open Any Folder on PC…'),
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Load a small text-only recipe file (.suprogram.json) without copying audio or video files.',
        onclick: async () => {
          const st = await ctx.bridge.importSuprogramJson();
          if (st) { ctx.loaded = st; close(); ctx.toast('Imported recipe (.suprogram.json)!', 'ok'); ctx.render(); }
        },
      }, 'Import Recipe (.suprogram.json)…'),
      ctx.loaded && el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Save a tiny text-only recipe (.suprogram.json) of this program’s segment list and links (without audio/video files).',
        onclick: async () => {
          const p = await ctx.bridge.exportSuprogramJson(ctx.loaded!.dir);
          if (p) ctx.toast('Exported recipe (.suprogram.json)!', 'ok');
        },
      }, 'Export Recipe (.suprogram.json)'),
    ),
    listWrap,
    ...(cpBox ? [cpBox] : []),
  );

  body.append(
    el('div', { class: 'row', style: 'border-bottom:1.5px solid var(--border);padding-bottom:10px' }, tabProgramsBtn, tabArchiveBtn),
    programsPane,
    archivePane,
  );

  const loadList = async () => {
    const projs: ProjectSummary[] = await ctx.bridge.listProjects();
    if (!projs.length) {
      listWrap.replaceChildren(el('span', { class: 'muted' }, 'No saved programs yet—create your first one above!'));
      return;
    }
    listWrap.replaceChildren(
      ...projs.map((p) => {
        const playable = p.playableCount ?? p.itemCount;
        const pending = p.pendingCount ?? Math.max(0, playable - p.readyCount);
        const pStatus = p.projectBuildStatus || (playable === 0 ? 'empty' : pending > 0 ? 'needs-build' : 'ready');
        const statusLabel = pStatus === 'ready'
          ? 'Project Ready ✓'
          : pStatus === 'empty'
            ? 'Empty'
            : pending > 0
              ? `Needs Build · ${pending} of ${playable} pending`
              : 'Needs Project Rebuild';
        const statusCls = pStatus === 'ready' ? 'ok' : pStatus === 'empty' ? '' : 'warn';
        const statusTip = p.projectBuildReason || (pStatus === 'ready'
          ? 'Every segment and whole-project file is built and up to date.'
          : 'You can leave this project unfinished and switch freely — open it anytime and click Build Project to finish.');
        return el('div', {
          class: 'card row-between',
          'data-my-program-card': p.title,
          style: `padding:12px 14px;${p.isCurrent ? 'border-color:var(--accent);background:var(--surface-2)' : ''}`,
        },
          el('div', { class: 'col', style: 'gap:3px;flex:1' },
            el('div', { class: 'row' },
              el('strong', { style: 'font-size:1.05em' }, p.title),
              p.isCurrent && el('span', { class: 'badge ok' }, 'Open Now'),
              el('span', {
                class: `badge ${statusCls}`,
                'data-proj-status-badge': pStatus,
                'data-tip': statusTip,
              }, statusLabel),
            ),
            el('span', { class: 'muted' }, [
              p.eventDate || 'No date',
              p.venue,
              `${p.itemCount} ${p.itemCount === 1 ? 'segment' : 'segments'}${playable > 0 ? ` (${p.readyCount}/${playable} built)` : ''}`,
            ].filter(Boolean).join(' · ')),
          ),
          el('div', { class: 'row' },
            !p.isCurrent && el('button', {
              type: 'button',
              class: 'btn sm primary',
              'data-tip': 'Switch freely to this saved concert program (any unfinished work in your current program stays safely saved with its Needs Build indicators).',
              onclick: async () => {
                if (ctx.loaded) await ctx.saveProjectNow();
                ctx.loaded = await ctx.bridge.openProject(p.dir);
                ctx.activeItemId = ctx.loaded.project.items[0]?.id || null;
                ctx.activeTab = 'program';
                close();
                ctx.toast(`Loaded "${p.title}"`, 'ok');
                ctx.render();
              },
            }, 'Open'),
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-tip': 'Open this concert’s folder on your computer to see its 01_, 02_, 03_ files and PDFs.',
              onclick: () => void ctx.bridge.openProjectFolderInOs(p.dir),
            }, 'Folder'),
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-tip': 'Make a full separate duplicate of this concert (helpful if you want to reuse a similar layout for next month).',
              onclick: async () => {
                if (ctx.loaded) await ctx.saveProjectNow();
                const dup = await ctx.bridge.duplicateProject(p.dir, `${p.title} (Copy)`, todayIsoDate());
                ctx.loaded = dup;
                close();
                ctx.toast(`Duplicated "${p.title}"!`, 'ok');
                ctx.render();
              },
            }, 'Copy'),
            el('button', {
              type: 'button',
              class: 'btn sm danger',
              'data-tip': 'Permanently delete this concert folder and all files inside it (asks for confirmation first).',
              onclick: async () => {
                if (!(await ctx.confirm('Delete This Program Folder?', `Permanently delete "${p.title}" and all files inside its folder?`, 'Delete Program', true))) return;
                await ctx.bridge.deleteProject(p.dir);
                const wasOpen = ctx.loaded?.dir === p.dir;
                if (wasOpen) {
                  const remaining = await ctx.bridge.listProjects();
                  if (remaining.length > 0) {
                    ctx.loaded = await ctx.bridge.openProject(remaining[0].dir);
                    ctx.activeItemId = ctx.loaded.project.items[0]?.id || null;
                  } else {
                    ctx.loaded = null;
                    ctx.activeItemId = null;
                  }
                }
                ctx.toast(`Deleted "${p.title}"`, 'info');
                await loadList();
                ctx.render();
              },
            }, 'Delete'),
          ),
        );
      }),
    );
  };
  void loadList();

  const close = showModal('My Music Programs', body, []);
}

// ------------------------------------------------------------------ 3. English-Only Voice Manager Drawer

export function showVoiceManagerModal(ctx: AppCtx): void {
  const body = el('div', { class: 'col' });
  const renderList = () => {
    body.replaceChildren(
      el('p', { class: 'muted', style: 'margin:0' },
        `All downloaded English voices are saved permanently on your hard disk (${(ctx.voicesTotalBytes / 1048576).toFixed(0)} MB used). Download any extra accent once and remove it anytime to free space.`,
      ),
    );
    const groups = new Map<string, typeof ctx.voices>();
    for (const v of ctx.voices) {
      const arr = groups.get(v.group) || [];
      arr.push(v);
      groups.set(v.group, arr);
    }
    for (const [groupName, vs] of groups) {
      body.append(el('strong', { style: 'font-family:var(--font-serif);color:var(--accent);margin-top:6px' }, groupName));
      for (const v of vs) {
        body.append(
          el('div', { class: 'card row-between', style: 'padding:10px 14px' },
            el('div', { class: 'col', style: 'gap:2px;flex:1' },
              el('strong', null, v.label),
              el('span', { class: 'muted' }, `${v.accentNote} · ${v.mb} MB`),
            ),
            el('div', { class: 'row' },
              v.installed
                ? el('span', { class: 'badge ok' }, 'Ready Offline ✓')
                : el('button', {
                    type: 'button',
                    class: 'btn sm primary',
                    'data-tip': 'Download this English voice once onto your computer so you can use it for spoken announcements even offline.',
                    onclick: async (e: Event) => {
                      const b = e.currentTarget as HTMLButtonElement;
                      const card = b.closest('.card');
                      b.disabled = true; b.textContent = 'Downloading…';
                      const progBox = renderInlineProgress({
                        jobId: `voice_${v.id}`, kind: 'voice', title: `Downloading ${v.label}…`, detail: `0 / ${v.mb} MB`, pct: 0, cancellable: true,
                      }, () => ctx.cancelActiveJob());
                      card?.after(progBox);
                      try {
                        await ctx.bridge.downloadVoice(v.id);
                        await ctx.refreshVoices();
                        ctx.toast(`${v.label} downloaded!`, 'ok');
                        renderList();
                        ctx.render();
                      } catch (err: any) {
                        progBox.remove();
                        ctx.toast(err?.message || 'Download failed.', 'err');
                        b.disabled = false; b.textContent = `Download (${v.mb} MB)`;
                      }
                    },
                  }, `Download (${v.mb} MB)`),
              v.installed && !v.starter && el('button', {
                type: 'button',
                class: 'btn sm danger',
                'data-tip': 'Remove this downloaded voice from your hard disk to free up storage space (you can download it again anytime).',
                onclick: async (e: Event) => {
                  const b = e.currentTarget as HTMLButtonElement;
                  b.disabled = true;
                  try {
                    await ctx.bridge.deleteVoice(v.id);
                    await ctx.refreshVoices();
                    ctx.toast(`Removed ${v.label} from disk.`, 'info');
                    renderList();
                    ctx.render();
                  } catch (err: any) {
                    b.disabled = false;
                    ctx.toast(err?.message || 'Could not remove voice.', 'err');
                  }
                },
              }, 'Delete'),
            ),
          ),
        );
      }
    }
  };
  renderList();
  showModal('English Voices & Accents (Saved Offline on Disk)', body, []);
}

// ------------------------------------------------------------------ 4. Senior-Friendly Multi-Copy Print Box

export function showPrintModal(ctx: AppCtx, kind: 'handout' | 'attendance' | 'cue-sheet' | 'quick-guide' | 'repertoire'): void {
  const loaded = ctx.loaded;
  if (!loaded && kind !== 'quick-guide' && kind !== 'repertoire') return;
  const project = loaded?.project;
  const attCounts = computeAttendanceCounts(project?.attendance?.guests || []);

  let copies = kind === 'handout' && attCounts.comingSeats > 0 ? attCounts.suggestedCopies : (kind === 'handout' ? 20 : 1);
  let selectedPrinter = '';
  let paperSize: PaperSize = project?.notes?.paperSize || ctx.settings.defaultPaperSize || 'A4';
  let layout: HandoutLayout = project?.notes?.layout || ctx.settings.defaultHandoutLayout || 'standard';
  let duplex: 'simplex' | 'longEdge' | 'shortEdge' = layout === 'booklet' ? 'shortEdge' : 'simplex';

  const printerSel = el('select', {
    class: 'select',
    style: 'flex:1;min-width:240px',
    'data-tip': 'Choose which printer attached to your computer should print these pages.',
    onchange: (e: Event) => { selectedPrinter = (e.target as HTMLSelectElement).value; },
  }, el('option', { value: '' }, 'Loading printers…')) as HTMLSelectElement;

  const copiesDisplay = el('strong', { style: 'font-size:1.6em;min-width:54px;text-align:center' }, String(copies));
  const printProgressSlot = el('div');
  const printBtn = el('button', {
    type: 'button',
    class: 'btn ok',
    style: 'font-size:1.05em',
    'data-tip': 'Send this exact number of copies straight to the chosen printer right now.',
    onclick: async () => {
      printBtn.disabled = true;
      printProgressSlot.replaceChildren(
        renderInlineProgress({ jobId: 'print_ui', kind: 'print', title: `Preparing ${copies} ${copies === 1 ? 'copy' : 'copies'}…`, detail: 'Rendering document…', pct: 25 }),
      );
      try {
        const res = await ctx.bridge.printDocument(loaded?.dir || '', project!, {
          kind, deviceName: selectedPrinter, copies, paperSize, layout, duplex, useSystemDialog: false,
        });
        if (res.printed) {
          ctx.toast(`Sent ${copies} ${copies === 1 ? 'copy' : 'copies'} to printer!`, 'ok');
          close();
        }
      } catch (e: any) { ctx.toast(e?.message || 'Printing failed.', 'err'); }
      finally { printBtn.disabled = false; printProgressSlot.replaceChildren(); }
    },
  }, `Print ${copies} ${copies === 1 ? 'Copy' : 'Copies'} Now`) as HTMLButtonElement;

  const setCopies = (n: number) => {
    copies = Math.max(1, Math.min(200, Math.round(n)));
    copiesDisplay.textContent = String(copies);
    printBtn.textContent = `Print ${copies} ${copies === 1 ? 'Copy' : 'Copies'} Now`;
  };

  void ctx.bridge.listPrinters().then((printers: PrinterOption[]) => {
    printerSel.replaceChildren();
    if (!printers.length) {
      printerSel.append(el('option', { value: '' }, 'System Default Printer'));
      return;
    }
    const def = printers.find((p) => p.isDefault) || printers[0];
    selectedPrinter = def.name;
    for (const p of printers) {
      printerSel.append(el('option', { value: p.name, selected: p.name === selectedPrinter }, `${p.displayName}${p.isDefault ? ' (Default)' : ''}`));
    }
  });

  const body = el('div', { class: 'col' },
    kind === 'handout' && attCounts.comingSeats > 0 && el('div', { class: 'whisper-banner' },
      `Headcount Tip: ${attCounts.comingSeats} guests confirmed Coming in Attendance — ${attCounts.suggestedCopies} copies pre-filled for extra walk-ins!`,
    ),
    el('div', { class: 'row' }, el('strong', null, 'Printer:'), printerSel),
    el('div', { class: 'card col', style: 'background:var(--surface-2);align-items:center' },
      el('strong', null, 'How many copies?'),
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'btn', style: 'min-width:52px;font-size:1.3em', 'data-tip': 'Decrease the number of printed copies by 1.', onclick: () => setCopies(copies - 1) }, '−'),
        copiesDisplay,
        el('button', { type: 'button', class: 'btn', style: 'min-width:52px;font-size:1.3em', 'data-tip': 'Increase the number of printed copies by 1.', onclick: () => setCopies(copies + 1) }, '+'),
      ),
      el('div', { class: 'row' },
        ...[1, 5, 10, 20, 30, 50].map((n) => el('button', { type: 'button', class: 'btn sm', 'data-tip': `Quickly set the copy count to ${n}.`, onclick: () => setCopies(n) }, `${n}`)),
      ),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row' }, 'Paper:',
        el('select', { class: 'select', 'data-tip': 'Choose A4 or US Letter paper size to match the paper in your printer tray.', onchange: (e: Event) => { paperSize = (e.target as HTMLSelectElement).value as PaperSize; } },
          el('option', { value: 'A4', selected: paperSize === 'A4' }, 'A4'),
          el('option', { value: 'Letter', selected: paperSize === 'Letter' }, 'US Letter'),
        ),
      ),
      kind === 'handout' && el('label', { class: 'row' }, 'Layout:',
        el('select', {
          class: 'select',
          'data-tip': 'Choose Standard Full-Page, Large-Print (14pt easy reading), or Folded 2-up Concert Booklet.',
          onchange: (e: Event) => {
            layout = (e.target as HTMLSelectElement).value as HandoutLayout;
            if (layout === 'booklet') duplex = 'shortEdge';
          },
        },
          el('option', { value: 'standard', selected: layout === 'standard' }, 'Standard Full-Page'),
          el('option', { value: 'large-print', selected: layout === 'large-print' }, 'Large-Print (14pt)'),
          el('option', { value: 'booklet', selected: layout === 'booklet' }, 'Folded Booklet (2-up Brochure)'),
        ),
      ),
      el('label', { class: 'row' }, 'Double-Sided:',
        el('select', { class: 'select', 'data-tip': 'Choose single-sided or double-sided printing (Short Edge is best for folded booklets).', onchange: (e: Event) => { duplex = (e.target as HTMLSelectElement).value as any; } },
          el('option', { value: 'simplex', selected: duplex === 'simplex' }, 'Single-Sided'),
          el('option', { value: 'longEdge', selected: (duplex as string) === 'longEdge' }, 'Double-Sided (Long Edge)'),
          el('option', { value: 'shortEdge', selected: duplex === 'shortEdge' }, 'Double-Sided (Short Edge · Booklet)'),
        ),
      ),
    ),
    printProgressSlot,
  );

  const sysBtn = el('button', {
    type: 'button',
    class: 'btn',
    'data-tip': 'Open your computer’s standard Windows/Linux print popup if you prefer extra printer settings.',
    onclick: async () => {
      await ctx.bridge.printDocument(loaded?.dir || '', project!, { kind, copies, paperSize, layout, duplex, useSystemDialog: true });
      close();
    },
  }, 'Open System Print Dialog…');

  const labelMap = {
    handout: 'Print Audience Program Notes',
    attendance: 'Print Attendance Sign-In Sheet',
    'cue-sheet': 'Print 16pt Presenter Cue Sheet',
    'quick-guide': 'Print 1-Page Quick Guide',
    repertoire: 'Print My Repertoire & Past Concerts Archive',
  };
  const close = showModal(labelMap[kind], body, [sysBtn, printBtn]);
}

// ------------------------------------------------------------------ 5. Send Program to USB Disk / Self-Contained Folder Dialog

export function showUsbExportModal(ctx: AppCtx, mode: 'usb' | 'folder' = 'usb'): void {
  const loaded = ctx.loaded;
  if (!loaded) return;
  const project = loaded.project;
  const isFolderMode = mode === 'folder';
  let targetDir = '';
  let useDatedFolder = true;
  let wipeTargetFirst = false;
  let usbSummary: UsbTargetSummary | null = null;
  let includeM3u = ctx.settings.defaultUsbIncludeM3u;
  let includeOrderTxt = ctx.settings.defaultUsbIncludeOrderTxt;
  let includeHandoutPdf = ctx.settings.defaultUsbIncludeHandoutPdf;
  let includeCuePdf = ctx.settings.defaultUsbIncludeCuePdf;
  let includeAttendancePdf = false;
  let includeConcertPackage = true;
  const hiddenSources = getBuildingBlockSourceIds(project.items);
  const videoSideItems = project.items.filter(
    (it) =>
      !hiddenSources.has(it.id)
      && it.kind === 'mp4'
      && supportsOnScreenDisplayCards(it)
      && (it.displayCards || []).some((c) => c && (c.headline?.trim() || c.bodyHtml?.trim() || c.imageFile)),
  );
  let bakeVideoSideCards = videoSideItems.some((x) => Boolean(x.showVideoSideCard));

  const datePrefix = project.eventDate || todayIsoDate();
  const defaultSubfolder = `${datePrefix} - ${project.title}`;
  const pathIn = el('input', {
    class: 'input',
    style: 'flex:1',
    placeholder: isFolderMode
      ? 'Click "Choose Parent Folder…" to pick where the new folder will be created'
      : 'Pick a USB drive below or click Choose USB / Folder…',
    readonly: true,
  }) as HTMLInputElement;
  const subIn = el('input', {
    class: 'input',
    style: 'flex:1',
    value: defaultSubfolder,
    'aria-label': isFolderMode ? 'New self-contained folder name' : 'Dated folder name on USB',
  }) as HTMLInputElement;
  const drivesWrap = isFolderMode
    ? null
    : el('div', { class: 'row' }, el('span', { class: 'muted' }, 'Checking for plugged-in USB drives…'));

  const contentsSlot = el('div', { style: 'font-size:0.92em' });
  const datedFolderInputRow = el('div', { class: 'row', style: 'padding-left:24px' },
    el('strong', null, 'Dated Folder Name:'),
    subIn,
  );
  const previewSlot = el('div', {
    class: 'muted',
    style: 'font-size:0.92em;padding:8px 12px;border-radius:8px;background:var(--surface-2);border:1px solid var(--border)',
  });

  const wipeYesRadio = el('input', {
    type: 'radio',
    name: 'pb-usb-wipe',
    value: 'yes',
    checked: false,
  }) as HTMLInputElement;
  const wipeNoRadio = el('input', {
    type: 'radio',
    name: 'pb-usb-wipe',
    value: 'no',
    checked: true,
  }) as HTMLInputElement;
  const wipeWarnSlot = el('div', { style: 'font-size:0.88em;padding-left:24px' });

  const updateUsbUi = () => {
    if (isFolderMode) return;
    datedFolderInputRow.style.display = useDatedFolder ? '' : 'none';
    const wipeAllowed = usbSummary ? usbSummary.canWipe : true;
    wipeYesRadio.disabled = !wipeAllowed;
    if (!wipeAllowed && wipeTargetFirst) {
      wipeTargetFirst = false;
      wipeNoRadio.checked = true;
      wipeYesRadio.checked = false;
    }

    if (usbSummary && !usbSummary.canWipe) {
      wipeWarnSlot.replaceChildren(
        el('span', { style: 'color:var(--warn);font-weight:700' }, usbSummary.wipeBlockedReason || 'Erasing this location is blocked for safety.'),
      );
    } else if (wipeTargetFirst) {
      wipeWarnSlot.replaceChildren(
        el('span', { style: 'color:var(--err);font-weight:700' }, 'All existing visible files and folders on the selected USB drive will be permanently deleted before copying (you will be asked to confirm).'),
      );
    } else {
      wipeWarnSlot.replaceChildren();
    }

    if (!targetDir) {
      previewSlot.textContent = 'Choose a USB drive above to see the exact destination.';
      return;
    }
    const sep = targetDir.includes('\\') ? '\\' : '/';
    const cleanRoot = targetDir.replace(/[\\/]+$/, '');
    const destLabel = useDatedFolder
      ? `${cleanRoot}${sep}${subIn.value.trim() || defaultSubfolder}`
      : `${cleanRoot}${sep} (directly in USB root — 01_…, 02_…)`;
    previewSlot.replaceChildren(
      el('div', null, el('strong', null, 'Destination: '), destLabel),
      el('div', { style: wipeTargetFirst ? 'color:var(--err);font-weight:700;margin-top:3px' : 'margin-top:3px' },
        wipeTargetFirst
          ? 'Action: Erase all existing files on this USB drive first, then copy this concert.'
          : 'Action: Keep existing files on this USB drive and copy this concert.',
      ),
    );
  };

  const selectTargetDir = async (dirPath: string) => {
    targetDir = dirPath;
    pathIn.value = dirPath;
    if (!isFolderMode && dirPath) {
      contentsSlot.replaceChildren(el('span', { class: 'muted' }, 'Checking existing files on this USB drive…'));
      try {
        usbSummary = await ctx.bridge.inspectUsbTarget(dirPath, loaded.dir);
        const total = usbSummary.fileCount + usbSummary.folderCount;
        if (total === 0) {
          contentsSlot.replaceChildren(el('span', { class: 'badge ok' }, 'This USB drive is currently empty ✓'));
        } else {
          const parts = [
            usbSummary.fileCount > 0 ? `${usbSummary.fileCount} file${usbSummary.fileCount === 1 ? '' : 's'}` : '',
            usbSummary.folderCount > 0 ? `${usbSummary.folderCount} folder${usbSummary.folderCount === 1 ? '' : 's'}` : '',
          ].filter(Boolean).join(' and ');
          const sample = usbSummary.sampleNames.length ? ` (${usbSummary.sampleNames.join(', ')})` : '';
          contentsSlot.replaceChildren(
            el('span', { class: 'muted' }, el('strong', null, 'Currently on this USB drive: '), `${parts}${sample}`),
          );
        }
      } catch {
        usbSummary = null;
        contentsSlot.replaceChildren();
      }
      updateUsbUi();
    }
  };

  subIn.oninput = () => updateUsbUi();
  wipeNoRadio.onchange = () => { if (wipeNoRadio.checked) { wipeTargetFirst = false; updateUsbUi(); } };
  wipeYesRadio.onchange = () => { if (wipeYesRadio.checked) { wipeTargetFirst = true; updateUsbUi(); } };

  if (!isFolderMode && drivesWrap) {
    void ctx.bridge.listRemovableDrives().then((drives: RemovableDrive[]) => {
      if (!drives.length) {
        drivesWrap.replaceChildren(el('span', { class: 'muted' }, 'No removable USB drive detected automatically—click "Choose USB / Folder…" below.'));
        return;
      }
      drivesWrap.replaceChildren(
        ...drives.map((d) =>
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-tip': `Select this plugged-in USB drive (${d.path}) as the destination for your concert files.`,
            onclick: () => void selectTargetDir(d.path),
          }, d.label),
        ),
      );
      void selectTargetDir(drives[0].path);
    });
  }

  const usbFolderChoiceCard = !isFolderMode
    ? el('div', { class: 'col', 'data-usb-folder-choice': '1', style: 'gap:8px;background:var(--surface-2);padding:12px 14px;border-radius:10px;border:1px solid var(--border)' },
        el('strong', null, '1. Copy files into a dated folder on the USB drive?'),
        el('label', { class: 'row', style: 'cursor:pointer;font-weight:700', 'data-tip': 'Keeps this concert neatly inside its own dated folder on the USB drive (recommended if you keep multiple concerts on one stick).' },
          el('input', {
            type: 'radio',
            name: 'pb-usb-dated',
            value: 'yes',
            checked: true,
            onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) { useDatedFolder = true; updateUsbUi(); } },
          }),
          'Yes — Copy into a dated folder on the USB (Recommended)',
        ),
        datedFolderInputRow,
        el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Places 01_, 02_, 03_ directly at the top level of the USB drive with no extra folder (helpful for simple TVs or car/hall USB players).' },
          el('input', {
            type: 'radio',
            name: 'pb-usb-dated',
            value: 'no',
            checked: false,
            onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) { useDatedFolder = false; updateUsbUi(); } },
          }),
          'No — Copy files directly to the root of the USB drive (no folder)',
        ),
      )
    : null;

  const usbWipeChoiceCard = !isFolderMode
    ? el('div', { class: 'col', 'data-usb-wipe-choice': '1', style: 'gap:8px;background:var(--surface-2);padding:12px 14px;border-radius:10px;border:1px solid var(--border)' },
        el('strong', null, '2. Delete all existing files on the USB drive first?'),
        el('label', { class: 'row', style: 'cursor:pointer;font-weight:700', 'data-tip': 'Safe default: leaves all existing files on your USB drive untouched and simply adds this concert.' },
          wipeNoRadio,
          'No — Keep existing files on the USB drive (Safe default)',
        ),
        el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Clears old files off the USB stick before copying this concert so only tonight’s tracks are on the drive (asks for confirmation first!).' },
          wipeYesRadio,
          'Yes — Delete all existing files on the USB drive first',
        ),
        wipeWarnSlot,
      )
    : null;

  const body = el('div', { class: 'col' },
    el('div', { class: 'row-between', style: 'align-items:flex-start;gap:10px' },
      el('p', { class: 'muted', style: 'margin:0;flex:1' },
        isFolderMode
          ? 'Creates a clean, self-contained new folder with all numbered files (01_…, 02_…, 03_…) ready to copy, share, or play on any computer—plus optionally your Program Notes and Attendance Sheet!'
          : 'Copies all ready numbered files (01_…, 02_…, 03_…) cleanly in order so ANY standard laptop running VLC or Windows Media Player can play the entire show—including MP3 slideshow videos & MP4 side cards!',
      ),
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-howto-lesson': '08_usb_transfer_sync_updates',
        'data-tip': 'Watch Lesson 8 (~1 min): Copying your finished program to a USB drive, transferring between computers, Cloud Sync & automatic updates.',
        onclick: () => ctx.openQuickGuideModal('08_usb_transfer_sync_updates'),
      }, '▶ Watch USB Guide'),
    ),
    drivesWrap,
    el('div', { class: 'row' },
      pathIn,
      el('button', {
        type: 'button',
        class: 'btn primary',
        'data-tip': isFolderMode
          ? 'Browse your computer to choose where the new self-contained concert folder should be created.'
          : 'Browse to pick your plugged-in USB drive or any destination folder.',
        onclick: async () => {
          const picked = await ctx.bridge.chooseExportFolder();
          if (picked) await selectTargetDir(picked);
        },
      }, isFolderMode ? 'Choose Parent Folder…' : 'Choose USB / Folder…'),
    ),
    !isFolderMode && contentsSlot,
    isFolderMode && el('div', { class: 'row' },
      el('strong', null, 'New Self-Contained Folder Name:'),
      subIn,
    ),
    usbFolderChoiceCard,
    usbWipeChoiceCard,
    !isFolderMode && previewSlot,
    el('div', { class: 'col', style: 'gap:8px;background:var(--surface-2);padding:12px 14px;border-radius:10px' },
      el('strong', null, 'Optional Extra Documents & Concert Mode Package:'),
      videoSideItems.length > 0 && el(
        'label',
        {
          class: 'row',
          style: 'cursor:pointer;font-weight:700;padding:8px 10px;border-radius:8px;background:var(--surface);border:1.5px solid var(--border-strong)',
          'data-tip': 'When checked, each video segment with right-hand side cards is exported with those cards spread evenly on the right (70/30) so VLC and smart TVs display them too. Uncheck for faster pure full-screen video export.',
        },
        el('input', {
          type: 'checkbox',
          'data-usb-bake-sidecards': '1',
          checked: bakeVideoSideCards,
          onchange: (e: Event) => { bakeVideoSideCards = (e.target as HTMLInputElement).checked; },
        }),
        `Bake evenly-spread right-hand video side cards into exported .mp4 files (${videoSideItems.length} video${videoSideItems.length === 1 ? '' : 's'} — uncheck for faster full-screen video)`,
      ),
      el('label', { class: 'row', style: 'cursor:pointer;font-weight:700', 'data-tip': 'Includes hidden Concert Mode data so another laptop running Program Builder can import your Speaking Notes, Concert Auto-Pauses, and Display Cards — regular USB players ignore it cleanly.' }, el('input', { type: 'checkbox', checked: includeConcertPackage, onchange: (e: Event) => { includeConcertPackage = (e.target as HTMLInputElement).checked; } }), 'Include Concert Mode Package (lets another Concert Laptop import with Speaking Notes, Concert Auto-Pauses & Display Cards — still works in VLC!)'),
      el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Also saves printable Program_Notes.pdf and Word Program_Notes.docx right beside your audio/video files.' }, el('input', { type: 'checkbox', checked: includeHandoutPdf, onchange: (e: Event) => { includeHandoutPdf = (e.target as HTMLInputElement).checked; } }), 'Include Program Notes (Program_Notes.pdf & Program_Notes.docx)'),
      el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Also saves your printable Attendance_Sheet.pdf right beside the concert files.' }, el('input', { type: 'checkbox', checked: includeAttendancePdf, onchange: (e: Event) => { includeAttendancePdf = (e.target as HTMLInputElement).checked; } }), 'Include Attendance Sheet (Attendance_Sheet.pdf)'),
      el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Also saves your large-print 16pt Presenter_Cue_Sheet.pdf with all your private speaking notes.' }, el('input', { type: 'checkbox', checked: includeCuePdf, onchange: (e: Event) => { includeCuePdf = (e.target as HTMLInputElement).checked; } }), 'Include 16pt Presenter Cue Sheet (Presenter_Cue_Sheet.pdf)'),
      el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Adds a Program_Playlist.m3u file so VLC Media Player can double-click and play the whole show in order.' }, el('input', { type: 'checkbox', checked: includeM3u, onchange: (e: Event) => { includeM3u = (e.target as HTMLInputElement).checked; } }), 'Include VLC Playlist (Program_Playlist.m3u)'),
      el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Adds a simple plain-text Program_Order.txt listing every numbered track.' }, el('input', { type: 'checkbox', checked: includeOrderTxt, onchange: (e: Event) => { includeOrderTxt = (e.target as HTMLInputElement).checked; } }), 'Include Printable Running Order (Program_Order.txt)'),
    ),
  );
  updateUsbUi();

  const usbProgSlot = el('div');
  body.append(usbProgSlot);

  const copyBtn = el('button', {
    type: 'button',
    class: 'btn ok',
    'data-tip': isFolderMode
      ? 'Start copying all numbered concert files and selected documents into the new self-contained folder.'
      : 'Start copying all numbered concert files (01_, 02_, 03_…) and selected options to your USB drive now.',
    onclick: async () => {
      if (!targetDir) {
        ctx.toast(isFolderMode ? 'Please click "Choose Parent Folder…" first.' : 'Please choose a USB stick or destination folder first.', 'err');
        return;
      }

      if (!isFolderMode && wipeTargetFirst) {
        const fresh = await ctx.bridge.inspectUsbTarget(targetDir, loaded.dir);
        usbSummary = fresh;
        updateUsbUi();
        if (!fresh.canWipe) {
          ctx.toast(fresh.wipeBlockedReason || 'For safety, erasing this location is blocked.', 'err');
          return;
        }
        const total = fresh.fileCount + fresh.folderCount;
        if (total > 0) {
          const summaryParts = [
            fresh.fileCount > 0 ? `${fresh.fileCount} file${fresh.fileCount === 1 ? '' : 's'}` : '',
            fresh.folderCount > 0 ? `${fresh.folderCount} folder${fresh.folderCount === 1 ? '' : 's'}` : '',
          ].filter(Boolean).join(' and ');
          const sampleLine = fresh.sampleNames.length ? `\n\nIncluding: ${fresh.sampleNames.join(', ')}` : '';
          const confirmed = await ctx.confirm(
            'Erase All Existing Files on USB Drive First?',
            `This will permanently delete ${summaryParts} from:\n${targetDir}${sampleLine}\n\nThis cannot be undone. Erase the USB drive and copy "${project.title}"?`,
            'Yes, Erase USB & Copy Program',
            true,
          );
          if (!confirmed) return;
        }
      }

      copyBtn.disabled = true;
      usbProgSlot.replaceChildren(
        renderInlineProgress({
          jobId: 'usb_ui',
          kind: 'usb',
          title: isFolderMode
            ? 'Creating self-contained folder…'
            : (wipeTargetFirst ? 'Clearing USB drive & copying program…' : 'Copying program to USB…'),
          detail: targetDir,
          pct: 0,
          cancellable: true,
        }, () => ctx.cancelActiveJob()),
      );
      try {
        const chosenSubfolder = isFolderMode
          ? (subIn.value.trim() || defaultSubfolder)
          : (useDatedFolder ? (subIn.value.trim() || defaultSubfolder) : '');
        const res = await ctx.bridge.exportToUsb(loaded.dir, project, {
          targetDir,
          subfolderName: chosenSubfolder,
          wipeTargetFirst: !isFolderMode && wipeTargetFirst,
          includeM3u,
          includeOrderTxt,
          includeHandoutPdf,
          includeCuePdf,
          includeAttendancePdf,
          includeConcertPackage,
          bakeVideoSideCards: videoSideItems.length > 0 ? bakeVideoSideCards : false,
        });
        const prefix = (!isFolderMode && wipeTargetFirst) ? 'Cleared USB drive & copied' : 'Exported';
        ctx.loaded = await ctx.bridge.openProject(loaded.dir);
        ctx.toast(`${prefix} ${res.exportedFiles} numbered file${res.exportedFiles === 1 ? '' : 's'} to "${res.destDir}"!`, 'ok');
        ctx.triggerAutoGDriveBackup(isFolderMode ? 'folder-delivery' : 'usb-delivery');
        close();
        ctx.render();
      } catch (e: any) { ctx.toast(e?.message || 'Export failed.', 'err'); }
      finally { copyBtn.disabled = false; usbProgSlot.replaceChildren(); }
    },
  }, isFolderMode ? 'Export to Self-Contained Folder Now' : 'Copy Program to USB Now') as HTMLButtonElement;

  const close = showModal(isFolderMode ? 'Export to Self-Contained New Folder' : 'Send Program to USB Disk', body, [copyBtn]);
}

/**
 * Explicit delivery prompt shown before `Export Whole Show as One Long Movie (.mp4)` whenever 1+ video
 * segments have right-hand side-card slideshows — lets the user choose whether to bake them evenly (70/30)
 * into the standalone .mp4 or export pure full-screen videos faster!
 */
export function showBakeSideCardsMovieModal(videoSideItems: ProgramItem[]): Promise<'bake' | 'fullscreen' | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (choice: 'bake' | 'fullscreen' | null) => {
      if (settled) return;
      settled = true;
      close();
      resolve(choice);
    };

    const listEl = el(
      'ul',
      { style: 'margin:0;padding-left:20px;display:flex;flex-direction:column;gap:4px' },
      ...videoSideItems.map((it) => {
        const cnt = (it.displayCards || []).filter((c) => c && (c.headline?.trim() || c.bodyHtml?.trim() || c.imageFile)).length;
        return el('li', null, el('strong', null, it.title), ` — ${cnt} right-hand side card${cnt === 1 ? '' : 's'} (spread evenly)`);
      }),
    );

    const body = el(
      'div',
      { class: 'col', 'data-bake-sidecards-modal': '1', style: 'gap:12px' },
      el(
        'p',
        { style: 'margin:0;font-weight:600' },
        `${videoSideItems.length} video segment${videoSideItems.length === 1 ? ' has' : 's have'} right-hand side-card slideshows:`,
      ),
      listEl,
      el(
        'p',
        { class: 'muted', style: 'margin:0' },
        'Would you like to bake these evenly-spread right-hand side cards into the standalone .mp4 movie (for VLC or smart TVs), or export full-screen videos only?',
      ),
    );

    const cancelBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn',
        'data-tip': 'Cancel exporting the whole-show movie.',
        onclick: () => finish(null),
      },
      'Cancel',
    );
    const fullScreenBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn',
        'data-movie-choice-fullscreen': '1',
        'data-tip': 'Export pure full-screen 16:9 videos without right-hand side cards (faster build; Concert Mode still shows your live sliding cards!).',
        onclick: () => finish('fullscreen'),
      },
      'Full-Screen Videos Only (Faster)',
    );
    const bakeBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn ok',
        'data-movie-choice-bake': '1',
        'data-tip': 'Composite each video (70% left) beside its evenly-spread right-hand side-card slideshow (30% right) with smooth crossfades right inside the standalone .mp4 movie.',
        onclick: () => finish('bake'),
      },
      'Bake Evenly-Spread Video Side Cards',
    );

    const close = showModal('Include Video Right-Hand Side Cards in Movie?', body, [cancelBtn, fullScreenBtn, bakeBtn], () => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    });
  });
}

// ------------------------------------------------------------------ 5B. Concert Laptop Handoff Modal (Receive from USB/Folder or Sync from Drive & Verify Offline)

export function showConcertHandoffModal(ctx: AppCtx): void {
  const usbListSlot = el('div', { class: 'col', style: 'gap:8px' },
    el('span', { class: 'muted' }, 'Checking plugged-in USB drives for ready concert shows…'),
  );
  const progressSlot = el('div');
  const readyBannerSlot = el('div');

  const showOfflineReadyBanner = async (dir: string, title: string, extraHint: string) => {
    const loaded = ctx.loaded;
    if (!loaded) return;
    const report = await ctx.bridge.runPreShowCheck(dir, loaded.project);
    readyBannerSlot.replaceChildren(
      el('div', {
        class: 'card col',
        style: `background:${report.ok ? 'var(--ok-bg)' : 'var(--warn-bg)'};border-color:${report.ok ? 'var(--ok)' : 'var(--warn)'};padding:14px 16px`,
      },
        el('strong', { style: `font-size:1.08em;color:${report.ok ? 'var(--ok)' : 'var(--warn)'}` },
          report.ok
            ? `✓ "${title}" is 100% Ready Offline on This Laptop!`
            : `"${title}" Imported (${report.readyCount}/${report.totalPlayable} segments ready)`,
        ),
        el('p', { style: 'margin:0' },
          `${report.readyCount} of ${report.totalPlayable} playable files verified on local hard disk (${fmtHumanDuration(report.totalDurationSec)} total). ${extraHint}`,
        ),
        el('div', { class: 'row' },
          el('button', {
            type: 'button', class: 'btn primary', 'data-tip': 'Open full-screen Concert Mode right now with this imported show.', onclick: () => { close(); ctx.openConcertMode(0); },
          }, '▶ Launch Concert Mode Now'),
          el('button', {
            type: 'button', class: 'btn', 'data-tip': 'Open Rehearsal Mode first so you can test sound, slides, and transitions before the audience arrives.', onclick: () => { close(); ctx.openRehearsal(0); },
          }, 'Rehearse Show First'),
          el('button', {
            type: 'button', class: 'btn sm', 'data-tip': 'Close this box and view or make quick edits to the imported program.', onclick: () => close(),
          }, 'Open in Editor'),
        ),
      ),
    );
  };

  const runShowImport = async (info: HandoffShowInfo, mode: 'update' | 'copy') => {
    progressSlot.replaceChildren(
      renderInlineProgress({
        jobId: 'handoff_import',
        kind: 'usb',
        title: mode === 'update' ? `Updating "${info.title}" on this laptop…` : `Importing "${info.title}" onto this laptop…`,
        detail: info.isZipArchive ? 'Unpacking single Concert Package (.zip) onto local hard disk…' : 'Copying all numbered concert files to local hard disk…',
        pct: 10,
        cancellable: true,
      }, () => ctx.cancelActiveJob()),
    );
    try {
      const res = info.isZipArchive
        ? await ctx.bridge.importReadyShowFromZip(info.sourceDir, mode)
        : await ctx.bridge.importReadyShowFromFolder(info.sourceDir, mode);
      ctx.loaded = res.state;
      ctx.activeItemId = res.state.project.items[0]?.id || null;
      ctx.activeTab = 'program';
      ctx.render();
      ctx.toast(
        res.updatedExisting
          ? `Updated "${res.state.project.title}" (${res.copiedMediaFiles} files saved locally)!`
          : `Imported "${res.state.project.title}" (${res.copiedMediaFiles} files saved locally)!`,
        'ok',
      );
      await showOfflineReadyBanner(
        res.state.dir,
        res.state.project.title,
        'Everything (including Notes, Cards & raw audio/video for editing) is copied locally—you may safely unplug USB and run Concert Mode with zero Wi-Fi!',
      );
    } catch (e: any) {
      ctx.toast(e?.message || 'Could not import show.', 'err');
    } finally {
      progressSlot.replaceChildren();
    }
  };

  const renderShowCard = (info: HandoffShowInfo) => {
    const badges = [
      `${info.mediaFileCount} numbered file${info.mediaFileCount === 1 ? '' : 's'}`,
      info.isZipArchive
        ? (info.hasFullConcertPackage ? 'Single-File Concert Package (.zip) ✓' : 'Numbered Media (.zip)')
        : (info.hasFullConcertPackage ? 'Full Concert Mode Package ✓' : 'Numbered Media Only'),
      info.hasProgramNotes ? 'Program Notes' : '',
      info.hasAttendance ? 'Attendance' : '',
    ].filter(Boolean).join(' · ');

    return el('div', { class: 'card row-between', style: 'padding:12px 14px;background:var(--surface)' },
      el('div', { class: 'col', style: 'gap:3px;flex:1' },
        el('strong', { style: 'font-size:1.05em' }, info.title),
        el('span', { class: 'muted' }, [info.eventDate, info.venue, badges].filter(Boolean).join(' · ')),
        info.existingLocalDir && el('span', { class: 'muted', style: 'color:var(--ok);font-weight:700' },
          `Already on this laptop as "${info.existingLocalTitle}" — update cleanly or keep a separate copy.`,
        ),
      ),
      el('div', { class: 'row' },
        info.existingLocalDir
          ? el('button', { type: 'button', class: 'btn sm ok', 'data-tip': 'Update the existing copy on this laptop with the newest files from USB or .zip.', onclick: () => void runShowImport(info, 'update') }, 'Update Existing Show')
          : el('button', { type: 'button', class: 'btn sm ok', 'data-tip': 'Copy this entire show onto this laptop’s hard disk so you can unplug USB and present offline.', onclick: () => void runShowImport(info, 'copy') }, 'Import onto This Laptop'),
        info.existingLocalDir && el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Keep the old version untouched and save this imported show as a brand-new separate copy.', onclick: () => void runShowImport(info, 'copy') }, 'Import as New Copy'),
      ),
    );
  };

  const refreshUsbScan = async () => {
    usbListSlot.replaceChildren(el('span', { class: 'muted' }, 'Scanning plugged-in USB drives…'));
    try {
      const shows = await ctx.bridge.scanUsbForHandoffShows();
      if (!shows.length) {
        usbListSlot.replaceChildren(
          el('span', { class: 'muted' }, 'No ready shows detected on a plugged-in USB stick yet. Plug in your USB stick and click "Refresh USB", or click "Choose Exported USB / Show Folder…" below.'),
        );
        return;
      }
      usbListSlot.replaceChildren(...shows.map(renderShowCard));
    } catch {
      usbListSlot.replaceChildren(el('span', { class: 'muted' }, 'Click "Choose Exported USB / Show Folder…" below to select your exported concert folder.'));
    }
  };
  void refreshUsbScan();

  // Card 1: 100% Offline USB / Folder / Single-File .zip Import (works with ANY Google account or zero internet)
  const usbCard = el('section', { class: 'card col', style: 'background:var(--surface-2);padding:14px 16px' },
    el('div', { class: 'row-between' },
      el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, 'Option 1: Import Ready Show from USB Stick, Exported Folder, or Single .zip File (100% Offline)'),
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Scan plugged-in USB drives again if you just inserted a USB stick.', onclick: () => void refreshUsbScan() }, '↻ Refresh USB'),
    ),
    el('p', { class: 'muted', style: 'margin:0' },
      'Works on any laptop even with a different Google account or no internet. Copies the complete show (audio, video, Display Cards, Notes, Attendance & Lobby Music) onto this laptop’s hard disk so you can unplug USB and run offline.',
    ),
    usbListSlot,
    el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'btn ok',
        'data-tip': 'Pick a single .zip Concert Package sent via WhatsApp, email, or USB — unpacks everything ready to play and edit offline.',
        onclick: async () => {
          const pickedZip = await ctx.bridge.pickConcertZipFile();
          if (!pickedZip) return;
          const info = await ctx.bridge.inspectConcertZip(pickedZip);
          if (!info) {
            ctx.toast('No Program Builder concert files (01_… / Concert Package) found inside that .zip file.', 'err');
            return;
          }
          usbListSlot.replaceChildren(renderShowCard(info));
          if (!info.existingLocalDir) {
            await runShowImport(info, 'copy');
          } else {
            ctx.toast(`Found "${info.title}" — choose Update Existing Show or Import as New Copy above.`, 'info');
          }
        },
      }, 'Import One-File Concert Package (.zip)…'),
      el('button', {
        type: 'button',
        class: 'btn primary',
        'data-tip': 'Browse for an exported concert folder on a USB drive or your computer to copy it onto this laptop.',
        onclick: async () => {
          const picked = await ctx.bridge.chooseExportFolder();
          if (!picked) return;
          const info = await ctx.bridge.inspectHandoffFolder(picked);
          if (!info) {
            ctx.toast('No exported concert files (01_… / Concert Package) found in that folder.', 'err');
            return;
          }
          usbListSlot.replaceChildren(renderShowCard(info));
          if (!info.existingLocalDir) {
            await runShowImport(info, 'copy');
          } else {
            ctx.toast(`Found "${info.title}" — choose Update Existing Show or Import as New Copy above.`, 'info');
          }
        },
      }, 'Choose Exported USB / Show Folder…'),
    ),
  );

  // Card 2: Google Drive Sync & Offline Hall Readiness Check (zero USB when signed into same Gmail)
  const driveStatusSlot = el('div', { class: 'col', style: 'gap:8px' },
    el('span', { class: 'muted' }, 'Checking Google Drive sync status…'),
  );
  void ctx.bridge.getGDriveStatus().then((st) => {
    if (st.signedIn) {
      driveStatusSlot.replaceChildren(
        el('span', { class: 'muted' }, `Connected as ${st.accountEmail || 'Google Drive'}${st.lastSyncedAt ? ` · Last synced ${new Date(st.lastSyncedAt).toLocaleString()}` : ''}`),
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn ok',
            'data-tip': 'Download the latest version of your concerts from Google Drive onto this laptop’s hard disk and verify every file plays offline.',
            onclick: async () => {
              progressSlot.replaceChildren(
                renderInlineProgress({
                  jobId: 'handoff_drive',
                  kind: 'gdrive',
                  title: 'Syncing latest programs from Google Drive…',
                  detail: 'Pulling ready files onto this laptop for offline Concert Mode…',
                  pct: -1,
                  cancellable: true,
                }, () => ctx.cancelActiveJob()),
              );
              try {
                const res = await ctx.bridge.syncGDriveNow('concert-hall-prep');
                void ctx.refreshGDriveHeaderState();
                const all = await ctx.bridge.listProjects();
                const newest = res.newProjectsPulled.length
                  ? all.find((p) => res.newProjectsPulled.includes(p.folderName)) || all[0]
                  : (all.find((p) => p.dir === ctx.loaded?.dir) || all[0]);
                if (newest) {
                  ctx.loaded = await ctx.bridge.openProject(newest.dir);
                  ctx.activeItemId = ctx.loaded.project.items[0]?.id || null;
                  ctx.render();
                  await showOfflineReadyBanner(
                    ctx.loaded.dir,
                    ctx.loaded.project.title,
                    'Synced from Google Drive onto local disk—works 100% offline even with Wi-Fi turned off at the hall!',
                  );
                }
              } catch (e: any) {
                ctx.toast(e?.message || 'Google Drive sync could not complete.', 'err');
              } finally {
                progressSlot.replaceChildren();
              }
            },
          }, 'Sync Latest Show from Drive & Verify Offline'),
          ctx.loaded && el('button', {
            type: 'button',
            class: 'btn',
            'data-tip': 'Verify that every audio and video track of the currently open show is saved on this laptop and ready to play without internet.',
            onclick: () => void showOfflineReadyBanner(
              ctx.loaded!.dir,
              ctx.loaded!.project.title,
              'Verified locally—safe to take this laptop offline to the concert hall!',
            ),
          }, 'Verify Current Show Offline'),
        ),
      );
    } else {
      driveStatusSlot.replaceChildren(
        el('p', { class: 'muted', style: 'margin:0' },
          'If both laptops sign into the same Google account in Settings, your programs sync automatically over Wi-Fi. Otherwise, simply use Option 1 above with a USB stick or folder—no sign-in required!',
        ),
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Jump to Settings so you can optionally connect your Google account for automatic two-way cloud sync.',
            onclick: () => { close(); ctx.activeTab = 'settings'; ctx.render(); },
          }, 'Open Settings to Sign in with Google'),
          ctx.loaded && el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Check that every audio and video track in the open show is stored locally and ready for offline Concert Mode.',
            onclick: () => void showOfflineReadyBanner(
              ctx.loaded!.dir,
              ctx.loaded!.project.title,
              'Verified locally—safe to take this laptop offline to the concert hall!',
            ),
          }, 'Verify Current Show Offline'),
        ),
      );
    }
  });

  const driveCard = el('section', { class: 'card col', style: 'background:var(--surface-2);padding:14px 16px' },
    el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, 'Option 2: Google Drive Sync & Offline Hall Check (Zero USB — Same Google Account)'),
    driveStatusSlot,
  );

  const body = el('div', { class: 'col' },
    readyBannerSlot,
    progressSlot,
    usbCard,
    driveCard,
  );
  const close = showModal('Receive Ready Show & Prepare Concert Laptop', body, []);
}

// ------------------------------------------------------------------ 6. Wikipedia & Wikimedia Commons Portrait Search

export function showWikiModal(
  ctx: AppCtx,
  opts: { bucket: 'card_images' | 'notes_images'; onInsert: (res: { title: string; extract: string; relFile?: string; url?: string }) => void },
): void {
  const qIn = el('input', { class: 'input', style: 'flex:1', placeholder: 'Type composer, singer, or piece (e.g. Ludwig van Beethoven, Chopin, Lata Mangeshkar)' }) as HTMLInputElement;
  const resultsWrap = el('div', { class: 'col', style: 'gap:10px' });

  const doSearch = async () => {
    const q = qIn.value.trim();
    if (!q) return;
    resultsWrap.replaceChildren(
      renderInlineProgress({ jobId: 'wiki_search', kind: 'setup', title: `Searching Wikipedia for "${q}"…`, detail: 'Fetching biography & Wikimedia portrait', pct: -1 }),
    );
    try {
      const hits: WikiSearchResult[] = await ctx.bridge.searchWikipedia(q);
      if (!hits.length) {
        resultsWrap.replaceChildren(el('span', { class: 'muted' }, 'No matching articles found. Try a shorter name.'));
        return;
      }
      resultsWrap.replaceChildren(
        ...hits.map((h) =>
          el('div', { class: 'card row', style: 'align-items:flex-start;padding:12px 14px' },
            h.thumbnailUrl && el('img', { src: h.thumbnailUrl, style: 'width:92px;height:110px;object-fit:cover;border-radius:8px' }),
            el('div', { class: 'col', style: 'flex:1;gap:6px' },
              el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, h.title),
              h.description && el('span', { class: 'muted' }, h.description),
              el('p', { style: 'margin:0;font-size:0.93em' }, h.extract.slice(0, 320) + (h.extract.length > 320 ? '…' : '')),
              el('div', { class: 'row' },
                el('button', {
                  type: 'button',
                  class: 'btn sm primary',
                  'data-tip': 'Insert both the biography text and portrait photo directly into your card or Program Notes.',
                  onclick: async (e: Event) => {
                    const btn = e.currentTarget as HTMLButtonElement;
                    btn.disabled = true; btn.textContent = 'Saving portrait…';
                    let relFile: string | undefined;
                    let url: string | undefined;
                    if (h.fullImageUrl && ctx.loaded) {
                      try {
                        const dl = await ctx.bridge.downloadWikiImage(ctx.loaded.dir, opts.bucket, h.fullImageUrl, h.title);
                        relFile = dl.relFile; url = dl.url;
                      } catch { /* insert text even if image fails */ }
                    }
                    opts.onInsert({ title: h.title, extract: h.extract, relFile, url });
                    close();
                  },
                }, h.fullImageUrl ? 'Insert Bio & Portrait' : 'Insert Biography Text'),
                h.fullImageUrl && el('button', {
                  type: 'button',
                  class: 'btn sm',
                  'data-tip': 'Save and insert only this composer’s portrait photo without changing your written text.',
                  onclick: async () => {
                    if (!ctx.loaded) return;
                    const dl = await ctx.bridge.downloadWikiImage(ctx.loaded.dir, opts.bucket, h.fullImageUrl!, h.title);
                    opts.onInsert({ title: h.title, extract: '', relFile: dl.relFile, url: dl.url });
                    close();
                  },
                }, 'Insert Portrait Only'),
              ),
            ),
          ),
        ),
      );
    } catch (e: any) {
      resultsWrap.replaceChildren(el('span', { class: 'muted' }, e?.message || 'Could not reach Wikipedia. Check your internet connection.'));
    }
  };

  qIn.onkeydown = (e) => { if (e.key === 'Enter') void doSearch(); };
  const body = el('div', { class: 'col' },
    el('div', { class: 'row' },
      qIn,
      el('button', {
        type: 'button',
        class: 'btn primary',
        'data-tip': 'Search Wikipedia and Wikimedia Commons for biographies and free portrait photos of this composer, singer, or piece.',
        onclick: () => void doSearch(),
      }, 'Search'),
    ),
    resultsWrap,
  );
  const close = showModal('Research Composer Bio & Portrait (Wikipedia / Wikimedia)', body, []);
  window.setTimeout(() => qIn.focus(), 50);
}

// ------------------------------------------------------------------ 7. Search All Past Shows & Reuse

export function showReuseModal(ctx: AppCtx, opts?: { insertAtIndex?: number }): void {
  const loaded = ctx.loaded;
  if (!loaded) return;
  const insertAt = typeof opts?.insertAtIndex === 'number' && Number.isFinite(opts.insertAtIndex)
    ? Math.max(0, Math.min(loaded.project.items.length, Math.floor(opts.insertAtIndex)))
    : undefined;
  const qIn = el('input', { class: 'input', style: 'flex:1', placeholder: 'Search across ALL past programs (e.g. Beethoven, Welcome, Lata)…' }) as HTMLInputElement;
  const list = el('div', { class: 'col', style: 'gap:8px' });

  const runSearch = async () => {
    const hits: PastShowMatch[] = await ctx.bridge.searchPastShows(loaded.dir, qIn.value);
    if (!hits.length) {
      list.replaceChildren(el('span', { class: 'muted' }, 'No matching segments found in past programs.'));
      return;
    }
    list.replaceChildren(
      ...hits.map((h) =>
        el('div', { class: 'card row-between', style: 'padding:10px 14px' },
          el('div', { class: 'col', style: 'gap:2px;flex:1' },
            el('strong', null, `${h.itemTitle}${h.artist ? ` — ${h.artist}` : ''}`),
            el('span', { class: 'muted' }, `From "${h.projectTitle}"${h.eventDate ? ` (${h.eventDate})` : ''}${h.hasBuiltMedia ? ' · Already Built ✓' : ''}${h.hasDisplayCards ? ' · Has Concert Cards' : ''}`),
          ),
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-reuse-copy-btn': h.itemId,
            'data-tip': insertAt !== undefined
              ? `Copy this segment (including its built audio/video, Concert Cards, and Printable Note Card) right at slot #${insertAt + 1} (all numbers update cleanly!).`
              : 'Copy this segment (including its built audio/video, Concert Cards, and Printable Note Card) straight into today’s concert.',
            onclick: async () => {
              const targetIdx = insertAt ?? loaded.project.items.length;
              ctx.loaded = await ctx.bridge.reuseItemFromPastShow(loaded.dir, loaded.project, h.projectDir, h.itemId, insertAt);
              ctx.activeItemId = ctx.loaded.project.items[targetIdx]?.id || ctx.loaded.project.items[ctx.loaded.project.items.length - 1]?.id || null;
              close();
              ctx.toast(`Copied "${h.itemTitle}" into today’s program!`, 'ok');
              ctx.render();
            },
          }, insertAt !== undefined ? `+ Insert at #${insertAt + 1}` : '+ Copy into Today’s Show'),
        ),
      ),
    );
  };
  qIn.oninput = () => void runSearch();
  void runSearch();

  const body = el('div', { class: 'col' },
    insertAt !== undefined && el('div', { class: 'muted', style: 'font-size:0.9em' },
      `The segment you pick will be inserted directly at position #${insertAt + 1} (and all 01_, 02_, 03_… numbers will shift automatically).`,
    ),
    qIn,
    list,
  );
  const close = showModal('Search All Past Programs & Reuse a Segment', body, []);
  window.setTimeout(() => qIn.focus(), 50);
}

// ------------------------------------------------------------------ 8. Help & Guided Video Tours Modal (8 Short Lessons + Printable 1-Page Quick Guide)

export function showQuickGuideModal(
  ctx: AppCtx,
  opts?: 'videos' | 'guide' | { initialTab?: 'videos' | 'guide'; initialLessonId?: string },
): void {
  const initialTab: 'videos' | 'guide' = typeof opts === 'string' ? opts : (opts?.initialTab || 'videos');
  const requestedLessonId = typeof opts === 'object' ? opts?.initialLessonId : undefined;
  let activeSubTab: 'videos' | 'guide' = initialTab;
  let tutorials: TutorialVideoStatus[] = [];
  let selectedId = requestedLessonId || '01_start_to_finish';
  let downloadingId: string | null = null;
  let downloadingAll = false;

  const tabVideosBtn = el('button', {
    type: 'button',
    class: `btn sm ${activeSubTab === 'videos' ? 'primary' : ''}`,
    'data-tip': 'Watch 33 short, calm narrated video tours showing every part of Program Builder step by step.',
  }, 'Video Guides (All 33 Narrated Lessons)');
  const tabGuideBtn = el('button', {
    type: 'button',
    class: `btn sm ${activeSubTab === 'guide' ? 'primary' : ''}`,
    'data-tip': 'View or print a 1-page large-print desk cheat sheet you can keep beside your computer.',
  }, '1-Page Printable Quick Guide');

  const videosPane = el('div', { class: 'col', style: `gap:12px;display:${activeSubTab === 'videos' ? 'flex' : 'none'}` });
  const guidePane = el('div', { class: 'col', style: `gap:10px;display:${activeSubTab === 'guide' ? 'flex' : 'none'}` });

  const ifr = el('iframe', {
    sandbox: 'allow-same-origin',
    srcdoc: renderQuickGuideHtml(),
    style: 'width:100%;height:500px;border:1.5px solid var(--border);border-radius:10px;background:#fff',
  });
  guidePane.append(ifr);

  let activeCat: 'all' | 'core' | 'audio' | 'video' | 'audio-visual' | 'pause-stage' = 'core';
  const catBarSlot = el('div', { class: 'tut-cat-bar' });
  const playerSlot = el('div', { class: 'col', style: 'gap:8px' });
  const listSlot = el('div', { class: 'col', style: 'gap:8px;max-height:260px;overflow-y:auto;padding-right:4px' });
  const statusBarSlot = el('div', { class: 'row-between' });

  const renderVideoUi = () => {
    const visibleList = activeCat === 'all' ? tutorials : tutorials.filter((t) => (t.category || 'core') === activeCat);
    const cur = tutorials.find((t) => t.id === selectedId) || visibleList[0] || tutorials[0];
    const cachedCount = tutorials.filter((t) => t.cached).length;
    const outdatedCount = tutorials.filter((t) => t.updateAvailable).length;
    const totalMb = (tutorials.reduce((s, t) => s + (t.sizeBytes || 0), 0) / 1048576).toFixed(1);

    const catDefs: Array<[typeof activeCat, string]> = [
      ['core', `Core Guides (${tutorials.filter((t) => (t.category || 'core') === 'core').length})`],
      ['audio', `Audio (${tutorials.filter((t) => t.category === 'audio').length})`],
      ['video', `Video (${tutorials.filter((t) => t.category === 'video').length})`],
      ['audio-visual', `Audio → Visual (${tutorials.filter((t) => t.category === 'audio-visual').length})`],
      ['pause-stage', `Pause / Stage (${tutorials.filter((t) => t.category === 'pause-stage').length})`],
      ['all', `All (${tutorials.length})`],
    ];
    catBarSlot.replaceChildren(
      ...catDefs.map(([catId, lbl]) =>
        el('button', {
          type: 'button',
          class: `tut-cat-pill ${activeCat === catId ? 'on' : ''}`,
          'data-tut-cat': catId,
          'data-tip': `Show ${lbl} narrated video tutorials.`,
          onclick: () => {
            activeCat = catId;
            const listForCat = catId === 'all' ? tutorials : tutorials.filter((t) => (t.category || 'core') === catId);
            if (listForCat.length && !listForCat.some((x) => x.id === selectedId)) {
              selectedId = listForCat[0].id;
            }
            renderVideoUi();
          },
        }, lbl),
      ),
    );

    statusBarSlot.replaceChildren(
      el('span', { class: 'muted', style: 'font-size:0.92em' },
        cachedCount > 0
          ? `${cachedCount} of ${tutorials.length} lessons saved offline on this PC (${totalMb} MB)${outdatedCount > 0 ? ` · ${outdatedCount} updated lesson${outdatedCount === 1 ? '' : 's'} ready to refresh` : ' — plays instantly without internet!'}`
          : 'Click any short guide below to watch right here with clear studio voiceover. Each video saves offline automatically after its first play!',
      ),
      el('div', { class: 'row' },
        (cachedCount < tutorials.length || outdatedCount > 0) && el('button', {
          type: 'button',
          class: 'btn sm ok',
          disabled: downloadingAll || Boolean(downloadingId),
          'data-tip': `Download (or refresh) all ${tutorials.length} narrated tutorial lessons onto your computer so you can watch them anytime even without internet.`,
          onclick: () => void downloadAllTutorials(),
        }, downloadingAll ? 'Downloading All…' : (outdatedCount > 0 && cachedCount === tutorials.length ? 'Refresh Updated Videos' : `Download All ${tutorials.length} Videos`)),
        cachedCount > 0 && el('button', {
          type: 'button',
          class: 'btn sm',
          disabled: downloadingAll || Boolean(downloadingId),
          'data-tip': 'Delete saved tutorial video copies from your hard disk to free up space (you can re-download any lesson whenever you want).',
          onclick: async () => {
            await ctx.bridge.clearTutorialCache();
            tutorials = await ctx.bridge.listTutorials();
            ctx.toast('Cleared cached tutorial videos.', 'info');
            renderVideoUi();
          },
        }, 'Clear Video Cache'),
      ),
    );

    if (cur) {
      const idx = tutorials.findIndex((t) => t.id === cur.id);
      const isBusy = downloadingId === cur.id;
      const vidBox = cur.cached && cur.localUrl && !isBusy
        ? el('div', { class: 'col', style: 'gap:6px' },
            cur.updateAvailable && el('div', { class: 'whisper-banner row-between' },
              el('span', null, `A newer version of Lesson ${cur.number} is available to match recent app improvements.`),
              el('button', {
                type: 'button',
                class: 'btn sm primary',
                'data-tip': 'Download the updated recording of this lesson right now.',
                onclick: () => void loadAndPlayTutorial(cur.id, true),
              }, 'Update Video Now'),
            ),
            el('video', {
              src: cur.localUrl,
              controls: true,
              playsinline: true,
              style: 'width:100%;max-height:360px;border-radius:10px;background:#120c08;border:2px solid var(--oak-brass)',
            }),
          )
        : el('div', {
            class: 'card col',
            style: 'align-items:center;justify-content:center;text-align:center;min-height:210px;padding:24px;background:linear-gradient(180deg,#3a2315 0%,#24150c 100%);color:#fff8ec;border:2px solid var(--oak-brass);gap:12px',
          },
            el('div', { style: 'color:#f3c778;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;font-size:0.86em' }, `Lesson ${cur.number} of ${tutorials.length} · ${cur.durationLabel}`),
            el('strong', { style: 'font-family:var(--font-serif);font-size:1.32em' }, cur.title),
            el('p', { style: 'margin:0;max-width:600px;color:#e6d4ba' }, cur.summary),
            isBusy
              ? renderInlineProgress({
                  jobId: `tut_${cur.id}`,
                  kind: 'setup',
                  title: `${cur.cached ? 'Updating' : 'Downloading'} Lesson ${cur.number}…`,
                  detail: 'Saving locally for instant offline playback',
                  pct: -1,
                  cancellable: true,
                }, () => ctx.cancelActiveJob())
              : el('button', {
                  type: 'button',
                  class: 'oak-btn gold',
                  style: 'font-size:1.06em;padding:10px 22px',
                  'data-tip': 'Download this short narrated lesson once to your PC and start playing it right here.',
                  onclick: () => void loadAndPlayTutorial(cur.id),
                }, `▶ Play Lesson ${cur.number} (Downloads Once for Offline)`),
          );

      playerSlot.replaceChildren(
        vidBox,
        el('div', { class: 'row-between' },
          el('div', { class: 'col', style: 'gap:2px;flex:1' },
            el('strong', { style: 'font-family:var(--font-serif);font-size:1.05em' }, `${cur.number}. ${cur.title}`),
            el('span', { class: 'muted', style: 'font-size:0.9em' }, cur.summary),
          ),
          el('div', { class: 'row' },
            el('button', {
              type: 'button',
              class: 'btn sm',
              disabled: idx <= 0,
              'data-tip': `Switch to the previous video lesson in the ${tutorials.length}-guide series.`,
              onclick: () => {
                if (idx > 0) {
                  const prev = tutorials[idx - 1];
                  selectedId = prev.id;
                  if (prev.cached && prev.updateAvailable) void loadAndPlayTutorial(prev.id, true);
                  else renderVideoUi();
                }
              },
            }, '⏮ Previous'),
            el('button', {
              type: 'button',
              class: 'btn sm primary',
              disabled: idx < 0 || idx >= tutorials.length - 1,
              'data-tip': `Advance to the next short video lesson in the ${tutorials.length}-guide series.`,
              onclick: () => {
                if (idx >= 0 && idx < tutorials.length - 1) {
                  const next = tutorials[idx + 1];
                  selectedId = next.id;
                  if (next.cached && next.updateAvailable) void loadAndPlayTutorial(next.id, true);
                  else renderVideoUi();
                }
              },
            }, 'Next Lesson ⏭'),
          ),
        ),
      );
    }

    listSlot.replaceChildren(
      ...visibleList.map((t) => {
        const isSel = t.id === selectedId;
        return el('div', {
          class: 'card row-between',
          'data-tutorial-row': t.id,
          style: `padding:10px 14px;cursor:pointer;${isSel ? 'border-color:var(--accent);background:var(--surface-2)' : ''}`,
          onclick: () => {
            selectedId = t.id;
            if (t.cached && t.updateAvailable) void loadAndPlayTutorial(t.id, true);
            else renderVideoUi();
          },
        },
          el('div', { class: 'col', style: 'gap:2px;flex:1' },
            el('div', { class: 'row' },
              el('span', { class: 'badge', style: isSel ? 'background:var(--accent);color:var(--accent-ink)' : '' }, `${t.number}`),
              el('strong', null, t.title),
              el('span', { class: 'muted', style: 'font-size:0.86em' }, t.durationLabel),
              t.cached && !t.updateAvailable && el('span', { class: 'badge ok' }, 'Offline ✓'),
              t.updateAvailable && el('span', { class: 'badge warn' }, 'Updated Video'),
            ),
            el('span', { class: 'muted', style: 'font-size:0.9em' }, t.summary),
          ),
          el('button', {
            type: 'button',
            class: `btn sm ${t.cached ? 'primary' : ''}`,
            disabled: downloadingId === t.id || downloadingAll,
            'data-tip': t.updateAvailable
              ? 'Refresh this lesson with the latest updated recording and play it now.'
              : t.cached
                ? 'Play this saved lesson instantly from your computer (works offline!).'
                : 'Download this lesson once onto your computer and start watching right here.',
            onclick: (e: Event) => {
              e.stopPropagation();
              void loadAndPlayTutorial(t.id);
            },
          }, downloadingId === t.id ? 'Downloading…' : t.updateAvailable ? '↻ Update & Watch' : t.cached ? '▶ Watch' : '▶ Download & Watch'),
        );
      }),
    );
  };

  const loadAndPlayTutorial = async (id: string, forceRefresh = false) => {
    selectedId = id;
    const existing = tutorials.find((t) => t.id === id);
    const needsRefresh = Boolean(forceRefresh || existing?.updateAvailable);
    if (existing?.cached && !needsRefresh) {
      renderVideoUi();
      const v = playerSlot.querySelector('video') as HTMLVideoElement | null;
      v?.play().catch(() => {});
      return;
    }
    downloadingId = id;
    renderVideoUi();
    try {
      const updated = await ctx.bridge.downloadTutorialVideo(id, needsRefresh);
      tutorials = tutorials.map((t) => (t.id === id ? updated : t));
      downloadingId = null;
      renderVideoUi();
      const v = playerSlot.querySelector('video') as HTMLVideoElement | null;
      v?.play().catch(() => {});
    } catch (e: any) {
      downloadingId = null;
      renderVideoUi();
      if (existing?.cached) {
        ctx.toast('Offline right now — playing your previously saved offline copy.', 'info');
        const v = playerSlot.querySelector('video') as HTMLVideoElement | null;
        v?.play().catch(() => {});
      } else {
        ctx.toast(e?.message || 'Could not download this video lesson.', 'err');
      }
    }
  };

  const downloadAllTutorials = async () => {
    downloadingAll = true;
    renderVideoUi();
    let doneCount = 0;
    try {
      for (const t of tutorials) {
        if (t.cached && !t.updateAvailable) continue;
        downloadingId = t.id;
        renderVideoUi();
        const updated = await ctx.bridge.downloadTutorialVideo(t.id, Boolean(t.updateAvailable));
        tutorials = tutorials.map((x) => (x.id === t.id ? updated : x));
        doneCount++;
      }
      ctx.toast(`Saved all ${tutorials.length} guided video lessons for offline viewing!`, 'ok');
    } catch (e: any) {
      ctx.toast(e?.message || `Downloaded ${doneCount} lesson(s) before stopping.`, 'err');
    } finally {
      downloadingId = null;
      downloadingAll = false;
      renderVideoUi();
    }
  };

  videosPane.append(statusBarSlot, catBarSlot, playerSlot, listSlot);

  const switchSub = (next: 'videos' | 'guide') => {
    activeSubTab = next;
    tabVideosBtn.className = `btn sm ${next === 'videos' ? 'primary' : ''}`;
    tabGuideBtn.className = `btn sm ${next === 'guide' ? 'primary' : ''}`;
    videosPane.style.display = next === 'videos' ? 'flex' : 'none';
    guidePane.style.display = next === 'guide' ? 'flex' : 'none';
    printBtn.style.display = next === 'guide' ? '' : 'none';
  };
  tabVideosBtn.onclick = () => switchSub('videos');
  tabGuideBtn.onclick = () => switchSub('guide');

  const printBtn = el('button', {
    type: 'button',
    class: 'btn ok',
    style: activeSubTab === 'guide' ? '' : 'display:none',
    'data-tip': 'Print this 1-page desk reference sheet to keep right next to your computer.',
    onclick: () => { close(); ctx.openPrintModal('quick-guide'); },
  }, 'Print This 1-Page Desk Guide');

  const body = el('div', { class: 'col', 'data-tutorials-modal': '1', style: 'gap:12px' },
    el('div', { class: 'row', style: 'border-bottom:1.5px solid var(--border);padding-bottom:10px' }, tabVideosBtn, tabGuideBtn),
    videosPane,
    guidePane,
  );
  const close = showModal('Program Builder — Help & Guided Video Tours', body, [printBtn]);

  void ctx.bridge.listTutorials().then((list) => {
    tutorials = list;
    if (requestedLessonId) {
      const hit = list.find((t) => t.id === requestedLessonId);
      if (hit) {
        selectedId = hit.id;
        activeCat = (hit.category || 'core') as typeof activeCat;
      }
    }
    const activeEntry = list.find((t) => t.id === selectedId);
    renderVideoUi();
    if (requestedLessonId) {
      const targetRow = listSlot.querySelector(`[data-tutorial-row="${requestedLessonId}"]`) as HTMLElement | null;
      targetRow?.scrollIntoView({ block: 'nearest' });
    }
    // Automatically refresh an outdated cached lesson so online users never accidentally watch an old video!
    if (activeSubTab === 'videos' && activeEntry && activeEntry.cached && activeEntry.updateAvailable) {
      void loadAndPlayTutorial(activeEntry.id, true);
    }
  });
}

// ------------------------------------------------------------------ 9. About Program Builder & GitHub Releases Modal (Program Builder Only)

function renderSafeMarkdownHtml(md: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const formatInline = (s: string) =>
    esc(s)
      .replace(/`([^`]+)`/g, '<code style="background:rgba(92,58,33,0.12);padding:1px 5px;border-radius:4px;font-size:0.9em">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<span style="color:var(--accent);font-weight:700">$1</span>');

  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let inList = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (inList) { out.push('</ul>'); inList = false; }
      continue;
    }
    const hMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (hMatch) {
      if (inList) { out.push('</ul>'); inList = false; }
      const lvl = Math.min(4, hMatch[1].length + 1);
      out.push(`<h${lvl} style="margin:10px 0 4px;font-family:var(--font-serif);color:var(--accent)">${formatInline(hMatch[2])}</h${lvl}>`);
      continue;
    }
    const bMatch = /^[-*•]\s+(.+)$/.exec(line);
    if (bMatch) {
      if (!inList) { out.push('<ul style="margin:4px 0 8px;padding-left:22px;display:flex;flex-direction:column;gap:4px">'); inList = true; }
      out.push(`<li>${formatInline(bMatch[1])}</li>`);
      continue;
    }
    if (inList) { out.push('</ul>'); inList = false; }
    out.push(`<p style="margin:4px 0;line-height:1.5">${formatInline(line)}</p>`);
  }
  if (inList) out.push('</ul>');
  return out.join('');
}

export function showAboutModal(ctx: AppCtx): void {
  const wrap = el('div', { class: 'col', 'data-about-modal': '1', style: 'gap:14px' },
    el('span', { class: 'muted' }, 'Loading Program Builder version, build details, and GitHub release notes…'),
  );

  const loadAndRender = async (forceRefresh = false) => {
    if (forceRefresh) {
      wrap.replaceChildren(el('span', { class: 'muted' }, 'Refreshing Program Builder releases from GitHub…'));
    }
    try {
      const info: AboutAppInfo = await ctx.bridge.getAboutInfo(forceRefresh);
      const techSummaryText = [
        `Program Builder Desktop v${info.appVersion}`,
        `Commit: ${info.commitHash}`,
        `Built: ${info.buildDate}`,
        `Platform: ${info.platform} (${info.arch})`,
        `Electron: ${info.electronVersion} | Chromium: ${info.chromeVersion} | Node: ${info.nodeVersion}`,
        `YouTube Helper (yt-dlp): ${info.ytDlpVersion} | FFmpeg: ${info.ffmpegInstalled ? 'Ready' : 'Not installed'}`,
        `Download Page: ${info.downloadPageUrl}`,
      ].join('\n');

      const buildDateNice = info.buildDate && !Number.isNaN(Date.parse(info.buildDate))
        ? new Date(info.buildDate).toLocaleString()
        : info.buildDate;

      const installedCard = el('section', { class: 'card col', style: 'background:var(--surface-2);padding:16px 18px;gap:10px;border:2px solid var(--oak-brass)' },
        el('div', { class: 'row-between' },
          el('div', { class: 'col', style: 'gap:2px' },
            el('strong', { style: 'font-family:var(--font-serif);font-size:1.25em;color:var(--accent)' }, `Program Builder Desktop v${info.appVersion}`),
            el('span', { class: 'muted', style: 'font-size:0.9em' }, 'Concert & Music Appreciation Program Studio (Windows & Linux)'),
          ),
          el('span', { class: 'badge ok', 'data-about-version': '1' }, `Installed: v${info.appVersion}`),
        ),
        el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;font-size:0.92em' },
          el('div', null, el('strong', null, 'Build Commit: '), el('code', { 'data-about-commit': '1' }, info.commitShort), info.commitHash.length >= 12 && el('span', { class: 'muted' }, ` (${info.commitHash.slice(0, 12)}…)`)),
          el('div', null, el('strong', null, 'Built On: '), buildDateNice),
          el('div', null, el('strong', null, 'System: '), `${info.platform === 'windows' ? 'Windows' : 'Linux'} (${info.arch})`),
          el('div', null, el('strong', null, 'Runtime: '), `Electron ${info.electronVersion} · Node ${info.nodeVersion}`),
          el('div', null, el('strong', null, 'YouTube Helper: '), info.ytDlpVersion),
          el('div', null, el('strong', null, 'Audio/Video Engine: '), info.ffmpegInstalled ? 'Ready Offline ✓' : 'Not installed yet'),
        ),
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-about-copy-btn': '1',
            'data-tip': 'Copy your installed Program Builder version, commit hash, and system details to the clipboard.',
            onclick: async () => {
              await ctx.bridge.writeClipboardText(techSummaryText);
              ctx.toast('Copied Program Builder technical info!', 'ok');
            },
          }, 'Copy Technical Info'),
          info.commitHash && info.commitHash !== 'unknown' && info.commitHash !== 'dev' && el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Open this exact build commit on GitHub in your web browser.',
            onclick: () => void ctx.bridge.openExternalUrl(`${info.repoUrl}/commit/${info.commitHash}`),
          }, `View Commit ${info.commitShort} ↗`),
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Open the official Program Builder download page in your web browser.',
            onclick: () => void ctx.bridge.openExternalUrl(info.downloadPageUrl),
          }, 'Download Page ↗'),
          el('button', {
            type: 'button',
            class: 'btn sm ok',
            'data-tip': 'Check online right now whether a newer Program Builder Desktop version is ready to install.',
            onclick: async () => {
              const upd = await ctx.bridge.checkAppUpdate();
              if (upd.updateAvailable) {
                if (await ctx.confirm(
                  'New App Version Available',
                  `Program Builder ${upd.latestVersion} is ready (you have ${upd.currentVersion}).\n\nDownload and install automatically right now?`,
                  'Download & Install Now',
                )) {
                  close();
                  void ctx.installAppUpdateNow(upd.downloadUrl, upd.latestVersion);
                }
              } else {
                ctx.toast(`Program Builder v${upd.currentVersion} is up to date!`, 'ok');
              }
            },
          }, 'Check for Updates'),
        ),
      );

      const relHead = el('div', { class: 'row-between' },
        el('div', { class: 'col', style: 'gap:2px' },
          el('strong', { style: 'font-family:var(--font-serif);font-size:1.12em' }, `Program Builder GitHub Releases & Release Notes (${info.releases.length})`),
          el('span', { class: 'muted', style: 'font-size:0.88em' },
            info.releasesSource === 'live'
              ? 'Live from GitHub (filtered strictly to Program Builder releases & cached for offline reading).'
              : info.releasesSource === 'cache'
                ? 'Showing cached Program Builder release history (works offline).'
                : `Offline right now (${info.releasesError || 'no internet connection'}).`,
          ),
        ),
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-about-refresh-btn': '1',
          'data-tip': 'Fetch the latest Program Builder releases, commit tags, download links, and release notes from GitHub.',
          onclick: () => void loadAndRender(true),
        }, '↻ Refresh Releases'),
      );

      const relList = el('div', { class: 'col', 'data-about-releases-list': '1', style: 'gap:12px' },
        ...(info.releases.length
          ? info.releases.map((rel) => {
              const pubDate = rel.publishedAt && !Number.isNaN(Date.parse(rel.publishedAt))
                ? new Date(rel.publishedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
                : '';
              return el('article', { class: 'card col', 'data-about-release-tag': rel.tagName, style: 'padding:14px 16px;gap:8px;background:var(--surface)' },
                el('div', { class: 'row-between' },
                  el('div', { class: 'row' },
                    el('span', { class: 'badge ok' }, rel.tagName),
                    el('strong', { style: 'font-family:var(--font-serif);font-size:1.06em' }, rel.name),
                  ),
                  el('div', { class: 'row' },
                    pubDate && el('span', { class: 'muted', style: 'font-size:0.88em' }, pubDate),
                    el('span', { class: 'badge', style: 'font-size:0.82em' }, `branch/commit: ${rel.targetCommitish}`),
                    el('button', {
                      type: 'button',
                      class: 'btn sm',
                      'data-tip': `Open release ${rel.tagName} on GitHub in your browser.`,
                      onclick: () => void ctx.bridge.openExternalUrl(rel.htmlUrl),
                    }, 'GitHub ↗'),
                  ),
                ),
                rel.assets.length > 0 && el('div', { class: 'row', style: 'padding-top:2px' },
                  el('span', { class: 'muted', style: 'font-size:0.88em;font-weight:700' }, 'Downloads:'),
                  ...rel.assets.map((a) => {
                    const mb = a.sizeBytes >= 1048576 ? `${(a.sizeBytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(a.sizeBytes / 1024))} KB`;
                    return el('button', {
                      type: 'button',
                      class: 'btn sm',
                      'data-tip': `Download ${a.name} (${mb}) directly from GitHub Releases.`,
                      onclick: () => void ctx.bridge.openExternalUrl(a.downloadUrl),
                    }, `⬇ ${a.name} (${mb})`);
                  }),
                ),
                rel.body.trim() && el('div', {
                  style: 'border-top:1px solid var(--border);padding-top:8px;font-size:0.93em',
                  html: renderSafeMarkdownHtml(rel.body),
                }),
              );
            })
          : [el('div', { class: 'card muted', style: 'padding:16px;text-align:center' },
              'Connect to the internet and click "↻ Refresh Releases" to view all Program Builder versions, download links, and release notes.',
            )]),
      );

      wrap.replaceChildren(installedCard, relHead, relList);
    } catch (e: any) {
      wrap.replaceChildren(el('span', { class: 'muted' }, e?.message || 'Could not load About details.'));
    }
  };

  const close = showModal('About Program Builder — Releases & Technical Info', wrap, []);
  void loadAndRender(false);
}

// ------------------------------------------------------------------ 11. Smart Project Build Guard Modal

export function showProjectGuardModal(
  ctx: AppCtx,
  actionLabel: string,
  projEval: ProjectBuildEval,
  onProceed: () => void | Promise<void>,
): void {
  const listItems = projEval.pendingSegments.length > 0
    ? projEval.pendingSegments.map((seg) =>
        el('li', { style: 'margin:4px 0' },
          el('strong', null, `${seg.fileName} `),
          el('span', { class: 'muted' }, `— ${seg.reason}`),
        ),
      )
    : [
        el('li', { style: 'margin:4px 0' },
          el('strong', null, 'Whole-project refresh needed '),
          el('span', { class: 'muted' }, '— All segments are built, but the concert order, title/date/venue, or Program Notes changed since the last Build Project.'),
        ),
      ];

  const intro = projEval.pendingSegmentCount > 0
    ? `${projEval.pendingSegmentCount} of ${projEval.playableCount} segment${projEval.playableCount === 1 ? '' : 's'} in this project still need${projEval.pendingSegmentCount === 1 ? 's' : ''} to be built (or rebuilt after your recent changes) before ${actionLabel}:`
    : `Your segments are built, but the whole project needs a quick finalization pass (updating running order & Program_Notes.docx) before ${actionLabel}:`;

  const body = el('div', { class: 'col', 'data-project-guard-modal': '1', style: 'gap:12px' },
    el('p', { style: 'margin:0;line-height:1.5' }, intro),
    el('ul', { style: 'margin:0;padding-left:22px;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:12px 16px 12px 32px' }, ...listItems),
    el('p', { class: 'muted', style: 'margin:0;font-size:0.93em' },
      'Clicking "Build Project First & Continue" automatically skips every unchanged segment in 0 seconds, rebuilds only what changed, and proceeds right away.',
    ),
  );

  const cancelBtn = el('button', {
    type: 'button',
    class: 'btn',
    'data-tip': 'Go back to your workspace without starting this action yet.',
    onclick: () => close(),
  }, 'Cancel');

  const continueAnywayBtn = el('button', {
    type: 'button',
    class: 'btn',
    'data-guard-continue-anyway': '1',
    'data-tip': `Proceed with ${actionLabel} right now using only the older files currently on disk (unbuilt or modified segments will not reflect your latest edits).`,
    onclick: () => {
      close();
      void onProceed();
    },
  }, 'Continue Anyway');

  const buildAndContinueBtn = el('button', {
    type: 'button',
    class: 'btn ok',
    'data-guard-build-continue': '1',
    'data-tip': `Rebuild only the pending/outdated segments, finalize the entire project cleanly, and immediately continue to ${actionLabel}.`,
    onclick: async () => {
      close();
      const ok = await ctx.buildProjectNow();
      if (ok) await onProceed();
    },
  }, 'Build Project First & Continue');

  const close = showModal(`Project Needs Build Before ${actionLabel}`, body, [cancelBtn, continueAnywayBtn, buildAndContinueBtn]);
}

// ------------------------------------------------------------------ 12. Segment-Level Join Modal (Left Rail Checkboxes -> MP3 or Auto-Promoted MP4!)

export function showJoinSegmentsModal(
  ctx: AppCtx,
  sourceIds: string[],
  helpers: {
    buildSegment: (itemId: string) => Promise<boolean>;
    clearSelection: () => void;
  },
): void {
  const loaded = ctx.loaded;
  if (!loaded) return;
  const project = loaded.project;
  const orderedIds = sourceIds.filter((id) => project.items.some((x) => x.id === id));
  if (orderedIds.length < 2) {
    ctx.toast('Please select at least 2 segments to join.', 'err');
    return;
  }

  const getOrderedItems = () => orderedIds
    .map((id) => ctx.loaded?.project.items.find((x) => x.id === id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const initItems = getOrderedItems();
  const outKind = computeJoinedOutputKind(initItems);
  const defaultTitle = initItems.length <= 2
    ? initItems.map((x) => x.title).join(' + ').slice(0, 72)
    : `${initItems[0].title} + ${initItems.length - 1} more`.slice(0, 72);

  let deleteOriginals = true; // CHECKED BY DEFAULT per user design!
  let audioJoinChoice: 'crossfade' | 'gap-1s' | 'cut' = 'crossfade';
  let videoTransition: VideoTransition = 'crossfade';
  let busy = false;

  const titleIn = el('input', {
    class: 'input',
    style: 'flex:1',
    value: defaultTitle,
    placeholder: 'Joined segment title…',
    'data-join-title-input': '1',
    'data-tip': 'Name of the new joined segment (forms the filename after 01_, 02_, …).',
  }) as HTMLInputElement;

  const listSlot = el('div', { class: 'col', style: 'gap:6px', 'data-join-order-list': '1' });
  const deleteNoteSlot = el('span', { class: 'muted', style: 'font-size:0.88em;padding-left:24px' });
  const progSlot = el('div');

  const syncDeleteNote = () => {
    deleteNoteSlot.textContent = deleteOriginals
      ? 'Replaces the selected segments at the first slot with one self-contained file and deletes the originals.'
      : 'Keeps the original segments editable in your program and inserts a live-linked joined segment (Super DAG auto-updates if you edit an original).';
  };
  syncDeleteNote();

  const renderOrderList = () => {
    const itemsNow = getOrderedItems();
    listSlot.replaceChildren(
      ...itemsNow.map((it, idx) => {
        const meta = getSegmentTypeMeta(it);
        const built = ctx.loaded?.built[it.id];
        return el('div', { class: 'combine-src-row', 'data-join-item-row': it.id },
          el('div', { class: 'row', style: 'flex:1;min-width:0' },
            el('span', { class: 'badge' }, String(idx + 1)),
            el('strong', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, it.title),
            el('span', { class: 'seg-menu-pill' }, meta.shortLabel),
            built?.durationSec && el('span', { class: 'badge ok' }, fmtMinSec(built.durationSec)),
            !built && el('span', { class: 'badge warn' }, 'Will build first'),
          ),
          el('div', { class: 'row', style: 'gap:4px' },
            el('button', {
              type: 'button', class: 'btn sm', disabled: busy || idx === 0,
              'data-join-up': String(idx),
              'data-tip': 'Move this segment earlier in the joined playback order.',
              onclick: () => { const [m] = orderedIds.splice(idx, 1); orderedIds.splice(idx - 1, 0, m); renderOrderList(); },
            }, '↑'),
            el('button', {
              type: 'button', class: 'btn sm', disabled: busy || idx === itemsNow.length - 1,
              'data-join-down': String(idx),
              'data-tip': 'Move this segment later in the joined playback order.',
              onclick: () => { const [m] = orderedIds.splice(idx, 1); orderedIds.splice(idx + 1, 0, m); renderOrderList(); },
            }, '↓'),
          ),
        );
      }),
    );
  };
  renderOrderList();

  const transitionRow = outKind === 'mp3'
    ? el('label', { class: 'row', 'data-tip': 'Choose how joined audio segments transition into one another.' },
        el('strong', null, 'Between segments:'),
        el('select', {
          class: 'select',
          'data-join-audio-transition': '1',
          onchange: (e: Event) => { audioJoinChoice = (e.target as HTMLSelectElement).value as 'crossfade' | 'gap-1s' | 'cut'; },
        },
          el('option', { value: 'crossfade', selected: true }, 'Smooth crossfade (Recommended)'),
          el('option', { value: 'gap-1s' }, '1 second quiet gap'),
          el('option', { value: 'cut' }, 'Clean cut'),
        ),
      )
    : el('label', { class: 'row', 'data-tip': 'Choose how joined video segments transition into one another.' },
        el('strong', null, 'Between segments:'),
        el('select', {
          class: 'select',
          'data-join-video-transition': '1',
          onchange: (e: Event) => { videoTransition = (e.target as HTMLSelectElement).value as VideoTransition; },
        },
          el('option', { value: 'crossfade', selected: true }, 'Smooth blend (Recommended)'),
          el('option', { value: 'fadeblack' }, 'Fade through black'),
          el('option', { value: 'cut' }, 'Clean cut'),
        ),
      );

  const outputBanner = el('div', {
    class: 'card row-between',
    'data-join-output-kind': outKind,
    style: 'padding:10px 14px;background:var(--surface-2);border-color:var(--oak-brass)',
  },
    el('strong', { style: 'color:var(--accent)' },
      outKind === 'mp4'
        ? 'Output Format: MP4 Video (Auto-Promoted)'
        : 'Output Format: MP3 Audio',
    ),
    el('span', { class: 'muted', style: 'font-size:0.9em' },
      outKind === 'mp4'
        ? 'Audio segments automatically receive a clean 1080p concert title slate!'
        : 'All selected segments are audio/pause — produces 1 pure MP3 file.',
    ),
  );

  const body = el('div', { class: 'col', 'data-join-segments-modal': '1', style: 'gap:12px' },
    outputBanner,
    el('div', { class: 'row' }, el('strong', null, 'Joined Title:'), titleIn),
    el('div', { class: 'col', style: 'gap:6px' },
      el('strong', null, `Segments in Order (${orderedIds.length}):`),
      listSlot,
    ),
    transitionRow,
    el('div', { class: 'card col', style: 'padding:10px 14px;background:var(--surface-2);gap:4px' },
      el('label', {
        class: 'row', style: 'cursor:pointer;font-weight:700',
        'data-tip': 'Checked by default: creates one self-contained joined file at the first selected slot and permanently deletes the original segments. Uncheck to keep the originals editable and link via the Super DAG.',
      },
        el('input', {
          type: 'checkbox',
          checked: deleteOriginals,
          'data-join-delete-originals': '1',
          onchange: (e: Event) => { deleteOriginals = (e.target as HTMLInputElement).checked; syncDeleteNote(); },
        }),
        'Delete original segments after joining',
      ),
      deleteNoteSlot,
    ),
    progSlot,
  );

  const cancelBtn = el('button', {
    type: 'button', class: 'btn',
    'data-tip': 'Close without joining segments.',
    onclick: () => { if (!busy) close(); },
  }, 'Cancel') as HTMLButtonElement;

  const confirmBtn = el('button', {
    type: 'button',
    class: 'btn ok',
    'data-join-confirm-btn': '1',
    'data-tip': 'Build any unbuilt selected segments first, then join them into one continuous numbered file.',
    onclick: async () => {
      if (busy || !ctx.loaded) return;
      busy = true;
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;
      renderOrderList();
      try {
        // Auto-build any unbuilt / stale selected segments first!
        for (let i = 0; i < orderedIds.length; i++) {
          const sid = orderedIds[i];
          const curIt = ctx.loaded.project.items.find((x) => x.id === sid);
          if (!curIt) continue;
          const evalSt = evaluateSegmentBuildStatus(
            curIt,
            ctx.loaded.built[sid],
            ctx.loaded.rawBuilt?.[sid],
            {
              pronunciationEnabled: ctx.settings.pronunciationEnabled,
              pronunciationRules: ctx.settings.pronunciationRules,
            },
            ctx.loaded.project.items,
            ctx.loaded.built,
            ctx.loaded.rawBuilt,
          );
          if (evalSt.status !== 'ready') {
            progSlot.replaceChildren(
              renderInlineProgress({
                jobId: `join_pre_${i}`,
                kind: 'ffmpeg',
                title: `Building "${curIt.title}" (${i + 1} of ${orderedIds.length}) before joining…`,
                detail: 'Preparing source track…',
                pct: Math.round(((i + 0.5) / (orderedIds.length + 1)) * 75),
              }),
            );
            const ok = await helpers.buildSegment(sid);
            if (!ok) {
              ctx.toast(`Could not build "${curIt.title}" before joining.`, 'err');
              return;
            }
          }
        }

        progSlot.replaceChildren(
          renderInlineProgress({
            jobId: 'join_stitch',
            kind: 'ffmpeg',
            title: `Joining ${orderedIds.length} segments into 1 ${outKind.toUpperCase()}…`,
            detail: outKind === 'mp4' ? 'Encoding seamless MP4 video…' : 'Stitching seamless MP3 audio…',
            pct: 82,
          }),
        );
        const res = await ctx.bridge.joinSegmentsStandalone(ctx.loaded.dir, ctx.loaded.project, {
          sourceIds: orderedIds,
          title: titleIn.value.trim() || defaultTitle,
          outputKind: outKind,
          deleteOriginals,
          audioCrossfadeSec: audioJoinChoice === 'crossfade' ? 1 : 0,
          audioGapSec: audioJoinChoice === 'gap-1s' ? 1 : 0,
          videoTransition,
        });
        ctx.loaded = res.state;
        ctx.activeItemId = res.newItemId;
        helpers.clearSelection();
        close();
        ctx.toast(
          deleteOriginals
            ? `Joined ${orderedIds.length} segments into 1 ${outKind.toUpperCase()} and deleted the originals!`
            : `Joined ${orderedIds.length} segments into 1 live-linked ${outKind.toUpperCase()} (originals kept editable)!`,
          'ok',
        );
        ctx.render();
      } catch (e: any) {
        ctx.toast(e?.message || 'Could not join selected segments.', 'err');
      } finally {
        busy = false;
        confirmBtn.disabled = false;
        cancelBtn.disabled = false;
        progSlot.replaceChildren();
      }
    },
  }, `Join & Build ${outKind.toUpperCase()} Now`) as HTMLButtonElement;

  const close = showModal(`Join ${orderedIds.length} Segments into One ${outKind.toUpperCase()}`, body, [cancelBtn, confirmBtn]);
}

// ------------------------------------------------------------------ 13. Projector-Safe Audience QR Modal & Private Dad Remote Modal (v1.0.34)

/** Formats a friendly local-calendar upcoming countdown for the modal status bar. */
function formatLocalUpcomingCountdown(isoDate?: string, eventTime?: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUtc = Date.UTC(y, m - 1, d);
  const diffDays = Math.round((targetUtc - todayUtc) / 86_400_000);
  const t = eventTime ? ` at ${eventTime}` : '';
  if (diffDays > 1) return `Upcoming in ${diffDays} days${t}`;
  if (diffDays === 1) return `Upcoming Tomorrow${t}`;
  if (diffDays === 0) return `Tonight’s Concert${t}`;
  return `Past date (${isoDate})`;
}

/** Renders a crisp 840x1080 PNG WhatsApp poster card (Title + Date/Venue + Audience QR + Bold Access Code) offscreen! */
async function renderAudienceQrPosterPngDataUrl(
  project: { title: string; eventDate?: string; eventTime?: string; venue?: string; notes?: { subtitle?: string; presenterName?: string } },
  prep: Pick<RelayRoomPrepared, 'audienceQrSvg' | 'guestCode' | 'audienceUrl'>,
): Promise<string> {
  const W = 840;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Canvas 2D unavailable.');

  // Warm cream parchment backdrop & antique gold frame
  c.fillStyle = '#fbf5e9';
  c.fillRect(0, 0, W, H);
  c.strokeStyle = '#c99d52';
  c.lineWidth = 8;
  c.strokeRect(24, 24, W - 48, H - 48);
  c.strokeStyle = 'rgba(140, 98, 57, 0.35)';
  c.lineWidth = 2;
  c.strokeRect(38, 38, W - 76, H - 76);

  c.textAlign = 'center';
  c.fillStyle = '#8c2d38';
  c.font = '800 22px "Noto Sans", "Segoe UI", system-ui, sans-serif';
  c.fillText('LIVE CONCERT CARDS ON YOUR PHONE', W / 2, 92);

  // Wrapped Concert Title (up to 2 crisp serif lines)
  c.fillStyle = '#231913';
  c.font = '700 44px Literata, Georgia, serif';
  const titleWords = String(project.title || 'Music Concert').trim().split(/\s+/);
  const titleLines: string[] = [];
  let line = '';
  for (const w of titleWords) {
    const next = line ? `${line} ${w}` : w;
    if (c.measureText(next).width > W - 120 && line) {
      titleLines.push(line);
      line = w;
      if (titleLines.length === 1) break;
    } else {
      line = next;
    }
  }
  if (line) titleLines.push(line);
  let y = 148;
  for (const tl of titleLines.slice(0, 2)) {
    c.fillText(tl.slice(0, 42), W / 2, y);
    y += 52;
  }

  const meta = [project.eventDate, project.eventTime, project.venue].filter(Boolean).join(' · ');
  if (meta) {
    c.fillStyle = '#5b4738';
    c.font = '600 23px "Noto Sans", "Segoe UI", system-ui, sans-serif';
    c.fillText(meta.slice(0, 62), W / 2, y + 6);
    y += 38;
  }

  // Crisp framed Audience QR Code
  const qrSize = 420;
  const qrBoxX = Math.round((W - (qrSize + 36)) / 2);
  const qrBoxY = Math.max(248, y + 12);
  c.fillStyle = '#ffffff';
  c.fillRect(qrBoxX, qrBoxY, qrSize + 36, qrSize + 36);
  c.strokeStyle = '#c99d52';
  c.lineWidth = 4;
  c.strokeRect(qrBoxX, qrBoxY, qrSize + 36, qrSize + 36);

  const svgStr = prep.audienceQrSvg.includes('xmlns=')
    ? prep.audienceQrSvg
    : prep.audienceQrSvg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const svgUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`;
  await new Promise<void>((resolveImg) => {
    const img = new Image();
    img.onload = () => {
      c.drawImage(img, qrBoxX + 18, qrBoxY + 18, qrSize, qrSize);
      resolveImg();
    };
    img.onerror = () => resolveImg();
    img.src = svgUri;
  });

  // Bold Guest Access Code Pill
  const codeBoxY = qrBoxY + qrSize + 64;
  const codeBoxW = 460;
  const codeBoxH = 132;
  const codeBoxX = Math.round((W - codeBoxW) / 2);
  c.fillStyle = '#ffffff';
  c.fillRect(codeBoxX, codeBoxY, codeBoxW, codeBoxH);
  c.strokeStyle = '#8c2d38';
  c.lineWidth = 5;
  c.strokeRect(codeBoxX, codeBoxY, codeBoxW, codeBoxH);

  c.fillStyle = '#5b4738';
  c.font = '700 20px "Noto Sans", "Segoe UI", system-ui, sans-serif';
  c.fillText('GUEST ACCESS CODE', W / 2, codeBoxY + 38);

  c.fillStyle = '#8c2d38';
  c.font = '900 62px "Noto Sans", "Segoe UI", system-ui, sans-serif';
  c.fillText(String(prep.guestCode || '').split('').join(' '), W / 2, codeBoxY + 106);

  c.fillStyle = '#4a3a2d';
  c.font = '600 21px "Noto Sans", "Segoe UI", system-ui, sans-serif';
  c.fillText('Scan QR or open link · Silent composer cards only (zero video/audio)', W / 2, codeBoxY + 174);

  c.fillStyle = '#6c5a4c';
  c.font = '500 18px monospace';
  c.fillText(prep.audienceUrl, W / 2, codeBoxY + 208);

  return canvas.toDataURL('image/png');
}

function renderRelayNotConfiguredPanel(
  ctx: AppCtx,
  close: () => void,
  opts?: { onImported?: () => void },
): HTMLElement {
  const isDev = Boolean(ctx.settings.developerMode);
  return el('div', { class: 'card col', style: 'background:var(--surface-2);gap:10px', 'data-relay-not-configured-panel': '1' },
    el('strong', { style: 'font-family:var(--font-serif);font-size:1.12em' }, 'Connect Your Live Concert Cloud Relay First'),
    el('p', { class: 'muted', style: 'margin:0' },
      isDev
        ? 'Live Concert Cloud Relay is not configured on this laptop yet. Import an Encrypted Setup Pack or configure your e2-micro HTTPS URL & Admin Secret in Settings.'
        : 'Ready to use the Phone Remote and Audience Live Cards? Ask your family admin for your Encrypted Setup Pack (.pbrelay file, WhatsApp code, or QR image) and spoken passcode, then click below.',
    ),
    el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
      el('button', {
        type: 'button',
        class: 'btn primary',
        'data-relay-not-cfg-import-btn': '1',
        'data-tip': 'Import an encrypted .pbrelay file, QR image, or WhatsApp code using the spoken family passcode to connect this laptop in one step.',
        onclick: () => {
          close();
          ctx.openImportRelaySetupModal({
            reason: 'unconfigured',
            onImported: opts?.onImported,
          });
        },
      }, 'Import Encrypted Relay Setup…'),
      el('button', {
        type: 'button',
        class: 'btn',
        'data-tip': 'Open Settings → 8. Live Concert Cloud Relay.',
        onclick: () => {
          close();
          ctx.activeTab = 'settings';
          ctx.render();
        },
      }, 'Open Settings'),
      isDev && el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Open the complete step-by-step manual Google Cloud Always Free e2-micro setup & hardening guide in your browser.',
        onclick: () => void ctx.bridge.openExternalUrl('https://github.com/ddastoor/superutils/blob/main/docs/CONCERT-RELAY-GCP-SETUP.md'),
      }, 'Step-by-Step GCP Setup Guide ↗'),
    ),
  );
}

function renderRelay401Panel(
  ctx: AppCtx,
  close: () => void,
  onImported: () => void,
): HTMLElement {
  return el('div', {
    class: 'card col',
    style: 'background:var(--warn-bg);border:1.5px solid var(--warn);gap:10px',
    'data-relay-401-panel': '1',
  },
    el('strong', { style: 'font-family:var(--font-serif);font-size:1.1em' }, 'Cloud Relay Security Key Was Updated'),
    el('p', { class: 'muted', style: 'margin:0' },
      'The relay server rejected this laptop’s older saved key (HTTP 401). Import the updated Encrypted Setup Pack from your family admin to reconnect automatically.',
    ),
    el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
      el('button', {
        type: 'button',
        class: 'btn primary',
        'data-relay-401-import-btn': '1',
        'data-tip': 'Import the updated encrypted .pbrelay file, QR image, or WhatsApp code to reconnect after a secret rotation.',
        onclick: () => {
          close();
          ctx.openImportRelaySetupModal({ reason: 'rotated401', onImported });
        },
      }, 'Import Updated Relay Setup…'),
      el('button', {
        type: 'button',
        class: 'btn',
        'data-tip': 'Open Settings → 8. Live Concert Cloud Relay.',
        onclick: () => {
          close();
          ctx.activeTab = 'settings';
          ctx.render();
        },
      }, 'Open Settings'),
    ),
  );
}

async function renderSetupPackQrPosterPngDataUrl(qrSvg: string, includedVenueAndPresenter: boolean): Promise<string> {
  const W = 840;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Canvas 2D unavailable.');

  c.fillStyle = '#fbf6ec';
  c.fillRect(0, 0, W, H);
  c.strokeStyle = '#a07234';
  c.lineWidth = 8;
  c.strokeRect(26, 26, W - 52, H - 52);

  c.fillStyle = '#2d1c12';
  c.fillRect(26, 26, W - 52, 160);
  c.fillStyle = '#e7c68c';
  c.font = '700 22px "Noto Sans", "Segoe UI", system-ui, sans-serif';
  c.textAlign = 'center';
  c.fillText('PROGRAM BUILDER · PRIVATE FAMILY SETUP', W / 2, 82);

  c.fillStyle = '#fff9ee';
  c.font = '700 38px Georgia, "Times New Roman", serif';
  c.fillText('Encrypted Cloud Relay Setup QR', W / 2, 142);

  // Generous pure-white quiet zone so zxing-wasm decodes reliably even after WhatsApp JPEG compression
  const qrBoxSize = 540;
  const qrX = Math.round((W - qrBoxSize) / 2);
  const qrY = 230;
  c.fillStyle = '#ffffff';
  c.fillRect(qrX, qrY, qrBoxSize, qrBoxSize);
  c.strokeStyle = '#c5a265';
  c.lineWidth = 4;
  c.strokeRect(qrX, qrY, qrBoxSize, qrBoxSize);

  const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`;
  await new Promise<void>((resolveImg, rejectImg) => {
    const img = new Image();
    img.onload = () => {
      c.drawImage(img, qrX + 26, qrY + 26, qrBoxSize - 52, qrBoxSize - 52);
      resolveImg();
    };
    img.onerror = () => rejectImg(new Error('Could not render encrypted setup QR SVG.'));
    img.src = svgUrl;
  });

  c.fillStyle = '#2d1c12';
  c.font = '700 26px "Noto Sans", "Segoe UI", system-ui, sans-serif';
  c.fillText('How to Import on Dad’s or Mom’s Laptop:', W / 2, 838);

  c.fillStyle = '#4a3a2d';
  c.font = '600 22px "Noto Sans", "Segoe UI", system-ui, sans-serif';
  c.fillText('1. Open Program Builder → Settings → Live Concert Cloud Relay', W / 2, 886);
  c.fillText('2. Click “Import Encrypted Relay Setup…” and choose this image', W / 2, 924);
  c.fillText('3. Enter the spoken family passcode told over the phone', W / 2, 962);

  c.fillStyle = '#7a6450';
  c.font = '600 18px "Noto Sans", "Segoe UI", system-ui, sans-serif';
  c.fillText(
    includedVenueAndPresenter
      ? 'AES-256-GCM + scrypt encrypted · Includes Relay URL, Key & Hall Defaults'
      : 'AES-256-GCM + scrypt encrypted · Safe to share privately via WhatsApp or USB',
    W / 2,
    1022,
  );

  return canvas.toDataURL('image/png');
}

/**
 * Developer / Admin Mode Provisioning Modal:
 * Encrypts Relay URL + 256-bit Admin Secret + Max Guests (+ optional Venue/Presenter)
 * with AES-256-GCM + scrypt (fresh random salt+IV on every export) into:
 *   1. `.pbrelay` file
 *   2. 1-line `PBRELAY1....` WhatsApp text code
 *   3. Crisp 840×1080 QR Code PNG poster
 */
export function showExportRelaySetupModal(ctx: AppCtx): void {
  if (document.querySelector('[data-relay-export-modal="1"]')) return;
  const slot = el('div', { class: 'col', style: 'gap:12px', 'data-relay-export-modal': '1' },
    el('span', { class: 'muted' }, 'Loading Cloud Relay configuration…'),
  );
  let close: () => void = () => {};
  let hasSavedPass = false;
  let showPass = true;
  let passValue = '';
  let rememberPass = true;
  let includeVenuePresenter = false;
  let generated: RelaySetupExportResult | null = null;
  let busy = false;
  let errText = '';

  const renderBody = () => {
    const passIn = el('input', {
      class: 'input',
      type: showPass ? 'text' : 'password',
      style: 'flex:1;min-width:210px;font-weight:700;letter-spacing:0.03em',
      value: passValue,
      placeholder: hasSavedPass
        ? 'Leave blank to reuse your saved family passcode (or type a new one)'
        : 'e.g. beethoven-4829 (easy to speak over the phone)',
      'data-relay-export-pass': '1',
      'data-tip': 'Spoken family passcode you tell Dad or Mom verbally. Every export uses a fresh random salt & IV so reusing the same family passcode for routine updates is cryptographically safe.',
      oninput: (e: Event) => { passValue = (e.target as HTMLInputElement).value; },
    }) as HTMLInputElement;

    const venuePreview = [ctx.settings.defaultVenue?.trim(), ctx.settings.defaultPresenterName?.trim()].filter(Boolean).join(' · ');

    const doGenerate = async () => {
      if (busy) return;
      busy = true;
      errText = '';
      renderBody();
      try {
        const useSaved = !passValue.trim() && hasSavedPass;
        const res = await ctx.bridge.exportRelaySetupPack({
          passphrase: passValue.trim() || undefined,
          useSavedPassphrase: useSaved,
          rememberPassphrase: rememberPass && Boolean(passValue.trim()),
          includeVenueAndPresenter: includeVenuePresenter,
        });
        generated = res;
        hasSavedPass = res.hasSavedPassphrase;
        ctx.toast('Generated fresh AES-256-GCM encrypted relay setup pack ✓', 'ok');
      } catch (e: any) {
        errText = e?.message || 'Could not generate encrypted setup pack.';
        ctx.toast(errText, 'err');
      } finally {
        busy = false;
        renderBody();
      }
    };

    const formCard = el('section', { class: 'card col', style: 'background:var(--surface-2);gap:10px' },
      el('div', { class: 'row-between' },
        el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, '1. Spoken Family Passcode'),
        hasSavedPass
          ? el('span', { class: 'badge ok', 'data-relay-saved-pass-badge': '1' }, 'Saved in OS Keyring ✓ (1-click reuse)')
          : el('span', { class: 'badge' }, 'Private WhatsApp / USB only'),
      ),
      el('p', { class: 'muted', style: 'margin:0;font-size:0.9em' },
        'Encrypted locally with AES-256-GCM + 64 MiB scrypt and a brand-new random salt + IV every time. Keep your familiar family passcode for routine IP/secret updates, or type a brand-new one if a secret was ever compromised.',
      ),
      el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
        passIn,
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-relay-export-toggle-pass': '1',
          'data-tip': 'Show or hide the spoken passcode on your screen.',
          onclick: () => { showPass = !showPass; renderBody(); },
        }, showPass ? 'Hide' : 'Show'),
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-relay-gen-pass': '1',
          'data-tip': 'Generate an easy-to-speak classical music family passcode (for example beethoven-4829).',
          onclick: async () => {
            passValue = await ctx.bridge.generateSpokenPassphrase();
            showPass = true;
            renderBody();
          },
        }, 'Generate Spoken Passcode'),
      ),
      el('div', { class: 'row-between', style: 'gap:10px;flex-wrap:wrap' },
        el('label', {
          class: 'row',
          style: 'cursor:pointer;font-size:0.92em;gap:7px',
          'data-tip': 'Save this passcode encrypted in YOUR laptop’s OS Keyring so future regenerations take 1 click without re-typing.',
        },
          el('input', {
            type: 'checkbox',
            checked: rememberPass,
            'data-relay-remember-pass': '1',
            onchange: (e: Event) => { rememberPass = (e.target as HTMLInputElement).checked; },
          }),
          'Remember this passcode in my OS Keyring (1-click future reuse)',
        ),
        hasSavedPass && el('button', {
          type: 'button',
          class: 'btn sm danger',
          'data-relay-forget-pass': '1',
          'data-tip': 'Remove the remembered setup passcode from your OS Keyring.',
          onclick: async () => {
            const cfg = await ctx.bridge.clearSavedSetupPassphrase();
            hasSavedPass = Boolean(cfg.hasSavedSetupPassphrase);
            ctx.toast('Removed remembered setup passcode from OS Keyring.', 'info');
            renderBody();
          },
        }, 'Forget Saved Passcode'),
      ),
      el('label', {
        class: 'row',
        style: 'cursor:pointer;font-size:0.92em;gap:7px',
        'data-tip': 'Also bundle your Default Venue and Presenter Name so Dad’s and Mom’s laptops pre-fill concert hall details automatically.',
      },
        el('input', {
          type: 'checkbox',
          checked: includeVenuePresenter,
          'data-relay-include-venue': '1',
          onchange: (e: Event) => { includeVenuePresenter = (e.target as HTMLInputElement).checked; },
        }),
        venuePreview
          ? `Also include Default Venue & Presenter Name (${venuePreview})`
          : 'Also include Default Venue & Presenter Name (set in Settings → Concert Defaults)',
      ),
      errText && el('div', { class: 'badge err', style: 'align-self:flex-start' }, errText),
      el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
        el('button', {
          type: 'button',
          class: 'btn primary',
          disabled: busy,
          'data-relay-generate-pack-btn': '1',
          'data-tip': 'Encrypt your saved Relay URL and Admin Secret into a private .pbrelay file, 1-line WhatsApp code, and scannable QR PNG.',
          onclick: () => void doGenerate(),
        }, busy ? 'Encrypting…' : (generated ? 'Regenerate Fresh Encrypted Pack' : 'Generate Encrypted Setup Pack')),
      ),
    );

    const outNodes: HTMLElement[] = [formCard];
    if (generated) {
      const pack = generated;
      const qrBox = el('div', {
        style: 'width:200px;height:200px;background:#fff;padding:10px;border-radius:12px;border:2px solid var(--oak-brass);flex-shrink:0',
        'data-relay-export-qr': '1',
      });
      qrBox.innerHTML = pack.qrSvg;

      outNodes.push(
        el('section', { class: 'card col', style: 'gap:12px;border:2px solid var(--ok)', 'data-relay-export-result': '1' },
          el('div', { class: 'row-between' },
            el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, '2. Send Privately to Dad or Mom (Tell Passcode Verbally!)'),
            el('span', { class: 'badge ok' }, `${pack.payloadToken.length} chars · AES-256-GCM ✓`),
          ),
          el('div', { class: 'row', style: 'gap:16px;align-items:center;flex-wrap:wrap' },
            qrBox,
            el('div', { class: 'col', style: 'flex:1;min-width:240px;gap:8px' },
              el('p', { class: 'muted', style: 'margin:0;font-size:0.9em' },
                'Send ANY ONE of these privately via WhatsApp or USB — and tell Dad/Mom the spoken passcode over a phone call (never in the same text message!):',
              ),
              el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
                el('button', {
                  type: 'button',
                  class: 'btn primary',
                  'data-relay-export-save-file': '1',
                  'data-tip': 'Save a tiny ~450-byte encrypted .pbrelay file to send as a WhatsApp document or copy onto a USB stick.',
                  onclick: async () => {
                    const res = await ctx.bridge.saveRelaySetupPackFile(pack.fileJson, pack.suggestedFileName);
                    if (res.savedPath) ctx.toast(`Saved encrypted setup file: ${res.savedPath}`, 'ok');
                  },
                }, 'Save Setup File (.pbrelay)…'),
                el('button', {
                  type: 'button',
                  class: 'btn ok',
                  'data-relay-export-copy-qr': '1',
                  'data-tip': 'Copy a crisp 840×1080 Encrypted Setup QR Poster PNG straight to your clipboard — press Ctrl+V directly inside WhatsApp!',
                  onclick: async () => {
                    const dataUrl = await renderSetupPackQrPosterPngDataUrl(pack.qrSvg, pack.includedVenueAndPresenter);
                    await ctx.bridge.copyPngDataUrlToClipboard(dataUrl);
                    ctx.toast('Copied Encrypted Setup QR image — press Ctrl+V in WhatsApp!', 'ok');
                  },
                }, 'Copy QR Image for WhatsApp'),
                el('button', {
                  type: 'button',
                  class: 'btn sm',
                  'data-relay-export-save-qr': '1',
                  'data-tip': 'Save the 840×1080 Encrypted Setup QR Poster as a .png image file.',
                  onclick: async () => {
                    const dataUrl = await renderSetupPackQrPosterPngDataUrl(pack.qrSvg, pack.includedVenueAndPresenter);
                    const saved = await ctx.bridge.savePngDataUrlImage(dataUrl, 'Program_Builder_Relay_Setup_QR.png');
                    if (saved) ctx.toast(`Saved Encrypted Setup QR PNG: ${saved}`, 'ok');
                  },
                }, 'Save QR Image (.png)'),
                el('button', {
                  type: 'button',
                  class: 'btn sm',
                  'data-relay-export-copy-code': '1',
                  'data-tip': 'Copy the friendly WhatsApp message containing the 1-line PBRELAY1 encrypted code to paste directly into WhatsApp chat.',
                  onclick: async () => {
                    await ctx.bridge.writeClipboardText(pack.whatsappMessage);
                    ctx.toast('Copied encrypted WhatsApp setup message!', 'ok');
                  },
                }, 'Copy Encrypted WhatsApp Code'),
              ),
              el('textarea', {
                class: 'input',
                readonly: true,
                rows: 2,
                style: 'width:100%;font-family:monospace;font-size:0.78em;resize:none',
                value: pack.payloadToken,
                'data-relay-export-token': '1',
                'data-tip': 'The raw 1-line encrypted PBRELAY1 code (safe to share privately; useless without your spoken passcode).',
              }),
            ),
          ),
        ),
      );
    }

    slot.replaceChildren(...outNodes);
  };

  void ctx.bridge.getRelayConfig().then(async (cfg) => {
    hasSavedPass = Boolean(cfg.hasSavedSetupPassphrase);
    if (!cfg.relayUrl || !cfg.hasAdminSecret) {
      slot.replaceChildren(
        el('div', { class: 'card col', style: 'background:var(--surface-2);gap:10px' },
          el('strong', null, 'Save Your Relay Server Settings First'),
          el('p', { class: 'muted', style: 'margin:0' }, 'Enter and save your HTTPS Relay Server URL and 256-bit Admin Secret in Settings Section 8 before generating an encrypted setup pack for Dad or Mom.'),
        ),
      );
      return;
    }
    if (!hasSavedPass) {
      passValue = await ctx.bridge.generateSpokenPassphrase();
    }
    renderBody();
  });

  const closeBtn = el('button', {
    type: 'button',
    class: 'btn',
    'data-tip': 'Close the Encrypted Relay Setup Pack Generator.',
    onclick: () => close(),
  }, 'Done');
  close = showModal('Create / Regenerate Encrypted Relay Setup Pack (Developer Mode)', slot, [closeBtn]);
}

/**
 * Calm Normal-Mode (and Developer-Mode) Encrypted Relay Setup Import Modal:
 * Accepts .pbrelay file (click or drag-and-drop), saved QR PNG/JPG image (decoded offline via zxing-wasm),
 * OR pasted WhatsApp PBRELAY1.... text code, unlocks with the spoken family passcode, saves encrypted
 * in Windows DPAPI / OS Credential Vault, and auto-runs Test Connection!
 */
export function showImportRelaySetupModal(
  ctx: AppCtx,
  opts?: { reason?: 'unconfigured' | 'rotated401'; onImported?: () => void },
): void {
  if (document.querySelector('[data-relay-import-modal="1"]')) return;
  const slot = el('div', { class: 'col', style: 'gap:12px', 'data-relay-import-modal': '1' });
  let close: () => void = () => {};
  let rawPayload = '';
  let sourceLabel = '';
  let passphrase = '';
  let showPass = false;
  let busy = false;
  let decodingImg = false;
  let statusKind: '' | 'ok' | 'err' | 'info' = '';
  let statusText = '';

  const ingestFile = async (file: File) => {
    statusKind = '';
    statusText = '';
    const lower = (file.name || '').toLowerCase();
    const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(lower);
    if (isImage) {
      decodingImg = true;
      sourceLabel = `Reading QR code from ${file.name}…`;
      renderBody();
      try {
        const decoded = await decodeQrFromImageBlob(file);
        if (!decoded || !decoded.includes('PBRELAY1.')) {
          rawPayload = '';
          sourceLabel = '';
          statusKind = 'err';
          statusText = `No Program Builder Encrypted Relay QR code was found inside "${file.name}". Make sure you selected the full QR image.`;
        } else {
          rawPayload = decoded;
          sourceLabel = `QR image decoded ✓ (${file.name})`;
          statusKind = 'ok';
          statusText = 'Encrypted setup QR read cleanly! Now enter the spoken family passcode below.';
        }
      } catch (e: any) {
        rawPayload = '';
        sourceLabel = '';
        statusKind = 'err';
        statusText = `Could not decode QR image: ${e?.message || 'unsupported image'}`;
      } finally {
        decodingImg = false;
        renderBody();
      }
      return;
    }

    try {
      const txt = await file.text();
      if (!txt.includes('PBRELAY1.')) {
        rawPayload = '';
        sourceLabel = '';
        statusKind = 'err';
        statusText = `"${file.name}" does not contain a valid Program Builder (.pbrelay) encrypted setup code.`;
      } else {
        rawPayload = txt;
        sourceLabel = `Setup file loaded ✓ (${file.name})`;
        statusKind = 'ok';
        statusText = 'Encrypted setup file loaded! Now enter the spoken family passcode below.';
      }
    } catch (e: any) {
      statusKind = 'err';
      statusText = `Could not read "${file.name}": ${e?.message || 'read error'}`;
    }
    renderBody();
  };

  const doUnlock = async () => {
    if (busy || decodingImg) return;
    if (!rawPayload.trim()) {
      statusKind = 'err';
      statusText = 'First choose a .pbrelay file, drop a QR image, or paste the encrypted WhatsApp code.';
      renderBody();
      return;
    }
    if (!passphrase.trim()) {
      statusKind = 'err';
      statusText = 'Enter the spoken family passcode you were told over the phone.';
      renderBody();
      return;
    }
    busy = true;
    statusKind = 'info';
    statusText = 'Unlocking encrypted setup & testing Live Concert Relay connection…';
    renderBody();
    try {
      const res = await ctx.bridge.importRelaySetupPack(rawPayload, passphrase);
      ctx.settings = await ctx.bridge.getSettings();
      statusKind = res.testResult?.ok ? 'ok' : 'info';
      statusText = res.message;
      ctx.toast(res.message, res.testResult?.ok ? 'ok' : 'info');
      ctx.render();
      if (res.testResult?.ok) {
        close();
        opts?.onImported?.();
        return;
      }
    } catch (e: any) {
      statusKind = 'err';
      statusText = e?.message || 'Could not unlock setup pack.';
      ctx.toast(statusText, 'err');
    } finally {
      busy = false;
      renderBody();
    }
  };

  const renderBody = () => {
    const fileInput = el('input', {
      type: 'file',
      accept: '.pbrelay,.txt,.json,image/png,image/jpeg,image/webp',
      style: 'display:none',
      'data-relay-import-file': '1',
      onchange: (e: Event) => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (f) void ingestFile(f);
      },
    }) as HTMLInputElement;

    const dropZone = el('div', {
      class: 'card col',
      style: 'background:var(--surface-2);border:2px dashed var(--oak-brass);align-items:center;text-align:center;padding:18px 16px;gap:8px;cursor:pointer',
      'data-relay-import-dropzone': '1',
      'data-tip': 'Click or drag-and-drop either a .pbrelay setup file OR a QR Code PNG/JPG image saved from WhatsApp.',
      onclick: () => fileInput.click(),
      ondragover: (e: DragEvent) => { e.preventDefault(); dropZone.style.borderColor = 'var(--ok)'; },
      ondragleave: () => { dropZone.style.borderColor = 'var(--oak-brass)'; },
      ondrop: (e: DragEvent) => {
        e.preventDefault();
        dropZone.style.borderColor = 'var(--oak-brass)';
        const f = e.dataTransfer?.files?.[0];
        if (f) void ingestFile(f);
      },
    },
      el('strong', { style: 'font-family:var(--font-serif);font-size:1.06em' },
        decodingImg ? 'Reading QR Code Image…' : (sourceLabel || 'Step 1: Drop or Choose Setup File (.pbrelay) or QR Image (.png / .jpg)'),
      ),
      el('span', { class: 'muted', style: 'font-size:0.9em' },
        'Works 100% offline — choose the .pbrelay file or QR photo your son sent via WhatsApp or USB.',
      ),
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-relay-import-browse-btn': '1',
        'data-tip': 'Browse your computer to select a .pbrelay encrypted setup file or a saved QR code image.',
        onclick: (e: Event) => { e.stopPropagation(); fileInput.click(); },
      }, 'Choose .pbrelay File or QR Image…'),
      fileInput,
    );

    const pasteBox = el('textarea', {
      class: 'input',
      rows: 2,
      style: 'width:100%;font-family:monospace;font-size:0.84em;resize:vertical',
      placeholder: '…or paste the WhatsApp message containing PBRELAY1.… right here',
      value: sourceLabel ? '' : rawPayload,
      'data-relay-import-paste': '1',
      'data-tip': 'Paste the encrypted WhatsApp setup message (starting with or containing PBRELAY1.…) directly here.',
      oninput: (e: Event) => {
        rawPayload = (e.target as HTMLTextAreaElement).value;
        sourceLabel = '';
      },
    }) as HTMLTextAreaElement;

    const passInput = el('input', {
      class: 'input',
      type: showPass ? 'text' : 'password',
      style: 'flex:1;min-width:200px;font-size:1.05em;font-weight:700',
      placeholder: 'Enter the spoken family passcode',
      value: passphrase,
      'data-relay-import-passphrase': '1',
      'data-tip': 'Type the spoken family passcode your son told you over the phone to decrypt and activate your Cloud Relay.',
      oninput: (e: Event) => { passphrase = (e.target as HTMLInputElement).value; },
      onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') void doUnlock(); },
    }) as HTMLInputElement;

    slot.replaceChildren(
      ...(opts?.reason === 'rotated401'
        ? [el('div', {
            class: 'card',
            style: 'background:var(--warn-bg);border:1.5px solid var(--warn);padding:10px 12px',
          }, el('strong', null, 'Security Key Updated: '), 'Import the new Setup Pack from your family admin to reconnect automatically.')]
        : []),
      dropZone,
      el('label', { class: 'col', style: 'gap:4px' },
        el('strong', { style: 'font-size:0.92em' }, 'Or Paste Encrypted WhatsApp Code:'),
        pasteBox,
      ),
      el('div', { class: 'col', style: 'gap:6px' },
        el('strong', { style: 'font-size:0.96em' }, 'Step 2: Enter Spoken Family Passcode'),
        el('div', { class: 'row', style: 'gap:8px' },
          passInput,
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-relay-import-toggle-pass': '1',
            'data-tip': 'Show or hide the passcode characters while typing.',
            onclick: () => { showPass = !showPass; renderBody(); },
          }, showPass ? 'Hide' : 'Show'),
        ),
      ),
      ...(statusText
        ? [el('div', {
            class: `badge ${statusKind === 'ok' ? 'ok' : statusKind === 'err' ? 'err' : ''}`,
            style: 'align-self:flex-start;white-space:normal;border-radius:10px;padding:7px 12px',
            'data-relay-import-status': '1',
          }, statusText)]
        : []),
      el('div', { class: 'row-between', style: 'margin-top:4px;gap:10px' },
        el('span', { class: 'muted', style: 'font-size:0.86em' },
          ctx.isPortablePlayer
            ? 'Kept strictly in memory for this concert — wiped automatically when you quit!'
            : 'Saved encrypted in your laptop’s Credential Vault — only needed once!',
        ),
        el('button', {
          type: 'button',
          class: 'btn ok',
          disabled: busy || decodingImg,
          'data-relay-import-submit': '1',
          'data-tip': ctx.isPortablePlayer
            ? 'Decrypt the setup pack with your spoken passcode into memory and connect to your Cloud Concert Relay.'
            : 'Decrypt the setup pack with your spoken passcode, save securely on this laptop, and verify the live relay connection.',
          onclick: () => void doUnlock(),
        }, busy ? 'Unlocking & Testing…' : 'Unlock & Connect Relay'),
      ),
    );
  };

  renderBody();
  const cancelBtn = el('button', {
    type: 'button',
    class: 'btn',
    'data-tip': 'Close without changing saved relay settings.',
    onclick: () => close(),
  }, 'Cancel');
  close = showModal(
    opts?.reason === 'rotated401' ? 'Update Encrypted Cloud Relay Setup' : 'Import Encrypted Cloud Relay Setup',
    slot,
    [cancelBtn],
  );
}

/**
 * 100% PROJECTOR-SAFE Audience Live Cards QR Modal.
 * NEVER renders Dad's private Operator QR, URL, or 6-digit PIN anywhere in the DOM!
 */
export function showAudienceQrModal(ctx: AppCtx, opts?: { onPrepared?: (prep: RelayRoomPrepared) => void }): void {
  if (document.querySelector('[data-audience-qr-modal="1"]')) return;
  const loaded = ctx.loaded;
  if (!loaded) {
    ctx.toast('Open a concert program first.', 'info');
    return;
  }

  const slot = el('div', { class: 'col', style: 'gap:12px', 'data-audience-qr-modal': '1', 'data-relay-qr-modal': '1' },
    el('span', { class: 'muted' }, 'Preparing projector-safe Audience Live Cards QR…'),
  );
  let close: () => void = () => {};
  let lastPrepared: RelayRoomPrepared | null = null;
  let busy = false;

  const renderAudienceView = (defaultMax: number) => {
    const project = ctx.loaded!.project;
    const existing = project.relayRoom;
    const lockedJoins = Boolean(lastPrepared?.lockedNewJoins ?? existing?.lockedNewJoins);
    const countdownText = formatLocalUpcomingCountdown(project.eventDate, project.eventTime);

    const maxIn = el('input', {
      class: 'input',
      type: 'number',
      min: 5,
      max: 200,
      style: 'width:88px',
      value: String(lastPrepared?.maxAudience ?? existing?.maxAudience ?? defaultMax),
      'data-relay-modal-max': '1',
      'data-tip': 'Maximum simultaneous audience guests allowed to view Live Concert Cards for this concert (5–200, default 50).',
    }) as HTMLInputElement;
    const codeIn = el('input', {
      class: 'input',
      style: 'width:128px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700',
      maxlength: 12,
      placeholder: 'Auto (4 digits)',
      value: lastPrepared?.guestCode ?? existing?.guestCode ?? '',
      'data-relay-modal-code': '1',
      'data-tip': 'Short 4–12 character Guest Access Code that audience members enter after scanning the Audience QR code.',
    }) as HTMLInputElement;

    const statusLine = el('div', { class: 'muted', style: 'font-size:0.9em', 'data-relay-sync-summary': '1' },
      lastPrepared
        ? (lastPrepared.uploadedAssetsCount > 0
            ? `Projector-safe Audience QR ready ✓ · Synced ${lastPrepared.uploadedAssetsCount} compressed card photo${lastPrepared.uploadedAssetsCount === 1 ? '' : 's'} (${Math.max(1, Math.round(lastPrepared.uploadedAssetsBytes / 1024))} KB).`
            : 'Projector-safe Audience QR ready ✓ · All Concert Card photos cached on your relay (0 KB extra data).')
        : 'Click "Prepare Audience QR Now" to reserve this concert’s unique QR code and push compressed Concert Card photos.',
    );

    const runPrepare = async (extra?: { regenerateGuestCode?: boolean; regenerateBoth?: boolean }) => {
      if (busy || !ctx.loaded) return;
      busy = true;
      statusLine.textContent = 'Reserving concert room & syncing compressed Concert Card photos…';
      try {
        const res = await ctx.bridge.prepareRelayRoom(ctx.loaded.dir, ctx.loaded.project, {
          maxAudience: Math.max(5, Math.min(200, Math.round(Number(maxIn.value) || defaultMax))),
          ...(codeIn.value.trim() && !extra?.regenerateGuestCode && !extra?.regenerateBoth ? { guestCode: codeIn.value.trim() } : {}),
          ...extra,
        });
        ctx.loaded = res.state;
        lastPrepared = res.prepared;
        opts?.onPrepared?.(res.prepared);
        ctx.toast(
          extra?.regenerateBoth
            ? `Regenerated BOTH codes (New Audience Code ${res.prepared.guestCode} + new Dad PIN) — older devices disconnected!`
            : extra?.regenerateGuestCode
              ? `Generated new Audience Access Code (${res.prepared.guestCode})!`
              : `Audience Live Cards QR ready (max ${res.prepared.maxAudience} guests)!`,
          'ok',
        );
        ctx.render();
        renderAudienceView(defaultMax);
      } catch (e: any) {
        statusLine.textContent = e?.message || 'Could not contact Concert Relay server.';
        ctx.toast(e?.message || 'Could not prepare Audience QR.', 'err');
      } finally {
        busy = false;
      }
    };

    const toggleJoinLock = async () => {
      if (busy || !ctx.loaded || !ctx.loaded.project.relayRoom) return;
      busy = true;
      try {
        const nextLock = !lockedJoins;
        const res = await ctx.bridge.setRelayJoinLock(ctx.loaded.dir, ctx.loaded.project, nextLock);
        ctx.loaded = res.state;
        if (lastPrepared) lastPrepared = { ...lastPrepared, lockedNewJoins: res.lockedNewJoins };
        ctx.toast(
          res.lockedNewJoins
            ? 'Locked new guest joins — currently seated guests stay connected!'
            : 'Unlocked guest joins — new guests can scan & join again.',
          'ok',
        );
        ctx.render();
        renderAudienceView(defaultMax);
      } catch (e: any) {
        ctx.toast(e?.message || 'Could not update Lock New Guest Joins.', 'err');
      } finally {
        busy = false;
      }
    };

    const qrSection = el('div', { class: 'col', style: 'gap:10px' });
    if (lastPrepared) {
      const prep = lastPrepared;
      const audQrHost = el('div', {
        style: 'width:240px;height:240px;margin:4px auto;background:#fff;padding:10px;border-radius:14px;border:2px solid var(--oak-brass)',
        'data-relay-audience-qr': '1',
      });
      audQrHost.innerHTML = prep.audienceQrSvg;

      qrSection.append(
        el('section', { class: 'card col', style: 'background:var(--surface-2);gap:10px;align-items:center;text-align:center' },
          el('div', { class: 'row', style: 'justify-content:center;flex-wrap:wrap;gap:8px' },
            el('span', { class: 'badge ok' }, `Projector-Safe · Audience ONLY (Max ${prep.maxAudience})`),
            el('span', { class: 'badge', 'data-relay-live-counts': '1' }, `${prep.audienceCount} / ${prep.maxAudience} Guests · ${prep.operatorCount} Operator`),
            ...(countdownText ? [el('span', { class: 'badge' }, countdownText)] : []),
            ...(lockedJoins ? [el('span', { class: 'badge err' }, '🔒 New Joins Locked')] : []),
          ),
          el('strong', { style: 'font-family:var(--font-serif);font-size:1.22em' }, 'Scan to Follow Live Concert Cards (Zero Video / Audio)'),
          audQrHost,
          el('div', { style: 'padding:8px 22px;border-radius:12px;background:var(--surface);border:2px solid var(--oak-brass)' },
            el('div', { class: 'muted', style: 'font-size:0.84em;text-transform:uppercase;letter-spacing:0.1em' }, 'Guest Access Code'),
            el('strong', { style: 'font-size:2em;letter-spacing:0.22em;color:var(--accent)', 'data-relay-guest-code': '1' }, prep.guestCode),
          ),
          el('div', { class: 'muted', style: 'font-size:0.88em;word-break:break-all', 'data-relay-audience-url': '1' }, prep.audienceUrl),
          el('div', { class: 'row', style: 'justify-content:center;flex-wrap:wrap;gap:8px;margin-top:4px' },
            el('button', {
              type: 'button',
              class: 'btn primary',
              'data-audience-copy-png': '1',
              'data-tip': 'Copy a ready-to-paste PNG poster image (Concert Title + QR Code + Guest Access Code) straight to your clipboard — press Ctrl+V directly inside WhatsApp!',
              onclick: async () => {
                try {
                  const dataUrl = await renderAudienceQrPosterPngDataUrl(project, prep);
                  await ctx.bridge.copyPngDataUrlToClipboard(dataUrl);
                  ctx.toast('Copied Audience QR Poster Image! Press Ctrl+V directly inside WhatsApp to send.', 'ok');
                } catch (e: any) {
                  ctx.toast(e?.message || 'Could not copy QR image.', 'err');
                }
              },
            }, 'Copy QR Image for WhatsApp'),
            el('button', {
              type: 'button',
              class: 'btn',
              'data-relay-copy-wa': '1',
              'data-tip': 'Copy a complete WhatsApp text invitation with the Concert Title, Date, Venue, clickable Live Cards Link, and Guest Access Code.',
              onclick: async () => {
                await ctx.bridge.writeClipboardText(prep.whatsappInviteText);
                ctx.toast('Copied WhatsApp Text + Link + Access Code!', 'ok');
              },
            }, 'Copy WhatsApp Text + Link + Code'),
            el('button', {
              type: 'button',
              class: 'btn',
              'data-audience-save-png': '1',
              'data-tip': 'Save the Audience QR Poster Card as a universal .png image (ready for WhatsApp, email, or slides).',
              onclick: async () => {
                try {
                  const dataUrl = await renderAudienceQrPosterPngDataUrl(project, prep);
                  const p = await ctx.bridge.savePngDataUrlImage(dataUrl, `${project.title}_Audience_QR`);
                  if (p) ctx.toast(`Saved Audience QR PNG to ${p}`, 'ok');
                } catch (e: any) {
                  ctx.toast(e?.message || 'Could not save QR PNG.', 'err');
                }
              },
            }, 'Save QR Image (.png)'),
            el('button', {
              type: 'button',
              class: 'btn',
              'data-audience-print-flyer': '1',
              'data-tip': 'Print a large-print A4 Concert Hall Door Flyer with the Audience QR Code and Guest Access Code (also saves Audience_Live_Cards_QR_Flyer.pdf).',
              onclick: async () => {
                const r = await ctx.bridge.printAudienceRelayFlyer(ctx.loaded!.dir, ctx.loaded!.project, prep);
                if (r.printed) ctx.toast('Sent Audience QR Door Flyer to printer!', 'ok');
              },
            }, 'Print Door Flyer'),
          ),
        ),
      );
    }

    slot.replaceChildren(
      qrSection,
      el('div', { class: 'card col', style: 'background:var(--surface-2);gap:10px' },
        el('div', { class: 'row', style: 'flex-wrap:wrap;gap:10px;align-items:flex-end' },
          el('label', { class: 'col', style: 'gap:4px' },
            el('strong', { style: 'font-size:0.88em' }, 'Max Guests:'),
            maxIn,
          ),
          el('label', { class: 'col', style: 'gap:4px' },
            el('strong', { style: 'font-size:0.88em' }, 'Guest Code:'),
            codeIn,
          ),
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-relay-prepare-btn': '1',
            'data-tip': 'Save updated guest count or access code and re-sync compressed Concert Card photos.',
            onclick: () => void runPrepare(),
          }, lastPrepared ? 'Update & Re-Sync Cards' : 'Prepare Audience QR Now'),
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-relay-new-guest-code': '1',
            'data-tip': 'Generate a fresh 4-digit Guest Access Code (disconnects guest phones using the old code).',
            onclick: () => void runPrepare({ regenerateGuestCode: true }),
          }, 'New Guest Code'),
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-relay-rotate-both': '1',
            'data-tip': 'Generate brand-new random codes for BOTH Audience Guests and Dad’s Operator Remote at once, immediately disconnecting all older phones.',
            onclick: () => void runPrepare({ regenerateBoth: true }),
          }, 'Regenerate Both Codes'),
          ...(lastPrepared
            ? [el('button', {
                type: 'button',
                class: `btn sm ${lockedJoins ? 'ok' : ''}`,
                'data-relay-lock-joins': '1',
                'data-tip': lockedJoins
                  ? 'Unlock guest joins so new audience members can scan and join again.'
                  : 'Emergency freeze: block any brand-new guests from signing in while keeping all currently seated guests connected live!',
                onclick: () => void toggleJoinLock(),
              }, lockedJoins ? '🔓 Unlock New Joins' : '🔒 Lock New Guest Joins')]
            : []),
        ),
        statusLine,
      ),
      ...(lastPrepared
        ? [el('div', { class: 'row-between', style: 'padding-top:2px;flex-wrap:wrap;gap:8px' },
            el('span', { class: 'muted', style: 'font-size:0.85em' }, `Auto-concludes ${new Date(lastPrepared.expiresAt).toLocaleString()} (stale scans show "This Concert Has Concluded" for 90 days).`),
            el('button', {
              type: 'button',
              class: 'btn sm danger',
              'data-relay-conclude-room': '1',
              'data-relay-end-room': '1',
              'data-tip': 'Mark this concert Concluded right now: flips all guest phones to "Thank You for Attending!", deletes photos & PINs, and ensures any stale future QR scan explains this concert is over.',
              onclick: async () => {
                if (!ctx.loaded) return;
                if (!await ctx.confirm(
                  'End Concert & Mark Concluded?',
                  `This immediately transitions all connected phones to a warm "Thank you for attending ${ctx.loaded.project.title}!" farewell screen, wipes cached photos and PINs, and marks this concert’s QR codes as Concluded for 90 days so stale scans clearly say the concert is over.`,
                  'End Concert (Mark Concluded)',
                  true,
                )) return;
                const res = await ctx.bridge.concludeRelayRoom(ctx.loaded.dir, ctx.loaded.project);
                ctx.loaded = res.state;
                lastPrepared = null;
                ctx.toast('Concert marked Concluded — all phones notified & stale QR codes locked!', 'info');
                ctx.render();
                renderAudienceView(defaultMax);
              },
            }, 'End Concert (Mark Concluded)'),
          )]
        : []),
    );
  };

  void ctx.bridge.getRelayConfig().then(async (cfg) => {
    if (!cfg.relayUrl || !cfg.hasAdminSecret) {
      slot.replaceChildren(
        renderRelayNotConfiguredPanel(ctx, close, {
          onImported: () => ctx.openAudienceQrModal(opts),
        }),
      );
      return;
    }
    renderAudienceView(cfg.defaultMaxAudience);
    try {
      const res = await ctx.bridge.prepareRelayRoom(loaded.dir, loaded.project);
      ctx.loaded = res.state;
      lastPrepared = res.prepared;
      opts?.onPrepared?.(res.prepared);
      ctx.render();
      renderAudienceView(cfg.defaultMaxAudience);
    } catch (e: any) {
      const msg = String(e?.message || '');
      if (/RELAY_401|401/i.test(msg)) {
        slot.replaceChildren(
          renderRelay401Panel(ctx, close, () => ctx.openAudienceQrModal(opts)),
        );
        return;
      }
      const s = slot.querySelector('[data-relay-sync-summary]') as HTMLElement | null;
      if (s) s.textContent = msg || 'Could not reach Concert Relay server — click Prepare Audience QR Now to retry.';
    }
  });

  const closeBtn = el('button', {
    type: 'button',
    class: 'btn primary',
    'data-tip': 'Close the Audience Live Cards QR window.',
    onclick: () => close(),
  }, 'Done');
  close = showModal(`Audience Live Cards QR — ${loaded.project.title}`, slot, [closeBtn]);
}

/**
 * STRICTLY PRIVATE Dad / Operator Phone Remote Modal.
 * Opens shielded behind a Projector-Safety Privacy Curtain so accidental clicks while mirroring
 * to a concert-hall projector NEVER expose Dad's Operator QR or 6-digit PIN!
 */
export function showOperatorRemoteModal(ctx: AppCtx, opts?: { onPrepared?: (prep: RelayRoomPrepared) => void }): void {
  if (document.querySelector('[data-operator-qr-modal="1"]')) return;
  const loaded = ctx.loaded;
  if (!loaded) {
    ctx.toast('Open a concert program first.', 'info');
    return;
  }

  const slot = el('div', { class: 'col', style: 'gap:12px', 'data-operator-qr-modal': '1' },
    el('span', { class: 'muted' }, 'Checking Live Concert Cloud Relay configuration…'),
  );
  let close: () => void = () => {};
  let lastPrepared: RelayRoomPrepared | null = null;
  let revealed = false;
  let busy = false;

  const renderOperatorView = () => {
    const project = ctx.loaded!.project;
    const countdownText = formatLocalUpcomingCountdown(project.eventDate, project.eventTime);

    if (!revealed) {
      slot.replaceChildren(
        el('section', {
          class: 'card col',
          style: 'background:var(--surface-2);border:2px solid var(--accent);gap:14px;align-items:center;text-align:center;padding:24px 20px',
          'data-operator-privacy-curtain': '1',
        },
          el('span', { class: 'badge err' }, '🔒 PRIVATE — KEEP OFF CONCERT HALL PROJECTOR'),
          el('strong', { style: 'font-family:var(--font-serif);font-size:1.3em' }, 'Dad’s Private Operator Phone Remote Is Shielded'),
          el('p', { class: 'muted', style: 'margin:0;max-width:520px;line-height:1.55' },
            'Before revealing Dad’s QR code and private 6-digit Operator PIN, make sure the audience hall projector is blanked or disconnected so guests cannot photograph your concert controls. (Use the separate “Audience QR” button to share with guests safely!)',
          ),
          ...(countdownText ? [el('span', { class: 'badge' }, `${project.title} · ${countdownText}`)] : []),
          el('button', {
            type: 'button',
            class: 'btn primary',
            'data-operator-reveal-btn': '1',
            'data-tip': 'Confirm the audience projector is off/hidden and reveal Dad’s private Operator Phone Remote QR code and 6-digit PIN.',
            onclick: () => {
              revealed = true;
              renderOperatorView();
            },
          }, 'Reveal Dad’s QR & 6-Digit PIN'),
        ),
      );
      return;
    }

    if (!lastPrepared) {
      slot.replaceChildren(
        el('div', { class: 'card col', style: 'background:var(--surface-2);gap:10px;align-items:center;text-align:center' },
          el('span', { class: 'muted' }, 'Connecting to your Cloud Relay server to prepare Dad’s Operator QR & PIN…'),
        ),
      );
      return;
    }

    const prep = lastPrepared;
    const opQrHost = el('div', {
      style: 'width:220px;height:220px;margin:4px auto;background:#fff;padding:10px;border-radius:14px;border:2px solid var(--accent)',
      'data-relay-operator-qr': '1',
    });
    opQrHost.innerHTML = prep.operatorQrSvg;

    const runRotate = async (extra: { regenerateOperatorPin?: boolean; regenerateBoth?: boolean }) => {
      if (busy || !ctx.loaded) return;
      busy = true;
      try {
        const res = await ctx.bridge.prepareRelayRoom(ctx.loaded.dir, ctx.loaded.project, extra);
        ctx.loaded = res.state;
        lastPrepared = res.prepared;
        opts?.onPrepared?.(res.prepared);
        ctx.toast(
          extra.regenerateBoth
            ? `Regenerated BOTH codes (New PIN ${res.prepared.operatorPin} + Guest Code ${res.prepared.guestCode}) — older phones disconnected!`
            : `Generated new 6-digit Operator PIN (${res.prepared.operatorPin}) — older operator phone disconnected!`,
          'ok',
        );
        ctx.render();
        renderOperatorView();
      } catch (e: any) {
        ctx.toast(e?.message || 'Could not regenerate Operator PIN.', 'err');
      } finally {
        busy = false;
      }
    };

    slot.replaceChildren(
      el('section', { class: 'card col', style: 'background:var(--surface-2);border:2px solid var(--accent);gap:10px;align-items:center;text-align:center' },
        el('div', { class: 'row', style: 'justify-content:center;flex-wrap:wrap;gap:8px' },
          el('span', { class: 'badge err' }, 'PRIVATE — DAD / OPERATOR ONLY'),
          el('span', { class: 'badge' }, '1 Active Operator Phone (Seamless Takeover)'),
          ...(countdownText ? [el('span', { class: 'badge' }, countdownText)] : []),
        ),
        el('strong', { style: 'font-family:var(--font-serif);font-size:1.18em' }, 'Full 1:1 Concert Mode Phone Remote'),
        opQrHost,
        el('div', { style: 'padding:8px 22px;border-radius:12px;background:var(--surface);border:2px solid var(--accent)' },
          el('div', { class: 'muted', style: 'font-size:0.84em;text-transform:uppercase;letter-spacing:0.1em' }, 'Private 6-Digit Operator PIN'),
          el('strong', { style: 'font-size:1.9em;letter-spacing:0.18em;color:var(--ink)', 'data-relay-operator-pin': '1' }, `${prep.operatorPin.slice(0, 3)}-${prep.operatorPin.slice(3)}`),
        ),
        el('div', { class: 'muted', style: 'font-size:0.85em;word-break:break-all', 'data-relay-operator-url': '1' }, prep.operatorUrl),
        el('span', { class: 'muted', style: 'font-size:0.86em;max-width:520px' }, 'Controls PLAY, PAUSE, Black Screen, Full Screen, Side Card, Next/Prev, Speaking Notes & Jump over mobile data. Only 1 Operator phone is active at a time (if Dad’s battery dies, a backup phone with this PIN takes over cleanly).'),
        el('div', { class: 'row', style: 'justify-content:center;flex-wrap:wrap;gap:8px;margin-top:4px' },
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-relay-rotate-pin': '1',
            'data-tip': 'Generate a brand-new 6-digit Operator PIN and immediately disconnect any phone using the previous PIN.',
            onclick: () => void runRotate({ regenerateOperatorPin: true }),
          }, 'Regenerate Operator PIN'),
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-relay-rotate-both': '1',
            'data-tip': 'Generate fresh random codes for BOTH Dad’s Operator Remote and Audience Guests at once.',
            onclick: () => void runRotate({ regenerateBoth: true }),
          }, 'Regenerate Both Codes'),
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-operator-copy-link': '1',
            'data-tip': 'Copy Dad’s private Operator Remote link and 6-digit PIN to clipboard.',
            onclick: async () => {
              await ctx.bridge.writeClipboardText(`${prep.operatorUrl}\nOperator PIN: ${prep.operatorPin}`);
              ctx.toast('Copied private Operator Remote link & 6-digit PIN.', 'ok');
            },
          }, 'Copy Private Link & PIN'),
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Immediately re-hide Dad’s QR code and 6-digit PIN behind the projector-safety curtain.',
            onclick: () => {
              revealed = false;
              renderOperatorView();
            },
          }, 'Hide Again'),
        ),
      ),
    );
  };

  void ctx.bridge.getRelayConfig().then(async (cfg) => {
    if (!cfg.relayUrl || !cfg.hasAdminSecret) {
      slot.replaceChildren(
        renderRelayNotConfiguredPanel(ctx, close, {
          onImported: () => ctx.openOperatorRemoteModal(opts),
        }),
      );
      return;
    }
    renderOperatorView();
    try {
      const res = await ctx.bridge.prepareRelayRoom(loaded.dir, loaded.project);
      ctx.loaded = res.state;
      lastPrepared = res.prepared;
      opts?.onPrepared?.(res.prepared);
      ctx.render();
      if (revealed) renderOperatorView();
    } catch (e: any) {
      const msg = String(e?.message || '');
      if (/RELAY_401|401/i.test(msg)) {
        slot.replaceChildren(
          renderRelay401Panel(ctx, close, () => ctx.openOperatorRemoteModal(opts)),
        );
        return;
      }
      ctx.toast(msg || 'Could not reach Concert Relay server.', 'err');
    }
  });

  const closeBtn = el('button', {
    type: 'button',
    class: 'btn primary',
    'data-tip': 'Close Dad’s Private Operator Remote dialog.',
    onclick: () => close(),
  }, 'Done');
  close = showModal(`Private Dad Operator Remote — ${loaded.project.title}`, slot, [closeBtn]);
}

/** Backward-compatible alias opening the projector-safe Audience Live Cards QR dialog. */
export function showRelayQrsModal(ctx: AppCtx, opts?: { onPrepared?: () => void }): void {
  showAudienceQrModal(ctx, opts ? { onPrepared: () => opts.onPrepared?.() } : undefined);
}

function fmtBytesCompact(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes >= 1024 ** 3) return `${(bytes / (1024 ** 3)).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / (1024 ** 2)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/**
 * Unified "Export Portable Concert Player (Zero-Install Concert Mode)" delivery wizard:
 * - Target OS: Windows (.exe), Linux (.AppImage), or Both (sharing ONE concert/ media folder).
 * - Destination: USB Drive (auto-detect + safe wipe guard + smart incremental re-sync), Folder on This PC,
 *   or Streaming ZIP64 (.zip supporting >4 GB concerts).
 * - Optional Pre-bundled Encrypted PBRELAY1 ciphertext (spoken passcode still required at the hall!)
 *   + Optional Printable_Handouts/ PDFs.
 */
export function showPortablePlayerExportModal(ctx: AppCtx): void {
  const loaded = ctx.loaded;
  if (!loaded) {
    ctx.toast('Open a concert program first.', 'info');
    return;
  }
  const project = loaded.project;
  const defaultFolderName = `${project.eventDate || todayIsoDate()} - ${(project.title || 'Concert_Program').replace(/[<>:"/\\|?*]+/g, ' ').trim().slice(0, 48)} (Portable Player)`.trim();

  let wantWin = true;
  let wantLinux = ctx.bridge.platform === 'linux';
  let destination: PortablePlayerDestination = 'usb';
  let targetPath = '';
  let subfolderName = defaultFolderName;
  let useUsbSubfolder = true;
  let wipeUsbFirst = false;
  let prebundleRelay = false;
  let showCustomRelayBox = false;
  let customRelayRaw = '';
  let includeHandouts = true;

  let rtStatus: PortablePlayerRuntimeStatus | null = null;
  let drives: RemovableDrive[] = [];
  let usbSummary: UsbTargetSummary | null = null;
  let estimate: PortablePlayerExportEstimate | null = null;
  let busy = false;
  let exportedDestPath = '';

  const currentTargetOs = (): PortablePlayerTargetOs => {
    if (wantWin && wantLinux) return 'both';
    return wantLinux ? 'linux' : 'win';
  };

  const slot = el('div', { class: 'col', style: 'gap:12px', 'data-portable-export-modal': '1' });
  const progSlot = el('div');

  const refreshEstimate = async () => {
    try {
      estimate = await ctx.bridge.estimatePortablePlayerExport(loaded.dir, project, {
        targetOs: currentTargetOs(),
        targetPath: targetPath || undefined,
      });
    } catch {
      estimate = null;
    }
    renderModalBody();
  };

  const selectDestinationPath = async (p: string) => {
    targetPath = p;
    if (destination === 'usb' && p) {
      try {
        usbSummary = await ctx.bridge.inspectUsbTarget(p, loaded.dir);
        if (!usbSummary.canWipe) wipeUsbFirst = false;
      } catch {
        usbSummary = null;
      }
    } else {
      usbSummary = null;
    }
    await refreshEstimate();
  };

  const renderModalBody = () => {
    const winBadge = rtStatus?.win.cached
      ? el('span', { class: 'badge ok', style: 'font-size:0.78em' }, `Cached offline ✓ (${fmtBytesCompact(rtStatus.win.sizeBytes)})`)
      : el('span', { class: 'badge', style: 'font-size:0.78em' }, 'Downloads ~110 MB once & caches');
    const linuxBadge = rtStatus?.linux.cached
      ? el('span', { class: 'badge ok', style: 'font-size:0.78em' }, `Cached offline ✓ (${fmtBytesCompact(rtStatus.linux.sizeBytes)})`)
      : el('span', { class: 'badge', style: 'font-size:0.78em' }, 'Downloads ~110 MB once & caches');

    const spaceLine = estimate
      ? el('div', {
          class: `badge ${estimate.hasEnoughSpace === false ? 'err' : 'ok'}`,
          style: 'white-space:normal;border-radius:8px;padding:7px 11px;align-self:stretch',
          'data-portable-estimate-badge': '1',
        },
        `Estimated Bundle: ${fmtBytesCompact(estimate.estimatedTotalBytes)} `
        + `(Player ${fmtBytesCompact(estimate.runtimeBytes)} + ${estimate.concertFileCount} concert files ${fmtBytesCompact(estimate.concertMediaBytes)})`
        + (estimate.freeBytes !== undefined
          ? `  •  Free space at destination: ${fmtBytesCompact(estimate.freeBytes)}${estimate.hasEnoughSpace === false ? ' ⚠ Not enough space!' : ' ✓'}`
          : ''),
      )
      : null;

    const usbDriveChips = destination === 'usb'
      ? el('div', { class: 'col', style: 'gap:6px' },
          drives.length > 0
            ? el('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' },
                el('strong', { style: 'font-size:0.88em' }, 'Detected USB Drives:'),
                ...drives.map((d) =>
                  el('button', {
                    type: 'button',
                    class: `btn sm ${targetPath === d.path ? 'primary' : ''}`,
                    'data-portable-drive-chip': d.path,
                    'data-tip': `Select USB drive "${d.label}" (${d.path}) as the Portable Concert Player destination.`,
                    onclick: () => void selectDestinationPath(d.path),
                  }, d.label),
                ),
              )
            : el('span', { class: 'muted', style: 'font-size:0.88em' }, 'No removable USB drive detected automatically — plug in a USB stick or click "Choose USB / Drive…" below.'),
        )
      : null;

    const destPathInput = el('input', {
      type: 'text',
      class: 'input',
      style: 'flex:1;min-width:220px',
      value: targetPath,
      readonly: true,
      placeholder: destination === 'zip'
        ? 'Click "Choose .zip File Location…" to pick where to save'
        : destination === 'usb'
          ? 'Select a USB drive above or click "Choose USB / Drive…"'
          : 'Click "Choose Parent Folder…" on this computer',
      'data-portable-target-path': '1',
      'data-tip': 'Selected destination path for the Portable Concert Player bundle.',
    });

    const browseBtn = el('button', {
      type: 'button',
      class: 'btn primary',
      'data-portable-browse-btn': '1',
      'data-tip': destination === 'zip'
        ? 'Choose where to save the streaming ZIP64 Portable Concert Player archive (.zip).'
        : destination === 'usb'
          ? 'Browse to select your plugged-in USB stick.'
          : 'Choose the parent folder on your hard disk where the Portable Concert folder will be created.',
      onclick: async () => {
        if (destination === 'zip') {
          const p = await ctx.bridge.choosePortableZipSavePath(`${defaultFolderName}.zip`);
          if (p) await selectDestinationPath(p);
        } else {
          const p = await ctx.bridge.chooseExportFolder();
          if (p) await selectDestinationPath(p);
        }
      },
    }, destination === 'zip' ? 'Choose .zip Location…' : destination === 'usb' ? 'Choose USB / Drive…' : 'Choose Parent Folder…');

    const subInput = el('input', {
      type: 'text',
      class: 'input',
      style: 'flex:1;min-width:200px',
      value: subfolderName,
      'data-portable-subfolder': '1',
      'data-tip': 'Folder name created for this Portable Concert Player bundle (keeps the launchers and concert/ folder neatly together).',
      oninput: (e: Event) => { subfolderName = (e.target as HTMLInputElement).value; },
    });

    const usbExtraControls = destination === 'usb'
      ? el('div', { class: 'col', style: 'gap:8px;padding:10px 12px;border-radius:8px;background:var(--surface);border:1px solid var(--border)' },
          el('div', { class: 'row', style: 'gap:12px;flex-wrap:wrap' },
            el('label', {
              class: 'row',
              style: 'cursor:pointer;font-weight:700',
              'data-tip': 'Creates a neat dated subfolder on the USB drive (recommended — supports instant smart re-sync on updates!).',
            },
              el('input', {
                type: 'radio',
                name: 'pb_portable_usb_place',
                checked: useUsbSubfolder,
                onchange: () => { useUsbSubfolder = true; renderModalBody(); },
              }),
              'Put in a dated folder on USB (Recommended)',
            ),
            el('label', {
              class: 'row',
              style: 'cursor:pointer',
              'data-tip': 'Places Play_Concert launchers and concert/ directly in the USB root directory.',
            },
              el('input', {
                type: 'radio',
                name: 'pb_portable_usb_place',
                checked: !useUsbSubfolder,
                onchange: () => { useUsbSubfolder = false; renderModalBody(); },
              }),
              'Put directly in USB root',
            ),
          ),
          useUsbSubfolder && el('div', { class: 'row', style: 'gap:8px' },
            el('strong', { style: 'font-size:0.88em' }, 'USB Folder Name:'),
            subInput,
          ),
          el('label', {
            class: 'row',
            style: 'cursor:pointer;font-size:0.9em',
            'data-tip': 'Optional: permanently erase old non-system files on the USB drive first before copying this concert (safe guard blocks system/home folders and asks for confirmation).',
          },
            el('input', {
              type: 'checkbox',
              'data-portable-usb-wipe': '1',
              checked: wipeUsbFirst,
              disabled: usbSummary ? !usbSummary.canWipe : false,
              onchange: (e: Event) => { wipeUsbFirst = (e.target as HTMLInputElement).checked; renderModalBody(); },
            }),
            'Clear existing files on USB drive first (unchecked = smart incremental sync skips unchanged videos!)',
          ),
          usbSummary && !usbSummary.canWipe && el('span', { class: 'muted', style: 'font-size:0.84em;color:var(--warn)' }, usbSummary.wipeBlockedReason || 'Erase disabled for safety.'),
        )
      : destination === 'folder'
        ? el('div', { class: 'row', style: 'gap:8px' },
            el('strong', { style: 'font-size:0.9em' }, 'New Folder Name:'),
            subInput,
          )
        : el('span', { class: 'muted', style: 'font-size:0.88em' }, 'Uses streaming ZIP64 — smoothly archives 3–6+ GB concerts with <4 MB RAM and preserves Linux executable permissions.');

    const relayFileIn = el('input', {
      type: 'file',
      accept: '.pbrelay,.json,.txt',
      style: 'display:none',
      onchange: (e: Event) => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          customRelayRaw = String(r.result || '').trim();
          renderModalBody();
        };
        r.readAsText(f);
      },
    }) as HTMLInputElement;

    slot.replaceChildren(
      el('p', { class: 'muted', style: 'margin:0;line-height:1.45' },
        'Creates a zero-install, Concert-Mode-only Electron app for Windows and/or Linux. Just double-click at the concert hall — zero Editor, zero Settings, 1:1 Cloud Relay & Dual-Screen Projector parity, and RAM-only Relay security.',
      ),

      // Step 1: Target OS
      el('div', { class: 'col', style: 'gap:8px;padding:12px 14px;border-radius:10px;background:var(--surface-2);border:1px solid var(--border)' },
        el('strong', null, '1. Target Laptop OS (Shares ONE concert/ folder — zero duplicate videos!)'),
        el('div', { class: 'col', style: 'gap:6px' },
          el('label', {
            class: 'row-between',
            style: 'cursor:pointer;gap:8px;flex-wrap:wrap',
            'data-tip': 'Include Play_Concert_Windows.exe — zero-install portable player for any Windows 10/11 laptop.',
          },
            el('span', { class: 'row', style: 'gap:8px;font-weight:700' },
              el('input', {
                type: 'checkbox',
                'data-portable-os-win': '1',
                checked: wantWin,
                onchange: (e: Event) => {
                  const next = (e.target as HTMLInputElement).checked;
                  if (!next && !wantLinux) {
                    (e.target as HTMLInputElement).checked = true;
                    ctx.toast('Select at least one target OS (Windows or Linux).', 'info');
                    return;
                  }
                  wantWin = next;
                  void refreshEstimate();
                },
              }),
              'Windows (Play_Concert_Windows.exe)',
            ),
            winBadge,
          ),
          el('label', {
            class: 'row-between',
            style: 'cursor:pointer;gap:8px;flex-wrap:wrap',
            'data-tip': 'Include Play_Concert_Linux.AppImage + Launch_Linux.sh (handles FAT32/noexec USB drives automatically on Ubuntu/Kubuntu).',
          },
            el('span', { class: 'row', style: 'gap:8px;font-weight:700' },
              el('input', {
                type: 'checkbox',
                'data-portable-os-linux': '1',
                checked: wantLinux,
                onchange: (e: Event) => {
                  const next = (e.target as HTMLInputElement).checked;
                  if (!next && !wantWin) {
                    (e.target as HTMLInputElement).checked = true;
                    ctx.toast('Select at least one target OS (Windows or Linux).', 'info');
                    return;
                  }
                  wantLinux = next;
                  void refreshEstimate();
                },
              }),
              'Linux (Play_Concert_Linux.AppImage + Launch_Linux.sh)',
            ),
            linuxBadge,
          ),
        ),
      ),

      // Step 2: Delivery Destination
      el('div', { class: 'col', style: 'gap:8px;padding:12px 14px;border-radius:10px;background:var(--surface-2);border:1px solid var(--border)' },
        el('strong', null, '2. Where to Save / Deliver'),
        el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
          ...([
            ['usb', 'USB Drive', 'Copy directly onto a plugged-in USB stick (with smart incremental sync so repeat updates take seconds!).'],
            ['folder', 'Folder on This PC', 'Create a ready-to-run portable concert folder on your hard drive (great for testing or copying later).'],
            ['zip', 'Portable .zip (ZIP64)', 'Pack everything into a single streaming ZIP64 archive (handles 3–6+ GB shows smoothly).'],
          ] as const).map(([id, label, tip]) =>
            el('button', {
              type: 'button',
              class: `btn sm ${destination === id ? 'primary' : ''}`,
              'data-portable-dest': id,
              'data-tip': tip,
              onclick: () => {
                if (destination === id) return;
                destination = id;
                targetPath = '';
                usbSummary = null;
                void refreshEstimate();
              },
            }, label),
          ),
        ),
        usbDriveChips,
        el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, destPathInput, browseBtn),
        usbExtraControls,
        spaceLine,
      ),

      // Step 3: Concert Hall Options
      el('div', { class: 'col', style: 'gap:8px;padding:12px 14px;border-radius:10px;background:var(--surface-2);border:1px solid var(--border)' },
        el('strong', null, '3. Cloud Relay & Printable Handouts'),
        el('label', {
          class: 'row',
          style: 'cursor:pointer;font-weight:700',
          'data-tip': 'Safely embeds ONLY the AES-256-GCM encrypted PBRELAY1 ciphertext inside concert/ so at the hall Mom/Dad only types the spoken family passcode (zero plaintext secrets stored!).',
        },
          el('input', {
            type: 'checkbox',
            'data-portable-prebundle-relay': '1',
            checked: prebundleRelay,
            onchange: (e: Event) => {
              prebundleRelay = (e.target as HTMLInputElement).checked;
              if (prebundleRelay && !rtStatus?.hasCachedRelaySetupPack) showCustomRelayBox = true;
              renderModalBody();
            },
          }),
          'Pre-bundle Encrypted Cloud Relay Setup (at the hall, only enter the spoken passcode)',
        ),
        prebundleRelay && el('div', { class: 'col', style: 'gap:6px;padding-left:24px' },
          rtStatus?.hasCachedRelaySetupPack && !showCustomRelayBox
            ? el('div', { class: 'row-between', style: 'gap:8px;flex-wrap:wrap' },
                el('span', { class: 'muted', style: 'font-size:0.86em;color:var(--ok)' }, '✓ Using your cached encrypted PBRELAY1 setup pack (safe ciphertext only).'),
                el('button', {
                  type: 'button',
                  class: 'btn sm',
                  'data-portable-custom-relay-toggle': '1',
                  'data-tip': 'Choose a different .pbrelay file or paste a newer PBRELAY1 code for this export.',
                  onclick: () => { showCustomRelayBox = true; renderModalBody(); },
                }, 'Use Different .pbrelay / Code…'),
              )
            : el('div', { class: 'col', style: 'gap:6px' },
                el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
                  el('button', {
                    type: 'button',
                    class: 'btn sm',
                    'data-portable-pick-pbrelay': '1',
                    'data-tip': 'Select an encrypted .pbrelay file to embed safely inside this concert.',
                    onclick: () => relayFileIn.click(),
                  }, 'Choose .pbrelay File…'),
                  relayFileIn,
                  rtStatus?.hasCachedRelaySetupPack && el('button', {
                    type: 'button',
                    class: 'btn sm',
                    'data-tip': 'Use your previously imported encrypted PBRELAY1 pack.',
                    onclick: () => { showCustomRelayBox = false; customRelayRaw = ''; renderModalBody(); },
                  }, 'Use Cached Pack'),
                ),
                el('textarea', {
                  class: 'input',
                  rows: 2,
                  style: 'width:100%;font-family:monospace;font-size:0.82em',
                  placeholder: 'Paste PBRELAY1.… or the WhatsApp setup message here',
                  value: customRelayRaw,
                  'data-portable-custom-relay-input': '1',
                  'data-tip': 'Paste the encrypted PBRELAY1 setup code (safe ciphertext — spoken passcode is never stored).',
                  oninput: (e: Event) => { customRelayRaw = (e.target as HTMLTextAreaElement).value; },
                }),
              ),
        ),
        el('label', {
          class: 'row',
          style: 'cursor:pointer',
          'data-tip': 'Includes Printable_Handouts/ with fresh Program_Notes.pdf & .docx, Presenter_Cue_Sheet.pdf, Attendance_Sheet.pdf, and Audience Door Flyer PDF (if QR reserved).',
        },
          el('input', {
            type: 'checkbox',
            'data-portable-include-handouts': '1',
            checked: includeHandouts,
            onchange: (e: Event) => { includeHandouts = (e.target as HTMLInputElement).checked; },
          }),
          'Include Printable_Handouts/ PDFs (Program Notes, Cue Sheet, Attendance & Door Flyer)',
        ),
      ),

      progSlot,
      exportedDestPath && el('div', {
        class: 'row-between',
        style: 'gap:8px;padding:10px 12px;border-radius:10px;background:var(--ok-bg,rgba(34,139,34,0.1));border:1.5px solid var(--ok)',
        'data-portable-done-banner': '1',
      },
        el('strong', { style: 'font-size:0.92em' }, `✓ Ready at: ${exportedDestPath}`),
        el('button', {
          type: 'button',
          class: 'btn sm ok',
          'data-portable-open-dest': '1',
          'data-tip': 'Open the exported Portable Concert Player folder in your system file manager.',
          onclick: () => void ctx.bridge.openProjectFolderInOs(
            destination === 'zip' ? exportedDestPath.replace(/[\\/][^\\/]+$/, '') : exportedDestPath,
          ),
        }, 'Open Folder'),
      ),
    );
  };

  const exportBtn = el('button', {
    type: 'button',
    class: 'btn ok',
    'data-portable-export-submit': '1',
    'data-tip': 'Download/verify any uncached Portable Concert Player runtime and export the complete zero-install bundle now.',
    onclick: async () => {
      if (busy) return;
      if (!targetPath) {
        ctx.toast(
          destination === 'zip'
            ? 'Please click "Choose .zip Location…" first.'
            : destination === 'usb'
              ? 'Please select a USB drive first.'
              : 'Please click "Choose Parent Folder…" first.',
          'err',
        );
        return;
      }
      if (destination === 'usb' && wipeUsbFirst) {
        const fresh = await ctx.bridge.inspectUsbTarget(targetPath, loaded.dir);
        usbSummary = fresh;
        if (!fresh.canWipe) {
          ctx.toast(fresh.wipeBlockedReason || 'For safety, erasing this location is blocked.', 'err');
          renderModalBody();
          return;
        }
        if (fresh.fileCount + fresh.folderCount > 0) {
          const confirmed = await ctx.confirm(
            'Erase Existing Files on USB Drive First?',
            `Permanently delete ${fresh.fileCount} file(s) and ${fresh.folderCount} folder(s) from:\n${targetPath}\n\nProceed and export Portable Concert Player for "${project.title}"?`,
            'Yes, Erase USB & Export',
            true,
          );
          if (!confirmed) return;
        }
      }

      busy = true;
      exportBtn.disabled = true;
      exportedDestPath = '';
      progSlot.replaceChildren(
        renderInlineProgress({
          jobId: 'portable_ui',
          kind: 'usb',
          title: 'Preparing Portable Concert Player…',
          detail: targetPath,
          pct: 0,
          cancellable: true,
        }, () => ctx.cancelActiveJob()),
      );
      try {
        await ctx.saveProjectNow();
        const chosenSub = destination === 'folder'
          ? (subfolderName.trim() || defaultFolderName)
          : destination === 'usb'
            ? (useUsbSubfolder ? (subfolderName.trim() || defaultFolderName) : '')
            : (subfolderName.trim() || defaultFolderName);
        const res = await ctx.bridge.exportPortableConcertPlayer(loaded.dir, ctx.loaded?.project || project, {
          destination,
          targetOs: currentTargetOs(),
          targetPath,
          subfolderName: chosenSub,
          wipeTargetFirst: destination === 'usb' && wipeUsbFirst,
          prebundleRelayPack: prebundleRelay,
          customRelayPackRaw: showCustomRelayBox ? customRelayRaw : undefined,
          includePrintableHandouts: includeHandouts,
        });
        exportedDestPath = res.destPath;
        ctx.loaded = await ctx.bridge.openProject(loaded.dir);
        const skipNote = res.skippedUnchangedFiles > 0 ? ` (${res.skippedUnchangedFiles} unchanged skipped)` : '';
        const fbNote = res.usedFallbackRuntimeVersion ? ` · used cached v${res.usedFallbackRuntimeVersion} offline` : '';
        ctx.toast(`Portable Concert Player exported ✓${skipNote}${fbNote}`, 'ok');
        ctx.render();
        renderModalBody();
      } catch (e: any) {
        ctx.toast(e?.message || 'Portable Concert Player export failed.', 'err');
      } finally {
        busy = false;
        exportBtn.disabled = false;
        progSlot.replaceChildren();
      }
    },
  }, 'Export Portable Concert Player Now') as HTMLButtonElement;

  const cancelBtn = el('button', {
    type: 'button',
    class: 'btn',
    'data-tip': 'Close this Portable Concert Player export dialog.',
    onclick: () => close(),
  }, 'Close');

  renderModalBody();
  const close = showModal(`Export Portable Concert Player — ${project.title}`, slot, [cancelBtn, exportBtn]);

  // Load runtime cache status, detected USB drives & initial size estimate asynchronously
  void Promise.all([
    ctx.bridge.getPortablePlayerRuntimeStatus().catch(() => null),
    ctx.bridge.listRemovableDrives().catch(() => []),
  ]).then(async ([st, drv]) => {
    rtStatus = st;
    drives = drv || [];
    if (st?.hasCachedRelaySetupPack) prebundleRelay = true;
    if (drives.length === 1 && !targetPath) {
      await selectDestinationPath(drives[0].path);
    } else {
      await refreshEstimate();
    }
  });
}
