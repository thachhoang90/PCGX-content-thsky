/**
 * Máy chủ nhỏ của ứng dụng Quét đạo văn (Cloudflare Workers + D1).
 *
 * Việc của máy chủ: đăng nhập, kiểm hạn mức, giữ khóa API, chuyển truy vấn tìm kiếm, bộ nhớ đệm,
 * ghi nhật ký dùng. Không nhận, không lưu toàn văn tài liệu.
 */
import { PBKDF2_ITER, hashPassword, sha256Hex, signSession, timingSafeEqual, verifySession } from './crypto';
import { ProviderError, providerFor, providerStatus, type ProviderEnv, type SearchHit } from './providers';
import { LlmError, confirmPairs, listModels, llmStatus, ocrImage, pickQueries, styleReview, type LlmEnv } from './llm';

export interface Env extends ProviderEnv, LlmEnv {
  DB: D1Database;
  SESSION_SECRET: string;
  CACHE_DAYS?: string;
  PRICE_GOOGLE?: string;
  PRICE_BING?: string;
  MAX_BATCH?: string;
}

const VERSION = '0.1.0';
const SESSION_DAYS = 7;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const MODES = ['fast', 'standard', 'deep'] as const;

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'user';
  pass_hash: string;
  pass_salt: string;
  pass_iter: number;
  monthly_quota: number | null;
  allowed_modes: string;
  status: 'active' | 'locked';
  failed_attempts: number;
  locked_until: number | null;
  token_version: number;
  created_at: number;
  updated_at: number;
  last_login_at: number | null;
}

class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-QDV-Token',
  'Access-Control-Max-Age': '86400',
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...extra },
  });
}

const month = (ts = Date.now()) => new Date(ts).toISOString().slice(0, 7);
const now = () => Date.now();

async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'bad_json', 'Dữ liệu gửi lên không hợp lệ');
  }
}

function publicUser(u: UserRow) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    role: u.role,
    monthlyQuota: u.monthly_quota,
    allowedModes: u.allowed_modes.split(',').filter(Boolean),
    status: u.status,
    createdAt: u.created_at,
    lastLoginAt: u.last_login_at,
  };
}

async function usedThisMonth(env: Env, userId: number): Promise<number> {
  const r = await env.DB.prepare("SELECT COALESCE(SUM(billed),0) AS n FROM usage WHERE user_id = ? AND month = ? AND kind = 'search'")
    .bind(userId, month())
    .first<{ n: number }>();
  return r?.n ?? 0;
}

async function authUser(req: Request, env: Env): Promise<UserRow> {
  const h = req.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : req.headers.get('X-QDV-Token') || '';
  if (!token) throw new HttpError(401, 'unauthorized', 'Chưa đăng nhập');
  const claims = await verifySession(token, env.SESSION_SECRET);
  if (!claims) throw new HttpError(401, 'unauthorized', 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại');
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(claims.uid).first<UserRow>();
  if (!u || u.token_version !== claims.ver) throw new HttpError(401, 'unauthorized', 'Phiên đăng nhập không còn hiệu lực');
  if (u.status !== 'active') throw new HttpError(403, 'locked', 'Tài khoản đã bị khóa, hãy liên hệ quản trị viên');
  return u;
}

function requireAdmin(u: UserRow) {
  if (u.role !== 'admin') throw new HttpError(403, 'forbidden', 'Chỉ quản trị viên mới làm được việc này');
}

function validUsername(s: unknown): s is string {
  return typeof s === 'string' && /^[a-zA-Z0-9._-]{3,32}$/.test(s);
}

function validPassword(s: unknown): s is string {
  return typeof s === 'string' && s.length >= 8 && s.length <= 128;
}

function normModes(m: unknown): string {
  const arr = Array.isArray(m) ? m : typeof m === 'string' ? m.split(',') : [];
  const ok = arr.filter((x): x is (typeof MODES)[number] => (MODES as readonly string[]).includes(String(x)));
  if (!ok.length) throw new HttpError(400, 'bad_modes', 'Cần cho phép ít nhất một chế độ quét');
  return [...new Set(ok)].join(',');
}

function normQuota(q: unknown): number | null {
  if (q === null || q === undefined || q === '') return null;
  const n = Number(q);
  if (!Number.isInteger(n) || n < 0 || n > 10_000_000) throw new HttpError(400, 'bad_quota', 'Hạn mức không hợp lệ');
  return n;
}

// ---------------------------------------------------------------- đăng nhập

async function login(req: Request, env: Env) {
  const { username, password } = await body<{ username?: string; password?: string }>(req);
  if (typeof username !== 'string' || typeof password !== 'string') throw new HttpError(400, 'bad_request', 'Thiếu tên đăng nhập hoặc mật khẩu');
  const u = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username.trim()).first<UserRow>();
  const generic = new HttpError(401, 'bad_credentials', 'Tên đăng nhập hoặc mật khẩu không đúng');
  if (!u) {
    // vẫn băm để thời gian phản hồi không lộ tài khoản có tồn tại hay không
    await hashPassword(password, 'AAAAAAAAAAAAAAAAAAAAAA');
    throw generic;
  }
  if (u.locked_until && u.locked_until > now()) {
    const mins = Math.ceil((u.locked_until - now()) / 60000);
    throw new HttpError(429, 'temp_locked', `Nhập sai quá ${MAX_FAILED} lần. Thử lại sau ${mins} phút.`);
  }
  const { hash } = await hashPassword(password, u.pass_salt, u.pass_iter);
  if (!timingSafeEqual(hash, u.pass_hash)) {
    const fails = u.failed_attempts + 1;
    const lock = fails >= MAX_FAILED ? now() + LOCK_MINUTES * 60000 : null;
    await env.DB.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?')
      .bind(lock ? 0 : fails, lock, u.id)
      .run();
    throw generic;
  }
  if (u.status !== 'active') throw new HttpError(403, 'locked', 'Tài khoản đã bị khóa, hãy liên hệ quản trị viên');
  await env.DB.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?').bind(now(), u.id).run();
  const token = await signSession({ uid: u.id, ver: u.token_version, exp: Math.floor(now() / 1000) + SESSION_DAYS * 86400 }, env.SESSION_SECRET);
  return json({ token, user: publicUser(u), expiresInDays: SESSION_DAYS });
}

async function me(u: UserRow, env: Env) {
  const used = await usedThisMonth(env, u.id);
  const ex = await env.DB.prepare("SELECT value FROM settings WHERE key = 'exclusions'").first<{ value: string }>();
  return json({
    user: publicUser(u),
    usage: { month: month(), used, remaining: u.monthly_quota === null ? null : Math.max(0, u.monthly_quota - used) },
    exclusions: ex ? (JSON.parse(ex.value) as string[]) : [],
    providers: providerStatus(env),
    llm: llmStatus(env),
    serverVersion: VERSION,
  });
}

async function changePassword(req: Request, u: UserRow, env: Env) {
  const { oldPassword, newPassword } = await body<{ oldPassword?: string; newPassword?: string }>(req);
  if (typeof oldPassword !== 'string' || !validPassword(newPassword)) throw new HttpError(400, 'bad_password', 'Mật khẩu mới cần từ 8 ký tự');
  const { hash } = await hashPassword(oldPassword, u.pass_salt, u.pass_iter);
  if (!timingSafeEqual(hash, u.pass_hash)) throw new HttpError(400, 'bad_credentials', 'Mật khẩu hiện tại không đúng');
  const h = await hashPassword(newPassword);
  await env.DB.prepare('UPDATE users SET pass_hash = ?, pass_salt = ?, pass_iter = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?')
    .bind(h.hash, h.salt, h.iter, now(), u.id)
    .run();
  return json({ ok: true });
}

// ---------------------------------------------------------------- tìm kiếm

function cacheKeyText(engine: string, q: string) {
  return `${engine}|${q.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()}`;
}

async function search(req: Request, u: UserRow, env: Env) {
  const b = await body<{ engine?: string; queries?: unknown; mode?: string; scanId?: string }>(req);
  const engine = b.engine === 'bing' ? 'bing' : b.engine === 'google' ? 'google' : null;
  if (!engine) throw new HttpError(400, 'bad_engine', 'Công cụ tìm kiếm không hợp lệ');
  const maxBatch = Number(env.MAX_BATCH || 10);
  if (!Array.isArray(b.queries) || !b.queries.length || b.queries.length > maxBatch) throw new HttpError(400, 'bad_queries', `Mỗi lần gửi từ 1 đến ${maxBatch} truy vấn`);
  const queries = b.queries.map((q) => String(q).slice(0, 300));
  const mode = b.mode && (MODES as readonly string[]).includes(b.mode) ? b.mode : 'standard';
  if (!u.allowed_modes.split(',').includes(mode)) throw new HttpError(403, 'mode_not_allowed', 'Tài khoản không được dùng chế độ quét này');

  const ttl = Number(env.CACHE_DAYS || 30) * 86400000;
  const keys = await Promise.all(queries.map((q) => sha256Hex(cacheKeyText(engine, q))));
  const cachedRows = new Map<string, SearchHit[]>();
  const placeholders = keys.map(() => '?').join(',');
  const rows = await env.DB.prepare(`SELECT key, results, created_at FROM search_cache WHERE key IN (${placeholders})`)
    .bind(...keys)
    .all<{ key: string; results: string; created_at: number }>();
  for (const r of rows.results ?? []) if (now() - r.created_at < ttl) cachedRows.set(r.key, JSON.parse(r.results));

  const missIdx = queries.map((_, i) => i).filter((i) => !cachedRows.has(keys[i]));
  if (u.monthly_quota !== null && missIdx.length) {
    const used = await usedThisMonth(env, u.id);
    if (used + missIdx.length > u.monthly_quota) {
      throw new HttpError(429, 'quota_exceeded', `Đã hết hạn mức tháng này (${used}/${u.monthly_quota} lượt). Liên hệ quản trị viên để tăng hạn mức.`);
    }
  }

  const provider = providerFor(env, engine);
  const results: SearchHit[][] = queries.map((_, i) => cachedRows.get(keys[i]) ?? []);
  let failed = 0;
  const failedSet = new Set<number>();
  let lastError: ProviderError | null = null;
  await Promise.all(
    missIdx.map(async (i) => {
      try {
        results[i] = await provider(env, queries[i]);
      } catch (e) {
        failed++;
        failedSet.add(i);
        lastError = e instanceof ProviderError ? e : new ProviderError(String(e));
        results[i] = [];
      }
    }),
  );
  if (failed === missIdx.length && missIdx.length && lastError) {
    const err = lastError as ProviderError;
    throw new HttpError(err.status, 'provider_error', err.message);
  }
  const billed = missIdx.length - failed;
  const okIdx = missIdx.filter((i) => !failedSet.has(i));
  const stmts = okIdx.map((i) =>
    env.DB.prepare('INSERT OR REPLACE INTO search_cache (key, engine, results, created_at) VALUES (?, ?, ?, ?)').bind(
      keys[i],
      engine,
      JSON.stringify(results[i]),
      now(),
    ),
  );
  const price = Number(engine === 'google' ? env.PRICE_GOOGLE || 0.001 : env.PRICE_BING || 0.002);
  stmts.push(
    env.DB.prepare('INSERT INTO usage (user_id, ts, month, kind, engine, scan_id, billed, cached, cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(
      u.id,
      now(),
      month(),
      'search',
      engine,
      typeof b.scanId === 'string' ? b.scanId.slice(0, 64) : null,
      billed,
      queries.length - missIdx.length,
      billed * price,
    ),
  );
  await env.DB.batch(stmts);
  return json({ results, billed, cached: queries.length - missIdx.length, failed });
}

// ---------------------------------------------------------------- tải trang hộ bản web

const MAX_PAGE_BYTES = 6 * 1024 * 1024;

function blockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224) return true;
  }
  if (h.includes(':')) return true; // không tải qua địa chỉ IPv6 thô
  return false;
}

async function fetchPage(req: Request, env: Env) {
  const { url } = await body<{ url?: string }>(req);
  let target: URL;
  try {
    target = new URL(String(url));
  } catch {
    throw new HttpError(400, 'bad_url', 'Địa chỉ không hợp lệ');
  }
  for (let hop = 0; hop < 6; hop++) {
    if (!['http:', 'https:'].includes(target.protocol) || blockedHost(target.hostname) || (target.port && !['80', '443'].includes(target.port))) {
      throw new HttpError(400, 'bad_url', 'Không tải địa chỉ này');
    }
    let res: Response;
    try {
      res = await fetch(target.toString(), {
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; QuetDaoVan/0.1; +plagiarism-check)',
        Accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5',
        'Accept-Language': 'vi,en;q=0.5',
      },
    });
    } catch {
      return json({ error: 'fetch_failed', status: 0 }, 502);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      target = new URL(res.headers.get('location')!, target);
      continue;
    }
    if (!res.ok || !res.body) return json({ error: 'fetch_failed', status: res.status }, 502);
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_PAGE_BYTES) return json({ error: 'too_large' }, 413);
    // đọc tối đa MAX_PAGE_BYTES
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PAGE_BYTES) {
        await reader.cancel();
        return json({ error: 'too_large' }, 413);
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.byteLength;
    }
    return new Response(out, {
      status: 200,
      headers: { ...CORS, 'Content-Type': res.headers.get('content-type') || 'application/octet-stream', 'X-Final-Url': target.toString(), 'Access-Control-Expose-Headers': 'X-Final-Url' },
    });
  }
  return json({ error: 'too_many_redirects' }, 502);
}

// ---------------------------------------------------------------- mô hình chữ (KingOfAPI)

async function logLlm(env: Env, u: UserRow, r: { tokensIn: number; tokensOut: number; cost: number }, scanId?: unknown) {
  await env.DB.prepare('INSERT INTO usage (user_id, ts, month, kind, engine, scan_id, billed, cached, tokens, cost_usd) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?)')
    .bind(u.id, now(), month(), 'llm', 'model', typeof scanId === 'string' ? scanId.slice(0, 64) : null, r.tokensIn + r.tokensOut, r.cost)
    .run();
}

async function llmConfirm(req: Request, u: UserRow, env: Env) {
  const b = await body<{ pairs?: unknown; scanId?: string }>(req);
  if (!Array.isArray(b.pairs) || !b.pairs.length || b.pairs.length > 10) throw new HttpError(400, 'bad_pairs', 'Mỗi lần gửi từ 1 đến 10 cặp câu');
  const pairs = b.pairs.map((p) => ({ a: String((p as { a?: unknown }).a ?? ''), b: String((p as { b?: unknown }).b ?? '') }));
  const r = await confirmPairs(env, pairs);
  await logLlm(env, u, r, b.scanId);
  return json({ same: r.same });
}

async function llmOcr(req: Request, u: UserRow, env: Env) {
  const b = await body<{ image?: string }>(req);
  if (typeof b.image !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(b.image) || b.image.length > 6_000_000)
    throw new HttpError(400, 'bad_image', 'Ảnh không hợp lệ hoặc quá lớn');
  const r = await ocrImage(env, b.image);
  await logLlm(env, u, r);
  return json({ text: r.text });
}

async function llmQueries(req: Request, u: UserRow, env: Env) {
  const b = await body<{ sentences?: unknown; scanId?: string }>(req);
  if (!Array.isArray(b.sentences) || !b.sentences.length || b.sentences.length > 30) throw new HttpError(400, 'bad_sentences', 'Mỗi lần gửi từ 1 đến 30 câu');
  const r = await pickQueries(env, b.sentences.map((x) => String(x)));
  await logLlm(env, u, r, b.scanId);
  return json({ picks: r.picks });
}

async function llmStyle(req: Request, u: UserRow, env: Env) {
  const b = await body<{ text?: string }>(req);
  if (typeof b.text !== 'string' || b.text.trim().length < 50) throw new HttpError(400, 'bad_text', 'Văn bản quá ngắn');
  const r = await styleReview(env, b.text);
  await logLlm(env, u, r);
  return json({ review: r.text });
}

// ---------------------------------------------------------------- quản trị

async function adminListUsers(env: Env) {
  const rows = await env.DB.prepare('SELECT * FROM users ORDER BY role, username').all<UserRow>();
  const usage = await env.DB.prepare("SELECT user_id, SUM(billed) AS used FROM usage WHERE month = ? AND kind = 'search' GROUP BY user_id")
    .bind(month())
    .all<{ user_id: number; used: number }>();
  const used = new Map((usage.results ?? []).map((r) => [r.user_id, r.used]));
  return json({ users: (rows.results ?? []).map((u) => ({ ...publicUser(u), usedThisMonth: used.get(u.id) ?? 0 })) });
}

async function adminCreateUser(req: Request, env: Env) {
  const b = await body<{ username?: string; password?: string; displayName?: string; role?: string; monthlyQuota?: unknown; allowedModes?: unknown }>(req);
  if (!validUsername(b.username)) throw new HttpError(400, 'bad_username', 'Tên đăng nhập gồm 3 đến 32 ký tự: chữ không dấu, số, dấu chấm, gạch dưới, gạch ngang');
  if (!validPassword(b.password)) throw new HttpError(400, 'bad_password', 'Mật khẩu cần từ 8 đến 128 ký tự');
  const role = b.role === 'admin' ? 'admin' : 'user';
  const exists = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(b.username).first();
  if (exists) throw new HttpError(409, 'exists', 'Tên đăng nhập đã có');
  const h = await hashPassword(b.password);
  const t = now();
  const r = await env.DB.prepare(
    'INSERT INTO users (username, display_name, role, pass_hash, pass_salt, pass_iter, monthly_quota, allowed_modes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *',
  )
    .bind(b.username, String(b.displayName ?? '').slice(0, 80), role, h.hash, h.salt, h.iter, normQuota(b.monthlyQuota), normModes(b.allowedModes ?? MODES), t, t)
    .first<UserRow>();
  return json({ user: publicUser(r!) }, 201);
}

async function adminUpdateUser(req: Request, id: number, actor: UserRow, env: Env) {
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
  if (!u) throw new HttpError(404, 'not_found', 'Không tìm thấy tài khoản');
  const b = await body<{ displayName?: string; role?: string; monthlyQuota?: unknown; allowedModes?: unknown; status?: string; password?: string }>(req);
  const sets: string[] = [];
  const vals: unknown[] = [];
  let bump = false;
  if (b.displayName !== undefined) {
    sets.push('display_name = ?');
    vals.push(String(b.displayName).slice(0, 80));
  }
  if (b.role !== undefined) {
    if (!['admin', 'user'].includes(b.role)) throw new HttpError(400, 'bad_role', 'Vai trò không hợp lệ');
    if (u.id === actor.id && b.role !== 'admin') throw new HttpError(400, 'self_demote', 'Không tự bỏ quyền quản trị của chính mình');
    sets.push('role = ?');
    vals.push(b.role);
  }
  if (b.monthlyQuota !== undefined) {
    sets.push('monthly_quota = ?');
    vals.push(normQuota(b.monthlyQuota));
  }
  if (b.allowedModes !== undefined) {
    sets.push('allowed_modes = ?');
    vals.push(normModes(b.allowedModes));
  }
  if (b.status !== undefined) {
    if (!['active', 'locked'].includes(b.status)) throw new HttpError(400, 'bad_status', 'Trạng thái không hợp lệ');
    if (u.id === actor.id && b.status === 'locked') throw new HttpError(400, 'self_lock', 'Không tự khóa tài khoản của chính mình');
    sets.push('status = ?', 'failed_attempts = 0', 'locked_until = NULL');
    vals.push(b.status);
    if (b.status === 'locked') bump = true;
  }
  if (b.password !== undefined) {
    if (!validPassword(b.password)) throw new HttpError(400, 'bad_password', 'Mật khẩu cần từ 8 đến 128 ký tự');
    const h = await hashPassword(b.password);
    sets.push('pass_hash = ?', 'pass_salt = ?', 'pass_iter = ?');
    vals.push(h.hash, h.salt, h.iter);
    bump = true;
  }
  if (!sets.length) throw new HttpError(400, 'nothing', 'Không có gì để cập nhật');
  if (bump) sets.push('token_version = token_version + 1');
  sets.push('updated_at = ?');
  vals.push(now());
  const r = await env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ? RETURNING *`)
    .bind(...vals, id)
    .first<UserRow>();
  return json({ user: publicUser(r!) });
}

async function adminUsage(url: URL, env: Env) {
  const m = url.searchParams.get('month') || month();
  if (!/^\d{4}-\d{2}$/.test(m)) throw new HttpError(400, 'bad_month', 'Tháng không hợp lệ');
  const userId = url.searchParams.get('user');
  const where = userId ? 'u.month = ? AND u.user_id = ?' : 'u.month = ?';
  const binds = userId ? [m, Number(userId)] : [m];
  const summary = await env.DB.prepare(
    `SELECT u.user_id, us.username, u.engine, SUM(u.billed) AS billed, SUM(u.cached) AS cached, SUM(u.cost_usd) AS cost, COUNT(DISTINCT u.scan_id) AS scans
     FROM usage u LEFT JOIN users us ON us.id = u.user_id WHERE ${where} GROUP BY u.user_id, u.engine ORDER BY us.username`,
  )
    .bind(...binds)
    .all();
  const recent = await env.DB.prepare(
    `SELECT u.ts, us.username, u.kind, u.engine, u.scan_id, u.billed, u.cached, u.cost_usd FROM usage u LEFT JOIN users us ON us.id = u.user_id
     WHERE ${where} ORDER BY u.ts DESC LIMIT 500`,
  )
    .bind(...binds)
    .all();
  return json({ month: m, summary: summary.results ?? [], recent: recent.results ?? [] });
}

async function adminGetExclusions(env: Env) {
  const ex = await env.DB.prepare("SELECT value FROM settings WHERE key = 'exclusions'").first<{ value: string }>();
  return json({ exclusions: ex ? JSON.parse(ex.value) : [] });
}

async function adminPutExclusions(req: Request, env: Env) {
  const { exclusions } = await body<{ exclusions?: unknown }>(req);
  if (!Array.isArray(exclusions)) throw new HttpError(400, 'bad_request', 'Danh sách không hợp lệ');
  const clean = [...new Set(exclusions.map((d) => String(d).trim().toLowerCase()).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))].slice(0, 500);
  await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('exclusions', ?)").bind(JSON.stringify(clean)).run();
  return json({ exclusions: clean });
}

async function cleanupCache(env: Env) {
  const ttl = Number(env.CACHE_DAYS || 30) * 86400000;
  await env.DB.prepare('DELETE FROM search_cache WHERE created_at < ?').bind(now() - ttl).run();
}

// ---------------------------------------------------------------- định tuyến

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) throw new HttpError(500, 'not_configured', 'Máy chủ chưa đặt SESSION_SECRET (ít nhất 32 ký tự)');
      if (path === '/' || path === '/health') return json({ ok: true, app: 'quet-dao-van', version: VERSION, providers: providerStatus(env), pbkdf2: PBKDF2_ITER });
      if (path === '/auth/login' && req.method === 'POST') return await login(req, env);

      const u = await authUser(req, env);
      if (path === '/me' && req.method === 'GET') return await me(u, env);
      if (path === '/auth/password' && req.method === 'POST') return await changePassword(req, u, env);
      if (path === '/search' && req.method === 'POST') {
        const res = await search(req, u, env);
        if (Math.random() < 0.02) ctx.waitUntil(cleanupCache(env));
        return res;
      }
      if (path === '/fetch' && req.method === 'POST') return await fetchPage(req, env);
      if (path === '/llm/confirm' && req.method === 'POST') return await llmConfirm(req, u, env);
      if (path === '/llm/ocr' && req.method === 'POST') return await llmOcr(req, u, env);
      if (path === '/llm/queries' && req.method === 'POST') return await llmQueries(req, u, env);
      if (path === '/llm/style' && req.method === 'POST') return await llmStyle(req, u, env);

      if (path.startsWith('/admin/')) {
        requireAdmin(u);
        if (path === '/admin/users' && req.method === 'GET') return await adminListUsers(env);
        if (path === '/admin/users' && req.method === 'POST') return await adminCreateUser(req, env);
        const m = path.match(/^\/admin\/users\/(\d+)$/);
        if (m && req.method === 'PATCH') return await adminUpdateUser(req, Number(m[1]), u, env);
        if (path === '/admin/usage' && req.method === 'GET') return await adminUsage(url, env);
        if (path === '/admin/exclusions' && req.method === 'GET') return await adminGetExclusions(env);
        if (path === '/admin/exclusions' && req.method === 'PUT') return await adminPutExclusions(req, env);
        if (path === '/admin/keys' && req.method === 'GET') return json({ providers: providerStatus(env), llm: llmStatus(env) });
        if (path === '/admin/models' && req.method === 'GET') return json({ models: await listModels(env) });
      }
      throw new HttpError(404, 'not_found', 'Không có đường dẫn này');
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status);
      if (e instanceof LlmError) return json({ error: 'llm_error', message: e.message }, e.status);
      console.error(e);
      return json({ error: 'server_error', message: 'Lỗi máy chủ' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
