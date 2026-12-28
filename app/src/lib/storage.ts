/**
 * Đo và dọn dữ liệu ứng dụng lưu trong bộ nhớ của giao diện (dùng chung bản Windows và bản web):
 * tệp mô hình AI đã tải (Cache Storage), lịch sử quét và kho nội bộ (IndexedDB), bộ nhớ đệm tìm kiếm (localStorage).
 * Phần tệp trên ổ đĩa của bản Windows (tệp tạm, bộ cài cập nhật, bộ nhớ đệm trình duyệt) do tiến trình chính đo và dọn.
 */
import { EMBED_ID, MODEL_CACHE, MODEL_ID } from './models';
import { history } from './history';
import { repo } from './repo';
import { clearSearchCache, searchCacheInfo } from './direct';

export interface ModelUsage {
  ai: number;
  embed: number;
  other: number;
}

async function entrySize(res: Response | undefined) {
  if (!res) return 0;
  const len = Number(res.headers.get('content-length'));
  if (Number.isFinite(len) && len > 0) return len;
  try {
    return (await res.blob()).size;
  } catch {
    return 0;
  }
}

function groupOf(url: string): keyof ModelUsage {
  if (url.includes(MODEL_ID)) return 'ai';
  if (url.includes(EMBED_ID)) return 'embed';
  return 'other';
}

/** Dung lượng tệp mô hình đã tải, theo từng mô hình. */
export async function modelUsage(): Promise<ModelUsage> {
  const out: ModelUsage = { ai: 0, embed: 0, other: 0 };
  if (typeof caches === 'undefined') return out;
  try {
    if (!(await caches.has(MODEL_CACHE))) return out;
    const c = await caches.open(MODEL_CACHE);
    for (const req of await c.keys()) out[groupOf(req.url)] += await entrySize(await c.match(req));
  } catch {
    /* trình duyệt chặn Cache Storage */
  }
  return out;
}

/** Xóa tệp của các nhóm mô hình đã chọn. Lần dùng sau phải tải lại. */
export async function clearModels(groups: Array<keyof ModelUsage>) {
  if (typeof caches === 'undefined' || !(await caches.has(MODEL_CACHE))) return;
  const c = await caches.open(MODEL_CACHE);
  const keys = await c.keys();
  for (const req of keys) if (groups.includes(groupOf(req.url))) await c.delete(req);
  if (!(await c.keys()).length) await caches.delete(MODEL_CACHE);
}

const jsonBytes = (v: unknown) => new Blob([JSON.stringify(v)]).size;

export interface HistoryUsage {
  count: number;
  bytes: number;
  /** Thời điểm lần quét cũ nhất (ISO), để gợi ý mốc xóa */
  oldest: string | null;
}

export async function historyUsage(): Promise<HistoryUsage> {
  try {
    const all = await history.all();
    let oldest: string | null = null;
    for (const x of all) if (!oldest || x.createdAt < oldest) oldest = x.createdAt;
    return { count: all.length, bytes: all.length ? jsonBytes(all) : 0, oldest };
  } catch {
    return { count: 0, bytes: 0, oldest: null };
  }
}

/** Xóa lịch sử quét cũ hơn số ngày (0 là xóa hết). Trả về số lần quét đã xóa. */
export function clearHistoryOlderThan(days: number) {
  if (!days) return history.removeBefore();
  return history.removeBefore(new Date(Date.now() - days * 86_400_000).toISOString());
}

export async function repoUsage(): Promise<{ count: number; bytes: number }> {
  try {
    const all = await repo.all();
    return { count: all.length, bytes: all.length ? jsonBytes(all) : 0 };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

export { clearSearchCache, searchCacheInfo };

/** Tổng dung lượng trình duyệt ghi nhận cho ứng dụng (mọi loại bộ nhớ), nếu trình duyệt cho biết. */
export async function browserEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0 } : null;
  } catch {
    return null;
  }
}

/** Hiển thị dung lượng: 0 B, 12 KB, 3,4 MB, 1,2 GB. */
export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString('vi-VN', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${u[i]}`;
}
