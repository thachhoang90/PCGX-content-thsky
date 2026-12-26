/**
 * Đối chiếu offline: kho tài liệu nội bộ và so sánh nhiều tệp với nhau (giai đoạn 6).
 * Không gửi gì ra ngoài. Kho dùng dấu vân tay winnowing để lọc nhanh tài liệu ứng viên,
 * rồi so khớp chi tiết như với trang web.
 */
import { cleanText } from './normalize';
import { tokenize } from './segment';
import { prepare, type PreparedDoc } from './prepare';
import { matchTokens, winnow } from './match';
import { attribute } from './report';
import type { SourceResult, SourceSegment } from './report';
import { finalizePercents, type ScanReport } from './scan';

export interface LocalDoc {
  id: string;
  name: string;
  text: string;
  group?: string;
  /** Mã băm dấu vân tay (tính bằng fingerprintText), lưu sẵn để quét nhanh */
  fp?: number[];
}

export function fingerprintText(text: string): number[] {
  const keys = tokenize(cleanText(text)).key;
  return [...new Set(winnow(keys, 5, 4).map(([h]) => h))];
}

export interface LocalMatchOptions {
  minSegment?: number;
  /** Số dấu vân tay chung tối thiểu để so chi tiết */
  minSharedFingerprints?: number;
  excludeIds?: string[];
}

/** So tài liệu với kho, trả về các nguồn khớp (engine = 'local', url = kho://id). */
export function compareWithRepository(doc: PreparedDoc, repo: LocalDoc[], startId: number, opts: LocalMatchOptions = {}): SourceResult[] {
  const minShared = opts.minSharedFingerprints ?? 2;
  const docFp = new Set(winnow(doc.tokens.key, 5, 4).map(([h]) => h));
  const out: SourceResult[] = [];
  let id = startId;
  for (const r of repo) {
    if (opts.excludeIds?.includes(r.id)) continue;
    const fp = r.fp ?? fingerprintText(r.text);
    let shared = 0;
    for (const h of fp) if (docFp.has(h) && ++shared >= minShared) break;
    if (shared < minShared) continue;
    const text = cleanText(r.text);
    const tk = tokenize(text);
    const segs = matchTokens(doc.tokens.key, tk.key, { n: 5, maxGap: 3, minSegment: opts.minSegment ?? 8 });
    if (!segs.length) continue;
    out.push({
      id: id++,
      url: `kho://${r.id}`,
      title: r.name,
      engine: 'local',
      confidence: 'high',
      percent: 0,
      rawPercent: 0,
      segments: segs.map<SourceSegment>((m) => ({
        ds: m.ds,
        de: m.de,
        exact: m.exact,
        kind: m.exact >= m.de - m.ds ? 'exact' : 'near',
        srcText: text.slice(tk.start[m.ss], tk.end[Math.max(m.ss, m.se - 1)]).slice(0, 2000),
      })),
    });
  }
  return out;
}

/** Gộp thêm nguồn (ví dụ từ kho nội bộ) vào báo cáo quét web và tính lại tỷ lệ. */
export function mergeSources(report: ScanReport, extra: SourceResult[]): ScanReport {
  if (!extra.length) return report;
  const doc = prepare(report.text, true);
  const sources = [...report.sources, ...extra];
  const att = attribute(doc, sources, report.options);
  finalizePercents(doc, sources, att, report.options);
  sources.sort((a, b) => b.percent - a.percent || b.rawPercent - a.rawPercent);
  return { ...report, sources, percent: att.percent, percentExact: att.percentExact, percentParaphrase: att.percentParaphrase };
}

export interface PairResult {
  a: number;
  b: number;
  /** Tỷ lệ âm tiết của tệp a trùng với tệp b */
  percentOfA: number;
  /** Tỷ lệ âm tiết của tệp b trùng với tệp a */
  percentOfB: number;
  segments: number;
}

/** So từng cặp tệp với nhau, ví dụ bài nộp cùng đợt. */
export function compareFiles(texts: string[], minSegment = 8): PairResult[] {
  const docs = texts.map((t) => prepare(t));
  const out: PairResult[] = [];
  for (let a = 0; a < docs.length; a++) {
    for (let b = a + 1; b < docs.length; b++) {
      const segs = matchTokens(docs[a].tokens.key, docs[b].tokens.key, { minSegment });
      const covA = segs.reduce((s, g) => s + g.de - g.ds, 0);
      const markB = new Uint8Array(docs[b].tokens.key.length);
      for (const g of segs) markB.fill(1, g.ss, g.se);
      const covB = markB.reduce((s, x) => s + x, 0);
      const pct = (c: number, n: number) => (n ? Math.round((1000 * c) / n) / 10 : 0);
      out.push({ a, b, percentOfA: pct(covA, docs[a].tokens.key.length), percentOfB: pct(covB, docs[b].tokens.key.length), segments: segs.length });
    }
  }
  return out;
}
