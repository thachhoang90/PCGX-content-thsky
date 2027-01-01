/**
 * Bộ điều phối quét web (thuật toán mục "Thuật toán quét web tối ưu chi phí" trong kế hoạch v2).
 *
 * Tiền chỉ tốn ở lượt tìm kiếm. Vì vậy: tìm ít câu nhưng chọn đúng câu, và khi đã thấy một trang
 * nguồn thì tải cả trang về so với toàn bộ tài liệu, bỏ các câu đã được trang đó phủ khỏi hàng đợi.
 */
import { prepare, type PreparedDoc } from './prepare';
import {
  MODES,
  buildBlocks,
  keywordQueryText,
  makeQuery,
  queryText,
  scoreSentences,
  segmentQueries,
  tokenWeights,
  type SegmentUnit,
  type Block,
  type Query,
  type ScanMode,
  type SentenceScore,
} from './query';
import { matchTokens, ngramIndex, sharesNgram } from './match';
import { tokenize } from './segment';
import { cleanText } from './normalize';
import { hostOf, isExcludedHost } from './html';
import { attribute, type Attribution, type SourceResult, type SourceSegment } from './report';
import { PARAPHRASE_DEFAULTS, SourceSentenceIndex, findParaphrases, sentenceFeatures, splitSourceSentences, type ParaphraseCandidate } from './paraphrase';

/**
 * google: Google qua Serper. bing: Bing qua DataForSEO. brave: Brave Search API, nguồn dự phòng
 * khi Serper chưa có khóa, hết lượt hoặc lỗi.
 */
export type Engine = 'google' | 'bing' | 'brave';

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
}

/** Gọi tìm kiếm theo lô: mỗi truy vấn trả về danh sách kết quả (tối đa 10). */
export type SearchFn = (engine: Engine, queries: string[], signal?: AbortSignal) => Promise<SearchHit[][]>;

/** Tải trang nguồn và trả về chữ (HTML hoặc PDF đã được nền tảng tự đổi sang chữ). */
export type FetchFn = (url: string, signal?: AbortSignal) => Promise<{ text: string; title?: string } | null>;

export interface ScanProgress {
  phase: 'prepare' | 'search' | 'deepen' | 'fallback' | 'finish';
  queriesDone: number;
  queriesPlanned: number;
  google: number;
  bing: number;
  brave: number;
  pagesFetched: number;
  sourcesFound: number;
  coveredPercent: number;
}

export interface ScanOptions {
  mode: ScanMode;
  /** google: tìm chính; brave: dự phòng khi Google không dùng được (hoặc tìm chính nếu tắt Google); bing: bổ sung đoạn không ra kết quả */
  engines: { google: boolean; bing: boolean; brave?: boolean };
  /**
   * Quét theo phân đoạn: tìm từng câu (sentence) hoặc từng đoạn văn (paragraph) thay vì lấy mẫu theo khối.
   * Tốn nhiều lượt hơn nhưng không sót đoạn chép ngắn. Câu đã được trang nguồn phủ vẫn được bỏ qua.
   */
  segment?: SegmentUnit | null;
  search: SearchFn;
  fetchPage: FetchFn;
  excludeDomains?: string[];
  excludeQuotes?: boolean;
  excludeReferences?: boolean;
  /** Độ dài tối thiểu một đoạn trùng (âm tiết) */
  minSegment?: number;
  /** Trần số lượt tìm (theo hạn mức còn lại) */
  maxQueries?: number;
  /** Số truy vấn gửi mỗi lô */
  batchSize?: number;
  /** Số trang tải song song */
  fetchConcurrency?: number;
  onProgress?: (p: ScanProgress) => void;
  signal?: AbortSignal;
  /** Bắt đoạn viết lại trong các trang đã tải (mặc định bật) */
  paraphrase?: boolean;
  /** Hỏi lại mô hình chữ cho cặp câu ở vùng xám; trả về true nếu cùng ý. Không truyền thì bỏ qua vùng xám. */
  confirmParaphrase?: (pairs: Array<{ a: string; b: string }>, signal?: AbortSignal) => Promise<boolean[]>;
  /**
   * Nhờ mô hình chữ chọn cụm truy vấn đặc trưng cho câu đại diện của mỗi khối (thử nghiệm).
   * Trả về cụm chép nguyên văn từ câu, hoặc null. Cụm không khớp nguyên văn thì giữ cách chấm điểm thường.
   */
  refineQueries?: (sentences: string[], signal?: AbortSignal) => Promise<Array<string | null>>;
}

export interface ScanStats {
  mode: ScanMode;
  google: number;
  bing: number;
  brave?: number;
  pagesFetched: number;
  pagesFailed: number;
  /** Đã chuyển từ Google sang Brave giữa chừng */
  switchedToBrave?: boolean;
  segment?: SegmentUnit | null;
  sentencesQueried: number;
  eligibleSentences: number;
  blocks: number;
  stoppedByBudget: boolean;
  durationMs: number;
  paraphraseFound: number;
  paraphraseGray: number;
  paraphraseConfirmed: number;
  queriesRefined?: number;
}

export interface ScanReport {
  version: 1;
  createdAt: string;
  text: string;
  mode: ScanMode;
  options: { excludeQuotes: boolean; excludeReferences: boolean; minSegment: number };
  sources: SourceResult[];
  percent: number;
  percentExact: number;
  percentParaphrase: number;
  stats: ScanStats;
  queries: Array<{ text: string; engine: Engine; hits: number }>;
  warnings: string[];
}

interface SourceState extends SourceResult {
  keys?: string[];
  pageText?: string;
  pageStarts?: Int32Array;
  pageEnds?: Int32Array;
  snippets: string[];
  hitCount: number;
}

class AbortError extends Error {
  constructor() {
    super('Đã dừng quét');
    this.name = 'AbortError';
  }
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new AbortError();
}

async function pool<T>(items: T[], limit: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const x = items[i++];
      await fn(x);
    }
  });
  await Promise.all(workers);
}

export async function scanWeb(input: string | PreparedDoc, opts: ScanOptions): Promise<ScanReport> {
  const t0 = Date.now();
  const doc = typeof input === 'string' ? prepare(input) : input;
  const cfg = MODES[opts.mode];
  const minSegment = opts.minSegment ?? 8;
  const excludeQuotes = opts.excludeQuotes ?? true;
  const excludeReferences = opts.excludeReferences ?? true;
  const batchSize = opts.batchSize ?? 8;
  const maxQueries = opts.maxQueries ?? Infinity;
  const excluded = opts.excludeDomains ?? [];
  const warnings: string[] = [];
  if (doc.legacyEncoding) {
    warnings.push(
      `Văn bản có vẻ gõ bằng bảng mã cũ (${doc.legacyEncoding.toUpperCase()}). Kết quả sẽ không chính xác; hãy đổi sang Unicode trước khi quét.`,
    );
  }

  const keys = doc.tokens.key;
  const docIndex5 = ngramIndex(keys, 5, 8);
  const weights = tokenWeights(doc);
  const scores = scoreSentences(doc, weights);
  const blocks = buildBlocks(doc, scores, cfg.blockSize);
  const coverage = new Uint8Array(keys.length); // 1 = đã có trang nguồn phủ
  const sources = new Map<string, SourceState>();
  const queriedSentences = new Set<number>();
  const blockHits = new Map<number, number>(); // khối -> tổng số kết quả tìm được
  const blockFound = new Set<number>(); // khối có ít nhất một nguồn khớp
  const zeroHitSentences = new Set<number>(); // câu đã tìm mà không có kết quả
  const queryLog: ScanReport['queries'] = [];
  const stats: ScanStats = {
    mode: opts.mode,
    google: 0,
    bing: 0,
    brave: 0,
    pagesFetched: 0,
    pagesFailed: 0,
    segment: opts.segment ?? null,
    sentencesQueried: 0,
    eligibleSentences: scores.filter((s) => s.eligible).length,
    blocks: blocks.length,
    stoppedByBudget: false,
    durationMs: 0,
    paraphraseFound: 0,
    paraphraseGray: 0,
    paraphraseConfirmed: 0,
  };
  const sentIndex = new SourceSentenceIndex();
  const fetchedUrls = new Set<string>();
  let planned = 0;
  let nextId = 0;
  let stopAll = false;
  // Công cụ tìm chính: Google; không có Google thì Brave. Google lỗi hoặc hết lượt giữa chừng thì chuyển sang Brave.
  let primaryEngine: Engine | null = opts.engines.google ? 'google' : opts.engines.brave ? 'brave' : null;
  const maxPages = opts.segment ? Math.max(cfg.maxPages, 60) : cfg.maxPages;
  const searched = () => stats.google + stats.bing + (stats.brave ?? 0);

  const coveredRatio = (a: number, b: number) => {
    if (b <= a) return 1;
    let c = 0;
    for (let t = a; t < b; t++) c += coverage[t];
    return c / (b - a);
  };

  const progress = (phase: ScanProgress['phase']) => {
    if (!opts.onProgress) return;
    let cov = 0;
    for (let t = 0; t < coverage.length; t++) cov += coverage[t];
    opts.onProgress({
      phase,
      queriesDone: searched(),
      queriesPlanned: planned,
      google: stats.google,
      bing: stats.bing,
      brave: stats.brave ?? 0,
      pagesFetched: stats.pagesFetched,
      sourcesFound: [...sources.values()].filter((s) => s.segments.length).length,
      coveredPercent: coverage.length ? Math.round((100 * cov) / coverage.length) : 0,
    });
  };

  const budgetLeft = () => maxQueries - searched();

  /** So một trang nguồn với cả tài liệu, ghi đoạn khớp, cập nhật độ phủ. */
  const compareSource = (src: SourceState) => {
    if (!src.keys) return;
    const segs = matchTokens(keys, src.keys, { n: 5, maxGap: 3, minSegment });
    src.segments = segs.map<SourceSegment>((m) => ({
      ds: m.ds,
      de: m.de,
      exact: m.exact,
      kind: m.exact >= m.de - m.ds ? 'exact' : 'near',
      srcText: src.pageText!.slice(src.pageStarts![m.ss], src.pageEnds![Math.max(m.ss, m.se - 1)]).slice(0, 2000),
    }));
    for (const s of segs) coverage.fill(1, s.ds, s.de);
  };

  /** Khi không tải được trang: so đoạn trích của kết quả tìm kiếm với tài liệu. */
  const compareSnippets = (src: SourceState) => {
    const joined = cleanText(src.snippets.join(' … '));
    const tk = tokenize(joined);
    const segs = matchTokens(keys, tk.key, { n: 4, maxGap: 2, minSegment: Math.min(minSegment, 6) });
    src.segments = segs.map<SourceSegment>((m) => ({
      ds: m.ds,
      de: m.de,
      exact: m.exact,
      kind: 'snippet',
      srcText: joined.slice(tk.start[m.ss], tk.end[Math.max(m.ss, m.se - 1)]),
    }));
    src.confidence = 'low';
    // đoạn trích không đáng tin bằng trang đầy đủ: không coi là đã phủ để vẫn tìm tiếp
  };

  const fetchAndCompare = async (src: SourceState) => {
    if (fetchedUrls.has(src.url)) return;
    fetchedUrls.add(src.url);
    checkAbort(opts.signal);
    let page: { text: string; title?: string } | null = null;
    try {
      page = await opts.fetchPage(src.url, opts.signal);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
      page = null;
    }
    if (page && page.text && page.text.length > 80) {
      stats.pagesFetched++;
      const text = cleanText(page.text);
      const tk = tokenize(text);
      src.keys = tk.key;
      src.pageText = text;
      src.pageStarts = tk.start;
      src.pageEnds = tk.end;
      if (page.title) src.title = page.title;
      src.confidence = 'high';
      compareSource(src);
      if (opts.paraphrase !== false) {
        for (const st of splitSourceSentences(text)) {
          const k = tokenize(st).key;
          if (k.length >= 8) sentIndex.add({ source: src.id, text: st, keys: k, feat: sentenceFeatures(k) });
        }
      }
      if (!src.segments.length) compareSnippets(src);
      // trang đã tải xong thì giải phóng bộ nhớ chữ, giữ đoạn trích srcText
      src.keys = undefined;
      src.pageText = undefined;
      src.pageStarts = src.pageEnds = undefined;
    } else {
      stats.pagesFailed++;
      compareSnippets(src);
    }
  };

  /** engine 'google' nghĩa là công cụ tìm chính (Google, hoặc Brave khi đã chuyển). */
  const runQueries = async (queries: Array<Query>, engine: Engine) => {
    if (stopAll) return;
    const todo = queries.filter((q) => coveredRatio(q.t0, q.t1) < 0.6);
    // Quét theo phân đoạn: lô đầu nhỏ (2, rồi 4 truy vấn) để trang nguồn tìm được sớm phủ các câu sau, đỡ tốn lượt
    let size = opts.segment ? Math.min(batchSize, 2) : batchSize;
    let i = 0;
    while (i < todo.length) {
      checkAbort(opts.signal);
      const eng: Engine | null = engine === 'google' ? primaryEngine : engine;
      if (!eng) return;
      const left = budgetLeft();
      if (left <= 0) {
        stats.stoppedByBudget = true;
        return;
      }
      // bỏ những truy vấn mà lô trước đã phủ
      const batch = todo.slice(i, i + size).filter((q) => coveredRatio(q.t0, q.t1) < 0.6).slice(0, left);
      if (!batch.length) {
        i += size;
        continue;
      }
      let results: SearchHit[][];
      try {
        results = await opts.search(eng, batch.map((q) => q.text), opts.signal);
      } catch (e) {
        // Máy chủ báo hết hạn mức: dừng tìm, vẫn trả báo cáo với phần đã quét
        if ((e as Error)?.name === 'QuotaError') {
          stats.stoppedByBudget = true;
          warnings.push((e as Error).message);
          stopAll = true;
          return;
        }
        if ((e as Error)?.name === 'ProviderError') {
          const msg = (e as Error).message;
          // Google (Serper) chưa có khóa, hết lượt hoặc lỗi: chuyển sang Brave rồi gửi lại đúng lô này
          if (eng === 'google' && opts.engines.brave) {
            primaryEngine = 'brave';
            stats.switchedToBrave = true;
            warnings.push(`Không tìm được trên Google (${msg}). Đã chuyển sang Brave Search cho phần còn lại.`);
            continue; // gửi lại đúng lô này, lần này qua Brave
          }
          if (engine === 'google') primaryEngine = null;
          // Chưa tìm được gì và không còn công cụ nào khác thì báo lỗi; còn lại thì dừng công cụ này, vẫn lập báo cáo
          if (!searched() && engine === 'google' && !opts.engines.bing) throw e;
          warnings.push(`${ENGINE_LABEL[eng]} không dùng được (${msg}).` + (engine === 'google' && opts.engines.bing ? ' Chuyển sang tìm trên Bing.' : ' Báo cáo chỉ gồm phần đã tìm trước đó.'));
          return;
        }
        throw e;
      }
      if (eng === 'google') stats.google += batch.length;
      else if (eng === 'bing') stats.bing += batch.length;
      else stats.brave = (stats.brave ?? 0) + batch.length;
      const toFetch: SourceState[] = [];
      batch.forEach((q, qi) => {
        const hits = results[qi] ?? [];
        queryLog.push({ text: q.text, engine: eng, hits: hits.length });
        queriedSentences.add(q.sentence);
        if (!hits.length) zeroHitSentences.add(q.sentence);
        else zeroHitSentences.delete(q.sentence);
        blockHits.set(q.block, (blockHits.get(q.block) ?? 0) + hits.length);
        let picked = 0;
        hits.slice(0, 10).forEach((h, rank) => {
          if (!h.url || isExcludedHost(h.url, excluded)) return;
          let src = sources.get(h.url);
          if (!src) {
            src = {
              id: nextId++,
              url: h.url,
              title: h.title || hostOf(h.url),
              engine: eng,
              confidence: 'low',
              segments: [],
              percent: 0,
              rawPercent: 0,
              snippets: [],
              hitCount: 0,
            };
            sources.set(h.url, src);
          }
          src.hitCount++;
          if (h.snippet) src.snippets.push(h.snippet);
          if (fetchedUrls.has(h.url)) return;
          // Chỉ tải trang có đoạn trích khớp với tài liệu, hoặc trang xuất hiện lặp lại, hoặc 2 kết quả đầu
          const snipKeys = tokenize(cleanText(h.snippet || '')).key;
          const snippetMatch = sharesNgram(snipKeys, docIndex5, 5) > 0;
          if ((snippetMatch || src.hitCount >= 2 || rank < 2) && picked < 4) {
            picked++;
            toFetch.push(src);
          }
        });
      });
      const room = Math.max(0, maxPages - fetchedUrls.size);
      const uniq = [...new Set(toFetch)].slice(0, room);
      await pool(uniq, opts.fetchConcurrency ?? 4, fetchAndCompare);
      for (const src of uniq) for (const s of src.segments) markBlocks(s.ds, s.de);
      progress('search');
      i += size;
      size = Math.min(batchSize, size * 2);
    }
  };

  const markBlocks = (a: number, b: number) => {
    for (const bl of blocks) if (bl.t0 < b && a < bl.t1) blockFound.add(bl.index);
  };

  progress('prepare');

  // Lượt 1: mỗi khối một câu điểm cao nhất (hoặc mọi câu, mọi đoạn khi quét theo phân đoạn), tìm trên công cụ chính
  const primary: Query[] = opts.segment
    ? segmentQueries(doc, scores, blocks, opts.segment)
    : blocks.filter((b) => b.ranked.length).map((b) => makeQuery(doc, scores[b.ranked[0]], b.index));
  planned = primary.length;
  if (opts.refineQueries && primary.length) {
    try {
      const picks = await opts.refineQueries(
        primary.map((q) => doc.text.slice(doc.sentences[q.sentence].s, doc.sentences[q.sentence].e)),
        opts.signal,
      );
      let n = 0;
      primary.forEach((q, i) => {
        const w = locatePhrase(doc, q.sentence, picks[i]);
        if (w) {
          q.t0 = w[0];
          q.t1 = w[1];
          q.text = queryText(doc, w[0], w[1], true);
          n++;
        }
      });
      stats.queriesRefined = n;
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
      warnings.push('Không nhờ được mô hình chọn cụm truy vấn, dùng cách chấm điểm thường: ' + (e as Error).message);
    }
  }
  if (primaryEngine) await runQueries(primary, 'google');

  // Lượt 2a: khối có nguồn nhưng chưa phủ hết thì tìm thêm câu lân cận
  if (primaryEngine && cfg.extraPerBlock > 0) {
    const extra: Query[] = [];
    for (const b of blocks) {
      if (!blockFound.has(b.index)) continue;
      if (coveredRatio(b.t0, b.t1) >= 0.8) continue;
      // Ưu tiên cửa sổ thứ hai của câu đã tìm mà không ra gì (có thể phần đó bị sửa), rồi tới câu chưa tìm
      const cand: Query[] = [];
      for (const i of b.ranked) {
        if (!sentenceUncovered(scores[i])) continue;
        if (queriedSentences.has(i)) {
          if (scores[i].alt && zeroHitSentences.has(i)) cand.push(makeQuery(doc, scores[i], b.index, true));
        } else cand.push(makeQuery(doc, scores[i], b.index));
      }
      extra.push(...cand.slice(0, cfg.extraPerBlock));
    }
    planned += extra.length;
    progress('deepen');
    await runQueries(extra, 'google');
  }

  // Lượt 2b: khối Google không ra kết quả nào thì gửi cùng truy vấn sang Bing
  if (opts.engines.bing && !stopAll) {
    const hasPrimary = primaryEngine !== null;
    // Quét theo phân đoạn: câu nào công cụ chính không ra kết quả thì gửi đúng câu đó sang Bing.
    // Quét thường: khối không ra gì thì dùng câu xếp hạng thứ hai của khối (nếu có) để tăng cơ hội khi câu đầu bị sửa.
    const fallback = opts.segment
      ? primary.filter((q) => !hasPrimary || !queriedSentences.has(q.sentence) || zeroHitSentences.has(q.sentence))
      : primary
      .filter((q) => !hasPrimary || ((blockHits.get(q.block) ?? 0) === 0 && !blockFound.has(q.block)))
      .map((q) => {
        if (!hasPrimary) return q;
        const b = blocks[q.block];
        const next = b.ranked.find((i) => i !== q.sentence && !queriedSentences.has(i));
        return next !== undefined ? makeQuery(doc, scores[next], b.index) : q;
      });
    planned += fallback.length;
    progress('fallback');
    await runQueries(fallback, 'bing');
  }

  // Chế độ Kỹ: truy vấn từ khóa không ngoặc kép cho khối vẫn chưa tìm thấy gì
  if (cfg.keywordQueries && primaryEngine) {
    const kw: Query[] = [];
    for (const b of blocks) {
      if (blockFound.has(b.index) || !b.ranked.length) continue;
      const sc = scores[b.ranked[0]];
      const s = doc.sentences[sc.index];
      const text = keywordQueryText(doc, s.t0, s.t1, weights);
      if (text.split(' ').length >= 5) kw.push({ ...makeQuery(doc, sc, b.index), text, exact: false });
    }
    planned += kw.length;
    progress('fallback');
    await runQueries(kw, 'google');
  }

  function sentenceUncovered(sc: SentenceScore) {
    const s = doc.sentences[sc.index];
    return coveredRatio(s.t0, s.t1) < 0.5;
  }

  // Bắt đoạn viết lại trong các trang đã tải
  if (opts.paraphrase !== false && sentIndex.sentences.length) {
    progress('finish');
    const cands = findParaphrases(doc, coverage, sentIndex);
    const byId = new Map([...sources.values()].map((s) => [s.id, s]));
    const accept = (c: ParaphraseCandidate) => {
      const src = byId.get(c.source);
      if (!src) return;
      if (src.confidence === 'low' && !src.segments.length) src.confidence = 'high';
      src.segments.push({ ds: c.t0, de: c.t1, exact: 0, kind: 'paraphrase', srcText: c.srcText.slice(0, 2000), similarity: c.similarity });
    };
    const gray: ParaphraseCandidate[] = [];
    for (const c of cands) {
      if (c.similarity >= PARAPHRASE_DEFAULTS.high) {
        accept(c);
        stats.paraphraseFound++;
      } else gray.push(c);
    }
    stats.paraphraseGray = gray.length;
    if (gray.length && opts.confirmParaphrase) {
      for (let i = 0; i < gray.length; i += 10) {
        const batch = gray.slice(i, i + 10);
        try {
          const ok = await opts.confirmParaphrase(
            batch.map((c) => ({ a: doc.text.slice(doc.tokens.start[c.t0], doc.tokens.end[c.t1 - 1]), b: c.srcText })),
            opts.signal,
          );
          batch.forEach((c, j) => {
            if (ok[j]) {
              accept(c);
              stats.paraphraseConfirmed++;
            }
          });
        } catch (e) {
          if ((e as Error)?.name === 'AbortError') throw e;
          warnings.push('Không hỏi lại được mô hình chữ cho các câu nghi viết lại: ' + (e as Error).message);
          break;
        }
      }
    }
  }

  stats.sentencesQueried = queriedSentences.size;
  stats.durationMs = Date.now() - t0;

  const list: SourceResult[] = [...sources.values()]
    .filter((s) => s.segments.length)
    .map((s) => ({
      id: s.id,
      url: s.url,
      title: s.title,
      engine: s.engine,
      confidence: s.confidence,
      segments: s.segments,
      percent: 0,
      rawPercent: 0,
    }));
  const att = attribute(doc, list, { excludeQuotes, excludeReferences });
  finalizePercents(doc, list, att, { excludeQuotes, excludeReferences });
  list.sort((a, b) => b.percent - a.percent || b.rawPercent - a.rawPercent);
  progress('finish');

  return {
    version: 1,
    createdAt: new Date().toISOString(),
    text: doc.text,
    mode: opts.mode,
    options: { excludeQuotes, excludeReferences, minSegment },
    sources: list,
    percent: att.percent,
    percentExact: att.percentExact,
    percentParaphrase: att.percentParaphrase,
    stats,
    queries: queryLog,
    warnings,
  };
}

/** Gán tỷ lệ cho từng nguồn sau khi chia phần (percent) và khi xét riêng (rawPercent). */
export function finalizePercents(
  doc: PreparedDoc,
  list: SourceResult[],
  att: Attribution,
  opts: { excludeQuotes: boolean; excludeReferences: boolean },
) {
  const counted = att.countedTokens || 1;
  for (const s of list) {
    s.percent = att.perSource.get(s.id) ?? 0;
    const mark = new Uint8Array(doc.tokens.key.length);
    for (const seg of s.segments) mark.fill(1, seg.ds, seg.de);
    let c = 0;
    for (let t = 0; t < mark.length; t++) {
      if (!mark[t]) continue;
      if (opts.excludeQuotes && doc.tokenQuoted[t]) continue;
      if (opts.excludeReferences && doc.tokenReference[t]) continue;
      c++;
    }
    s.rawPercent = Math.round((1000 * c) / counted) / 10;
  }
}

/** Tính lại báo cáo khi người dùng bỏ qua một số nguồn. */
export function recomputeReport(report: ScanReport, ignored: ReadonlySet<number>) {
  const doc = prepare(report.text, true);
  const att = attribute(doc, report.sources, { ...report.options, ignored });
  return { ...att, doc };
}

export type { Block };

export const ENGINE_LABEL: Record<Engine, string> = { google: 'Google', bing: 'Bing', brave: 'Brave Search' };

/** Tìm cụm (chép từ câu) trong câu theo khóa âm tiết; trả về khoảng âm tiết nếu dài 6 đến 14 âm tiết. */
export function locatePhrase(doc: PreparedDoc, sentence: number, phrase: string | null | undefined): [number, number] | null {
  if (!phrase) return null;
  const pk = tokenize(cleanText(phrase.replace(/["“”]/g, ''))).key;
  if (pk.length < 6 || pk.length > 14) return null;
  const s = doc.sentences[sentence];
  const keys = doc.tokens.key;
  for (let a = s.t0; a + pk.length <= s.t1; a++) {
    let ok = true;
    for (let k = 0; k < pk.length; k++) if (keys[a + k] !== pk[k]) { ok = false; break; }
    if (ok) return [a, a + pk.length];
  }
  return null;
}

/** Tóm tắt nguồn tìm kiếm đã dùng, ví dụ "12 lượt Google, 3 lượt Brave Search, quét theo câu". */
export function searchSummary(s: Pick<ScanStats, 'google' | 'bing' | 'brave' | 'segment' | 'switchedToBrave'>): string {
  const parts: string[] = [];
  if (s.google || (!s.brave && !s.bing)) parts.push(`${s.google} lượt Google`);
  if (s.brave) parts.push(`${s.brave} lượt Brave Search${s.switchedToBrave ? ' (dự phòng)' : ''}`);
  if (s.bing) parts.push(`${s.bing} lượt Bing`);
  if (s.segment) parts.push(s.segment === 'sentence' ? 'quét theo câu' : 'quét theo đoạn');
  return parts.join(', ');
}
