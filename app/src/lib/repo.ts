/** Kho tài liệu nội bộ lưu trên máy (IndexedDB). Không gửi lên máy chủ. */
import type { LocalDoc } from '@qdv/core';
import { openDb } from './history';

export interface RepoDoc extends LocalDoc {
  addedAt: string;
  syllables: number;
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction('repo', mode).objectStore('repo'));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const repo = {
  put: (d: RepoDoc) => tx('readwrite', (s) => s.put(d)),
  remove: (id: string) => tx('readwrite', (s) => s.delete(id)),
  all: () => tx<RepoDoc[]>('readonly', (s) => s.getAll()),
  count: () => tx<number>('readonly', (s) => s.count()),
};
