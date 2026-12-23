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
  type PaperSize,
  type PastShowMatch,
  type PrinterOption,
  type ProjectSummary,
  type RemovableDrive,
  type ToolingStatus,
  type WikiSearchResult,
} from '../../../src/lib/program-desktop';
import { renderQuickGuideHtml } from '../../../src/lib/program-notes';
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

  body.append(
    createBox,
    el('div', { class: 'row-between' },
      el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, 'Your Saved Programs'),
      el('div', { class: 'row' },
        el('button', {
          type: 'button', class: 'btn sm', onclick: async () => {
            const st = await ctx.bridge.browseAndOpenProject();
            if (st) { ctx.loaded = st; close(); ctx.render(); }
          },
        }, 'Open Any Folder on PC…'),
        el('button', {
          type: 'button', class: 'btn sm', onclick: async () => {
            const st = await ctx.bridge.importSuprogramJson();
            if (st) { ctx.loaded = st; close(); ctx.toast('Imported .suprogram.json!', 'ok'); ctx.render(); }
          },
        }, 'Import .suprogram.json…'),
        ctx.loaded && el('button', {
          type: 'button', class: 'btn sm', onclick: async () => {
            const p = await ctx.bridge.exportSuprogramJson(ctx.loaded!.dir);
            if (p) ctx.toast('Exported portable .suprogram.json!', 'ok');
          },
        }, 'Export .suprogram.json'),
      ),
    ),
    listWrap,
    ...(cpBox ? [cpBox] : []),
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
            el('span', { class: 'muted' }, [p.eventDate || 'No date', p.venue, `${p.itemCount} items (${p.readyCount} ready)`].filter(Boolean).join(' · ')),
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
                if (ctx.loaded?.dir === p.dir) ctx.loaded = null;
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
                type: 'button', class: 'btn sm danger', onclick: async () => {
                  await ctx.bridge.deleteVoice(v.id);
                  await ctx.refreshVoices();
                  ctx.toast(`Removed ${v.label} from disk.`, 'info');
                  renderList();
                  ctx.render();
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

export function showPrintModal(ctx: AppCtx, kind: 'handout' | 'attendance' | 'cue-sheet' | 'quick-guide'): void {
  const loaded = ctx.loaded;
  if (!loaded && kind !== 'quick-guide') return;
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

  const labelMap = { handout: 'Print Audience Program Notes', attendance: 'Print Attendance Sign-In Sheet', 'cue-sheet': 'Print 16pt Presenter Cue Sheet', 'quick-guide': 'Print 1-Page Quick Guide' };
  const close = showModal(labelMap[kind], body, [sysBtn, printBtn]);
}

// ------------------------------------------------------------------ 5. Send Program to USB Disk Dialog

export function showUsbExportModal(ctx: AppCtx): void {
  const loaded = ctx.loaded;
  if (!loaded) return;
  const project = loaded.project;
  let targetDir = '';
  let includeM3u = ctx.settings.defaultUsbIncludeM3u;
  let includeOrderTxt = ctx.settings.defaultUsbIncludeOrderTxt;
  let includeHandoutPdf = ctx.settings.defaultUsbIncludeHandoutPdf;
  let includeCuePdf = ctx.settings.defaultUsbIncludeCuePdf;
  let includeAttendancePdf = false;

  const pathIn = el('input', { class: 'input', style: 'flex:1', placeholder: 'Pick a USB drive below or click Browse Folder…', readonly: true }) as HTMLInputElement;
  const subIn = el('input', { class: 'input', style: 'flex:1', value: project.title }) as HTMLInputElement;
  const drivesWrap = el('div', { class: 'row' }, el('span', { class: 'muted' }, 'Checking for plugged-in USB drives…'));

  void ctx.bridge.listRemovableDrives().then((drives: RemovableDrive[]) => {
    if (!drives.length) {
      drivesWrap.replaceChildren(el('span', { class: 'muted' }, 'No removable USB drive detected automatically—click "Choose USB / Folder…" below.'));
      return;
    }
    drivesWrap.replaceChildren(
      ...drives.map((d) =>
        el('button', {
          type: 'button', class: 'btn sm primary', onclick: () => { targetDir = d.path; pathIn.value = d.path; },
        }, d.label),
      ),
    );
    targetDir = drives[0].path;
    pathIn.value = drives[0].path;
  });

  const body = el('div', { class: 'col' },
    el('p', { class: 'muted', style: 'margin:0' },
      'Copies all ready numbered files (01_…, 02_…, 03_…) cleanly in order so ANY standard laptop running VLC or Windows Media Player can play the entire show—including MP3 slideshow videos & MP4 side cards!',
    ),
    drivesWrap,
    el('div', { class: 'row' },
      pathIn,
      el('button', {
        type: 'button', class: 'btn', onclick: async () => {
          const picked = await ctx.bridge.chooseExportFolder();
          if (picked) { targetDir = picked; pathIn.value = picked; }
        },
      }, 'Choose USB / Folder…'),
    ),
    el('div', { class: 'row' }, el('strong', null, 'Folder Name on USB:'), subIn),
    el('div', { class: 'col', style: 'gap:6px;background:var(--surface-2);padding:12px;border-radius:10px' },
      el('strong', null, 'Optional Extra Files (unchecked by default for pure USB TV/speaker safety):'),
      el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: includeM3u, onchange: (e: Event) => { includeM3u = (e.target as HTMLInputElement).checked; } }), 'Include VLC Playlist (Program_Playlist.m3u)'),
      el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: includeOrderTxt, onchange: (e: Event) => { includeOrderTxt = (e.target as HTMLInputElement).checked; } }), 'Include Printable Running Order (Program_Order.txt)'),
      el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: includeHandoutPdf, onchange: (e: Event) => { includeHandoutPdf = (e.target as HTMLInputElement).checked; } }), 'Include Audience Handout PDF (Program_Notes.pdf)'),
      el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: includeCuePdf, onchange: (e: Event) => { includeCuePdf = (e.target as HTMLInputElement).checked; } }), 'Include 16pt Presenter Cue Sheet (Presenter_Cue_Sheet.pdf)'),
      el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: includeAttendancePdf, onchange: (e: Event) => { includeAttendancePdf = (e.target as HTMLInputElement).checked; } }), 'Include Attendance Sheet (Attendance_Sheet.pdf)'),
    ),
  );

  const usbProgSlot = el('div');
  body.append(usbProgSlot);

  const copyBtn = el('button', {
    type: 'button', class: 'btn ok', onclick: async () => {
      if (!targetDir) { ctx.toast('Please choose a USB stick or destination folder first.', 'err'); return; }
      copyBtn.disabled = true;
      usbProgSlot.replaceChildren(
        renderInlineProgress({ jobId: 'usb_ui', kind: 'export', title: 'Copying program to USB…', detail: targetDir, pct: 0, cancellable: true }, () => ctx.cancelActiveJob()),
      );
      try {
        const res = await ctx.bridge.exportToUsb(loaded.dir, project, {
          targetDir,
          subfolderName: subIn.value.trim() || project.title,
          includeM3u,
          includeOrderTxt,
          includeHandoutPdf,
          includeCuePdf,
          includeAttendancePdf,
        });
        ctx.toast(`Copied ${res.exportedFiles} numbered files to "${res.destDir}"!`, 'ok');
        ctx.triggerAutoGDriveBackup('usb-delivery');
        close();
      } catch (e: any) { ctx.toast(e?.message || 'USB export failed.', 'err'); }
      finally { copyBtn.disabled = false; usbProgSlot.replaceChildren(); }
    },
  }, 'Copy Program to USB Now') as HTMLButtonElement;

  const close = showModal('Send Program to USB Disk', body, [copyBtn]);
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
      list.replaceChildren(el('span', { class: 'muted' }, 'No matching items found in past programs.'));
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
  const close = showModal('Search All Past Programs & Reuse an Item', body, []);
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
