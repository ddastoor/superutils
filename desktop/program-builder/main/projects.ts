// Self-contained per-program folder manager, named "My Programs" registry, bulletproof two-phase
// atomic serial renumbering (01_, 02_, 03_...), 10-checkpoint undo history, cross-program search &
// "Already Played Before?" history detector, Reuse from Past Program, and USB / Take-Home delivery.
import {
  copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import {
  buildM3uPlaylist,
  createBeethovenSampleProject,
  createEmptyProject,
  createItem,
  isPlayableKind,
  parseProject,
  safeFileStem,
  serializeProject,
  type ProgramItem,
  type ProgramProject,
} from '../../../src/lib/program';
import { parseLink } from '../../../src/lib/ytclip';
import {
  defaultAttendanceData,
  defaultDesktopSettings,
  defaultProgramNotes,
  todayIsoDate,
  type AttendanceGuest,
  type DesktopSettings,
  type HandoffShowInfo,
  type LoadedProjectState,
  type PastShowMatch,
  type ProgressEvent,
  type ProjectSummary,
  type RemovableDrive,
  type UsbExportOpts,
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
  for (const sub of ['', 'uploads', 'clips', 'raw_outputs', 'card_images', 'notes_images', 'history', 'trash']) {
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
  const expectedFiles = new Set<string>();
  const staged = new Map<string, string>(); // itemId -> temp path

  // Phase 1: locate each item's current file on disk and stage it to a unique collision-free temp name
  for (const it of project.items) {
    const spec = plan.get(it.id);
    if (!spec) {
      delete it.diskFile;
      continue;
    }
    const desired = spec.fileName;
    expectedFiles.add(desired);

    const curName = it.diskFile;
    if (curName && existsSync(join(dir, curName))) {
      // Check if extension changed (e.g. MP3 cards added -> needs re-bake, or removed -> restore raw)
      const curExt = extname(curName).slice(1).toLowerCase();
      if (curExt === spec.ext) {
        if (curName !== desired) {
          const tmp = join(dir, `__su_tmp_${it.id}.${spec.ext}`);
          renameSync(join(dir, curName), tmp);
          staged.set(it.id, tmp);
        }
        it.diskFile = desired;
        continue;
      }
      // Extension changed: if switching back from MP4 -> MP3 (cards removed) and raw MP3 exists, restore raw!
      const rawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp3`);
      if (spec.ext === 'mp3' && existsSync(rawMp3)) {
        try { unlinkSafe(join(dir, curName)); } catch { /* ignore */ }
        const tmp = join(dir, `__su_tmp_${it.id}.mp3`);
        copyFileSync(rawMp3, tmp);
        staged.set(it.id, tmp);
        it.diskFile = desired;
        continue;
      }
      // Otherwise keep old file removed until re-baked
      try { unlinkSafe(join(dir, curName)); } catch { /* ignore */ }
      delete it.diskFile;
      continue;
    }

    // Fallback: if diskFile was missing (e.g. restored from checkpoint) check if desired file already exists
    if (existsSync(join(dir, desired))) {
      it.diskFile = desired;
    } else {
      delete it.diskFile;
    }
  }

  // Phase 2: move every staged file to its exact new contiguous serial filename
  for (const it of project.items) {
    const tmp = staged.get(it.id);
    const spec = plan.get(it.id);
    if (!tmp || !spec) continue;
    const finalPath = join(dir, spec.fileName);
    if (existsSync(finalPath)) unlinkSafe(finalPath);
    renameSync(tmp, finalPath);
    it.diskFile = spec.fileName;
  }

  // Phase 3: remove any stale leftover NN_*.mp3/mp4 in the root folder that no longer belongs to any item
  const activeDiskFiles = new Set(project.items.map((it) => it.diskFile).filter(Boolean) as string[]);
  for (const name of readdirSync(dir)) {
    if (isMediaBuiltFile(name) && !activeDiskFiles.has(name)) {
      unlinkSafe(join(dir, name));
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
  if (existsSync(cDir)) {
    for (const f of readdirSync(cDir)) {
      const m = f.match(/^(p\d+)_/i);
      if (!m) continue;
      const id = m[1].toLowerCase();
      (clipsOnDisk[id] ||= []).push(f);
    }
  }

  return {
    dir: resolve(dir),
    folderName: basename(dir),
    project,
    built,
    rawBuilt,
    clipsOnDisk,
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
  const list: ProjectSummary[] = [];
  for (const dir of dirs) {
    try {
      const rawText = readFileSync(projectJsonPath(dir), 'utf8');
      const rawObj = JSON.parse(rawText);
      const { project } = parseProject(rawText);
      const playable = project.items.filter((it) => isPlayableKind(it.kind));
      const readyCount = playable.filter((it) => it.diskFile && existsSync(join(dir, it.diskFile))).length;
      const updatedAt = String(rawObj.savedAt || statSync(projectJsonPath(dir)).mtime.toISOString());
      list.push({
        dir,
        folderName: basename(dir),
        title: project.title,
        eventDate: project.eventDate || '',
        eventTime: project.eventTime || '',
        venue: project.venue || '',
        itemCount: project.items.length,
        readyCount,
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
      };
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
  const plan = computeContiguousSerialPlan(project.items, true).get(itemId);
  const targetName = plan ? plan.fileName : `${itemId}.${ext}`;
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
  // Copy uploaded source media if present
  if (cloned.uploadedMediaFile) {
    const srcUp = join(sourceDir, DATA_DIR, 'uploads', cloned.uploadedMediaFile);
    if (existsSync(srcUp)) {
      const dstUp = `${newId}_${basename(cloned.uploadedMediaFile)}`;
      copyFileSync(srcUp, join(targetDir, DATA_DIR, 'uploads', dstUp));
      cloned.uploadedMediaFile = dstUp;
    }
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

  targetProject.items.push(cloned);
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

export function exportToUsbDisk(
  dir: string,
  project: ProgramProject,
  opts: UsbExportOpts,
  durations: ReadonlyMap<string, number>,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): { exportedFiles: number; destDir: string } {
  const destDir = opts.subfolderName
    ? join(opts.targetDir, safeFileStem(opts.subfolderName, 'Music_Program', 56).replace(/_/g, ' '))
    : opts.targetDir;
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
    for (const assetSub of ['card_images', 'notes_images'] as const) {
      const srcAssetDir = join(dir, DATA_DIR, assetSub);
      if (!existsSync(srcAssetDir)) continue;
      const dstAssetDir = join(destData, assetSub);
      mkdirSync(dstAssetDir, { recursive: true });
      for (const f of readdirSync(srcAssetDir)) {
        const s = join(srcAssetDir, f);
        try {
          if (statSync(s).isFile()) copyFileSync(s, join(dstAssetDir, f));
        } catch { /* skip unreadable asset */ }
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

  // Copy card_images & notes_images so Display Cards & Program Notes photos stay crisp offline
  for (const assetSub of ['card_images', 'notes_images'] as const) {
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
