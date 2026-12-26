/**
 * Bộ tìm kiếm giả lập trên một kho trang cục bộ. Dùng cho kiểm thử và chế độ demo khi chưa có khóa API.
 * Truy vấn trong ngoặc kép: trả về trang chứa nguyên cụm âm tiết (so theo khóa đã chuẩn hóa).
 * Truy vấn không ngoặc kép: trả về trang chứa ít nhất 70% âm tiết của truy vấn.
 */
import { cleanText } from './normalize';
import { tokenize } from './segment';
import type { Engine, FetchFn, SearchFn, SearchHit } from './scan';

export interface MockPage {
  url: string;
  title: string;
  text: string;
  /** Trang chỉ xuất hiện trên một công cụ (mặc định cả hai) */
  engines?: Engine[];
  /** Giả lập trang chặn tải */
  blockFetch?: boolean;
}

export function createMockWeb(pages: MockPage[]) {
  const indexed = pages.map((p) => {
    const text = cleanText(p.text);
    const tk = tokenize(text);
    return { ...p, text, tk, joined: '\u0001' + tk.key.join('\u0001') + '\u0001', keySet: new Set(tk.key) };
  });
  const searchOne = (engine: Engine, q: string): SearchHit[] => {
    const exact = /^".*"$/.test(q.trim());
    const qk = tokenize(cleanText(q.replace(/"/g, ''))).key;
    if (!qk.length) return [];
    const out: SearchHit[] = [];
    for (const p of indexed) {
      if (p.engines && !p.engines.includes(engine)) continue;
      let at = -1;
      if (exact) {
        const needle = '\u0001' + qk.join('\u0001') + '\u0001';
        const ci = p.joined.indexOf(needle);
        if (ci < 0) continue;
        at = p.joined.slice(0, ci).split('\u0001').length - 1;
      } else {
        const hit = qk.filter((k) => p.keySet.has(k)).length;
        if (hit / qk.length < 0.7) continue;
        at = Math.max(0, p.tk.key.indexOf(qk[0]));
      }
      const a = Math.max(0, at - 8);
      const b = Math.min(p.tk.key.length - 1, at + qk.length + 12);
      const snippet = p.text.slice(p.tk.start[a], p.tk.end[b]) + ' ...';
      out.push({ url: p.url, title: p.title, snippet });
    }
    return out.slice(0, 10);
  };
  const calls: Array<{ engine: Engine; q: string }> = [];
  const search: SearchFn = async (engine, queries) => {
    for (const q of queries) calls.push({ engine, q });
    return queries.map((q) => searchOne(engine, q));
  };
  const fetchPage: FetchFn = async (url) => {
    const p = indexed.find((x) => x.url === url);
    if (!p || p.blockFetch) return null;
    return { text: p.text, title: p.title };
  };
  return { search, fetchPage, calls };
}
