/**
 * Chuẩn hóa văn bản tiếng Việt.
 *
 * Hai lớp chuẩn hóa:
 * 1. cleanText: làm sạch văn bản để hiển thị và làm mốc vị trí (NFC, bỏ ký tự vô hình,
 *    gộp khoảng trắng lạ). Mọi vị trí ký tự trong báo cáo đều tính trên văn bản đã làm sạch.
 * 2. syllableKey: khóa so khớp của một âm tiết. Khóa không phụ thuộc vào
 *    - dạng Unicode dựng sẵn hay tổ hợp,
 *    - vị trí đặt dấu thanh kiểu cũ hay kiểu mới (hoà / hòa, thuỷ / thủy),
 *    - chữ hoa hay chữ thường,
 *    - biến thể i / y cuối âm tiết (kỹ / kĩ, lý / lí).
 */

const TONE_MARKS: Record<string, number> = {
  '\u0301': 1, // sắc
  '\u0300': 2, // huyền
  '\u0309': 3, // hỏi
  '\u0303': 4, // ngã
  '\u0323': 5, // nặng
};

// Một số dấu thanh có thể bị gõ bằng ký tự đứng riêng (không tổ hợp) trong văn bản cũ.
const SPACING_TONES: Record<string, string> = {
  '\u02CB': '\u0300',
  '\u02CA': '\u0301',
};

const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;
const ODD_SPACES = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\t\f\v]/g;

/** Làm sạch văn bản đầu vào. Kết quả là văn bản chuẩn dùng cho toàn bộ quá trình quét. */
export function cleanText(raw: string): string {
  let s = raw.replace(/\r\n?/g, '\n');
  s = s.replace(INVISIBLE, '');
  s = s.replace(ODD_SPACES, ' ');
  s = s.normalize('NFC');
  // Gộp nhiều dấu cách, bỏ dấu cách cuối dòng, gộp quá 2 dòng trống.
  s = s.replace(/ {2,}/g, ' ').replace(/ +\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

const INITIAL_CONSONANT_Y = /^(ngh|ng|nh|ch|gh|kh|ph|th|tr|qu|[bcdđghklmnpqrstvx])?y$/;

/** Khóa so khớp của một âm tiết (đã tách sẵn, không chứa dấu cách hay dấu câu). */
export function syllableKey(token: string): string {
  const d = token.toLowerCase().normalize('NFD');
  let tone = 0;
  let base = '';
  for (const ch of d) {
    const spacing = SPACING_TONES[ch];
    const t = TONE_MARKS[spacing ?? ch];
    if (t) tone = t;
    else base += ch;
  }
  base = base.normalize('NFC');
  if (INITIAL_CONSONANT_Y.test(base)) base = base.slice(0, -1) + 'i';
  return tone ? base + tone : base;
}

/** Bỏ toàn bộ dấu (kể cả đ), dùng cho tìm kiếm mềm và so khớp tên miền. */
export function stripDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

/**
 * Nhận biết văn bản gõ bằng bảng mã cũ (TCVN3/ABC hoặc VNI) bị đọc như Unicode.
 * Chỉ là phép đoán theo tần suất ký tự lạ, dùng để cảnh báo người dùng.
 */
export function detectLegacyEncoding(text: string): 'tcvn3' | 'vni' | null {
  const sample = text.slice(0, 20000);
  const letters = (sample.match(/\p{L}/gu) || []).length;
  if (letters < 50) return null;
  // Ký tự Latin-1 hiếm gặp trong tiếng Việt Unicode nhưng dày đặc trong văn bản TCVN3.
  const tcvn = (sample.match(/[¸µ¶·¹¨©ª«¬®¯°±²³´»¼½¾ÆÇËÌÎÏÑÒÓÔÕÖ×ØÜÞßæçèéêëìíîïñòóôõöøùúûüý]/g) || []).length;
  // VNI: chữ cái theo sau bởi các ký tự dấu đặc trưng như ø ù ú û õ ï ë ä ì.
  const vni = (sample.match(/[a-zA-Z][øùúûõïëäìöå]/g) || []).length;
  const viet = (sample.match(/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/gi) || []).length;
  if (viet > letters * 0.02) return null;
  if (tcvn > letters * 0.04) return 'tcvn3';
  if (vni > letters * 0.04) return 'vni';
  return null;
}
