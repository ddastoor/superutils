// Music Tag Editor (potentials #19 — Media, PC + mobile).
// Losslessly edit title, artist, album artist, album, year, track/disc numbers, genre, composer, comment,
// lyrics and embedded cover art across MP3, FLAC, M4A/MP4, OGG Vorbis, Opus, WAV, AIFF and more via TagLib WASM.
import type { TagLib } from 'taglib-wasm';
import {
  h, card, row, stack, grid2, note, button, field, input, textarea, toggle,
  filePicker, downloadBlob, shareOrDownload, toast, fmtBytes, baseName, errMsg,
  type Mount,
} from '../ui';
import { imagePicker } from '../lib/imgtools';
import {
  SUPPORTED_AUDIO_ACCEPT, COMMON_GENRES,
  readAudioTags, writeAudioTags, sniffCoverImage, applyBatchAlbum,
  suggestTaggedFilename, formatDuration, packTaggedZip, cloneTags,
  type MusicTags, type AudioTechInfo, type CoverArt,
} from '../lib/musictag';
import './musictag.css';

interface TrackItem {
  id: number;
  file: File;
  bytes: Uint8Array;
  tech: AudioTechInfo;
  origTags: MusicTags;
  tags: MusicTags;
  dirty: boolean;
}

const COVER_MAX_PX = 1400;
const COVER_RAW_MAX_BYTES = 2 * 1024 * 1024;

function tagsEqual(a: MusicTags, b: MusicTags): boolean {
  if (
    a.title !== b.title || a.artist !== b.artist || a.albumArtist !== b.albumArtist ||
    a.album !== b.album || a.year !== b.year || a.track !== b.track || a.disc !== b.disc ||
    a.genre !== b.genre || a.composer !== b.composer || a.comment !== b.comment || a.lyrics !== b.lyrics
  ) return false;
  if (!!a.cover !== !!b.cover) return false;
  if (a.cover && b.cover) {
    if (a.cover.mime !== b.cover.mime || a.cover.bytes.length !== b.cover.bytes.length) return false;
    for (let i = 0; i < a.cover.bytes.length; i++) if (a.cover.bytes[i] !== b.cover.bytes[i]) return false;
  }
  return true;
}

async function normalizeCoverFile(file: File): Promise<CoverArt> {
  const raw = new Uint8Array(await file.arrayBuffer());
  const sniff = sniffCoverImage(raw);
  if (sniff && sniff.width > 0 && sniff.height > 0 && sniff.width <= COVER_MAX_PX && sniff.height <= COVER_MAX_PX && raw.length <= COVER_RAW_MAX_BYTES) {
    return { mime: sniff.mime, bytes: raw, width: sniff.width, height: sniff.height };
  }
  // Decode WebP/HEIC/oversized images via shared loader and encode clean JPEG ≤ 1400 px
  const { loadImg } = await import('../lib/imgio');
  const img = await loadImg(file);
  const scale = Math.min(1, COVER_MAX_PX / Math.max(img.width, img.height, 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const hPx = Math.max(1, Math.round(img.height * scale));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = hPx;
  const ctx2d = cv.getContext('2d')!;
  const srcCv = document.createElement('canvas');
  srcCv.width = img.width;
  srcCv.height = img.height;
  srcCv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  ctx2d.imageSmoothingEnabled = true;
  ctx2d.imageSmoothingQuality = 'high';
  ctx2d.drawImage(srcCv, 0, 0, w, hPx);
  const blob: Blob = await new Promise((resolve, reject) =>
    cv.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode cover image.'))), 'image/jpeg', 0.9),
  );
  const out = new Uint8Array(await blob.arrayBuffer());
  return { mime: 'image/jpeg', bytes: out, width: w, height: hPx };
}

export const mount: Mount = (root) => {
  let tlPromise: Promise<TagLib> | null = null;
  const loadTagLib = () => (tlPromise ||= import('../wasm/taglib').then((m) => m.getTagLib()));

  let nextId = 1;
  let tracks: TrackItem[] = [];
  let activeId: number | null = null;
  let renameFromTags = false;
  let batchCover: CoverArt | null = null;
  let audioUrl: string | null = null;
  let coverUrl: string | null = null;
  let batchCoverUrl: string | null = null;

  const revokeAudioUrl = () => { if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; } };
  const revokeCoverUrl = () => { if (coverUrl) { URL.revokeObjectURL(coverUrl); coverUrl = null; } };
  const revokeBatchCoverUrl = () => { if (batchCoverUrl) { URL.revokeObjectURL(batchCoverUrl); batchCoverUrl = null; } };

  const live = h('div', { class: 'mt-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  // Genre datalist (shared between track editor and batch helper)
  const genreListId = 'mt-genres-list';
  const genreDatalist = h('datalist', { id: genreListId }, ...COMMON_GENRES.map((g) => h('option', { value: g })));

  // ---- Audio file picker
  const picker = filePicker({
    accept: SUPPORTED_AUDIO_ACCEPT,
    multiple: true,
    label: 'Choose music files',
    hint: 'or drop MP3, FLAC, M4A, OGG, Opus, WAV, AIFF… (processed locally — audio frames untouched)',
    onFiles: (files) => addAudioFiles(files),
  });

  const renameToggle = toggle('Rename saved files from tags (01 - Artist - Title)', false, (v) => {
    renameFromTags = v;
  });

  const clearAllBtn = button('Clear all', () => {
    tracks = [];
    activeId = null;
    batchCover = null;
    revokeAudioUrl();
    revokeCoverUrl();
    revokeBatchCoverUrl();
    picker.classList.remove('drop-compact');
    const strong = picker.querySelector('strong');
    if (strong) strong.textContent = 'Choose music files';
    renderAll();
    announce('Cleared all tracks.');
  }, { variant: 'ghost', icon: 'Trash2', small: true });

  const saveAllZipBtn = button('Download all (.zip)', () => saveAllAsZip(), {
    variant: 'primary',
    icon: 'FileArchive',
    small: true,
  });

  const topBar = h('div', { class: 'mt-top-bar', hidden: true },
    h('div', { class: 'mt-top-summary' }),
    h('div', { class: 'mt-top-actions' }, saveAllZipBtn, clearAllBtn),
  );

  // ---- Track list card (left column top)
  const trackListEl = h('div', { class: 'mt-tracks', role: 'region', 'aria-label': 'Loaded audio tracks' });
  const trackListCard = card('Tracks', trackListEl);

  // ---- Audio player + technical info card (left column middle)
  const audioEl = h('audio', { class: 'mt-audio', controls: true, preload: 'metadata' }) as HTMLAudioElement;
  const techRow = h('div', { class: 'mt-tech-row' });
  const playerCard = card('Preview & Format', stack(techRow, audioEl));

  // ---- Cover art card (left column bottom)
  const coverPreviewWrap = h('div', { class: 'mt-cover-box' });
  const coverMeta = h('div', { class: 'muted small mt-cover-meta' });
  const coverNote = h('div', { class: 'mt-cover-note' });

  const extractCoverBtn = button('Download cover', () => {
    const tr = activeTrack();
    if (!tr?.tags.cover) return;
    const ext = tr.tags.cover.mime === 'image/png' ? 'png' : 'jpg';
    const blob = new Blob([new Uint8Array(tr.tags.cover.bytes)], { type: tr.tags.cover.mime });
    downloadBlob(blob, `${baseName(tr.file.name)}-cover.${ext}`);
    toast('Cover artwork downloaded', 'ok');
  }, { icon: 'Download', small: true });

  const removeCoverBtn = button('Remove cover', () => {
    const tr = activeTrack();
    if (!tr || !tr.tags.cover) return;
    tr.tags.cover = null;
    markDirty(tr);
    renderCover();
    renderTrackList();
    announce(`Removed cover art from ${tr.file.name}.`);
  }, { variant: 'ghost', icon: 'Trash2', small: true });

  const coverActions = h('div', { class: 'mt-cover-actions' }, extractCoverBtn, removeCoverBtn);

  const coverPicker = imagePicker({
    accept: 'image/*,.heic,.heif',
    label: 'Set or replace cover art',
    hint: 'JPG, PNG, WebP, HEIC — auto-fits up to 1400×1400 px',
    compact: true,
    onFiles: async (files) => {
      const tr = activeTrack();
      if (!tr || !files.length) return;
      try {
        const cov = await normalizeCoverFile(files[0]);
        tr.tags.cover = cov;
        markDirty(tr);
        renderCover();
        renderTrackList();
        toast(`Cover updated (${cov.width}×${cov.height})`, 'ok');
        announce(`Set cover art on ${tr.file.name}.`);
      } catch (e) {
        toast(errMsg(e), 'err');
      }
    },
  });

  const coverCard = card('Cover Art', stack(coverPreviewWrap, coverMeta, coverActions, coverNote, coverPicker));

  // ---- Tag editor form (right column)
  const makeInput = (key: Exclude<keyof MusicTags, 'cover' | 'lyrics'>, placeholder: string, attrs?: Record<string, string>) =>
    input({
      placeholder,
      attrs,
      onInput: (v) => {
        const tr = activeTrack();
        if (!tr) return;
        tr.tags[key] = v;
        markDirty(tr);
        renderTrackList();
      },
    });

  const fTitle = makeInput('title', 'Song title');
  const fArtist = makeInput('artist', 'Performing artist');
  const fAlbum = makeInput('album', 'Album name');
  const fAlbumArtist = makeInput('albumArtist', 'Album artist (e.g. Various Artists)');
  const fYear = makeInput('year', '2026', { inputmode: 'numeric', maxlength: '10' });
  const fGenre = makeInput('genre', 'e.g. Classical, Rock, Podcast', { list: genreListId });
  const fTrack = makeInput('track', 'e.g. 3 or 3/12');
  const fDisc = makeInput('disc', 'e.g. 1 or 1/2');
  const fComposer = makeInput('composer', 'Composer or songwriter');
  const fComment = makeInput('comment', 'Short note or recording info');
  const fLyrics = textarea({
    rows: 5,
    placeholder: 'Optional unsynchronized lyrics…',
    onInput: (v) => {
      const tr = activeTrack();
      if (!tr) return;
      tr.tags.lyrics = v;
      markDirty(tr);
      renderTrackList();
    },
  });

  const saveTrackBtn = button('Save track', () => saveSingleTrack(), { variant: 'primary', icon: 'Download' });
  const revertTrackBtn = button('Revert changes', () => {
    const tr = activeTrack();
    if (!tr) return;
    tr.tags = cloneTags(tr.origTags);
    tr.dirty = false;
    syncEditorFromActive();
    renderTrackList();
    toast('Reverted edits for this track', 'info');
    announce(`Reverted edits for ${tr.file.name}.`);
  }, { variant: 'ghost', icon: 'RotateCcw' });

  const clearTagsBtn = button('Clear all fields', () => {
    const tr = activeTrack();
    if (!tr) return;
    tr.tags = {
      title: '', artist: '', albumArtist: '', album: '', year: '',
      track: '', disc: '', genre: '', composer: '', comment: '', lyrics: '', cover: null,
    };
    markDirty(tr);
    syncEditorFromActive();
    renderTrackList();
    announce(`Cleared all tag fields for ${tr.file.name}.`);
  }, { variant: 'ghost', icon: 'Eraser' });

  const trackNameHeading = h('div', { class: 'mt-editor-head' });

  const editorCard = card('Tag Editor', stack(
    trackNameHeading,
    field('Title', fTitle),
    grid2(field('Artist', fArtist), field('Album artist', fAlbumArtist)),
    grid2(field('Album', fAlbum), field('Year / Date', fYear)),
    grid2(field('Track (N or N/Total)', fTrack), field('Disc (N or N/Total)', fDisc)),
    grid2(field('Genre', fGenre), field('Composer', fComposer)),
    field('Comment', fComment),
    field('Lyrics', fLyrics),
    h('div', { class: 'mt-editor-actions' }, saveTrackBtn, revertTrackBtn, clearTagsBtn),
  ));

  // ---- Batch Album Helper (shown when >= 2 tracks are loaded, or collapsible on 1+)
  const bAlbum = input({ placeholder: 'Leave blank to keep each track’s album' });
  const bAlbumArtist = input({ placeholder: 'Leave blank to keep existing' });
  const bArtist = input({ placeholder: 'Leave blank to keep existing' });
  const bYear = input({ placeholder: 'e.g. 2026', attrs: { inputmode: 'numeric', maxlength: '10' } });
  const bGenre = input({ placeholder: 'e.g. Classical', attrs: { list: genreListId } });
  const bDisc = input({ placeholder: 'e.g. 1/1' });
  const bAutoNum = toggle('Auto-number tracks in list order (1/N … N/N)', true);
  const bApplyCover = toggle('Apply current track’s cover art to all tracks', false);

  const applyBatchBtn = button('Apply to all tracks', () => {
    if (!tracks.length) return;
    const cur = activeTrack();
    const coverToApply = bApplyCover.checked ? (batchCover ?? cur?.tags.cover ?? null) : undefined;
    const updated = applyBatchAlbum(tracks.map((t) => t.tags), {
      album: bAlbum.value,
      albumArtist: bAlbumArtist.value,
      artist: bArtist.value,
      year: bYear.value,
      genre: bGenre.value,
      disc: bDisc.value,
      autoNumberTracks: bAutoNum.checked,
      applyCover: bApplyCover.checked,
      cover: coverToApply,
    });
    tracks.forEach((tr, i) => {
      tr.tags = updated[i];
      markDirty(tr);
    });
    syncEditorFromActive();
    renderTrackList();
    toast(`Updated ${tracks.length} tracks`, 'ok');
    announce(`Applied batch album settings to ${tracks.length} tracks.`);
  }, { variant: 'secondary', icon: 'ListChecks' });

  const batchDetails = h('details', { class: 'mt-batch-details' },
    h('summary', { class: 'mt-batch-summary' }, 'Batch Album Helper — tag & number a whole album at once'),
    h('div', { class: 'mt-batch-body' },
      grid2(field('Shared album', bAlbum), field('Shared album artist', bAlbumArtist)),
      grid2(field('Shared artist (optional)', bArtist), field('Shared year', bYear)),
      grid2(field('Shared genre', bGenre), field('Shared disc', bDisc)),
      h('div', { class: 'mt-batch-toggles' }, bAutoNum, bApplyCover),
      row(applyBatchBtn),
    ),
  );
  const batchCard = h('div', { class: 'mt-batch-wrap', hidden: true }, card(null, batchDetails));

  const workspace = h('div', { class: 'mt-workspace', hidden: true },
    h('div', { class: 'mt-col-side' }, trackListCard, playerCard, coverCard),
    h('div', { class: 'mt-col-main' }, editorCard),
  );

  function activeTrack(): TrackItem | null {
    return tracks.find((t) => t.id === activeId) ?? null;
  }

  function markDirty(tr: TrackItem) {
    tr.dirty = !tagsEqual(tr.tags, tr.origTags);
    updateTopSummary();
  }

  function updateTopSummary() {
    const sum = topBar.querySelector('.mt-top-summary')!;
    const dirtyCount = tracks.filter((t) => t.dirty).length;
    sum.replaceChildren(
      h('strong', null, `${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'} loaded`),
      h('span', { class: 'muted small' }, dirtyCount > 0 ? `· ${dirtyCount} modified` : '· no unsaved edits'),
    );
    saveAllZipBtn.hidden = tracks.length < 2;
  }

  function renderTrackList() {
    trackListEl.replaceChildren(...tracks.map((tr, idx) => {
      const isSelected = tr.id === activeId;
      const label = tr.tags.title.trim() || baseName(tr.file.name);
      const sub = [tr.tags.artist.trim(), tr.tech.format, formatDuration(tr.tech.durationMs)].filter(Boolean).join(' · ');

      const rmBtn = h('button', {
        type: 'button',
        class: 'mt-track-rm',
        title: `Remove ${tr.file.name}`,
        'aria-label': `Remove ${tr.file.name}`,
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          tracks = tracks.filter((x) => x.id !== tr.id);
          if (activeId === tr.id) activeId = tracks[0]?.id ?? null;
          renderAll();
          announce(`Removed ${tr.file.name}.`);
        },
      }, '×');

      const selectBtn = h('button', {
        type: 'button',
        class: 'mt-track-select',
        'aria-pressed': String(isSelected),
        onclick: () => selectTrack(tr.id),
      },
        h('span', { class: 'mt-track-num' }, tr.tags.track.trim() || String(idx + 1)),
        h('div', { class: 'mt-track-info' },
          h('div', { class: 'mt-track-title' }, label),
          h('div', { class: 'mt-track-sub muted small' }, sub),
        ),
        tr.dirty ? h('span', { class: 'mt-dirty-dot', title: 'Unsaved edits', 'aria-label': 'Unsaved edits' }, '●') : null,
      );

      return h('div', { class: ['mt-track-row', isSelected && 'is-active'] }, selectBtn, rmBtn);
    }));
  }

  function renderCover() {
    const tr = activeTrack();
    revokeCoverUrl();
    coverNote.replaceChildren();
    if (!tr) return;

    const cov = tr.tags.cover;
    if (cov && cov.bytes.length > 0) {
      const blob = new Blob([new Uint8Array(cov.bytes)], { type: cov.mime });
      coverUrl = URL.createObjectURL(blob);
      const img = h('img', { class: 'mt-cover-img', src: coverUrl, alt: `Cover art for ${tr.tags.title || tr.file.name}` });
      coverPreviewWrap.replaceChildren(img);
      const dims = cov.width && cov.height ? `${cov.width}×${cov.height} px · ` : '';
      coverMeta.textContent = `${dims}${cov.mime === 'image/png' ? 'PNG' : 'JPEG'} · ${fmtBytes(cov.bytes.length)}`;
      extractCoverBtn.hidden = false;
      removeCoverBtn.hidden = false;
    } else {
      coverPreviewWrap.replaceChildren(h('div', { class: 'mt-cover-empty muted small' }, 'No embedded cover art'));
      coverMeta.textContent = 'Add a square JPG or PNG album cover below.';
      extractCoverBtn.hidden = true;
      removeCoverBtn.hidden = true;
    }

    if (!tr.tech.supportsCoverArt) {
      coverPicker.hidden = true;
      coverNote.replaceChildren(note(`${tr.tech.format} files store text tags (title, artist, album, year, track, genre, comment) but standard players do not support embedded cover artwork in ${tr.tech.format}.`, 'info'));
    } else {
      coverPicker.hidden = false;
    }
  }

  function renderTechAndPlayer() {
    const tr = activeTrack();
    revokeAudioUrl();
    if (!tr) {
      audioEl.removeAttribute('src');
      audioEl.load();
      return;
    }
    const { tech } = tr;
    const badges: string[] = [tech.format];
    if (tech.codec && tech.codec.toUpperCase() !== tech.format.toUpperCase()) badges.push(tech.codec);
    if (tech.durationMs > 0) badges.push(formatDuration(tech.durationMs));
    if (tech.bitrate > 0) badges.push(`${tech.bitrate} kbps`);
    if (tech.sampleRate > 0) badges.push(`${(tech.sampleRate / 1000).toFixed(1).replace(/\.0$/, '')} kHz`);
    if (tech.channels > 0) badges.push(tech.channels === 1 ? 'Mono' : tech.channels === 2 ? 'Stereo' : `${tech.channels} ch`);
    if (tech.bitsPerSample > 0 && tech.isLossless) badges.push(`${tech.bitsPerSample}-bit`);
    badges.push(fmtBytes(tr.bytes.length));

    techRow.replaceChildren(...badges.map((b) => h('span', { class: 'mt-badge' }, b)));
    audioUrl = URL.createObjectURL(tr.file);
    audioEl.src = audioUrl;
  }

  function syncEditorFromActive() {
    const tr = activeTrack();
    if (!tr) return;
    trackNameHeading.replaceChildren(
      h('strong', { class: 'mt-editor-file' }, tr.file.name),
      h('span', { class: 'muted small' }, ` · ${tr.tech.isLossless ? 'Lossless container' : 'Compressed audio'} — tags rewritten without re-encoding`),
    );
    fTitle.value = tr.tags.title;
    fArtist.value = tr.tags.artist;
    fAlbum.value = tr.tags.album;
    fAlbumArtist.value = tr.tags.albumArtist;
    fYear.value = tr.tags.year;
    fGenre.value = tr.tags.genre;
    fTrack.value = tr.tags.track;
    fDisc.value = tr.tags.disc;
    fComposer.value = tr.tags.composer;
    fComment.value = tr.tags.comment;
    fLyrics.value = tr.tags.lyrics;
    renderCover();
    renderTechAndPlayer();
  }

  function selectTrack(id: number) {
    if (activeId === id) return;
    activeId = id;
    syncEditorFromActive();
    renderTrackList();
  }

  function renderAll() {
    const hasTracks = tracks.length > 0;
    topBar.hidden = !hasTracks;
    workspace.hidden = !hasTracks;
    batchCard.hidden = !hasTracks;
    if (hasTracks) {
      if (activeId == null || !tracks.some((t) => t.id === activeId)) activeId = tracks[0].id;
      updateTopSummary();
      renderTrackList();
      syncEditorFromActive();
    } else {
      trackListEl.replaceChildren();
      audioEl.removeAttribute('src');
      audioEl.load();
      revokeAudioUrl();
      revokeCoverUrl();
    }
  }

  async function addAudioFiles(files: File[]) {
    if (!files.length) return;
    announce(`Reading ${files.length} audio ${files.length === 1 ? 'file' : 'files'}…`);
    let tl: TagLib;
    try {
      tl = await loadTagLib();
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(`Error loading audio tagger: ${errMsg(e)}`);
      return;
    }

    let added = 0;
    const errors: string[] = [];
    for (const file of files) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const meta = await readAudioTags(tl, bytes);
        const item: TrackItem = {
          id: nextId++,
          file,
          bytes,
          tech: meta.tech,
          origTags: cloneTags(meta.tags),
          tags: cloneTags(meta.tags),
          dirty: false,
        };
        tracks.push(item);
        added++;
      } catch (e) {
        errors.push(`${file.name}: ${errMsg(e)}`);
      }
    }

    if (added > 0) {
      picker.classList.add('drop-compact');
      const strong = picker.querySelector('strong');
      if (strong) strong.textContent = 'Add more music files';
      if (activeId == null) activeId = tracks[0].id;
      renderAll();
      toast(`Loaded ${added} ${added === 1 ? 'track' : 'tracks'}`, 'ok');
      announce(`Loaded ${added} ${added === 1 ? 'track' : 'tracks'}.`);
    }
    if (errors.length) {
      toast(errors[0], 'err');
      if (added === 0) announce(errors[0]);
    }
  }

  function outputFilename(tr: TrackItem): string {
    return renameFromTags ? suggestTaggedFilename(tr.file.name, tr.tags) : tr.file.name;
  }

  async function saveSingleTrack() {
    const tr = activeTrack();
    if (!tr) return;
    const tl = await loadTagLib();
    const outBytes = await writeAudioTags(tl, tr.bytes, tr.tags);
    const outName = outputFilename(tr);
    const mime = tr.file.type || 'application/octet-stream';
    const blob = new Blob([new Uint8Array(outBytes)], { type: mime });
    await shareOrDownload(blob, outName);
    tr.bytes = outBytes;
    tr.origTags = cloneTags(tr.tags);
    tr.dirty = false;
    updateTopSummary();
    renderTrackList();
    toast(`Saved ${outName}`, 'ok');
    announce(`Saved ${outName} (${fmtBytes(outBytes.length)}).`);
  }

  async function saveAllAsZip() {
    if (!tracks.length) return;
    const tl = await loadTagLib();
    announce(`Writing tags to ${tracks.length} tracks…`);
    const packed: Array<{ name: string; bytes: Uint8Array }> = [];
    for (const tr of tracks) {
      const outBytes = await writeAudioTags(tl, tr.bytes, tr.tags);
      tr.bytes = outBytes;
      tr.origTags = cloneTags(tr.tags);
      tr.dirty = false;
      packed.push({ name: outputFilename(tr), bytes: outBytes });
    }
    const zipBytes = packTaggedZip(packed);
    const albumPart = tracks[0]?.tags.album.trim();
    const zipName = albumPart ? `${albumPart.replace(/[<>:"/\\|?*]+/g, ' ').trim().slice(0, 50) || 'tagged-music'}.zip` : 'tagged-music.zip';
    await shareOrDownload(new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' }), zipName);
    updateTopSummary();
    renderTrackList();
    toast(`Saved ${tracks.length} tracks in ${zipName}`, 'ok');
    announce(`Saved ${tracks.length} tracks in ${zipName}.`);
  }

  root.replaceChildren(
    card(null, stack(
      picker,
      h('div', { class: 'mt-opt-row' }, renameToggle),
      h('div', { class: 'muted small mt-formats' },
        'Supports MP3 (ID3v2), FLAC, M4A / MP4 / AAC, OGG Vorbis, Opus, WAV, AIFF, WMA, MKA & WavPack via TagLib WebAssembly. Zero re-encoding; everything stays on your device.',
      ),
      live,
    )),
    topBar,
    batchCard,
    workspace,
    genreDatalist,
  );

  return () => {
    revokeAudioUrl();
    revokeCoverUrl();
    revokeBatchCoverUrl();
    coverPicker.camera.dispose();
  };
};
