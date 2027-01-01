/** Phần thuần của cài đặt proxy (đọc dòng proxy, lập quy tắc cho Chromium), tách riêng để kiểm thử không cần Electron. */

export const MASK = '••••';

export interface ProxyConfig {
  enabled: boolean;
  /** Mỗi dòng một proxy: [giao thức://][tên:mật khẩu@]máy:cổng */
  list: string[];
  /** Mọi proxy đều không kết nối được thì đi thẳng ra mạng */
  fallbackDirect: boolean;
  /** Địa chỉ không đi qua proxy, cách nhau bằng dấu phẩy. Mặc định: máy nội bộ */
  bypass: string;
}

export interface ProxyEntry {
  scheme: 'http' | 'https' | 'socks4' | 'socks5';
  host: string;
  port: number;
  user: string;
  pass: string;
}

/** Đọc một dòng proxy. Trả về null nếu sai dạng. */
export function parseProxy(raw: string): ProxyEntry | null {
  const s = raw.trim();
  if (!s) return null;
  const m = /^(?:(https?|socks4|socks5|socks):\/\/)?(?:([^:@\s/]*)(?::([^@\s]*))?@)?(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})\/?$/.exec(s);
  if (!m) return null;
  const port = Number(m[5]);
  if (!port || port > 65535) return null;
  let scheme = (m[1] || 'http').toLowerCase();
  if (scheme === 'socks') scheme = 'socks5';
  let user = m[2] ?? '';
  let pass = m[3] ?? '';
  try {
    user = decodeURIComponent(user);
    pass = decodeURIComponent(pass);
  } catch {
    return null;
  }
  return { scheme: scheme as ProxyEntry['scheme'], host: m[4].toLowerCase(), port, user, pass };
}

export const rule = (p: ProxyEntry) => `${p.scheme}://${p.host}:${p.port}`;
export const label = (p: ProxyEntry) => `${p.scheme}://${p.user ? `${encodeURIComponent(p.user)}${p.pass ? ':' + MASK : ''}@` : ''}${p.host}:${p.port}`;
export const credKey = (host: string, port: number) => `${host.toLowerCase().replace(/^\[|\]$/g, '')}:${port}`;

/** Quy tắc proxy của Chromium: danh sách dự phòng, thêm direct:// nếu cho đi thẳng khi mọi proxy lỗi. */
export function proxyRules(cfg: ProxyConfig): string {
  const parts = cfg.list.map(parseProxy).filter((p): p is ProxyEntry => !!p).map(rule);
  if (cfg.fallbackDirect) parts.push('direct://');
  return parts.join(',');
}

export function cleanBypass(s: string): string {
  const items = String(s || '')
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter((x) => /^(<local>|<-loopback>|[*A-Za-z0-9.:\-[\]/]+)$/.test(x))
    .slice(0, 50);
  return items.length ? items.join(',') : '<local>';
}

