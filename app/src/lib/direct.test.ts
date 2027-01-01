import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectApi, emptyKeys, parseBrave, stripTags } from './direct';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('Brave Search trong chế độ khóa riêng (1.0.6)', () => {
  it('bỏ thẻ tô đậm và nối đoạn trích thêm', () => {
    expect(stripTags('Trẻ <strong>sốt</strong> &amp; ho')).toBe('Trẻ sốt & ho');
    const hits = parseBrave(
      JSON.stringify({
        web: {
          results: [
            { url: 'https://a.vn/x', title: '<b>A</b>', description: 'mô tả', extra_snippets: ['thêm 1', 'thêm 2'] },
            { url: 'javascript:alert(1)', title: 'x' },
          ],
        },
      }),
    );
    expect(hits).toEqual([{ url: 'https://a.vn/x', title: 'A', snippet: 'mô tả … thêm 1 … thêm 2' }]);
  });

  it('chưa có khóa Serper: báo ProviderError để bộ quét chuyển sang Brave', async () => {
    const api = new DirectApi({ ...emptyKeys(), brave: 'k' });
    await expect(api.search('google', ['"a b c"'], 'fast', 's')).rejects.toMatchObject({ name: 'ProviderError' });
    expect((await api.me()).providers).toMatchObject({ google: false, brave: true });
  });

  it('gọi đúng địa chỉ Brave, không lưu kết quả vào bộ nhớ đệm, đếm lượt riêng', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string> });
      return new Response(JSON.stringify({ web: { results: [{ url: 'https://b.vn/y', title: 'B', description: 'd' }] } }), { status: 200 });
    });
    const api = new DirectApi({ ...emptyKeys(), brave: 'KHOA' });
    const r = await api.search('brave', ['"trẻ sơ sinh cần tiêm"'], 'fast', 's');
    expect(r.results[0][0].url).toBe('https://b.vn/y');
    const u = new URL(calls[0].url);
    expect(u.origin + u.pathname).toBe('https://api.search.brave.com/res/v1/web/search');
    expect(u.searchParams.get('q')).toBe('"trẻ sơ sinh cần tiêm"');
    expect(u.searchParams.get('search_lang')).toBe('vi');
    expect(calls[0].headers['X-Subscription-Token']).toBe('KHOA');
    expect(store.get('qdv.direct.cache.v1')).toBeUndefined();
    expect(JSON.parse(store.get('qdv.direct.usage.v1')!).brave).toBe(1);
    // gọi lại: vẫn gọi Brave (không lấy từ bộ nhớ đệm)
    await api.search('brave', ['"trẻ sơ sinh cần tiêm"'], 'fast', 's');
    expect(calls.length).toBe(2);
  });

  it('Brave không nhận search_lang (422) thì gửi lại không có tham số; hết lượt thì báo rõ', async () => {
    let n = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      n++;
      if (new URL(url).searchParams.has('search_lang')) return new Response('{}', { status: 422 });
      return new Response(JSON.stringify({ web: { results: [] } }), { status: 200 });
    });
    const api = new DirectApi({ ...emptyKeys(), brave: 'k' });
    expect((await api.search('brave', ['"x y z"'], 'fast', 's')).results).toEqual([[]]);
    expect(n).toBe(2);
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { code: 'QUOTA_LIMITED' } }), { status: 429 }));
    await expect(api.search('brave', ['"x y z w"'], 'fast', 's')).rejects.toMatchObject({ name: 'ProviderError', message: expect.stringMatching(/hết lượt/) });
  }, 10_000);
});
