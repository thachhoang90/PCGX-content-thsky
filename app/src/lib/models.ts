/** Mã các mô hình chạy trên máy, dùng chung cho Web Worker và màn dọn bộ nhớ. */
export const MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';
/** Mô hình so nghĩa câu đa ngôn ngữ (có tiếng Việt), bản lượng tử 8 bit khoảng 118 MB. */
export const EMBED_ID = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
/** Tên bộ nhớ Cache Storage mà @huggingface/transformers dùng để lưu tệp mô hình (env.cacheKey mặc định). */
export const MODEL_CACHE = 'transformers-cache';
