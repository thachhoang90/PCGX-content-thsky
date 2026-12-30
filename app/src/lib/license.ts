/**
 * Khóa bản quyền phía giao diện (bản 1.0.2).
 * Bản Windows: hỏi tiến trình chính (kiểm chữ ký bằng node:crypto, lưu khóa trong thư mục dữ liệu).
 * Bản web: kiểm chữ ký Ed25519 bằng WebCrypto của trình duyệt, lưu khóa trong trình duyệt.
 * Tạo tài khoản quản trị và cấp khóa chỉ làm ở bản Windows.
 */
import { activateError, judgeLicense, splitLicense, todayIso, type AdminResult, type LicenseState, type LicenseStatus } from '@qdv/core';
import { ADMIN_PUBLIC_KEYS, REVOKED_KEY_IDS } from './licenseConfig';
import { isDesktop } from './platform';

const KEY = 'qdv.license.v1';
export const licenseRequired = ADMIN_PUBLIC_KEYS.length > 0;

function fromBase64Url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** null: trình duyệt không kiểm được chữ ký Ed25519. */
async function verifyWith(x: string, payload: Uint8Array, signature: Uint8Array): Promise<boolean | null> {
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey('raw', fromBase64Url(x) as BufferSource, { name: 'Ed25519' }, false, ['verify']);
  } catch (e) {
    return (e as Error).name === 'NotSupportedError' ? null : false;
  }
  try {
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, signature as BufferSource, payload as BufferSource);
  } catch {
    return false;
  }
}

const OLD_BROWSER = 'Trình duyệt này chưa kiểm được khóa. Anh mở bằng Chrome, Edge, Firefox hoặc Safari bản mới.';

async function webCheck(text: unknown): Promise<{ state: LicenseState; info: LicenseStatus['info']; unsupported?: boolean }> {
  const parts = splitLicense(text);
  if (!parts) return { state: typeof text === 'string' && text.trim() ? 'sai_dang' : 'chua_co', info: null };
  let ok = false;
  let unsupported = false;
  for (const x of ADMIN_PUBLIC_KEYS) {
    const r = await verifyWith(x, parts.payload, parts.signature);
    if (r === null) unsupported = true;
    if (r) ok = true;
  }
  return { state: judgeLicense(parts.info, ok, todayIso(), REVOKED_KEY_IDS), info: parts.info, unsupported: !ok && unsupported };
}

export async function licenseStatus(): Promise<LicenseStatus> {
  if (isDesktop && window.qdv!.license) return window.qdv!.license.status();
  const text = localStorage.getItem(KEY);
  if (!text) return { required: licenseRequired, state: 'chua_co', info: null };
  const r = await webCheck(text);
  return { required: licenseRequired, state: r.state, info: r.info };
}

export async function activateLicense(text: string): Promise<AdminResult<{ status: LicenseStatus }>> {
  if (isDesktop && window.qdv!.license) return window.qdv!.license.activate(text);
  const r = await webCheck(text);
  if (r.state !== 'hop_le') return { ok: false, error: r.unsupported ? OLD_BROWSER : activateError(r.state, licenseRequired) };
  localStorage.setItem(KEY, text.trim());
  return { ok: true, status: { required: licenseRequired, state: r.state, info: r.info } };
}

export async function removeLicense(): Promise<void> {
  if (isDesktop && window.qdv!.license) await window.qdv!.license.remove();
  else localStorage.removeItem(KEY);
}

export async function copyText(text: string): Promise<boolean> {
  if (isDesktop && window.qdv!.copyText) return window.qdv!.copyText(text);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
