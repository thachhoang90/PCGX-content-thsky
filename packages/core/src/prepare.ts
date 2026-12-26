import { cleanText, detectLegacyEncoding } from './normalize';
import { splitSentences, tokenize, quoteMask, type Sentence, type Tokens } from './segment';

export interface PreparedDoc {
  text: string;
  tokens: Tokens;
  sentences: Sentence[];
  /** 1 nếu âm tiết nằm trong ngoặc kép */
  tokenQuoted: Uint8Array;
  /** 1 nếu âm tiết thuộc mục tài liệu tham khảo */
  tokenReference: Uint8Array;
  legacyEncoding: 'tcvn3' | 'vni' | null;
}

/** Làm sạch, tách âm tiết, tách câu. Kết quả là xác định: cùng đầu vào cho cùng đầu ra. */
export function prepare(raw: string, alreadyClean = false): PreparedDoc {
  const text = alreadyClean ? raw : cleanText(raw);
  const tokens = tokenize(text);
  const sentences = splitSentences(text, tokens);
  const n = tokens.key.length;
  const qm = quoteMask(text);
  const tokenQuoted = new Uint8Array(n);
  for (let i = 0; i < n; i++) tokenQuoted[i] = qm[tokens.start[i]];
  const tokenReference = new Uint8Array(n);
  for (const s of sentences) if (s.reference) tokenReference.fill(1, s.t0, s.t1);
  return { text, tokens, sentences, tokenQuoted, tokenReference, legacyEncoding: detectLegacyEncoding(text) };
}

/** Số âm tiết, số câu: hiện dưới ô nhập liệu. */
export function countStats(doc: PreparedDoc) {
  return { syllables: doc.tokens.key.length, sentences: doc.sentences.length, characters: doc.text.length };
}
