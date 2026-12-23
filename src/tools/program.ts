// Program Builder (Media, PC only — designed for an intelligent 80-year-old assembling 25–30+ item
// serial-numbered music & video programs: 01_, 02_, 03_...).
// Direction B: Sticky scrollable Left "Program Order" Rail + Focus-Mode Collapsible Cards on the right.
// Zero technical jargon anywhere in visible UI; zero WASM/models loaded on tab open.
import {
  h, button, progress, downloadBlob, copy, toast, fmtTime, fmtBytes, errMsg,
  type Mount,
} from '../ui';
import { VOICES, ACCENT_WARMTHS, voiceById } from '../lib/voices';
import { ttsSettings } from '../settings';
import {
  PAUSE_PRESETS,
  createEmptyProject,
  createExampleProject,
  createItem,
  makeClipRow,
  itemFilename,
  itemExt,
  stableClipFilename,
  formatPauseTag,
  matchUploadedClips,
  needsAudioProcessing,
  needsVideoProcessing,
  richHtmlToNarration,
  countNarrationWords,
  estimateNarrationSeconds,
  extractUploadedDocumentToHtml,
  serializeProject,
  parseProject,
  buildM3uPlaylist,
  safeFileStem,
  type ProgramProject,
  type ProgramItem,
  type ItemKind,
  type TargetOS,
  type ClipMode,
  type VideoTransition,
  type VideoResolution,
  type SoundPreset,
  type VideoLook,
} from '../lib/program';
import {
  buildItemScriptPlan,
  buildMasterScriptPlan,
  buildBundledScriptsSnapshot,
  renderWindowsBat,
  renderLinuxSh,
  renderSetupWindowsBat,
  renderSetupLinuxSh,
  scriptFilenameForItem,
  formatReadableCommands,
} from '../lib/program-scripts';
import './program.css';

interface BuiltMedia {
  blob: Blob;
  url: string;
  durationSec: number;
  noteText: string;
}

type FilterMode = 'all' | 'todo' | 'ready';

function detectDesktopOS(): TargetOS {
  const ua = `${navigator.userAgent || ''} ${(navigator as any).userAgentData?.platform || ''}`;
  return /linux/i.test(ua) && !/windows/i.test(ua) ? 'linux' : 'windows';
}

function sanitizeEditorHtml(rawHtml: string): string {
  const doc = new DOMParser().parseFromString(rawHtml || '', 'text/html');
  for (const bad of doc.querySelectorAll('script, style, iframe, object, embed, link, meta')) bad.remove();
  for (const el of doc.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      const k = attr.name.toLowerCase();
      if (k.startsWith('on') || k === 'style') el.removeAttribute(attr.name);
      if (k === 'href' && !/^(https?:|mailto:)/i.test(attr.value)) el.removeAttribute(attr.name);
    }
  }
  return doc.body.innerHTML;
}

function makePauseChipHtml(seconds: number): string {
  const label = `${seconds}s pause`;
  return ` <span class="pb-inline-pause" data-pause="${seconds}" contenteditable="false">${label}</span> `;
}

export const mount: Mount = (root) => {
  const ttsSaved = ttsSettings.get();
  let project: ProgramProject = createEmptyProject(detectDesktopOS());
  let activeId: string | null = null;
  let expandAll = false;
  let filterMode: FilterMode = 'all';
  let insertMenuAt: number | null = null;
  let undoDeleted: { item: ProgramItem; index: number; built?: BuiltMedia; uploadedClips?: Map<number, File>; uploadedMain?: File } | null = null;
  let batchBusy = false;

  // Ephemeral in-memory media state (never saved into .suprogram.json — 100% stateless!)
  const builtMap = new Map<string, BuiltMedia>();
  const ytUploadedClips = new Map<string, Map<number, File>>(); // itemId -> (clipIdx -> File)
  const localUploadedMain = new Map<string, File>();            // itemId -> File (for upload mode)
  const openInlinePreview = new Set<string>();                  // collapsed items currently playing inline
  const blobUrls = new Set<string>();
  const busyItems = new Map<string, string>();                  // itemId -> status label

  const liveRegion = h('div', { class: 'pb-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { liveRegion.textContent = msg; };

  function makeUrl(blob: Blob): string {
    const u = URL.createObjectURL(blob);
    blobUrls.add(u);
    return u;
  }

  function revokeUrl(url?: string) {
    if (!url) return;
    if (blobUrls.has(url)) {
      URL.revokeObjectURL(url);
      blobUrls.delete(url);
    }
  }

  function setBuilt(itemId: string, blob: Blob, durationSec: number, noteText: string) {
    const old = builtMap.get(itemId);
    if (old) revokeUrl(old.url);
    builtMap.set(itemId, { blob, url: makeUrl(blob), durationSec, noteText });
  }

  function clearBuilt(itemId: string) {
    const old = builtMap.get(itemId);
    if (old) revokeUrl(old.url);
    builtMap.delete(itemId);
  }

  function defaultVoiceId(): string {
    const saved = ttsSettings.get().voice;
    const v = voiceById(saved);
    return v && v.engine !== 'system' ? v.id : 'in_ananya';
  }

  function isReady(item: ProgramItem): boolean {
    return builtMap.has(item.id);
  }

  function estimatedDuration(item: ProgramItem): number {
    const built = builtMap.get(item.id);
    if (built && built.durationSec > 0) return built.durationSec;
    if (item.kind === 'pause') return item.pauseSeconds;
    if (item.kind === 'mp3' && item.mp3Source === 'tts') {
      return estimateNarrationSeconds(richHtmlToNarration(item.ttsHtml), item.speed);
    }
    return 0;
  }

  function clipMapOf(itemId: string): Map<number, File> {
    let m = ytUploadedClips.get(itemId);
    if (!m) { m = new Map(); ytUploadedClips.set(itemId, m); }
    return m;
  }

  function addItem(kind: ItemKind, atIndex?: number) {
    const saved = ttsSettings.get();
    const item = createItem(kind, project.nextPanelNum++, {
      voiceId: defaultVoiceId(),
      speed: saved.speed,
      accentWarmth: 0.3,
      pauseSeconds: 5,
    });
    const idx = atIndex !== undefined ? Math.max(0, Math.min(project.items.length, atIndex)) : project.items.length;
    project.items.splice(idx, 0, item);
    activeId = item.id;
    insertMenuAt = null;
    undoDeleted = null;
    if (filterMode === 'ready') filterMode = 'all';
    render();
    if (kind === 'pause') {
      void buildPauseItem(item);
    }
    announce(`Added item ${idx + 1}: ${item.title}.`);
  }

  function moveItem(idx: number, delta: -1 | 1) {
    const next = idx + delta;
    if (next < 0 || next >= project.items.length) return;
    const [it] = project.items.splice(idx, 1);
    project.items.splice(next, 0, it);
    render();
    announce(`Moved ${it.title} to position ${next + 1}.`);
  }

  function removeItem(idx: number) {
    const [item] = project.items.splice(idx, 1);
    if (!item) return;
    undoDeleted = {
      item,
      index: idx,
      built: builtMap.get(item.id),
      uploadedClips: ytUploadedClips.get(item.id),
      uploadedMain: localUploadedMain.get(item.id),
    };
    builtMap.delete(item.id);
    ytUploadedClips.delete(item.id);
    localUploadedMain.delete(item.id);
    openInlinePreview.delete(item.id);
    if (activeId === item.id) {
      activeId = project.items[Math.min(idx, project.items.length - 1)]?.id ?? null;
    }
    render();
    announce(`Removed ${item.title}. Click Undo to bring it back.`);
  }

  function restoreDeleted() {
    if (!undoDeleted) return;
    const { item, index, built, uploadedClips, uploadedMain } = undoDeleted;
    project.items.splice(Math.min(index, project.items.length), 0, item);
    if (built) builtMap.set(item.id, built);
    if (uploadedClips) ytUploadedClips.set(item.id, uploadedClips);
    if (uploadedMain) localUploadedMain.set(item.id, uploadedMain);
    activeId = item.id;
    undoDeleted = null;
    render();
    toast(`Restored "${item.title}"`, 'ok');
  }

  // ---- Media Builders (Lazy!) ----
  async function buildPauseItem(item: ProgramItem, silentToast = false) {
    busyItems.set(item.id, `Creating ${formatPauseTag(item.pauseSeconds)} pause…`);
    render();
    try {
      const { makeSilenceMp3 } = await import('../lib/program-media');
      const res = await makeSilenceMp3(item.pauseSeconds);
      setBuilt(item.id, res.blob, res.durationSec, `${formatPauseTag(item.pauseSeconds)} quiet pause`);
      if (!silentToast) toast(`Created ${formatPauseTag(item.pauseSeconds)} quiet pause`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      busyItems.delete(item.id);
      render();
    }
  }

  async function buildTtsItem(item: ProgramItem, silentToast = false) {
    const narration = richHtmlToNarration(item.ttsHtml);
    if (!narration) {
      if (!silentToast) toast('Type or upload some text for this speech first.', 'info');
      return;
    }
    busyItems.set(item.id, 'Starting natural voice…');
    render();
    try {
      const { synthesizeNarrationMp3 } = await import('../lib/program-media');
      const res = await synthesizeNarrationMp3(narration, {
        voiceId: item.voiceId,
        speed: item.speed,
        accentWarmth: item.accentWarmth,
        onProgress: (_pct, label) => {
          busyItems.set(item.id, label);
          const el = root.querySelector(`[data-busy="${item.id}"]`);
          if (el) el.textContent = label;
        },
      });
      const vLabel = voiceById(item.voiceId)?.label.split('—')[0].trim() || 'Voice';
      setBuilt(item.id, res.blob, res.durationSec, vLabel);
      if (!silentToast) toast(`Created spoken audio (${fmtTime(res.durationSec)})`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      busyItems.delete(item.id);
      render();
    }
  }

  async function acceptPassThroughFile(item: ProgramItem, file: File, noteText: string) {
    const { probeMediaDuration } = await import('../lib/program-media');
    const dur = await probeMediaDuration(file, item.kind === 'mp4' ? 'video' : 'audio');
    setBuilt(item.id, file, dur, noteText);
  }

  async function buildMediaItem(item: ProgramItem) {
    const isVideo = item.kind === 'mp4';
    let files: File[] = [];
    if ((isVideo && item.mp4Source === 'upload') || (!isVideo && item.mp3Source === 'upload')) {
      const main = localUploadedMain.get(item.id);
      if (!main) { toast(`Please choose a ${isVideo ? 'video' : 'sound'} file first.`, 'info'); return; }
      files = [main];
    } else {
      const map = clipMapOf(item.id);
      files = item.clips.map((_, i) => map.get(i)).filter((f): f is File => Boolean(f));
      if (!files.length) {
        toast('Please drop or pick the downloaded clip file(s) first.', 'info');
        return;
      }
    }

    const needsProc = isVideo ? needsVideoProcessing(item, files.length) : needsAudioProcessing(item, files.length);
    if (!needsProc && files.length === 1) {
      await acceptPassThroughFile(item, files[0], 'Original quality');
      render();
      toast(`Ready: ${item.title}`, 'ok');
      return;
    }

    busyItems.set(item.id, isVideo ? 'Preparing video studio…' : 'Preparing audio studio…');
    render();
    try {
      const mod = await import('../lib/program-media');
      const onProgress = (_pct: number, label: string) => {
        busyItems.set(item.id, label);
        const el = root.querySelector(`[data-busy="${item.id}"]`);
        if (el) el.textContent = label;
      };
      const res = isVideo
        ? await mod.buildVideoInBrowser(files, item.videoPolish, onProgress)
        : await mod.buildAudioInBrowser(files, item.audioPolish, onProgress);
      setBuilt(item.id, res.blob, res.durationSec, files.length > 1 ? `Joined ${files.length} clips` : 'Polished');
      toast(`Built "${item.title}" (${fmtTime(res.durationSec)})`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      busyItems.delete(item.id);
      render();
    }
  }

  async function buildAllSpeechesAndPauses() {
    if (batchBusy) return;
    const targets = project.items.filter((it) => {
      if (isReady(it)) return false;
      if (it.kind === 'pause') return true;
      if (it.kind === 'mp3' && it.mp3Source === 'tts' && richHtmlToNarration(it.ttsHtml).length > 0) return true;
      return false;
    });
    if (!targets.length) {
      toast('All speeches with text and all quiet pauses are already ready!', 'info');
      return;
    }
    batchBusy = true;
    render();
    let okCount = 0;
    for (let i = 0; i < targets.length; i++) {
      const it = targets[i];
      announce(`Building item ${i + 1} of ${targets.length}: ${it.title}`);
      if (it.kind === 'pause') await buildPauseItem(it, true);
      else await buildTtsItem(it, true);
      if (isReady(it)) okCount++;
    }
    batchBusy = false;
    render();
    toast(`Finished building ${okCount} of ${targets.length} items.`, 'ok');
  }

  // ---- Matched Clip Ingestion (Single Panel OR Whole Folder) ----
  async function ingestClips(files: File[], restrictItemId?: string) {
    if (!files.length) return;
    const scope = restrictItemId ? project.items.filter((i) => i.id === restrictItemId) : project.items;
    const names = files.map((f) => f.name);
    const res = matchUploadedClips(scope, names);

    let applied = 0;
    const touchedItems = new Set<ProgramItem>();

    for (const hit of res.matched) {
      const item = project.items.find((i) => i.id === hit.itemId);
      if (!item) continue;
      const file = files[hit.fileIndex];
      if (hit.clipIndex === 'joined') {
        await acceptPassThroughFile(item, file, 'Joined on your computer');
        applied++;
        continue;
      }
      clipMapOf(item.id).set(hit.clipIndex, file);
      touchedItems.add(item);
      applied++;
    }

    // If uploading directly into a single panel and names didn't follow the p3_... pattern, assign sequentially!
    if (restrictItemId && res.unmatched.length) {
      const item = project.items.find((i) => i.id === restrictItemId);
      if (item) {
        const map = clipMapOf(item.id);
        for (const fi of res.unmatched) {
          let slot = item.clips.findIndex((_, idx) => !map.has(idx));
          if (slot < 0) {
            slot = item.clips.length;
            item.clips.push(makeClipRow(`${item.id}_c${slot + 1}`, { mode: 'whole', label: files[fi].name }));
          }
          map.set(slot, files[fi]);
          touchedItems.add(item);
          applied++;
        }
      }
    }

    // Auto-mark instant pass-through Ready if 1 single clip with no polish needed!
    for (const item of touchedItems) {
      const map = clipMapOf(item.id);
      if (item.clips.length === 1 && map.size === 1) {
        const only = map.get(0);
        const needs = item.kind === 'mp4' ? needsVideoProcessing(item, 1) : needsAudioProcessing(item, 1);
        if (only && !needs) {
          await acceptPassThroughFile(item, only, 'Original quality');
        }
      }
    }

    render();
    if (applied > 0) {
      toast(`Matched ${applied} clip file${applied === 1 ? '' : 's'} into your program.`, 'ok');
      announce(`Matched ${applied} clip files.`);
    } else {
      toast('No files matched the clip names (e.g. p1_..._clip1.mp4). You can also upload directly inside a panel.', 'info');
    }
  }

  // ---- Project Export / Import, Folder Save & ZIP Export ----
  function downloadProjectFile() {
    const scripts = buildBundledScriptsSnapshot(project);
    const json = serializeProject(project, scripts);
    const fname = `${safeFileStem(project.title, 'My_Program', 48)}.suprogram.json`;
    downloadBlob(new Blob([json], { type: 'application/json' }), fname);
    toast(`Saved project file: ${fname} (${fmtBytes(json.length)})`, 'ok');
  }

  async function importProjectFile(file: File) {
    try {
      const { project: loaded } = parseProject(await file.text());
      for (const id of [...builtMap.keys()]) clearBuilt(id);
      ytUploadedClips.clear();
      localUploadedMain.clear();
      openInlinePreview.clear();
      undoDeleted = null;
      project = loaded;
      activeId = project.items[0]?.id ?? null;
      filterMode = 'all';
      render();
      toast(`Opened "${project.title}" (${project.items.length} items). Quiet pauses are rebuilding automatically…`, 'ok');
      // Auto-build all quiet pauses cleanly right away (< 0.2s each!)
      for (const it of project.items) {
        if (it.kind === 'pause') await buildPauseItem(it, true);
      }
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  }

  function downloadMasterScript() {
    const master = buildMasterScriptPlan(project);
    if (!master.cmds.length) {
      toast(master.problems[0]?.problem || 'Add at least one YouTube link in an Audio or Video panel first.', 'info');
      return;
    }
    const isWin = project.os === 'windows';
    const text = isWin
      ? renderWindowsBat(master.cmds, `${project.title} (All YouTube Clips)`)
      : renderLinuxSh(master.cmds, `${project.title} (All YouTube Clips)`);
    const fname = `${safeFileStem(project.title, 'Program', 32)}_get_all_clips.${isWin ? 'bat' : 'sh'}`;
    downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), fname);
    toast(`Saved ${fname} (${master.cmds.length} step${master.cmds.length === 1 ? '' : 's'}). Double-click it on your computer!`, 'ok');
  }

  function readyEntries(): Array<{ name: string; item: ProgramItem; built: BuiltMedia }> {
    const out: Array<{ name: string; item: ProgramItem; built: BuiltMedia }> = [];
    project.items.forEach((item, idx) => {
      const built = builtMap.get(item.id);
      if (built) out.push({ name: itemFilename(idx, project.items.length, item), item, built });
    });
    return out;
  }

  async function saveAllToFolder() {
    const entries = readyEntries();
    if (!entries.length) { toast('Build or upload at least one item first.', 'info'); return; }
    const pickDir = (window as any).showDirectoryPicker;
    if (typeof pickDir !== 'function') {
      toast('Your browser does not support saving straight to a folder — use "Download All as ZIP" instead.', 'info');
      return;
    }
    try {
      const dir = await pickDir({ mode: 'readwrite' });
      const durs = new Map<string, number>();
      for (const e of entries) {
        const fh = await dir.getFileHandle(e.name, { create: true });
        const w = await fh.createWritable();
        await w.write(e.built.blob);
        await w.close();
        durs.set(e.item.id, e.built.durationSec);
      }
      // Also write 00_Program.m3u playlist + stateless project backup
      const m3uHandle = await dir.getFileHandle('00_Program.m3u', { create: true });
      const mw = await m3uHandle.createWritable();
      await mw.write(buildM3uPlaylist(entries.map((e) => e.item), durs));
      await mw.close();

      const projHandle = await dir.getFileHandle(`${safeFileStem(project.title, 'Program', 36)}.suprogram.json`, { create: true });
      const pw = await projHandle.createWritable();
      await pw.write(serializeProject(project, buildBundledScriptsSnapshot(project)));
      await pw.close();

      toast(`Saved ${entries.length} numbered files + playlist straight into your folder!`, 'ok');
    } catch (e: any) {
      if (e?.name !== 'AbortError') toast(errMsg(e), 'err');
    }
  }

  async function downloadAllZip() {
    const entries = readyEntries();
    if (!entries.length) { toast('Build or upload at least one item first.', 'info'); return; }
    try {
      const { zipSync, strToU8 } = await import('fflate');
      const files: Record<string, Uint8Array> = {};
      const durs = new Map<string, number>();
      for (const e of entries) {
        files[e.name] = new Uint8Array(await e.built.blob.arrayBuffer());
        durs.set(e.item.id, e.built.durationSec);
      }
      files['00_Program.m3u'] = strToU8(buildM3uPlaylist(entries.map((e) => e.item), durs));
      files[`${safeFileStem(project.title, 'Program', 36)}.suprogram.json`] = strToU8(
        serializeProject(project, buildBundledScriptsSnapshot(project)),
      );
      const zipped = zipSync(files, { level: 0 }); // audio/video already compressed -> level 0 is instant!
      const zipName = `${safeFileStem(project.title, 'Music_Program', 42)}.zip`;
      downloadBlob(new Blob([zipped as BlobPart], { type: 'application/zip' }), zipName);
      toast(`Downloaded ${zipName} (${entries.length} numbered files, ${fmtBytes(zipped.length)})`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  }

  // Hidden shared file inputs
  const importProjIn = h('input', { type: 'file', accept: '.json,.suprogram.json,application/json', hidden: true, 'aria-label': 'Import saved project file' }) as HTMLInputElement;
  importProjIn.addEventListener('change', () => {
    const f = importProjIn.files?.[0];
    importProjIn.value = '';
    if (f) void importProjectFile(f);
  });

  const folderClipsIn = h('input', { type: 'file', multiple: true, accept: 'video/*,audio/*,.mp4,.mp3,.m4a,.wav,.webm,.mkv', hidden: true, 'aria-label': 'Load downloaded clips folder' }) as HTMLInputElement;
  folderClipsIn.addEventListener('change', () => {
    const fs = Array.from(folderClipsIn.files || []);
    folderClipsIn.value = '';
    if (fs.length) void ingestClips(fs);
  });

  // ---- UI Builders ----
  function renderTopBar(): HTMLElement {
    const titleIn = h('input', {
      type: 'text',
      class: 'input pb-title-in',
      value: project.title,
      placeholder: 'Name your program…',
      'aria-label': 'Program name',
    }) as HTMLInputElement;
    titleIn.addEventListener('input', () => { project.title = titleIn.value; });

    const osSeg = h('div', { class: 'pb-seg', role: 'radiogroup', 'aria-label': 'Computer operating system' },
      ...(['windows', 'linux'] as TargetOS[]).map((os) =>
        h('button', {
          type: 'button',
          role: 'radio',
          'aria-checked': String(project.os === os),
          class: ['pb-seg-btn', project.os === os && 'on'],
          onclick: () => { project.os = os; render(); },
        }, os === 'windows' ? 'Windows (.bat)' : 'Linux (.sh)'),
      ),
    );

    const textSeg = h('div', { class: 'pb-seg', role: 'radiogroup', 'aria-label': 'Text size' },
      ...([false, true] as boolean[]).map((lg) =>
        h('button', {
          type: 'button',
          role: 'radio',
          'aria-checked': String(project.largeText === lg),
          class: ['pb-seg-btn', project.largeText === lg && 'on'],
          onclick: () => { project.largeText = lg; render(); },
        }, lg ? 'Large text' : 'Normal'),
      ),
    );

    const master = buildMasterScriptPlan(project);
    const setupDetails = h('details', { class: 'pb-setup' },
      h('summary', { class: 'pb-setup-sum' }, 'First time downloading YouTube clips on this computer?'),
      h('div', { class: 'pb-setup-body' },
        h('p', { class: 'small' },
          'To keep your videos private and follow YouTube’s rules, clips are downloaded on your own computer using a free helper program. You only need to set it up once:',
        ),
        h('div', { class: 'pb-row-wrap' },
          button(
            project.os === 'windows' ? 'Download 1-Time Windows Setup (.bat)' : 'Download 1-Time Linux Setup (.sh)',
            () => {
              const isWin = project.os === 'windows';
              const txt = isWin ? renderSetupWindowsBat() : renderSetupLinuxSh();
              const fn = isWin ? 'superutils-setup-windows.bat' : 'superutils-setup-linux.sh';
              downloadBlob(new Blob([txt], { type: 'text/plain;charset=utf-8' }), fn);
              toast(`Saved ${fn}. Double-click it once to install the free helper.`, 'ok');
            },
            { small: true, icon: 'Download' },
          ),
          h('span', { class: 'small muted' },
            project.os === 'windows'
              ? 'Double-click the saved file once and press any key when finished.'
              : 'In Terminal, run: bash superutils-setup-linux.sh',
          ),
        ),
      ),
    );

    const DESKTOP_REL = 'https://github.com/ddastoor/superutils/releases/download/program-builder-desktop';
    const desktopStrip = h('div', { class: 'pb-desktop-bar' },
      h('div', { class: 'pb-desktop-copy' },
        h('strong', null, 'Want the 1-Click Desktop App (No Command Line)?'),
        h('span', { class: 'small muted' }, 'Includes automatic YouTube clips, Concert Mode, Rehearsal, Word Program Notes, Attendance Sheet & Google Drive backup.'),
      ),
      h('div', { class: 'pb-row-wrap' },
        h('a', {
          class: ['btn', 'btn-sm', project.os === 'windows' ? 'btn-primary' : 'btn-secondary', 'pb-dl-link'],
          href: `${DESKTOP_REL}/Program-Builder-Windows-Setup.exe`,
          target: '_blank',
          rel: 'noopener noreferrer',
        }, 'Download for Windows (.exe)'),
        h('a', {
          class: ['btn', 'btn-sm', project.os === 'linux' ? 'btn-primary' : 'btn-secondary', 'pb-dl-link'],
          href: `${DESKTOP_REL}/Program-Builder-Linux.AppImage`,
          target: '_blank',
          rel: 'noopener noreferrer',
        }, 'Download for Linux (.AppImage)'),
        h('a', {
          class: ['btn', 'btn-sm', 'btn-ghost', 'pb-dl-link'],
          href: `${DESKTOP_REL}/Program-Builder-Linux.deb`,
          target: '_blank',
          rel: 'noopener noreferrer',
        }, 'Linux (.deb)'),
      ),
    );

    return h('div', { class: 'pb-top' },
      desktopStrip,
      h('div', { class: 'pb-top-row' },
        titleIn,
        h('div', { class: 'pb-row-wrap' },
          h('span', { class: 'small muted' }, 'My computer:'),
          osSeg,
          h('span', { class: 'small muted' }, 'Text:'),
          textSeg,
        ),
      ),
      h('div', { class: 'pb-top-row' },
        h('div', { class: 'pb-row-wrap' },
          button('Export Project', () => downloadProjectFile(), { small: true, icon: 'Save' }),
          button('Import Project', () => importProjIn.click(), { small: true, icon: 'Upload' }),
          ...(master.totalYoutubePanels > 0
            ? [
                button(`Download ALL YouTube Clips (${master.cmds.length})`, () => downloadMasterScript(), { small: true, variant: 'secondary', icon: 'Download' }),
                button('Load Downloaded Clips Folder', () => folderClipsIn.click(), { small: true, variant: 'secondary', icon: 'FolderOpen' }),
              ]
            : []),
        ),
        h('span', { class: 'small muted' }, `${project.items.length} item${project.items.length === 1 ? '' : 's'} in program`),
      ),
      setupDetails,
    );
  }

  function renderWelcomeEmpty(): HTMLElement {
    const starter = (cls: string, iconName: string, title: string, desc: string, cta: string, kind: ItemKind) =>
      h('button', {
        type: 'button',
        class: ['pb-starter', cls],
        onclick: () => addItem(kind),
      },
        h('span', { class: 'pb-starter-tag' }, iconName),
        h('strong', { class: 'pb-starter-title' }, title),
        h('span', { class: 'pb-starter-desc' }, desc),
        h('span', { class: 'pb-starter-cta' }, cta),
      );

    return h('div', { class: 'pb-welcome' },
      h('h2', { class: 'pb-w-title' }, 'What would you like to add first?'),
      h('p', { class: 'pb-w-sub muted' },
        'Each item you add gets its own numbered card (01, 02, 03…). You can move items up or down anytime, and the filenames renumber automatically.',
      ),
      h('div', { class: 'pb-starter-grid' },
        starter('s-audio', 'AUDIO · MP3', 'Add Audio (MP3)', 'Type or upload a Word/text speech to read aloud in a natural voice, take sound from YouTube, or pick an existing MP3.', '+ Start with Audio →', 'mp3'),
        starter('s-video', 'VIDEO · MP4', 'Add Video (MP4)', 'Use a full YouTube video, pick specific moments from one or more videos to join together, or upload an existing MP4.', '+ Start with Video →', 'mp4'),
        starter('s-pause', 'PAUSE · MP3', 'Add Quiet Pause (MP3)', 'Insert a calm silent break between songs or speeches (2s, 3s, 5s, 10s, 15s, 20s, or custom seconds).', '+ Start with Pause →', 'pause'),
      ),
      h('div', { class: 'pb-demo-row' },
        h('span', { class: 'small muted' }, 'Want to see how a finished program works? '),
        button('Load a 3-item example program', () => {
          project = createExampleProject(project.os);
          activeId = project.items[0].id;
          render();
          void buildPauseItem(project.items[1], true);
          toast('Loaded 3-item example program.', 'ok');
        }, { small: true, variant: 'ghost' }),
      ),
    );
  }

  function renderInsertBar(atIndex: number): HTMLElement {
    const open = insertMenuAt === atIndex;
    if (!open) {
      return h('div', { class: 'pb-insert' },
        h('button', {
          type: 'button',
          class: 'pb-insert-btn',
          onclick: () => { insertMenuAt = atIndex; render(); },
        }, atIndex === 0 ? '+ Insert item at the start' : `+ Insert item after ${String(atIndex).padStart(2, '0')}`),
      );
    }
    return h('div', { class: 'pb-insert-menu' },
      h('span', { class: 'small muted' }, 'Insert here:'),
      button('+ Audio (MP3)', () => addItem('mp3', atIndex), { small: true }),
      button('+ Video (MP4)', () => addItem('mp4', atIndex), { small: true }),
      button('+ Quiet Pause', () => addItem('pause', atIndex), { small: true }),
      button('Cancel', () => { insertMenuAt = null; render(); }, { small: true, variant: 'ghost' }),
    );
  }

  function renderInlinePlayer(item: ProgramItem, built: BuiltMedia): HTMLElement {
    const isVid = item.kind === 'mp4';
    const mediaEl = isVid
      ? h('video', { class: 'pb-video-prev', src: built.url, controls: true, preload: 'metadata' })
      : h('audio', { class: 'pb-audio-prev', src: built.url, controls: true, preload: 'metadata' });
    return h('div', { class: 'pb-preview-box' },
      mediaEl,
      h('div', { class: 'small muted' },
        `${built.noteText}${built.durationSec > 0 ? ` · ${fmtTime(built.durationSec)}` : ''} · ${fmtBytes(built.blob.size)}`,
      ),
    );
  }

  // ---- Rich Text Editor + TTS Panel Body ----
  function renderTtsBody(item: ProgramItem): HTMLElement {
    const vsel = h('select', { class: 'input', 'aria-label': `Speaker voice for ${item.title}` }) as HTMLSelectElement;
    for (const [groupName, list] of VOICES) {
      const og = h('optgroup', { label: groupName });
      for (const v of list) {
        if (v.engine === 'system') continue;
        og.appendChild(h('option', { value: v.id }, v.label));
      }
      if (og.childNodes.length) vsel.appendChild(og);
    }
    vsel.value = voiceById(item.voiceId) ? item.voiceId : 'in_ananya';
    const curVoice = voiceById(vsel.value);

    vsel.addEventListener('change', () => {
      item.voiceId = vsel.value;
      ttsSettings.set({ voice: vsel.value });
      clearBuilt(item.id);
      render();
    });

    const warmthSel = h('select', { class: 'input', 'aria-label': `Indian accent warmth for ${item.title}` }) as HTMLSelectElement;
    for (const [val, lbl] of ACCENT_WARMTHS) warmthSel.appendChild(h('option', { value: val }, lbl));
    warmthSel.value = ACCENT_WARMTHS.some(([v]) => Number(v) === item.accentWarmth) ? String(item.accentWarmth) : '0.3';
    warmthSel.addEventListener('change', () => {
      item.accentWarmth = Number(warmthSel.value);
      clearBuilt(item.id);
    });

    const speedSel = h('select', { class: 'input', 'aria-label': `Reading speed for ${item.title}` }) as HTMLSelectElement;
    for (const [val, lbl] of [['0.8', '0.8× Slow & clear'], ['0.9', '0.9× Relaxed'], ['1', '1.0× Normal'], ['1.15', '1.15× Brisk'], ['1.25', '1.25× Fast']]) {
      speedSel.appendChild(h('option', { value: val }, lbl));
    }
    speedSel.value = String(item.speed);
    speedSel.addEventListener('change', () => {
      item.speed = Number(speedSel.value);
      ttsSettings.set({ speed: item.speed });
      clearBuilt(item.id);
    });

    // Rich text contentEditable area
    const editor = h('div', {
      class: 'pb-rte-area',
      contenteditable: 'true',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': `Speech script for ${item.title}`,
      spellcheck: 'true',
    });
    editor.innerHTML = sanitizeEditorHtml(item.ttsHtml);

    const countEl = h('div', { class: 'small muted' }, '');
    const syncCount = () => {
      item.ttsHtml = editor.innerHTML;
      const nar = richHtmlToNarration(item.ttsHtml);
      const w = countNarrationWords(nar);
      const sec = estimateNarrationSeconds(nar, item.speed);
      countEl.textContent = w ? `${w} words · about ${fmtTime(sec)}` : 'Type your speech above, or upload a Word (.docx) or text file.';
    };
    syncCount();

    editor.addEventListener('input', () => {
      syncCount();
    });

    editor.addEventListener('paste', (ev: ClipboardEvent) => {
      const html = ev.clipboardData?.getData('text/html');
      const plain = ev.clipboardData?.getData('text/plain');
      if (html) {
        ev.preventDefault();
        document.execCommand('insertHTML', false, sanitizeEditorHtml(html));
        syncCount();
      } else if (plain) {
        ev.preventDefault();
        document.execCommand('insertText', false, plain);
        syncCount();
      }
    });

    const docUpload = h('input', { type: 'file', accept: '.docx,.txt,.md,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document', hidden: true, 'aria-label': `Upload Word or text file for ${item.title}` }) as HTMLInputElement;
    docUpload.addEventListener('change', async () => {
      const f = docUpload.files?.[0];
      docUpload.value = '';
      if (!f) return;
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const html = extractUploadedDocumentToHtml(bytes, f.name);
        item.ttsHtml = html;
        editor.innerHTML = sanitizeEditorHtml(html);
        clearBuilt(item.id);
        syncCount();
        toast(`Loaded text from ${f.name}`, 'ok');
      } catch (e) {
        toast(errMsg(e), 'err');
      }
    });

    const execCmd = (cmd: string, val?: string) => {
      editor.focus();
      document.execCommand(cmd, false, val);
      syncCount();
    };

    const insertPause = (sec: number) => {
      editor.focus();
      document.execCommand('insertHTML', false, makePauseChipHtml(sec));
      syncCount();
    };

    const rteToolbar = h('div', { class: 'pb-rte-bar', role: 'toolbar', 'aria-label': 'Text formatting tools' },
      h('button', { type: 'button', class: 'pb-rte-btn', onclick: () => execCmd('bold') }, 'Bold'),
      h('button', { type: 'button', class: 'pb-rte-btn', onclick: () => execCmd('italic') }, 'Italic'),
      h('button', { type: 'button', class: 'pb-rte-btn', onclick: () => execCmd('underline') }, 'Underline'),
      h('button', { type: 'button', class: 'pb-rte-btn', onclick: () => execCmd('formatBlock', 'h3') }, 'Heading'),
      h('button', { type: 'button', class: 'pb-rte-btn', onclick: () => execCmd('insertUnorderedList') }, 'Bullets'),
      h('button', { type: 'button', class: 'pb-rte-btn', onclick: () => execCmd('undo') }, 'Undo'),
      h('button', { type: 'button', class: 'pb-rte-btn', onclick: () => execCmd('redo') }, 'Redo'),
      h('span', { class: 'pb-rte-sep', 'aria-hidden': 'true' }),
      ...([0.5, 1, 2, 3] as const).map((sec) =>
        h('button', {
          type: 'button',
          class: 'pb-pause-chip-btn',
          onclick: () => insertPause(sec),
        }, `+ ${sec}s Pause`),
      ),
      h('button', {
        type: 'button',
        class: 'pb-rte-btn pb-rte-upload',
        onclick: () => docUpload.click(),
      }, 'Upload Word (.docx) / Text'),
      docUpload,
    );

    const voiceHint = curVoice?.remote
      ? `First time using this voice downloads ~${curVoice.remote.mb} MB once and saves it inside your browser.`
      : curVoice?.blend
        ? 'Polished subtle Indian English voice — adjust Accent Warmth to make the Indian touch lighter or warmer.'
        : 'Runs privately right on your computer.';

    const built = builtMap.get(item.id);
    const busyMsg = busyItems.get(item.id);

    return h('div', { class: 'pb-section' },
      h('div', { class: 'pb-voice-grid' },
        h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Speaker voice'), vsel),
        ...(curVoice?.blend ? [h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Indian accent warmth'), warmthSel)] : []),
        h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Reading speed'), speedSel),
      ),
      h('div', { class: 'small muted' }, voiceHint),
      h('div', { class: 'pb-rte-wrap' }, rteToolbar, editor),
      h('div', { class: 'pb-row-between' },
        countEl,
        button(built ? 'Recreate Spoken MP3' : 'Create Spoken MP3', () => void buildTtsItem(item), {
          variant: 'primary',
          icon: 'Play',
          disabled: Boolean(busyMsg),
        }),
      ),
      ...(busyMsg ? [h('div', { class: 'pb-busy', 'data-busy': item.id }, busyMsg)] : []),
      ...(built ? [renderInlinePlayer(item, built)] : []),
    );
  }

  // ---- Shared YouTube Clips Builder (Symmetric for both MP4 & MP3!) ----
  function renderYoutubeBody(item: ProgramItem): HTMLElement {
    const isVideo = item.kind === 'mp4';
    const plan = buildItemScriptPlan(item);
    const clipMap = clipMapOf(item.id);
    const busyMsg = busyItems.get(item.id);
    const built = builtMap.get(item.id);

    const clipRows = item.clips.map((row, cIdx) => {
      const urlIn = h('input', {
        type: 'url',
        class: 'input',
        value: row.url,
        placeholder: cIdx === 0 ? 'Paste YouTube link here…' : 'Leave blank to use same YouTube link above, or paste another link…',
        'aria-label': `YouTube link for clip ${cIdx + 1}`,
      }) as HTMLInputElement;
      urlIn.addEventListener('input', () => { row.url = urlIn.value; });
      urlIn.addEventListener('change', () => render());

      const modeSel = h('select', { class: 'input', 'aria-label': `Part to take for clip ${cIdx + 1}` }) as HTMLSelectElement;
      for (const [m, lbl] of [
        ['whole', isVideo ? 'Whole video' : 'Whole song / audio'],
        ['from-start', 'First N seconds'],
        ['range', 'Start → End time'],
      ] as Array<[ClipMode, string]>) {
        modeSel.appendChild(h('option', { value: m }, lbl));
      }
      modeSel.value = row.mode;
      modeSel.addEventListener('change', () => { row.mode = modeSel.value as ClipMode; render(); });

      const timeControls: HTMLElement[] = [];
      if (row.mode === 'from-start') {
        const secIn = h('input', {
          type: 'number',
          class: 'input pb-num-in',
          min: '1',
          max: '14400',
          value: String(row.firstSeconds),
          'aria-label': `Seconds from start for clip ${cIdx + 1}`,
        }) as HTMLInputElement;
        secIn.addEventListener('input', () => { row.firstSeconds = Math.max(1, Number(secIn.value) || 60); });
        secIn.addEventListener('change', () => render());
        timeControls.push(
          h('div', { class: 'pb-inline-time' }, secIn, h('span', { class: 'small muted' }, 'seconds from 0:00')),
        );
      } else if (row.mode === 'range') {
        const sIn = h('input', { type: 'text', class: 'input pb-time-in', value: row.startText, placeholder: '0:00', 'aria-label': `Start time for clip ${cIdx + 1}` }) as HTMLInputElement;
        const eIn = h('input', { type: 'text', class: 'input pb-time-in', value: row.endText, placeholder: '1:30', 'aria-label': `End time for clip ${cIdx + 1}` }) as HTMLInputElement;
        sIn.addEventListener('input', () => { row.startText = sIn.value; });
        eIn.addEventListener('input', () => { row.endText = eIn.value; });
        sIn.addEventListener('change', () => render());
        eIn.addEventListener('change', () => render());
        timeControls.push(
          h('div', { class: 'pb-inline-time' }, sIn, h('span', { class: 'small muted' }, 'to'), eIn),
        );
      } else {
        timeControls.push(h('span', { class: 'small muted' }, 'Full length'));
      }

      const removeClipBtn = item.clips.length > 1
        ? button('Remove', () => {
            item.clips.splice(cIdx, 1);
            clipMap.clear();
            clearBuilt(item.id);
            render();
          }, { small: true, variant: 'ghost' })
        : null;

      return h('div', { class: 'pb-clip-row' },
        h('div', { class: 'pb-clip-top' },
          h('span', { class: 'pb-clip-idx' }, `Clip ${cIdx + 1}`),
          urlIn,
          removeClipBtn,
        ),
        h('div', { class: 'pb-clip-bottom' },
          modeSel,
          ...timeControls,
          h('span', { class: 'pb-clip-file mono small muted' }, stableClipFilename(item, cIdx)),
        ),
      );
    });

    // Step 2: Script download + copyable commands
    const isWin = project.os === 'windows';
    const dlScriptBtn = button(
      isWin ? `Download 1-Click Windows Script (${scriptFilenameForItem(item, 'windows')})` : `Download 1-Click Linux Script (${scriptFilenameForItem(item, 'linux')})`,
      () => {
        if (!plan.cmds.length) {
          toast(plan.problems[0] || 'Paste a YouTube link in Step 1 first.', 'info');
          return;
        }
        const text = isWin
          ? renderWindowsBat(plan.cmds, `${project.title} — ${item.title}`)
          : renderLinuxSh(plan.cmds, `${project.title} — ${item.title}`);
        const fn = scriptFilenameForItem(item, project.os);
        downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), fn);
        toast(`Saved ${fn}. Double-click it on your computer!`, 'ok');
      },
      { variant: 'primary', icon: 'Download', disabled: plan.cmds.length === 0 },
    );

    const pcStitchCb = h('input', { type: 'checkbox' }) as HTMLInputElement;
    pcStitchCb.checked = item.stitchOnPc;
    pcStitchCb.addEventListener('change', () => { item.stitchOnPc = pcStitchCb.checked; render(); });

    const cmdList = plan.cmds.length
      ? h('details', { class: 'pb-cmds-det' },
          h('summary', { class: 'small' }, `Show individual commands (${plan.cmds.length})`),
          h('div', { class: 'pb-cmds-box' },
            h('pre', { class: 'mono pb-cmd-pre' }, formatReadableCommands(plan.cmds)),
            button('Copy all commands', () => { void copy(formatReadableCommands(plan.cmds)); toast('Copied commands', 'ok'); }, { small: true, icon: 'Copy' }),
          ),
        )
      : null;

    // Step 3: Upload downloaded clips (auto-matched!)
    const panelClipInput = h('input', {
      type: 'file',
      multiple: true,
      accept: isVideo ? 'video/*,.mp4,.mkv,.webm,.mov' : 'audio/*,.mp3,.m4a,.wav,.ogg',
      hidden: true,
      'aria-label': `Pick downloaded clips for ${item.title}`,
    }) as HTMLInputElement;
    panelClipInput.addEventListener('change', () => {
      const fs = Array.from(panelClipInput.files || []);
      panelClipInput.value = '';
      if (fs.length) void ingestClips(fs, item.id);
    });

    const clipChips = item.clips.map((_, idx) => {
      const f = clipMap.get(idx);
      const expected = stableClipFilename(item, idx);
      return h('span', { class: ['pb-mchip', f ? 'is-ok' : 'is-miss'] },
        f ? `✓ Clip ${idx + 1}: ${f.name} (${fmtBytes(f.size)})` : `Waiting for Clip ${idx + 1} (${expected})`,
      );
    });

    const loadedCount = item.clips.filter((_, idx) => clipMap.has(idx)).length;

    // Step 4: Plain-English Polish Controls
    const step4Controls = isVideo ? renderVideoPolishControls(item) : renderAudioPolishControls(item);
    const outLabel = itemFilename(project.items.indexOf(item), project.items.length, item);
    const needProc = isVideo ? needsVideoProcessing(item, loadedCount) : needsAudioProcessing(item, loadedCount);
    const buildBtnLabel =
      loadedCount === 1 && !needProc
        ? `Use Clip As-Is (${outLabel})`
        : isVideo
          ? `Build ${outLabel}`
          : `Build ${outLabel}`;

    return h('div', { class: 'pb-section' },
      // Step 1
      h('div', { class: 'pb-step' },
        h('div', { class: 'pb-step-hd' }, h('span', { class: 'pb-step-badge' }, 'Step 1'), 'Pick YouTube videos & moments'),
        ...clipRows,
        ...(plan.problems.length ? [h('div', { class: 'pb-warn-box small' }, plan.problems.join(' '))] : []),
        h('div', { class: 'pb-row-wrap' },
          button('+ Add another moment from this link', () => {
            item.clips.push(makeClipRow(`${item.id}_c${item.clips.length + 1}`, { url: '', mode: 'range', startText: '0:00', endText: '1:00' }));
            render();
          }, { small: true }),
          button('+ Add moment from a different YouTube link', () => {
            item.clips.push(makeClipRow(`${item.id}_c${item.clips.length + 1}`, { url: 'https://www.youtube.com/watch?v=', mode: 'whole' }));
            render();
          }, { small: true, variant: 'ghost' }),
        ),
      ),
      // Step 2
      h('div', { class: 'pb-step' },
        h('div', { class: 'pb-step-hd' }, h('span', { class: 'pb-step-badge' }, 'Step 2'), `Get the clips onto your ${isWin ? 'Windows' : 'Linux'} computer`),
        h('div', { class: 'pb-row-wrap' },
          dlScriptBtn,
          h('label', { class: 'pb-inline-chk small' }, pcStitchCb, 'Join automatically on my computer (best for very long HD videos)'),
        ),
        h('div', { class: 'small muted' },
          isWin
            ? 'Double-click the saved .bat file in your Downloads folder and wait until it says "ALL DONE!". Clips go into the Program_Clips folder.'
            : 'Run the saved .sh file in Terminal ("bash filename.sh") and wait until it says "ALL DONE!". Clips go into the Program_Clips folder.',
        ),
        cmdList,
      ),
      // Step 3
      h('div', { class: 'pb-step' },
        h('div', { class: 'pb-step-hd' }, h('span', { class: 'pb-step-badge' }, 'Step 3'), 'Bring the downloaded clips back here'),
        h('div', { class: 'pb-drop-row' },
          h('div', { class: 'pb-matched' }, ...clipChips),
          button('Pick Downloaded Clips', () => panelClipInput.click(), { small: true, variant: 'secondary', icon: 'Upload' }),
          panelClipInput,
        ),
      ),
      // Step 4
      h('div', { class: 'pb-step' },
        h('div', { class: 'pb-step-hd' }, h('span', { class: 'pb-step-badge' }, 'Step 4'), isVideo ? 'Simple Video & Sound Polish' : 'Simple Sound Polish'),
        step4Controls,
        h('div', { class: 'pb-row-between' },
          h('span', { class: 'small muted' }, `${loadedCount} of ${item.clips.length} clip${item.clips.length === 1 ? '' : 's'} loaded`),
          button(buildBtnLabel, () => void buildMediaItem(item), {
            variant: 'primary',
            icon: 'Play',
            disabled: loadedCount === 0 || Boolean(busyMsg),
          }),
        ),
        ...(busyMsg ? [h('div', { class: 'pb-busy', 'data-busy': item.id }, busyMsg)] : []),
        ...(built ? [renderInlinePlayer(item, built)] : []),
      ),
    );
  }

  function renderCheckTile(label: string, checked: boolean, onChange: (v: boolean) => void): HTMLElement {
    const cb = h('input', { type: 'checkbox' }) as HTMLInputElement;
    cb.checked = checked;
    cb.addEventListener('change', () => onChange(cb.checked));
    return h('label', { class: 'pb-chk-tile' }, cb, h('span', null, label));
  }

  function renderAudioPolishControls(item: ProgramItem): HTMLElement {
    const p = item.audioPolish;
    const presetSel = h('select', { class: 'input', 'aria-label': 'Sound style' }) as HTMLSelectElement;
    for (const [val, lbl] of [['none', 'Natural (unchanged)'], ['voice', 'Clear speech'], ['warm', 'Warm & gentle'], ['music', 'Rich music']] as Array<[SoundPreset, string]>) {
      presetSel.appendChild(h('option', { value: val }, lbl));
    }
    presetSel.value = p.soundPreset;
    presetSel.addEventListener('change', () => { p.soundPreset = presetSel.value as SoundPreset; clearBuilt(item.id); });

    const blendSel = h('select', { class: 'input', 'aria-label': 'How clips connect' }) as HTMLSelectElement;
    for (const [val, lbl] of [['0', 'Play straight through'], ['0.5', 'Smooth blend (0.5s)'], ['1.5', 'Gentle blend (1.5s)'], ['gap1', '1s quiet pause between clips'], ['gap2', '2s quiet pause between clips']]) {
      blendSel.appendChild(h('option', { value: val }, lbl));
    }
    blendSel.value = p.crossfadeSeconds > 0 ? String(p.crossfadeSeconds) : p.gapSeconds > 0 ? `gap${p.gapSeconds}` : '0';
    blendSel.addEventListener('change', () => {
      const v = blendSel.value;
      if (v.startsWith('gap')) { p.crossfadeSeconds = 0; p.gapSeconds = Number(v.slice(3)); }
      else { p.gapSeconds = 0; p.crossfadeSeconds = Number(v); }
      clearBuilt(item.id);
    });

    return h('div', { class: 'pb-polish-wrap' },
      h('div', { class: 'pb-toggles' },
        renderCheckTile('Balance volume so everything sounds equally loud', p.evenVolume, (v) => { p.evenVolume = v; clearBuilt(item.id); }),
        renderCheckTile('Gentle sound fade-in at the start', p.fadeInOut, (v) => { p.fadeInOut = v; clearBuilt(item.id); }),
        renderCheckTile('Trim long silence at the very beginning', p.trimSilence, (v) => { p.trimSilence = v; clearBuilt(item.id); }),
      ),
      h('div', { class: 'pb-two-sel' },
        h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Between clips'), blendSel),
        h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Sound feel'), presetSel),
      ),
    );
  }

  function renderVideoPolishControls(item: ProgramItem): HTMLElement {
    const p = item.videoPolish;

    const transSel = h('select', { class: 'input', 'aria-label': 'How clips connect' }) as HTMLSelectElement;
    for (const [val, lbl] of [['cut', 'Clean cut'], ['crossfade', 'Smooth blend (0.5s)'], ['fadeblack', 'Fade gently through black']] as Array<[VideoTransition, string]>) {
      transSel.appendChild(h('option', { value: val }, lbl));
    }
    transSel.value = p.transition;
    transSel.addEventListener('change', () => { p.transition = transSel.value as VideoTransition; clearBuilt(item.id); });

    const resSel = h('select', { class: 'input', 'aria-label': 'Picture clarity' }) as HTMLSelectElement;
    for (const [val, lbl] of [['720', 'TV-Friendly HD (720p · Fast)'], ['1080', 'Full HD (1080p)'], ['keep', 'Keep original size']] as Array<[VideoResolution, string]>) {
      resSel.appendChild(h('option', { value: val }, lbl));
    }
    resSel.value = p.resolution;
    resSel.addEventListener('change', () => { p.resolution = resSel.value as VideoResolution; clearBuilt(item.id); });

    const tcFields = p.titleCard.enabled
      ? h('div', { class: 'pb-tc-box' },
          h('div', { class: 'pb-two-sel' },
            (() => {
              const tIn = h('input', { type: 'text', class: 'input', value: p.titleCard.title, placeholder: 'Opening title (e.g. Song 3 — Old Classic)' }) as HTMLInputElement;
              tIn.addEventListener('input', () => { p.titleCard.title = tIn.value; });
              return h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Intro screen heading'), tIn);
            })(),
            (() => {
              const sIn = h('input', { type: 'text', class: 'input', value: p.titleCard.subtitle, placeholder: 'Optional smaller line underneath' }) as HTMLInputElement;
              sIn.addEventListener('input', () => { p.titleCard.subtitle = sIn.value; });
              return h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Subtitle (optional)'), sIn);
            })(),
          ),
          h('div', { class: 'pb-two-sel' },
            (() => {
              const th = h('select', { class: 'input', 'aria-label': 'Intro screen color style' }) as HTMLSelectElement;
              for (const [v, l] of [['dark', 'Deep Navy'], ['warm', 'Warm Espresso'], ['light', 'Clean Ivory']]) th.appendChild(h('option', { value: v }, l));
              th.value = p.titleCard.theme;
              th.addEventListener('change', () => { p.titleCard.theme = th.value as any; });
              return h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Screen look'), th);
            })(),
            (() => {
              const d = h('input', { type: 'number', class: 'input', min: '2', max: '12', value: String(p.titleCard.durationSec) }) as HTMLInputElement;
              d.addEventListener('input', () => { p.titleCard.durationSec = Math.max(2, Math.min(12, Number(d.value) || 4)); });
              return h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Show for (seconds)'), d);
            })(),
          ),
        )
      : null;

    // Collapsed "More video & sound tweaks" drawer (all layman phrasing!)
    const lookSel = h('select', { class: 'input', 'aria-label': 'Picture look' }) as HTMLSelectElement;
    for (const [v, l] of [['none', 'Original colors'], ['bright', 'Brighter & clearer'], ['warm', 'Warm golden tone'], ['cinema', 'Rich classic contrast']] as Array<[VideoLook, string]>) {
      lookSel.appendChild(h('option', { value: v }, l));
    }
    lookSel.value = p.look;
    lookSel.addEventListener('change', () => { p.look = lookSel.value as VideoLook; });

    const speedSel = h('select', { class: 'input', 'aria-label': 'Playback speed' }) as HTMLSelectElement;
    for (const [v, l] of [['0.85', '0.85× Slightly slower'], ['1', '1.0× Normal speed'], ['1.15', '1.15× Slightly faster'], ['1.25', '1.25× Faster']]) {
      speedSel.appendChild(h('option', { value: v }, l));
    }
    speedSel.value = String(p.speed);
    speedSel.addEventListener('change', () => { p.speed = Number(speedSel.value); });

    const wmIn = h('input', { type: 'text', class: 'input', value: p.watermarkText, placeholder: 'Optional small text in bottom-right corner…' }) as HTMLInputElement;
    wmIn.addEventListener('input', () => { p.watermarkText = wmIn.value; });

    const moreDrawer = h('details', { class: 'pb-more' },
      h('summary', { class: 'small pb-more-sum' }, 'More video & sound tweaks (speed, brightness, corner label, trim silence…)'),
      h('div', { class: 'pb-more-body' },
        h('div', { class: 'pb-two-sel' },
          h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Picture brightness & look'), lookSel),
          h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Playback speed'), speedSel),
        ),
        h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Small corner label (optional)'), wmIn),
        renderCheckTile('Cut out long silence at the very beginning', p.removeSilence, (v) => { p.removeSilence = v; }),
      ),
    );

    return h('div', { class: 'pb-polish-wrap' },
      h('div', { class: 'pb-toggles' },
        renderCheckTile('Balance volume so every clip sounds equally loud', p.evenVolume, (v) => { p.evenVolume = v; clearBuilt(item.id); }),
        renderCheckTile('Gentle picture & sound fade-in at the start', p.fadeInOut, (v) => { p.fadeInOut = v; clearBuilt(item.id); }),
        renderCheckTile('Add an Intro Title Screen before the video', p.titleCard.enabled, (v) => { p.titleCard.enabled = v; render(); }),
      ),
      tcFields,
      h('div', { class: 'pb-two-sel' },
        h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'How clips connect'), transSel),
        h('label', { class: 'pb-field' }, h('span', { class: 'pb-lbl' }, 'Picture clarity'), resSel),
      ),
      moreDrawer,
    );
  }

  // ---- Ready-Made Upload Body (MP3 or MP4 — instant pass-through + optional polish!) ----
  function renderUploadBody(item: ProgramItem): HTMLElement {
    const isVideo = item.kind === 'mp4';
    const current = localUploadedMain.get(item.id);
    const built = builtMap.get(item.id);
    const busyMsg = busyItems.get(item.id);
    const polishOn = isVideo ? item.videoPolishEnabled : item.audioPolishEnabled;

    const upIn = h('input', {
      type: 'file',
      accept: isVideo ? 'video/*,.mp4,.mov,.mkv,.webm' : 'audio/*,.mp3,.wav,.m4a,.ogg',
      hidden: true,
      'aria-label': `Choose ready-made ${isVideo ? 'video' : 'audio'} file for ${item.title}`,
    }) as HTMLInputElement;
    upIn.addEventListener('change', async () => {
      const f = upIn.files?.[0];
      upIn.value = '';
      if (!f) return;
      localUploadedMain.set(item.id, f);
      // If user hasn't customized the generic title, adopt the file's clean name!
      if (/^(Audio|Video)\s+\d+$/.test(item.title)) {
        item.title = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 60) || item.title;
      }
      if (!polishOn) {
        await acceptPassThroughFile(item, f, 'Original quality (instant)');
        toast(`Ready: ${f.name}`, 'ok');
      } else {
        clearBuilt(item.id);
      }
      render();
    });

    const togglePolish = renderCheckTile(
      isVideo ? 'Polish, add an intro title screen, or adjust this video' : 'Polish volume, add gentle fade, or trim this audio',
      polishOn,
      async (v) => {
        if (isVideo) item.videoPolishEnabled = v;
        else item.audioPolishEnabled = v;
        if (!v && current) {
          await acceptPassThroughFile(item, current, 'Original quality (instant)');
        }
        render();
      },
    );

    return h('div', { class: 'pb-section' },
      h('div', { class: 'pb-drop-row' },
        h('div', { class: 'small' },
          current
            ? h('strong', null, `Loaded: ${current.name} (${fmtBytes(current.size)})`)
            : h('span', { class: 'muted' }, isVideo ? 'Pick an MP4 video you already have on your computer.' : 'Pick an MP3 or WAV audio file you already have on your computer.'),
        ),
        button(current ? 'Choose a different file' : isVideo ? 'Pick Ready-Made MP4' : 'Pick Ready-Made MP3 / WAV', () => upIn.click(), {
          variant: current ? 'secondary' : 'primary',
          icon: 'Upload',
        }),
        upIn,
      ),
      togglePolish,
      ...(polishOn
        ? [
            isVideo ? renderVideoPolishControls(item) : renderAudioPolishControls(item),
            h('div', { class: 'pb-row-between' },
              h('span', { class: 'small muted' }, 'Changes are applied without altering your original file.'),
              button(isVideo ? 'Apply Polish & Rebuild MP4' : 'Apply Polish & Rebuild MP3', () => void buildMediaItem(item), {
                variant: 'primary',
                icon: 'Play',
                disabled: !current || Boolean(busyMsg),
              }),
            ),
          ]
        : []),
      ...(busyMsg ? [h('div', { class: 'pb-busy', 'data-busy': item.id }, busyMsg)] : []),
      ...(built ? [renderInlinePlayer(item, built)] : []),
    );
  }

  // ---- Quiet Pause Body ----
  function renderPauseBody(item: ProgramItem): HTMLElement {
    const built = builtMap.get(item.id);
    const busyMsg = busyItems.get(item.id);

    const customIn = h('input', {
      type: 'number',
      class: 'input pb-custom-sec',
      min: '1',
      max: '600',
      step: '1',
      value: PAUSE_PRESETS.includes(item.pauseSeconds as any) ? '' : String(item.pauseSeconds),
      placeholder: 'Custom sec…',
      'aria-label': `Custom pause seconds for ${item.title}`,
    }) as HTMLInputElement;

    const applyPause = (sec: number) => {
      const clamped = Math.max(0.5, Math.min(600, sec));
      item.pauseSeconds = clamped;
      if (/^Pause/i.test(item.title)) item.title = `Pause ${formatPauseTag(clamped)}`;
      void buildPauseItem(item);
    };

    customIn.addEventListener('change', () => {
      const n = Number(customIn.value);
      if (Number.isFinite(n) && n >= 0.5) applyPause(n);
    });

    return h('div', { class: 'pb-section' },
      h('div', { class: 'pb-presets', role: 'group', 'aria-label': 'Pause length choices' },
        ...PAUSE_PRESETS.map((sec) =>
          h('button', {
            type: 'button',
            class: ['pb-preset', item.pauseSeconds === sec && 'on'],
            'aria-pressed': String(item.pauseSeconds === sec),
            onclick: () => applyPause(sec),
          }, `${sec} sec`),
        ),
        customIn,
        button('Apply custom', () => {
          const n = Number(customIn.value);
          if (Number.isFinite(n) && n >= 0.5) applyPause(n);
          else toast('Enter a number of seconds between 1 and 600.', 'info');
        }, { small: true, variant: 'ghost' }),
      ),
      ...(busyMsg ? [h('div', { class: 'pb-busy', 'data-busy': item.id }, busyMsg)] : []),
      ...(built ? [renderInlinePlayer(item, built)] : []),
    );
  }

  // ---- Collapsed 1-Line Summary Card & Expanded Card ----
  function renderPanelCard(item: ProgramItem, idx: number): HTMLElement {
    const total = project.items.length;
    const digits = Math.max(2, String(total).length);
    const numStr = String(idx + 1).padStart(digits, '0');
    const finalName = itemFilename(idx, total, item);
    const built = builtMap.get(item.id);
    const isExpanded = expandAll || activeId === item.id;
    const clsKind = item.kind === 'mp4' ? 't-video' : item.kind === 'pause' ? 't-pause' : 't-audio';

    if (!isExpanded) {
      const previewOn = openInlinePreview.has(item.id) && Boolean(built);
      return h('article', { class: ['pb-collapsed', clsKind], 'data-item-id': item.id },
        h('div', { class: 'pb-coll-row' },
          h('div', { class: 'pb-num pb-num-sm' }, numStr),
          h('div', { class: 'pb-pmeta' },
            h('div', { class: 'pb-pname-row' },
              h('strong', { class: 'pb-pname' }, item.title),
              h('span', { class: 'pb-fname mono' }, finalName),
              built
                ? h('span', { class: 'pb-pill pb-pill-ok' }, `Ready · ${built.durationSec > 0 ? fmtTime(built.durationSec) : built.noteText}`)
                : h('span', { class: 'pb-pill pb-pill-warn' }, 'Needs work'),
            ),
          ),
          h('div', { class: 'pb-card-acts' },
            ...(built
              ? [
                  button(previewOn ? 'Hide player' : 'Play', () => {
                    if (openInlinePreview.has(item.id)) openInlinePreview.delete(item.id);
                    else openInlinePreview.add(item.id);
                    render();
                  }, { small: true, variant: 'secondary', icon: 'Play' }),
                  button('Save', () => { downloadBlob(built.blob, finalName); toast(`Saved ${finalName}`, 'ok'); }, { small: true, icon: 'Download' }),
                ]
              : []),
            button('Edit', () => { activeId = item.id; render(); }, { small: true }),
            button('Move up', () => moveItem(idx, -1), { small: true, variant: 'ghost', disabled: idx === 0 }),
            button('Move down', () => moveItem(idx, 1), { small: true, variant: 'ghost', disabled: idx === total - 1 }),
          ),
        ),
        ...(previewOn && built ? [renderInlinePlayer(item, built)] : []),
      );
    }

    // Expanded panel card
    const titleEdit = h('input', {
      type: 'text',
      class: 'input pb-item-title-in',
      value: item.title,
      placeholder: 'Short name for this item…',
      'aria-label': `Title for item ${numStr}`,
    }) as HTMLInputElement;
    const fnameSpan = h('span', { class: 'pb-fname mono' }, finalName);
    titleEdit.addEventListener('input', () => {
      item.title = titleEdit.value;
      fnameSpan.textContent = itemFilename(idx, project.items.length, item);
      // Sync left rail label cleanly without full re-render losing focus
      const railTitle = root.querySelector(`[data-rail-title="${item.id}"]`);
      if (railTitle) railTitle.textContent = item.title || `Item ${numStr}`;
      const railFile = root.querySelector(`[data-rail-file="${item.id}"]`);
      if (railFile) railFile.textContent = fnameSpan.textContent;
    });

    let bodyNode: HTMLElement;
    if (item.kind === 'pause') {
      bodyNode = renderPauseBody(item);
    } else if (item.kind === 'mp3') {
      const modeTabs = h('div', { class: 'pb-mode-tabs', role: 'tablist', 'aria-label': 'Audio creation method' },
        ...([
          ['tts', 'Read Text Aloud'],
          ['youtube', 'Sound from YouTube'],
          ['upload', 'Pick Ready-Made MP3'],
        ] as Array<[ProgramItem['mp3Source'], string]>).map(([src, lbl]) =>
          h('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': String(item.mp3Source === src),
            class: ['pb-mtab', item.mp3Source === src && 'on'],
            onclick: () => { item.mp3Source = src; render(); },
          }, lbl),
        ),
      );
      bodyNode = h('div', { class: 'pb-section' },
        modeTabs,
        item.mp3Source === 'tts'
          ? renderTtsBody(item)
          : item.mp3Source === 'youtube'
            ? renderYoutubeBody(item)
            : renderUploadBody(item),
      );
    } else {
      const modeTabs = h('div', { class: 'pb-mode-tabs', role: 'tablist', 'aria-label': 'Video creation method' },
        ...([
          ['youtube', 'Video from YouTube'],
          ['upload', 'Upload Ready-Made MP4'],
        ] as Array<[ProgramItem['mp4Source'], string]>).map(([src, lbl]) =>
          h('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': String(item.mp4Source === src),
            class: ['pb-mtab', item.mp4Source === src && 'on'],
            onclick: () => { item.mp4Source = src; render(); },
          }, lbl),
        ),
      );
      bodyNode = h('div', { class: 'pb-section' },
        modeTabs,
        item.mp4Source === 'youtube' ? renderYoutubeBody(item) : renderUploadBody(item),
      );
    }

    return h('article', { class: ['pb-panel', clsKind], 'data-item-id': item.id },
      h('div', { class: 'pb-phead' },
        h('div', { class: 'pb-num' }, numStr),
        h('div', { class: 'pb-pmeta' },
          h('div', { class: 'pb-pname-row' },
            titleEdit,
            fnameSpan,
            built
              ? h('span', { class: 'pb-pill pb-pill-ok' }, `Ready${built.durationSec > 0 ? ` · ${fmtTime(built.durationSec)}` : ''}`)
              : h('span', { class: 'pb-pill pb-pill-warn' }, 'Needs work'),
          ),
        ),
        h('div', { class: 'pb-card-acts' },
          button('Move up', () => moveItem(idx, -1), { small: true, variant: 'ghost', disabled: idx === 0 }),
          button('Move down', () => moveItem(idx, 1), { small: true, variant: 'ghost', disabled: idx === total - 1 }),
          ...(built ? [button(`Save ${finalName}`, () => { downloadBlob(built.blob, finalName); toast(`Saved ${finalName}`, 'ok'); }, { small: true, variant: 'secondary', icon: 'Download' })] : []),
          ...(!expandAll ? [button('Fold', () => { activeId = null; render(); }, { small: true, variant: 'ghost' })] : []),
          button('Remove', () => removeItem(idx), { small: true, variant: 'ghost', icon: 'Trash2' }),
        ),
      ),
      h('div', { class: 'pb-pbody' }, bodyNode),
    );
  }

  // ---- Direction B Left Sticky Run-Sheet Rail ----
  function renderLeftRail(): HTMLElement {
    const total = project.items.length;
    const readyCount = project.items.filter(isReady).length;
    const todoCount = total - readyCount;
    const totalDur = project.items.reduce((s, it) => s + estimatedDuration(it), 0);
    const digits = Math.max(2, String(total).length);

    const filterBar = h('div', { class: 'pb-filter-pills', role: 'group', 'aria-label': 'Filter program items' },
      ...([
        ['all', `All (${total})`],
        ['todo', `Needs work (${todoCount})`],
        ['ready', `Ready (${readyCount})`],
      ] as Array<[FilterMode, string]>).map(([mode, lbl]) =>
        h('button', {
          type: 'button',
          class: ['pb-fpill', filterMode === mode && 'on'],
          'aria-pressed': String(filterMode === mode),
          onclick: () => { filterMode = mode; render(); },
        }, lbl),
      ),
    );

    const railItems = project.items.map((item, idx) => {
      const ready = isReady(item);
      if (filterMode === 'todo' && ready) return null;
      if (filterMode === 'ready' && !ready) return null;
      const numStr = String(idx + 1).padStart(digits, '0');
      const clsKind = item.kind === 'mp4' ? 't-video' : item.kind === 'pause' ? 't-pause' : 't-audio';
      const dur = estimatedDuration(item);
      return h('button', {
        type: 'button',
        class: ['pb-rail-item', clsKind, activeId === item.id && 'active'],
        onclick: () => {
          activeId = item.id;
          render();
          root.querySelector(`article[data-item-id="${item.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        },
      },
        h('span', { class: 'pb-rail-num' }, numStr),
        h('span', { class: 'pb-rail-info' },
          h('strong', { 'data-rail-title': item.id }, item.title || `Item ${numStr}`),
          h('small', { 'data-rail-file': item.id }, `${itemFilename(idx, total, item)}${dur > 0 ? ` · ${fmtTime(dur)}` : ''}`),
        ),
        h('span', { class: ['pb-rail-stat', ready ? 'is-ok' : 'is-warn'], 'aria-label': ready ? 'Ready' : 'Needs work' }, ready ? '✓' : '…'),
      );
    }).filter((n): n is HTMLButtonElement => Boolean(n));

    const pendingAuto = project.items.filter((it) => !isReady(it) && (it.kind === 'pause' || (it.kind === 'mp3' && it.mp3Source === 'tts' && richHtmlToNarration(it.ttsHtml).length > 0))).length;

    return h('aside', { class: 'pb-rail', 'aria-label': 'Program order overview' },
      h('div', { class: 'pb-row-between' },
        h('strong', { class: 'pb-rail-title' }, 'Program Order'),
        h('span', { class: 'small muted' }, `${readyCount}/${total} ready${totalDur > 0 ? ` · ~${fmtTime(totalDur)}` : ''}`),
      ),
      filterBar,
      h('div', { class: 'pb-rail-list' },
        ...(railItems.length ? railItems : [h('div', { class: 'small muted pb-rail-empty' }, 'No items in this view.')]),
      ),
      h('div', { class: 'pb-rail-group' },
        h('span', { class: 'pb-rail-sub' }, 'ADD TO PROGRAM'),
        button('+ Add Audio (MP3)', () => addItem('mp3'), { small: true, icon: 'Mic' }),
        button('+ Add Video (MP4)', () => addItem('mp4'), { small: true, icon: 'Film' }),
        button('+ Add Quiet Pause (MP3)', () => addItem('pause'), { small: true, icon: 'Pause' }),
      ),
      h('div', { class: 'pb-rail-group' },
        h('span', { class: 'pb-rail-sub' }, 'FINISH & SAVE'),
        ...(pendingAuto > 0
          ? [button(batchBusy ? 'Creating speeches & pauses…' : `Create All Speeches & Pauses (${pendingAuto})`, () => void buildAllSpeechesAndPauses(), { small: true, disabled: batchBusy })]
          : []),
        button('Save All to Folder (USB / PC)', () => void saveAllToFolder(), { variant: 'secondary', icon: 'FolderDown', disabled: readyCount === 0 }),
        button(`Download All as ZIP (${readyCount})`, () => void downloadAllZip(), { variant: 'primary', icon: 'Archive', disabled: readyCount === 0 }),
      ),
    );
  }

  function render() {
    const wrap = h('div', { class: ['pb-root', project.largeText && 'pb-large'] },
      importProjIn,
      folderClipsIn,
      renderTopBar(),
    );

    if (undoDeleted) {
      wrap.appendChild(
        h('div', { class: 'pb-undo-bar' },
          h('span', null, `Removed "${undoDeleted.item.title}".`),
          button('Undo Remove', () => restoreDeleted(), { small: true, variant: 'primary' }),
          button('Dismiss', () => { undoDeleted = null; render(); }, { small: true, variant: 'ghost' }),
        ),
      );
    }

    if (!project.items.length) {
      wrap.appendChild(renderWelcomeEmpty());
    } else {
      const visibleCards: HTMLElement[] = [];
      project.items.forEach((item, idx) => {
        const ready = isReady(item);
        if (filterMode === 'todo' && ready) return;
        if (filterMode === 'ready' && !ready) return;
        visibleCards.push(renderPanelCard(item, idx));
        if (filterMode === 'all') visibleCards.push(renderInsertBar(idx + 1));
      });

      const canvasControls = h('div', { class: 'pb-canvas-bar' },
        h('span', { class: 'small muted' },
          filterMode === 'all'
            ? 'Click any card or item on the left to open and edit it.'
            : `Showing ${visibleCards.length} filtered item${visibleCards.length === 1 ? '' : 's'}.`,
        ),
        h('div', { class: 'pb-row-wrap' },
          button(expandAll ? 'Focus on 1 card at a time' : 'Expand all cards', () => { expandAll = !expandAll; render(); }, { small: true, variant: 'ghost' }),
        ),
      );

      wrap.appendChild(
        h('div', { class: 'pb-two' },
          renderLeftRail(),
          h('div', { class: 'pb-canvas' },
            canvasControls,
            ...(filterMode === 'all' ? [renderInsertBar(0)] : []),
            ...(visibleCards.length ? visibleCards : [h('div', { class: 'pb-empty-filter muted' }, 'Nothing left in this filter — great work!')]),
          ),
        ),
      );
    }

    wrap.appendChild(liveRegion);
    root.replaceChildren(wrap);
  }

  // Keep synced if user changes voice/speed in Text-to-Speech or Settings page
  const offTts = ttsSettings.on((local) => {
    if (local) return;
    // Newly added items automatically inherit the updated default
  });

  render();

  return () => {
    offTts();
    for (const u of blobUrls) URL.revokeObjectURL(u);
    blobUrls.clear();
  };
};
