/**
 * Tiến trình chính của bản Windows.
 * Giao diện chạy trong cửa sổ cách ly (contextIsolation, sandbox), phục vụ qua giao thức app:// riêng.
 * Việc tải trang nguồn làm ở đây vì tiến trình chính không bị chặn CORS.
 */
import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, shell } from 'electron';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { autoUpdater } from 'electron-updater';
import { loadPrefs, openDir, pickDir, prefsView, setPrefs, writeExport } from './exportPrefs';
import { autoClean, cleanBeforeReady, mainStorageClean, mainStorageInfo, updater } from './storage';
import { registerLicenseIpc } from './licenseIpc';
import { loadProxy, netRequest, proxyCredentials, proxyView, setProxy, testProxies } from './proxy';

const DIST = path.join(__dirname, '..', 'dist');
const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.png': 'image/png',
};

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

function blockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224) return true;
  }
  return h.includes(':');
}

async function fetchUrl(_e: unknown, url: string) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, status: 0, contentType: '', finalUrl: url, error: 'bad_url' };
  }
  if (!['http:', 'https:'].includes(u.protocol) || blockedHost(u.hostname)) return { ok: false, status: 0, contentType: '', finalUrl: url, error: 'blocked' };
  try {
    // Đi qua proxy đã đặt ở Cài đặt (nếu có); kiểm từng địa chỉ chuyển hướng để không tải trang trong mạng nội bộ
    const res = await netRequest(u.toString(), {
      timeoutMs: TIMEOUT_MS,
      maxBytes: MAX_BYTES,
      allowUrl: (x) => !blockedHost(x.hostname),
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5',
        'Accept-Language': 'vi,en;q=0.5',
      },
    });
    if (res.tooLarge) return { ok: false, status: 413, contentType: res.contentType, finalUrl: res.finalUrl, error: 'too_large' };
    if (res.status < 200 || res.status >= 300) return { ok: false, status: res.status, contentType: res.contentType, finalUrl: res.finalUrl };
    return { ok: true, status: res.status, contentType: res.contentType, finalUrl: res.finalUrl, bytes: new Uint8Array(res.body) };
  } catch (err) {
    return { ok: false, status: 0, contentType: '', finalUrl: url, error: String((err as Error)?.message || err) };
  }
}

/**
 * Gọi API dịch vụ (Serper, DataForSEO, Brave, KingOfAPI) từ tiến trình chính cho chế độ dùng khóa riêng,
 * vì tiến trình chính không bị chặn CORS. Chỉ nhận https tới tên miền công cộng.
 */
async function apiCall(_e: unknown, req: { url: string; method?: string; headers?: Record<string, string>; body?: string }) {
  let u: URL;
  try {
    u = new URL(String(req?.url));
  } catch {
    return { status: 0, body: '', error: 'bad_url' };
  }
  if (u.protocol !== 'https:' || blockedHost(u.hostname)) return { status: 0, body: '', error: 'blocked' };
  try {
    const res = await netRequest(u.toString(), {
      method: req.method === 'GET' ? 'GET' : 'POST',
      headers: req.headers || {},
      body: req.method === 'GET' ? undefined : String(req.body ?? ''),
      timeoutMs: 90_000,
      maxBytes: 4_000_000,
      allowUrl: (x) => x.protocol === 'https:' && !blockedHost(x.hostname),
    });
    return { status: res.status, body: res.tooLarge ? '' : res.body.toString('utf8') };
  } catch (err) {
    return { status: 0, body: '', error: String((err as Error)?.message || err) };
  }
}

/** Khóa API của chế độ dùng khóa riêng, mã hóa bằng tài khoản Windows (DPAPI) qua safeStorage. */
const keysFile = () => path.join(app.getPath('userData'), 'direct-keys.bin');
async function keysSave(_e: unknown, json: string) {
  if (!safeStorage.isEncryptionAvailable()) return false;
  await writeFile(keysFile(), safeStorage.encryptString(String(json)));
  return true;
}
async function keysLoad() {
  try {
    return safeStorage.decryptString(await readFile(keysFile()));
  } catch {
    return null;
  }
}
async function keysClear() {
  await rm(keysFile(), { force: true });
  return true;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: `Content Checker PCGX v${app.getVersion()}`,
    autoHideMenuBar: true,
    backgroundColor: '#f4f6f9',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  // Không cho cửa sổ tự điều hướng đi nơi khác; liên kết ngoài mở bằng trình duyệt mặc định
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://') && !url.startsWith(process.env.QDV_DEV_URL || '\u0000')) e.preventDefault();
  });
  if (process.env.QDV_DEV_URL) win.loadURL(process.env.QDV_DEV_URL);
  else win.loadURL('app://local/index.html');
  return win;
}

cleanBeforeReady();

/** Chỉ nhận lệnh đổi proxy từ giao diện của chính ứng dụng. */
function trustedSender(e: Electron.IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url || '';
  const dev = process.env.QDV_DEV_URL;
  return url.startsWith('app://local/') || (!!dev && url.startsWith(dev));
}

// Proxy đòi đăng nhập khi giao diện tải tệp (ví dụ mô hình AI): trả tên và mật khẩu đã nhập ở Cài đặt, chỉ cho đúng proxy đó
app.on('login', (event, _wc, _details, authInfo, callback) => {
  const c = proxyCredentials(authInfo);
  if (!c) return;
  event.preventDefault();
  callback(c.user, c.pass);
});

app.whenReady().then(async () => {
  await loadProxy();
  protocol.handle('app', async (req) => {
    const { pathname } = new URL(req.url);
    const rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST)) return new Response('Không tìm thấy', { status: 404 });
    const res = await net.fetch(pathToFileURL(file).toString());
    const type = MIME[path.extname(file).toLowerCase()];
    return type ? new Response(res.body, { status: res.status, headers: { 'Content-Type': type } }) : res;
  });
  ipcMain.handle('qdv:fetch-url', fetchUrl);
  ipcMain.handle('qdv:api-call', apiCall);
  ipcMain.handle('qdv:keys-save', keysSave);
  ipcMain.handle('qdv:keys-load', keysLoad);
  ipcMain.handle('qdv:keys-clear', keysClear);
  ipcMain.on('qdv:open-external', (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });
  ipcMain.handle('qdv:save-file', (e, name: string, data: Uint8Array) => writeExport(BrowserWindow.fromWebContents(e.sender), name, Buffer.from(data)));
  ipcMain.handle('qdv:print-pdf', printPdf);
  ipcMain.handle('qdv:export-prefs', () => prefsView());
  ipcMain.handle('qdv:export-prefs-pick', (e, kind: string) => pickDir(BrowserWindow.fromWebContents(e.sender), String(kind)));
  ipcMain.handle('qdv:export-prefs-set', (_e, patch) => setPrefs(patch));
  ipcMain.handle('qdv:export-open-dir', (_e, kind: string) => openDir(String(kind)));
  ipcMain.handle('qdv:storage-info', () => mainStorageInfo());
  ipcMain.handle('qdv:storage-clean', (_e, items: unknown) => mainStorageClean(items));
  ipcMain.handle('qdv:proxy-get', (e) => (trustedSender(e) ? proxyView() : null));
  ipcMain.handle('qdv:proxy-set', (e, patch) => (trustedSender(e) ? setProxy(patch && typeof patch === 'object' ? patch : {}) : null));
  ipcMain.handle('qdv:proxy-test', (e, lines: unknown) => (trustedSender(e) ? testProxies(Array.isArray(lines) ? lines.map(String) : undefined) : []));
  registerLicenseIpc();
  const win = createWindow();
  await autoClean((await loadPrefs()).autoClean).catch(() => undefined);
  setupAutoUpdate(win);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

/** Xuất báo cáo HTML thành PDF bằng cửa sổ ẩn (không chạy script), rồi lưu theo cài đặt thư mục xuất. */
async function printPdf(e: Electron.IpcMainInvokeEvent, html: string, name: string) {
  const tmp = path.join(app.getPath('temp'), `qdv-report-${Date.now()}.html`);
  await writeFile(tmp, String(html), 'utf8');
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
  try {
    await pdfWin.loadFile(tmp);
    const pdf = await pdfWin.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.5, bottom: 0.5, left: 0.55, right: 0.55 } });
    return await writeExport(BrowserWindow.fromWebContents(e.sender), String(name), pdf);
  } finally {
    pdfWin.destroy();
    rm(tmp, { force: true }).catch(() => undefined);
  }
}

/**
 * Tự cập nhật từ mục Releases của kho GitHub công khai (đọc latest.yml do quy trình phát hành tải lên).
 * Tải bản mới ở nền, hỏi người dùng khởi động lại. Bộ cài chưa ký số nên không kiểm chữ ký.
 */
function setupAutoUpdate(win: BrowserWindow) {
  if (!app.isPackaged || process.platform !== 'win32') return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', () => (updater.state = 'downloading'));
  autoUpdater.on('update-not-available', () => (updater.state = 'idle'));
  autoUpdater.on('update-downloaded', async (info) => {
    updater.state = 'ready';
    const r = await dialog.showMessageBox(win, {
      type: 'info',
      buttons: ['Khởi động lại để cập nhật', 'Để sau'],
      defaultId: 0,
      cancelId: 1,
      title: 'Có bản mới',
      message: `Đã tải xong bản ${info.version}.`,
      detail: 'Nếu chọn Để sau, bản mới sẽ được cài khi anh đóng ứng dụng.',
    });
    if (r.response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.on('error', (e) => {
    if (updater.state === 'downloading') updater.state = 'idle';
    console.error('Cập nhật lỗi:', e?.message);
  });
  autoUpdater.checkForUpdates().catch(() => undefined);
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

