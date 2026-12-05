// Builds the PC app's background part (electron/) into dist-electron/.
// The studio page itself is built by Vite into dist/ (npm run build).
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('dist-electron', { recursive: true });
const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], logLevel: 'warning', sourcemap: false };
await build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.cjs' });
await build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.cjs' });
for (const f of ['icon.png', 'tray.png']) copyFileSync(`build/${f}`, `dist-electron/${f}`);
console.log('Built dist-electron/');
