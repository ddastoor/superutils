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
  todayIsoDate,
  type HandoutLayout,
  type HandoffShowInfo,
  type PaperSize,
  type PastShowMatch,
  type PrinterOption,
  type ProjectSummary,
  type RemovableDrive,
  type RepertoireArchiveReport,
  type ToolingStatus,
  type UsbTargetSummary,
  type WikiSearchResult,
} from '../../../src/lib/program-desktop';
import { fmtHumanDuration, renderQuickGuideHtml } from '../../../src/lib/program-notes';
import { el, renderInlineProgress, type AppCtx } from './app-ctx';

export function showModal(title: string, body: HTMLElement, footerButtons: HTMLElement[], onClose?: () => void): () => void {
  const close = () => {
    backdrop.remove();
    onClose?.();
  };
  const backdrop = el('div', {
    class: 'modal-backdrop',
    onclick: (e: MouseEvent) => { if (e.target === backdrop) close(); },
  },
    el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      el('div', { class: 'modal-head' },
        el('h2', null, title),
        el('button', { type: 'button', class: 'oak-btn', style: 'min-height:36px;padding:4px 12px', onclick: close }, '✕ Close'),
      ),
      el('div', { class: 'modal-body' }, body),
      footerButtons.length ? el('div', { class: 'modal-foot' }, ...footerButtons) : null,
    ),
  );
  document.body.append(backdrop);
  return close;
}

// ------------------------------------------------------------------ 1. First-Run Automatic Setup Wizard

export function showSetupModal(ctx: AppCtx, status: ToolingStatus, onReady: () => void): void {
  const body = el('div', { class: 'col' },
    el('p', { style: 'margin:0' },
      'Welcome to Program Builder! Before you begin, let’s automatically download and set up the free studio tools on your computer (one-time setup, ~175 MB):',
    ),
    el('ul', { style: 'margin:0;padding-left:22px;display:flex;flex-direction:column;gap:6px' },
      el('li', null, status.ytDlpInstalled ? '✓ YouTube helper — installed' : '• YouTube helper (~22–39 MB)'),
      el('li', null, (status.ffmpegInstalled && status.ffprobeInstalled) ? '✓ Audio & video studio — installed' : '• Audio & video studio (~55 MB)'),
      el('li', null, status.kokoroInstalled ? '✓ Natural English studio voices — installed' : '• Natural studio English voices — Ananya, Meera, Vikram, Emma, Heart & more (~100 MB)'),
    ),
  );
  const progLine = el('div', { class: 'muted' }, 'Click the button below to start the automatic setup.');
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
    onclick: async () => {
      startBtn.disabled = true;
      startBtn.textContent = 'Setting up your studio…';
      try {
        const res = await ctx.bridge.runFirstRunSetup();
        if (res.ready) {
          off();
          close();
          await ctx.refreshVoices();
          ctx.toast('Your Program Builder studio is ready!', 'ok');
          onReady();
        }
      } catch (e: any) {
        progLine.textContent = e?.message || 'Setup paused — check internet and try again.';
        startBtn.disabled = false;
        startBtn.textContent = 'Retry Setup';
      }
    },
  }, 'Download & Set Up Automatically') as HTMLButtonElement;

  const skipBtn = el('button', {
    type: 'button', class: 'btn', onclick: () => { off(); close(); },
  }, 'Later');

  const close = showModal('One-Time Automatic Studio Setup', body, [skipBtn, startBtn], () => off());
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

  const tabProgramsBtn = el('button', { type: 'button', class: 'btn sm primary' }, 'My Programs') as HTMLButtonElement;
  const tabArchiveBtn = el('button', { type: 'button', class: 'btn sm' }, 'Repertoire & Past Concerts Archive') as HTMLButtonElement;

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
        onclick: () => { close(); ctx.openPrintModal('repertoire'); },
      }, 'Print Repertoire Archive…'),
    );

    const subBar = el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: `btn sm ${archiveSub === 'pieces' ? 'primary' : ''}`,
        onclick: () => { archiveSub = 'pieces'; renderArchivePane(); },
      }, `All Pieces Played (${ar.totalUniquePieces})`),
      el('button', {
        type: 'button',
        class: `btn sm ${archiveSub === 'concerts' ? 'primary' : ''}`,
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
                    onclick: async () => {
                      ctx.loaded = await ctx.bridge.openProject(c.dir);
                      ctx.activeItemId = ctx.loaded.project.items[0]?.id || null;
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
  const titleIn = el('input', { class: 'input', style: 'flex:2;min-width:220px', placeholder: 'Program Title (e.g. Evening with Beethoven)' }) as HTMLInputElement;
  const dateIn = el('input', { class: 'input', type: 'date', style: 'width:170px', value: todayIsoDate() }) as HTMLInputElement;
  const timeIn = el('input', { class: 'input', style: 'width:130px', placeholder: 'e.g. 6:30 PM' }) as HTMLInputElement;
  const venueIn = el('input', { class: 'input', style: 'flex:1;min-width:170px', placeholder: 'Venue / Hall', value: ctx.settings.defaultVenue || '' }) as HTMLInputElement;

  const createBox = el('div', { class: 'card col', style: 'background:var(--surface-2);padding:14px' },
    el('strong', { style: 'font-family:var(--font-serif)' }, 'Start a Brand-New Music Program'),
    el('div', { class: 'row' }, titleIn, dateIn, timeIn, venueIn),
    el('div', { class: 'row' },
      el('button', {
        type: 'button', class: 'btn primary', onclick: async () => {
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
        type: 'button', class: 'btn ok', onclick: () => {
          close();
          ctx.openConcertHandoffModal();
        },
      }, 'Receive Ready Show (USB / Folder / Drive)…'),
      el('button', {
        type: 'button', class: 'btn', onclick: async () => {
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
        el('summary', null, el('span', null, `Restore an Earlier Version of "${ctx.loaded.project.title}" (${ctx.loaded.history.length} checkpoints)`), el('span', { class: 'muted' }, 'Safe rollback')),
        el('div', { class: 'collapsible-body' },
          ...ctx.loaded.history.map((cp) =>
            el('div', { class: 'row-between' },
              el('span', null, `${cp.label} — ${new Date(cp.savedAt).toLocaleString()}`),
              el('button', {
                type: 'button', class: 'btn sm', onclick: async () => {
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
          type: 'button', class: 'btn sm ok', onclick: () => {
            close();
            ctx.openConcertHandoffModal();
          },
        }, 'Import Ready Show (USB / Folder / .zip)…'),
        ctx.loaded && el('button', {
          type: 'button', class: 'btn sm primary', onclick: () => {
            close();
            void ctx.exportConcertZipNow();
          },
        }, 'Export Complete Show (.zip)…'),
      ),
    ),
    el('div', { class: 'row', style: 'font-size:0.9em' },
      el('span', { class: 'muted' }, 'Advanced / Recipe Only (no audio/video files):'),
      el('button', {
        type: 'button', class: 'btn sm', onclick: async () => {
          const st = await ctx.bridge.browseAndOpenProject();
          if (st) { ctx.loaded = st; close(); ctx.render(); }
        },
      }, 'Open Any Folder on PC…'),
      el('button', {
        type: 'button', class: 'btn sm', onclick: async () => {
          const st = await ctx.bridge.importSuprogramJson();
          if (st) { ctx.loaded = st; close(); ctx.toast('Imported recipe (.suprogram.json)!', 'ok'); ctx.render(); }
        },
      }, 'Import Recipe (.suprogram.json)…'),
      ctx.loaded && el('button', {
        type: 'button', class: 'btn sm', onclick: async () => {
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
      ...projs.map((p) =>
        el('div', { class: 'card row-between', style: `padding:12px 14px;${p.isCurrent ? 'border-color:var(--accent);background:var(--surface-2)' : ''}` },
          el('div', { class: 'col', style: 'gap:3px;flex:1' },
            el('div', { class: 'row' },
              el('strong', { style: 'font-size:1.05em' }, p.title),
              p.isCurrent && el('span', { class: 'badge ok' }, 'Open Now'),
            ),
            el('span', { class: 'muted' }, [p.eventDate || 'No date', p.venue, `${p.itemCount} ${p.itemCount === 1 ? 'segment' : 'segments'} (${p.readyCount} ready)`].filter(Boolean).join(' · ')),
          ),
          el('div', { class: 'row' },
            !p.isCurrent && el('button', {
              type: 'button', class: 'btn sm primary', onclick: async () => {
                ctx.loaded = await ctx.bridge.openProject(p.dir);
                ctx.activeItemId = ctx.loaded.project.items[0]?.id || null;
                close();
                ctx.toast(`Loaded "${p.title}"`, 'ok');
                ctx.render();
              },
            }, 'Open'),
            el('button', {
              type: 'button', class: 'btn sm', onclick: () => void ctx.bridge.openProjectFolderInOs(p.dir),
            }, 'Folder'),
            el('button', {
              type: 'button', class: 'btn sm', onclick: async () => {
                const dup = await ctx.bridge.duplicateProject(p.dir, `${p.title} (Copy)`, todayIsoDate());
                ctx.loaded = dup;
                close();
                ctx.toast(`Duplicated "${p.title}"!`, 'ok');
                ctx.render();
              },
            }, 'Copy'),
            el('button', {
              type: 'button', class: 'btn sm danger', onclick: async () => {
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
        ),
      ),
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
                    type: 'button', class: 'btn sm primary', onclick: async (e: Event) => {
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
                type: 'button', class: 'btn sm danger', onclick: async (e: Event) => {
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
    class: 'select', style: 'flex:1;min-width:240px',
    onchange: (e: Event) => { selectedPrinter = (e.target as HTMLSelectElement).value; },
  }, el('option', { value: '' }, 'Loading printers…')) as HTMLSelectElement;

  const copiesDisplay = el('strong', { style: 'font-size:1.6em;min-width:54px;text-align:center' }, String(copies));
  const printProgressSlot = el('div');
  const printBtn = el('button', {
    type: 'button', class: 'btn ok', style: 'font-size:1.05em',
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
        el('button', { type: 'button', class: 'btn', style: 'min-width:52px;font-size:1.3em', onclick: () => setCopies(copies - 1) }, '−'),
        copiesDisplay,
        el('button', { type: 'button', class: 'btn', style: 'min-width:52px;font-size:1.3em', onclick: () => setCopies(copies + 1) }, '+'),
      ),
      el('div', { class: 'row' },
        ...[1, 5, 10, 20, 30, 50].map((n) => el('button', { type: 'button', class: 'btn sm', onclick: () => setCopies(n) }, `${n}`)),
      ),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row' }, 'Paper:',
        el('select', { class: 'select', onchange: (e: Event) => { paperSize = (e.target as HTMLSelectElement).value as PaperSize; } },
          el('option', { value: 'A4', selected: paperSize === 'A4' }, 'A4'),
          el('option', { value: 'Letter', selected: paperSize === 'Letter' }, 'US Letter'),
        ),
      ),
      kind === 'handout' && el('label', { class: 'row' }, 'Layout:',
        el('select', {
          class: 'select', onchange: (e: Event) => {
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
        el('select', { class: 'select', onchange: (e: Event) => { duplex = (e.target as HTMLSelectElement).value as any; } },
          el('option', { value: 'simplex', selected: duplex === 'simplex' }, 'Single-Sided'),
          el('option', { value: 'longEdge', selected: (duplex as string) === 'longEdge' }, 'Double-Sided (Long Edge)'),
          el('option', { value: 'shortEdge', selected: duplex === 'shortEdge' }, 'Double-Sided (Short Edge · Booklet)'),
        ),
      ),
    ),
    printProgressSlot,
  );

  const sysBtn = el('button', {
    type: 'button', class: 'btn', onclick: async () => {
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
            type: 'button', class: 'btn sm primary', onclick: () => void selectTargetDir(d.path),
          }, d.label),
        ),
      );
      void selectTargetDir(drives[0].path);
    });
  }

  const usbFolderChoiceCard = !isFolderMode
    ? el('div', { class: 'col', 'data-usb-folder-choice': '1', style: 'gap:8px;background:var(--surface-2);padding:12px 14px;border-radius:10px;border:1px solid var(--border)' },
        el('strong', null, '1. Copy files into a dated folder on the USB drive?'),
        el('label', { class: 'row', style: 'cursor:pointer;font-weight:700' },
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
        el('label', { class: 'row', style: 'cursor:pointer' },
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
        el('label', { class: 'row', style: 'cursor:pointer;font-weight:700' },
          wipeNoRadio,
          'No — Keep existing files on the USB drive (Safe default)',
        ),
        el('label', { class: 'row', style: 'cursor:pointer' },
          wipeYesRadio,
          'Yes — Delete all existing files on the USB drive first',
        ),
        wipeWarnSlot,
      )
    : null;

  const body = el('div', { class: 'col' },
    el('p', { class: 'muted', style: 'margin:0' },
      isFolderMode
        ? 'Creates a clean, self-contained new folder with all numbered files (01_…, 02_…, 03_…) ready to copy, share, or play on any computer—plus optionally your Program Notes and Attendance Sheet!'
        : 'Copies all ready numbered files (01_…, 02_…, 03_…) cleanly in order so ANY standard laptop running VLC or Windows Media Player can play the entire show—including MP3 slideshow videos & MP4 side cards!',
    ),
    drivesWrap,
    el('div', { class: 'row' },
      pathIn,
      el('button', {
        type: 'button', class: 'btn primary', onclick: async () => {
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
      el('label', { class: 'row', style: 'cursor:pointer;font-weight:700' }, el('input', { type: 'checkbox', checked: includeConcertPackage, onchange: (e: Event) => { includeConcertPackage = (e.target as HTMLInputElement).checked; } }), 'Include Concert Mode Package (lets another Concert Laptop import with Talk Markers, Speaking Notes & Display Cards — still works in VLC!)'),
      el('label', { class: 'row', style: 'cursor:pointer' }, el('input', { type: 'checkbox', checked: includeHandoutPdf, onchange: (e: Event) => { includeHandoutPdf = (e.target as HTMLInputElement).checked; } }), 'Include Program Notes (Program_Notes.pdf & Program_Notes.docx)'),
      el('label', { class: 'row', style: 'cursor:pointer' }, el('input', { type: 'checkbox', checked: includeAttendancePdf, onchange: (e: Event) => { includeAttendancePdf = (e.target as HTMLInputElement).checked; } }), 'Include Attendance Sheet (Attendance_Sheet.pdf)'),
      el('label', { class: 'row', style: 'cursor:pointer' }, el('input', { type: 'checkbox', checked: includeCuePdf, onchange: (e: Event) => { includeCuePdf = (e.target as HTMLInputElement).checked; } }), 'Include 16pt Presenter Cue Sheet (Presenter_Cue_Sheet.pdf)'),
      el('label', { class: 'row', style: 'cursor:pointer' }, el('input', { type: 'checkbox', checked: includeM3u, onchange: (e: Event) => { includeM3u = (e.target as HTMLInputElement).checked; } }), 'Include VLC Playlist (Program_Playlist.m3u)'),
      el('label', { class: 'row', style: 'cursor:pointer' }, el('input', { type: 'checkbox', checked: includeOrderTxt, onchange: (e: Event) => { includeOrderTxt = (e.target as HTMLInputElement).checked; } }), 'Include Printable Running Order (Program_Order.txt)'),
    ),
  );
  updateUsbUi();

  const usbProgSlot = el('div');
  body.append(usbProgSlot);

  const copyBtn = el('button', {
    type: 'button', class: 'btn ok', onclick: async () => {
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
        });
        const prefix = (!isFolderMode && wipeTargetFirst) ? 'Cleared USB drive & copied' : 'Exported';
        ctx.toast(`${prefix} ${res.exportedFiles} numbered file${res.exportedFiles === 1 ? '' : 's'} to "${res.destDir}"!`, 'ok');
        ctx.triggerAutoGDriveBackup(isFolderMode ? 'folder-delivery' : 'usb-delivery');
        close();
      } catch (e: any) { ctx.toast(e?.message || 'Export failed.', 'err'); }
      finally { copyBtn.disabled = false; usbProgSlot.replaceChildren(); }
    },
  }, isFolderMode ? 'Export to Self-Contained Folder Now' : 'Copy Program to USB Now') as HTMLButtonElement;

  const close = showModal(isFolderMode ? 'Export to Self-Contained New Folder' : 'Send Program to USB Disk', body, [copyBtn]);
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
            type: 'button', class: 'btn primary', onclick: () => { close(); ctx.openConcertMode(0); },
          }, '▶ Launch Concert Mode Now'),
          el('button', {
            type: 'button', class: 'btn', onclick: () => { close(); ctx.openRehearsal(0); },
          }, 'Rehearse Show First'),
          el('button', {
            type: 'button', class: 'btn sm', onclick: () => close(),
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
          ? el('button', { type: 'button', class: 'btn sm ok', onclick: () => void runShowImport(info, 'update') }, 'Update Existing Show')
          : el('button', { type: 'button', class: 'btn sm ok', onclick: () => void runShowImport(info, 'copy') }, 'Import onto This Laptop'),
        info.existingLocalDir && el('button', { type: 'button', class: 'btn sm', onclick: () => void runShowImport(info, 'copy') }, 'Import as New Copy'),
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
      el('button', { type: 'button', class: 'btn sm', onclick: () => void refreshUsbScan() }, '↻ Refresh USB'),
    ),
    el('p', { class: 'muted', style: 'margin:0' },
      'Works on any laptop even with a different Google account or no internet. Copies the complete show (audio, video, Display Cards, Notes, Attendance & Lobby Music) onto this laptop’s hard disk so you can unplug USB and run offline.',
    ),
    usbListSlot,
    el('div', { class: 'row' },
      el('button', {
        type: 'button', class: 'btn ok', onclick: async () => {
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
      }, 'Import Single Concert File (.zip)…'),
      el('button', {
        type: 'button', class: 'btn primary', onclick: async () => {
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
            type: 'button', class: 'btn ok', onclick: async () => {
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
            type: 'button', class: 'btn', onclick: () => void showOfflineReadyBanner(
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
            type: 'button', class: 'btn sm', onclick: () => { close(); ctx.activeTab = 'settings'; ctx.render(); },
          }, 'Open Settings to Sign in with Google'),
          ctx.loaded && el('button', {
            type: 'button', class: 'btn sm', onclick: () => void showOfflineReadyBanner(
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
                  type: 'button', class: 'btn sm primary', onclick: async (e: Event) => {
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
                  type: 'button', class: 'btn sm', onclick: async () => {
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
    el('div', { class: 'row' }, qIn, el('button', { type: 'button', class: 'btn primary', onclick: () => void doSearch() }, 'Search')),
    resultsWrap,
  );
  const close = showModal('Research Composer Bio & Portrait (Wikipedia / Wikimedia)', body, []);
  window.setTimeout(() => qIn.focus(), 50);
}

// ------------------------------------------------------------------ 7. Search All Past Shows & Reuse

export function showReuseModal(ctx: AppCtx): void {
  const loaded = ctx.loaded;
  if (!loaded) return;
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
            el('span', { class: 'muted' }, `From "${h.projectTitle}"${h.eventDate ? ` (${h.eventDate})` : ''}${h.hasBuiltMedia ? ' · Already Built ✓' : ''}${h.hasDisplayCards ? ' · Has Display Cards' : ''}`),
          ),
          el('button', {
            type: 'button', class: 'btn sm primary', onclick: async () => {
              ctx.loaded = await ctx.bridge.reuseItemFromPastShow(loaded.dir, loaded.project, h.projectDir, h.itemId);
              ctx.activeItemId = ctx.loaded.project.items[ctx.loaded.project.items.length - 1]?.id || null;
              close();
              ctx.toast(`Copied "${h.itemTitle}" into today’s program!`, 'ok');
              ctx.render();
            },
          }, '+ Copy into Today’s Show'),
        ),
      ),
    );
  };
  qIn.oninput = () => void runSearch();
  void runSearch();

  const body = el('div', { class: 'col' }, qIn, list);
  const close = showModal('Search All Past Programs & Reuse a Segment', body, []);
  window.setTimeout(() => qIn.focus(), 50);
}

// ------------------------------------------------------------------ 8. Printable 1-Page ? Quick Guide Modal

export function showQuickGuideModal(ctx: AppCtx): void {
  const ifr = el('iframe', {
    sandbox: 'allow-same-origin',
    srcdoc: renderQuickGuideHtml(),
    style: 'width:100%;height:520px;border:1.5px solid var(--border);border-radius:10px;background:#fff',
  });
  const printBtn = el('button', {
    type: 'button', class: 'btn ok', onclick: () => { close(); ctx.openPrintModal('quick-guide'); },
  }, 'Print This 1-Page Desk Guide');
  const close = showModal('Program Builder — 1-Page Quick Guide', el('div', { class: 'col' }, ifr), [printBtn]);
}
