// Tab 2 ("Program Notes") — Unified Embedded Microsoft Word-Style Overall Handout Editor!
// - Always saves as a real `Program_Notes.docx` right inside the self-contained project folder
// - 1-click "Upload Existing Word File (.docx)" (imports text & photos via mammoth while archiving original)
// - 1-click "Open in Microsoft Word" button
// - Built-in Wikipedia / Wikimedia Commons composer biography & portrait search
// - Auto-synced Order of Program block + "Speak Selected Text in Program" shortcut
// - 3 print layouts (Standard A4/Letter, Large-Print 14pt, Folded Booklet 2-up) + Multi-Copy Print & Presenter Cue Sheet
import { createItem } from '../../../src/lib/program';
import {
  computeAttendanceCounts,
  defaultProgramNotes,
  type HandoutLayout,
  type PaperSize,
} from '../../../src/lib/program-desktop';
import { buildOrderOfProgramHtml, buildSegmentNotesEntries, stripHtmlToPlain } from '../../../src/lib/program-notes';
import { el, type AppCtx, type TabViewParts } from './app-ctx';

let docxSaveTimer: number | null = null;

export async function flushPendingNotesSave(ctx: AppCtx): Promise<void> {
  if (docxSaveTimer) {
    window.clearTimeout(docxSaveTimer);
    docxSaveTimer = null;
    if (ctx.loaded) {
      try { await ctx.bridge.saveProgramNotesDocx(ctx.loaded.dir, ctx.loaded.project); } catch { /* ignore */ }
    }
  }
}

export function renderNotesTab(ctx: AppCtx): TabViewParts {
  const loaded = ctx.loaded;
  if (!loaded) return { content: el('div', { class: 'card' }, 'Loading program…') };
  const project = loaded.project;
  const dir = loaded.dir;
  const notes = (project.notes ||= defaultProgramNotes(
    ctx.settings.defaultPresenterName,
    ctx.settings.defaultPaperSize,
    ctx.settings.defaultHandoutLayout,
  ));

  const scheduleDocxSave = () => {
    notes.updatedAt = new Date().toISOString();
    ctx.syncProjectDagDom();
    if (docxSaveTimer) window.clearTimeout(docxSaveTimer);
    docxSaveTimer = window.setTimeout(async () => {
      docxSaveTimer = null;
      try {
        await ctx.bridge.saveProgramNotesDocx(dir, project);
        ctx.savedLabel = 'Saved Program_Notes.docx ✓';
        const pill = document.querySelector('[data-saved-pill]');
        if (pill) pill.textContent = ctx.savedLabel;
      } catch { /* retry on next save */ }
    }, 650);
  };

  // Resolve `notes-img://file` -> `su-local://project/...` for live editing display, and swap back on save!
  const toDisplayHtml = (stored: string) =>
    (stored || '').replace(/src=["']notes-img:\/\/([^"']+)["']/gi, (_m, f) =>
      `src="${ctx.bridge.getProjectMediaUrl(dir, `_program_data/notes_images/${decodeURIComponent(f)}`)}" data-notes-img="${f}"`,
    );

  const fromDisplayHtml = (domHtml: string) => {
    const tmp = document.createElement('div');
    tmp.innerHTML = domHtml;
    for (const img of tmp.querySelectorAll('img[data-notes-img]')) {
      const f = img.getAttribute('data-notes-img') || '';
      img.setAttribute('src', `notes-img://${f}`);
      img.removeAttribute('data-notes-img');
    }
    return tmp.innerHTML;
  };

  const attCounts = computeAttendanceCounts(project.attendance?.guests || []);
  const root = el('div', { class: 'col' });

  // ---- Pinned Top Action Bar: Upload Word / Open in Word / Print Copies / PDF / Cue Sheet ----
  const notesToolbar = el('div', { class: 'av-toolbar', 'data-notes-toolbar': '1' },
    el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'btn primary',
        'data-tip': 'Import an existing Microsoft Word (.docx) handout from your computer — keeps your text and photos and saves a safe copy inside this concert folder.',
        onclick: async () => {
          try {
            const res = await ctx.bridge.uploadExistingWordHandout(dir, project);
            if (!res) return;
            project.notes = res.project.notes;
            ctx.toast(`Imported "${res.originalName}" and saved inside this program folder!`, 'ok');
            ctx.render();
          } catch (e: any) { ctx.toast(e?.message || 'Could not open Word document.', 'err'); }
        },
      }, 'Upload Existing Word File (.docx)…'),
      el('button', {
        type: 'button',
        class: 'btn',
        'data-tip': 'Save and open Program_Notes.docx directly inside Microsoft Word or LibreOffice Writer if you prefer editing there.',
        onclick: async () => {
          await ctx.bridge.saveProgramNotesDocx(dir, project);
          await ctx.bridge.openProgramNotesInWord(dir);
        },
      }, 'Open in Microsoft Word'),
      el('button', {
        type: 'button',
        class: 'howto-link',
        'data-howto-lesson': '05_two_card_types',
        'data-tip': 'Watch Guided Video (~1 min): Writing Program Notes, Per-Segment Printed Booklet Notes, On-Screen Cards & Folded Booklet printing.',
        onclick: () => ctx.openQuickGuideModal('05_two_card_types'),
      }, '▶ Watch Guide'),
    ),
    el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'btn ok',
        'data-tip': 'Open the easy Multi-Copy Print box (suggests copy count automatically from your Attendance RSVPs) to print handouts for your audience.',
        onclick: async () => {
          await ctx.bridge.saveProgramNotesDocx(dir, project);
          ctx.openPrintModal('handout');
        },
      }, `Print Handout${attCounts.comingSeats > 0 ? ` (${attCounts.suggestedCopies} copies suggested)` : ' (Choose Copies)…'}`),
      el('button', {
        type: 'button',
        class: 'btn',
        'data-tip': 'Save a clean print-ready Program_Notes.pdf right inside this concert folder (great for sharing on WhatsApp or emailing).',
        onclick: async () => {
          await ctx.bridge.saveProgramNotesDocx(dir, project);
          await ctx.bridge.savePdfDocument(dir, project, 'handout', { layout: notes.layout, paperSize: notes.paperSize });
          ctx.toast('Saved Program_Notes.pdf inside this program folder!', 'ok');
          ctx.triggerAutoGDriveBackup('handout-pdf');
        },
      }, 'Save Handout PDF'),
      el('button', {
        type: 'button',
        class: 'btn',
        'data-tip': 'Print a large-print 16pt cheat sheet just for you — shows every piece, running times, and your private speaking notes.',
        onclick: () => ctx.openPrintModal('cue-sheet'),
      }, 'Print My 16pt Presenter Cue Sheet'),
    ),
  );

  // ---- Cover Details & Print Layout Bar ----
  const coverCard = el('div', { class: 'card col' },
    el('div', { class: 'row-between' },
      el('strong', { style: 'font-family:var(--font-serif);font-size:1.1em' }, 'Handout Cover & Print Layout'),
      notes.originalUploadedDocx && el('span', { class: 'badge ok' }, `Imported from: ${notes.originalUploadedDocx}`),
    ),
    el('div', { class: 'row' },
      el('input', {
        class: 'input', style: 'flex:2;min-width:240px', placeholder: 'Subtitle / Theme (e.g. A Celebration of Romantic Piano)',
        'data-tip': 'Optional subtitle printed right below your concert title on the Program Notes cover and Concert Mode welcome screen.',
        value: notes.subtitle || '',
        oninput: (e: Event) => { notes.subtitle = (e.target as HTMLInputElement).value; scheduleDocxSave(); },
      }),
      el('input', {
        class: 'input', style: 'flex:1;min-width:200px', placeholder: 'Presented by (your name)',
        'data-tip': 'Your name shown on the Program Notes cover and closing Thank-You curtain slide.',
        value: notes.presenterName || '',
        oninput: (e: Event) => { notes.presenterName = (e.target as HTMLInputElement).value; scheduleDocxSave(); },
      }),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row', style: 'cursor:pointer', 'data-tip': 'Automatically prints the numbered Order of Program table on your handout and updates whenever you reorder segments.' },
        el('input', {
          type: 'checkbox',
          checked: notes.includeOrderOfProgram,
          onchange: (e: Event) => { notes.includeOrderOfProgram = (e.target as HTMLInputElement).checked; scheduleDocxSave(); ctx.render(); },
        }),
        'Include Auto-Synced Order of Program',
      ),
      el('label', { class: 'row', style: 'cursor:pointer;font-weight:700', 'data-tip': 'Automatically appends the detailed Printed Program Booklet Notes you wrote inside each Audio/Video segment right after your overall notes.' },
        el('input', {
          type: 'checkbox',
          checked: notes.includeSegmentNotes !== false,
          onchange: (e: Event) => { notes.includeSegmentNotes = (e.target as HTMLInputElement).checked; scheduleDocxSave(); ctx.render(); },
        }),
        'Include Per-Segment Notes ("Notes on the Program")',
      ),
      el('select', {
        class: 'select',
        'data-tip': 'Choose how your printed handout is formatted: Standard Full-Page, Large-Print (14pt easy reading), or Folded 2-up Concert Booklet.',
        onchange: (e: Event) => { notes.layout = (e.target as HTMLSelectElement).value as HandoutLayout; scheduleDocxSave(); },
      },
        el('option', { value: 'standard', selected: notes.layout === 'standard' }, 'Layout: Standard Full-Page'),
        el('option', { value: 'large-print', selected: notes.layout === 'large-print' }, 'Layout: Large-Print (14pt Senior-Friendly)'),
        el('option', { value: 'booklet', selected: notes.layout === 'booklet' }, 'Layout: Folded Booklet (2-up Brochure)'),
      ),
      el('select', {
        class: 'select',
        'data-tip': 'Pick A4 or US Letter paper size to match your printer.',
        onchange: (e: Event) => { notes.paperSize = (e.target as HTMLSelectElement).value as PaperSize; scheduleDocxSave(); },
      },
        el('option', { value: 'A4', selected: notes.paperSize === 'A4' }, 'Paper: A4'),
        el('option', { value: 'Letter', selected: notes.paperSize === 'Letter' }, 'Paper: US Letter'),
      ),
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Choose a picture from your computer to print on the front cover of Program Notes and display on the Concert Mode Lobby screen.',
        onclick: async () => {
          const picked = await ctx.bridge.pickAndStoreImage(dir, 'notes_images');
          if (!picked) return;
          notes.coverImageFile = picked.relFile;
          scheduleDocxSave();
          ctx.render();
        },
      }, notes.coverImageFile ? 'Change Cover Photo…' : '+ Cover Photo…'),
      notes.coverImageFile && el('button', {
        type: 'button',
        class: 'btn sm danger',
        'data-tip': 'Remove the cover photo from your Program Notes and Lobby screen.',
        onclick: async () => {
          if (docxSaveTimer) { window.clearTimeout(docxSaveTimer); docxSaveTimer = null; }
          const liveNotes = ctx.loaded?.project.notes || notes;
          delete liveNotes.coverImageFile;
          liveNotes.updatedAt = new Date().toISOString();
          ctx.toast('Removed cover photo', 'info');
          ctx.render();
          if (ctx.loaded) await ctx.bridge.saveProgramNotesDocx(ctx.loaded.dir, ctx.loaded.project);
        },
      }, 'Remove Cover Photo'),
    ),
  );
  root.append(coverCard);

  // ---- Auto-Synced Order of Program Preview Strip ----
  if (notes.includeOrderOfProgram) {
    const durMap = new Map<string, number>();
    for (const [id, info] of Object.entries(loaded.built)) durMap.set(id, info.durationSec);
    const oopHtml = buildOrderOfProgramHtml(project, durMap);
    if (oopHtml) {
      root.append(
        el('div', { class: 'card', style: 'background:var(--surface-2)' },
          el('div', { class: 'row-between', style: 'margin-bottom:8px' },
            el('strong', null, 'Auto-Synced Order of Program (updates automatically whenever you reorder Audio & Video)'),
            el('span', { class: 'badge ok' }, 'Always in sync ✓'),
          ),
          el('div', { html: oopHtml }),
        ),
      );
    }
  }

  // ---- Embedded Word-Style Page Editor ----
  const editor = el('div', {
    class: 'rte-area word-page',
    contenteditable: 'true',
    html: toDisplayHtml(notes.bodyHtml || ''),
    oninput: () => {
      notes.bodyHtml = fromDisplayHtml(editor.innerHTML);
      scheduleDocxSave();
    },
  });

  const cmd = (c: string, val?: string) => {
    editor.focus();
    document.execCommand(c, false, val);
    notes.bodyHtml = fromDisplayHtml(editor.innerHTML);
    scheduleDocxSave();
  };

  const wordBar = el('div', { class: 'rte-bar', style: 'position:sticky;top:0;z-index:10' },
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Format the current line as a large section Heading.', onclick: () => cmd('formatBlock', 'h2') }, 'Heading'),
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Format the current line as a medium Subheading.', onclick: () => cmd('formatBlock', 'h3') }, 'Subheading'),
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Change the current line back to normal body paragraph text.', onclick: () => cmd('formatBlock', 'p') }, 'Normal'),
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Make selected words Bold.', onclick: () => cmd('bold') }, el('strong', null, 'B')),
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Make selected words Italic (great for song and symphony titles).', onclick: () => cmd('italic') }, el('em', null, 'I')),
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Underline selected words.', onclick: () => cmd('underline') }, el('u', null, 'U')),
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Align the current paragraph to the left margin.', onclick: () => cmd('justifyLeft') }, 'Left'),
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Center the current heading or paragraph on the page.', onclick: () => cmd('justifyCenter') }, 'Center'),
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Start or stop a bulleted list.', onclick: () => cmd('insertUnorderedList') }, '• Bullets'),
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Start or stop a numbered list (1, 2, 3…).', onclick: () => cmd('insertOrderedList') }, '1. List'),
    el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Style the current paragraph as an indented quotation.', onclick: () => cmd('formatBlock', 'blockquote') }, '“ Quote'),
    el('button', {
      type: 'button',
      class: 'btn sm',
      'data-tip': 'Force the next text to begin at the top of a fresh printed page.',
      onclick: () => {
        cmd('insertHTML', '<hr class="pb-page-break" />');
        ctx.toast('Inserted Page Break', 'info');
      },
    }, 'Page Break'),
    el('button', {
      type: 'button',
      class: 'btn sm',
      'data-tip': 'Pick a photo from your computer and insert it neatly into your printed Program Notes.',
      onclick: async () => {
        const picked = await ctx.bridge.pickAndStoreImage(dir, 'notes_images');
        if (!picked) return;
        cmd('insertHTML', `<figure><img src="${picked.url}" data-notes-img="${encodeURIComponent(picked.relFile)}" alt="" /><figcaption>Photo caption</figcaption></figure><p></p>`);
        ctx.toast('Inserted photo into Program Notes!', 'ok');
      },
    }, '+ Insert Photo…'),
    el('button', {
      type: 'button',
      class: 'btn sm primary',
      'data-tip': 'Search Wikipedia & Wikimedia Commons to insert a composer biography and free portrait photo with one click.',
      onclick: () => {
        ctx.openWikiModal({
          bucket: 'notes_images',
          onInsert: ({ title, extract, relFile, url }) => {
            const imgHtml = relFile && url
              ? `<figure><img src="${url}" data-notes-img="${encodeURIComponent(relFile)}" alt="${title}" /><figcaption>${title} (Wikimedia Commons)</figcaption></figure>`
              : '';
            cmd('insertHTML', `<h2>${title}</h2>${imgHtml}<p>${extract}</p><p></p>`);
            ctx.toast(`Inserted "${title}" into Program Notes!`, 'ok');
          },
        });
      },
    }, 'Research on Wikipedia & Wikimedia…'),
    el('button', {
      type: 'button',
      class: 'btn sm',
      'data-tip': 'Turn your highlighted paragraph (or opening lines) into a brand-new Spoken Announcement segment in Audio & Video!',
      onclick: async () => {
        const sel = window.getSelection()?.toString().trim() || '';
        const text = sel || editor.innerText.trim().slice(0, 600);
        if (!text) { ctx.toast('Select a paragraph or write some notes first.', 'err'); return; }
        const it = createItem('mp3', project.nextPanelNum++, {
          voiceId: ctx.settings.defaultVoiceId || 'in_ananya',
          speed: ctx.settings.defaultSpeed || 0.96,
          accentWarmth: ctx.settings.defaultAccentWarmth ?? 0.16,
        });
        it.title = 'Spoken Note from Handout';
        it.mp3Source = 'tts';
        it.ttsHtml = `<p>${text.replace(/</g, '&lt;')}</p>`;
        project.items.push(it);
        ctx.loaded = await ctx.bridge.saveProject(dir, project, 'Created spoken note from Program Notes');
        ctx.activeTab = 'program';
        ctx.activeItemId = it.id;
        ctx.toast('Created a Spoken Announcement segment from your note!', 'ok');
        ctx.render();
      },
    }, 'Speak This in Program →'),
  );

  root.append(
    el('div', { class: 'card col', style: 'padding:0;overflow:hidden;background:var(--surface-2)' },
      wordBar,
      el('div', { style: 'padding:12px 18px 26px' }, editor),
    ),
  );

  // ---- Auto-Synced Per-Segment Printed Notes Preview ("Notes on the Program") ----
  const segEntries = buildSegmentNotesEntries(project);
  const segPreviewCard = el('section', { class: 'card col', 'data-seg-notes-preview': '1', style: 'background:var(--surface-2)' },
    el('div', { class: 'row-between' },
      el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' },
        `Auto-Synced Per-Segment Notes ("Notes on the Program")`,
      ),
      notes.includeSegmentNotes !== false
        ? el('span', { class: segEntries.length ? 'badge ok' : 'badge' },
            segEntries.length
              ? `${segEntries.length} segment${segEntries.length === 1 ? '' : 's'} will be appended in concert order ✓`
              : 'No segment notes written yet',
          )
        : el('span', { class: 'badge warn' }, 'Excluded from printout (check box above to include)'),
    ),
  );
  if (!segEntries.length) {
    segPreviewCard.append(
      el('p', { class: 'muted', style: 'margin:0' },
        'Open any Audio or Video segment in the Audio & Video tab and fill in "Printed Program Booklet Note for This Segment" — each detailed write-up & photo will appear here automatically in exact concert order and print right after your overall notes!',
      ),
    );
  } else {
    for (const entry of segEntries) {
      const plain = stripHtmlToPlain(entry.html).replace(/\s+/g, ' ').trim();
      const imgCount = (entry.html.match(/<img\b/gi) || []).length;
      segPreviewCard.append(
        el('div', { class: 'card row-between', style: 'padding:11px 14px;background:var(--surface);border-left:4px solid var(--accent)' },
          el('div', { class: 'col', style: 'gap:3px;flex:1' },
            el('div', { class: 'row' },
              el('span', { class: 'badge', style: 'background:var(--accent);color:var(--accent-ink)' }, entry.serial),
              el('strong', { style: 'font-size:1.03em' }, entry.title),
              entry.artist && el('span', { class: 'muted', style: 'font-style:italic' }, `— ${entry.artist}`),
              imgCount > 0 && el('span', { class: 'badge ok' }, `${imgCount} photo${imgCount === 1 ? '' : 's'}`),
            ),
            plain && el('span', { class: 'muted', style: 'font-size:0.93em' }, plain.length > 180 ? `${plain.slice(0, 180)}…` : plain),
          ),
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Jump directly to this segment in Audio & Video to edit its Printed Program Booklet Note.',
            onclick: () => {
              ctx.activeTab = 'program';
              ctx.activeItemId = entry.itemId;
              ctx.render();
            },
          }, 'Edit in Segment →'),
        ),
      );
    }
  }
  root.append(segPreviewCard);

  return { toolbar: notesToolbar, content: root };
}
