import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { decodePayload, encodePayload, formatLicense, splitLicense } from '../../packages/core/src/license';
import { ADMIN_PUBLIC_KEYS, REVOKED_KEY_IDS } from '../src/lib/licenseConfig';
import { checkLicense, LicenseService } from './license';

const dir = () => mkdtemp(path.join(tmpdir(), 'qdv-lic-'));

async function adminWithKey(today = '2026-12-30') {
  const d = await dir();
  const svc = new LicenseService(d, [], [], () => today);
  await svc.load();
  expect((await svc.createAdmin('mat-khau-quan-tri')).ok).toBe(true);
  return { d, svc, pub: svc.adminStatus().publicKey };
}

describe('khóa bản quyền', () => {
  it('đóng gói và đọc lại nội dung khóa, tên tiếng Việt dài không bị cắt giữa chữ', () => {
    const ten = 'Nguyễn Thị Hồng Nhung Phòng Truyền thông Bệnh viện';
    const p = encodePayload({ id: '0a1b2c3d4e', ten, cap: '2026-12-30', han: '2027-06-30' });
    const back = decodePayload(p)!;
    expect(back.id).toBe('0a1b2c3d4e');
    expect(back.cap).toBe('2026-12-30');
    expect(back.han).toBe('2027-06-30');
    expect(ten.startsWith(back.ten)).toBe(true);
    expect(new TextEncoder().encode(back.ten).length).toBeLessThanOrEqual(80);
  });

  it('cấp khóa, kiểm khóa, thu hồi, hết hạn', async () => {
    const { svc, pub } = await adminWithKey();
    const r = await svc.issue({ ten: 'Trần Văn B', han: '2027-01-15', ghi_chu: 'thử' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const k = r.key.khoa;
    expect(k.startsWith('QDV1-')).toBe(true);
    expect(checkLicense(k, [pub], [], '2026-12-30').state).toBe('hop_le');
    // Dán có xuống dòng, chữ thường vẫn nhận
    expect(checkLicense(k.toLowerCase().replace(/-/g, '\n'), [pub], [], '2026-12-30').state).toBe('hop_le');
    expect(checkLicense(k, [pub], [r.key.id], '2026-12-30').state).toBe('thu_hoi');
    expect(checkLicense(k, [pub], [], '2027-01-16').state).toBe('het_han');
    expect(checkLicense(k.slice(0, -3), [pub], [], '2026-12-30').state).not.toBe('hop_le');
    expect(checkLicense('', [pub], [], '2026-12-30').state).toBe('chua_co');
    expect(checkLicense('abc', [pub], [], '2026-12-30').state).toBe('sai_dang');
    // Khóa công khai khác: sai chữ ký
    const other = generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' }).x as string;
    expect(checkLicense(k, [other], [], '2026-12-30').state).toBe('sai_chu_ky');
  });

  it('khóa kiểu AI Studio PCGX (byte đầu 1) không dùng được ở app này', async () => {
    const { svc, pub } = await adminWithKey();
    const backup = svc.adminBackup()!;
    // Ký nội dung kiểu AIS1 bằng chính khóa bí mật của quản trị
    const r = await svc.issue({ ten: 'A', han: '' });
    if (!r.ok) throw new Error('x');
    const parts = splitLicense(r.key.khoa)!;
    const ais = parts.payload.slice();
    ais[0] = 1;
    expect(decodePayload(ais)).toBeNull();
    expect(backup.publicKey).toBe(pub);
  });

  it('kích hoạt lưu khóa, mở lại vẫn nhận; bản không có khóa công khai thì không bắt nhập', async () => {
    const { svc, pub } = await adminWithKey();
    const r = await svc.issue({ ten: 'Người dùng', han: '' });
    if (!r.ok) throw new Error('x');
    const d = await dir();
    const user = new LicenseService(d, [pub], [], () => '2026-12-30');
    await user.load();
    expect(user.status()).toMatchObject({ required: true, state: 'chua_co' });
    expect((await user.activate('QDV1-AAAAA')).ok).toBe(false);
    expect((await user.activate(r.key.khoa)).ok).toBe(true);
    const again = new LicenseService(d, [pub], [], () => '2026-12-30');
    await again.load();
    expect(again.status()).toMatchObject({ required: true, state: 'hop_le', info: { ten: 'Người dùng' } });
    await again.removeLicense();
    expect(again.status().state).toBe('chua_co');
    const free = new LicenseService(await dir(), [], [], () => '2026-12-30');
    await free.load();
    expect(free.status().required).toBe(false);
  });

  it('file quản trị: khóa bí mật mã hóa, sai mật khẩu bị từ chối và tạm khóa, đổi mật khẩu giữ khóa', async () => {
    const { d, svc, pub } = await adminWithKey();
    const raw = await readFile(path.join(d, 'quan-tri.json'), 'utf8');
    expect(raw).not.toMatch(/PRIVATE KEY/);
    expect(JSON.parse(raw).format).toBe('qdv-quan-tri');
    const s2 = new LicenseService(d, [], [], () => '2026-12-30');
    await s2.load();
    expect(s2.adminStatus()).toMatchObject({ exists: true, loggedIn: false, issued: [] });
    for (let i = 0; i < 5; i++) expect(s2.login('sai').ok).toBe(false);
    const locked = s2.login('mat-khau-quan-tri');
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error).toMatch(/chờ/);
    expect(svc.adminStatus().loggedIn).toBe(true);
    expect((await svc.changePassword('mat-khau-quan-tri', 'mat-khau-moi-123')).ok).toBe(true);
    const s3 = new LicenseService(d, [], [], () => '2026-12-30');
    await s3.load();
    expect(s3.login('mat-khau-quan-tri').ok).toBe(false);
    expect(s3.login('mat-khau-moi-123').ok).toBe(true);
    expect(s3.adminStatus().publicKey).toBe(pub);
  });

  it('nhận file quản trị sao lưu, kể cả file của AI Studio PCGX', async () => {
    const { svc, pub } = await adminWithKey();
    const backup = { ...svc.adminBackup()!, format: 'ais-quan-tri' };
    const d = await dir();
    const s2 = new LicenseService(d, [pub], [], () => '2026-12-30');
    await s2.load();
    expect((await s2.importAdmin({ format: 'khac' }, 'x')).ok).toBe(false);
    expect((await s2.importAdmin(backup, 'sai-mat-khau')).ok).toBe(false);
    expect((await s2.importAdmin(backup, 'mat-khau-quan-tri')).ok).toBe(true);
    expect(s2.adminStatus()).toMatchObject({ exists: true, loggedIn: true, publicKey: pub, embedded: true });
    expect(JSON.parse(await readFile(path.join(d, 'quan-tri.json'), 'utf8')).format).toBe('qdv-quan-tri');
    expect((await s2.importAdmin(backup, 'mat-khau-quan-tri')).ok).toBe(false);
  });

  it('chữ ký kiểm được bằng WebCrypto như bản web', async () => {
    const pair = generateKeyPairSync('ed25519');
    const x = pair.publicKey.export({ format: 'jwk' }).x as string;
    const payload = encodePayload({ id: 'ffffffffff', ten: 'Web', cap: '2026-12-30', han: '' });
    const key = formatLicense(payload, sign(null, payload, createPrivateKey(pair.privateKey.export({ format: 'pem', type: 'pkcs8' }))));
    const parts = splitLicense(key)!;
    const raw = Buffer.from(x, 'base64url');
    const ck = await crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'Ed25519' }, ck, parts.signature as BufferSource, parts.payload as BufferSource)).toBe(true);
  });

  it('cấu hình bản dựng chỉ chứa khóa công khai Ed25519 hợp lệ', () => {
    for (const x of ADMIN_PUBLIC_KEYS) expect(Buffer.from(x, 'base64url').length).toBe(32);
    for (const id of REVOKED_KEY_IDS) expect(id).toMatch(/^[0-9a-f]{10}$/);
  });
});
