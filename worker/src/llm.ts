/**
 * Gọi mô hình chữ qua KingOfAPI (chuẩn OpenAI) cho các việc phụ: xác nhận câu viết lại, đọc ảnh thành chữ.
 * Máy chủ tự dựng câu lệnh, ứng dụng chỉ gửi dữ liệu, nên tài khoản người dùng không dùng được máy chủ
 * như một cổng gọi mô hình tùy ý.
 */
export interface LlmEnv {
  KINGOFAPI_KEY?: string;
  KINGOFAPI_BASE?: string;
  /** Mã model lấy từ GET /v1/models, ví dụ model Claude Haiku 5.5 */
  MODEL_CONFIRM?: string;
  /** Model nhận ảnh, ví dụ Claude Sonnet 5.5 */
  MODEL_OCR?: string;
  /** Model rẻ chọn cụm truy vấn, ví dụ GPT 6 Luna hoặc GLM 5.3 Flash; trống thì dùng MODEL_CONFIRM */
  MODEL_QUERY?: string;
  PRICE_LLM_IN?: string; // USD / 1 triệu token
  PRICE_LLM_OUT?: string;
}

export class LlmError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

const base = (env: LlmEnv) => (env.KINGOFAPI_BASE || 'https://kingofapi.store/v1').replace(/\/+$/, '');

export function llmStatus(env: LlmEnv) {
  return {
    configured: Boolean(env.KINGOFAPI_KEY),
    confirm: Boolean(env.KINGOFAPI_KEY && env.MODEL_CONFIRM),
    ocr: Boolean(env.KINGOFAPI_KEY && env.MODEL_OCR),
    query: Boolean(env.KINGOFAPI_KEY && (env.MODEL_QUERY || env.MODEL_CONFIRM)),
  };
}

interface ChatResult {
  text: string;
  tokensIn: number;
  tokensOut: number;
  cost: number;
}

async function chat(env: LlmEnv, model: string | undefined, messages: unknown[], maxTokens: number): Promise<ChatResult> {
  if (!env.KINGOFAPI_KEY || !model) throw new LlmError('Máy chủ chưa cấu hình mô hình chữ', 503);
  const res = await fetch(`${base(env)}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.KINGOFAPI_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0 }),
  });
  if (!res.ok) throw new LlmError(`Mô hình chữ trả lỗi ${res.status}`, res.status === 401 || res.status === 403 ? 503 : 502);
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ type: string; text?: string }> } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const c = data.choices?.[0]?.message?.content;
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p.text ?? '').join('') : '';
  const tokensIn = data.usage?.prompt_tokens ?? 0;
  const tokensOut = data.usage?.completion_tokens ?? 0;
  const cost = (tokensIn * Number(env.PRICE_LLM_IN || 0.06) + tokensOut * Number(env.PRICE_LLM_OUT || 0.3)) / 1e6;
  return { text, tokensIn, tokensOut, cost };
}

/** Hỏi từng cặp câu có cùng ý không. Trả về mảng true/false cùng thứ tự. */
export async function confirmPairs(env: LlmEnv, pairs: Array<{ a: string; b: string }>) {
  const list = pairs.map((p, i) => `${i + 1}.\nA: ${p.a.slice(0, 600)}\nB: ${p.b.slice(0, 600)}`).join('\n\n');
  const r = await chat(
    env,
    env.MODEL_CONFIRM,
    [
      {
        role: 'system',
        content:
          'Bạn là công cụ kiểm tra đạo văn tiếng Việt. Với mỗi cặp câu, trả lời câu A có phải là câu B được diễn đạt lại (cùng nội dung, cùng thông tin) hay không. Hai câu chỉ cùng chủ đề nhưng nêu thông tin khác nhau thì trả lời không. Chỉ trả về một mảng JSON các giá trị true hoặc false, đúng thứ tự, không giải thích.',
      },
      { role: 'user', content: list },
    ],
    20 + pairs.length * 8,
  );
  const m = r.text.match(/\[[\s\S]*\]/);
  let arr: unknown[] = [];
  try {
    arr = m ? (JSON.parse(m[0]) as unknown[]) : [];
  } catch {
    arr = [];
  }
  const same = pairs.map((_, i) => arr[i] === true || arr[i] === 'true');
  return { same, ...r };
}

/** Đọc chữ tiếng Việt từ ảnh một trang tài liệu. */
export async function ocrImage(env: LlmEnv, dataUrl: string) {
  return chat(
    env,
    env.MODEL_OCR,
    [
      {
        role: 'system',
        content:
          'Chép lại chính xác toàn bộ chữ trong ảnh trang tài liệu tiếng Việt, giữ đúng dấu, giữ xuống dòng giữa các đoạn. Không thêm, không sửa, không tóm tắt, không bình luận. Chữ không đọc được thì bỏ qua. Chỉ trả về phần chữ.',
      },
      { role: 'user', content: [{ type: 'image_url', image_url: { url: dataUrl } }, { type: 'text', text: 'Chép lại chữ trong ảnh.' }] },
    ],
    4000,
  );
}

/** Danh sách mã model của KingOfAPI để quản trị viên chọn. */
export async function listModels(env: LlmEnv): Promise<string[]> {
  if (!env.KINGOFAPI_KEY) throw new LlmError('Chưa cấu hình khóa KingOfAPI', 503);
  const res = await fetch(`${base(env)}/models`, { headers: { Authorization: `Bearer ${env.KINGOFAPI_KEY}` } });
  if (!res.ok) throw new LlmError(`KingOfAPI trả lỗi ${res.status}`);
  const data = (await res.json()) as { data?: Array<{ id?: string }> };
  return (data.data ?? []).map((m) => m.id ?? '').filter(Boolean);
}

/** Nhận xét văn phong cho tab Phát hiện AI. Chỉ mô tả dấu hiệu, không chấm điểm. */
export async function styleReview(env: LlmEnv, text: string) {
  return chat(
    env,
    env.MODEL_CONFIRM,
    [
      {
        role: 'system',
        content:
          'Bạn là biên tập viên tiếng Việt. Đọc đoạn văn và liệt kê ngắn gọn (tối đa 6 gạch đầu dòng) các dấu hiệu văn phong thường gặp ở văn do AI sinh ra nếu có (cấu trúc lặp, từ nối khuôn mẫu, câu đều nhau, khái quát chung chung, thiếu chi tiết cụ thể), và các dấu hiệu của văn người viết nếu có. Không kết luận văn bản do AI viết hay không, không đưa ra tỷ lệ phần trăm. Trả lời bằng tiếng Việt.',
      },
      { role: 'user', content: text.slice(0, 6000) },
    ],
    500,
  );
}

/** Chọn cụm 8 đến 12 âm tiết đặc trưng nhất trong mỗi câu, chép nguyên văn. */
export async function pickQueries(env: LlmEnv, sentences: string[]) {
  const list = sentences.map((t, i) => `${i + 1}. ${t.slice(0, 500)}`).join('\n');
  const r = await chat(
    env,
    env.MODEL_QUERY || env.MODEL_CONFIRM,
    [
      {
        role: 'system',
        content:
          'Bạn giúp tìm nguồn gốc văn bản tiếng Việt trên Google. Với mỗi câu, chép NGUYÊN VĂN một cụm 8 đến 12 chữ liên tiếp trong câu, đặc trưng nhất (ít gặp ở trang khác: có thuật ngữ, số liệu, tên riêng, cách diễn đạt riêng), tránh cụm khuôn mẫu phổ biến. Không sửa chữ, không thêm dấu câu. Chỉ trả về một mảng JSON các chuỗi, đúng thứ tự câu.',
      },
      { role: 'user', content: list },
    ],
    60 + sentences.length * 40,
  );
  const m = r.text.match(/\[[\s\S]*\]/);
  let arr: unknown[] = [];
  try {
    arr = m ? (JSON.parse(m[0]) as unknown[]) : [];
  } catch {
    arr = [];
  }
  return { picks: sentences.map((_, i) => (typeof arr[i] === 'string' ? (arr[i] as string) : null)), ...r };
}
