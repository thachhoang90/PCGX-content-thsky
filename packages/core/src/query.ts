/**
 * Chấm điểm độ đặc trưng của câu và tạo truy vấn tìm kiếm.
 *
 * Câu càng đặc trưng (ít âm tiết phổ thông, có số liệu, tên riêng) thì càng ít khả năng trùng
 * ngẫu nhiên với trang khác và càng dễ lộ đúng nguồn khi tìm chính xác cụm từ.
 */
import type { PreparedDoc } from './prepare';
import { BOILERPLATE_STARTS, STOP_SYLLABLES } from './stopwords';

export type ScanMode = 'fast' | 'standard' | 'deep';

export interface ModeConfig {
  /** Số âm tiết mỗi khối lấy mẫu */
  blockSize: number;
  /** Số câu thêm tối đa mỗi khối ở lượt 2 */
  extraPerBlock: number;
  /** Thêm truy vấn không ngoặc kép cho khối không có kết quả */
  keywordQueries: boolean;
  /** Số trang nguồn tải tối đa */
  maxPages: number;
}

export const MODES: Record<ScanMode, ModeConfig> = {
  fast: { blockSize: 300, extraPerBlock: 0, keywordQueries: false, maxPages: 20 },
  standard: { blockSize: 150, extraPerBlock: 1, keywordQueries: false, maxPages: 40 },
  deep: { blockSize: 60, extraPerBlock: 2, keywordQueries: true, maxPages: 80 },
};

export const MIN_SENTENCE_SYLLABLES = 8;
export const QUERY_MIN = 8;
export const QUERY_MAX = 12;
export const QUERY_TARGET = 10;

export interface Query {
  /** Chỉ số câu nguồn */
  sentence: number;
  block: number;
  /** Khoảng âm tiết của cụm truy vấn [t0, t1) */
  t0: number;
  t1: number;
  /** Chuỗi gửi đi, ví dụ "\"trẻ sơ sinh cần được tiêm vắc xin\"" */
  text: string;
  score: number;
  exact: boolean;
}

/** Trọng số độ hiếm của từng âm tiết. */
export function tokenWeights(doc: PreparedDoc): Float32Array {
  const { key, cap, num } = doc.tokens;
  const w = new Float32Array(key.length);
  for (let i = 0; i < key.length; i++) {
    if (STOP_SYLLABLES.has(key[i])) w[i] = 0.15;
    else if (num[i]) w[i] = 1.6;
    else if (cap[i]) w[i] = 1.4;
    else w[i] = 1;
    // âm tiết quá ngắn (1 ký tự) ít mang thông tin
    if (key[i].length <= 1) w[i] = Math.min(w[i], 0.3);
  }
  // Tên riêng: âm tiết viết hoa không đứng đầu câu được thưởng, âm tiết đầu câu thì không
  for (const s of doc.sentences) if (s.t1 > s.t0 && cap[s.t0] && !num[s.t0]) w[s.t0] = Math.min(w[s.t0], 1);
  return w;
}

function startsWithBoilerplate(doc: PreparedDoc, t0: number, t1: number): number {
  for (const p of BOILERPLATE_STARTS) {
    if (t1 - t0 < p.length) continue;
    let ok = true;
    for (let k = 0; k < p.length; k++) if (doc.tokens.key[t0 + k] !== p[k]) { ok = false; break; }
    if (ok) return p.length;
  }
  return 0;
}

export interface SentenceScore {
  index: number;
  score: number;
  eligible: boolean;
  /** Cửa sổ tốt nhất để làm truy vấn */
  q0: number;
  q1: number;
  /** Cửa sổ thứ hai không chồng lên cửa sổ đầu (câu dài), dùng ở lượt 2 khi cửa sổ đầu không ra kết quả */
  alt?: [number, number];
}

export function scoreSentences(doc: PreparedDoc, weights = tokenWeights(doc)): SentenceScore[] {
  return doc.sentences.map((s, index) => {
    const n = s.t1 - s.t0;
    const res: SentenceScore = { index, score: 0, eligible: false, q0: s.t0, q1: s.t1 };
    if (n < MIN_SENTENCE_SYLLABLES || s.quoted || s.reference) return res;
    const skip = startsWithBoilerplate(doc, s.t0, s.t1);
    const from = s.t0 + skip;
    const len = Math.min(QUERY_TARGET, Math.max(QUERY_MIN, Math.min(QUERY_MAX, s.t1 - from)));
    const windowScore = (a: number) => {
      let sum = 0;
      for (let k = a; k < a + len; k++) sum += weights[k];
      // ưu tiên cửa sổ không bắt đầu, kết thúc bằng hư từ
      if (weights[a] < 0.5) sum -= 0.3;
      if (weights[a + len - 1] < 0.5) sum -= 0.3;
      // phần đầu câu hay bị viết lại (từ nối, chủ ngữ) hơn phần nội dung ở giữa
      if (a - s.t0 < 3) sum -= 0.25;
      return sum;
    };
    let best = -1;
    let bestStart = from;
    for (let a = from; a + len <= s.t1; a++) {
      const sum = windowScore(a);
      if (sum > best) {
        best = sum;
        bestStart = a;
      }
    }
    let alt: [number, number] | undefined;
    let altBest = -1;
    for (let a = from; a + len <= s.t1; a++) {
      if (a < bestStart + len && a + len > bestStart) continue;
      const sum = windowScore(a);
      if (sum > altBest && sum > 0.5 * best) {
        altBest = sum;
        alt = [a, a + len];
      }
    }
    if (best < 0) {
      // câu ngắn hơn cửa sổ sau khi bỏ phần khuôn mẫu
      return res;
    }
    let score = best / len; // mật độ đặc trưng 0..1.6
    if (n >= 12 && n <= 35) score += 0.6;
    else if (n > 35) score += 0.3;
    if (skip) score -= 0.4;
    let content = 0;
    for (let k = s.t0; k < s.t1; k++) if (weights[k] >= 1) content++;
    score += 0.5 * (content / n);
    res.score = score;
    res.eligible = true;
    res.q0 = bestStart;
    res.q1 = bestStart + len;
    res.alt = alt;
    return res;
  });
}

/** Chuỗi truy vấn từ khoảng âm tiết: giữ nguyên chữ và dấu như trong văn bản. */
export function queryText(doc: PreparedDoc, t0: number, t1: number, exact = true): string {
  const parts: string[] = [];
  for (let t = t0; t < t1; t++) parts.push(doc.text.slice(doc.tokens.start[t], doc.tokens.end[t]));
  const body = parts.join(' ');
  return exact ? `"${body}"` : body;
}

/** Truy vấn từ khóa (không ngoặc kép) cho chế độ Kỹ: chỉ giữ âm tiết mang nội dung. */
export function keywordQueryText(doc: PreparedDoc, t0: number, t1: number, weights: Float32Array): string {
  const parts: string[] = [];
  for (let t = t0; t < t1 && parts.length < 14; t++) {
    if (weights[t] >= 1) parts.push(doc.text.slice(doc.tokens.start[t], doc.tokens.end[t]));
  }
  return parts.join(' ');
}

export interface Block {
  index: number;
  /** Khoảng âm tiết của khối */
  t0: number;
  t1: number;
  /** Câu đủ điều kiện, xếp theo điểm giảm dần */
  ranked: number[];
}

/** Chia văn bản thành khối khoảng blockSize âm tiết, xếp hạng câu trong từng khối. */
export function buildBlocks(doc: PreparedDoc, scores: SentenceScore[], blockSize: number): Block[] {
  const blocks: Block[] = [];
  let cur: number[] = [];
  let curT0 = 0;
  let count = 0;
  const flush = (t1: number) => {
    const ranked = cur.filter((i) => scores[i].eligible).sort((a, b) => scores[b].score - scores[a].score);
    if (cur.length) blocks.push({ index: blocks.length, t0: curT0, t1, ranked });
    cur = [];
    count = 0;
  };
  doc.sentences.forEach((s, i) => {
    if (!cur.length) curT0 = s.t0;
    cur.push(i);
    count += s.t1 - s.t0;
    // Nguồn chép thường đổi theo đoạn văn: đóng khối ở cuối đoạn khi khối đã đủ nửa cỡ
    const next = doc.sentences[i + 1];
    const paraEnd = !next || next.para !== s.para;
    if (count >= blockSize || (paraEnd && count >= blockSize / 2)) flush(s.t1);
  });
  if (cur.length) {
    // khối cuối quá nhỏ thì gộp vào khối trước
    const last = blocks[blocks.length - 1];
    if (last && count < blockSize / 3) {
      const merged = [...last.ranked, ...cur.filter((i) => scores[i].eligible)];
      last.ranked = merged.sort((a, b) => scores[b].score - scores[a].score);
      last.t1 = doc.sentences[cur[cur.length - 1]].t1;
      cur = [];
    } else flush(doc.sentences[cur[cur.length - 1]].t1);
  }
  return blocks;
}

export function makeQuery(doc: PreparedDoc, sc: SentenceScore, block: number, useAlt = false): Query {
  const [t0, t1] = useAlt && sc.alt ? sc.alt : [sc.q0, sc.q1];
  return {
    sentence: sc.index,
    block,
    t0,
    t1,
    text: queryText(doc, t0, t1, true),
    score: sc.score,
    exact: true,
  };
}

/** Quét theo phân đoạn: tìm từng câu, hoặc từng đoạn văn (câu đặc trưng nhất của đoạn). */
export type SegmentUnit = 'sentence' | 'paragraph';

/** Số âm tiết của một đoạn văn ứng với một truy vấn khi quét theo đoạn (đoạn dài có 2 đến 3 truy vấn). */
export const PARAGRAPH_SYLLABLES_PER_QUERY = 60;
export const PARAGRAPH_MAX_QUERIES = 3;

/**
 * Danh sách truy vấn khi bật quét theo phân đoạn, theo thứ tự xuất hiện trong văn bản.
 * Theo câu: mọi câu đủ điều kiện (từ 8 âm tiết, không nằm trong ngoặc kép, không thuộc tài liệu tham khảo).
 * Theo đoạn: mỗi đoạn văn lấy câu đặc trưng nhất, đoạn dài lấy thêm câu (mỗi 60 âm tiết một câu, tối đa 3).
 * Câu đã được trang nguồn phủ sẽ tự bỏ qua lúc quét, nên bài chép nguyên một nguồn vẫn tốn ít lượt.
 */
export function segmentQueries(doc: PreparedDoc, scores: SentenceScore[], blocks: Block[], unit: SegmentUnit): Query[] {
  const blockOf = (i: number) => {
    const t = doc.sentences[i].t0;
    const b = blocks.find((x) => x.t0 <= t && t < x.t1);
    return b ? b.index : Math.max(0, blocks.length - 1);
  };
  let picked: number[];
  if (unit === 'sentence') picked = scores.filter((s) => s.eligible).map((s) => s.index);
  else {
    const byPara = new Map<number, number[]>();
    doc.sentences.forEach((s, i) => {
      const l = byPara.get(s.para);
      if (l) l.push(i);
      else byPara.set(s.para, [i]);
    });
    picked = [];
    for (const list of byPara.values()) {
      const syl = list.reduce((a, i) => a + doc.sentences[i].t1 - doc.sentences[i].t0, 0);
      const n = Math.min(PARAGRAPH_MAX_QUERIES, Math.max(1, Math.ceil(syl / PARAGRAPH_SYLLABLES_PER_QUERY)));
      const ranked = list.filter((i) => scores[i].eligible).sort((a, b) => scores[b].score - scores[a].score);
      picked.push(...ranked.slice(0, n));
    }
    picked.sort((a, b) => a - b);
  }
  return picked.map((i) => makeQuery(doc, scores[i], blockOf(i)));
}

/** Ước tính số lượt tìm cho một chế độ, hiện trước khi bấm quét. */
export function estimateQueries(doc: PreparedDoc, mode: ScanMode, bingFallback = true, segment?: SegmentUnit | null) {
  const cfg = MODES[mode];
  const scores = scoreSentences(doc);
  const blocks = buildBlocks(doc, scores, cfg.blockSize);
  if (segment) {
    const n = segmentQueries(doc, scores, blocks, segment).length;
    // Bài chép một nguồn: phần lớn câu được bỏ qua sau khi tải trang nguồn, nên số thật thường thấp hơn nhiều
    const google = { min: Math.min(n, Math.max(1, Math.ceil(n / 8))), max: n + (cfg.keywordQueries ? blocks.filter((b) => b.ranked.length).length : 0) };
    return { blocks: blocks.length, google, bing: bingFallback ? { min: 0, max: n } : { min: 0, max: 0 } };
  }
  const primary = blocks.filter((b) => b.ranked.length).length;
  const extra = blocks.reduce((a, b) => a + Math.min(cfg.extraPerBlock, Math.max(0, b.ranked.length - 1)), 0);
  // Lượt 2 thường chỉ chạy cho khoảng một nửa số khối
  const google = { min: primary, max: primary + Math.ceil(extra * 0.5) + (cfg.keywordQueries ? primary : 0) };
  const bing = bingFallback ? { min: 0, max: primary } : { min: 0, max: 0 };
  return { blocks: blocks.length, google, bing };
}
