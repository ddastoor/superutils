// Narrow sandboxed Electron preload for the Concert-Only Portable Electron Player.
// Exposes ONLY Concert Mode, Dual-Screen Stage, and RAM-only Cloud Relay hooks (zero Editor/Settings/GDrive!).
import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge } from '../../../src/lib/program-desktop';

function toBase64Url(s: string): string {
  return Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

const appVersion = String(ipcRenderer.sendSync('pb:appVersionSync') || '1.0.0');

const unsupported = (name: string) => () => Promise.reject(new Error(`Not available in Portable Concert Player (${name}).`));

const bridge: Partial<DesktopBridge> = {
  isDesktop: true,
  isPortablePlayer: true,
  platform: process.platform === 'win32' ? 'windows' : 'linux',
  appVersion,
  modelBaseUrl: 'su-local://app/',

  playerInit: () => ipcRenderer.invoke('pb:playerInit'),
  playerPickConcertFolder: () => ipcRenderer.invoke('pb:playerPickConcertFolder'),
  playerClearMemoryRelay: () => ipcRenderer.invoke('pb:playerClearMemoryRelay'),
  playerQuit: () => ipcRenderer.invoke('pb:playerQuit'),
  onSecondInstance(cb) {
    const listener = () => cb();
    ipcRenderer.on('pb:secondInstance', listener);
    return () => ipcRenderer.removeListener('pb:secondInstance', listener);
  },

  saveProject: (dir, project) => ipcRenderer.invoke('pb:saveProject', dir, project),
  pickLobbyMusicForProject: (dir, project) => ipcRenderer.invoke('pb:pickLobbyMusicForProject', dir, project),
  applyDefaultLobbyMusicToProject: unsupported('applyDefaultLobbyMusicToProject') as any,

  getProjectMediaUrl: (dir, relPath) => {
    const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const encoded = cleanRel.split('/').map(encodeURIComponent).join('/');
    return `su-local://project/${toBase64Url(dir)}/${encoded}`;
  },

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
  testRelayConnection: (override) => ipcRenderer.invoke('pb:testRelayConnection', override),
  importRelaySetupPack: (rawInput, passphrase) => ipcRenderer.invoke('pb:importRelaySetupPack', rawInput, passphrase),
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

  writeClipboardText: (text) => ipcRenderer.invoke('pb:writeClipboardText', text),
  copyPngDataUrlToClipboard: (pngDataUrl) => ipcRenderer.invoke('pb:copyPngDataUrlToClipboard', pngDataUrl),
  savePngDataUrlImage: (pngDataUrl, suggestedName) => ipcRenderer.invoke('pb:savePngDataUrlImage', pngDataUrl, suggestedName),
  saveQrSvgImage: (svgMarkup, suggestedName) => ipcRenderer.invoke('pb:saveQrSvgImage', svgMarkup, suggestedName),
  printAudienceRelayFlyer: (dir, project, prepared) => ipcRenderer.invoke('pb:printAudienceRelayFlyer', dir, project, prepared),
};

contextBridge.exposeInMainWorld('programDesktop', bridge);

contextBridge.exposeInMainWorld('programStage', {
  onStageState(cb: (payload: any) => void) {
    const listener = (_e: unknown, payload: any) => cb(payload);
    ipcRenderer.on('pb:stageState', listener);
    return () => ipcRenderer.removeListener('pb:stageState', listener);
  },
});
