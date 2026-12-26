/** Điều khiển Web Worker chấm điểm mô hình ngôn ngữ. */
export interface SentenceLm {
  tokens: number;
  loss: number;
  entropy: number;
}

let worker: Worker | null = null;
let nextId = 1;

function base() {
  return new URL('./', location.href).href;
}

const loaded = new Map<string, Promise<void>>();

function ensureWorker() {
  if (!worker) worker = new Worker(new URL('../workers/lm.worker.ts', import.meta.url), { type: 'module' });
  return worker;
}

/** Tải mô hình so nghĩa câu (khoảng 118 MB lần đầu). */
export function loadEmbedModel(onProgress: (loaded: number, total: number) => void): Promise<void> {
  return loadKind('load-embed', onProgress);
}

export function loadModel(onProgress: (loaded: number, total: number) => void): Promise<void> {
  return loadKind('load', onProgress);
}

function loadKind(kind: 'load' | 'load-embed', onProgress: (loaded: number, total: number) => void): Promise<void> {
  const prev = loaded.get(kind);
  if (prev) return prev;
  ensureWorker();
  const files = new Map<string, [number, number]>();
  const p = new Promise<void>((resolve, reject) => {
    const onMsg = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'progress') {
        files.set(m.file, [m.loaded, m.total]);
        let l = 0;
        let t = 0;
        for (const [a, b] of files.values()) {
          l += a;
          t += b;
        }
        onProgress(l, t);
      } else if (m.type === 'ready') {
        worker!.removeEventListener('message', onMsg);
        resolve();
      } else if (m.type === 'error') {
        worker!.removeEventListener('message', onMsg);
        loaded.delete(kind);
        reject(new Error(m.message));
      }
    };
    worker!.addEventListener('message', onMsg);
    worker!.postMessage({ type: kind, base: base() });
  });
  loaded.set(kind, p);
  return p;
}

export function scoreSentences(sentences: string[], onProgress: (done: number, total: number) => void): Promise<SentenceLm[]> {
  if (!worker) return Promise.reject(new Error('Mô hình chưa được tải'));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const onMsg = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'scored' && m.id === id) onProgress(m.done, m.total);
      else if (m.type === 'result' && m.id === id) {
        worker!.removeEventListener('message', onMsg);
        resolve(m.results);
      } else if (m.type === 'error') {
        worker!.removeEventListener('message', onMsg);
        reject(new Error(m.message));
      }
    };
    worker!.addEventListener('message', onMsg);
    worker!.postMessage({ type: 'score', id, sentences });
  });
}

/** Vectơ nghĩa (đã chuẩn hóa) của các câu. */
export function embed(texts: string[]): Promise<number[][]> {
  if (!worker) return Promise.reject(new Error('Mô hình chưa được tải'));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const onMsg = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'result' && m.id === id) {
        worker!.removeEventListener('message', onMsg);
        resolve(m.results);
      } else if (m.type === 'error') {
        worker!.removeEventListener('message', onMsg);
        reject(new Error(m.message));
      }
    };
    worker!.addEventListener('message', onMsg);
    worker!.postMessage({ type: 'embed', id, texts });
  });
}

export const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
