#!/usr/bin/env node
/**
 * Tạo tài khoản quản trị đầu tiên.
 *   npm -w worker run create-admin -- --username thach            (cơ sở dữ liệu trên Cloudflare)
 *   npm -w worker run create-admin -- --username thach --local    (cơ sở dữ liệu chạy thử trên máy)
 * Mật khẩu được hỏi khi chạy, không hiện trên màn hình, chỉ gửi bản băm lên D1.
 * Biến môi trường QDV_ADMIN_PASSWORD dùng cho chạy tự động (kiểm thử).
 */
import { webcrypto as crypto } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import readline from 'node:readline';

const args = process.argv.slice(2);
const arg = (k) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const username = arg('--username');
const local = args.includes('--local');
const displayName = arg('--name') ?? '';
if (!username || !/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
  console.error('Cần --username gồm 3 đến 32 ký tự: chữ không dấu, số, dấu chấm, gạch dưới, gạch ngang');
  process.exit(1);
}

function askHidden(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.includes(q)) process.stdout.write(s);
    };
    rl.question(q, (a) => {
      rl.close();
      process.stdout.write('\n');
      resolve(a);
    });
  });
}

const b64url = (u8) => Buffer.from(u8).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let password = process.env.QDV_ADMIN_PASSWORD;
if (!password) {
  password = await askHidden('Mật khẩu quản trị (ít nhất 8 ký tự): ');
  const again = await askHidden('Nhập lại mật khẩu: ');
  if (again !== password) {
    console.error('Hai lần nhập không khớp.');
    process.exit(1);
  }
}
if (password.length < 8) {
  console.error('Mật khẩu cần ít nhất 8 ký tự.');
  process.exit(1);
}

const ITER = 100000;
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256);
const esc = (s) => `'${String(s).replace(/'/g, "''")}'`;
const t = Date.now();
const sql = `INSERT INTO users (username, display_name, role, pass_hash, pass_salt, pass_iter, monthly_quota, allowed_modes, created_at, updated_at)
VALUES (${esc(username)}, ${esc(displayName)}, 'admin', ${esc(b64url(new Uint8Array(bits)))}, ${esc(b64url(salt))}, ${ITER}, NULL, 'fast,standard,deep', ${t}, ${t})
ON CONFLICT(username) DO UPDATE SET role='admin', pass_hash=excluded.pass_hash, pass_salt=excluded.pass_salt, pass_iter=excluded.pass_iter, status='active', failed_attempts=0, locked_until=NULL, token_version=token_version+1, updated_at=excluded.updated_at;`;

const dir = mkdtempSync(join(tmpdir(), 'qdv-'));
const file = join(dir, 'admin.sql');
writeFileSync(file, sql);
const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'qdv', local ? '--local' : '--remote', `--file=${file}`, '--yes'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
rmSync(dir, { recursive: true, force: true });
if (r.status !== 0) process.exit(r.status ?? 1);
console.log(`Đã tạo (hoặc đặt lại) tài khoản quản trị "${username}".`);
