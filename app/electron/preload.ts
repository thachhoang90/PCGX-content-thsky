import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('qdv', {
  version: __APP_VERSION__,
  fetchUrl: (url: string) => ipcRenderer.invoke('qdv:fetch-url', url),
  openExternal: (url: string) => ipcRenderer.send('qdv:open-external', url),
  saveFile: (name: string, data: Uint8Array) => ipcRenderer.invoke('qdv:save-file', name, data),
  printPdf: (html: string, name: string) => ipcRenderer.invoke('qdv:print-pdf', html, name),
  apiCall: (req: { url: string; method?: string; headers?: Record<string, string>; body?: string }) => ipcRenderer.invoke('qdv:api-call', req),
  keysSave: (json: string) => ipcRenderer.invoke('qdv:keys-save', json),
  keysLoad: () => ipcRenderer.invoke('qdv:keys-load'),
  keysClear: () => ipcRenderer.invoke('qdv:keys-clear'),
});
