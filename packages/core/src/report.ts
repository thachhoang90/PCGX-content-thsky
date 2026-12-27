/**
 * Gộp kết quả so khớp từ nhiều nguồn thành báo cáo: tỷ lệ trùng, đoạn tô màu, danh sách nguồn.
 * Tách riêng để giao diện tính lại ngay khi người dùng bấm Bỏ qua một nguồn.
 */
import type { PreparedDoc } from './prepare';

export type MatchKind = 'exact' | 'near' | 'snippet' | 'paraphrase';

export interface SourceSegment {
  ds: number;
  de: number;
  /** Số âm tiết khớp nguyên văn */
  exact: number;
  /** Đoạn tương ứng trong nguồn (để so hai cột) */
  srcText: string;
  kind: MatchKind;
  /** Độ giống nghĩa (chỉ có với đoạn viết lại) */
  similarity?: number;
}

export interface SourceResult {
  id: number;
  url: string;
  title: string;
  engine: string;
  /** high: đã tải và so cả trang; low: chỉ so với đoạn trích kết quả tìm kiếm */
  confidence: 'high' | 'low';
  segments: SourceSegment[];
  /** Tỷ lệ phần văn bản được gán cho nguồn này (sau khi chia phần giữa các nguồn) */
  percent: number;
  /** Tỷ lệ văn bản khớp với nguồn này nếu chỉ xét riêng nguồn này */
  rawPercent: number;
}

export interface Span {
  /** Vị trí ký tự trong văn bản đã làm sạch */
  start: number;
  end: number;
  source: number;
  kind: MatchKind;
}

export interface Attribution {
  percent: number;
  percentExact: number;
  percentParaphrase: number;
  countedTokens: number;
  /** Tỷ lệ theo từng loại trùng (trên phần được tính) */
  byKind: Record<MatchKind, number>;
  /** Tỷ lệ văn bản bị loại khỏi phép tính (trích dẫn, tài liệu tham khảo) trên toàn văn bản */
  percentExcluded: number;
  spans: Span[];
  perSource: Map<number, number>;
}

export interface AttributionOptions {
  excludeQuotes: boolean;
  excludeReferences: boolean;
  ignored?: ReadonlySet<number>;
}

const KIND_RANK: Record<MatchKind, number> = { exact: 4, near: 3, paraphrase: 2, snippet: 1 };

export function attribute(doc: PreparedDoc, sources: SourceResult[], opts: AttributionOptions): Attribution {
  const n = doc.tokens.key.length;
  const owner = new Int32Array(n).fill(-1);
  const ownerKind: MatchKind[] = new Array(n);
  const ownerLen = new Int32Array(n);

  for (const src of sources) {
    if (opts.ignored?.has(src.id)) continue;
    for (const seg of src.segments) {
      const len = seg.de - seg.ds;
      for (let t = seg.ds; t < seg.de; t++) {
        const cur = owner[t];
        const better =
          cur < 0 ||
          KIND_RANK[seg.kind] > KIND_RANK[ownerKind[t]] ||
          (KIND_RANK[seg.kind] === KIND_RANK[ownerKind[t]] && len > ownerLen[t]);
        if (better) {
          owner[t] = src.id;
          ownerKind[t] = seg.kind;
          ownerLen[t] = len;
        }
      }
    }
  }

  let counted = 0;
  let matched = 0;
  let matchedExact = 0;
  let matchedPara = 0;
  let excluded = 0;
  const kindCount: Record<MatchKind, number> = { exact: 0, near: 0, paraphrase: 0, snippet: 0 };
  const perSource = new Map<number, number>();
  for (let t = 0; t < n; t++) {
    if ((opts.excludeQuotes && doc.tokenQuoted[t]) || (opts.excludeReferences && doc.tokenReference[t])) {
      excluded++;
      continue;
    }
    counted++;
    if (owner[t] >= 0) {
      matched++;
      kindCount[ownerKind[t]]++;
      if (ownerKind[t] === 'paraphrase') matchedPara++;
      else matchedExact++;
      perSource.set(owner[t], (perSource.get(owner[t]) ?? 0) + 1);
    }
  }

  // Gộp các âm tiết liền nhau cùng nguồn, cùng loại thành đoạn tô màu
  const spans: Span[] = [];
  let t = 0;
  while (t < n) {
    if (owner[t] < 0) {
      t++;
      continue;
    }
    const id = owner[t];
    const kind = ownerKind[t];
    let u = t + 1;
    while (u < n && owner[u] === id && ownerKind[u] === kind) u++;
    spans.push({ start: doc.tokens.start[t], end: doc.tokens.end[u - 1], source: id, kind });
    t = u;
  }

  const pct = (x: number) => (counted ? Math.round((1000 * x) / counted) / 10 : 0);
  const perPct = new Map<number, number>();
  for (const [id, c] of perSource) perPct.set(id, pct(c));
  return {
    percent: pct(matched),
    percentExact: pct(matchedExact),
    percentParaphrase: pct(matchedPara),
    countedTokens: counted,
    byKind: { exact: pct(kindCount.exact), near: pct(kindCount.near), paraphrase: pct(kindCount.paraphrase), snippet: pct(kindCount.snippet) },
    percentExcluded: n ? Math.round((1000 * excluded) / n) / 10 : 0,
    spans,
    perSource: perPct,
  };
}
