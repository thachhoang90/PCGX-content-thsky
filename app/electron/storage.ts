/**
 * Đo và dọn các tệp do ứng dụng sinh ra trên máy (bản Windows), phần tiến trình chính:
 * bộ nhớ đệm trình duyệt bên trong app, tệp tạm, bộ cài cập nhật đã tải, báo cáo sự cố.
 * Mô hình AI, lịch sử quét và bộ nhớ đệm tìm kiếm nằm trong bộ nhớ của giao diện, do giao diện tự đo và dọn.
 * Không đụng tới tài liệu của người dùng, khóa API, cài đặt hay tệp đã xuất.
 */
import { app, session } from 'electron';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type MainItem = 'browser-cache' | 'temp' | 'updates' | 'crash';

/** Trạng thái tải bản cập nhật, để không xóa bộ cài đang tải hoặc đang chờ cài. */
export const updater = { state: 'idle' as 'idle' | 'downloading' | 'ready' };

const GPU_DIRS = ['GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache'];
const flagFile = () => path.join(app.getPath('userData'), 'clean-on-start.flag');

async function dirSize(p: string, depth = 0): Promise<number> {
  if (depth > 8) return 0;
  let total = 0;
  let entries;
  try {
    entries = await readdir(p, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const full = path.join(p, e.name);
    if (e.isDirectory()) total += await dirSize(full, depth + 1);
    else if (e.isFile()) {
      try {
        total += (await stat(full)).size;
      } catch {
        /* tệp vừa bị xóa */
      }
    }
  }
  return total;
}

/** Thư mục chứa bộ cài cập nhật electron-updater tải về: %LOCALAPPDATA%\<updaterCacheDirName>. */
function updaterDir(): string | null {
  if (!app.isPackaged) return null;
  try {
    const yml = readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8');
    const m = yml.match(/^updaterCacheDirName:\s*['"]?([^'"\r\n]+)['"]?\s*$/m);
    if (!m) return null;
    const name = m[1].trim();
    if (!/^[\w.-]+$/.test(name)) return null;
    const base = process.platform === 'win32' ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local') : path.join(os.homedir(), '.cache');
    return path.join(base, name);
  } catch {
    return null;
  }
}

async function tempFiles() {
  const dir = app.getPath('temp');
  try {
    // Chỉ đúng mẫu tên tệp tạm mà app tạo khi xuất PDF (qdv-report-<số>.html), không đụng thư mục
    const out: string[] = [];
    for (const e of await readdir(dir, { withFileTypes: true })) if (e.isFile() && /^qdv-report-\d+\.html$/.test(e.name)) out.push(path.join(dir, e.name));
    return out;
  } catch {
    return [];
  }
}

async function filesSize(files: string[]) {
  let t = 0;
  for (const f of files) {
    try {
      t += (await stat(f)).size;
    } catch {
      /* bỏ qua */
    }
  }
  return t;
}

async function dumpFiles(dir: string, depth = 0): Promise<string[]> {
  if (depth > 4) return [];
  let out: string[] = [];
  try {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) out = out.concat(await dumpFiles(full, depth + 1));
      else if (e.isFile() && /\.(dmp|meta)$/i.test(e.name)) out.push(full);
    }
  } catch {
    /* chưa có thư mục */
  }
  return out;
}

export async function mainStorageInfo() {
  const ud = app.getPath('userData');
  let http = 0;
  try {
    http = await session.defaultSession.getCacheSize();
  } catch {
    /* bỏ qua */
  }
  let code = await dirSize(path.join(ud, 'Code Cache'));
  for (const d of GPU_DIRS) code += await dirSize(path.join(ud, d));
  const up = updaterDir();
  return {
    'browser-cache': { bytes: http + code },
    temp: { bytes: await filesSize(await tempFiles()) },
    updates: { bytes: up ? await dirSize(up) : 0, busy: updater.state !== 'idle', state: updater.state },
    crash: { bytes: await filesSize(await dumpFiles(app.getPath('crashDumps'))) },
  } as Record<MainItem, { bytes: number; busy?: boolean; state?: string }>;
}

async function cleanTemp() {
  for (const f of await tempFiles()) await rm(f, { force: true }).catch(() => undefined);
}

async function cleanUpdates() {
  if (updater.state !== 'idle') return false;
  const up = updaterDir();
  if (up) await rm(up, { force: true, recursive: true }).catch(() => undefined);
  return true;
}

export async function mainStorageClean(items: unknown) {
  const list = Array.isArray(items) ? items.filter((x): x is MainItem => ['browser-cache', 'temp', 'updates', 'crash'].includes(String(x))) : [];
  const skipped: string[] = [];
  for (const it of list) {
    if (it === 'browser-cache') {
      const s = session.defaultSession;
      await s.clearCache().catch(() => undefined);
      await s.clearCodeCaches({}).catch(() => undefined);
      await s.clearStorageData({ storages: ['shadercache'] }).catch(() => undefined);
      // Thư mục bộ nhớ đệm đồ họa đang mở khi app chạy: đánh dấu để xóa ở lần mở sau, trước khi tạo cửa sổ
      try {
        writeFileSync(flagFile(), 'gpu');
      } catch {
        /* bỏ qua */
      }
    } else if (it === 'temp') await cleanTemp();
    else if (it === 'updates') {
      if (!(await cleanUpdates())) skipped.push('updates');
    } else if (it === 'crash') {
      for (const f of await dumpFiles(app.getPath('crashDumps'))) await rm(f, { force: true }).catch(() => undefined);
    }
  }
  return { info: await mainStorageInfo(), skipped };
}

/** Chạy trước khi app sẵn sàng: xóa thư mục bộ nhớ đệm đồ họa nếu lần trước người dùng đã chọn dọn. */
export function cleanBeforeReady() {
  try {
    if (!existsSync(flagFile())) return;
    const ud = app.getPath('userData');
    for (const d of GPU_DIRS) rmSync(path.join(ud, d), { recursive: true, force: true });
    rmSync(flagFile(), { force: true });
  } catch {
    /* bỏ qua */
  }
}

/** Dọn tự động khi mở app (nếu bật): tệp tạm còn sót và bộ cài cập nhật đã dùng. Gọi trước khi kiểm tra cập nhật. */
export async function autoClean(enabled: boolean) {
  if (!enabled) return;
  await cleanTemp();
  // Bộ cài trong thư mục cập nhật là của bản đã cài ở lần đóng app trước (hoặc tải dở): xóa, cần thì tải lại.
  const up = updaterDir();
  if (up) {
    try {
      const pending = path.join(up, 'pending');
      const info = JSON.parse(await readFile(path.join(pending, 'update-info.json'), 'utf8').catch(() => '{}'));
      const name = String(info?.fileName || '');
      const m = name.match(/(\d+\.\d+\.\d+)/);
      // Chỉ xóa khi bộ cài không mới hơn bản đang chạy
      if (!m || !newer(m[1], app.getVersion())) await cleanUpdates();
    } catch {
      /* bỏ qua */
    }
  }
}

function newer(a: string, b: string) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
