/** Nối khóa bản quyền và tài khoản quản trị khóa với giao diện (bản 1.0.2). */
import { readFile, writeFile } from 'node:fs/promises';
import { app, BrowserWindow, clipboard, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { AdminResult, AdminStatus, IssuedKey, LicenseStatus } from '../../packages/core/src/license';
import { ADMIN_PUBLIC_KEYS, REVOKED_KEY_IDS } from '../src/lib/licenseConfig';
import { LicenseService } from './license';

let service: LicenseService | null = null;

async function ready(): Promise<LicenseService> {
  if (!service) service = new LicenseService(app.getPath('userData'), ADMIN_PUBLIC_KEYS, REVOKED_KEY_IDS);
  await service.load();
  return service;
}

/** Chỉ nhận lệnh từ giao diện của chính ứng dụng (app://), không từ trang nào khác. */
function trusted(e: IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url || '';
  const dev = process.env.QDV_DEV_URL;
  return url.startsWith('app://local/') || (!!dev && url.startsWith(dev));
}

export function registerLicenseIpc(): void {
  const denied = { ok: false as const, error: 'Không được phép' };
  const handle = <R>(channel: string, deniedValue: R, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => Promise<R>): void => {
    ipcMain.handle(channel, async (e, ...args) => {
      if (!trusted(e)) return deniedValue;
      try {
        return await fn(e, ...args);
      } catch (err) {
        console.error(`[${channel}]`, err instanceof Error ? err.message : 'lỗi');
        return deniedValue;
      }
    });
  };
  const winOf = (e: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender);
  const fail: LicenseStatus = { required: ADMIN_PUBLIC_KEYS.length > 0, state: 'chua_co', info: null };

  handle<LicenseStatus>('qdv:license-status', fail, async () => (await ready()).status());
  handle<AdminResult<{ status: LicenseStatus }>>('qdv:license-activate', denied, async (_e, text) => (await ready()).activate(text));
  handle<boolean>('qdv:license-remove', false, async () => {
    await (await ready()).removeLicense();
    return true;
  });
  handle<boolean>('qdv:copy-text', false, async (_e, text) => {
    if (typeof text !== 'string' || text.length > 20_000) return false;
    clipboard.writeText(text);
    return true;
  });

  const emptyAdmin: AdminStatus = { exists: false, loggedIn: false, publicKey: '', embedded: false, issued: [] };
  handle<AdminStatus>('qdv:admin-status', emptyAdmin, async () => (await ready()).adminStatus());
  handle<AdminResult>('qdv:admin-create', denied, async (_e, password) => (await ready()).createAdmin(password));
  handle<AdminResult>('qdv:admin-login', denied, async (_e, password) => (await ready()).login(password));
  handle<boolean>('qdv:admin-logout', false, async () => {
    (await ready()).logout();
    return true;
  });
  handle<AdminResult>('qdv:admin-password', denied, async (_e, oldPw, newPw) => (await ready()).changePassword(oldPw, newPw));
  handle<AdminResult<{ key: IssuedKey }>>('qdv:admin-issue', denied, async (_e, input) => (await ready()).issue(input));
  handle<AdminResult>('qdv:admin-revoke', denied, async (_e, id, revoked) => (await ready()).setRevoked(id, revoked === true));

  // Sao lưu tài khoản quản trị ra file (khóa bí mật vẫn được mã hóa bằng mật khẩu).
  handle<AdminResult<{ canceled?: boolean }>>('qdv:admin-export', denied, async (e) => {
    const backup = (await ready()).adminBackup();
    if (!backup) return { ok: false, error: 'Anh đăng nhập quản trị trước.' };
    const options: Electron.SaveDialogOptions = {
      title: 'Lưu file quản trị',
      defaultPath: 'quan-tri-quet-dao-van.json',
      filters: [{ name: 'File quản trị', extensions: ['json'] }],
    };
    const win = winOf(e);
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return { ok: true, canceled: true };
    await writeFile(picked.filePath, `${JSON.stringify(backup, null, 2)}\n`, 'utf8');
    return { ok: true };
  });

  // Nhận file quản trị từ máy khác (hoặc file quản trị của AI Studio PCGX): chọn file, kiểm mật khẩu.
  handle<AdminResult<{ canceled?: boolean }>>('qdv:admin-import', denied, async (e, password) => {
    const options: Electron.OpenDialogOptions = {
      title: 'Chọn file quản trị',
      properties: ['openFile'],
      filters: [{ name: 'File quản trị', extensions: ['json'] }],
    };
    const win = winOf(e);
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const file = picked.filePaths[0];
    if (picked.canceled || !file) return { ok: true, canceled: true };
    let content: unknown = null;
    try {
      const raw = await readFile(file, 'utf8');
      content = raw.length < 20_000 ? JSON.parse(raw) : null;
    } catch {
      content = null;
    }
    return (await ready()).importAdmin(content, password);
  });
}
