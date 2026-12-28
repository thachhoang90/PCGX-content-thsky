/**
 * Thư mục lưu mặc định cho tệp xuất (báo cáo PDF, Word, HTML, nhật ký CSV) của bản Windows.
 * Lưu trong userData/export-settings.json. Đường dẫn chỉ được đặt qua hộp thoại chọn thư mục
 * của tiến trình chính, giao diện chỉ bật tắt tùy chọn hoặc bỏ đường dẫn đã chọn.
 */
import { app, BrowserWindow, dialog, shell } from 'electron';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type ExportKind = 'pdf' | 'docx' | 'html' | 'csv';
export const EXPORT_KINDS: ExportKind[] = ['pdf', 'docx', 'html', 'csv'];

export interface ExportPrefs {
  /** Thư mục chung cho mọi loại tệp; rỗng nghĩa là thư mục Tài liệu (Documents) */
  dir: string;
  /** Thư mục riêng cho từng loại tệp, rỗng thì dùng thư mục chung */
  dirs: Partial<Record<ExportKind, string>>;
  /** Hỏi nơi lưu mỗi lần (hộp thoại mở sẵn ở thư mục mặc định) */
  ask: boolean;
  /** Mở thư mục chứa tệp sau khi lưu */
  openAfter: boolean;
  /** Tách tệp theo tháng: thêm thư mục con dạng 2026-12 */
  byMonth: boolean;
  /** Tự dọn tệp tạm và bộ cài cập nhật đã dùng khi mở ứng dụng */
  autoClean: boolean;
}

const DEFAULTS: ExportPrefs = { dir: '', dirs: {}, ask: true, openAfter: true, byMonth: false, autoClean: true };
const file = () => path.join(app.getPath('userData'), 'export-settings.json');
let cache: ExportPrefs | null = null;

export async function loadPrefs(): Promise<ExportPrefs> {
  if (cache) return cache;
  try {
    const v = JSON.parse(await readFile(file(), 'utf8'));
    const dirs: ExportPrefs['dirs'] = {};
    for (const k of EXPORT_KINDS) if (typeof v?.dirs?.[k] === 'string' && v.dirs[k]) dirs[k] = v.dirs[k];
    cache = {
      dir: typeof v?.dir === 'string' ? v.dir : '',
      dirs,
      ask: typeof v?.ask === 'boolean' ? v.ask : DEFAULTS.ask,
      openAfter: typeof v?.openAfter === 'boolean' ? v.openAfter : DEFAULTS.openAfter,
      byMonth: typeof v?.byMonth === 'boolean' ? v.byMonth : DEFAULTS.byMonth,
      autoClean: typeof v?.autoClean === 'boolean' ? v.autoClean : DEFAULTS.autoClean,
    };
  } catch {
    cache = { ...DEFAULTS, dirs: {} };
  }
  return cache;
}

async function savePrefs(p: ExportPrefs) {
  cache = p;
  await writeFile(file(), JSON.stringify(p, null, 2), 'utf8');
}

async function isDir(p: string) {
  if (!p) return false;
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

export function kindOf(name: string): ExportKind | null {
  const ext = path.extname(name).toLowerCase().slice(1);
  return (EXPORT_KINDS as string[]).includes(ext) ? (ext as ExportKind) : null;
}

/** Thư mục sẽ dùng cho một loại tệp, kèm cho biết thư mục đã chọn có còn trên máy không. */
async function dirFor(p: ExportPrefs, kind: ExportKind | null) {
  const chosen = (kind && p.dirs[kind]) || p.dir;
  if (chosen && (await isDir(chosen))) return { dir: chosen, missing: false };
  return { dir: app.getPath('documents'), missing: !!chosen };
}

export async function prefsView() {
  const p = await loadPrefs();
  const status: Record<string, { path: string; exists: boolean }> = {};
  for (const k of ['', ...EXPORT_KINDS]) {
    const v = k ? p.dirs[k as ExportKind] || '' : p.dir;
    status[k || 'all'] = { path: v, exists: v ? await isDir(v) : true };
  }
  return { prefs: p, documents: app.getPath('documents'), status };
}

/** Mở hộp thoại chọn thư mục và lưu. kind 'all' là thư mục chung. */
export async function pickDir(win: BrowserWindow | null, kind: string) {
  const p = await loadPrefs();
  const k = kind === 'all' ? null : (EXPORT_KINDS as string[]).includes(kind) ? (kind as ExportKind) : undefined;
  if (k === undefined) return prefsView();
  const cur = (await dirFor(p, k)).dir;
  const opts: Electron.OpenDialogOptions = {
    title: k ? `Chọn thư mục lưu tệp ${k.toUpperCase()}` : 'Chọn thư mục lưu tệp xuất',
    defaultPath: cur,
    properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
  };
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  if (!r.canceled && r.filePaths[0]) {
    if (k) p.dirs[k] = r.filePaths[0];
    else p.dir = r.filePaths[0];
    await savePrefs(p);
  }
  return prefsView();
}

/** Đổi tùy chọn bật tắt, hoặc bỏ một đường dẫn đã chọn (clear: 'all' hoặc loại tệp). */
export async function setPrefs(patch: { ask?: unknown; openAfter?: unknown; byMonth?: unknown; autoClean?: unknown; clear?: unknown }) {
  const p = await loadPrefs();
  for (const key of ['ask', 'openAfter', 'byMonth', 'autoClean'] as const) if (typeof patch?.[key] === 'boolean') p[key] = patch[key] as boolean;
  if (patch?.clear === 'all') p.dir = '';
  else if (typeof patch?.clear === 'string' && (EXPORT_KINDS as string[]).includes(patch.clear)) delete p.dirs[patch.clear as ExportKind];
  await savePrefs(p);
  return prefsView();
}

/** Mở thư mục lưu của một loại tệp trong File Explorer. */
export async function openDir(kind: string) {
  const p = await loadPrefs();
  const k = (EXPORT_KINDS as string[]).includes(kind) ? (kind as ExportKind) : null;
  const { dir } = await dirFor(p, k);
  const err = await shell.openPath(dir);
  return err ? err : null;
}

async function exists(p: string) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/** Tên chưa có trong thư mục: "Ten.pdf", "Ten (2).pdf", ... */
async function uniquePath(dir: string, name: string) {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let target = path.join(dir, name);
  for (let i = 2; (await exists(target)) && i < 1000; i++) target = path.join(dir, `${stem} (${i})${ext}`);
  return target;
}

const month = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const FILTERS: Record<ExportKind, Electron.FileFilter> = {
  pdf: { name: 'PDF', extensions: ['pdf'] },
  docx: { name: 'Word', extensions: ['docx'] },
  html: { name: 'Trang HTML', extensions: ['html'] },
  csv: { name: 'CSV (Excel)', extensions: ['csv'] },
};

/**
 * Ghi tệp xuất theo cài đặt: lưu thẳng vào thư mục mặc định, hoặc hỏi nơi lưu với hộp thoại mở sẵn ở đó.
 * Thư mục đã chọn không còn (rút USB, đổi tên) thì luôn hỏi. Trả về đường dẫn đã lưu, hoặc null nếu hủy.
 */
export async function writeExport(win: BrowserWindow | null, rawName: string, data: Uint8Array | Buffer) {
  const name = path.basename(String(rawName)).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') || 'tep-xuat';
  const p = await loadPrefs();
  const kind = kindOf(name);
  const base = await dirFor(p, kind);
  let dir = base.dir;
  if (p.byMonth && !base.missing) dir = path.join(dir, month());
  let target: string | null = null;
  if (!p.ask && !base.missing) {
    try {
      await mkdir(dir, { recursive: true });
      target = await uniquePath(dir, name);
      await writeFile(target, data);
    } catch {
      target = null; // không ghi được thì hỏi nơi lưu
    }
  }
  if (!target) {
    if (dir !== base.dir) await mkdir(dir, { recursive: true }).catch(() => undefined);
    const startDir = (await isDir(dir)) ? dir : base.dir;
    const opts: Electron.SaveDialogOptions = {
      defaultPath: await uniquePath(startDir, name),
      filters: kind ? [FILTERS[kind]] : undefined,
    };
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
    await writeFile(target, data);
  }
  if (p.openAfter) shell.showItemInFolder(target);
  return target;
}
