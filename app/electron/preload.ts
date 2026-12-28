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
  exportPrefs: () => ipcRenderer.invoke('qdv:export-prefs'),
  exportPrefsPick: (kind: string) => ipcRenderer.invoke('qdv:export-prefs-pick', kind),
  exportPrefsSet: (patch: Record<string, unknown>) => ipcRenderer.invoke('qdv:export-prefs-set', patch),
  exportOpenDir: (kind: string) => ipcRenderer.invoke('qdv:export-open-dir', kind),
  storageInfo: () => ipcRenderer.invoke('qdv:storage-info'),
  storageClean: (items: string[]) => ipcRenderer.invoke('qdv:storage-clean', items),
});
