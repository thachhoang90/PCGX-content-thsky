/**
 * So khớp chi tiết giữa tài liệu và một văn bản nguồn theo âm tiết.
 *
 * Cách làm:
 * 1. Lập chỉ mục mọi cụm n âm tiết (mặc định 5) của nguồn.
 * 2. Với mỗi vị trí trong tài liệu, tìm các đường chéo khớp và kéo dài tối đa (đoạn khớp nguyên văn).
 * 3. Nối các đoạn khớp liền nhau trên cùng nguồn nếu khoảng hở mỗi bên không quá maxGap âm tiết,
 *    để bắt câu bị thay, thêm hay bớt vài từ.
 * 4. Chọn tập đoạn không chồng nhau trên tài liệu, ưu tiên đoạn dài.
 *
 * Winnowing (chọn dấu vân tay) dùng cho kho nội bộ lớn ở giai đoạn sau; khi so một trang nguồn
 * cụ thể, dùng toàn bộ cụm n âm tiết sẽ chính xác hơn mà vẫn nhanh.
 */

export interface MatchSegment {
  /** Khoảng âm tiết trong tài liệu [ds, de) */
  ds: number;
  de: number;
  /** Khoảng âm tiết trong nguồn [ss, se) */
  ss: number;
  se: number;
  /** Số âm tiết khớp nguyên văn trong đoạn (phần còn lại là chỗ hở được nối) */
  exact: number;
}

export interface MatchOptions {
  n?: number;
  maxGap?: number;
  /** Độ dài tối thiểu một đoạn trùng sau khi nối, tính bằng âm tiết */
  minSegment?: number;
  /** Bỏ qua cụm xuất hiện quá nhiều lần trong nguồn (khuôn mẫu lặp) */
  maxPostings?: number;
}

const SEP = '\u0001';
/** Khoảng hở dài nhất được xét khi nối hai đoạn chỉ khác nhau do thay từ */
const LONG_GAP = 12;

export function ngramIndex(keys: string[], n: number, maxPostings = 64): Map<string, number[]> {
  const idx = new Map<string, number[]>();
  for (let i = 0; i + n <= keys.length; i++) {
    const g = keys.slice(i, i + n).join(SEP);
    let arr = idx.get(g);
    if (!arr) idx.set(g, (arr = []));
    if (arr.length < maxPostings) arr.push(i);
  }
  return idx;
}

interface Run {
  ds: number;
  de: number;
  ss: number;
  se: number;
}

/** Các đoạn khớp nguyên văn tối đa, dài ít nhất n âm tiết. */
export function exactRuns(doc: string[], src: string[], n = 5, srcIndex?: Map<string, number[]>, maxPostings = 64): Run[] {
  if (doc.length < n || src.length < n) return [];
  const idx = srcIndex ?? ngramIndex(src, n, maxPostings);
  const runs: Run[] = [];
  // Đánh dấu đường chéo đã dùng để không sinh đoạn trùng lặp: khóa = ds - ss, giá trị = de lớn nhất
  const covered = new Map<number, number>();
  for (let i = 0; i + n <= doc.length; i++) {
    const g = doc.slice(i, i + n).join(SEP);
    const posts = idx.get(g);
    if (!posts) continue;
    for (const j of posts) {
      const diag = i - j;
      const until = covered.get(diag);
      if (until !== undefined && until > i) continue;
      let k = n;
      while (i + k < doc.length && j + k < src.length && doc[i + k] === src[j + k]) k++;
      runs.push({ ds: i, de: i + k, ss: j, se: j + k });
      covered.set(diag, i + k);
    }
  }
  return runs;
}

export function matchTokens(doc: string[], src: string[], opts: MatchOptions = {}, srcIndex?: Map<string, number[]>): MatchSegment[] {
  const n = opts.n ?? 5;
  const maxGap = opts.maxGap ?? 3;
  const minSegment = opts.minSegment ?? 8;
  const runs = exactRuns(doc, src, n, srcIndex, opts.maxPostings ?? 64);
  if (!runs.length) return [];

  // Nối các đoạn theo thứ tự trên tài liệu, cùng hướng trên nguồn
  runs.sort((a, b) => a.ds - b.ds || a.ss - b.ss);
  const chains: MatchSegment[] = [];
  const used = new Uint8Array(runs.length);
  for (let a = 0; a < runs.length; a++) {
    if (used[a]) continue;
    used[a] = 1;
    const seg: MatchSegment = { ...runs[a], exact: runs[a].de - runs[a].ds };
    let extended = true;
    while (extended) {
      extended = false;
      for (let b = a + 1; b < runs.length; b++) {
        if (used[b]) continue;
        const r = runs[b];
        if (r.ds > seg.de + LONG_GAP) break;
        const dGap = r.ds - seg.de;
        const sGap = r.ss - seg.se;
        const small = dGap >= -n && dGap <= maxGap && sGap >= -n && sGap <= maxGap;
        // Khoảng hở dài hơn nhưng cùng độ dài hai bên (chỉ thay từ): nối nếu số âm tiết khác nhau không quá maxGap
        let substituted = false;
        if (!small && dGap === sGap && dGap > 0 && dGap <= LONG_GAP) {
          let diff = 0;
          for (let k = 0; k < dGap; k++) if (doc[seg.de + k] !== src[seg.se + k]) diff++;
          substituted = diff <= maxGap;
        }
        if ((small || substituted) && r.de > seg.de) {
          used[b] = 1;
          const overlap = Math.max(0, seg.de - r.ds);
          seg.exact += r.de - r.ds - overlap;
          seg.de = r.de;
          seg.se = Math.max(seg.se, r.se);
          extended = true;
        }
      }
    }
    chains.push(seg);
  }

  // Chọn đoạn không chồng nhau trên tài liệu, ưu tiên số âm tiết khớp nguyên văn
  chains.sort((a, b) => b.exact - a.exact || b.de - b.ds - (a.de - a.ds));
  const taken = new Uint8Array(doc.length);
  const result: MatchSegment[] = [];
  for (const c of chains) {
    let ds = c.ds;
    let de = c.de;
    while (ds < de && taken[ds]) ds++;
    while (de > ds && taken[de - 1]) de--;
    if (de - ds < minSegment) continue;
    let clash = false;
    for (let t = ds; t < de; t++) if (taken[t]) { clash = true; break; }
    if (clash) continue;
    const shrunk = ds - c.ds + (c.de - de);
    result.push({ ds, de, ss: c.ss + (ds - c.ds), se: c.se - (c.de - de), exact: Math.max(0, c.exact - shrunk) });
    taken.fill(1, ds, de);
  }
  return result.sort((a, b) => a.ds - b.ds);
}

/** Kiểm tra nhanh: hai chuỗi khóa có chung ít nhất một cụm n âm tiết không (dùng để lọc snippet). */
export function sharesNgram(a: string[], bIndex: Map<string, number[]>, n: number): number {
  let hits = 0;
  for (let i = 0; i + n <= a.length; i++) if (bIndex.has(a.slice(i, i + n).join(SEP))) hits++;
  return hits;
}

/**
 * Chọn dấu vân tay bằng winnowing (Schleimer, Wilkerson, Aiken 2003).
 * Trả về các cặp [mã băm, vị trí]. Dùng cho kho tài liệu nội bộ.
 */
export function winnow(keys: string[], n = 5, w = 4): Array<[number, number]> {
  const hashes: number[] = [];
  for (let i = 0; i + n <= keys.length; i++) hashes.push(fnv1a(keys.slice(i, i + n).join(SEP)));
  const out: Array<[number, number]> = [];
  let lastPos = -1;
  for (let i = 0; i + w <= hashes.length; i++) {
    let minPos = i;
    for (let k = i + 1; k < i + w; k++) if (hashes[k] <= hashes[minPos]) minPos = k;
    if (minPos !== lastPos) {
      out.push([hashes[minPos], minPos]);
      lastPos = minPos;
    }
  }
  return out;
}

export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
