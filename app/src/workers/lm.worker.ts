/**
 * Chấm điểm "độ dễ đoán" của câu bằng mô hình ngôn ngữ nhỏ chạy trên máy (Qwen2.5 0.5B, ONNX, lượng tử 8 bit).
 * Chạy trong Web Worker để không làm đứng giao diện. Mô hình tải một lần (khoảng 500 MB) rồi lưu trong bộ nhớ đệm.
 *
 * Với mỗi câu: trung bình log-loss của từng token (perplexity) và entropy dự đoán của mô hình.
 * Tỷ lệ loss/entropy thấp nghĩa là văn bản đi đúng hướng mô hình đoán, dấu hiệu thường gặp ở văn AI.
 * Cách này giống Binoculars nhưng dùng một mô hình thay vì hai. [CẦN KIỂM CHỨNG với tiếng Việt]
 */
import { AutoModelForCausalLM, AutoTokenizer, env, pipeline, type FeatureExtractionPipeline, type PreTrainedModel, type PreTrainedTokenizer } from '@huggingface/transformers';

export const MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';
/** Mô hình so nghĩa câu đa ngôn ngữ (có tiếng Việt), bản lượng tử 8 bit khoảng 118 MB. */
export const EMBED_ID = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const MAX_TOKENS = 96;

let tokenizer: PreTrainedTokenizer | null = null;
let model: PreTrainedModel | null = null;
let embedder: FeatureExtractionPipeline | null = null;
let isSetup = false;

type Msg =
  | { type: 'load'; base: string }
  | { type: 'score'; id: number; sentences: string[] }
  | { type: 'load-embed'; base: string }
  | { type: 'embed'; id: number; texts: string[] };

function setup(base: string) {
  if (isSetup) return;
  isSetup = true;
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  (env as unknown as { useWasmCache?: boolean }).useWasmCache = false;
  const onnx = env.backends.onnx as unknown as { wasm: { wasmPaths: unknown; numThreads: number; proxy: boolean } };
  onnx.wasm.wasmPaths = {
    mjs: `${base}ort/ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: `${base}ort/ort-wasm-simd-threaded.asyncify.wasm`,
  };
  onnx.wasm.numThreads = 1;
}

async function load(base: string) {
  if (model && tokenizer) return;
  setup(base);
  const progress = (p: { status?: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status === 'progress' && p.total) postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total });
  };
  tokenizer = await AutoTokenizer.from_pretrained(MODEL_ID, { progress_callback: progress });
  model = await AutoModelForCausalLM.from_pretrained(MODEL_ID, { dtype: 'q8', device: 'wasm', progress_callback: progress });
}

async function loadEmbed(base: string) {
  if (embedder) return;
  setup(base);
  const progress = (p: { status?: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status === 'progress' && p.total) postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total });
  };
  embedder = (await pipeline('feature-extraction', EMBED_ID, { dtype: 'q8', device: 'wasm', progress_callback: progress })) as FeatureExtractionPipeline;
}

async function scoreSentence(text: string) {
  const enc = tokenizer!(text, { truncation: true, max_length: MAX_TOKENS });
  const ids = enc.input_ids;
  const T = ids.dims[1];
  if (T < 4) return { tokens: T, loss: 0, entropy: 0 };
  const out = (await model!({ input_ids: ids, attention_mask: enc.attention_mask })) as { logits: { data: Float32Array; dims: number[] } };
  const V = out.logits.dims[2];
  const logits = out.logits.data;
  const idArr = Array.from(ids.data as BigInt64Array, (x) => Number(x));
  let loss = 0;
  let ent = 0;
  for (let t = 0; t < T - 1; t++) {
    const off = t * V;
    let max = -Infinity;
    for (let v = 0; v < V; v++) if (logits[off + v] > max) max = logits[off + v];
    let sum = 0;
    for (let v = 0; v < V; v++) sum += Math.exp(logits[off + v] - max);
    const logZ = max + Math.log(sum);
    let h = 0;
    for (let v = 0; v < V; v++) {
      const lp = logits[off + v] - logZ;
      const p = Math.exp(lp);
      if (p > 1e-9) h -= p * lp;
    }
    loss += logZ - logits[off + idArr[t + 1]];
    ent += h;
  }
  return { tokens: T, loss: loss / (T - 1), entropy: ent / (T - 1) };
}

self.onmessage = async (e: MessageEvent<Msg>) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      await load(m.base);
      postMessage({ type: 'ready' });
    } else if (m.type === 'load-embed') {
      await loadEmbed(m.base);
      postMessage({ type: 'ready' });
    } else if (m.type === 'embed') {
      const out = await embedder!(m.texts.map((t) => t.slice(0, 1000)), { pooling: 'mean', normalize: true });
      const dim = out.dims[1];
      const data = out.data as Float32Array;
      const vecs = m.texts.map((_, i) => Array.from(data.subarray(i * dim, (i + 1) * dim)));
      postMessage({ type: 'result', id: m.id, results: vecs });
    } else if (m.type === 'score') {
      const res = [];
      for (let i = 0; i < m.sentences.length; i++) {
        res.push(await scoreSentence(m.sentences[i]));
        postMessage({ type: 'scored', id: m.id, done: i + 1, total: m.sentences.length });
      }
      postMessage({ type: 'result', id: m.id, results: res });
    }
  } catch (err) {
    postMessage({ type: 'error', message: String((err as Error)?.message || err) });
  }
};
