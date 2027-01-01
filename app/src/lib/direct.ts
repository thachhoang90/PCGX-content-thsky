/**
 * Chế độ dùng khóa riêng: ứng dụng gọi thẳng Serper, Brave Search, DataForSEO, KingOfAPI bằng khóa người dùng nhập,
 * không cần máy chủ. Dùng để chạy thử quét thật trước khi dựng máy chủ.
 *
 * Bản Windows gọi qua tiến trình chính (không bị chặn CORS), khóa được mã hóa bằng tài khoản Windows.
 * Bản web gọi thẳng từ trình duyệt: dịch vụ nào không cho phép (CORS) sẽ báo lỗi rõ ràng,
 * và bản web không tải được trang nguồn nên chỉ so được đoạn trích của kết quả tìm kiếm.
 */
import type { Engine, SearchHit } from '@qdv/core';
import { Api, ApiError, type MeResponse } from './api';
import { isDesktop } from './platform';

export interface DirectKeys {
  serper: string;
  /** Brave Search API: nguồn dự phòng khi Serper chưa có khóa, hết lượt hoặc lỗi (từ 1.0.6) */
  brave: string;
  dfsLogin: string;
  dfsPassword: string;
  koaKey: string;
  koaBase: string;
  modelConfirm: string;
  modelOcr: string;
  modelQuery: string;
}

export const emptyKeys = (): DirectKeys => ({
  serper: '',
  brave: '',
  dfsLogin: '',
  dfsPassword: '',
  koaKey: '',
  koaBase: 'https://kingofapi.store/v1',
  modelConfirm: '',
  modelOcr: '',
  modelQuery: '',
});

const WEB_KEY = 'qdv.direct.keys.v1';
const USAGE_KEY = 'qdv.direct.usage.v1';
const CACHE_KEY = 'qdv.direct.cache.v1';
const CACHE_MAX = 400;
const CACHE_DAYS = 30;

// ---------------------------------------------------------------- lưu khóa

export async function saveKeys(k: DirectKeys, remember: boolean): Promise<string> {
  const json = JSON.stringify(k);
  if (isDesktop) {
    if (!remember) {
      await window.qdv!.keysClear();
      return 'Khóa chỉ dùng trong lần mở ứng dụng này.';
    }
    const ok = await window.qdv!.keysSave(json);
    return ok ? 'Khóa đã được lưu, mã hóa bằng tài khoản Windows của anh.' : 'Máy không hỗ trợ mã hóa khóa, khóa chỉ dùng trong lần mở này.';
  }
  localStorage.removeItem(WEB_KEY);
  sessionStorage.removeItem(WEB_KEY);
  (remember ? localStorage : sessionStorage).setItem(WEB_KEY, json);
  return remember ? 'Khóa được lưu trong trình duyệt này (không mã hóa).' : 'Khóa chỉ dùng đến khi đóng thẻ trình duyệt.';
}

export async function loadKeys(): Promise<DirectKeys | null> {
  let raw: string | null = null;
  if (isDesktop) raw = await window.qdv!.keysLoad();
  else raw = sessionStorage.getItem(WEB_KEY) || localStorage.getItem(WEB_KEY);
  if (!raw) return null;
  try {
    return { ...emptyKeys(), ...(JSON.parse(raw) as Partial<DirectKeys>) };
  } catch {
    return null;
  }
}

export async function forgetKeys() {
  if (isDesktop) await window.qdv!.keysClear();
  localStorage.removeItem(WEB_KEY);
  sessionStorage.removeItem(WEB_KEY);
}

// ---------------------------------------------------------------- gọi ra ngoài

interface HttpReq {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
}

async function http(req: HttpReq, service: string, signal?: AbortSignal): Promise<{ status: number; body: string }> {
  if (isDesktop) {
    const r = await window.qdv!.apiCall(req);
    // provider_error: bộ quét chuyển sang nguồn tìm dự phòng (nếu có) khi một dịch vụ không gọi được
    if (r.status === 0) throw new ApiError(0, 'provider_error', `Không gọi được ${service}. Kiểm tra mạng hoặc proxy.`);
    return r;
  }
  try {
    const res = await fetch(req.url, { method: req.method || 'POST', headers: req.headers, body: req.method === 'GET' ? undefined : req.body, signal });
    return { status: res.status, body: await res.text() };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(
      0,
      'provider_error',
      `Trình duyệt không gọi thẳng được ${service} (dịch vụ chặn gọi từ trang web, hoặc mất mạng). Hãy dùng bản Windows, hoặc dựng máy chủ trên StableHost cho bản web.`,
    );
  }
}

function authHint(status: number) {
  return status === 401 || status === 403 ? ' (kiểm tra lại khóa)' : '';
}

async function serper(k: DirectKeys, q: string, signal?: AbortSignal): Promise<SearchHit[]> {
  const r = await http(
    {
      url: 'https://google.serper.dev/search',
      method: 'POST',
      headers: { 'X-API-KEY': k.serper, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q, gl: 'vn', hl: 'vi', num: 10 }),
    },
    'Serper',
    signal,
  );
  if (r.status < 200 || r.status >= 300) throw new ApiError(r.status === 401 || r.status === 403 ? 503 : 502, 'provider_error', `Serper trả lỗi ${r.status}${authHint(r.status)}`);
  const d = JSON.parse(r.body) as { organic?: Array<{ link?: string; title?: string; snippet?: string }> };
  return (d.organic ?? []).filter((o) => o.link).map((o) => ({ url: o.link!, title: o.title ?? '', snippet: o.snippet ?? '' }));
}

async function dataforseo(k: DirectKeys, q: string, signal?: AbortSignal): Promise<SearchHit[]> {
  const r = await http(
    {
      url: 'https://api.dataforseo.com/v3/serp/bing/organic/live/regular',
      method: 'POST',
      headers: { Authorization: `Basic ${btoa(`${k.dfsLogin}:${k.dfsPassword}`)}`, 'Content-Type': 'application/json' },
      // [CẦN KIỂM CHỨNG] mã vùng 2704 (Việt Nam) cho Bing
      body: JSON.stringify([{ keyword: q, location_code: 2704, language_code: 'vi', depth: 10 }]),
    },
    'DataForSEO',
    signal,
  );
  if (r.status < 200 || r.status >= 300) throw new ApiError(r.status === 401 ? 503 : 502, 'provider_error', `DataForSEO trả lỗi ${r.status}${authHint(r.status)}`);
  const d = JSON.parse(r.body) as {
    tasks?: Array<{ status_code?: number; status_message?: string; result?: Array<{ items?: Array<{ type?: string; url?: string; title?: string; description?: string }> }> }>;
  };
  const task = d.tasks?.[0];
  if (!task || (task.status_code && task.status_code >= 40000)) throw new ApiError(502, 'provider_error', `DataForSEO: ${task?.status_message ?? 'không có kết quả'}`);
  return (task.result?.[0]?.items ?? []).filter((i) => i.type === 'organic' && i.url).map((i) => ({ url: i.url!, title: i.title ?? '', snippet: i.description ?? '' }));
}

/** Bỏ thẻ HTML (Brave tô đậm chữ khớp bằng <strong>) và giải mã vài thực thể thường gặp. */
export function stripTags(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

interface BraveResponse {
  web?: { results?: Array<{ url?: string; title?: string; description?: string; extra_snippets?: string[] }> };
}

/** Đổi kết quả Brave sang dạng chung. Đoạn trích thêm (extra_snippets) được nối vào để so khớp tốt hơn. */
export function parseBrave(body: string): SearchHit[] {
  const d = JSON.parse(body) as BraveResponse;
  return (d.web?.results ?? [])
    .filter((o) => o.url && /^https?:\/\//i.test(o.url))
    .slice(0, 10)
    .map((o) => ({
      url: o.url!,
      title: stripTags(o.title ?? ''),
      snippet: stripTags([o.description ?? '', ...(o.extra_snippets ?? []).slice(0, 3)].filter(Boolean).join(' … ')),
    }));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Brave Search API (tài liệu: api-dashboard.search.brave.com, kiểm 01/01/2027): GET /res/v1/web/search,
 * khóa ở tiêu đề X-Subscription-Token, q tối đa 600 ký tự, 75 từ. Tiếng Việt: search_lang=vi, country=ALL
 * (danh sách quốc gia của Brave chưa thấy VN). Nếu Brave không nhận search_lang thì gửi lại không có tham số này.
 * Quá tải (429) thì chờ rồi thử lại một lần.
 */
async function brave(k: DirectKeys, q: string, signal?: AbortSignal): Promise<SearchHit[]> {
  const go = (lang: boolean) => {
    const u = new URL('https://api.search.brave.com/res/v1/web/search');
    u.searchParams.set('q', q);
    u.searchParams.set('count', '10');
    u.searchParams.set('country', 'ALL');
    if (lang) u.searchParams.set('search_lang', 'vi');
    u.searchParams.set('safesearch', 'off');
    u.searchParams.set('spellcheck', '0');
    return http({ url: u.toString(), method: 'GET', headers: { Accept: 'application/json', 'X-Subscription-Token': k.brave } }, 'Brave Search', signal);
  };
  let r = await go(true);
  if (r.status === 422) r = await go(false);
  if (r.status === 429) {
    await sleep(1200);
    r = await go(true);
  }
  if (r.status < 200 || r.status >= 300) {
    let detail = '';
    try {
      const e = JSON.parse(r.body) as { error?: { code?: string; detail?: string } };
      if (e.error?.code === 'QUOTA_LIMITED') detail = ' (hết lượt hoặc hết tín dụng tháng này)';
      else if (e.error?.code === 'SUBSCRIPTION_TOKEN_INVALID') detail = ' (khóa không đúng)';
      else if (e.error?.code === 'RATE_LIMITED') detail = ' (gửi quá nhanh, thử lại sau)';
    } catch {
      /* bỏ qua */
    }
    throw new ApiError(502, 'provider_error', `Brave Search trả lỗi ${r.status}${detail || authHint(r.status)}`);
  }
  return parseBrave(r.body);
}

const koaBase = (k: DirectKeys) => (k.koaBase || 'https://kingofapi.store/v1').replace(/\/+$/, '');

async function chat(k: DirectKeys, model: string, messages: unknown[], maxTokens: number, signal?: AbortSignal): Promise<string> {
  if (!k.koaKey || !model) throw new ApiError(503, 'llm_error', 'Chưa nhập khóa KingOfAPI hoặc mã model');
  const r = await http(
    {
      url: `${koaBase(k)}/chat/completions`,
      method: 'POST',
      headers: { Authorization: `Bearer ${k.koaKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0 }),
    },
    'KingOfAPI',
    signal,
  );
  if (r.status < 200 || r.status >= 300) throw new ApiError(502, 'llm_error', `Mô hình chữ trả lỗi ${r.status}${authHint(r.status)}`);
  const d = JSON.parse(r.body) as { choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }> };
  const c = d.choices?.[0]?.message?.content;
  return typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p.text ?? '').join('') : '';
}

function jsonArray(text: string): unknown[] {
  const m = text.match(/\[[\s\S]*\]/);
  try {
    return m ? (JSON.parse(m[0]) as unknown[]) : [];
  } catch {
    return [];
  }
}

// Câu lệnh giữ giống hệt máy chủ (worker/src/llm.ts, server-php/qdv-api/lib/llm.php)
const P_CONFIRM =
  'Bạn là công cụ kiểm tra đạo văn tiếng Việt. Với mỗi cặp câu, trả lời câu A có phải là câu B được diễn đạt lại (cùng nội dung, cùng thông tin) hay không. Hai câu chỉ cùng chủ đề nhưng nêu thông tin khác nhau thì trả lời không. Chỉ trả về một mảng JSON các giá trị true hoặc false, đúng thứ tự, không giải thích.';
const P_OCR =
  'Chép lại chính xác toàn bộ chữ trong ảnh trang tài liệu tiếng Việt, giữ đúng dấu, giữ xuống dòng giữa các đoạn. Không thêm, không sửa, không tóm tắt, không bình luận. Chữ không đọc được thì bỏ qua. Chỉ trả về phần chữ.';
const P_STYLE =
  'Bạn là biên tập viên tiếng Việt. Đọc đoạn văn và liệt kê ngắn gọn (tối đa 6 gạch đầu dòng) các dấu hiệu văn phong thường gặp ở văn do AI sinh ra nếu có (cấu trúc lặp, từ nối khuôn mẫu, câu đều nhau, khái quát chung chung, thiếu chi tiết cụ thể), và các dấu hiệu của văn người viết nếu có. Không kết luận văn bản do AI viết hay không, không đưa ra tỷ lệ phần trăm. Trả lời bằng tiếng Việt.';
const P_QUERY =
  'Bạn giúp tìm nguồn gốc văn bản tiếng Việt trên Google. Với mỗi câu, chép NGUYÊN VĂN một cụm 8 đến 12 chữ liên tiếp trong câu, đặc trưng nhất (ít gặp ở trang khác: có thuật ngữ, số liệu, tên riêng, cách diễn đạt riêng), tránh cụm khuôn mẫu phổ biến. Không sửa chữ, không thêm dấu câu. Chỉ trả về một mảng JSON các chuỗi, đúng thứ tự câu.';

// ---------------------------------------------------------------- bộ nhớ đệm và đếm lượt trên máy

type CacheMap = Record<string, { t: number; r: SearchHit[] }>;

function cacheLoad(): CacheMap {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as CacheMap;
  } catch {
    return {};
  }
}

function cacheSave(c: CacheMap) {
  const entries = Object.entries(c).sort((a, b) => b[1].t - a[1].t).slice(0, CACHE_MAX);
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    localStorage.removeItem(CACHE_KEY);
  }
}

/** Dung lượng bộ nhớ đệm kết quả tìm kiếm của chế độ khóa riêng (byte, ước tính). */
export function searchCacheInfo(): { bytes: number; entries: number } {
  const raw = localStorage.getItem(CACHE_KEY) || '';
  if (!raw) return { bytes: 0, entries: 0 };
  return { bytes: raw.length * 2, entries: Object.keys(cacheLoad()).length };
}

export function clearSearchCache() {
  localStorage.removeItem(CACHE_KEY);
}

const cacheKey = (engine: string, q: string) => `${engine}|${q.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()}`;
const month = () => new Date().toISOString().slice(0, 7);

export function directUsage(): { month: string; google: number; bing: number; brave: number; llm: number } {
  try {
    const u = JSON.parse(localStorage.getItem(USAGE_KEY) || 'null');
    if (u && u.month === month()) return { brave: 0, ...u };
  } catch {
    /* bỏ qua */
  }
  return { month: month(), google: 0, bing: 0, brave: 0, llm: 0 };
}

function addUsage(kind: 'google' | 'bing' | 'brave' | 'llm', n: number) {
  if (!n) return;
  const u = directUsage();
  u[kind] = (u[kind] ?? 0) + n;
  localStorage.setItem(USAGE_KEY, JSON.stringify(u));
}

// ---------------------------------------------------------------- lớp giả máy chủ

export class DirectApi extends Api {
  constructor(public keys: DirectKeys) {
    super('khoa-rieng');
  }

  private me_(): MeResponse {
    const k = this.keys;
    const u = directUsage();
    const llm = !!k.koaKey;
    return {
      user: {
        id: 0,
        username: 'khoa-rieng',
        displayName: 'Dùng khóa riêng',
        role: 'user',
        monthlyQuota: null,
        allowedModes: ['fast', 'standard', 'deep'],
        status: 'active',
        createdAt: 0,
        lastLoginAt: null,
      },
      usage: { month: u.month, used: u.google + u.bing + u.brave, remaining: null },
      exclusions: [],
      providers: { mock: false, google: !!k.serper, bing: !!(k.dfsLogin && k.dfsPassword), brave: !!k.brave },
      llm: { configured: llm, confirm: llm && !!k.modelConfirm, ocr: llm && !!k.modelOcr, query: llm && !!(k.modelQuery || k.modelConfirm) },
      serverVersion: 'không dùng máy chủ',
    };
  }

  async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const signal = init.signal ?? undefined;
    const k = this.keys;
    switch (path) {
      case '/health':
        return { ok: true, version: 'direct', providers: this.me_().providers } as T;
      case '/me':
        return this.me_() as T;
      case '/search': {
        const engine: Engine = body.engine === 'bing' ? 'bing' : body.engine === 'brave' ? 'brave' : 'google';
        const queries = (body.queries as unknown[]).map((q) => String(q).slice(0, 300));
        // Điều khoản Brave chỉ cho lưu tạm kết quả để chạy ứng dụng, nên không đưa kết quả Brave vào bộ nhớ đệm 30 ngày
        const useCache = engine !== 'brave';
        const cache = useCache ? cacheLoad() : {};
        const ttl = CACHE_DAYS * 86400000;
        const results: SearchHit[][] = queries.map(() => []);
        const miss: number[] = [];
        queries.forEach((q, i) => {
          const c = useCache ? cache[cacheKey(engine, q)] : undefined;
          if (c && Date.now() - c.t < ttl) results[i] = c.r;
          else miss.push(i);
        });
        const fn = engine === 'google' ? serper : engine === 'brave' ? brave : dataforseo;
        if (engine === 'google' && !k.serper) throw new ApiError(503, 'provider_error', 'Chưa nhập khóa Serper');
        if (engine === 'brave' && !k.brave) throw new ApiError(503, 'provider_error', 'Chưa nhập khóa Brave Search');
        if (engine === 'bing' && !(k.dfsLogin && k.dfsPassword)) throw new ApiError(503, 'provider_error', 'Chưa nhập tài khoản DataForSEO');
        let failed = 0;
        let lastErr: unknown = null;
        // Brave: gửi lần lượt 2 truy vấn một lúc để không vượt giới hạn tốc độ; các dịch vụ khác gửi cùng lúc
        const limit = engine === 'brave' ? 2 : miss.length;
        let next = 0;
        await Promise.all(
          Array.from({ length: Math.min(limit, miss.length) }, async () => {
            while (next < miss.length) {
              const i = miss[next++];
              try {
                results[i] = await fn(k, queries[i], signal);
                if (useCache) cache[cacheKey(engine, queries[i])] = { t: Date.now(), r: results[i] };
              } catch (e) {
                if ((e as Error).name === 'AbortError') throw e;
                failed++;
                lastErr = e;
              }
            }
          }),
        );
        if (miss.length && failed === miss.length && lastErr) throw lastErr;
        if (useCache) cacheSave(cache);
        addUsage(engine, miss.length - failed);
        return { results, billed: miss.length - failed, cached: queries.length - miss.length, failed } as T;
      }
      case '/llm/confirm': {
        const pairs = body.pairs as Array<{ a: string; b: string }>;
        const list = pairs.map((p, i) => `${i + 1}.\nA: ${p.a.slice(0, 600)}\nB: ${p.b.slice(0, 600)}`).join('\n\n');
        const text = await chat(k, k.modelConfirm, [{ role: 'system', content: P_CONFIRM }, { role: 'user', content: list }], 20 + pairs.length * 8, signal);
        addUsage('llm', 1);
        const arr = jsonArray(text);
        return { same: pairs.map((_, i) => arr[i] === true || arr[i] === 'true') } as T;
      }
      case '/llm/ocr': {
        const text = await chat(
          k,
          k.modelOcr,
          [
            { role: 'system', content: P_OCR },
            { role: 'user', content: [{ type: 'image_url', image_url: { url: String(body.image) } }, { type: 'text', text: 'Chép lại chữ trong ảnh.' }] },
          ],
          4000,
          signal,
        );
        addUsage('llm', 1);
        return { text } as T;
      }
      case '/llm/queries': {
        const sents = (body.sentences as unknown[]).map((s) => String(s));
        const list = sents.map((t, i) => `${i + 1}. ${t.slice(0, 500)}`).join('\n');
        const text = await chat(k, k.modelQuery || k.modelConfirm, [{ role: 'system', content: P_QUERY }, { role: 'user', content: list }], 60 + sents.length * 40, signal);
        addUsage('llm', 1);
        const arr = jsonArray(text);
        return { picks: sents.map((_, i) => (typeof arr[i] === 'string' ? arr[i] : null)) } as T;
      }
      case '/llm/style': {
        const text = await chat(k, k.modelConfirm, [{ role: 'system', content: P_STYLE }, { role: 'user', content: String(body.text).slice(0, 6000) }], 500, signal);
        addUsage('llm', 1);
        return { review: text } as T;
      }
      case '/admin/models': {
        if (!k.koaKey) throw new ApiError(503, 'llm_error', 'Chưa nhập khóa KingOfAPI');
        const r = await http({ url: `${koaBase(k)}/models`, method: 'GET', headers: { Authorization: `Bearer ${k.koaKey}` } }, 'KingOfAPI', signal);
        if (r.status < 200 || r.status >= 300) throw new ApiError(502, 'llm_error', `KingOfAPI trả lỗi ${r.status}${authHint(r.status)}`);
        const d = JSON.parse(r.body) as { data?: Array<{ id?: string }> };
        return { models: (d.data ?? []).map((m) => m.id ?? '').filter(Boolean) } as T;
      }
      default:
        throw new ApiError(404, 'not_available', 'Việc này cần máy chủ (chế độ khóa riêng không có).');
    }
  }

  // Bản web không có máy chủ tải hộ trang nguồn: chỉ so đoạn trích. Bản Windows tự tải trang.
  async fetchRaw(): Promise<null> {
    return null;
  }
}
