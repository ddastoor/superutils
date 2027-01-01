// Self-contained per-program folder manager, named "My Programs" registry, bulletproof two-phase
// atomic serial renumbering (01_, 02_, 03_...), 10-checkpoint undo history, cross-program search &
// "Already Played Before?" history detector, Reuse from Past Program, and USB / Take-Home delivery.
import {
  closeSync,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { Unzip, UnzipInflate, UnzipPassThrough, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import {
  buildM3uPlaylist,
  createBeethovenSampleProject,
  createEmptyProject,
  createItem,
  effectiveOutputExt,
  getBuildingBlockSourceIds,
  isPlayableKind,
  parseProject,
  safeFileStem,
  serializeProject,
  type ProgramItem,
  type ProgramProject,
} from '../../../src/lib/program';
import { parseLink } from '../../../src/lib/ytclip';
import {
  computeAttendanceCounts,
  defaultAttendanceData,
  defaultDesktopSettings,
  defaultProgramNotes,
  evaluateProjectBuildStatus,
  seedLegacyBuildHashes,
  todayIsoDate,
  type AttendanceGuest,
  type ConcertArchiveRow,
  type DesktopSettings,
  type HandoffShowInfo,
  type LoadedProjectState,
  type PastShowMatch,
  type ProgressEvent,
  type ProjectSummary,
  type RemovableDrive,
  type RepertoireArchiveReport,
  type RepertoirePieceEntry,
  type UsbExportOpts,
  type UsbTargetSummary,
} from '../../../src/lib/program-desktop';
import {
  buildProgramFolderName,
  buildProgramOrderTxt,
  computeContiguousSerialPlan,
  renderAudienceLinksHtml,
} from '../../../src/lib/program-notes';

export const DATA_DIR = '_program_data';
export const PROJECT_JSON = 'program.suprogram.json';
const MAX_CHECKPOINTS = 10;

export function atomicWriteFile(destPath: string, data: string | Uint8Array): void {
  mkdirSync(resolve(destPath, '..'), { recursive: true });
  const tmp = `${destPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, destPath);
}

export function ensureProgramScaffold(dir: string): void {
  mkdirSync(dir, { recursive: true });
  for (const sub of ['', 'uploads', 'clips', 'raw_outputs', 'sources', 'card_images', 'notes_images', 'history', 'trash']) {
    mkdirSync(sub ? join(dir, DATA_DIR, sub) : join(dir, DATA_DIR), { recursive: true });
  }
}

export function projectJsonPath(dir: string): string {
  return join(dir, DATA_DIR, PROJECT_JSON);
}

// ------------------------------------------------------------------ Settings Persistence

export function loadSettings(userDataDir: string, defaultProjectsDir: string): DesktopSettings {
  const file = join(userDataDir, 'settings.json');
  const defaults = defaultDesktopSettings(defaultProjectsDir);
  if (!existsSync(file)) return defaults;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    const merged: DesktopSettings = {
      ...defaults,
      ...(raw && typeof raw === 'object' ? raw : {}),
      extraProjectDirs: Array.isArray(raw?.extraProjectDirs) ? raw.extraProjectDirs.filter((d: any) => typeof d === 'string' && d) : [],
      pronunciationRules: Array.isArray(raw?.pronunciationRules) && raw.pronunciationRules.length
        ? raw.pronunciationRules
        : defaults.pronunciationRules,
    };
    if (!merged.projectsDir) merged.projectsDir = defaultProjectsDir;
    return merged;
  } catch {
    return defaults;
  }
}

export function saveSettings(userDataDir: string, defaultProjectsDir: string, patch: Partial<DesktopSettings>): DesktopSettings {
  const cur = loadSettings(userDataDir, defaultProjectsDir);
  const next: DesktopSettings = { ...cur, ...patch };
  if (!next.projectsDir) next.projectsDir = defaultProjectsDir;
  mkdirSync(userDataDir, { recursive: true });
  atomicWriteFile(join(userDataDir, 'settings.json'), JSON.stringify(next, null, 2) + '\n');
  return next;
}

export function registerExtraProjectDir(userDataDir: string, defaultProjectsDir: string, dir: string): DesktopSettings {
  const cur = loadSettings(userDataDir, defaultProjectsDir);
  const abs = resolve(dir);
  const underMain = abs.startsWith(resolve(cur.projectsDir) + (process.platform === 'win32' ? '\\' : '/'));
  const extras = cur.extraProjectDirs.filter((d) => resolve(d) !== abs);
  if (!underMain) extras.unshift(abs);
  return saveSettings(userDataDir, defaultProjectsDir, {
    extraProjectDirs: extras.slice(0, 40),
    lastProjectDir: abs,
  });
}

// ------------------------------------------------------------------ Bulletproof Two-Phase Serial Disk Reconciler

function isMediaBuiltFile(name: string): boolean {
  return /^\d{2,}_.+\.(mp3|mp4)$/i.test(name);
}

/**
 * Reconciles all built playable files on disk to match the EXACT contiguous 01_, 02_, 03_...
 * order of `project.items` (skipping 'slide' items with zero gaps!).
 * Uses safe two-phase temp renaming so swapping, inserting between panels, moving up/down,
 * deleting, Undo-restoring, or switching MP3<->MP4 (when adding/removing display cards) NEVER
 * collides or leaves stale files behind!
 */
export function reconcileSerialFilesOnDisk(dir: string, project: ProgramProject): void {
  ensureProgramScaffold(dir);
  const plan = computeContiguousSerialPlan(project.items, true);
  const hiddenSources = getBuildingBlockSourceIds(project.items);
  const staged = new Map<string, { tmp: string; desiredRel: string }>();

  // Phase 1: locate each playable item's current file on disk and stage it to a unique collision-free temp name
  for (const it of project.items) {
    if (!isPlayableKind(it.kind)) {
      delete it.diskFile;
      continue;
    }
    const isHiddenSrc = hiddenSources.has(it.id);
    const spec = plan.get(it.id);
    const desiredExt = spec ? spec.ext : effectiveOutputExt(it, true);
    const desiredRel = isHiddenSrc ? `${DATA_DIR}/sources/${it.id}.${desiredExt}` : (spec?.fileName || `${it.id}.${desiredExt}`);

    const curName = it.diskFile;
    if (curName && existsSync(join(dir, curName))) {
      const curExt = extname(curName).slice(1).toLowerCase();
      if (curExt === desiredExt) {
        if (curName !== desiredRel) {
          const tmp = join(dir, DATA_DIR, `__su_tmp_${it.id}.${desiredExt}`);
          renameSync(join(dir, curName), tmp);
          staged.set(it.id, { tmp, desiredRel });
        }
        it.diskFile = desiredRel;
        continue;
      }
      // Extension changed: if switching back from MP4 -> MP3 (cards removed) and raw MP3 exists, restore raw!
      const rawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp3`);
      if (desiredExt === 'mp3' && existsSync(rawMp3)) {
        try { unlinkSafe(join(dir, curName)); } catch { /* ignore */ }
        const tmp = join(dir, DATA_DIR, `__su_tmp_${it.id}.mp3`);
        copyFileSync(rawMp3, tmp);
        staged.set(it.id, { tmp, desiredRel });
        it.diskFile = desiredRel;
        continue;
      }
      // Otherwise remove mismatched extension file until re-baked
      try { unlinkSafe(join(dir, curName)); } catch { /* ignore */ }
      delete it.diskFile;
      continue;
    }

    // Fallback: check if desired file already exists (e.g. checkpoint restore) or inside sources/
    const altSource = `${DATA_DIR}/sources/${it.id}.${desiredExt}`;
    if (existsSync(join(dir, desiredRel))) {
      it.diskFile = desiredRel;
    } else if (!isHiddenSrc && existsSync(join(dir, altSource))) {
      const tmp = join(dir, DATA_DIR, `__su_tmp_${it.id}.${desiredExt}`);
      renameSync(join(dir, altSource), tmp);
      staged.set(it.id, { tmp, desiredRel });
      it.diskFile = desiredRel;
    } else {
      delete it.diskFile;
    }
  }

  // Phase 2: move every staged file to its exact new contiguous serial (or `_program_data/sources/`) location
  for (const it of project.items) {
    const entry = staged.get(it.id);
    if (!entry) continue;
    const finalPath = join(dir, entry.desiredRel);
    mkdirSync(resolve(finalPath, '..'), { recursive: true });
    if (existsSync(finalPath)) unlinkSafe(finalPath);
    renameSync(entry.tmp, finalPath);
    it.diskFile = entry.desiredRel;
  }

  // Phase 3: remove any stale leftover NN_*.mp3/mp4 in the root folder & stale sources/ files not belonging to any item
  const activeDiskFiles = new Set(project.items.map((it) => it.diskFile).filter(Boolean) as string[]);
  for (const name of readdirSync(dir)) {
    if (isMediaBuiltFile(name) && !activeDiskFiles.has(name)) {
      unlinkSafe(join(dir, name));
    }
  }
  const srcDir = join(dir, DATA_DIR, 'sources');
  if (existsSync(srcDir)) {
    for (const name of readdirSync(srcDir)) {
      const rel = `${DATA_DIR}/sources/${name}`;
      if (!activeDiskFiles.has(rel)) unlinkSafe(join(srcDir, name));
    }
  }
}

function unlinkSafe(p: string): void {
  try { if (existsSync(p)) rmSync(p, { force: true }); } catch { /* ignore */ }
}

// ------------------------------------------------------------------ Built State Inspection & Checkpoints

export function listCheckpoints(dir: string): Array<{ id: string; savedAt: string; label: string }> {
  const hDir = join(dir, DATA_DIR, 'history');
  if (!existsSync(hDir)) return [];
  const entries = readdirSync(hDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();
  const out: Array<{ id: string; savedAt: string; label: string }> = [];
  for (const f of entries) {
    try {
      const parsed = JSON.parse(readFileSync(join(hDir, f), 'utf8'));
      out.push({
        id: f.replace(/\.json$/, ''),
        savedAt: String(parsed.savedAt || ''),
        label: String(parsed.label || 'Saved version'),
      });
    } catch { /* ignore corrupt checkpoint */ }
  }
  return out;
}

export function writeCheckpoint(dir: string, project: ProgramProject, label: string): void {
  const hDir = join(dir, DATA_DIR, 'history');
  mkdirSync(hDir, { recursive: true });
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const payload = {
    savedAt: new Date().toISOString(),
    label,
    serialized: serializeProject(project),
  };
  atomicWriteFile(join(hDir, `${id}.json`), JSON.stringify(payload));
  // Prune beyond MAX_CHECKPOINTS
  const all = readdirSync(hDir).filter((f) => f.endsWith('.json')).sort();
  while (all.length > MAX_CHECKPOINTS) {
    const oldest = all.shift()!;
    unlinkSafe(join(hDir, oldest));
  }
}

export function restoreCheckpoint(dir: string, checkpointId: string, probeDuration?: (absPath: string) => number): LoadedProjectState {
  const safeId = basename(checkpointId).replace(/[^a-zA-Z0-9_-]/g, '');
  const cpPath = join(dir, DATA_DIR, 'history', `${safeId}.json`);
  if (!existsSync(cpPath)) throw new Error('That earlier checkpoint could not be found.');
  const raw = JSON.parse(readFileSync(cpPath, 'utf8'));
  const { project } = parseProject(raw.serialized);
  reconcileSerialFilesOnDisk(dir, project);
  atomicWriteFile(projectJsonPath(dir), serializeProject(project));
  return buildLoadedState(dir, project, probeDuration);
}

export function buildLoadedState(
  dir: string,
  project: ProgramProject,
  probeDuration?: (absPath: string) => number,
): LoadedProjectState {
  ensureProgramScaffold(dir);
  const built: LoadedProjectState['built'] = {};
  const rawBuilt: NonNullable<LoadedProjectState['rawBuilt']> = {};
  const clipsOnDisk: LoadedProjectState['clipsOnDisk'] = {};

  for (const it of project.items) {
    const rawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp3`);
    const rawMp4 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp4`);
    const rawAbs = existsSync(rawMp4) ? rawMp4 : existsSync(rawMp3) ? rawMp3 : undefined;
    const rawFile = rawAbs ? basename(rawAbs) : undefined;
    if (rawAbs && rawFile) {
      rawBuilt[it.id] = {
        rawFile,
        durationSec: it.kind === 'pause' ? it.pauseSeconds : (probeDuration ? probeDuration(rawAbs) : 0),
        sizeBytes: statSync(rawAbs).size,
      };
    }
    if (it.diskFile && existsSync(join(dir, it.diskFile))) {
      const full = join(dir, it.diskFile);
      const sizeBytes = statSync(full).size;
      const dur = it.kind === 'pause' ? it.pauseSeconds : (probeDuration ? probeDuration(full) : 0);
      built[it.id] = { diskFile: it.diskFile, rawFile, durationSec: dur, sizeBytes };
    }
  }

  const cDir = join(dir, DATA_DIR, 'clips');
  const builtClipFiles: NonNullable<LoadedProjectState['builtClipFiles']> = {};
  if (existsSync(cDir)) {
    for (const f of readdirSync(cDir)) {
      const m = f.match(/^(p\d+)_/i);
      if (m) {
        const id = m[1].toLowerCase();
        (clipsOnDisk[id] ||= []).push(f);
      }
      if (/\.(mp3|mp4)$/i.test(f) && !f.endsWith('.part')) {
        try {
          const full = join(cDir, f);
          const sizeBytes = statSync(full).size;
          if (sizeBytes > 256) {
            const durationSec = probeDuration ? probeDuration(full) : 0;
            builtClipFiles[f] = { durationSec, sizeBytes };
          }
        } catch { /* ignore unreadable temp file */ }
      }
    }
  }

  return {
    dir: resolve(dir),
    folderName: basename(dir),
    project,
    built,
    rawBuilt,
    clipsOnDisk,
    builtClipFiles,
    history: listCheckpoints(dir),
  };
}

// ------------------------------------------------------------------ CRUD for Named Self-Contained Programs

function uniqueFolderPath(baseDir: string, desiredName: string): string {
  mkdirSync(baseDir, { recursive: true });
  let candidate = join(baseDir, desiredName);
  let n = 2;
  while (existsSync(candidate)) {
    candidate = join(baseDir, `${desiredName} (${n++})`);
  }
  return candidate;
}

export function discoverAllProjectDirs(settings: DesktopSettings): string[] {
  const found = new Set<string>();
  const mainDir = settings.projectsDir;
  if (mainDir && existsSync(mainDir)) {
    for (const ent of readdirSync(mainDir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const full = resolve(join(mainDir, ent.name));
      if (existsSync(projectJsonPath(full))) found.add(full);
    }
  }
  for (const extra of settings.extraProjectDirs || []) {
    const abs = resolve(extra);
    if (existsSync(projectJsonPath(abs))) found.add(abs);
  }
  return [...found];
}

export function listProjects(settings: DesktopSettings): ProjectSummary[] {
  const dirs = discoverAllProjectDirs(settings);
  const currentAbs = settings.lastProjectDir ? resolve(settings.lastProjectDir) : '';
  const dagOpts = {
    pronunciationEnabled: settings.pronunciationEnabled,
    pronunciationRules: settings.pronunciationRules,
  };
  const list: ProjectSummary[] = [];
  for (const dir of dirs) {
    try {
      const rawText = readFileSync(projectJsonPath(dir), 'utf8');
      const rawObj = JSON.parse(rawText);
      const { project } = parseProject(rawText);
      const built: Record<string, { diskFile: string; rawFile?: string }> = {};
      const rawBuilt: Record<string, { rawFile: string }> = {};
      for (const it of project.items) {
        const rawMp4 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp4`);
        const rawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp3`);
        const rawFile = existsSync(rawMp4) ? `${it.id}.mp4` : existsSync(rawMp3) ? `${it.id}.mp3` : undefined;
        if (rawFile) rawBuilt[it.id] = { rawFile };
        if (it.diskFile && existsSync(join(dir, it.diskFile))) {
          built[it.id] = { diskFile: it.diskFile, rawFile };
        }
      }
      // Read-only legacy baseline in memory so older built projects report cleanly without mutating untouched folders
      seedLegacyBuildHashes(project, built, dagOpts);
      const projEval = evaluateProjectBuildStatus(project, built, rawBuilt, dagOpts);
      const updatedAt = String(rawObj.savedAt || statSync(projectJsonPath(dir)).mtime.toISOString());
      list.push({
        dir,
        folderName: basename(dir),
        title: project.title,
        eventDate: project.eventDate || '',
        eventTime: project.eventTime || '',
        venue: project.venue || '',
        itemCount: project.items.length,
        playableCount: projEval.playableCount,
        readyCount: projEval.readySegmentCount,
        pendingCount: projEval.pendingSegmentCount,
        projectBuildStatus: projEval.status,
        projectBuildReason: projEval.reason,
        totalDurationSec: 0,
        updatedAt,
        isCurrent: dir === currentAbs,
      });
    } catch { /* ignore unreadable folder */ }
  }
  return list.sort((a, b) => (b.isCurrent ? 1 : 0) - (a.isCurrent ? 1 : 0) || b.updatedAt.localeCompare(a.updatedAt));
}

export function createNewProject(
  settings: DesktopSettings,
  opts: { title: string; eventDate: string; eventTime?: string; venue?: string; seedSample?: boolean },
): LoadedProjectState {
  const os = process.platform === 'win32' ? 'windows' : 'linux';
  const eventDate = opts.eventDate || todayIsoDate();
  const project: ProgramProject = opts.seedSample
    ? createBeethovenSampleProject(eventDate, os)
    : {
        ...createEmptyProject(os),
        title: opts.title.trim() || 'My Music Program',
        eventDate,
        eventTime: (opts.eventTime || '').trim(),
        venue: (opts.venue ?? settings.defaultVenue ?? '').trim(),
        targetDurationMin: settings.defaultTargetDurationMin || 0,
        notes: defaultProgramNotes(settings.defaultPresenterName, settings.defaultPaperSize, settings.defaultHandoutLayout),
        attendance: defaultAttendanceData(),
        builtProjectHash: '',
      };
  if (opts.seedSample) {
    project.builtProjectHash = '';
  }
  if (opts.seedSample && settings.defaultPresenterName && project.notes) {
    project.notes.presenterName = settings.defaultPresenterName;
  }

  const folderName = buildProgramFolderName(project.title, project.eventDate || todayIsoDate(), settings.folderNaming);
  const dir = uniqueFolderPath(settings.projectsDir, folderName);
  ensureProgramScaffold(dir);
  atomicWriteFile(projectJsonPath(dir), serializeProject(project));
  writeCheckpoint(dir, project, 'Program created');
  return buildLoadedState(dir, project);
}

export function openExistingProject(dir: string, probeDuration?: (absPath: string) => number): LoadedProjectState {
  const jsonFile = projectJsonPath(dir);
  if (!existsSync(jsonFile)) {
    throw new Error(`No Program Builder project found inside "${dir}".`);
  }
  const { project } = parseProject(readFileSync(jsonFile, 'utf8'));
  if (!project.notes) project.notes = defaultProgramNotes();
  if (!project.attendance) project.attendance = defaultAttendanceData();
  if (!project.eventDate) project.eventDate = todayIsoDate();
  reconcileSerialFilesOnDisk(dir, project);
  atomicWriteFile(jsonFile, serializeProject(project));
  return buildLoadedState(dir, project, probeDuration);
}

export function saveExistingProject(
  dir: string,
  project: ProgramProject,
  checkpointLabel?: string,
  probeDuration?: (absPath: string) => number,
): LoadedProjectState {
  ensureProgramScaffold(dir);
  reconcileSerialFilesOnDisk(dir, project);
  atomicWriteFile(projectJsonPath(dir), serializeProject(project));
  if (checkpointLabel) writeCheckpoint(dir, project, checkpointLabel);
  return buildLoadedState(dir, project, probeDuration);
}

export function renameProjectFolder(
  dir: string,
  newTitle: string,
  newDate: string | undefined,
  settings: DesktopSettings,
  probeDuration?: (absPath: string) => number,
): LoadedProjectState {
  const loaded = openExistingProject(dir, probeDuration);
  loaded.project.title = newTitle.trim() || loaded.project.title;
  if (newDate !== undefined) loaded.project.eventDate = newDate;
  atomicWriteFile(projectJsonPath(dir), serializeProject(loaded.project));

  const parent = resolve(dir, '..');
  const desiredFolder = buildProgramFolderName(loaded.project.title, loaded.project.eventDate || todayIsoDate(), settings.folderNaming);
  let targetDir = join(parent, desiredFolder);
  if (resolve(targetDir) !== resolve(dir)) {
    targetDir = uniqueFolderPath(parent, desiredFolder);
    renameSync(dir, targetDir);
  }
  return buildLoadedState(targetDir, loaded.project, probeDuration);
}

export function duplicateProject(
  sourceDir: string,
  newTitle: string,
  eventDate: string,
  settings: DesktopSettings,
  probeDuration?: (absPath: string) => number,
): LoadedProjectState {
  const loaded = openExistingProject(sourceDir, probeDuration);
  const folderName = buildProgramFolderName(newTitle, eventDate, settings.folderNaming);
  const targetDir = uniqueFolderPath(settings.projectsDir, folderName);
  copyDirRecursive(sourceDir, targetDir);
  loaded.project.title = newTitle.trim() || `${loaded.project.title} (Copy)`;
  loaded.project.eventDate = eventDate || todayIsoDate();
  // Strict per-concert QR/PIN isolation: NEVER inherit the previous concert's relayRoom, QR URLs, or PINs!
  delete loaded.project.relayRoom;
  reconcileSerialFilesOnDisk(targetDir, loaded.project);
  atomicWriteFile(projectJsonPath(targetDir), serializeProject(loaded.project));
  writeCheckpoint(targetDir, loaded.project, `Copied from ${basename(sourceDir)}`);
  return buildLoadedState(targetDir, loaded.project, probeDuration);
}

function copyDirRecursive(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  for (const ent of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, ent.name);
    const d = join(dst, ent.name);
    if (ent.isDirectory()) copyDirRecursive(s, d);
    else copyFileSync(s, d);
  }
}

// ------------------------------------------------------------------ Built Media Saving & Undo Trash

export function saveBuiltItemBytes(
  dir: string,
  project: ProgramProject,
  itemId: string,
  bytes: Uint8Array,
  ext: 'mp3' | 'mp4',
  isRaw = true,
  probeDuration?: (absPath: string) => number,
): LoadedProjectState {
  ensureProgramScaffold(dir);
  const it = project.items.find((x) => x.id === itemId);
  if (!it) throw new Error(`Item ${itemId} not found.`);
  if (isRaw) {
    atomicWriteFile(join(dir, DATA_DIR, 'raw_outputs', `${itemId}.${ext}`), bytes);
  }
  const hiddenSources = getBuildingBlockSourceIds(project.items);
  const plan = computeContiguousSerialPlan(project.items, true).get(itemId);
  const targetName = hiddenSources.has(itemId)
    ? `${DATA_DIR}/sources/${itemId}.${ext}`
    : (plan ? plan.fileName : `${itemId}.${ext}`);
  // Remove previous file if extension or name changed
  if (it.diskFile && it.diskFile !== targetName) unlinkSafe(join(dir, it.diskFile));
  atomicWriteFile(join(dir, targetName), bytes);
  it.diskFile = targetName;
  reconcileSerialFilesOnDisk(dir, project);
  atomicWriteFile(projectJsonPath(dir), serializeProject(project));
  return buildLoadedState(dir, project, probeDuration);
}

export function stashDeletedItem(dir: string, project: ProgramProject, itemId: string): void {
  ensureProgramScaffold(dir);
  const it = project.items.find((x) => x.id === itemId);
  if (it?.diskFile && existsSync(join(dir, it.diskFile))) {
    const ext = extname(it.diskFile).slice(1) || 'mp3';
    renameSync(join(dir, it.diskFile), join(dir, DATA_DIR, 'trash', `${itemId}_disk.${ext}`));
  }
  for (const ext of ['mp3', 'mp4']) {
    const raw = join(dir, DATA_DIR, 'raw_outputs', `${itemId}.${ext}`);
    if (existsSync(raw)) renameSync(raw, join(dir, DATA_DIR, 'trash', `${itemId}_raw.${ext}`));
  }
}

export function restoreStashedItem(
  dir: string,
  itemId: string,
  project: ProgramProject,
  probeDuration?: (absPath: string) => number,
): LoadedProjectState {
  ensureProgramScaffold(dir);
  const it = project.items.find((x) => x.id === itemId);
  for (const ext of ['mp3', 'mp4']) {
    const tRaw = join(dir, DATA_DIR, 'trash', `${itemId}_raw.${ext}`);
    if (existsSync(tRaw)) renameSync(tRaw, join(dir, DATA_DIR, 'raw_outputs', `${itemId}.${ext}`));
    const tDisk = join(dir, DATA_DIR, 'trash', `${itemId}_disk.${ext}`);
    if (existsSync(tDisk) && it) {
      const tmpName = `__su_restored_${itemId}.${ext}`;
      renameSync(tDisk, join(dir, tmpName));
      it.diskFile = tmpName;
    }
  }
  reconcileSerialFilesOnDisk(dir, project);
  atomicWriteFile(projectJsonPath(dir), serializeProject(project));
  return buildLoadedState(dir, project, probeDuration);
}

// ------------------------------------------------------------------ Cross-Program History ("Already Played Before?") & Reuse

function extractVideoIds(urls: readonly string[]): Set<string> {
  const ids = new Set<string>();
  for (const u of urls) {
    const parsed = parseLink(u || '');
    if (parsed?.kind === 'video' && parsed.id) ids.add(parsed.id);
  }
  return ids;
}

function normTitle(s: string): string {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function findAlreadyPlayed(
  settings: DesktopSettings,
  currentDir: string,
  query: { urls?: string[]; title?: string },
): PastShowMatch[] {
  const curAbs = resolve(currentDir);
  const wantedIds = extractVideoIds(query.urls || []);
  const wantedTitle = normTitle(query.title || '');
  if (!wantedIds.size && wantedTitle.length < 4) return [];

  const matches: PastShowMatch[] = [];
  for (const dir of discoverAllProjectDirs(settings)) {
    if (resolve(dir) === curAbs) continue;
    try {
      const { project } = parseProject(readFileSync(projectJsonPath(dir), 'utf8'));
      for (const it of project.items) {
        if (it.kind === 'pause' || it.kind === 'slide' || it.kind === 'stop') continue;
        const itemIds = extractVideoIds((it.clips || []).map((c) => c.url));
        let hit = false;
        for (const wid of wantedIds) if (itemIds.has(wid)) { hit = true; break; }
        if (!hit && wantedTitle.length >= 4) {
          const nt = normTitle(it.title);
          if (nt && (nt === wantedTitle || (nt.length >= 6 && (nt.includes(wantedTitle) || wantedTitle.includes(nt))))) {
            hit = true;
          }
        }
        if (hit) {
          matches.push({
            projectDir: dir,
            projectTitle: project.title,
            eventDate: project.eventDate || '',
            itemId: it.id,
            itemTitle: it.title,
            itemKind: it.kind,
            artist: it.artist || '',
            hasBuiltMedia: Boolean(it.diskFile && existsSync(join(dir, it.diskFile))),
            hasDisplayCards: Boolean(it.displayCards?.length),
            diskFile: it.diskFile,
          });
        }
      }
    } catch { /* skip unreadable */ }
  }
  return matches.slice(0, 8);
}

export function searchPastShows(settings: DesktopSettings, currentDir: string, query: string): PastShowMatch[] {
  const curAbs = resolve(currentDir);
  const q = normTitle(query);
  const matches: PastShowMatch[] = [];
  for (const dir of discoverAllProjectDirs(settings)) {
    if (resolve(dir) === curAbs) continue;
    try {
      const { project } = parseProject(readFileSync(projectJsonPath(dir), 'utf8'));
      for (const it of project.items) {
        if (it.kind === 'pause') continue;
        const hay = normTitle(`${it.title} ${it.artist || ''} ${project.title} ${it.speakingNotes || ''}`);
        if (!q || hay.includes(q)) {
          matches.push({
            projectDir: dir,
            projectTitle: project.title,
            eventDate: project.eventDate || '',
            itemId: it.id,
            itemTitle: it.title,
            itemKind: it.kind,
            artist: it.artist || '',
            hasBuiltMedia: Boolean(it.diskFile && existsSync(join(dir, it.diskFile))),
            hasDisplayCards: Boolean(it.displayCards?.length),
            diskFile: it.diskFile,
          });
        }
      }
    } catch { /* skip */ }
  }
  return matches.slice(0, 60);
}

export function reuseItemFromPastShow(
  targetDir: string,
  targetProject: ProgramProject,
  sourceDir: string,
  sourceItemId: string,
  probeDuration?: (absPath: string) => number,
  insertAtIndex?: number,
): LoadedProjectState {
  ensureProgramScaffold(targetDir);
  const { project: srcProj } = parseProject(readFileSync(projectJsonPath(sourceDir), 'utf8'));
  const srcItem = srcProj.items.find((x) => x.id === sourceItemId);
  if (!srcItem) throw new Error('That item could not be found in the previous program.');

  const newNum = targetProject.nextPanelNum++;
  const newId = `p${newNum}`;
  const cloned: ProgramItem = {
    ...createItem(srcItem.kind, newNum),
    ...JSON.parse(JSON.stringify(srcItem)),
    id: newId,
    diskFile: undefined,
  };

  // Copy card images if present
  if (cloned.displayCards?.length) {
    for (const c of cloned.displayCards) {
      if (c.imageFile) {
        const srcImg = join(sourceDir, DATA_DIR, 'card_images', c.imageFile);
        if (existsSync(srcImg)) {
          const dstName = `${newId}_${basename(c.imageFile)}`;
          copyFileSync(srcImg, join(targetDir, DATA_DIR, 'card_images', dstName));
          c.imageFile = dstName;
        }
      }
    }
  }
  // Copy any printed booklet photos referenced inside `programNoteHtml` (`notes-img://...`)
  if (cloned.programNoteHtml) {
    cloned.programNoteHtml = cloned.programNoteHtml.replace(
      /notes-img:\/\/([^"'\s<>]+)/gi,
      (full, encName) => {
        const rawFile = basename(decodeURIComponent(encName));
        const srcImg = join(sourceDir, DATA_DIR, 'notes_images', rawFile);
        if (!existsSync(srcImg)) return full;
        const dstName = `${newId}_${rawFile}`;
        try {
          copyFileSync(srcImg, join(targetDir, DATA_DIR, 'notes_images', dstName));
          return `notes-img://${encodeURIComponent(dstName)}`;
        } catch {
          return full;
        }
      },
    );
  }
  // Copy uploaded source media + any secondary uploads/images for new segment types
  const copyUploadAsset = (rel?: string): string | undefined => {
    if (!rel) return rel;
    const srcUp = join(sourceDir, DATA_DIR, 'uploads', rel);
    if (!existsSync(srcUp)) return rel;
    const dstUp = `${newId}_${basename(rel)}`;
    copyFileSync(srcUp, join(targetDir, DATA_DIR, 'uploads', dstUp));
    return dstUp;
  };
  const copyCardImgAsset = (rel?: string): string | undefined => {
    if (!rel) return rel;
    const srcImg = join(sourceDir, DATA_DIR, 'card_images', rel);
    if (!existsSync(srcImg)) return rel;
    const dstImg = `${newId}_${basename(rel)}`;
    copyFileSync(srcImg, join(targetDir, DATA_DIR, 'card_images', dstImg));
    return dstImg;
  };
  const copiedUploadMap = new Map<string, string>();
  const copyUploadUnique = (rel?: string): string | undefined => {
    if (!rel) return rel;
    if (copiedUploadMap.has(rel)) return copiedUploadMap.get(rel);
    const copied = copyUploadAsset(rel);
    if (copied) copiedUploadMap.set(rel, copied);
    return copied;
  };
  if (cloned.uploadedMediaFile) cloned.uploadedMediaFile = copyUploadUnique(cloned.uploadedMediaFile);
  if (cloned.bgMusicFile) cloned.bgMusicFile = copyUploadUnique(cloned.bgMusicFile);
  if (cloned.photoAudioFile) cloned.photoAudioFile = copyUploadUnique(cloned.photoAudioFile);
  if (cloned.uploadedMediaFiles?.length) {
    cloned.uploadedMediaFiles = cloned.uploadedMediaFiles.map((f) => copyUploadUnique(f) || f);
  }
  if (cloned.localClips?.length) {
    for (const lc of cloned.localClips) {
      if (lc.file) lc.file = copyUploadUnique(lc.file) || lc.file;
    }
  }
  if (cloned.photoSlides?.length) {
    for (const ps of cloned.photoSlides) {
      if (ps.imageFile) ps.imageFile = copyCardImgAsset(ps.imageFile) || ps.imageFile;
    }
  }
  if (cloned.curtainCard) {
    if (cloned.curtainCard.imageFile) cloned.curtainCard.imageFile = copyCardImgAsset(cloned.curtainCard.imageFile);
    if (cloned.curtainCard.audioFile) cloned.curtainCard.audioFile = copyUploadAsset(cloned.curtainCard.audioFile);
  }
  if (cloned.countdownConfig?.musicFile) {
    cloned.countdownConfig.musicFile = copyUploadAsset(cloned.countdownConfig.musicFile);
  }
  if (cloned.visualEnhance?.portraitImageFile) {
    cloned.visualEnhance.portraitImageFile = copyCardImgAsset(cloned.visualEnhance.portraitImageFile);
  }
  // Copy raw_outputs and built output so zero re-downloading is needed!
  for (const ext of ['mp3', 'mp4']) {
    const srcRaw = join(sourceDir, DATA_DIR, 'raw_outputs', `${sourceItemId}.${ext}`);
    if (existsSync(srcRaw)) copyFileSync(srcRaw, join(targetDir, DATA_DIR, 'raw_outputs', `${newId}.${ext}`));
  }
  if (srcItem.diskFile && existsSync(join(sourceDir, srcItem.diskFile))) {
    const ext = extname(srcItem.diskFile).slice(1) || 'mp3';
    const tmpName = `__su_reused_${newId}.${ext}`;
    copyFileSync(join(sourceDir, srcItem.diskFile), join(targetDir, tmpName));
    cloned.diskFile = tmpName;
  }

  const insIdx = typeof insertAtIndex === 'number' && Number.isFinite(insertAtIndex)
    ? Math.max(0, Math.min(targetProject.items.length, Math.floor(insertAtIndex)))
    : targetProject.items.length;
  targetProject.items.splice(insIdx, 0, cloned);
  reconcileSerialFilesOnDisk(targetDir, targetProject);
  atomicWriteFile(projectJsonPath(targetDir), serializeProject(targetProject));
  writeCheckpoint(targetDir, targetProject, `Reused "${cloned.title}"`);
  return buildLoadedState(targetDir, targetProject, probeDuration);
}

export function importRegularGuestsFromPastShow(sourceDir: string): AttendanceGuest[] {
  const { project } = parseProject(readFileSync(projectJsonPath(sourceDir), 'utf8'));
  const guests = project.attendance?.guests || [];
  // Prioritize loyal regulars who actually attended or confirmed Coming
  const sorted = [...guests].sort((a, b) => {
    const score = (g: AttendanceGuest) => (g.attended ? 3 : g.status === 'coming' ? 2 : g.status === 'maybe' ? 1 : 0);
    return score(b) - score(a) || a.name.localeCompare(b.name);
  });
  return sorted.map((g, i) => ({
    id: `g_${Date.now().toString(36)}_${i}`,
    name: g.name,
    mobile: g.mobile,
    status: 'awaiting',
    seats: g.seats || 1,
    note: g.note || '',
    attended: false,
  }));
}

// ------------------------------------------------------------------ Delivery 1 (USB Disk) & Delivery 4 (Take-Home Pack)

const USB_PROTECTED_NAMES = new Set([
  'system volume information',
  '$recycle.bin',
  '.trashes',
  '.spotlight-v100',
  '.fseventsd',
  '.volumeicon.icns',
  'lost+found',
  'desktop.ini',
  'thumbs.db',
]);

function normPathCmp(p: string): string {
  const r = resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

function isSameOrAncestorPath(ancestor: string, descendant: string): boolean {
  const a = normPathCmp(ancestor);
  const d = normPathCmp(descendant);
  if (!a || !d) return false;
  if (a === d) return true;
  const rel = relative(a, d);
  return Boolean(rel) && !rel.startsWith('..') && !/^[A-Za-z]:/.test(rel) && !rel.startsWith('/') && !rel.startsWith('\\');
}

function sanitizeUsbSubfolderName(raw: string): string {
  return String(raw || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 72);
}

export function checkSafeToWipeTarget(
  targetDir: string,
  settings?: DesktopSettings,
  sourceProjectDir?: string,
  extraBlockedDirs: string[] = [],
): { canWipe: boolean; reason?: string } {
  const raw = String(targetDir || '').trim();
  if (!raw) return { canWipe: false, reason: 'Choose a USB drive first.' };
  const abs = resolve(raw);
  const cmp = normPathCmp(abs);

  // Never allow wiping filesystem root on POSIX or the OS system drive (e.g. C:\) on Windows
  if (abs === '/' || cmp === '') {
    return { canWipe: false, reason: 'For safety, erasing the main system drive is blocked.' };
  }
  const sysDrive = (process.env.SystemDrive || 'C:').toLowerCase();
  if (cmp === sysDrive || cmp === `${sysDrive}\\` || cmp === 'c:' || cmp === 'c:\\') {
    return { canWipe: false, reason: 'For safety, erasing your Windows system drive (C:\\) is blocked.' };
  }

  const fixedBlocked = [
    '/home', '/users', '/etc', '/usr', '/var', '/opt', '/bin', '/sbin', '/lib', '/root',
    'c:\\windows', 'c:\\program files', 'c:\\program files (x86)', 'c:\\users', 'c:\\programdata',
  ];
  const lowerAbs = abs.replace(/[\\/]+$/, '').toLowerCase();
  if (fixedBlocked.includes(lowerAbs)) {
    return { canWipe: false, reason: 'For safety, erasing a system folder is blocked.' };
  }

  const home = homedir();
  const userProtected = [
    home,
    join(home, 'Desktop'),
    join(home, 'Documents'),
    join(home, 'Downloads'),
    join(home, 'Pictures'),
    join(home, 'Music'),
    join(home, 'Videos'),
    ...extraBlockedDirs.filter(Boolean),
  ];
  for (const blocked of userProtected) {
    if (normPathCmp(blocked) === cmp) {
      return { canWipe: false, reason: 'For safety, erasing a personal computer folder (Home, Desktop, Documents, etc.) is blocked. Pick a removable USB stick instead.' };
    }
  }

  if (settings?.projectsDir) {
    if (isSameOrAncestorPath(abs, settings.projectsDir) || isSameOrAncestorPath(settings.projectsDir, abs)) {
      return { canWipe: false, reason: 'For safety, erasing your saved Music Programs library folder is blocked.' };
    }
  }
  if (sourceProjectDir) {
    if (isSameOrAncestorPath(abs, sourceProjectDir) || isSameOrAncestorPath(sourceProjectDir, abs)) {
      return { canWipe: false, reason: 'For safety, erasing the currently open program folder is blocked.' };
    }
  }

  return { canWipe: true };
}

export function inspectUsbTarget(
  targetDir: string,
  settings?: DesktopSettings,
  sourceProjectDir?: string,
  extraBlockedDirs: string[] = [],
): UsbTargetSummary {
  const guard = checkSafeToWipeTarget(targetDir, settings, sourceProjectDir, extraBlockedDirs);
  const abs = targetDir ? resolve(targetDir) : '';
  if (!abs || !existsSync(abs)) {
    return { exists: false, fileCount: 0, folderCount: 0, sampleNames: [], canWipe: guard.canWipe, wipeBlockedReason: guard.reason };
  }
  let fileCount = 0;
  let folderCount = 0;
  const sampleNames: string[] = [];
  try {
    for (const ent of readdirSync(abs, { withFileTypes: true })) {
      if (USB_PROTECTED_NAMES.has(ent.name.toLowerCase())) continue;
      if (ent.isDirectory()) folderCount++;
      else fileCount++;
      if (sampleNames.length < 5) sampleNames.push(ent.name);
    }
  } catch { /* ignore unreadable volume */ }
  return {
    exists: true,
    fileCount,
    folderCount,
    sampleNames,
    canWipe: guard.canWipe,
    wipeBlockedReason: guard.reason,
  };
}

export function exportToUsbDisk(
  dir: string,
  project: ProgramProject,
  opts: UsbExportOpts,
  durations: ReadonlyMap<string, number>,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
  wipeGuard?: { settings?: DesktopSettings; extraBlockedDirs?: string[] },
): { exportedFiles: number; destDir: string } {
  const absTarget = resolve(opts.targetDir);
  mkdirSync(absTarget, { recursive: true });

  if (opts.wipeTargetFirst) {
    const safety = checkSafeToWipeTarget(absTarget, wipeGuard?.settings, dir, wipeGuard?.extraBlockedDirs);
    if (!safety.canWipe) {
      throw new Error(safety.reason || 'For safety, erasing this destination folder is blocked.');
    }
    const existingEntries = readdirSync(absTarget).filter((name) => !USB_PROTECTED_NAMES.has(name.toLowerCase()));
    for (let i = 0; i < existingEntries.length; i++) {
      if (signal?.aborted) throw new Error('USB copy cancelled.');
      const entryName = existingEntries[i];
      emit({
        jobId,
        kind: 'usb',
        title: 'Clearing existing files on USB drive…',
        detail: `Removing ${i + 1} of ${existingEntries.length}: ${entryName}`,
        pct: Math.min(20, Math.max(2, Math.round(((i + 1) / Math.max(1, existingEntries.length)) * 18))),
        cancellable: true,
      });
      rmSync(join(absTarget, entryName), { recursive: true, force: true });
    }
  }

  const cleanSub = opts.subfolderName ? sanitizeUsbSubfolderName(opts.subfolderName) : '';
  const destDir = cleanSub ? join(absTarget, cleanSub) : absTarget;
  mkdirSync(destDir, { recursive: true });

  reconcileSerialFilesOnDisk(dir, project);
  const plan = computeContiguousSerialPlan(project.items, true);
  const filesToCopy: Array<{ src: string; name: string }> = [];

  for (const it of project.items) {
    const spec = plan.get(it.id);
    if (!spec) continue;
    if (it.diskFile && existsSync(join(dir, it.diskFile))) {
      filesToCopy.push({ src: join(dir, it.diskFile), name: spec.fileName });
    }
  }

  // Clean stale old-numbered NN_*.mp3/mp4 files in the destination folder when re-exporting
  const plannedNames = new Set(filesToCopy.map((f) => f.name));
  for (const existing of readdirSync(destDir)) {
    if (isMediaBuiltFile(existing) && !plannedNames.has(existing)) {
      unlinkSafe(join(destDir, existing));
    }
  }

  for (let i = 0; i < filesToCopy.length; i++) {
    if (signal?.aborted) throw new Error('USB copy cancelled.');
    const f = filesToCopy[i];
    emit({
      jobId,
      kind: 'usb',
      title: 'Copying program to USB / folder',
      detail: `Copying ${i + 1} of ${filesToCopy.length}: ${f.name}`,
      pct: Math.round(((i + 1) / Math.max(1, filesToCopy.length)) * 95),
      cancellable: true,
    });
    copyFileSync(f.src, join(destDir, f.name));
  }

  let extra = 0;
  if (opts.includeM3u) {
    writeFileSync(join(destDir, 'Program_Playlist.m3u'), buildM3uPlaylist(project.items, durations, true), 'utf8');
    extra++;
  }
  if (opts.includeOrderTxt) {
    writeFileSync(join(destDir, 'Program_Order.txt'), buildProgramOrderTxt(project, durations, true), 'utf8');
    extra++;
  }
  if (opts.includeHandoutPdf) {
    if (existsSync(join(dir, 'Program_Notes.pdf'))) {
      copyFileSync(join(dir, 'Program_Notes.pdf'), join(destDir, 'Program_Notes.pdf'));
      extra++;
    }
    if (existsSync(join(dir, 'Program_Notes.docx'))) {
      copyFileSync(join(dir, 'Program_Notes.docx'), join(destDir, 'Program_Notes.docx'));
      extra++;
    }
  }
  if (opts.includeCuePdf && existsSync(join(dir, 'Presenter_Cue_Sheet.pdf'))) {
    copyFileSync(join(dir, 'Presenter_Cue_Sheet.pdf'), join(destDir, 'Presenter_Cue_Sheet.pdf'));
    extra++;
  }
  if (opts.includeAttendancePdf && existsSync(join(dir, 'Attendance_Sheet.pdf'))) {
    copyFileSync(join(dir, 'Attendance_Sheet.pdf'), join(destDir, 'Attendance_Sheet.pdf'));
    extra++;
  }

  // Embed lightweight Concert Mode package so Mom's / another Concert Laptop can import
  // the complete show (Talk Markers, Speaking Notes, Display Cards, Notes & Attendance) in 1 click!
  if (opts.includeConcertPackage !== false) {
    const destData = join(destDir, DATA_DIR);
    mkdirSync(destData, { recursive: true });
    atomicWriteFile(join(destData, PROJECT_JSON), serializeProject(project));
    for (const assetSub of ['card_images', 'notes_images', 'raw_outputs', 'sources', 'uploads'] as const) {
      const srcAssetDir = join(dir, DATA_DIR, assetSub);
      if (!existsSync(srcAssetDir)) continue;
      const entries = readdirSync(srcAssetDir).filter((f) => {
        try { return statSync(join(srcAssetDir, f)).isFile(); } catch { return false; }
      });
      if (!entries.length) continue;
      const dstAssetDir = join(destData, assetSub);
      mkdirSync(dstAssetDir, { recursive: true });
      for (const f of entries) {
        try { copyFileSync(join(srcAssetDir, f), join(dstAssetDir, f)); } catch { /* skip unreadable asset */ }
      }
    }
    if (project.lobbyMusicFile) {
      const srcLobby = join(dir, DATA_DIR, basename(project.lobbyMusicFile));
      if (existsSync(srcLobby)) {
        try { copyFileSync(srcLobby, join(destData, basename(project.lobbyMusicFile))); } catch { /* ignore */ }
      }
    }
    const pkgMeta = {
      format: 'program-builder-handoff',
      version: 1,
      exportedAt: new Date().toISOString(),
      title: project.title,
      eventDate: project.eventDate || '',
      eventTime: project.eventTime || '',
      venue: project.venue || '',
      mediaFileCount: filesToCopy.length,
      hasProgramNotes: Boolean(project.notes?.bodyHtml?.trim() || existsSync(join(destDir, 'Program_Notes.pdf'))),
      hasAttendance: Boolean((project.attendance?.guests?.length || 0) > 0 || existsSync(join(destDir, 'Attendance_Sheet.pdf'))),
    };
    atomicWriteFile(join(destData, 'concert_package.json'), JSON.stringify(pkgMeta, null, 2) + '\n');
  }

  emit({
    jobId,
    kind: 'usb',
    title: 'Copied to USB / folder',
    detail: `${filesToCopy.length} playable file${filesToCopy.length === 1 ? '' : 's'}${extra ? ` + ${extra} helper file${extra === 1 ? '' : 's'}` : ''} saved.`,
    pct: 100,
    done: true,
  });
  return { exportedFiles: filesToCopy.length, destDir };
}

// ------------------------------------------------------------------ Concert Laptop Handoff (Inspect / Scan USB / Import Local Copy)

function findMatchingLocalProject(
  settings: DesktopSettings,
  title: string,
  eventDate: string,
  sourceFolderName: string,
): { dir: string; title: string } | undefined {
  const normTitle = (title || '').trim().toLowerCase();
  const normDate = (eventDate || '').trim();
  const normFolder = (sourceFolderName || '').trim().toLowerCase();
  for (const dir of discoverAllProjectDirs(settings)) {
    try {
      const { project } = parseProject(readFileSync(projectJsonPath(dir), 'utf8'));
      const sameTitleDate = normTitle && project.title.trim().toLowerCase() === normTitle
        && (!normDate || (project.eventDate || '').trim() === normDate);
      const sameFolder = normFolder && basename(dir).trim().toLowerCase() === normFolder;
      if (sameTitleDate || sameFolder) {
        return { dir, title: project.title };
      }
    } catch { /* ignore unreadable folder */ }
  }
  return undefined;
}

export function inspectHandoffFolder(settings: DesktopSettings, sourceDir: string): HandoffShowInfo | null {
  const abs = resolve(sourceDir);
  if (!existsSync(abs)) return null;
  let st;
  try { st = statSync(abs); } catch { return null; }
  if (!st.isDirectory()) return null;

  const rootEntries = readdirSync(abs);
  const mediaFiles = rootEntries.filter((f) => isMediaBuiltFile(f)).sort();
  const hasJson = existsSync(projectJsonPath(abs));
  if (!hasJson && mediaFiles.length === 0) return null;

  let title = basename(abs);
  let eventDate = '';
  let eventTime = '';
  let venue = '';
  let hasProgramNotes = existsSync(join(abs, 'Program_Notes.pdf')) || existsSync(join(abs, 'Program_Notes.docx'));
  let hasAttendance = existsSync(join(abs, 'Attendance_Sheet.pdf'));
  let exportedAt = st.mtime.toISOString();

  if (hasJson) {
    try {
      const rawText = readFileSync(projectJsonPath(abs), 'utf8');
      const { project } = parseProject(rawText);
      title = project.title || title;
      eventDate = project.eventDate || '';
      eventTime = project.eventTime || '';
      venue = project.venue || '';
      hasProgramNotes = hasProgramNotes || Boolean(project.notes?.bodyHtml?.trim());
      hasAttendance = hasAttendance || (project.attendance?.guests?.length || 0) > 0;
    } catch { /* fall back to folder name */ }
  }
  const pkgPath = join(abs, DATA_DIR, 'concert_package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      if (pkg?.exportedAt) exportedAt = String(pkg.exportedAt);
    } catch { /* ignore */ }
  }

  const existing = findMatchingLocalProject(settings, title, eventDate, basename(abs));
  return {
    sourceDir: abs,
    folderName: basename(abs),
    title,
    eventDate,
    eventTime,
    venue,
    mediaFileCount: mediaFiles.length,
    hasFullConcertPackage: hasJson,
    hasProgramNotes,
    hasAttendance,
    exportedAt,
    existingLocalDir: existing?.dir,
    existingLocalTitle: existing?.title,
  };
}

export function scanUsbForHandoffShows(settings: DesktopSettings, drives: RemovableDrive[]): HandoffShowInfo[] {
  const skipNames = new Set(['system volume information', '$recycle.bin', '.trashes', '.spotlight-v100', 'lost+found']);
  const found: HandoffShowInfo[] = [];
  const seen = new Set<string>();

  const tryInspect = (dir: string) => {
    const abs = resolve(dir);
    if (seen.has(abs)) return;
    seen.add(abs);
    const info = inspectHandoffFolder(settings, abs);
    if (info) found.push(info);
  };

  for (const d of drives) {
    if (!d.path || !existsSync(d.path)) continue;
    tryInspect(d.path);
    try {
      for (const ent of readdirSync(d.path, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        if (ent.name.startsWith('.') || skipNames.has(ent.name.toLowerCase())) continue;
        tryInspect(join(d.path, ent.name));
      }
    } catch { /* ignore unreadable removable volume */ }
  }

  return found.sort((a, b) => b.exportedAt.localeCompare(a.exportedAt));
}

export function importReadyShowFromFolder(
  settings: DesktopSettings,
  sourceDir: string,
  mode: 'update' | 'copy',
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  probeDuration?: (absPath: string) => number,
  signal?: AbortSignal,
): { state: LoadedProjectState; copiedMediaFiles: number; updatedExisting: boolean } {
  const info = inspectHandoffFolder(settings, sourceDir);
  if (!info) {
    throw new Error('This folder does not contain a Program Builder concert package or numbered 01_ / 02_ media files.');
  }

  const srcAbs = info.sourceDir;
  const srcMediaFiles = readdirSync(srcAbs).filter((f) => isMediaBuiltFile(f)).sort();

  let project: ProgramProject;
  if (info.hasFullConcertPackage) {
    project = parseProject(readFileSync(projectJsonPath(srcAbs), 'utf8')).project;
  } else {
    // Plain USB folder with 01_..., 02_... files only — construct a clean playable concert automatically!
    project = createEmptyProject(process.platform === 'win32' ? 'windows' : 'linux');
    project.title = info.title;
    project.eventDate = info.eventDate || todayIsoDate();
    project.notes = defaultProgramNotes(settings.defaultPresenterName, settings.defaultPaperSize, settings.defaultHandoutLayout);
    project.attendance = defaultAttendanceData();
    for (let i = 0; i < srcMediaFiles.length; i++) {
      const f = srcMediaFiles[i];
      const ext = extname(f).toLowerCase() === '.mp4' ? 'mp4' : 'mp3';
      const stem = f.replace(/^\d+[_-]/, '').replace(/\.(mp3|mp4)$/i, '').replace(/_/g, ' ').trim() || `Item ${i + 1}`;
      const it = createItem(ext, project.nextPanelNum++);
      it.title = stem;
      if (ext === 'mp3') it.mp3Source = 'upload';
      else it.mp4Source = 'upload';
      it.diskFile = f;
      project.items.push(it);
    }
  }

  let destDir: string;
  let updatedExisting = false;
  if (mode === 'update' && info.existingLocalDir && existsSync(info.existingLocalDir)) {
    destDir = info.existingLocalDir;
    updatedExisting = true;
    // Save safety rollback checkpoint before overwriting existing local show
    try {
      if (existsSync(projectJsonPath(destDir))) {
        const prev = parseProject(readFileSync(projectJsonPath(destDir), 'utf8')).project;
        writeCheckpoint(destDir, prev, 'Before updating from USB / Folder');
      }
    } catch { /* non-fatal */ }
  } else {
    const desired = buildProgramFolderName(project.title, project.eventDate || todayIsoDate(), settings.folderNaming);
    destDir = uniqueFolderPath(settings.projectsDir, desired);
  }

  ensureProgramScaffold(destDir);

  // Copy numbered 01_..., 02_... files cleanly onto local hard disk (100% offline safe!)
  const incomingSet = new Set(srcMediaFiles);
  for (const existing of readdirSync(destDir)) {
    if (isMediaBuiltFile(existing) && !incomingSet.has(existing)) {
      unlinkSafe(join(destDir, existing));
    }
  }

  for (let i = 0; i < srcMediaFiles.length; i++) {
    if (signal?.aborted) throw new Error('Import cancelled.');
    const f = srcMediaFiles[i];
    emit({
      jobId,
      kind: 'usb',
      title: updatedExisting ? `Updating "${project.title}" on this laptop…` : `Importing "${project.title}" onto this laptop…`,
      detail: `Copying file ${i + 1} of ${srcMediaFiles.length}: ${f}`,
      pct: Math.round(((i + 1) / Math.max(1, srcMediaFiles.length)) * 88),
      cancellable: true,
    });
    copyFileSync(join(srcAbs, f), join(destDir, f));
  }

  // Copy card_images, notes_images, raw_outputs & uploads so Display Cards, Notes & full re-editing stay 100% offline!
  for (const assetSub of ['card_images', 'notes_images', 'raw_outputs', 'uploads'] as const) {
    const srcSub = join(srcAbs, DATA_DIR, assetSub);
    if (!existsSync(srcSub)) continue;
    const dstSub = join(destDir, DATA_DIR, assetSub);
    mkdirSync(dstSub, { recursive: true });
    for (const f of readdirSync(srcSub)) {
      const s = join(srcSub, f);
      try {
        if (statSync(s).isFile()) copyFileSync(s, join(dstSub, f));
      } catch { /* skip unreadable */ }
    }
  }
  if (project.lobbyMusicFile) {
    const srcLobby = join(srcAbs, DATA_DIR, basename(project.lobbyMusicFile));
    if (existsSync(srcLobby)) {
      try { copyFileSync(srcLobby, join(destDir, DATA_DIR, basename(project.lobbyMusicFile))); } catch { /* ignore */ }
    }
  }

  // Copy optional exported root documents if present
  for (const docName of ['Program_Notes.docx', 'Program_Notes.pdf', 'Attendance_Sheet.pdf', 'Presenter_Cue_Sheet.pdf'] as const) {
    if (existsSync(join(srcAbs, docName))) {
      copyFileSync(join(srcAbs, docName), join(destDir, docName));
    }
  }

  // Seed raw_outputs for single-file audio/video items without cards so local editing still works cleanly
  const plan = computeContiguousSerialPlan(project.items, true);
  for (const it of project.items) {
    const spec = plan.get(it.id);
    if (!spec) continue;
    if (!it.diskFile || !existsSync(join(destDir, it.diskFile))) {
      if (existsSync(join(destDir, spec.fileName))) it.diskFile = spec.fileName;
    }
    if (it.diskFile && existsSync(join(destDir, it.diskFile)) && !(it.displayCards?.length)) {
      const rawDest = join(destDir, DATA_DIR, 'raw_outputs', `${it.id}.${spec.ext}`);
      if (!existsSync(rawDest)) {
        try { copyFileSync(join(destDir, it.diskFile), rawDest); } catch { /* non-fatal */ }
      }
    }
  }

  reconcileSerialFilesOnDisk(destDir, project);
  atomicWriteFile(projectJsonPath(destDir), serializeProject(project));
  writeCheckpoint(destDir, project, updatedExisting ? 'Updated ready show from USB / Folder' : 'Imported ready show onto this laptop');

  emit({
    jobId,
    kind: 'usb',
    title: updatedExisting ? `Updated "${project.title}"!` : `Imported "${project.title}"!`,
    detail: `${srcMediaFiles.length} file${srcMediaFiles.length === 1 ? '' : 's'} saved locally — ready to play offline!`,
    pct: 100,
    done: true,
  });

  const state = buildLoadedState(destDir, project, probeDuration);
  return { state, copiedMediaFiles: srcMediaFiles.length, updatedExisting };
}

// ------------------------------------------------------------------ Single-File Concert Package (.zip) Export & Import

const STORE_EXT_RE = /\.(mp3|mp4|m4a|ogg|webm|jpg|jpeg|png|webp|gif|zip)$/i;

function isUnsafeZipPath(rawName: string): boolean {
  if (!rawName || rawName.includes('\0')) return true;
  const norm = rawName.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[A-Za-z]:/.test(norm)) return true;
  return norm.split('/').some((seg) => seg === '..');
}

function normalizeZipPath(rawName: string): string {
  return rawName.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

export async function exportConcertPackageZip(
  dir: string,
  project: ProgramProject,
  destZipPath: string,
  opts: { includeHandoutPdf?: boolean; includeCuePdf?: boolean; includeAttendancePdf?: boolean },
  durations: ReadonlyMap<string, number>,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ zipPath: string; exportedFiles: number }> {
  reconcileSerialFilesOnDisk(dir, project);
  const plan = computeContiguousSerialPlan(project.items, true);

  type ZipSource = { zipPath: string; absPath?: string; bytes?: Uint8Array };
  const entries: ZipSource[] = [];
  let mediaCount = 0;

  for (const it of project.items) {
    const spec = plan.get(it.id);
    if (!spec) continue;
    if (it.diskFile && existsSync(join(dir, it.diskFile))) {
      entries.push({ zipPath: spec.fileName, absPath: join(dir, it.diskFile) });
      mediaCount++;
    }
  }

  entries.push({ zipPath: 'Program_Playlist.m3u', bytes: Buffer.from(buildM3uPlaylist(project.items, durations, true), 'utf8') });
  entries.push({ zipPath: 'Program_Order.txt', bytes: Buffer.from(buildProgramOrderTxt(project, durations, true), 'utf8') });

  if (opts.includeHandoutPdf !== false) {
    if (existsSync(join(dir, 'Program_Notes.pdf'))) entries.push({ zipPath: 'Program_Notes.pdf', absPath: join(dir, 'Program_Notes.pdf') });
    if (existsSync(join(dir, 'Program_Notes.docx'))) entries.push({ zipPath: 'Program_Notes.docx', absPath: join(dir, 'Program_Notes.docx') });
  }
  if (opts.includeCuePdf !== false && existsSync(join(dir, 'Presenter_Cue_Sheet.pdf'))) {
    entries.push({ zipPath: 'Presenter_Cue_Sheet.pdf', absPath: join(dir, 'Presenter_Cue_Sheet.pdf') });
  }
  if (opts.includeAttendancePdf !== false && existsSync(join(dir, 'Attendance_Sheet.pdf'))) {
    entries.push({ zipPath: 'Attendance_Sheet.pdf', absPath: join(dir, 'Attendance_Sheet.pdf') });
  }

  // Embed full _program_data/ package including raw_outputs, uploads, card_images, notes_images & lobby_music
  entries.push({ zipPath: `${DATA_DIR}/${PROJECT_JSON}`, bytes: Buffer.from(serializeProject(project), 'utf8') });
  for (const assetSub of ['card_images', 'notes_images', 'raw_outputs', 'uploads'] as const) {
    const srcAssetDir = join(dir, DATA_DIR, assetSub);
    if (!existsSync(srcAssetDir)) continue;
    for (const f of readdirSync(srcAssetDir)) {
      const s = join(srcAssetDir, f);
      try {
        if (statSync(s).isFile()) entries.push({ zipPath: `${DATA_DIR}/${assetSub}/${f}`, absPath: s });
      } catch { /* skip unreadable */ }
    }
  }
  if (project.lobbyMusicFile) {
    const lobbyBase = basename(project.lobbyMusicFile);
    const srcLobby = join(dir, DATA_DIR, lobbyBase);
    if (existsSync(srcLobby)) {
      entries.push({ zipPath: `${DATA_DIR}/${lobbyBase}`, absPath: srcLobby });
    }
  }
  const pkgMeta = {
    format: 'program-builder-handoff',
    version: 1,
    exportedAt: new Date().toISOString(),
    title: project.title,
    eventDate: project.eventDate || '',
    eventTime: project.eventTime || '',
    venue: project.venue || '',
    mediaFileCount: mediaCount,
    hasProgramNotes: Boolean(project.notes?.bodyHtml?.trim() || existsSync(join(dir, 'Program_Notes.pdf'))),
    hasAttendance: Boolean((project.attendance?.guests?.length || 0) > 0 || existsSync(join(dir, 'Attendance_Sheet.pdf'))),
  };
  entries.push({
    zipPath: `${DATA_DIR}/concert_package.json`,
    bytes: Buffer.from(JSON.stringify(pkgMeta, null, 2) + '\n', 'utf8'),
  });

  const absDest = resolve(destZipPath);
  mkdirSync(dirname(absDest), { recursive: true });
  const tmpZip = `${absDest}.tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const outStream = createWriteStream(tmpZip);
  let streamErr: Error | null = null;
  const finishPromise = new Promise<void>((resP, rejP) => {
    outStream.on('error', (err) => { streamErr = err; rejP(err); });
    outStream.on('finish', () => resP());
  });

  const zip = new Zip((err, chunk, final) => {
    if (err) {
      streamErr = err;
      outStream.destroy(err);
      return;
    }
    if (chunk && chunk.length) outStream.write(chunk);
    if (final) outStream.end();
  });

  try {
    for (let i = 0; i < entries.length; i++) {
      if (signal?.aborted) throw new Error('Concert package export cancelled.');
      if (streamErr) throw streamErr;
      const item = entries[i];
      emit({
        jobId,
        kind: 'usb',
        title: 'Packing Single Concert File (.zip)…',
        detail: `Packing ${i + 1} of ${entries.length}: ${basename(item.zipPath)}`,
        pct: Math.min(96, Math.max(5, Math.round(((i + 1) / Math.max(1, entries.length)) * 95))),
        cancellable: true,
      });

      const zEntry = STORE_EXT_RE.test(item.zipPath)
        ? new ZipPassThrough(item.zipPath)
        : new ZipDeflate(item.zipPath, { level: 6 });
      zip.add(zEntry);

      if (item.bytes) {
        zEntry.push(item.bytes, true);
      } else if (item.absPath) {
        const rs = createReadStream(item.absPath, { highWaterMark: 256 * 1024 });
        for await (const buf of rs) {
          if (signal?.aborted) {
            rs.destroy();
            throw new Error('Concert package export cancelled.');
          }
          if (streamErr) {
            rs.destroy();
            throw streamErr;
          }
          const u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
          zEntry.push(u8, false);
        }
        zEntry.push(new Uint8Array(0), true);
      }
    }

    zip.end();
    await finishPromise;
    if (streamErr) throw streamErr;
    renameSync(tmpZip, absDest);

    emit({
      jobId,
      kind: 'usb',
      title: 'Concert Package (.zip) Ready!',
      detail: `${mediaCount} numbered segment file${mediaCount === 1 ? '' : 's'} packed into ${basename(absDest)}`,
      pct: 100,
      done: true,
    });
    return { zipPath: absDest, exportedFiles: mediaCount };
  } catch (err) {
    try { outStream.destroy(); } catch { /* ignore */ }
    unlinkSafe(tmpZip);
    throw err;
  }
}

export async function inspectConcertPackageZip(
  settings: DesktopSettings,
  zipPath: string,
): Promise<HandoffShowInfo | null> {
  const abs = resolve(zipPath);
  if (!existsSync(abs)) return null;
  let st;
  try { st = statSync(abs); } catch { return null; }
  if (!st.isFile()) return null;

  const entryPaths: string[] = [];
  const smallFiles = new Map<string, Uint8Array[]>();

  const unzip = new Unzip((file) => {
    if (file.name.endsWith('/')) return;
    if (isUnsafeZipPath(file.name)) return;
    const norm = normalizeZipPath(file.name);
    if (!norm || norm.startsWith('__MACOSX/')) return;
    entryPaths.push(norm);
    const lower = norm.toLowerCase();
    const isMeta = lower.endsWith(`/${DATA_DIR}/${PROJECT_JSON}`)
      || lower === `${DATA_DIR}/${PROJECT_JSON}`
      || lower.endsWith(`/${DATA_DIR}/concert_package.json`)
      || lower === `${DATA_DIR}/concert_package.json`;
    if (isMeta) {
      const chunks: Uint8Array[] = [];
      smallFiles.set(norm, chunks);
      file.ondata = (err, data) => {
        if (!err && data && data.length) chunks.push(new Uint8Array(data));
      };
      file.start();
    }
  });
  unzip.register(UnzipPassThrough);
  unzip.register(UnzipInflate);

  try {
    const rs = createReadStream(abs, { highWaterMark: 256 * 1024 });
    for await (const buf of rs) {
      unzip.push(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), false);
    }
    unzip.push(new Uint8Array(0), true);
  } catch {
    return null;
  }

  if (!entryPaths.length) return null;

  // Support both root-level packages AND single-folder-wrapped zips (e.g. zipped in Windows Explorer)
  let prefix = '';
  const topSegs = new Set(entryPaths.map((p) => p.split('/')[0]));
  if (topSegs.size === 1) {
    const onlyTop = [...topSegs][0];
    if (onlyTop !== DATA_DIR && entryPaths.every((p) => p.startsWith(`${onlyTop}/`))) {
      prefix = `${onlyTop}/`;
    }
  }
  const relPaths = entryPaths.map((p) => (prefix ? p.slice(prefix.length) : p));
  const rootMedia = relPaths.filter((p) => !p.includes('/') && isMediaBuiltFile(p)).sort();

  const jsonKey = `${prefix}${DATA_DIR}/${PROJECT_JSON}`;
  const pkgKey = `${prefix}${DATA_DIR}/concert_package.json`;
  const hasJson = smallFiles.has(jsonKey);
  if (!hasJson && rootMedia.length === 0) return null;

  const concatText = (chunks?: Uint8Array[]): string => {
    if (!chunks?.length) return '';
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
  };

  let title = basename(abs, extname(abs)).replace(/_/g, ' ').trim() || 'Imported Concert';
  let eventDate = '';
  let eventTime = '';
  let venue = '';
  let hasProgramNotes = relPaths.includes('Program_Notes.pdf') || relPaths.includes('Program_Notes.docx');
  let hasAttendance = relPaths.includes('Attendance_Sheet.pdf');
  let exportedAt = st.mtime.toISOString();

  if (hasJson) {
    try {
      const { project } = parseProject(concatText(smallFiles.get(jsonKey)));
      title = project.title || title;
      eventDate = project.eventDate || '';
      eventTime = project.eventTime || '';
      venue = project.venue || '';
      hasProgramNotes = hasProgramNotes || Boolean(project.notes?.bodyHtml?.trim());
      hasAttendance = hasAttendance || (project.attendance?.guests?.length || 0) > 0;
    } catch { /* fall back to archive name */ }
  }
  if (smallFiles.has(pkgKey)) {
    try {
      const pkg = JSON.parse(concatText(smallFiles.get(pkgKey)));
      if (pkg?.exportedAt) exportedAt = String(pkg.exportedAt);
    } catch { /* ignore */ }
  }

  const existing = findMatchingLocalProject(settings, title, eventDate, basename(abs, extname(abs)));
  return {
    sourceDir: abs,
    folderName: basename(abs),
    title,
    eventDate,
    eventTime,
    venue,
    mediaFileCount: rootMedia.length,
    hasFullConcertPackage: hasJson,
    hasProgramNotes,
    hasAttendance,
    exportedAt,
    isZipArchive: true,
    existingLocalDir: existing?.dir,
    existingLocalTitle: existing?.title,
  };
}

export async function importReadyShowFromZip(
  settings: DesktopSettings,
  zipPath: string,
  mode: 'update' | 'copy',
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  probeDuration?: (absPath: string) => number,
  signal?: AbortSignal,
): Promise<{ state: LoadedProjectState; copiedMediaFiles: number; updatedExisting: boolean }> {
  const absZip = resolve(zipPath);
  if (!existsSync(absZip)) throw new Error('That Concert Package (.zip) file could not be found.');
  const totalBytes = Math.max(1, statSync(absZip).size);
  const stageDir = mkdtempSync(join(tmpdir(), 'pb-zip-import-'));
  const absStage = resolve(stageDir);
  const openFds = new Set<number>();

  try {
    let extractErr: Error | null = null;
    const unzip = new Unzip((file) => {
      if (extractErr) return;
      if (isUnsafeZipPath(file.name)) {
        extractErr = new Error(`Unsafe path "${file.name}" rejected inside Concert Package.`);
        return;
      }
      const norm = normalizeZipPath(file.name);
      if (!norm || norm.startsWith('__MACOSX/') || file.name.endsWith('/')) return;
      const outAbs = resolve(absStage, norm);
      if (outAbs !== absStage && !outAbs.startsWith(absStage + '/') && !outAbs.startsWith(absStage + '\\')) {
        extractErr = new Error(`Unsafe path "${file.name}" rejected inside Concert Package.`);
        return;
      }
      mkdirSync(dirname(outAbs), { recursive: true });
      const fd = openSync(outAbs, 'w');
      openFds.add(fd);
      file.ondata = (err, data, final) => {
        if (err) {
          extractErr = err;
        } else if (data && data.length) {
          try { writeSync(fd, data); } catch (we: any) { extractErr = we; }
        }
        if (final || extractErr) {
          if (openFds.has(fd)) {
            openFds.delete(fd);
            try { closeSync(fd); } catch { /* ignore */ }
          }
        }
      };
      file.start();
    });
    unzip.register(UnzipPassThrough);
    unzip.register(UnzipInflate);

    let readBytes = 0;
    const rs = createReadStream(absZip, { highWaterMark: 256 * 1024 });
    for await (const buf of rs) {
      if (signal?.aborted) {
        rs.destroy();
        throw new Error('Concert Package import cancelled.');
      }
      if (extractErr) {
        rs.destroy();
        throw extractErr;
      }
      readBytes += buf.length;
      emit({
        jobId,
        kind: 'usb',
        title: `Unpacking ${basename(absZip)}…`,
        detail: `Reading archive (${Math.round((readBytes / totalBytes) * 100)}%)`,
        pct: Math.min(48, Math.max(4, Math.round((readBytes / totalBytes) * 48))),
        cancellable: true,
      });
      unzip.push(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), false);
      if (extractErr) {
        rs.destroy();
        throw extractErr;
      }
    }
    unzip.push(new Uint8Array(0), true);
    if (extractErr) throw extractErr;
    for (const fd of openFds) {
      try { closeSync(fd); } catch { /* ignore */ }
    }
    openFds.clear();

    // Auto-unwrap a single top-level directory if the archive was zipped as a folder
    let importRoot = absStage;
    const topEntries = readdirSync(absStage).filter((f) => f !== '__MACOSX' && !f.startsWith('.'));
    const hasDirectShow = existsSync(projectJsonPath(absStage)) || topEntries.some((f) => isMediaBuiltFile(f));
    if (!hasDirectShow && topEntries.length === 1) {
      const onlyChild = join(absStage, topEntries[0]);
      if (statSync(onlyChild).isDirectory()) importRoot = onlyChild;
    }

    return importReadyShowFromFolder(
      settings,
      importRoot,
      mode,
      (ev) => emit({ ...ev, pct: ev.done ? 100 : Math.min(99, 50 + Math.round((ev.pct / 100) * 48)) }),
      jobId,
      probeDuration,
      signal,
    );
  } finally {
    for (const fd of openFds) {
      try { closeSync(fd); } catch { /* ignore */ }
    }
    rmSync(stageDir, { recursive: true, force: true });
  }
}

// ------------------------------------------------------------------ Repertoire & Past Concerts Archive

export function buildRepertoireArchive(settings: DesktopSettings): RepertoireArchiveReport {
  const dirs = discoverAllProjectDirs(settings);
  const concerts: ConcertArchiveRow[] = [];
  const pieceMap = new Map<string, RepertoirePieceEntry>();
  let totalAttendedSeats = 0;

  for (const dir of dirs) {
    try {
      const { project } = parseProject(readFileSync(projectJsonPath(dir), 'utf8'));
      const musicItems = project.items.filter((it) => it.kind === 'mp3' || it.kind === 'mp4');
      const attCounts = computeAttendanceCounts(project.attendance?.guests || []);
      totalAttendedSeats += attCounts.attendedSeats;

      concerts.push({
        dir,
        title: project.title,
        eventDate: project.eventDate || '',
        venue: project.venue || '',
        segmentCount: project.items.length,
        musicCount: musicItems.length,
        confirmedSeats: attCounts.comingSeats,
        attendedSeats: attCounts.attendedSeats,
      });

      for (const it of musicItems) {
        const cleanTitle = (it.title || '').trim();
        if (!cleanTitle) continue;
        const cleanArtist = (it.artist || '').trim();
        const key = `${cleanTitle.toLowerCase()}||${cleanArtist.toLowerCase()}`;
        const existing = pieceMap.get(key);
        const dateRec = {
          date: project.eventDate || '',
          projectTitle: project.title,
          projectDir: dir,
          itemId: it.id,
        };
        if (existing) {
          existing.timesPlayed++;
          existing.dates.push(dateRec);
        } else {
          pieceMap.set(key, {
            title: cleanTitle,
            artist: cleanArtist,
            kind: it.kind as 'mp3' | 'mp4',
            timesPlayed: 1,
            dates: [dateRec],
          });
        }
      }
    } catch { /* skip unreadable folder */ }
  }

  concerts.sort((a, b) => (b.eventDate || '').localeCompare(a.eventDate || '') || a.title.localeCompare(b.title));
  const pieces = [...pieceMap.values()]
    .map((p) => ({
      ...p,
      dates: p.dates.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));

  return {
    totalConcerts: concerts.length,
    totalUniquePieces: pieces.length,
    totalAttendedSeats,
    pieces,
    concerts,
  };
}

export function exportAudienceTakeHomePack(
  dir: string,
  project: ProgramProject,
  targetDir: string,
): { destDir: string } {
  const destDir = join(targetDir, `${safeFileStem(project.title, 'Music_Program', 48).replace(/_/g, ' ')} - Audience Pack`);
  mkdirSync(destDir, { recursive: true });
  if (existsSync(join(dir, 'Program_Notes.pdf'))) {
    copyFileSync(join(dir, 'Program_Notes.pdf'), join(destDir, 'Program_Notes.pdf'));
  }
  writeFileSync(join(destDir, 'Program_Links.html'), renderAudienceLinksHtml(project), 'utf8');
  writeFileSync(join(destDir, 'Program_Order.txt'), buildProgramOrderTxt(project, undefined, true), 'utf8');
  return { destDir };
}
