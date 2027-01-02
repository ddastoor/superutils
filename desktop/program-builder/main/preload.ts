// Strict sandboxed Electron preload exposing a narrow, typed `window.programDesktop` API.
import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge, ProgressEvent } from '../../../src/lib/program-desktop';

function toBase64Url(s: string): string {
  return Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

const appVersion = String(ipcRenderer.sendSync('pb:appVersionSync') || '1.0.0');

const bridge: DesktopBridge = {
  isDesktop: true,
  platform: process.platform === 'win32' ? 'windows' : 'linux',
  appVersion,
  modelBaseUrl: 'su-local://app/',

  onProgress(cb: (ev: ProgressEvent) => void) {
    const listener = (_e: unknown, ev: ProgressEvent) => cb(ev);
    ipcRenderer.on('pb:progress', listener);
    return () => ipcRenderer.removeListener('pb:progress', listener);
  },
  cancelJob: (jobId) => ipcRenderer.invoke('pb:cancelJob', jobId),

  getToolingStatus: () => ipcRenderer.invoke('pb:getToolingStatus'),
  runFirstRunSetup: () => ipcRenderer.invoke('pb:runFirstRunSetup'),
  updateYtDlp: () => ipcRenderer.invoke('pb:updateYtDlp'),
  openToolsFolder: () => ipcRenderer.invoke('pb:openToolsFolder'),
  checkAppUpdate: () => ipcRenderer.invoke('pb:checkAppUpdate'),
  downloadAndInstallAppUpdate: (downloadUrl, latestVersion) => ipcRenderer.invoke('pb:downloadAndInstallAppUpdate', downloadUrl, latestVersion),
  getAboutInfo: (forceRefresh) => ipcRenderer.invoke('pb:getAboutInfo', forceRefresh),
  openExternalUrl: (url) => ipcRenderer.invoke('pb:openExternalUrl', url),
  writeClipboardText: (text) => ipcRenderer.invoke('pb:writeClipboardText', text),

  listVoices: () => ipcRenderer.invoke('pb:listVoices'),
  downloadVoice: (voiceId) => ipcRenderer.invoke('pb:downloadVoice', voiceId),
  deleteVoice: (voiceId) => ipcRenderer.invoke('pb:deleteVoice', voiceId),

  getSettings: () => ipcRenderer.invoke('pb:getSettings'),
  saveSettings: (patch) => ipcRenderer.invoke('pb:saveSettings', patch),
  chooseProjectsFolder: () => ipcRenderer.invoke('pb:chooseProjectsFolder'),
  listProjects: () => ipcRenderer.invoke('pb:listProjects'),
  createProject: (opts) => ipcRenderer.invoke('pb:createProject', opts),
  openProject: (dir) => ipcRenderer.invoke('pb:openProject', dir),
  browseAndOpenProject: () => ipcRenderer.invoke('pb:browseAndOpenProject'),
  saveProject: (dir, project, checkpointLabel) => ipcRenderer.invoke('pb:saveProject', dir, project, checkpointLabel),
  renameProjectFolder: (dir, newTitle, eventDate) => ipcRenderer.invoke('pb:renameProjectFolder', dir, newTitle, eventDate),
  duplicateProject: (dir, newTitle, eventDate) => ipcRenderer.invoke('pb:duplicateProject', dir, newTitle, eventDate),
  deleteProject: (dir) => ipcRenderer.invoke('pb:deleteProject', dir),
  restoreCheckpoint: (dir, checkpointId) => ipcRenderer.invoke('pb:restoreCheckpoint', dir, checkpointId),
  openProjectFolderInOs: (dir) => ipcRenderer.invoke('pb:openProjectFolderInOs', dir),
  exportSuprogramJson: (dir) => ipcRenderer.invoke('pb:exportSuprogramJson', dir),
  importSuprogramJson: () => ipcRenderer.invoke('pb:importSuprogramJson'),

  saveBuiltItemBytes: (dir, itemId, bytes, ext, isRaw) =>
    ipcRenderer.invoke('pb:saveBuiltItemBytes', dir, itemId, bytes, ext, isRaw),
  saveRecordedVoiceForItem: (dir, project, itemId, audioBytes, ext) =>
    ipcRenderer.invoke('pb:saveRecordedVoiceForItem', dir, project, itemId, audioBytes, ext),
  saveRecordedWebcamForItem: (dir, project, itemId, videoBytes, ext) =>
    ipcRenderer.invoke('pb:saveRecordedWebcamForItem', dir, project, itemId, videoBytes, ext),
  importUploadedMediaForItem: (dir, itemId, kind) =>
    ipcRenderer.invoke('pb:importUploadedMediaForItem', dir, itemId, kind),
  importMultipleMediaForItem: (dir, itemId, kind) =>
    ipcRenderer.invoke('pb:importMultipleMediaForItem', dir, itemId, kind),
  importExtraAudioForItem: (dir, itemId, purpose) =>
    ipcRenderer.invoke('pb:importExtraAudioForItem', dir, itemId, purpose),
  importDocxForTtsItem: (dir, itemId) =>
    ipcRenderer.invoke('pb:importDocxForTtsItem', dir, itemId),
  pickLobbyMusicForProject: (dir, project) => ipcRenderer.invoke('pb:pickLobbyMusicForProject', dir, project),
  clearLobbyMusicForProject: (dir, project) => ipcRenderer.invoke('pb:clearLobbyMusicForProject', dir, project),
  chooseDefaultLobbyMusic: () => ipcRenderer.invoke('pb:chooseDefaultLobbyMusic'),
  clearDefaultLobbyMusic: () => ipcRenderer.invoke('pb:clearDefaultLobbyMusic'),
  applyDefaultLobbyMusicToProject: (dir, project) => ipcRenderer.invoke('pb:applyDefaultLobbyMusicToProject', dir, project),
  stashDeletedItem: (dir, itemId) => ipcRenderer.invoke('pb:stashDeletedItem', dir, itemId),
  restoreStashedItem: (dir, itemId, project) => ipcRenderer.invoke('pb:restoreStashedItem', dir, itemId, project),
  reconcileSerialFiles: (dir, project) => ipcRenderer.invoke('pb:reconcileSerialFiles', dir, project),
  getProjectMediaUrl: (dir, relPath) => {
    const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const encoded = cleanRel.split('/').map(encodeURIComponent).join('/');
    return `su-local://project/${toBase64Url(dir)}/${encoded}`;
  },

  fetchYouTubeMeta: (url) => ipcRenderer.invoke('pb:fetchYouTubeMeta', url),
  resolveYouTubeStreamUrl: (url) => ipcRenderer.invoke('pb:resolveYouTubeStreamUrl', url),
  buildYouTubeItem: (dir, project, itemId) => ipcRenderer.invoke('pb:buildYouTubeItem', dir, project, itemId),
  buildAudioOrVideoUploadItem: (dir, project, itemId) =>
    ipcRenderer.invoke('pb:buildAudioOrVideoUploadItem', dir, project, itemId),
  buildMultiUploadItem: (dir, project, itemId) =>
    ipcRenderer.invoke('pb:buildMultiUploadItem', dir, project, itemId),
  buildTtsWithMusicItem: (dir, project, itemId, speechBytes) =>
    ipcRenderer.invoke('pb:buildTtsWithMusicItem', dir, project, itemId, speechBytes),
  buildTtsPortraitItem: (dir, project, itemId, speechBytes) =>
    ipcRenderer.invoke('pb:buildTtsPortraitItem', dir, project, itemId, speechBytes),
  buildPhotoTributeItem: (dir, project, itemId) =>
    ipcRenderer.invoke('pb:buildPhotoTributeItem', dir, project, itemId),
  buildTitleCurtainItem: (dir, project, itemId) =>
    ipcRenderer.invoke('pb:buildTitleCurtainItem', dir, project, itemId),
  buildCountdownItem: (dir, project, itemId) =>
    ipcRenderer.invoke('pb:buildCountdownItem', dir, project, itemId),
  buildVisualEnhanceItem: (dir, project, itemId) =>
    ipcRenderer.invoke('pb:buildVisualEnhanceItem', dir, project, itemId),
  buildVideoSwapAudioItem: (dir, project, itemId) =>
    ipcRenderer.invoke('pb:buildVideoSwapAudioItem', dir, project, itemId),
  buildCombinedSegmentsItem: (dir, project, itemId) =>
    ipcRenderer.invoke('pb:buildCombinedSegmentsItem', dir, project, itemId),
  joinSegmentsStandalone: (dir, project, opts) =>
    ipcRenderer.invoke('pb:joinSegmentsStandalone', dir, project, opts),
  buildSilenceItem: (dir, project, itemId, seconds) =>
    ipcRenderer.invoke('pb:buildSilenceItem', dir, project, itemId, seconds),
  bakeDisplayCardsForItem: (dir, project, itemId) =>
    ipcRenderer.invoke('pb:bakeDisplayCardsForItem', dir, project, itemId),
  balanceVolumeWholeShow: (dir, project) => ipcRenderer.invoke('pb:balanceVolumeWholeShow', dir, project),
  runPreShowCheck: (dir, project) => ipcRenderer.invoke('pb:runPreShowCheck', dir, project),
  finalizeProjectBuild: (dir, project) => ipcRenderer.invoke('pb:finalizeProjectBuild', dir, project),

  findAlreadyPlayed: (currentDir, query) => ipcRenderer.invoke('pb:findAlreadyPlayed', currentDir, query),
  searchPastShows: (currentDir, query) => ipcRenderer.invoke('pb:searchPastShows', currentDir, query),
  getRepertoireArchive: () => ipcRenderer.invoke('pb:getRepertoireArchive'),
  reuseItemFromPastShow: (targetDir, targetProject, sourceDir, sourceItemId, insertAtIndex) =>
    ipcRenderer.invoke('pb:reuseItemFromPastShow', targetDir, targetProject, sourceDir, sourceItemId, insertAtIndex),
  importRegularGuestsFromPastShow: (targetDir, sourceDir) =>
    ipcRenderer.invoke('pb:importRegularGuestsFromPastShow', targetDir, sourceDir),

  saveProgramNotesDocx: (dir, project) => ipcRenderer.invoke('pb:saveProgramNotesDocx', dir, project),
  uploadExistingWordHandout: (dir, project) => ipcRenderer.invoke('pb:uploadExistingWordHandout', dir, project),
  openProgramNotesInWord: (dir) => ipcRenderer.invoke('pb:openProgramNotesInWord', dir),
  pickAndStoreImage: (dir, bucket) => ipcRenderer.invoke('pb:pickAndStoreImage', dir, bucket),
  pickAndStoreImages: (dir, bucket) => ipcRenderer.invoke('pb:pickAndStoreImages', dir, bucket),
  searchWikipedia: (query) => ipcRenderer.invoke('pb:searchWikipedia', query),
  downloadWikiImage: (dir, bucket, imageUrl, suggestedStem) =>
    ipcRenderer.invoke('pb:downloadWikiImage', dir, bucket, imageUrl, suggestedStem),
  listPrinters: () => ipcRenderer.invoke('pb:listPrinters'),
  printDocument: (dir, project, opts) => ipcRenderer.invoke('pb:printDocument', dir, project, opts),
  savePdfDocument: (dir, project, kind, opts) => ipcRenderer.invoke('pb:savePdfDocument', dir, project, kind, opts),

  listRemovableDrives: () => ipcRenderer.invoke('pb:listRemovableDrives'),
  inspectUsbTarget: (targetDir, sourceProjectDir) => ipcRenderer.invoke('pb:inspectUsbTarget', targetDir, sourceProjectDir),
  chooseExportFolder: () => ipcRenderer.invoke('pb:chooseExportFolder'),
  exportToUsb: (dir, project, opts) => ipcRenderer.invoke('pb:exportToUsb', dir, project, opts),
  exportConcertZip: (dir, project, opts) => ipcRenderer.invoke('pb:exportConcertZip', dir, project, opts),
  pickConcertZipFile: () => ipcRenderer.invoke('pb:pickConcertZipFile'),
  inspectConcertZip: (zipPath) => ipcRenderer.invoke('pb:inspectConcertZip', zipPath),
  importReadyShowFromZip: (zipPath, mode) => ipcRenderer.invoke('pb:importReadyShowFromZip', zipPath, mode),
  scanUsbForHandoffShows: () => ipcRenderer.invoke('pb:scanUsbForHandoffShows'),
  inspectHandoffFolder: (sourceDir) => ipcRenderer.invoke('pb:inspectHandoffFolder', sourceDir),
  importReadyShowFromFolder: (sourceDir, mode) => ipcRenderer.invoke('pb:importReadyShowFromFolder', sourceDir, mode),
  exportWholeShowMovie: (dir, project, opts) => ipcRenderer.invoke('pb:exportWholeShowMovie', dir, project, opts),
  exportAudienceTakeHomePack: (dir, project) => ipcRenderer.invoke('pb:exportAudienceTakeHomePack', dir, project),
  getPortablePlayerRuntimeStatus: () => ipcRenderer.invoke('pb:getPortablePlayerRuntimeStatus'),
  estimatePortablePlayerExport: (dir, project, opts) => ipcRenderer.invoke('pb:estimatePortablePlayerExport', dir, project, opts),
  choosePortableZipSavePath: (suggestedFileName) => ipcRenderer.invoke('pb:choosePortableZipSavePath', suggestedFileName),
  exportPortableConcertPlayer: (dir, project, opts) => ipcRenderer.invoke('pb:exportPortableConcertPlayer', dir, project, opts),

  setKeepAwake: (active, reason) => ipcRenderer.invoke('pb:setKeepAwake', active, reason),
  setConcertFullScreen: (active) => ipcRenderer.invoke('pb:setConcertFullScreen', active),
  onConcertFullScreenChanged(cb) {
    const listener = (_e: unknown, fullScreen: boolean) => cb(Boolean(fullScreen));
    ipcRenderer.on('pb:concertFullScreenChanged', listener);
    return () => ipcRenderer.removeListener('pb:concertFullScreenChanged', listener);
  },
  getDisplayCount: () => ipcRenderer.invoke('pb:getDisplayCount'),
  openAudienceStageWindow: () => ipcRenderer.invoke('pb:openAudienceStageWindow'),
  sendStageState: (payload) => ipcRenderer.invoke('pb:sendStageState', payload),
  closeAudienceStageWindow: () => ipcRenderer.invoke('pb:closeAudienceStageWindow'),
  getRelayConfig: () => ipcRenderer.invoke('pb:getRelayConfig'),
  saveRelayConfig: (patch) => ipcRenderer.invoke('pb:saveRelayConfig', patch),
  testRelayConnection: (override) => ipcRenderer.invoke('pb:testRelayConnection', override),
  exportRelaySetupPack: (opts) => ipcRenderer.invoke('pb:exportRelaySetupPack', opts),
  importRelaySetupPack: (rawInput, passphrase) => ipcRenderer.invoke('pb:importRelaySetupPack', rawInput, passphrase),
  saveRelaySetupPackFile: (fileJson, suggestedFileName) => ipcRenderer.invoke('pb:saveRelaySetupPackFile', fileJson, suggestedFileName),
  clearSavedSetupPassphrase: () => ipcRenderer.invoke('pb:clearSavedSetupPassphrase'),
  generateSpokenPassphrase: () => ipcRenderer.invoke('pb:generateSpokenPassphrase'),
  prepareRelayRoom: (dir, project, opts) => ipcRenderer.invoke('pb:prepareRelayRoom', dir, project, opts),
  concludeRelayRoom: (dir, project) => ipcRenderer.invoke('pb:concludeRelayRoom', dir, project),
  setRelayJoinLock: (dir, project, lockedNewJoins) => ipcRenderer.invoke('pb:setRelayJoinLock', dir, project, lockedNewJoins),
  endRelayRoom: (dir, project) => ipcRenderer.invoke('pb:endRelayRoom', dir, project),
  connectRelayHost: (dir, project) => ipcRenderer.invoke('pb:connectRelayHost', dir, project),
  disconnectRelayHost: () => ipcRenderer.invoke('pb:disconnectRelayHost'),
  pushRelayLiveState: (payload) => ipcRenderer.invoke('pb:pushRelayLiveState', payload),
  onRelayStatus(cb) {
    const listener = (_e: unknown, status: any) => cb(status);
    ipcRenderer.on('pb:relayStatus', listener);
    return () => ipcRenderer.removeListener('pb:relayStatus', listener);
  },
  onRelayCommand(cb) {
    const listener = (_e: unknown, cmd: any) => cb(cmd);
    ipcRenderer.on('pb:relayCmd', listener);
    return () => ipcRenderer.removeListener('pb:relayCmd', listener);
  },
  ackRelayCommand: (cmdId, ok, error) => ipcRenderer.invoke('pb:ackRelayCommand', cmdId, ok, error),
  copyPngDataUrlToClipboard: (pngDataUrl) => ipcRenderer.invoke('pb:copyPngDataUrlToClipboard', pngDataUrl),
  savePngDataUrlImage: (pngDataUrl, suggestedName) => ipcRenderer.invoke('pb:savePngDataUrlImage', pngDataUrl, suggestedName),
  saveQrSvgImage: (svgMarkup, suggestedName) => ipcRenderer.invoke('pb:saveQrSvgImage', svgMarkup, suggestedName),
  printAudienceRelayFlyer: (dir, project, prepared) => ipcRenderer.invoke('pb:printAudienceRelayFlyer', dir, project, prepared),

  listTutorials: () => ipcRenderer.invoke('pb:listTutorials'),
  downloadTutorialVideo: (tutorialId, forceRefresh) => ipcRenderer.invoke('pb:downloadTutorialVideo', tutorialId, forceRefresh),
  clearTutorialCache: () => ipcRenderer.invoke('pb:clearTutorialCache'),

  getGDriveStatus: () => ipcRenderer.invoke('pb:getGDriveStatus'),
  importGDriveCredentialsJson: () => ipcRenderer.invoke('pb:importGDriveCredentialsJson'),
  saveGDriveCredentials: (clientId, clientSecret) => ipcRenderer.invoke('pb:saveGDriveCredentials', clientId, clientSecret),
  signInGDrive: () => ipcRenderer.invoke('pb:signInGDrive'),
  signOutGDrive: () => ipcRenderer.invoke('pb:signOutGDrive'),
  syncGDriveNow: (reason) => ipcRenderer.invoke('pb:syncGDriveNow', reason),
  resolveGDriveConflict: (folderName, choice) => ipcRenderer.invoke('pb:resolveGDriveConflict', folderName, choice),
};

contextBridge.exposeInMainWorld('programDesktop', bridge);

// Also expose a minimal receiver hook for the secondary Dual-Screen Audience Stage window
contextBridge.exposeInMainWorld('programStage', {
  onStageState(cb: (payload: any) => void) {
    const listener = (_e: unknown, payload: any) => cb(payload);
    ipcRenderer.on('pb:stageState', listener);
    return () => ipcRenderer.removeListener('pb:stageState', listener);
  },
});
