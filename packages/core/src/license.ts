// Khóa bản quyền (bản 1.0.2), theo cách của AI Studio PCGX 1.2.6.
// Khóa không gắn với máy: ai có khóa hợp lệ thì dùng được app. Khóa do tài khoản quản trị ký bằng
// khóa bí mật Ed25519 nằm trên máy của quản trị (đã mã hóa bằng mật khẩu). Bản app phát cho người
// dùng chỉ mang khóa công khai để kiểm chữ ký.
// Phần này chỉ đóng gói và đọc nội dung khóa, dùng chung cho tiến trình chính và giao diện.
// Ký và kiểm chữ ký: bản Windows ở tiến trình chính (node:crypto), bản web bằng WebCrypto.

export const LICENSE_PREFIX = 'QDV1';
export const LICENSE_NAME_MAX = 40;
/**
 * Byte đầu của nội dung khóa. Khác AI Studio PCGX (byte 1) để khóa của app này không dùng được ở
 * app kia và ngược lại, kể cả khi hai app dùng chung một tài khoản quản trị.
 */
const PAYLOAD_TAG = 0x51;
const SIG_BYTES = 64;
const ID_BYTES = 5;
/** Ngày gốc để đếm ngày trong khóa (2 byte, đủ tới khoảng năm 2205). */
const EPOCH = Date.UTC(2026, 0, 1);
const DAY = 86_400_000;

export interface LicensePayload {
  /** Mã khóa, 10 chữ số thập lục phân, để thu hồi. */
  id: string;
  /** Cấp cho ai (hiện trong app của người dùng). */
  ten: string;
  /** Ngày cấp, YYYY-MM-DD. */
  cap: string;
  /** Ngày hết hạn, YYYY-MM-DD; rỗng là không hết hạn. */
  han: string;
}

const isoDay = (d: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const t = Date.parse(`${d}T00:00:00Z`);
  return Number.isNaN(t) ? null : Math.round((t - EPOCH) / DAY);
};
const dayIso = (n: number): string => new Date(EPOCH + n * DAY).toISOString().slice(0, 10);

export function cleanLicenseName(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, LICENSE_NAME_MAX) : '';
}

/** Nội dung khóa thành dãy byte để ký: nhãn app, mã, ngày cấp, ngày hết hạn, tên. */
export function encodePayload(p: LicensePayload): Uint8Array {
  if (!/^[0-9a-f]{10}$/.test(p.id)) throw new Error('Mã khóa không hợp lệ');
  const cap = isoDay(p.cap);
  const han = p.han ? isoDay(p.han) : 0;
  if (cap === null || cap < 1 || cap > 65535) throw new Error('Ngày cấp không hợp lệ');
  if (han === null || han < 0 || han > 65535) throw new Error('Ngày hết hạn không hợp lệ');
  // Tên tối đa 80 byte UTF-8; bớt từng chữ (không cắt giữa chữ có dấu).
  let chars = [...cleanLicenseName(p.ten)];
  let name = new TextEncoder().encode(chars.join(''));
  while (name.length > 80) {
    chars = chars.slice(0, -1);
    name = new TextEncoder().encode(chars.join(''));
  }
  const out = new Uint8Array(1 + ID_BYTES + 4 + 1 + name.length);
  out[0] = PAYLOAD_TAG;
  for (let i = 0; i < ID_BYTES; i++) out[1 + i] = parseInt(p.id.slice(i * 2, i * 2 + 2), 16);
  out[6] = cap >> 8;
  out[7] = cap & 255;
  out[8] = han >> 8;
  out[9] = han & 255;
  out[10] = name.length;
  out.set(name, 11);
  return out;
}

export function decodePayload(b: Uint8Array): LicensePayload | null {
  if (b.length < 11 || b[0] !== PAYLOAD_TAG) return null;
  const len = b[10];
  if (b.length !== 11 + len) return null;
  const id = [...b.slice(1, 6)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const cap = (b[6] << 8) | b[7];
  const han = (b[8] << 8) | b[9];
  let ten: string;
  try {
    ten = new TextDecoder('utf-8', { fatal: true }).decode(b.slice(11));
  } catch {
    return null;
  }
  if (cap < 1) return null;
  return { id, ten, cap: dayIso(cap), han: han ? dayIso(han) : '' };
}

// Base32 Crockford: không có I, L, O, U để đọc chép tay đỡ nhầm.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function base32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function unbase32(text: string): Uint8Array | null {
  const s = text.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of s) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return null;
    value = ((value << 5) | v) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** Ghép nội dung và chữ ký thành khóa: QDV1-XXXXX-XXXXX-... */
export function formatLicense(payload: Uint8Array, signature: Uint8Array): string {
  const all = new Uint8Array(payload.length + signature.length);
  all.set(payload);
  all.set(signature, payload.length);
  const groups = base32(all).match(/.{1,5}/g) ?? [];
  return [LICENSE_PREFIX, ...groups].join('-');
}

/** Tách khóa người dùng dán vào (bỏ dấu cách, xuống dòng, gạch nối) thành nội dung và chữ ký. */
export function splitLicense(text: unknown): { payload: Uint8Array; signature: Uint8Array; info: LicensePayload } | null {
  if (typeof text !== 'string' || text.length > 2000) return null;
  const compact = text.replace(/[\s\-–—]+/g, '').toUpperCase();
  if (!compact.startsWith(LICENSE_PREFIX)) return null;
  const bytes = unbase32(compact.slice(LICENSE_PREFIX.length));
  if (!bytes || bytes.length < 11 + SIG_BYTES) return null;
  const payload = bytes.slice(0, bytes.length - SIG_BYTES);
  const info = decodePayload(payload);
  if (!info) return null;
  return { payload, signature: bytes.slice(bytes.length - SIG_BYTES), info };
}

export type LicenseState = 'hop_le' | 'het_han' | 'thu_hoi' | 'sai_chu_ky' | 'sai_dang' | 'chua_co';

export const LICENSE_STATE_TEXT: Record<LicenseState, string> = {
  hop_le: 'Khóa hợp lệ',
  het_han: 'Khóa đã hết hạn',
  thu_hoi: 'Khóa đã bị thu hồi',
  sai_chu_ky: 'Khóa không do quản trị của ứng dụng cấp',
  sai_dang: 'Khóa sai dạng (chép thiếu hoặc thừa ký tự)',
  chua_co: 'Chưa nhập khóa',
};

/** Lời báo khi kích hoạt không được. */
export function activateError(state: LicenseState, hasPublicKeys: boolean): string {
  if (state === 'sai_chu_ky' && !hasPublicKeys) return 'Bản ứng dụng này chưa có khóa công khai của quản trị nên chưa kiểm được khóa.';
  const why: Partial<Record<LicenseState, string>> = {
    het_han: 'Khóa đã hết hạn.',
    thu_hoi: 'Khóa đã bị thu hồi.',
    sai_chu_ky: 'Khóa không do quản trị của ứng dụng cấp.',
    sai_dang: 'Khóa sai dạng, anh chép lại đủ cả dòng.',
    chua_co: 'Anh dán khóa vào ô trước.',
  };
  return why[state] ?? 'Khóa không dùng được.';
}

/** Xếp loại khóa khi đã biết chữ ký có đúng không. today: YYYY-MM-DD theo giờ máy. */
export function judgeLicense(info: LicensePayload, signatureOk: boolean, today: string, revoked: readonly string[]): LicenseState {
  if (!signatureOk) return 'sai_chu_ky';
  if (revoked.includes(info.id)) return 'thu_hoi';
  if (info.han && info.han < today) return 'het_han';
  return 'hop_le';
}

/** Trạng thái bản quyền gửi sang giao diện. */
export interface LicenseStatus {
  /** App có bắt nhập khóa không (chỉ khi bản dựng đã có khóa công khai của quản trị). */
  required: boolean;
  state: LicenseState;
  info: LicensePayload | null;
}

export function todayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ---------- Phía quản trị ----------

export const ADMIN_PASSWORD_MIN = 8;

export interface IssuedKey {
  id: string;
  ten: string;
  ghi_chu: string;
  cap: string;
  han: string;
  khoa: string;
  thu_hoi: boolean;
}

export interface AdminStatus {
  /** Máy này đã có tài khoản quản trị (file quản trị). */
  exists: boolean;
  loggedIn: boolean;
  /** Khóa công khai của tài khoản quản trị (base64url), để đóng vào bản dựng. */
  publicKey: string;
  /** Khóa công khai này đã có trong bản app đang chạy chưa. */
  embedded: boolean;
  issued: IssuedKey[];
}

export type AdminResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };
