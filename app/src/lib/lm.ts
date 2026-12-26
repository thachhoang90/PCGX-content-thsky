/** Điều khiển Web Worker chấm điểm mô hình ngôn ngữ. */
export interface SentenceLm {
  tokens: number;
  loss: number;
  entropy: number;
}

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let nextId = 1;

function base() {
  return new URL('./', location.href).href;
}

export function loadModel(onProgress: (loaded: number, total: number) => void): Promise<void> {
  if (ready) return ready;
  worker = new Worker(new URL('../workers/lm.worker.ts', import.meta.url), { type: 'module' });
  const files = new Map<string, [number, number]>();
  ready = new Promise((resolve, reject) => {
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
        ready = null;
        worker!.terminate();
        worker = null;
        reject(new Error(m.message));
      }
    };
    worker!.addEventListener('message', onMsg);
    worker!.postMessage({ type: 'load', base: base() });
  });
  return ready;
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
