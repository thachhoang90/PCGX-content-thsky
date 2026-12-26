/**
 * Bắt đoạn viết lại (diễn đạt lại cùng ý) trong các trang nguồn đã tải.
 *
 * Bản này dùng độ giống từ vựng chạy hoàn toàn trên máy: cosine của vectơ gồm âm tiết mang nội dung
 * và cặp âm tiết liền nhau, có trọng số theo độ hiếm. Cách này bắt tốt kiểu viết lại phổ biến
 * (thay vài từ đồng nghĩa, đảo vế câu, thêm bớt từ nối) nhưng không bắt được câu viết lại bằng
 * từ ngữ khác hẳn; phần đó cần embedding đa ngôn ngữ (bộ chấm điểm cắm thêm qua tham số scorer).
 *
 * Vùng xám (giữa hai ngưỡng) có thể gửi cho mô hình chữ hỏi lại qua hàm confirm.
 */
import { STOP_SYLLABLES } from './stopwords';
import type { PreparedDoc } from './prepare';

export interface SentenceFeatures {
  vec: Map<string, number>;
  norm: number;
  content: Set<string>;
}

const BIGRAM = '\u0002';

export function sentenceFeatures(keys: string[]): SentenceFeatures {
  const vec = new Map<string, number>();
  const content = new Set<string>();
  const add = (k: string, w: number) => vec.set(k, (vec.get(k) ?? 0) + w);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const stop = STOP_SYLLABLES.has(k);
    if (!stop) {
      add(k, /^\d+$/.test(k) ? 1.5 : 1);
      content.add(k);
    }
    if (i + 1 < keys.length) {
      const both = stop && STOP_SYLLABLES.has(keys[i + 1]);
      add(k + BIGRAM + keys[i + 1], both ? 0.3 : 1.2);
    }
  }
  let n = 0;
  for (const v of vec.values()) n += v * v;
  return { vec, norm: Math.sqrt(n), content };
}

export function cosine(a: SentenceFeatures, b: SentenceFeatures): number {
  if (!a.norm || !b.norm) return 0;
  const [small, big] = a.vec.size < b.vec.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [k, v] of small.vec) {
    const w = big.vec.get(k);
    if (w) dot += v * w;
  }
  return dot / (a.norm * b.norm);
}

export interface SourceSentence {
  source: number;
  text: string;
  keys: string[];
  feat: SentenceFeatures;
}

export interface ParaphraseCandidate {
  sentence: number;
  t0: number;
  t1: number;
  source: number;
  srcText: string;
  similarity: number;
}

export interface ParaphraseOptions {
  /** Từ ngưỡng này trở lên: đánh dấu viết lại */
  high?: number;
  /** Từ ngưỡng này đến high: vùng xám, hỏi lại nếu có confirm */
  low?: number;
  /** Câu đã được phủ trên tỷ lệ này bởi so khớp nguyên văn thì bỏ qua */
  maxCovered?: number;
  minSyllables?: number;
}

// Ngưỡng hiệu chỉnh trên bộ mẫu nhỏ (8 câu viết lại: 0,47 đến 0,81; 6 câu cùng chủ đề nhưng khác ý: tối đa 0,37).
// [CẦN KIỂM CHỨNG trên bộ mẫu lớn từ trang thật]
export const PARAPHRASE_DEFAULTS: Required<ParaphraseOptions> = { high: 0.55, low: 0.4, maxCovered: 0.5, minSyllables: 8 };

/** Chỉ mục ngược âm tiết nội dung -> câu nguồn, để chỉ so những cặp có chung từ. */
export class SourceSentenceIndex {
  sentences: SourceSentence[] = [];
  private inv = new Map<string, number[]>();

  add(s: SourceSentence) {
    const id = this.sentences.length;
    this.sentences.push(s);
    for (const k of s.feat.content) {
      let arr = this.inv.get(k);
      if (!arr) this.inv.set(k, (arr = []));
      if (arr.length < 400) arr.push(id);
    }
  }

  candidates(f: SentenceFeatures, minShared = 3): number[] {
    const count = new Map<number, number>();
    for (const k of f.content) for (const id of this.inv.get(k) ?? []) count.set(id, (count.get(id) ?? 0) + 1);
    return [...count].filter(([, c]) => c >= minShared).map(([id]) => id);
  }
}

/** Tách câu của trang nguồn đã làm sạch (đơn giản hơn tách câu tài liệu, đủ cho so nghĩa). */
export function splitSourceSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+(?=[\p{Lu}\p{N}"“(])|\n+/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 20);
}

export function findParaphrases(
  doc: PreparedDoc,
  coverage: Uint8Array,
  index: SourceSentenceIndex,
  opts: ParaphraseOptions = {},
): ParaphraseCandidate[] {
  const o = { ...PARAPHRASE_DEFAULTS, ...opts };
  const out: ParaphraseCandidate[] = [];
  doc.sentences.forEach((s, i) => {
    const n = s.t1 - s.t0;
    if (n < o.minSyllables || s.quoted || s.reference) return;
    let cov = 0;
    for (let t = s.t0; t < s.t1; t++) cov += coverage[t];
    if (cov / n > o.maxCovered) return;
    const f = sentenceFeatures(doc.tokens.key.slice(s.t0, s.t1));
    let best = 0;
    let bestId = -1;
    for (const id of index.candidates(f)) {
      const sim = cosine(f, index.sentences[id].feat);
      if (sim > best) {
        best = sim;
        bestId = id;
      }
    }
    if (bestId >= 0 && best >= o.low) {
      const src = index.sentences[bestId];
      out.push({ sentence: i, t0: s.t0, t1: s.t1, source: src.source, srcText: src.text, similarity: Math.round(best * 100) / 100 });
    }
  });
  return out;
}
