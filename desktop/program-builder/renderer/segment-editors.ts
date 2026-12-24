// Focused UI Editors, 5-Group Segment Picker Menus, and Bold INPUT -> OUTPUT Banners
// for all 31 independent Input -> Output segment types in Program Builder Desktop.
import {
  defaultCountdownConfig,
  defaultCurtainCard,
  defaultVisualEnhance,
  isPlayableKind,
  type ConcertVisualTheme,
  type CurtainAudioMode,
  type ProgramItem,
  type SceneryPresetId,
  type VisualizerStyleId,
} from '../../../src/lib/program';
import {
  CONCERT_VISUAL_THEMES,
  getSegmentTypeId,
  getSegmentTypeMeta,
  SCENERY_PRESETS,
  SEGMENT_TYPE_CATALOG,
  VISUALIZER_STYLES,
  wouldCreateSegmentCycle,
  type SegmentBuildEval,
  type SegmentGroupId,
  type SegmentTypeId,
} from '../../../src/lib/program-desktop';
import { fmtMinSec } from '../../../src/lib/program-notes';
import { parseTime } from '../../../src/lib/ytclip';
import { el, type AppCtx } from './app-ctx';

function fmtClock(sec: number): string {
  const n = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(n / 60);
  const r = n % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/** Renders the clean, plain-English popover listing all dedicated segment types inside one of the 5 toolbar groups. */
export function renderSegmentGroupMenu(
  groupId: SegmentGroupId,
  onSelect: (typeId: SegmentTypeId) => void,
  extraAttrs: Record<string, string> = {},
): HTMLElement {
  const specs = SEGMENT_TYPE_CATALOG.filter((s) => s.group === groupId);
  const nodes: HTMLElement[] = [];
  let lastSub = '';

  for (const spec of specs) {
    if (spec.subGroup && spec.subGroup !== lastSub) {
      lastSub = spec.subGroup;
      nodes.push(el('div', { class: 'seg-menu-subhead' }, spec.subGroup));
    }
    nodes.push(
      el('button', {
        type: 'button',
        class: 'menu-item',
        role: 'menuitem',
        'data-add-seg-type': spec.id,
        'data-tip': `INPUT: ${spec.inputLabel} → OUTPUT: ${spec.outputLabel}. ${spec.description}`,
        onclick: () => onSelect(spec.id),
      },
        el('div', { class: 'row-between', style: 'width:100%;gap:8px' },
          el('strong', null, spec.name),
          el('span', { class: 'seg-menu-pill' }, spec.pill),
        ),
        el('span', null, spec.description),
      ),
    );
  }
  return el('div', { class: 'menu-pop seg-menu-pop', role: 'menu', ...extraAttrs }, ...nodes);
}

/**
 * Renders the prominent, unmistakable `INPUT: ... → OUTPUT: ...` title strip right at the top of every
 * opened segment card — plus contextual `▶ Watch Guide`, 1-click YouTube `Switch Output: MP3 ↔ MP4`,
 * and a subtle `Change Type… ▾` popover!
 */
export function renderSegmentIoBanner(
  ctx: AppCtx,
  item: ProgramItem,
  opts: {
    changeMenuOpen: boolean;
    onToggleChangeMenu: () => void;
    onChangeType: (nextType: SegmentTypeId) => void;
    onSwitchYouTubeOutput?: () => void;
  },
): HTMLElement {
  const spec = getSegmentTypeMeta(item);
  const curTypeId = getSegmentTypeId(item);
  const isYouTubeSwitchable =
    curTypeId === 'mp3:youtube'
    || curTypeId === 'mp4:youtube'
    || curTypeId === 'mp3:youtube-stitch'
    || curTypeId === 'mp4:youtube-stitch';
  const canChangeType = item.kind === 'mp3' || item.kind === 'mp4';

  const switchBtn = isYouTubeSwitchable && opts.onSwitchYouTubeOutput
    ? el('button', {
        type: 'button',
        class: 'btn sm',
        'data-switch-yt-output': item.id,
        'data-tip': item.kind === 'mp3'
          ? 'Switch this YouTube segment from Audio Only (.mp3) to Full HD Video (.mp4) while keeping all pasted links, chapters, and clip timestamps intact!'
          : 'Switch this YouTube segment from Full Video (.mp4) to Extracted Audio Only (.mp3) while keeping all pasted links, chapters, and clip timestamps intact!',
        onclick: () => opts.onSwitchYouTubeOutput?.(),
      }, item.kind === 'mp3' ? '⇄ Switch Output to MP4 Video' : '⇄ Switch Output to MP3 Audio')
    : null;

  const changeBtn = canChangeType
    ? el('button', {
        type: 'button',
        class: 'btn sm',
        'data-change-type-btn': item.id,
        'aria-expanded': String(opts.changeMenuOpen),
        'data-tip': 'Picked a different segment type by mistake? Switch this card cleanly to another Input → Output type.',
        onclick: () => opts.onToggleChangeMenu(),
      }, 'Change Type… ▾')
    : null;

  const changePop = canChangeType && opts.changeMenuOpen
    ? el('div', { class: 'menu-pop seg-menu-pop', 'data-change-type-pop': item.id, role: 'menu' },
        ...(['audio', 'video', 'audio-visual', 'stitch'] as SegmentGroupId[]).flatMap((gid) => {
          const grpTitle = gid === 'audio'
            ? 'Audio (.mp3)'
            : gid === 'video'
              ? 'Video (.mp4)'
              : gid === 'audio-visual'
                ? 'Audio → Visual Video (.mp4)'
                : 'Stitch / Combine';
          const grpSpecs = SEGMENT_TYPE_CATALOG.filter((s) => s.group === gid);
          return [
            el('div', { class: 'seg-menu-subhead' }, grpTitle),
            ...grpSpecs.map((s) =>
              el('button', {
                type: 'button',
                class: 'menu-item',
                role: 'menuitem',
                disabled: s.id === curTypeId,
                'data-change-type-opt': s.id,
                'data-tip': `Switch this segment to "${s.name}" (${s.pill}).`,
                onclick: () => opts.onChangeType(s.id),
              },
                el('div', { class: 'row-between', style: 'width:100%;gap:8px' },
                  el('strong', null, `${s.id === curTypeId ? '✓ ' : ''}${s.name}`),
                  el('span', { class: 'seg-menu-pill' }, s.pill),
                ),
              ),
            ),
          ];
        }),
      )
    : null;

  const changeWrap = canChangeType
    ? el('div', { class: 'menu-wrap', 'data-change-type-wrap': item.id }, changeBtn, changePop)
    : null;

  const guideBtn = el('button', {
    type: 'button',
    class: 'howto-link',
    'data-howto-lesson': spec.tutorialId,
    'data-tip': `Watch the short narrated video guide made specifically for "${spec.name}" (${spec.pill}).`,
    onclick: () => ctx.openQuickGuideModal(spec.tutorialId),
  }, '▶ Watch Guide');

  return el('div', { class: 'seg-io-banner', 'data-seg-io-banner': spec.id },
    el('div', { class: 'seg-io-flow' },
      el('span', { class: 'seg-io-tag' }, el('span', { class: 'lbl' }, 'INPUT'), spec.inputLabel),
      el('span', { class: 'seg-io-arrow', 'aria-hidden': 'true' }, '→'),
      el('span', { class: 'seg-io-tag' }, el('span', { class: 'lbl' }, 'OUTPUT'), spec.outputLabel),
    ),
    el('div', { class: 'row', style: 'gap:6px' }, switchBtn, changeWrap, guideBtn),
  );
}

/** Inline local audio or video preview + optional Start -> End trimmer for `Audio File from PC`, `Extract Audio from PC Video`, and `Video File from PC`. */
export function renderLocalFileTrimmer(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  mediaKind: 'audio' | 'video',
  onMutate: (reRender?: boolean) => void,
): HTMLElement | null {
  if (!item.uploadedMediaFile) return null;
  const mediaUrl = ctx.bridge.getProjectMediaUrl(dir, `_program_data/uploads/${item.uploadedMediaFile}`);
  const isAudioTarget = item.kind === 'mp3';
  const getStart = () => isAudioTarget ? (Number(item.audioPolish.trimStartSec) || 0) : (Number(item.videoPolish.trimStartSec) || 0);
  const getEnd = () => isAudioTarget ? (Number(item.audioPolish.trimEndSec) || 0) : (Number(item.videoPolish.trimEndSec) || 0);
  const setStart = (sec: number) => {
    const v = Math.max(0, Math.round(sec));
    if (isAudioTarget) { item.audioPolish.trimStartSec = v; if (v > 0) item.audioPolishEnabled = true; }
    else { item.videoPolish.trimStartSec = v; if (v > 0) item.videoPolishEnabled = true; }
  };
  const setEnd = (sec: number) => {
    const v = Math.max(0, Math.round(sec));
    if (isAudioTarget) { item.audioPolish.trimEndSec = v; if (v > 0) item.audioPolishEnabled = true; }
    else { item.videoPolish.trimEndSec = v; if (v > 0) item.videoPolishEnabled = true; }
  };

  const player = el(mediaKind === 'video' ? 'video' : 'audio', {
    src: mediaUrl,
    controls: true,
    style: mediaKind === 'video' ? 'width:100%;max-width:520px;max-height:290px;border-radius:10px;background:#000' : 'width:100%;max-width:520px',
  }) as HTMLMediaElement;

  const startIn = el('input', {
    class: 'input',
    style: 'width:104px',
    placeholder: '0:00',
    'data-local-trim-start': item.id,
    'data-tip': 'Optional start time to trim this local file (e.g. 0:15). Leave 0:00 to start from the very beginning.',
    value: getStart() > 0 ? fmtClock(getStart()) : '',
    onchange: (e: Event) => {
      const raw = (e.target as HTMLInputElement).value.trim();
      const parsed = raw ? parseTime(raw) : 0;
      setStart(parsed ?? 0);
      onMutate(false);
    },
  }) as HTMLInputElement;

  const endIn = el('input', {
    class: 'input',
    style: 'width:104px',
    placeholder: 'Full end',
    'data-local-trim-end': item.id,
    'data-tip': 'Optional end time to stop early (e.g. 2:45). Leave blank to play all the way to the end.',
    value: getEnd() > 0 ? fmtClock(getEnd()) : '',
    onchange: (e: Event) => {
      const raw = (e.target as HTMLInputElement).value.trim();
      const parsed = raw ? parseTime(raw) : 0;
      setEnd(parsed ?? 0);
      onMutate(false);
    },
  }) as HTMLInputElement;

  return el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' },
    el('div', { class: 'row-between' },
      el('strong', null, `Source Preview & Optional Trim: ${item.uploadedMediaFile}`),
      (getStart() > 0 || getEnd() > 0) && el('span', { class: 'badge ok' }, `Trim: ${fmtClock(getStart())} → ${getEnd() > 0 ? fmtClock(getEnd()) : 'End'}`),
    ),
    player,
    el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Play and pause where you want this piece to begin, then click here to mark the Trim Start.',
        onclick: () => {
          const cur = Math.round(player.currentTime || 0);
          setStart(cur);
          startIn.value = fmtClock(cur);
          ctx.toast(`Marked Trim Start at ${fmtClock(cur)}`, 'ok');
          onMutate(true);
        },
      }, 'Mark Trim Start Here'),
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Play and pause where you want this piece to finish, then click here to mark the Trim End.',
        onclick: () => {
          const cur = Math.round(player.currentTime || 0);
          setEnd(cur);
          endIn.value = fmtClock(cur);
          ctx.toast(`Marked Trim End at ${fmtClock(cur)}`, 'ok');
          onMutate(true);
        },
      }, 'Mark Trim End Here'),
      el('label', { class: 'row' }, 'Start:', startIn),
      el('label', { class: 'row' }, 'End:', endIn),
      (getStart() > 0 || getEnd() > 0) && el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Remove Start/End trim so the full original recording is used.',
        onclick: () => {
          setStart(0);
          setEnd(0);
          onMutate(true);
        },
      }, 'Clear Trim'),
    ),
  );
}

/** Background music bed selector for `Voice over Soft Music` & `My Voice over Soft Music`. */
export function renderBgMusicBedBox(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const curVol = item.bgMusicVolume ?? 0.16;
  return el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' },
    el('div', { class: 'row-between' },
      el('strong', null, 'Soft Background Music Track (Fades Gently Under Voice)'),
      item.bgMusicFile && el('span', { class: 'badge ok' }, item.bgMusicFile),
    ),
    el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'btn sm primary',
        'data-tip': 'Choose a gentle instrumental MP3 or WAV file from your computer to play softly beneath your voice (automatically fades in before speech and out after speech).',
        onclick: async () => {
          const res = await ctx.bridge.importExtraAudioForItem(dir, item.id, 'bg-music');
          if (res) {
            ctx.loaded = res.state;
            ctx.toast(`Loaded background music "${res.copiedFile}"!`, 'ok');
            ctx.render();
          }
        },
      }, item.bgMusicFile ? 'Change Background Music…' : 'Choose Background Music (.mp3 / .wav)…'),
      el('label', { class: 'row', 'data-tip': 'Choose how softly the background music plays underneath the voice.' },
        'Music loudness:',
        el('select', {
          class: 'select',
          'data-bg-music-vol': item.id,
          onchange: (e: Event) => {
            item.bgMusicVolume = Number((e.target as HTMLSelectElement).value);
            onMutate(false);
          },
        },
          el('option', { value: '0.07', selected: curVol < 0.11 }, 'Very Soft Whisper (7%)'),
          el('option', { value: '0.16', selected: curVol >= 0.11 && curVol < 0.23 }, 'Gentle Radio Bed (16% · Recommended)'),
          el('option', { value: '0.28', selected: curVol >= 0.23 }, 'Rich Background (28%)'),
        ),
      ),
      item.bgMusicFile && el('button', {
        type: 'button',
        class: 'btn sm danger',
        'data-tip': 'Remove the background music track from this segment.',
        onclick: () => {
          delete item.bgMusicFile;
          onMutate(true);
        },
      }, 'Remove Music'),
    ),
  );
}

/** Multi-file picker & reorderable queue for `Join Local Audio Files → MP3`, `Extract & Join PC Videos → MP3`, and `Join Local Video Files → MP4`. */
export function renderMultiLocalFilesEditor(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  pickKind: 'audio' | 'video',
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const files = (item.uploadedMediaFiles ||= []);
  const box = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' });

  box.append(
    el('div', { class: 'row-between' },
      el('strong', null, `${pickKind === 'video' ? 'Local Video Files' : 'Local Audio Files'} to Join in Order (${files.length})`),
      el('button', {
        type: 'button',
        class: 'btn sm primary',
        'data-tip': `Pick one or more ${pickKind === 'video' ? 'MP4 / MOV / MKV video' : 'MP3 / WAV / M4A audio'} files from your computer to append to this join list.`,
        onclick: async () => {
          const res = await ctx.bridge.importMultipleMediaForItem(dir, item.id, pickKind);
          if (res) {
            ctx.loaded = res.state;
            ctx.toast(`Added ${res.copiedFiles.length} file${res.copiedFiles.length === 1 ? '' : 's'}!`, 'ok');
            ctx.render();
          }
        },
      }, `+ Add ${pickKind === 'video' ? 'Video' : 'Audio'} Files from PC…`),
    ),
  );

  if (files.length < 2) {
    box.append(el('p', { class: 'muted', style: 'margin:0' }, `Add at least 2 ${pickKind} files above, arrange their order, and click Build Segment at the top to stitch them cleanly into one numbered ${item.kind.toUpperCase()} file.`));
  }

  files.forEach((f, idx) => {
    box.append(
      el('div', { class: 'combine-src-row' },
        el('div', { class: 'row', style: 'min-width:0;flex:1' },
          el('span', { class: 'badge' }, String(idx + 1)),
          el('strong', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, f),
        ),
        el('div', { class: 'row', style: 'gap:4px' },
          el('button', {
            type: 'button', class: 'btn sm', disabled: idx === 0,
            'data-tip': 'Move this file earlier in the joined output.',
            onclick: () => { const [m] = files.splice(idx, 1); files.splice(idx - 1, 0, m); onMutate(true); },
          }, '↑'),
          el('button', {
            type: 'button', class: 'btn sm', disabled: idx === files.length - 1,
            'data-tip': 'Move this file later in the joined output.',
            onclick: () => { const [m] = files.splice(idx, 1); files.splice(idx + 1, 0, m); onMutate(true); },
          }, '↓'),
          el('button', {
            type: 'button', class: 'btn sm danger',
            'data-tip': 'Remove this file from the join list.',
            onclick: () => { files.splice(idx, 1); onMutate(true); },
          }, 'Remove'),
        ),
      ),
    );
  });

  if (item.kind === 'mp3') {
    box.append(renderAudioJoinSelect(item, onMutate));
  }
  return box;
}

/** Shared Audio Clip Join transition selector (Clean join / Smooth crossfade / Quiet gap). */
export function renderAudioJoinSelect(item: ProgramItem, onMutate: (reRender?: boolean) => void): HTMLElement {
  const cf = Number(item.audioPolish.crossfadeSeconds) || 0;
  const gp = Number(item.audioPolish.gapSeconds) || 0;
  const curVal = cf >= 1.5 ? 'cf2' : cf > 0 ? 'cf1' : gp >= 1.5 ? 'gap2' : gp > 0 ? 'gap1' : 'clean';
  return el('label', { class: 'row', 'data-tip': 'Choose how multiple audio clips or files transition into one another when stitched together.' },
    'Audio clip join:',
    el('select', {
      class: 'select',
      'data-audio-clip-join': item.id,
      onchange: (e: Event) => {
        const v = (e.target as HTMLSelectElement).value;
        item.audioPolish.crossfadeSeconds = v === 'cf2' ? 2 : v === 'cf1' ? 1 : 0;
        item.audioPolish.gapSeconds = v === 'gap2' ? 2 : v === 'gap1' ? 1 : 0;
        item.audioPolishEnabled = true;
        onMutate(false);
      },
    },
      el('option', { value: 'clean', selected: curVal === 'clean' }, 'Clean join (no gap)'),
      el('option', { value: 'cf1', selected: curVal === 'cf1' }, 'Smooth 1s crossfade'),
      el('option', { value: 'cf2', selected: curVal === 'cf2' }, 'Smooth 2s crossfade'),
      el('option', { value: 'gap1', selected: curVal === 'gap1' }, '1s quiet gap between clips'),
      el('option', { value: 'gap2', selected: curVal === 'gap2' }, '2s quiet gap between clips'),
    ),
  );
}

/** Editor for `Photo Tribute Video` (`mp4 · photos`). */
export function renderPhotoTributeEditor(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const slides = (item.photoSlides ||= []);
  const ve = (item.visualEnhance ||= defaultVisualEnhance());
  const box = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:12px' });

  box.append(
    el('div', { class: 'row-between' },
      el('strong', null, `Photo Tribute Slides (${slides.length} photo${slides.length === 1 ? '' : 's'})`),
      el('div', { class: 'row' },
        el('button', {
          type: 'button',
          class: 'btn sm primary',
          'data-tip': 'Pick one or more photos from your computer to include in this crossfading 1080p tribute video.',
          onclick: async () => {
            const added = await ctx.bridge.pickAndStoreImages(dir, 'card_images');
            if (added.length) {
              for (const img of added) {
                slides.push({ id: `ps_${Date.now().toString(36)}_${slides.length}`, imageFile: img.relFile });
              }
              ctx.toast(`Added ${added.length} photo${added.length === 1 ? '' : 's'}!`, 'ok');
              onMutate(true);
            }
          },
        }, '+ Add Photos from PC…'),
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-tip': 'Search Wikipedia & Wikimedia Commons for composer or musician portraits to add straight into this Photo Tribute.',
          onclick: () => {
            ctx.openWikiModal({
              bucket: 'card_images',
              onInsert: ({ title, relFile }) => {
                if (relFile) {
                  slides.push({ id: `ps_${Date.now().toString(36)}_${slides.length}`, imageFile: relFile, caption: title });
                  ctx.toast(`Added portrait "${title}"!`, 'ok');
                  onMutate(true);
                }
              },
            });
          },
        }, 'Wikipedia Portrait…'),
      ),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row', 'data-tip': 'Choose the warm concert backdrop color behind your framed photos.' },
        'Frame theme:',
        el('select', {
          class: 'select',
          onchange: (e: Event) => { ve.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
        },
          ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: ve.theme === t.id }, t.name)),
        ),
      ),
      el('label', { class: 'row', 'data-tip': 'Choose whether photos space evenly across your background music or each show for a fixed number of seconds.' },
        'Timing:',
        el('select', {
          class: 'select',
          onchange: (e: Event) => { item.photoTimingMode = (e.target as HTMLSelectElement).value as 'fit-audio' | 'fixed'; onMutate(true); },
        },
          el('option', { value: 'fit-audio', selected: (item.photoTimingMode || 'fit-audio') === 'fit-audio' }, 'Fit photos evenly to audio length'),
          el('option', { value: 'fixed', selected: item.photoTimingMode === 'fixed' }, 'Fixed seconds per photo'),
        ),
      ),
      el('label', { class: 'row', 'data-tip': 'Default seconds each photo stays on screen (used when silent or in Fixed mode).' },
        'Sec / photo:',
        el('input', {
          class: 'input', type: 'number', min: 2, max: 60, style: 'width:76px',
          value: item.photoSlideDefaultSec || 5,
          oninput: (e: Event) => { item.photoSlideDefaultSec = Math.max(2, Math.min(60, Number((e.target as HTMLInputElement).value) || 5)); onMutate(false); },
        }),
      ),
    ),
    el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Optionally add a background MP3/WAV music or voice track to play during this Photo Tribute video.',
        onclick: async () => {
          const res = await ctx.bridge.importExtraAudioForItem(dir, item.id, 'photo-audio');
          if (res) { ctx.loaded = res.state; ctx.toast(`Added background audio "${res.copiedFile}"!`, 'ok'); ctx.render(); }
        },
      }, item.photoAudioFile ? 'Change Background Audio…' : '+ Add Optional Background Music (.mp3 / .wav)…'),
      item.photoAudioFile && el('span', { class: 'badge ok' }, item.photoAudioFile),
      item.photoAudioFile && el('button', {
        type: 'button', class: 'btn sm danger', 'data-tip': 'Remove the background audio track (creates a silent visual tribute).',
        onclick: () => { delete item.photoAudioFile; onMutate(true); },
      }, 'Remove Audio'),
    ),
  );

  if (slides.length) {
    const grid = el('div', { class: 'photo-slide-grid' });
    slides.forEach((sl, sIdx) => {
      const url = ctx.bridge.getProjectMediaUrl(dir, `_program_data/card_images/${sl.imageFile}`);
      grid.append(
        el('div', { class: 'photo-slide-tile' },
          el('img', { src: url, alt: sl.caption || `Photo ${sIdx + 1}` }),
          el('input', {
            class: 'input',
            placeholder: `Optional caption for photo ${sIdx + 1}`,
            'data-tip': 'Optional title shown below this photo in the tribute video.',
            value: sl.caption || '',
            oninput: (e: Event) => { sl.caption = (e.target as HTMLInputElement).value; onMutate(false); },
          }),
          el('div', { class: 'row-between' },
            el('div', { class: 'row', style: 'gap:4px' },
              el('button', {
                type: 'button', class: 'btn sm', disabled: sIdx === 0, 'data-tip': 'Move photo earlier.',
                onclick: () => { const [m] = slides.splice(sIdx, 1); slides.splice(sIdx - 1, 0, m); onMutate(true); },
              }, '←'),
              el('button', {
                type: 'button', class: 'btn sm', disabled: sIdx === slides.length - 1, 'data-tip': 'Move photo later.',
                onclick: () => { const [m] = slides.splice(sIdx, 1); slides.splice(sIdx + 1, 0, m); onMutate(true); },
              }, '→'),
            ),
            el('button', {
              type: 'button', class: 'btn sm danger', 'data-tip': 'Remove this photo from the Photo Tribute.',
              onclick: () => { slides.splice(sIdx, 1); onMutate(true); },
            }, 'Remove'),
          ),
        ),
      );
    });
    box.append(grid);
  } else {
    box.append(el('p', { class: 'muted', style: 'margin:0' }, 'Click "+ Add Photos from PC…" or "Wikipedia Portrait…" above to start your crossfading 1080p Photo Tribute video.'));
  }

  return box;
}

/** Editor for `Title / Curtain Card Video` (`mp4 · title-card`). */
export function renderTitleCurtainEditor(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const cfg = (item.curtainCard ||= defaultCurtainCard(item.title, 'Welcome — Please relax and enjoy the music'));
  return el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' },
    el('div', { class: 'row' },
      el('label', { class: 'col', style: 'flex:2;min-width:220px;gap:4px' },
        el('strong', null, 'Main Curtain Headline:'),
        el('input', {
          class: 'input',
          placeholder: 'e.g. Evening with Beethoven · Part Two · Thank You for Coming!',
          'data-curtain-headline': item.id,
          'data-tip': 'Large centered headline shown on the 1080p curtain video.',
          value: cfg.headline,
          oninput: (e: Event) => { cfg.headline = (e.target as HTMLInputElement).value; onMutate(false); },
        }),
      ),
      el('label', { class: 'col', style: 'flex:2;min-width:220px;gap:4px' },
        el('strong', null, 'Subtitle (Optional):'),
        el('input', {
          class: 'input',
          placeholder: 'e.g. Community Music Appreciation Evening',
          'data-tip': 'Calm supporting sentence displayed beneath the main headline.',
          value: cfg.subtitle,
          oninput: (e: Event) => { cfg.subtitle = (e.target as HTMLInputElement).value; onMutate(false); },
        }),
      ),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row', 'data-tip': 'Choose the concert-hall visual palette for this curtain card.' },
        'Theme:',
        el('select', {
          class: 'select',
          onchange: (e: Event) => { cfg.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
        },
          ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: cfg.theme === t.id }, t.name)),
        ),
      ),
      el('label', { class: 'row', 'data-tip': 'How many seconds this curtain card stays on screen (between 2 and 30 seconds).' },
        'Duration:',
        el('input', {
          class: 'input', type: 'number', min: 2, max: 30, style: 'width:82px', value: cfg.durationSec,
          oninput: (e: Event) => { cfg.durationSec = Math.max(2, Math.min(30, Number((e.target as HTMLInputElement).value) || 7)); onMutate(false); },
        }),
        'sec',
      ),
      el('label', { class: 'row', 'data-tip': 'Choose a soft built-in concert chime, calm silence, or your own uploaded chime/music file.' },
        'Sound:',
        el('select', {
          class: 'select',
          onchange: (e: Event) => { cfg.audioMode = (e.target as HTMLSelectElement).value as CurtainAudioMode; onMutate(true); },
        },
          el('option', { value: 'chime', selected: cfg.audioMode === 'chime' }, 'Gentle Concert Chime (Built-in)'),
          el('option', { value: 'silence', selected: cfg.audioMode === 'silence' }, 'Calm Silence'),
          el('option', { value: 'upload', selected: cfg.audioMode === 'upload' }, 'Custom Chime / Audio File'),
        ),
      ),
    ),
    el('div', { class: 'row' },
      el('button', {
        type: 'button', class: 'btn sm',
        'data-tip': 'Optionally add a portrait or venue photo centered above the curtain headline.',
        onclick: async () => {
          const picked = await ctx.bridge.pickAndStoreImage(dir, 'card_images');
          if (picked) { cfg.imageFile = picked.relFile; onMutate(true); }
        },
      }, cfg.imageFile ? 'Change Curtain Photo…' : '+ Optional Photo…'),
      cfg.imageFile && el('span', { class: 'badge ok' }, cfg.imageFile),
      cfg.imageFile && el('button', {
        type: 'button', class: 'btn sm danger', 'data-tip': 'Remove the photo from this curtain card.',
        onclick: () => { delete cfg.imageFile; onMutate(true); },
      }, 'Remove Photo'),
      cfg.audioMode === 'upload' && el('button', {
        type: 'button', class: 'btn sm primary',
        'data-tip': 'Choose a custom short audio or chime MP3/WAV file for this curtain video.',
        onclick: async () => {
          const res = await ctx.bridge.importExtraAudioForItem(dir, item.id, 'curtain-audio');
          if (res) { ctx.loaded = res.state; ctx.render(); }
        },
      }, cfg.audioFile ? `Chime: ${cfg.audioFile}` : 'Choose Chime Audio…'),
    ),
  );
}

/** Editor for `Intermission Countdown Video` (`mp4 · countdown`). */
export function renderCountdownEditor(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const cfg = (item.countdownConfig ||= defaultCountdownConfig());
  return el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' },
    el('div', { class: 'row' },
      el('label', { class: 'col', style: 'flex:2;min-width:220px;gap:4px' },
        el('strong', null, 'Countdown Screen Title:'),
        el('input', {
          class: 'input',
          placeholder: 'e.g. Tea & Conversation Intermission',
          'data-countdown-headline': item.id,
          'data-tip': 'Headline shown above the big warm-gold ticking countdown clock.',
          value: cfg.headline,
          oninput: (e: Event) => { cfg.headline = (e.target as HTMLInputElement).value; onMutate(false); },
        }),
      ),
      el('label', { class: 'col', style: 'flex:2;min-width:220px;gap:4px' },
        el('strong', null, 'Bottom Message:'),
        el('input', {
          class: 'input',
          placeholder: 'e.g. Part Two begins shortly — please take your seats',
          'data-tip': 'Calm note displayed beneath the ticking clock.',
          value: cfg.subtitle,
          oninput: (e: Event) => { cfg.subtitle = (e.target as HTMLInputElement).value; onMutate(false); },
        }),
      ),
    ),
    el('div', { class: 'row' },
      el('strong', null, 'Length:'),
      ...([60, 180, 300, 600, 900] as const).map((sec) =>
        el('button', {
          type: 'button',
          class: `btn sm ${cfg.durationSec === sec ? 'primary' : ''}`,
          'data-tip': `Set this countdown timer video to ${sec / 60} minute${sec === 60 ? '' : 's'}.`,
          onclick: () => { cfg.durationSec = sec; onMutate(true); },
        }, `${sec / 60} min`),
      ),
      el('label', { class: 'row', 'data-tip': 'Or enter any exact countdown duration in seconds (3–3600s).' },
        'Custom:',
        el('input', {
          class: 'input', type: 'number', min: 3, max: 3600, style: 'width:90px',
          'data-countdown-sec': item.id,
          value: cfg.durationSec,
          oninput: (e: Event) => { cfg.durationSec = Math.max(3, Math.min(3600, Number((e.target as HTMLInputElement).value) || 60)); onMutate(false); },
        }),
        'sec',
      ),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row', 'data-tip': 'Choose the backdrop theme for the countdown screen.' },
        'Theme:',
        el('select', {
          class: 'select',
          onchange: (e: Event) => { cfg.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
        },
          ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: cfg.theme === t.id }, t.name)),
        ),
      ),
      el('label', { class: 'row', 'data-tip': 'Sound a gentle warm concert chime right as the countdown reaches 00:00.' },
        el('input', {
          type: 'checkbox', checked: cfg.endChime !== false,
          onchange: (e: Event) => { cfg.endChime = (e.target as HTMLInputElement).checked; onMutate(false); },
        }),
        'Play gentle chime at end',
      ),
      el('button', {
        type: 'button', class: 'btn sm',
        'data-tip': 'Optionally loop a gentle instrumental audio file softly during the countdown.',
        onclick: async () => {
          const res = await ctx.bridge.importExtraAudioForItem(dir, item.id, 'countdown-music');
          if (res) { ctx.loaded = res.state; ctx.toast(`Added countdown music "${res.copiedFile}"!`, 'ok'); ctx.render(); }
        },
      }, cfg.musicFile ? 'Change Soft Music…' : '+ Optional Looping Music…'),
      cfg.musicFile && el('span', { class: 'badge ok' }, cfg.musicFile),
      cfg.musicFile && el('button', {
        type: 'button', class: 'btn sm danger', 'data-tip': 'Remove looping music from this countdown.',
        onclick: () => { delete cfg.musicFile; onMutate(true); },
      }, 'Remove'),
    ),
  );
}

/** Focused editors for the Audio -> Visual enhancement controls (`audio-scenery`, `audio-visualizer`, `audio-lyrics`, `audio-portrait`, `tts-portrait`, `yt-visual`). */
export function renderVisualEnhanceControls(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const ve = (item.visualEnhance ||= defaultVisualEnhance());
  const src = item.mp4Source;
  const needsLocalAudio = src === 'audio-scenery' || src === 'audio-visualizer' || src === 'audio-lyrics' || src === 'audio-portrait';
  const box = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' });

  if (needsLocalAudio) {
    box.append(
      el('div', { class: 'row' },
        el('button', {
          type: 'button',
          class: 'btn primary',
          'data-tip': 'Choose the MP3, WAV, or M4A audio track you want to turn into an enhanced 1080p visual MP4 video.',
          onclick: async () => {
            const res = await ctx.bridge.importUploadedMediaForItem(dir, item.id, 'mp3');
            if (res) {
              ctx.loaded = res.state;
              ctx.toast(`Selected audio "${res.copiedFile}"!`, 'ok');
              ctx.render();
            }
          },
        }, item.uploadedMediaFile ? 'Change Audio Track…' : 'Choose Audio File (.mp3 / .wav)…'),
        item.uploadedMediaFile && el('span', { class: 'badge ok' }, `Audio: ${item.uploadedMediaFile}`),
      ),
    );
  }

  if (src === 'yt-visual') {
    box.append(
      el('div', { class: 'row' },
        el('strong', null, 'Visual style behind YouTube audio:'),
        ...([
          ['scenery', 'Built-in Concert Scenery'],
          ['visualizer', 'Live Music Visualizer'],
          ['portrait', 'Composer Portrait / Photo'],
        ] as const).map(([vk, lbl]) =>
          el('button', {
            type: 'button',
            class: `btn sm ${ve.ytVisualKind === vk ? 'primary' : ''}`,
            'data-tip': `Render ${lbl} as the crisp 1080p visual behind your extracted YouTube audio.`,
            onclick: () => { ve.ytVisualKind = vk; onMutate(true); },
          }, lbl),
        ),
      ),
    );
  }

  const showScenery = src === 'audio-scenery' || (src === 'yt-visual' && ve.ytVisualKind === 'scenery');
  const showVis = src === 'audio-visualizer' || (src === 'yt-visual' && ve.ytVisualKind === 'visualizer');
  const showPortrait = src === 'audio-portrait' || src === 'tts-portrait' || (src === 'yt-visual' && ve.ytVisualKind === 'portrait');
  const showLyrics = src === 'audio-lyrics';

  if (showScenery) {
    box.append(
      el('div', { class: 'row' },
        el('label', { class: 'row', 'data-tip': 'Choose one of 6 serene, offline 1080p concert-hall & nature scenes.' },
          'Backdrop Scenery:',
          el('select', {
            class: 'select',
            'data-scenery-preset': item.id,
            onchange: (e: Event) => { ve.sceneryPreset = (e.target as HTMLSelectElement).value as SceneryPresetId; onMutate(false); },
          },
            ...SCENERY_PRESETS.map((p) => el('option', { value: p.id, selected: ve.sceneryPreset === p.id }, `${p.name} — ${p.desc}`)),
          ),
        ),
      ),
      el('div', { class: 'row' },
        el('label', { class: 'row', 'data-tip': 'Show the piece title & composer elegantly over the lower left of the scenery.' },
          el('input', {
            type: 'checkbox', checked: ve.showTitleOverlay !== false,
            onchange: (e: Event) => { ve.showTitleOverlay = (e.target as HTMLInputElement).checked; onMutate(false); },
          }),
          'Show piece title & composer overlay',
        ),
        el('label', { class: 'row', 'data-tip': 'Add a subtle, peaceful slow zoom drift across the scenery (best for shorter pieces).' },
          el('input', {
            type: 'checkbox', checked: ve.gentleMotion !== false,
            onchange: (e: Event) => { ve.gentleMotion = (e.target as HTMLInputElement).checked; onMutate(false); },
          }),
          'Gentle slow Ken Burns drift',
        ),
      ),
    );
  }

  if (showVis) {
    box.append(
      el('div', { class: 'row' },
        el('label', { class: 'row', 'data-tip': 'Choose how the live animated music visualizer reacts to your audio.' },
          'Visualizer Style:',
          el('select', {
            class: 'select',
            'data-visualizer-style': item.id,
            onchange: (e: Event) => { ve.visualizerStyle = (e.target as HTMLSelectElement).value as VisualizerStyleId; onMutate(false); },
          },
            ...VISUALIZER_STYLES.map((v) => el('option', { value: v.id, selected: ve.visualizerStyle === v.id }, `${v.name}`)),
          ),
        ),
        el('label', { class: 'row', 'data-tip': 'Choose the concert backdrop color around the live sound wave.' },
          'Theme:',
          el('select', {
            class: 'select',
            onchange: (e: Event) => { ve.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
          },
            ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: ve.theme === t.id }, t.name)),
          ),
        ),
      ),
    );
  }

  if (showPortrait) {
    const imgUrl = ve.portraitImageFile ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/card_images/${ve.portraitImageFile}`) : '';
    box.append(
      el('div', { class: 'row' },
        el('button', {
          type: 'button', class: 'btn sm primary',
          'data-tip': 'Choose a composer portrait, musician photo, or album cover from your computer.',
          onclick: async () => {
            const picked = await ctx.bridge.pickAndStoreImage(dir, 'card_images');
            if (picked) { ve.portraitImageFile = picked.relFile; onMutate(true); }
          },
        }, ve.portraitImageFile ? 'Change Portrait Photo…' : 'Choose Portrait / Cover Photo…'),
        el('button', {
          type: 'button', class: 'btn sm',
          'data-tip': 'Search Wikipedia & Wikimedia Commons to grab a high-resolution composer portrait automatically.',
          onclick: () => {
            ctx.openWikiModal({
              bucket: 'card_images',
              onInsert: ({ title, relFile }) => {
                if (relFile) { ve.portraitImageFile = relFile; if (!ve.portraitCaption) ve.portraitCaption = title; onMutate(true); }
              },
            });
          },
        }, 'Wikipedia Portrait…'),
        el('label', { class: 'row', 'data-tip': 'Choose the framed backdrop theme around the portrait.' },
          'Theme:',
          el('select', {
            class: 'select',
            onchange: (e: Event) => { ve.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
          },
            ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: ve.theme === t.id }, t.name)),
          ),
        ),
        ve.portraitImageFile && el('button', {
          type: 'button', class: 'btn sm danger', 'data-tip': 'Remove the selected portrait photo.',
          onclick: () => { delete ve.portraitImageFile; onMutate(true); },
        }, 'Remove Photo'),
      ),
    );
    if (ve.portraitImageFile) {
      box.append(
        el('div', { class: 'row' },
          el('img', { src: imgUrl, alt: ve.portraitCaption || '', style: 'width:110px;height:74px;object-fit:cover;border-radius:8px;border:1.5px solid var(--border)' }),
          el('input', {
            class: 'input', style: 'flex:1', placeholder: 'Optional caption beneath portrait (e.g. Ludwig van Beethoven, 1820)',
            'data-tip': 'Optional caption displayed neatly beneath the portrait.',
            value: ve.portraitCaption || '',
            oninput: (e: Event) => { ve.portraitCaption = (e.target as HTMLInputElement).value; onMutate(false); },
          }),
        ),
      );
    }
  }

  if (showLyrics) {
    box.append(
      el('div', { class: 'row' },
        el('label', { class: 'row', 'data-tip': 'Show the entire lyrics/guide on one crisp formatted page, OR smoothly auto-scroll top-to-bottom in sync with the audio!' },
          'Display Mode:',
          el('select', {
            class: 'select',
            'data-lyrics-mode': item.id,
            onchange: (e: Event) => { ve.lyricsMode = (e.target as HTMLSelectElement).value as 'page' | 'scroll'; onMutate(false); },
          },
            el('option', { value: 'scroll', selected: ve.lyricsMode === 'scroll' }, 'Gentle Auto-Scroll synced to audio length'),
            el('option', { value: 'page', selected: ve.lyricsMode === 'page' }, 'Calm Formatted Single Page'),
          ),
        ),
        el('label', { class: 'row', 'data-tip': 'Choose the color theme for the lyrics / listening guide screen.' },
          'Theme:',
          el('select', {
            class: 'select',
            onchange: (e: Event) => { ve.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
          },
            ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: ve.theme === t.id }, t.name)),
          ),
        ),
      ),
      el('textarea', {
        class: 'textarea',
        style: 'min-height:150px',
        'data-lyrics-text': item.id,
        placeholder: 'Paste song lyrics, English translation, poem, or listening guide notes here…',
        'data-tip': 'Type or paste the lyrics, poem, translation, or listening notes to display on screen while the music plays.',
        value: ve.lyricsText || '',
        oninput: (e: Event) => { ve.lyricsText = (e.target as HTMLTextAreaElement).value; onMutate(false); },
      }),
    );
  }

  return box;
}

/** Editor for `Swap Video's Sound Track` (`mp4 · video-swap-audio`). */
export function renderVideoSwapAudioEditor(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  return el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' },
    el('div', { class: 'row' },
      el('button', {
        type: 'button', class: 'btn primary',
        'data-tip': 'Step 1: Choose the video file whose picture you want to keep.',
        onclick: async () => {
          const res = await ctx.bridge.importUploadedMediaForItem(dir, item.id, 'mp4');
          if (res) { ctx.loaded = res.state; ctx.toast(`Selected video "${res.copiedFile}"!`, 'ok'); ctx.render(); }
        },
      }, item.uploadedMediaFile ? 'Change Video (Picture)…' : '1. Choose Video File (Picture)…'),
      item.uploadedMediaFile && el('span', { class: 'badge ok' }, item.uploadedMediaFile),
    ),
    el('div', { class: 'row' },
      el('button', {
        type: 'button', class: 'btn primary',
        'data-tip': 'Step 2: Choose the clean MP3 or WAV audio recording to replace the video’s original soundtrack.',
        onclick: async () => {
          const res = await ctx.bridge.importExtraAudioForItem(dir, item.id, 'swap-audio');
          if (res) { ctx.loaded = res.state; ctx.toast(`Selected clean audio "${res.copiedFile}"!`, 'ok'); ctx.render(); }
        },
      }, item.bgMusicFile ? 'Change Clean Audio (Sound)…' : '2. Choose Better Audio Track (Sound)…'),
      item.bgMusicFile && el('span', { class: 'badge ok' }, item.bgMusicFile),
      item.bgMusicFile && el('button', {
        type: 'button', class: 'btn sm danger', 'data-tip': 'Remove the replacement audio selection.',
        onclick: () => { delete item.bgMusicFile; onMutate(true); },
      }, 'Remove'),
    ),
  );
}

/** Editor for `Combine Existing Segments → MP3 / MP4` (true live multi-level topological Makefile DAG!). */
export function renderCombineSegmentsEditor(
  ctx: AppCtx,
  item: ProgramItem,
  getDagEval: (it: ProgramItem) => SegmentBuildEval,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const project = ctx.loaded!.project;
  const srcIds = (item.sourceSegmentIds ||= []);
  const byId = new Map(project.items.map((x) => [x.id, x]));
  const box = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px', 'data-combine-editor': item.id });

  const hideSources = item.combineHideSources !== false;
  box.append(
    el('label', {
      class: 'row',
      style: 'cursor:pointer;font-weight:700',
      'data-tip': 'Recommended: keeps referenced source segments editable in Program Order (marked with a SOURCE badge) while excluding them from numbered 01_/02_ playback & USB so guests only hear this combined segment once!',
    },
      el('input', {
        type: 'checkbox',
        checked: hideSources,
        'data-combine-hide-sources': item.id,
        onchange: (e: Event) => {
          item.combineHideSources = (e.target as HTMLInputElement).checked;
          onMutate(true);
        },
      }),
      'Use source segments as building blocks only (play ONLY this combined file)',
    ),
    el('p', { class: 'muted', style: 'margin:0;font-size:0.9em' },
      item.kind === 'mp3'
        ? 'Live Makefile DAG: pick any Audio, Video (audio extracted automatically!), or Quiet Pause segments below. Editing any source segment automatically marks this combined MP3 Needs Rebuild and rebuilds dependencies first!'
        : 'Live Makefile DAG: pick any Video, Visual, Audio (automatically paired with a classy Aged Oak title slate!), or Quiet Pause segments below. Editing any source segment automatically marks this combined MP4 Needs Rebuild!',
    ),
  );

  // Ordered chosen source list
  if (srcIds.length) {
    box.append(el('strong', null, `Included Segments in Order (${srcIds.length}):`));
    srcIds.forEach((sid, idx) => {
      const src = byId.get(sid);
      const ev = src ? getDagEval(src) : null;
      const spec = src ? getSegmentTypeMeta(src) : null;
      const built = ctx.loaded?.built[sid];
      box.append(
        el('div', { class: 'combine-src-row', 'data-combine-selected': sid },
          el('div', { class: 'row', style: 'flex:1;min-width:0' },
            el('span', { class: 'badge' }, String(idx + 1)),
            el('strong', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, src ? src.title : `(Removed segment ${sid})`),
            spec && el('span', { class: 'seg-menu-pill' }, spec.shortLabel),
            ev && el('span', { class: `badge ${ev.status === 'ready' ? 'ok' : 'warn'}` }, ev.status === 'ready' ? `Ready ✓${built?.durationSec ? ` · ${fmtMinSec(built.durationSec)}` : ''}` : 'Needs Build'),
          ),
          el('div', { class: 'row', style: 'gap:4px' },
            el('button', {
              type: 'button', class: 'btn sm', disabled: idx === 0,
              'data-tip': 'Play this source segment earlier in the combined output.',
              onclick: () => { const [m] = srcIds.splice(idx, 1); srcIds.splice(idx - 1, 0, m); onMutate(true); },
            }, '↑'),
            el('button', {
              type: 'button', class: 'btn sm', disabled: idx === srcIds.length - 1,
              'data-tip': 'Play this source segment later in the combined output.',
              onclick: () => { const [m] = srcIds.splice(idx, 1); srcIds.splice(idx + 1, 0, m); onMutate(true); },
            }, '↓'),
            el('button', {
              type: 'button', class: 'btn sm danger',
              'data-tip': 'Remove this source segment from the combined output (does not delete the segment itself).',
              onclick: () => { srcIds.splice(idx, 1); onMutate(true); },
            }, 'Remove'),
          ),
        ),
      );
    });
  } else {
    box.append(el('div', { class: 'whisper-banner' }, 'Choose at least 2 segments from the list below to combine together.'));
  }

  // Available non-cyclic playable segments in this concert
  const candidates = project.items.filter(
    (cand) => isPlayableKind(cand.kind) && !srcIds.includes(cand.id) && !wouldCreateSegmentCycle(project.items, item.id, cand.id),
  );
  if (candidates.length) {
    const sel = el('select', {
      class: 'select',
      style: 'flex:1;min-width:220px',
      'data-combine-add-select': item.id,
      'data-tip': 'Choose another playable segment from this concert to append to this combined file (cyclic references are automatically excluded).',
    },
      el('option', { value: '' }, 'Pick a segment from this concert to add…'),
      ...candidates.map((c) => {
        const sp = getSegmentTypeMeta(c);
        return el('option', { value: c.id }, `${c.title} (${sp.shortLabel})`);
      }),
    ) as HTMLSelectElement;

    box.append(
      el('div', { class: 'row' },
        sel,
        el('button', {
          type: 'button',
          class: 'btn sm primary',
          'data-combine-add-btn': item.id,
          'data-tip': 'Append the chosen segment to this combined output.',
          onclick: () => {
            if (!sel.value) return;
            srcIds.push(sel.value);
            onMutate(true);
          },
        }, '+ Add Segment'),
      ),
    );
  }

  if (item.kind === 'mp3') {
    box.append(renderAudioJoinSelect(item, onMutate));
  }
  return box;
}
