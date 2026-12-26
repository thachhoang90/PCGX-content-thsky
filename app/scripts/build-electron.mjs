// Đóng gói tiến trình chính và preload của Electron thành CommonJS.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const common = { bundle: true, platform: 'node', target: 'node22', format: 'cjs', external: ['electron'], define: { __APP_VERSION__: JSON.stringify(pkg.version) } };
await build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.cjs' });
await build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.cjs' });
console.log('Đã build tiến trình Electron', pkg.version);
