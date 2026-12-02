// Builds the whole app into one self-contained HTML file (dist-single/index.html),
// for places that host a single page, such as a Claude artifact preview.
import { build } from 'vite';
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const outDir = 'dist-single-tmp';
await build({
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    modulePreload: false,
    chunkSizeWarningLimit: 2000,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});

const assets = join(outDir, 'assets');
const files = readdirSync(assets);
const js = files.filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(assets, f), 'utf8'));
const css = files.filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(assets, f), 'utf8'));
if (js.length !== 1) throw new Error(`Expected one script, found ${js.length}`);

// Keep the script from closing its own <script> tag early.
const script = js[0].replaceAll('</script', '<\\/script')
  // Write the "unknown character" sign as an escape (it only appears inside strings),
  // so the page has no raw U+FFFD, which the app-link publisher rejects.
  .replaceAll('\uFFFD', '\\uFFFD');
const html = `<title>Spark Catcher</title>
<meta name="description" content="Turn a song idea into a written song.">
<style>${css.join('\n')}</style>
<div id="root"></div>
<script type="module">${script}</script>
`;
mkdirSync('dist-single', { recursive: true });
writeFileSync('dist-single/index.html', html);
console.log(`dist-single/index.html: ${(html.length / 1024).toFixed(0)} KB`);
