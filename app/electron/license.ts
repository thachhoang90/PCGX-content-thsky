/**
 * Khóa bản quyền và tài khoản quản trị khóa (bản 1.0.2), chạy ở tiến trình chính.
 * Làm theo AI Studio PCGX 1.2.6.
 * Người dùng: nhập khóa, ứng dụng kiểm chữ ký bằng khóa công khai đóng trong bản dựng, lưu khóa vào
 * thư mục dữ liệu của ứng dụng. Quản trị: một cặp khóa Ed25519 tạo trên máy của quản trị; khóa bí
 * mật được mã hóa bằng mật khẩu (scrypt và AES-256-GCM) trong file quan-tri.json, chép sang máy
 * khác được nhưng không có mật khẩu thì không dùng được. Khóa bí mật chỉ nằm trong bộ nhớ khi đã
 * đăng nhập. Tệp này không dùng Electron để chạy được bài thử.
 */
import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, scryptSync, sign, verify, type KeyObject } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  ADMIN_PASSWORD_MIN,
  activateError,
  cleanLicenseName,
  encodePayload,
  formatLicense,
  judgeLicense,
  splitLicense,
  todayIso,
  type AdminResult,
  type AdminStatus,
  type IssuedKey,
  type LicensePayload,
  type LicenseState,
  type LicenseStatus,
} from '../../packages/core/src/license';

const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const ISSUED_MAX = 2000;

export interface AdminFile {
  format: 'qdv-quan-tri';
  version: 1;
  /** Khóa công khai Ed25519, base64url 32 byte (trường x của JWK). */
  publicKey: string;
  salt: string;
  iv: string;
  tag: string;
  /** Khóa bí mật PKCS8 đã mã hóa, base64. */
  data: string;
}

/** File quản trị của AI Studio PCGX cùng cách mã hóa, nhận được để dùng chung một tài khoản quản trị. */
const FORMATS = ['qdv-quan-tri', 'ais-quan-tri'];

function publicKeyObject(x: string): KeyObject | null {
  try {
    return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
  } catch {
    return null;
  }
}

/** Kiểm một khóa người dùng dán vào với danh sách khóa công khai. */
export function checkLicense(text: unknown, publicKeys: readonly string[], revoked: readonly string[], today: string): { state: LicenseState; info: LicensePayload | null } {
  const parts = splitLicense(text);
  if (!parts) return { state: typeof text === 'string' && text.trim() ? 'sai_dang' : 'chua_co', info: null };
  const ok = publicKeys.some((x) => {
    const key = publicKeyObject(x);
    try {
      return key ? verify(null, parts.payload, key, parts.signature) : false;
    } catch {
      return false;
    }
  });
  return { state: judgeLicense(parts.info, ok, today, revoked), info: parts.info };
}

function asAdminFile(v: unknown): AdminFile | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.format !== 'string' || !FORMATS.includes(o.format) || o.version !== 1) return null;
  if (!['publicKey', 'salt', 'iv', 'tag', 'data'].every((k) => typeof o[k] === 'string' && (o[k] as string).length < 2000)) return null;
  return { format: 'qdv-quan-tri', version: 1, publicKey: o.publicKey as string, salt: o.salt as string, iv: o.iv as string, tag: o.tag as string, data: o.data as string };
}

function deriveKey(password: string, salt: Buffer): Buffer {
  return scryptSync(password.normalize('NFC'), salt, 32, SCRYPT);
}

function lockPrivateKey(pkcs8: Buffer, password: string, publicKey: string): AdminFile {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(password, salt), iv);
  cipher.setAAD(Buffer.from(publicKey));
  const data = Buffer.concat([cipher.update(pkcs8), cipher.final()]);
  return {
    format: 'qdv-quan-tri',
    version: 1,
    publicKey,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

function unlockPrivateKey(file: AdminFile, password: string): KeyObject | null {
  try {
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(password, Buffer.from(file.salt, 'base64')), Buffer.from(file.iv, 'base64'));
    decipher.setAAD(Buffer.from(file.publicKey));
    decipher.setAuthTag(Buffer.from(file.tag, 'base64'));
    const pkcs8 = Buffer.concat([decipher.update(Buffer.from(file.data, 'base64')), decipher.final()]);
    const key = createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
    // Khóa bí mật phải khớp khóa công khai ghi trong file.
    const x = createPublicKey(key).export({ format: 'jwk' }).x;
    return x === file.publicKey ? key : null;
  } catch {
    return null;
  }
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Ghi JSON qua tệp tạm rồi đổi tên, để mất điện giữa chừng không làm hỏng tệp cũ. */
async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await rename(tmp, file);
}

function cleanIssued(list: unknown): IssuedKey[] {
  if (!Array.isArray(list)) return [];
  const out: IssuedKey[] = [];
  for (const raw of list.slice(0, ISSUED_MAX)) {
    if (!raw || typeof raw !== 'object') continue;
    const o = raw as Record<string, unknown>;
    if (typeof o.id !== 'string' || !/^[0-9a-f]{10}$/.test(o.id) || typeof o.khoa !== 'string') continue;
    out.push({
      id: o.id,
      ten: cleanLicenseName(o.ten),
      ghi_chu: typeof o.ghi_chu === 'string' ? o.ghi_chu.slice(0, 200) : '',
      cap: typeof o.cap === 'string' ? o.cap.slice(0, 10) : '',
      han: typeof o.han === 'string' ? o.han.slice(0, 10) : '',
      khoa: o.khoa.slice(0, 600),
      thu_hoi: o.thu_hoi === true,
    });
  }
  return out;
}

export class LicenseService {
  private key = '';
  private loaded = false;
  private adminKey: KeyObject | null = null;
  private admin: AdminFile | null = null;
  private issued: IssuedKey[] = [];
  private failures = 0;
  private lockedUntil = 0;

  constructor(
    private readonly dir: string,
    private readonly publicKeys: readonly string[],
    private readonly revoked: readonly string[],
    private readonly today: () => string = () => todayIso(),
  ) {}

  private get licenseFile() {
    return path.join(this.dir, 'ban-quyen.json');
  }
  private get adminFile() {
    return path.join(this.dir, 'quan-tri.json');
  }
  private get issuedFile() {
    return path.join(this.dir, 'khoa-da-cap.json');
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const lic = await readJson(this.licenseFile);
    if (lic && typeof lic === 'object' && typeof (lic as Record<string, unknown>).khoa === 'string') this.key = (lic as { khoa: string }).khoa.slice(0, 2000);
    this.admin = asAdminFile(await readJson(this.adminFile));
    const iss = await readJson(this.issuedFile);
    this.issued = cleanIssued(iss && typeof iss === 'object' ? (iss as Record<string, unknown>).khoa : null);
  }

  // ---------- Người dùng ----------

  status(): LicenseStatus {
    const required = this.publicKeys.length > 0;
    if (!this.key) return { required, state: 'chua_co', info: null };
    return { required, ...checkLicense(this.key, this.publicKeys, this.revoked, this.today()) };
  }

  async activate(text: unknown): Promise<AdminResult<{ status: LicenseStatus }>> {
    const r = checkLicense(text, this.publicKeys, this.revoked, this.today());
    if (r.state !== 'hop_le') return { ok: false, error: activateError(r.state, this.publicKeys.length > 0) };
    this.key = (text as string).trim();
    await writeJsonAtomic(this.licenseFile, { khoa: this.key });
    return { ok: true, status: this.status() };
  }

  async removeLicense(): Promise<void> {
    this.key = '';
    await rm(this.licenseFile, { force: true });
  }

  // ---------- Quản trị ----------

  adminStatus(): AdminStatus {
    const publicKey = this.admin?.publicKey ?? '';
    return {
      exists: this.admin !== null,
      loggedIn: this.adminKey !== null,
      publicKey,
      embedded: !!publicKey && this.publicKeys.includes(publicKey),
      issued: this.adminKey ? this.issued.map((k) => ({ ...k })) : [],
    };
  }

  async createAdmin(password: unknown): Promise<AdminResult> {
    if (this.admin) return { ok: false, error: 'Máy này đã có tài khoản quản trị. Anh đăng nhập bằng mật khẩu đã đặt.' };
    if (typeof password !== 'string' || password.length < ADMIN_PASSWORD_MIN || password.length > 200) {
      return { ok: false, error: `Mật khẩu cần ít nhất ${ADMIN_PASSWORD_MIN} ký tự.` };
    }
    const pair = generateKeyPairSync('ed25519');
    const x = pair.publicKey.export({ format: 'jwk' }).x as string;
    const pkcs8 = pair.privateKey.export({ format: 'der', type: 'pkcs8' }) as Buffer;
    const file = lockPrivateKey(pkcs8, password, x);
    await writeJsonAtomic(this.adminFile, file);
    this.admin = file;
    this.adminKey = pair.privateKey;
    return { ok: true };
  }

  /** Sai mật khẩu 5 lần liền thì chờ 1 phút (mỗi lần thử đã tốn khoảng 0,1 giây cho scrypt). */
  private tooMany(): AdminResult | null {
    const wait = this.lockedUntil - Date.now();
    return wait > 0 ? { ok: false, error: `Sai mật khẩu nhiều lần, anh chờ ${Math.ceil(wait / 1000)} giây rồi thử lại.` } : null;
  }
  private failed() {
    this.failures += 1;
    if (this.failures >= 5) {
      this.failures = 0;
      this.lockedUntil = Date.now() + 60_000;
    }
  }

  login(password: unknown): AdminResult {
    if (!this.admin) return { ok: false, error: 'Máy này chưa có tài khoản quản trị.' };
    if (typeof password !== 'string' || !password) return { ok: false, error: 'Anh nhập mật khẩu quản trị.' };
    const wait = this.tooMany();
    if (wait) return wait;
    const key = unlockPrivateKey(this.admin, password);
    if (!key) {
      this.failed();
      return { ok: false, error: 'Sai mật khẩu quản trị.' };
    }
    this.failures = 0;
    this.adminKey = key;
    return { ok: true };
  }

  logout(): void {
    this.adminKey = null;
  }

  /** Đổi mật khẩu quản trị: giữ nguyên cặp khóa, nên các khóa đã cấp vẫn dùng được. */
  async changePassword(oldPassword: unknown, newPassword: unknown): Promise<AdminResult> {
    if (!this.admin || !this.adminKey) return { ok: false, error: 'Anh đăng nhập quản trị trước.' };
    if (typeof newPassword !== 'string' || newPassword.length < ADMIN_PASSWORD_MIN || newPassword.length > 200) {
      return { ok: false, error: `Mật khẩu mới cần ít nhất ${ADMIN_PASSWORD_MIN} ký tự.` };
    }
    const wait = this.tooMany();
    if (wait) return wait;
    const key = typeof oldPassword === 'string' ? unlockPrivateKey(this.admin, oldPassword) : null;
    if (!key) {
      this.failed();
      return { ok: false, error: 'Mật khẩu hiện tại chưa đúng.' };
    }
    const pkcs8 = key.export({ format: 'der', type: 'pkcs8' }) as Buffer;
    const file = lockPrivateKey(pkcs8, newPassword, this.admin.publicKey);
    await writeJsonAtomic(this.adminFile, file);
    this.admin = file;
    return { ok: true };
  }

  private async saveIssued(): Promise<void> {
    await writeJsonAtomic(this.issuedFile, { khoa: this.issued });
  }

  async issue(input: unknown): Promise<AdminResult<{ key: IssuedKey }>> {
    if (!this.adminKey || !this.admin) return { ok: false, error: 'Anh đăng nhập quản trị trước.' };
    const o = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
    const ten = cleanLicenseName(o.ten);
    if (!ten) return { ok: false, error: 'Anh ghi tên người dùng (hiện trong ứng dụng của họ).' };
    const han = typeof o.han === 'string' ? o.han.trim() : '';
    const cap = this.today();
    if (han && (!/^\d{4}-\d{2}-\d{2}$/.test(han) || han < cap)) return { ok: false, error: 'Ngày hết hạn phải từ hôm nay trở đi.' };
    if (this.issued.length >= ISSUED_MAX) return { ok: false, error: `Đã cấp đủ ${ISSUED_MAX} khóa trên máy này.` };
    let id = randomBytes(5).toString('hex');
    while (this.issued.some((k) => k.id === id)) id = randomBytes(5).toString('hex');
    let payload: Uint8Array;
    try {
      payload = encodePayload({ id, ten, cap, han });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Không tạo được khóa.' };
    }
    const signature = sign(null, payload, this.adminKey);
    const key: IssuedKey = {
      id,
      ten,
      ghi_chu: typeof o.ghi_chu === 'string' ? o.ghi_chu.replace(/\s+/g, ' ').trim().slice(0, 200) : '',
      cap,
      han,
      khoa: formatLicense(payload, signature),
      thu_hoi: false,
    };
    this.issued = [key, ...this.issued];
    await this.saveIssued();
    return { ok: true, key };
  }

  async setRevoked(id: unknown, revoked: boolean): Promise<AdminResult> {
    if (!this.adminKey) return { ok: false, error: 'Anh đăng nhập quản trị trước.' };
    const k = this.issued.find((x) => x.id === id);
    if (!k) return { ok: false, error: 'Không thấy khóa này.' };
    k.thu_hoi = revoked;
    await this.saveIssued();
    return { ok: true };
  }

  /** Nội dung file sao lưu tài khoản quản trị (khóa bí mật vẫn mã hóa bằng mật khẩu). */
  adminBackup(): AdminFile | null {
    return this.adminKey && this.admin ? { ...this.admin } : null;
  }

  /** Nhận file sao lưu (của app này hoặc của AI Studio PCGX): kiểm mật khẩu trước, máy đã có tài khoản quản trị thì không ghi đè. */
  async importAdmin(content: unknown, password: unknown): Promise<AdminResult> {
    if (this.admin) return { ok: false, error: 'Máy này đã có tài khoản quản trị, ứng dụng không ghi đè.' };
    const file = asAdminFile(content);
    if (!file) return { ok: false, error: 'File này không phải file quản trị của Content Checker PCGX hay AI Studio PCGX.' };
    if (typeof password !== 'string' || !password) return { ok: false, error: 'Anh nhập mật khẩu quản trị của file đó.' };
    const wait = this.tooMany();
    if (wait) return wait;
    const key = unlockPrivateKey(file, password);
    if (!key) {
      this.failed();
      return { ok: false, error: 'Sai mật khẩu hoặc file hỏng.' };
    }
    await writeJsonAtomic(this.adminFile, file);
    this.admin = file;
    this.adminKey = key;
    return { ok: true };
  }
}
