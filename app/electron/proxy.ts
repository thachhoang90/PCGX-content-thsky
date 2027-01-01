/**
 * Proxy cho mạng cơ quan (bản 1.0.6).
 *
 * Dùng khi mạng nội bộ bắt mọi kết nối ra ngoài đi qua proxy. Danh sách nhiều proxy là danh sách dự phòng:
 * Chromium dùng proxy đầu tiên, chỉ chuyển sang proxy sau khi proxy trước không kết nối được.
 * Không xoay vòng proxy theo từng lượt tìm, không dùng để vượt kiểm tra chống máy tự động của công cụ tìm kiếm.
 *
 * Tắt công tắc thì ứng dụng dùng cài đặt proxy của Windows như trước.
 * Mật khẩu proxy (nếu có) được mã hóa bằng tài khoản Windows qua safeStorage.
 */
import { app, net, safeStorage, session, type Session } from 'electron';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MASK, cleanBypass, credKey, label, parseProxy, proxyRules, rule, type ProxyConfig, type ProxyEntry } from './proxyRules';

export { parseProxy, proxyRules, type ProxyConfig, type ProxyEntry };

export interface ProxyView {
  config: ProxyConfig;
  /** Mật khẩu được lưu mã hóa được hay không (máy không hỗ trợ thì lưu thường và báo) */
  encrypted: boolean;
  /** Dòng không đọc được */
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

const DEFAULT: ProxyConfig = { enabled: false, list: [], fallbackDirect: false, bypass: '<local>' };
const file = () => path.join(app.getPath('userData'), 'proxy.bin');
let current: ProxyConfig = { ...DEFAULT };
let creds = new Map<string, { user: string; pass: string }>();
let encrypted = true;

async function applyTo(ses: Session, cfg: ProxyConfig) {
  const rules = cfg.enabled ? proxyRules(cfg) : '';
  if (!cfg.enabled || !rules) await ses.setProxy({ mode: 'system' });
  else await ses.setProxy({ mode: 'fixed_servers', proxyRules: rules, proxyBypassRules: cleanBypass(cfg.bypass) });
  await ses.closeAllConnections().catch(() => undefined);
}

function rebuildCreds(cfg: ProxyConfig) {
  creds = new Map();
  for (const line of cfg.list) {
    const p = parseProxy(line);
    if (p && p.user) creds.set(credKey(p.host, p.port), { user: p.user, pass: p.pass });
  }
}

export async function loadProxy(): Promise<void> {
  try {
    const buf = await readFile(file());
    let json: string;
    if (buf[0] === 0x7b) {
      json = buf.toString('utf8');
      encrypted = false;
    } else json = safeStorage.decryptString(buf);
    const c = JSON.parse(json) as Partial<ProxyConfig>;
    current = {
      enabled: !!c.enabled,
      list: Array.isArray(c.list) ? c.list.map(String).slice(0, 50) : [],
      fallbackDirect: !!c.fallbackDirect,
      bypass: typeof c.bypass === 'string' ? c.bypass : DEFAULT.bypass,
    };
  } catch {
    current = { ...DEFAULT };
  }
  rebuildCreds(current);
  await applyTo(session.defaultSession, current).catch((e) => console.error('Proxy:', (e as Error).message));
}

async function saveProxy() {
  const json = JSON.stringify(current);
  if (safeStorage.isEncryptionAvailable()) {
    await writeFile(file(), safeStorage.encryptString(json));
    encrypted = true;
  } else {
    await writeFile(file(), json, 'utf8');
    encrypted = false;
  }
}

export function proxyView(): ProxyView {
  const invalid = current.list.filter((l) => !parseProxy(l));
  const view: ProxyConfig = {
    ...current,
    list: current.list.map((l) => {
      const p = parseProxy(l);
      return p ? label(p) : l;
    }),
  };
  return { config: view, encrypted, invalid, active: current.enabled ? proxyRules(current) || 'system' : 'system' };
}

/**
 * Lưu cài đặt. Dòng nào giao diện gửi lại với mật khẩu che (••••) thì giữ mật khẩu đã lưu của đúng proxy đó.
 */
export async function setProxy(patch: Partial<ProxyConfig>): Promise<ProxyView & { error?: string }> {
  const next: ProxyConfig = { ...current };
  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
  if (typeof patch.fallbackDirect === 'boolean') next.fallbackDirect = patch.fallbackDirect;
  if (typeof patch.bypass === 'string') next.bypass = patch.bypass.slice(0, 1000);
  if (Array.isArray(patch.list)) {
    const lines = patch.list.map((x) => String(x).trim()).filter(Boolean).slice(0, 50);
    next.list = lines.map((line) => {
      if (!line.includes(MASK)) return line;
      const p = parseProxy(line.replace(MASK, 'x'));
      const old = p ? creds.get(credKey(p.host, p.port)) : undefined;
      if (!p || !old || old.user !== p.user) return line.replace(`:${MASK}`, '');
      return `${p.scheme}://${encodeURIComponent(old.user)}:${encodeURIComponent(old.pass)}@${p.host}:${p.port}`;
    });
  }
  if (next.enabled && !proxyRules(next)) return { ...proxyView(), error: 'Chưa có proxy hợp lệ nào. Mỗi dòng dạng máy:cổng, ví dụ 10.0.0.1:3128.' };
  current = next;
  rebuildCreds(current);
  await saveProxy();
  await applyTo(session.defaultSession, current);
  return proxyView();
}

/** Trả mật khẩu cho proxy đang dùng khi proxy hỏi (chỉ khi là proxy, đúng máy và cổng đã nhập). */
export function proxyCredentials(info: { isProxy: boolean; host: string; port: number }): { user: string; pass: string } | null {
  if (!info.isProxy) return null;
  return creds.get(credKey(info.host, info.port)) ?? null;
}

export interface NetResponse {
  status: number;
  contentType: string;
  finalUrl: string;
  body: Buffer;
  tooLarge?: boolean;
}

/**
 * Gửi yêu cầu qua mạng của Chromium (theo proxy đã đặt), trả mật khẩu khi proxy hỏi,
 * tự theo chuyển hướng nhưng kiểm từng địa chỉ bằng allowUrl.
 */
export function netRequest(
  url: string,
  opts: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs: number;
    maxBytes: number;
    allowUrl?: (u: URL) => boolean;
    ses?: Session;
    maxRedirects?: number;
  },
): Promise<NetResponse> {
  return new Promise((resolve, reject) => {
    let finalUrl = url;
    let redirects = 0;
    let done = false;
    const req = net.request({ url, method: opts.method ?? 'GET', redirect: 'manual', session: opts.ses ?? session.defaultSession, useSessionCookies: false });
    const finish = (err: Error | null, res?: NetResponse) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(res!);
    };
    const timer = setTimeout(() => {
      req.abort();
      finish(new Error('timeout'));
    }, opts.timeoutMs);
    for (const [k, v] of Object.entries(opts.headers ?? {})) req.setHeader(k, v);
    req.on('login', (info, callback) => {
      const c = proxyCredentials(info);
      if (c) callback(c.user, c.pass);
      else callback();
    });
    req.on('redirect', (_status, _method, redirectUrl) => {
      let next: URL;
      try {
        next = new URL(redirectUrl, finalUrl);
      } catch {
        req.abort();
        return finish(new Error('bad_redirect'));
      }
      if (++redirects > (opts.maxRedirects ?? 5) || !['http:', 'https:'].includes(next.protocol) || (opts.allowUrl && !opts.allowUrl(next))) {
        req.abort();
        return finish(new Error('blocked'));
      }
      finalUrl = next.toString();
      req.followRedirect();
    });
    req.on('response', (res) => {
      const chunks: Buffer[] = [];
      let total = 0;
      const ct = res.headers['content-type'];
      const contentType = Array.isArray(ct) ? ct[0] : ct || '';
      res.on('data', (c: Buffer) => {
        total += c.length;
        if (total > opts.maxBytes) {
          req.abort();
          finish(null, { status: 413, contentType, finalUrl, body: Buffer.alloc(0), tooLarge: true });
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => finish(null, { status: res.statusCode, contentType, finalUrl, body: Buffer.concat(chunks) }));
      res.on('error', (e: Error) => finish(e));
    });
    req.on('error', (e) => finish(e));
    req.on('abort', () => finish(new Error('aborted')));
    if (opts.body !== undefined && opts.method === 'POST') req.write(opts.body);
    req.end();
  });
}

const TEST_URL = 'https://www.gstatic.com/generate_204';

/** Kiểm tra từng proxy trong danh sách (mỗi proxy một phiên mạng tạm, không đụng cài đặt đang dùng). */
export async function testProxies(lines?: string[]): Promise<ProxyTestResult[]> {
  const list = (lines && lines.length ? lines : current.list).slice(0, 20);
  const out: ProxyTestResult[] = [];
  for (const raw of list) {
    const masked = raw.includes(MASK);
    let p = parseProxy(masked ? raw.replace(MASK, 'x') : raw);
    if (p && masked) {
      const old = creds.get(credKey(p.host, p.port));
      p = old && old.user === p.user ? { ...p, pass: old.pass } : { ...p, pass: '' };
    }
    if (!p) {
      out.push({ proxy: raw, ok: false, ms: 0, status: 0, error: 'Sai dạng. Dùng máy:cổng, ví dụ 10.0.0.1:3128' });
      continue;
    }
    const ses = session.fromPartition(`qdv-proxy-test-${Date.now()}-${out.length}`, { cache: false });
    await ses.setProxy({ mode: 'fixed_servers', proxyRules: rule(p) });
    const t0 = Date.now();
    const entry = p;
    const saved = creds;
    try {
      // mật khẩu của proxy đang thử (có thể chưa lưu)
      creds = new Map(saved);
      if (entry.user) creds.set(credKey(entry.host, entry.port), { user: entry.user, pass: entry.pass });
      const r = await netRequest(TEST_URL, { timeoutMs: 12_000, maxBytes: 64_000, ses });
      out.push({ proxy: label(entry), ok: r.status >= 200 && r.status < 400, ms: Date.now() - t0, status: r.status, error: r.status === 407 ? 'Proxy đòi đăng nhập: kiểm tra tên và mật khẩu' : undefined });
    } catch (e) {
      out.push({ proxy: label(entry), ok: false, ms: Date.now() - t0, status: 0, error: friendly((e as Error).message) });
    } finally {
      creds = saved;
      ses.closeAllConnections().catch(() => undefined);
    }
  }
  return out;
}

function friendly(msg: string): string {
  if (/timeout/i.test(msg)) return 'Quá 12 giây không phản hồi';
  if (/PROXY_CONNECTION_FAILED|CONNECTION_REFUSED/i.test(msg)) return 'Không kết nối được proxy (sai địa chỉ hoặc cổng)';
  if (/NAME_NOT_RESOLVED/i.test(msg)) return 'Không tìm thấy tên máy proxy';
  if (/PROXY_AUTH|407/i.test(msg)) return 'Proxy từ chối tên hoặc mật khẩu';
  if (/TUNNEL|SOCKS/i.test(msg)) return 'Proxy không cho đi tiếp ra mạng';
  return msg.slice(0, 160);
}

export async function clearProxyFile() {
  await rm(file(), { force: true });
}
