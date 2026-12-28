/** Lịch sử quét lưu trên máy người dùng (IndexedDB), không gửi lên máy chủ. */
import type { ScanReport } from '@qdv/core';

export interface HistoryItem {
  id: string;
  name: string;
  createdAt: string;
  percent: number;
  mode: string;
  sources: number;
  words: number;
  report: ScanReport;
  ignored: number[];
}

const DB = 'quet-dao-van';
const STORE = 'history';

export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
      if (!db.objectStoreNames.contains('repo')) db.createObjectStore('repo', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const history = {
  save: (item: HistoryItem) => tx('readwrite', (s) => s.put(item)),
  get: (id: string) => tx<HistoryItem | undefined>('readonly', (s) => s.get(id)),
  remove: (id: string) => tx('readwrite', (s) => s.delete(id)),
  all: () => tx<HistoryItem[]>('readonly', (s) => s.getAll()),
  /** Xóa các lần quét tạo trước mốc thời gian (ISO). Không truyền mốc thì xóa hết. Trả về số lần đã xóa. */
  async removeBefore(before?: string): Promise<number> {
    const all = await tx<HistoryItem[]>('readonly', (s) => s.getAll());
    const ids = all.filter((x) => !before || x.createdAt < before).map((x) => x.id);
    if (!ids.length) return 0;
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(STORE, 'readwrite');
      const st = t.objectStore(STORE);
      for (const id of ids) st.delete(id);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
    return ids.length;
  },
  async list(): Promise<Omit<HistoryItem, 'report'>[]> {
    const all = await tx<HistoryItem[]>('readonly', (s) => s.getAll());
    return all
      .map(({ report: _r, ...rest }) => rest)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
};
