/**
 * Bộ nối các dịch vụ tìm kiếm. Đổi nhà cung cấp chỉ cần thêm một hàm cùng dạng.
 */
export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
}

export interface ProviderEnv {
  SERPER_KEY?: string;
  DATAFORSEO_LOGIN?: string;
  DATAFORSEO_PASSWORD?: string;
  MOCK_SEARCH?: string;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

/** Google qua Serper (https://serper.dev). */
export async function serperSearch(env: ProviderEnv, q: string): Promise<SearchHit[]> {
  if (!env.SERPER_KEY) throw new ProviderError('Chưa cấu hình khóa Serper', 503);
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': env.SERPER_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q, gl: 'vn', hl: 'vi', num: 10 }),
  });
  if (!res.ok) throw new ProviderError(`Serper trả lỗi ${res.status}`, res.status === 401 || res.status === 403 ? 503 : 502);
  const data = (await res.json()) as { organic?: Array<{ link?: string; title?: string; snippet?: string }> };
  return (data.organic ?? [])
    .filter((o) => o.link)
    .map((o) => ({ url: o.link!, title: o.title ?? '', snippet: o.snippet ?? '' }));
}

/**
 * Bing qua DataForSEO, chế độ trả kết quả ngay (live).
 * Kế hoạch v2 tính giá theo hàng đợi ưu tiên (rẻ hơn) nhưng cần gửi rồi chờ lấy kết quả sau;
 * bản này dùng live cho đơn giản vì Bing chỉ là dự phòng. [CẦN KIỂM CHỨNG mã vùng 2704 cho Bing]
 */
export async function dataforseoBingSearch(env: ProviderEnv, q: string): Promise<SearchHit[]> {
  if (!env.DATAFORSEO_LOGIN || !env.DATAFORSEO_PASSWORD) throw new ProviderError('Chưa cấu hình tài khoản DataForSEO', 503);
  const auth = btoa(`${env.DATAFORSEO_LOGIN}:${env.DATAFORSEO_PASSWORD}`);
  const res = await fetch('https://api.dataforseo.com/v3/serp/bing/organic/live/regular', {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([{ keyword: q, location_code: 2704, language_code: 'vi', depth: 10 }]),
  });
  if (!res.ok) throw new ProviderError(`DataForSEO trả lỗi ${res.status}`, res.status === 401 ? 503 : 502);
  const data = (await res.json()) as {
    tasks?: Array<{ status_code?: number; status_message?: string; result?: Array<{ items?: Array<{ type?: string; url?: string; title?: string; description?: string }> }> }>;
  };
  const task = data.tasks?.[0];
  if (!task || (task.status_code && task.status_code >= 40000)) throw new ProviderError(`DataForSEO: ${task?.status_message ?? 'không có kết quả'}`);
  const items = task.result?.[0]?.items ?? [];
  return items
    .filter((i) => i.type === 'organic' && i.url)
    .map((i) => ({ url: i.url!, title: i.title ?? '', snippet: i.description ?? '' }));
}

/** Bộ tìm kiếm giả lập cho phát triển: không gọi ra ngoài, không tốn tiền. */
export async function mockSearch(_env: ProviderEnv, q: string): Promise<SearchHit[]> {
  const phrase = q.replace(/"/g, '');
  if (/khong-co-ket-qua|không có kết quả/i.test(phrase)) return [];
  return [
    {
      url: 'https://vi.wikipedia.org/wiki/S%E1%BB%91t_xu%E1%BA%A5t_huy%E1%BA%BFt_Dengue',
      title: 'Sốt xuất huyết Dengue (kết quả giả lập)',
      snippet: `... ${phrase} ...`,
    },
  ];
}

export function providerFor(env: ProviderEnv, engine: 'google' | 'bing') {
  if (env.MOCK_SEARCH === '1') return mockSearch;
  return engine === 'google' ? serperSearch : dataforseoBingSearch;
}

export function providerStatus(env: ProviderEnv) {
  return {
    mock: env.MOCK_SEARCH === '1',
    google: Boolean(env.SERPER_KEY) || env.MOCK_SEARCH === '1',
    bing: Boolean(env.DATAFORSEO_LOGIN && env.DATAFORSEO_PASSWORD) || env.MOCK_SEARCH === '1',
  };
}
