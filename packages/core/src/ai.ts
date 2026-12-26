/**
 * Tín hiệu văn phong để ước lượng khả năng văn bản do AI viết (giai đoạn 5).
 *
 * Đây không phải bộ phát hiện đáng tin: chỉ là các đặc trưng thống kê kèm điểm mô hình ngôn ngữ
 * chạy trên máy (tính ở app). Mọi ngưỡng ở đây là phỏng đoán ban đầu [CẦN KIỂM CHỨNG] và
 * nên được hiệu chỉnh bằng mẫu thật của người dùng (văn người viết, văn AI) trong ứng dụng.
 */
import { prepare, type PreparedDoc } from './prepare';
import { syllableKey } from './normalize';

/** Cụm từ nối, khuôn mẫu hay gặp trong văn tiếng Việt do mô hình AI sinh ra (danh sách tự soạn). */
const AI_PHRASES_RAW = [
  'ngoài ra', 'bên cạnh đó', 'hơn nữa', 'tóm lại', 'nhìn chung', 'đặc biệt là', 'không chỉ', 'mà còn',
  'đóng vai trò quan trọng', 'vai trò quan trọng', 'góp phần', 'nâng cao', 'hiệu quả', 'tối ưu',
  'một cách hiệu quả', 'một cách toàn diện', 'toàn diện', 'đáng kể', 'then chốt', 'cốt lõi',
  'trong bối cảnh', 'có thể thấy', 'cần lưu ý', 'điều quan trọng là', 'không thể phủ nhận',
  'đa dạng', 'phong phú', 'bền vững', 'tích cực', 'chủ động', 'đồng thời', 'từ đó', 'nhờ đó',
  'qua đó', 'nhằm', 'thúc đẩy', 'tăng cường', 'đảm bảo', 'hướng tới', 'kết luận',
];

const AI_PHRASES: string[][] = AI_PHRASES_RAW.map((p) => p.split(' ').map(syllableKey));

export interface SentenceSignal {
  index: number;
  start: number;
  end: number;
  syllables: number;
  phraseHits: number;
}

export interface StyleSignals {
  syllables: number;
  sentences: number;
  /** Độ dài câu trung bình (âm tiết) */
  meanSentence: number;
  /** Hệ số biến thiên độ dài câu: văn người thường dao động mạnh hơn (burstiness) */
  burstiness: number;
  /** Số cụm khuôn mẫu trên 100 âm tiết */
  phraseDensity: number;
  /** Độ đa dạng từ vựng: tỷ lệ âm tiết khác nhau trung bình trên cửa sổ 100 âm tiết */
  lexicalDiversity: number;
  /** Tỷ lệ câu kết thúc bằng dấu chấm (văn AI ít câu hỏi, cảm thán, ba chấm) */
  plainEndings: number;
  perSentence: SentenceSignal[];
  /** Điểm 0..1 chỉ từ văn phong; càng cao càng giống văn AI. Chưa hiệu chỉnh. */
  styleScore: number;
  reliability: 'very-low' | 'low';
  notes: string[];
}

// Cụm dài xét trước để "một cách hiệu quả" không bị đếm thêm lần nữa thành "hiệu quả"
const AI_PHRASES_SORTED = [...AI_PHRASES].sort((a, b) => b.length - a.length);

function countPhrases(keys: string[], t0: number, t1: number): number {
  let n = 0;
  let i = t0;
  while (i < t1) {
    let matched = 0;
    for (const p of AI_PHRASES_SORTED) {
      if (i + p.length > t1) continue;
      let ok = true;
      for (let k = 0; k < p.length; k++) if (keys[i + k] !== p[k]) { ok = false; break; }
      if (ok) {
        matched = p.length;
        break;
      }
    }
    if (matched) {
      n++;
      i += matched;
    } else i++;
  }
  return n;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

export function styleSignals(input: string | PreparedDoc): StyleSignals {
  const doc = typeof input === 'string' ? prepare(input) : input;
  const keys = doc.tokens.key;
  const sents = doc.sentences.filter((s) => s.t1 - s.t0 >= 3);
  const lens = sents.map((s) => s.t1 - s.t0);
  const mean = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
  const sd = lens.length > 1 ? Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / (lens.length - 1)) : 0;
  const burstiness = mean ? sd / mean : 0;
  const perSentence = sents.map((s, i) => ({ index: i, start: s.s, end: s.e, syllables: s.t1 - s.t0, phraseHits: countPhrases(keys, s.t0, s.t1) }));
  const hits = perSentence.reduce((a, s) => a + s.phraseHits, 0);
  const phraseDensity = keys.length ? (100 * hits) / keys.length : 0;
  let ttrSum = 0;
  let ttrN = 0;
  for (let i = 0; i + 100 <= keys.length; i += 50) {
    ttrSum += new Set(keys.slice(i, i + 100)).size / 100;
    ttrN++;
  }
  const lexicalDiversity = ttrN ? ttrSum / ttrN : keys.length ? new Set(keys).size / keys.length : 0;
  const plain = sents.filter((s) => doc.text[s.e - 1] === '.').length;
  const plainEndings = sents.length ? plain / sents.length : 0;

  // Gộp tuyến tính với trọng số phỏng đoán. [CẦN KIỂM CHỨNG]
  const fBurst = clamp((0.55 - burstiness) / 0.35); // câu đều nhau -> giống AI
  const fPhrase = clamp(phraseDensity / 4); // 4 cụm khuôn mẫu / 100 âm tiết -> tối đa
  const fPlain = clamp((plainEndings - 0.7) / 0.3);
  const styleScore = Math.round(100 * (0.45 * fBurst + 0.4 * fPhrase + 0.15 * fPlain)) / 100;

  const notes: string[] = [];
  if (keys.length < 300) notes.push('Văn bản dưới 300 âm tiết: kết quả rất kém tin cậy.');
  if (sents.length < 8) notes.push('Ít hơn 8 câu: không đủ để đo độ dao động độ dài câu.');
  return {
    syllables: keys.length,
    sentences: sents.length,
    meanSentence: Math.round(mean * 10) / 10,
    burstiness: Math.round(burstiness * 100) / 100,
    phraseDensity: Math.round(phraseDensity * 100) / 100,
    lexicalDiversity: Math.round(lexicalDiversity * 100) / 100,
    plainEndings: Math.round(plainEndings * 100) / 100,
    perSentence,
    styleScore,
    reliability: keys.length < 300 || sents.length < 8 ? 'very-low' : 'low',
    notes,
  };
}

/** Mẫu hiệu chỉnh do người dùng gắn nhãn: điểm của một văn bản người viết hoặc AI viết. */
export interface CalibrationSample {
  label: 'human' | 'ai';
  score: number;
}

/**
 * Ngưỡng tách hai nhóm từ mẫu đã gắn nhãn: chọn ngưỡng cho độ chính xác cao nhất trên chính các mẫu đó.
 * Cần ít nhất 5 mẫu mỗi nhóm; ít hơn thì trả về null.
 */
export function calibrateThreshold(samples: CalibrationSample[]): { threshold: number; accuracy: number; higherIsAi: boolean } | null {
  const h = samples.filter((s) => s.label === 'human').map((s) => s.score);
  const a = samples.filter((s) => s.label === 'ai').map((s) => s.score);
  if (h.length < 5 || a.length < 5) return null;
  const cands = [...new Set([...h, ...a])].sort((x, y) => x - y);
  let best = { threshold: cands[0], accuracy: 0, higherIsAi: true };
  for (const c of cands) {
    for (const higherIsAi of [true, false]) {
      const ok =
        h.filter((x) => (higherIsAi ? x < c : x >= c)).length + a.filter((x) => (higherIsAi ? x >= c : x < c)).length;
      const acc = ok / (h.length + a.length);
      if (acc > best.accuracy) best = { threshold: c, accuracy: Math.round(acc * 100) / 100, higherIsAi };
    }
  }
  return best;
}
