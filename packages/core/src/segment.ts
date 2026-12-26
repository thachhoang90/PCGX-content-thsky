/**
 * Tách âm tiết và tách câu tiếng Việt.
 *
 * Tiếng Việt viết cách giữa các âm tiết, nên đơn vị so khớp là âm tiết, không cần tách từ ghép.
 * Mỗi âm tiết giữ vị trí ký tự trong văn bản đã làm sạch để tô màu kết quả.
 */
import { syllableKey } from './normalize';

export interface Tokens {
  /** Vị trí ký tự bắt đầu của âm tiết i */
  start: Int32Array;
  /** Vị trí ký tự kết thúc (không bao gồm) */
  end: Int32Array;
  /** Khóa so khớp */
  key: string[];
  /** Âm tiết viết hoa chữ đầu */
  cap: Uint8Array;
  /** Âm tiết là số */
  num: Uint8Array;
}

export interface Sentence {
  /** Vị trí ký tự */
  s: number;
  e: number;
  /** Khoảng âm tiết [t0, t1) */
  t0: number;
  t1: number;
  para: number;
  /** Phần lớn câu nằm trong ngoặc kép */
  quoted: boolean;
  /** Câu thuộc mục tài liệu tham khảo */
  reference: boolean;
}

const TOKEN_RE = /[\p{L}\p{M}\p{N}]+/gu;

export function tokenize(text: string): Tokens {
  const starts: number[] = [];
  const ends: number[] = [];
  const keys: string[] = [];
  const caps: number[] = [];
  const nums: number[] = [];
  TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_RE.exec(text))) {
    const w = m[0];
    starts.push(m.index);
    ends.push(m.index + w.length);
    keys.push(syllableKey(w));
    const first = w[0];
    caps.push(first !== first.toLowerCase() ? 1 : 0);
    nums.push(/^\p{N}+$/u.test(w) ? 1 : 0);
  }
  return {
    start: Int32Array.from(starts),
    end: Int32Array.from(ends),
    key: keys,
    cap: Uint8Array.from(caps),
    num: Uint8Array.from(nums),
  };
}

/** Viết tắt hay gặp trong văn bản tiếng Việt, đặc biệt văn bản y khoa, hành chính. */
const ABBREVIATIONS = new Set(
  [
    'TS', 'PGS', 'GS', 'BS', 'ThS', 'CN', 'KS', 'DS', 'ĐD', 'BSCKI', 'BSCKII', 'BSNT', 'TTƯT', 'NGƯT',
    'TP', 'Tp', 'Q', 'P', 'TX', 'TT', 'H', 'X', 'BV', 'Bs', 'Ths', 'Ts', 'Gs', 'Pgs',
    'ông', 'bà', 'St', 'Dr', 'Mr', 'Mrs', 'Ms', 'Prof', 'Th', 'tr', 'Tr', 'tp', 'vd', 'VD', 'v', 'Nxb', 'NXB',
    'No', 'Vol', 'pp', 'Fig', 'al', 'etc', 'Ltd', 'Co', 'Inc', 'TW', 'Tw', 'Đ', 'Ch',
  ].map((a) => a.toLowerCase()),
);

const OPEN_QUOTES = new Set(['“', '"', '„', '«', '‘']);

/** Dòng tiêu đề mở đầu mục tài liệu tham khảo. */
const REFERENCE_HEADING =
  /^\s*(?:[IVX\d]+[.)]\s*)?(tài liệu tham khảo|danh mục tài liệu tham khảo|tài liệu trích dẫn|nguồn tham khảo|references|bibliography)\s*:?\s*$/iu;

function isSentenceStartChar(ch: string | undefined): boolean {
  if (!ch) return true;
  if (OPEN_QUOTES.has(ch) || ch === '(' || ch === '[' || ch === '-' || ch === '–' || ch === '•') return true;
  if (/\p{N}/u.test(ch)) return true;
  return /\p{Lu}/u.test(ch);
}

/** Tách văn bản (đã làm sạch) thành câu, gắn cờ trích dẫn và tài liệu tham khảo. */
export function splitSentences(text: string, tokens: Tokens): Sentence[] {
  const out: Sentence[] = [];
  const quotedMask = quoteMask(text);
  let inReferences = false;
  let para = 0;
  let tokenCursor = 0;

  const lines = text.split('\n');
  let lineStart = 0;
  for (const line of lines) {
    const ls = lineStart;
    lineStart += line.length + 1;
    if (!line.trim()) {
      para++;
      continue;
    }
    if (REFERENCE_HEADING.test(line)) inReferences = true;

    // Các điểm cắt câu trong dòng
    const cuts: number[] = [];
    const re = /[.!?…;]+["”’»)\]]*(?=\s+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      const punct = m[0];
      const end = m.index + punct.length;
      // dấu chấm phẩy chỉ là ranh giới mềm, không cắt
      if (punct[0] === ';') continue;
      let j = end;
      while (j < line.length && line[j] === ' ') j++;
      const next = line[j];
      if (!isSentenceStartChar(next)) continue;
      if (punct[0] === '.' && punct.length === 1) {
        // từ đứng ngay trước dấu chấm
        const before = line.slice(0, m.index);
        const wm = before.match(/([\p{L}\p{M}]+)$/u);
        if (wm) {
          const w = wm[1];
          if (ABBREVIATIONS.has(w.toLowerCase())) continue;
          // chữ cái viết tắt tên người: Nguyễn V. An
          if (w.length === 1 && /\p{Lu}/u.test(w)) continue;
        }
      }
      cuts.push(end);
    }
    cuts.push(line.length);

    let segStart = 0;
    for (const cut of cuts) {
      const rawSeg = line.slice(segStart, cut);
      const lead = rawSeg.length - rawSeg.trimStart().length;
      const s = ls + segStart + lead;
      const e = ls + segStart + rawSeg.trimEnd().length;
      segStart = cut;
      if (e <= s) continue;
      while (tokenCursor < tokens.start.length && tokens.start[tokenCursor] < s) tokenCursor++;
      const t0 = tokenCursor;
      let t1 = t0;
      while (t1 < tokens.start.length && tokens.start[t1] < e) t1++;
      tokenCursor = t1;
      let q = 0;
      for (let t = t0; t < t1; t++) if (quotedMask[tokens.start[t]]) q++;
      out.push({
        s,
        e,
        t0,
        t1,
        para,
        quoted: t1 > t0 && q / (t1 - t0) >= 0.8,
        reference: inReferences,
      });
    }
    para++;
  }
  return out;
}

/** Đánh dấu các ký tự nằm giữa cặp ngoặc kép trong cùng một đoạn. */
export function quoteMask(text: string): Uint8Array {
  const mask = new Uint8Array(text.length + 1);
  const pairs: Array<[string, string]> = [
    ['“', '”'],
    ['«', '»'],
    ['„', '”'],
  ];
  for (const [open, close] of pairs) {
    let i = text.indexOf(open);
    while (i >= 0) {
      const j = text.indexOf(close, i + 1);
      const nl = text.indexOf('\n', i + 1);
      if (j < 0) break;
      if (nl >= 0 && nl < j) {
        i = text.indexOf(open, nl);
        continue;
      }
      mask.fill(1, i, j + 1);
      i = text.indexOf(open, j + 1);
    }
  }
  // Ngoặc kép thẳng: ghép từng cặp trong một dòng
  let lineStart = 0;
  for (const line of text.split('\n')) {
    const idx: number[] = [];
    for (let k = 0; k < line.length; k++) if (line[k] === '"') idx.push(k);
    for (let k = 0; k + 1 < idx.length; k += 2) mask.fill(1, lineStart + idx[k], lineStart + idx[k + 1] + 1);
    lineStart += line.length + 1;
  }
  return mask;
}
