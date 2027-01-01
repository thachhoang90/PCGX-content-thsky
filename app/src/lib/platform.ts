/**
 * Lớp nền tảng: phần khác nhau giữa bản Windows (Electron) và bản web.
 * Bản Windows tự tải trang nguồn (không bị chặn CORS); bản web nhờ máy chủ tải hộ.
 */
import { decodeHtmlBytes, htmlToText, type FetchFn } from '@qdv/core';
import type { Api } from './api';
import type { AdminResult, AdminStatus, IssuedKey, LicenseStatus } from '@qdv/core';
import { sourceBytesToText } from './extract';

interface DesktopBridge {
  version: string;
  fetchUrl(url: string): Promise<{ ok: boolean; status: number; contentType: string; finalUrl: string; bytes?: Uint8Array; error?: string }>;
  openExternal(url: string): void;
  saveFile(name: string, data: Uint8Array): Promise<string | null>;
  printPdf?(html: string, name: string): Promise<string | null>;
  apiCall(req: { url: string; method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; body: string; error?: string }>;
  keysSave(json: string): Promise<boolean>;
  keysLoad(): Promise<string | null>;
  keysClear(): Promise<boolean>;
  exportPrefs?(): Promise<ExportPrefsView>;
  exportPrefsPick?(kind: string): Promise<ExportPrefsView>;
  exportPrefsSet?(patch: Partial<Pick<ExportPrefs, 'ask' | 'openAfter' | 'byMonth' | 'autoClean'>> & { clear?: string }): Promise<ExportPrefsView>;
  exportOpenDir?(kind: string): Promise<string | null>;
  storageInfo?(): Promise<MainStorageInfo>;
  storageClean?(items: string[]): Promise<{ info: MainStorageInfo; skipped: string[] }>;
  copyText?(text: string): Promise<boolean>;
  proxy?: {
    get(): Promise<ProxyView | null>;
    set(patch: Partial<ProxyConfig>): Promise<(ProxyView & { error?: string }) | null>;
    test(lines?: string[]): Promise<ProxyTestResult[]>;
  };
  license?: {
    status(): Promise<LicenseStatus>;
    activate(text: string): Promise<AdminResult<{ status: LicenseStatus }>>;
    remove(): Promise<boolean>;
  };
  admin?: {
    status(): Promise<AdminStatus>;
    create(password: string): Promise<AdminResult>;
    login(password: string): Promise<AdminResult>;
    logout(): Promise<boolean>;
    changePassword(oldPassword: string, newPassword: string): Promise<AdminResult>;
    issue(input: { ten: string; han: string; ghi_chu: string }): Promise<AdminResult<{ key: IssuedKey }>>;
    revoke(id: string, revoked: boolean): Promise<AdminResult>;
    exportBackup(): Promise<AdminResult<{ canceled?: boolean }>>;
    importBackup(password: string): Promise<AdminResult<{ canceled?: boolean }>>;
  };
}

export interface ProxyConfig {
  enabled: boolean;
  list: string[];
  fallbackDirect: boolean;
  bypass: string;
}
export interface ProxyView {
  config: ProxyConfig;
  encrypted: boolean;
  invalid: string[];
  active: string;
}
export interface ProxyTestResult {
  proxy: string;
  ok: boolean;
  ms: number;
  status: number;
  error?: string;
}

export type ExportKind = 'pdf' | 'docx' | 'html' | 'csv';
export interface ExportPrefs {
  dir: string;
  dirs: Partial<Record<ExportKind, string>>;
  ask: boolean;
  openAfter: boolean;
  byMonth: boolean;
  autoClean: boolean;
}
export interface ExportPrefsView {
  prefs: ExportPrefs;
  documents: string;
  status: Record<'all' | ExportKind, { path: string; exists: boolean }>;
}
export type MainStorageInfo = Record<'browser-cache' | 'temp' | 'updates' | 'crash', { bytes: number; busy?: boolean; state?: string }>;

declare global {
  interface Window {
    qdv?: DesktopBridge;
  }
}

export const isDesktop = typeof window !== 'undefined' && !!window.qdv;
export const appVersion = isDesktop ? window.qdv!.version : (import.meta.env.VITE_APP_VERSION as string) || 'web';

const decode = (b: Uint8Array, ct: string) => htmlToText(decodeHtmlBytes(b, ct));

export function makeFetchPage(api: Api | null): FetchFn {
  return async (url, signal) => {
    try {
      if (isDesktop) {
        const r = await window.qdv!.fetchUrl(url);
        if (!r.ok || !r.bytes) return null;
        return await sourceBytesToText(r.bytes, r.contentType, r.finalUrl, decode);
      }
      if (!api) return null;
      const r = await api.fetchRaw(url, signal);
      if (!r) return null;
      return await sourceBytesToText(r.bytes, r.contentType, r.finalUrl, decode);
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      return null;
    }
  };
}

export function openExternal(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  if (isDesktop) window.qdv!.openExternal(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}

export async function saveBytes(name: string, data: Uint8Array, mime: string) {
  if (isDesktop) return window.qdv!.saveFile(name, data);
  const blob = new Blob([data.slice().buffer], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return name;
}

/** In HTML ra PDF: bản Windows lưu thẳng tệp PDF; bản web mở hộp thoại in của trình duyệt (chọn Lưu dưới dạng PDF). */
export async function printHtmlToPdf(html: string, name: string): Promise<string | null> {
  if (isDesktop && window.qdv!.printPdf) return window.qdv!.printPdf(html, name);
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  f.srcdoc = html;
  document.body.appendChild(f);
  await new Promise((r) => (f.onload = r));
  f.contentWindow?.focus();
  f.contentWindow?.print();
  setTimeout(() => f.remove(), 60_000);
  return 'print';
}
