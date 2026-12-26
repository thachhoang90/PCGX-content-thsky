import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('qdv', {
  version: __APP_VERSION__,
  fetchUrl: (url: string) => ipcRenderer.invoke('qdv:fetch-url', url),
  openExternal: (url: string) => ipcRenderer.send('qdv:open-external', url),
  saveFile: (name: string, data: Uint8Array) => ipcRenderer.invoke('qdv:save-file', name, data),
});
