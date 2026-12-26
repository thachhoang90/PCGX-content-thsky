// Chép tệp chạy ONNX Runtime (WebAssembly) vào public/ort để ứng dụng không phải tải từ CDN.
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const dist = path.dirname(require.resolve('onnxruntime-web'));
mkdirSync(new URL('../public/ort/', import.meta.url), { recursive: true });
for (const f of ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) {
  copyFileSync(path.join(dist, f), new URL(`../public/ort/${f}`, import.meta.url));
}
console.log('Đã chép ONNX Runtime vào public/ort');
