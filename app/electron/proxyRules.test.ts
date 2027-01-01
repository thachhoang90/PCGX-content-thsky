import { describe, expect, it } from 'vitest';
import { cleanBypass, label, parseProxy, proxyRules } from './proxyRules';

describe('proxy mạng cơ quan (1.0.6)', () => {
  it('đọc các dạng proxy thường gặp', () => {
    expect(parseProxy('10.0.0.1:3128')).toEqual({ scheme: 'http', host: '10.0.0.1', port: 3128, user: '', pass: '' });
    expect(parseProxy('socks5://10.0.0.2:1080')?.scheme).toBe('socks5');
    expect(parseProxy('socks://proxy:1080')?.scheme).toBe('socks5');
    expect(parseProxy('https://Proxy.CoQuan.vn:8443/')?.host).toBe('proxy.coquan.vn');
    const p = parseProxy('http://nv%40bv:m%E1%BA%ADt:kh%E1%BA%A9u@proxy.coquan.vn:8080');
    expect(p?.user).toBe('nv@bv');
    expect(p?.pass).toBe('mật:khẩu');
  });

  it('từ chối dòng sai dạng', () => {
    for (const bad of ['', 'proxy', 'proxy:0', 'proxy:70000', 'ftp://x:21', 'http://a b:80', 'x:80; rm -rf', 'http://x:80/path']) expect(parseProxy(bad)).toBeNull();
  });

  it('quy tắc Chromium: danh sách dự phòng theo thứ tự, không kèm mật khẩu', () => {
    const rules = proxyRules({ enabled: true, list: ['10.0.0.1:3128', 'bad line', 'socks5://u:p@10.0.0.2:1080'], fallbackDirect: false, bypass: '' });
    expect(rules).toBe('http://10.0.0.1:3128,socks5://10.0.0.2:1080');
    expect(rules).not.toContain('u:p');
    expect(proxyRules({ enabled: true, list: ['10.0.0.1:3128'], fallbackDirect: true, bypass: '' })).toBe('http://10.0.0.1:3128,direct://');
  });

  it('hiện mật khẩu dạng che khi trả về giao diện', () => {
    expect(label(parseProxy('http://nv:secret@10.0.0.1:3128')!)).toBe('http://nv:••••@10.0.0.1:3128');
    expect(label(parseProxy('10.0.0.1:3128')!)).toBe('http://10.0.0.1:3128');
  });

  it('danh sách bỏ qua proxy chỉ giữ mục hợp lệ', () => {
    expect(cleanBypass('<local>, *.coquan.vn;10.0.0.0/8')).toBe('<local>,*.coquan.vn,10.0.0.0/8');
    expect(cleanBypass('')).toBe('<local>');
    expect(cleanBypass('a"b')).toBe('<local>');
  });
});
