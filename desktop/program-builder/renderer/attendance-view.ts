// Tab 3 ("Attendance") — Live WhatsApp RSVP Guest Tracker, Regular Guests Importer,
// Quick-Paste Names, Copy WhatsApp Invite/Reminder, Post-Concert Attended checkboxes,
// and Printable Sign-In Attendance Sheet (Name | Mobile Number | Signature) with multi-copy print!
import {
  computeAttendanceCounts,
  defaultAttendanceData,
  formatWhatsAppListeningLinks,
  formatWhatsAppMessage,
  parseQuickPasteGuests,
  type AttendanceGuest,
  type AttendancePrintMode,
  type GuestStatus,
} from '../../../src/lib/program-desktop';
import { el, type AppCtx, type TabViewParts } from './app-ctx';
import { hasOpenModal } from './modals';

let quickPasteOpen = false;
let importPickerOpen = false;
let attSaveTimer: number | null = null;
let attEscBound = false;
let latestAttRender: (() => void) | null = null;

function ensureAttendanceEscHandler(): void {
  if (attEscBound) return;
  attEscBound = true;
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || hasOpenModal()) return;
    let changed = false;
    if (importPickerOpen) {
      importPickerOpen = false;
      changed = true;
    }
    if (quickPasteOpen) {
      const ta = document.querySelector('[data-att-quick-paste]') as HTMLTextAreaElement | null;
      if (!ta || !ta.value.trim()) {
        quickPasteOpen = false;
        changed = true;
      }
    }
    if (changed) {
      e.preventDefault();
      latestAttRender?.();
    }
  });
}

export function renderAttendanceTab(ctx: AppCtx): TabViewParts {
  ensureAttendanceEscHandler();
  latestAttRender = () => ctx.render();
  const loaded = ctx.loaded;
  if (!loaded) return { content: el('div', { class: 'card' }, 'Loading program…') };
  const project = loaded.project;
  const dir = loaded.dir;
  const att = (project.attendance ||= defaultAttendanceData());
  const counts = computeAttendanceCounts(att.guests);

  const saveAtt = (reRender = false) => {
    if (reRender) ctx.render();
    if (attSaveTimer) window.clearTimeout(attSaveTimer);
    attSaveTimer = window.setTimeout(() => { attSaveTimer = null; void ctx.saveProjectNow(); }, 400);
  };

  const root = el('div', { class: 'col' });

  // ---- Pinned Live Headcount & Print/PDF Bar ----
  const attToolbar = el('div', { class: 'av-toolbar', 'data-att-toolbar': '1' },
    el('div', { class: 'row' },
      el('span', { class: 'badge ok', 'data-att-coming-badge': '1', style: 'font-size:0.96em;padding:6px 14px' }, `Coming: ${counts.comingSeats} seats (${counts.comingNames} names)`),
      el('span', { class: 'badge warn' }, `Maybe: ${counts.maybeSeats}`),
      el('span', { class: 'badge' }, `Awaiting Reply: ${counts.awaiting}`),
      el('span', { class: 'badge err' }, `Not Coming: ${counts.notComing}`),
      counts.attendedSeats > 0 && el('span', { class: 'badge ok' }, `Attended: ${counts.attendedSeats}`),
    ),
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn ok', 'data-tip': 'Open the Print dialog to print your guest sign-in table (Name, Mobile Number, Signature) for the concert hall door.', onclick: () => ctx.openPrintModal('attendance') }, 'Print Attendance Sheet…'),
      el('button', {
        type: 'button',
        class: 'btn',
        'data-tip': 'Save a clean print-ready Attendance_Sheet.pdf inside this concert folder.',
        onclick: async () => {
          await ctx.bridge.savePdfDocument(dir, project, 'attendance', { paperSize: project.notes?.paperSize || ctx.settings.defaultPaperSize });
          ctx.toast(`Saved Attendance_Sheet.pdf inside this program folder!`, 'ok');
          ctx.triggerAutoGDriveBackup('attendance-pdf');
        },
      }, 'Save Attendance PDF'),
      el('button', {
        type: 'button',
        class: 'howto-link',
        'data-howto-lesson': '06_notes_attendance',
        'data-tip': 'Watch Lesson 6 (~1 min): Tracking WhatsApp RSVPs, importing regular guests & printing the Attendance Sheet.',
        onclick: () => ctx.openQuickGuideModal('06_notes_attendance'),
      }, '▶ How-to'),
    ),
  );

  // ---- Guest Management & WhatsApp Actions Card ----
  root.append(
    el('div', { class: 'card col' },
      el('div', { class: 'row' },
        el('button', {
          type: 'button',
          class: 'btn primary',
          'data-tip': 'Add a new empty guest row to the RSVP table below so you can enter their name, mobile, and number of seats.',
          onclick: () => {
            att.guests.push({ id: `g_${Date.now().toString(36)}`, name: '', mobile: '', status: 'coming', seats: 1, note: '', attended: false });
            saveAtt(true);
          },
        }, '+ Add Guest'),
        el('button', {
          type: 'button',
          class: 'btn',
          'data-tip': 'Paste copied WhatsApp messages or a list of names all at once — automatically detects phone numbers, "+1" companions, and Coming / Not Coming replies!',
          onclick: () => { quickPasteOpen = !quickPasteOpen; ctx.render(); },
        }, 'Quick-Paste from WhatsApp…'),
        el('button', {
          type: 'button',
          class: 'btn',
          'data-tip': 'Bring in your regular guests from any past concert in one click (loaded as "Awaiting Reply" so you can tick them off as they RSVP).',
          onclick: () => { importPickerOpen = !importPickerOpen; ctx.render(); },
        }, 'Import Regular Guests from Past Program…'),
        el('button', {
          type: 'button',
          class: 'btn',
          'data-tip': project.relayRoom
            ? 'Copy a formatted WhatsApp invitation INCLUDING your Live Audience Concert Cards link & Access Code, ready to paste into WhatsApp.'
            : 'Copy a nicely formatted concert invitation (with title, date, time, and venue) ready to paste straight into your WhatsApp group.',
          onclick: async () => {
            await ctx.bridge.writeClipboardText(formatWhatsAppMessage(project, 'invite'));
            ctx.toast(
              project.relayRoom
                ? `Copied WhatsApp Invite (includes Live Concert Cards link & Code ${project.relayRoom.guestCode})!`
                : 'Copied WhatsApp Invite! Paste it right into your WhatsApp group.',
              'ok',
            );
          },
        }, project.relayRoom ? 'Copy WhatsApp Invite (+ Live Cards Link)' : 'Copy WhatsApp Invite'),
        el('button', {
          type: 'button',
          class: project.relayRoom ? 'btn ok sm' : 'btn',
          'data-att-relay-btn': '1',
          'data-tip': 'Reserve or view the Audience Live Concert Cards QR + Access Code (so guests can follow Composer Cards live on their phones with zero video/audio) and Dad’s private Operator Remote QR.',
          onclick: () => ctx.openRelayQrModal(),
        }, project.relayRoom ? `Live Cards QR Ready (Code ${project.relayRoom.guestCode})…` : 'Prepare Live Audience QR…'),
        el('button', {
          type: 'button',
          class: 'btn',
          'data-tip': 'Copy a polite reminder message for guests who have not confirmed yet, ready to paste into WhatsApp.',
          onclick: async () => {
            await ctx.bridge.writeClipboardText(formatWhatsAppMessage(project, 'reminder'));
            ctx.toast('Copied WhatsApp Reminder!', 'ok');
          },
        }, 'Copy WhatsApp Reminder'),
        el('button', {
          type: 'button',
          class: 'btn',
          'data-tip': 'Copy a clean numbered list of this concert’s YouTube links to share with guests on WhatsApp after the evening!',
          onclick: async () => {
            const text = formatWhatsAppListeningLinks(project);
            await ctx.bridge.writeClipboardText(text);
            ctx.toast('Copied numbered YouTube links for WhatsApp!', 'ok');
          },
        }, 'Copy YouTube Links for WhatsApp'),
        counts.comingNames > 0 && el('button', {
          type: 'button',
          class: 'btn sm',
          'data-tip': 'After the concert, click once to tick "Attended" for everyone who had confirmed Coming (you can still adjust individual boxes).',
          onclick: () => {
            for (const g of att.guests) if (g.status === 'coming') g.attended = true;
            ctx.toast('Marked all confirmed guests as Attended!', 'ok');
            saveAtt(true);
          },
        }, 'Mark Confirmed as Attended'),
      ),
    ),
  );

  // ---- Quick-Paste Drawer ----
  if (quickPasteOpen) {
    const pasteArea = el('textarea', {
      class: 'textarea',
      'data-att-quick-paste': '1',
      placeholder: 'Paste names or WhatsApp messages (one per line), e.g.:\nMr. Mehta +1 9820011223\nMrs. Deshmukh: Coming with husband\nDr. Rao: Sorry cannot make it this Sunday',
    }) as HTMLTextAreaElement;
    root.append(
      el('div', { class: 'card col', style: 'background:var(--surface-2)' },
        el('strong', null, 'Quick-Paste Guests from WhatsApp or a List'),
        pasteArea,
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn primary',
            'data-tip': 'Read every pasted line and add all those guests cleanly into your RSVP table below.',
            onclick: () => {
              const added = parseQuickPasteGuests(pasteArea.value, 'coming');
              if (!added.length) { ctx.toast('Paste at least one name first.', 'err'); return; }
              att.guests.push(...added);
              quickPasteOpen = false;
              ctx.toast(`Added ${added.length} guest${added.length === 1 ? '' : 's'}!`, 'ok');
              saveAtt(true);
            },
          }, 'Add Pasted Guests'),
          el('button', { type: 'button', class: 'btn', 'data-tip': 'Close Quick-Paste without adding anyone.', onclick: () => { quickPasteOpen = false; ctx.render(); } }, 'Cancel'),
        ),
      ),
    );
  }

  // ---- Import Regular Guests Picker ----
  if (importPickerOpen) {
    const pickerCard = el('div', { class: 'card col', style: 'background:var(--surface-2)' },
      el('div', { class: 'row-between' },
        el('strong', null, 'Choose a Past Program to Import Regular Guests (loaded as "Awaiting Reply")'),
        el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Close this past-program list (or press Escape).', onclick: () => { importPickerOpen = false; ctx.render(); } }, 'Close'),
      ),
    );
    const listWrap = el('div', { class: 'row' }, el('span', { class: 'muted' }, 'Loading past programs…'));
    pickerCard.append(listWrap);
    void ctx.bridge.listProjects().then((projs) => {
      const others = projs.filter((p) => p.dir !== dir);
      listWrap.replaceChildren(
        ...(others.length
          ? others.map((p) =>
              el('button', {
                type: 'button',
                class: 'btn sm',
                'data-tip': `Import regular guests from "${p.title}" into this concert’s RSVP list.`,
                onclick: async () => {
                  const imported = await ctx.bridge.importRegularGuestsFromPastShow(dir, p.dir);
                  const existingNames = new Set(att.guests.map((g) => g.name.toLowerCase().trim()));
                  const fresh = imported.filter((g) => !existingNames.has(g.name.toLowerCase().trim()));
                  att.guests.push(...fresh);
                  importPickerOpen = false;
                  ctx.toast(fresh.length ? `Imported ${fresh.length} regular guests as "Awaiting Reply"!` : 'All guests from that program are already in this list.', 'ok');
                  saveAtt(true);
                },
              }, `${p.title}${p.eventDate ? ` (${p.eventDate})` : ''}`),
            )
          : [el('span', { class: 'muted' }, 'No past programs found yet.')]),
      );
    });
    root.append(pickerCard);
  }

  // ---- Attendance Sheet Print Header & Options ----
  root.append(
    el('div', { class: 'card col' },
      el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, 'Printed Attendance Sheet Layout (Name · Mobile Number · Signature)'),
      el('div', { class: 'row' },
        el('div', { class: 'col', style: 'flex:1;min-width:280px;gap:6px' },
          el('label', { style: 'font-weight:700' }, 'Optional 2-Line Header Sentence (leave blank to auto-print Concert Title, Date, Time & Venue):'),
          el('textarea', {
            class: 'textarea', style: 'min-height:70px',
            placeholder: `${project.title}\n${project.eventDate || 'Concert Date'}${project.eventTime ? ` at ${project.eventTime}` : ''}${project.venue ? ` · ${project.venue}` : ''}`,
            value: att.customHeaderLines || '',
            oninput: (e: Event) => { att.customHeaderLines = (e.target as HTMLTextAreaElement).value; saveAtt(false); },
          }),
        ),
        el('div', { class: 'col', style: 'flex:1;min-width:280px;gap:6px' },
          el('label', { style: 'font-weight:700' }, 'Optional 2-Line Summary / Note under the Header:'),
          el('textarea', {
            class: 'textarea', style: 'min-height:70px',
            placeholder: 'e.g. Welcome! Please sign beside your name and share your mobile number for next month’s invitation.',
            value: att.summaryLines || '',
            oninput: (e: Event) => { att.summaryLines = (e.target as HTMLTextAreaElement).value; saveAtt(false); },
          }),
        ),
      ),
      el('div', { class: 'row' },
        el('strong', null, 'Print Mode:'),
        el('select', {
          class: 'select',
          'data-tip': 'Choose whether the printed door sign-in sheet lists confirmed guests plus extra blank lines, only blank lines, or only confirmed names.',
          onchange: (e: Event) => { att.printMode = (e.target as HTMLSelectElement).value as AttendancePrintMode; saveAtt(true); },
        },
          el('option', { value: 'confirmed-plus-blanks', selected: att.printMode === 'confirmed-plus-blanks' }, 'Pre-Printed Confirmed Names + Extra Blank Walk-In Rows'),
          el('option', { value: 'blanks-only', selected: att.printMode === 'blanks-only' }, 'Blank Sheet Only (Everyone writes their own name)'),
          el('option', { value: 'confirmed-only', selected: att.printMode === 'confirmed-only' }, 'Pre-Printed Confirmed Names Only'),
        ),
        att.printMode === 'confirmed-plus-blanks' && el('label', { class: 'row', 'data-tip': 'Number of extra blank lines printed at the bottom for walk-in guests.' },
          'Extra blank rows:',
          el('input', {
            class: 'input', type: 'number', min: 0, max: 60, style: 'width:86px', value: att.extraBlankRows,
            oninput: (e: Event) => { att.extraBlankRows = Math.max(0, Number((e.target as HTMLInputElement).value) || 0); saveAtt(false); },
          }),
        ),
        att.printMode === 'blanks-only' && el('label', { class: 'row', 'data-tip': 'Total number of blank sign-in rows to print.' },
          'Total blank rows:',
          el('input', {
            class: 'input', type: 'number', min: 5, max: 120, style: 'width:86px', value: att.blankSheetRows,
            oninput: (e: Event) => { att.blankSheetRows = Math.max(5, Number((e.target as HTMLInputElement).value) || 30); saveAtt(false); },
          }),
        ),
      ),
    ),
  );

  // ---- Editable Guest RSVP Table ----
  const tbl = el('table', { class: 'att-table' },
    el('thead', null,
      el('tr', null,
        el('th', null, 'Guest Name'),
        el('th', null, 'Mobile Number'),
        el('th', { style: 'width:84px' }, 'Seats'),
        el('th', null, 'RSVP Status'),
        el('th', null, 'Note'),
        el('th', { style: 'width:94px' }, 'Attended'),
        el('th', { style: 'width:76px' }, ''),
      ),
    ),
  );
  const tbody = el('tbody');
  att.guests.forEach((g: AttendanceGuest, gi: number) => {
    const statuses: Array<[GuestStatus, string]> = [
      ['coming', 'Coming'],
      ['maybe', 'Maybe'],
      ['awaiting', 'Awaiting'],
      ['not-coming', 'Not Coming'],
    ];
    tbody.append(
      el('tr', null,
        el('td', null, el('input', {
          class: 'input', style: 'width:100%;min-width:150px', placeholder: 'Guest name', value: g.name,
          oninput: (e: Event) => { g.name = (e.target as HTMLInputElement).value; saveAtt(false); },
        })),
        el('td', null, el('input', {
          class: 'input', style: 'width:100%;min-width:130px', placeholder: 'Optional mobile', value: g.mobile,
          oninput: (e: Event) => { g.mobile = (e.target as HTMLInputElement).value; saveAtt(false); },
        })),
        el('td', null, el('input', {
          class: 'input', type: 'number', min: 1, max: 15, style: 'width:72px', value: g.seats || 1,
          oninput: (e: Event) => { g.seats = Math.max(1, Number((e.target as HTMLInputElement).value) || 1); saveAtt(true); },
        })),
        el('td', null,
          el('div', { class: 'status-pills' },
            ...statuses.map(([st, lbl]) =>
              el('button', {
                type: 'button',
                class: `status-pill ${g.status === st ? `on ${st}` : ''}`,
                'data-tip': `Mark this guest’s RSVP status as "${lbl}".`,
                onclick: () => { g.status = st; saveAtt(true); },
              }, lbl),
            ),
          ),
        ),
        el('td', null, el('input', {
          class: 'input', style: 'width:100%;min-width:120px', placeholder: 'Optional note', value: g.note || '',
          oninput: (e: Event) => { g.note = (e.target as HTMLInputElement).value; saveAtt(false); },
        })),
        el('td', { style: 'text-align:center' }, el('input', {
          type: 'checkbox', style: 'width:22px;height:22px;cursor:pointer', checked: Boolean(g.attended),
          'data-tip': 'Tick this box after the concert to record that this guest actually attended.',
          onchange: (e: Event) => { g.attended = (e.target as HTMLInputElement).checked; saveAtt(true); },
        })),
        el('td', null, el('button', {
          type: 'button',
          class: 'btn sm danger',
          'data-tip': 'Remove this guest from this concert’s attendance list.',
          'aria-label': 'Remove guest',
          onclick: async () => {
            if (attSaveTimer) { window.clearTimeout(attSaveTimer); attSaveTimer = null; }
            const liveAtt = ctx.loaded?.project.attendance || att;
            const idx = liveAtt.guests.findIndex((x) => x.id === g.id);
            if (idx >= 0) liveAtt.guests.splice(idx, 1);
            else if (gi < liveAtt.guests.length) liveAtt.guests.splice(gi, 1);
            ctx.toast('Removed guest', 'info');
            ctx.render();
            await ctx.saveProjectNow();
          },
        }, '✕')),
      ),
    );
  });
  if (!att.guests.length) {
    tbody.append(
      el('tr', null, el('td', { colspan: '7', class: 'muted', style: 'text-align:center;padding:24px' },
        'No guests added yet. Click "+ Add Guest", "Quick-Paste from WhatsApp", or "Import Regular Guests" above—or choose "Blank Sheet Only" to print an empty sign-in table!',
      )),
    );
  }
  tbl.append(tbody);
  root.append(el('div', { style: 'overflow-x:auto' }, tbl));
  return { toolbar: attToolbar, content: root };
}
