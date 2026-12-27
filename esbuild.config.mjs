import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, 'folio');
const DIST = path.join(__dirname, 'dist');
const prod = process.argv.includes('--production');

const THREE_PATH = path.resolve(ROOT, 'vendor/three/three.module.min.js');
const CORE_STORE_PATH = path.resolve(ROOT, 'js/store.js').toLowerCase();
const PLUGIN_STORE_PATH = path.resolve(__dirname, 'src/plugin-store.ts');

const folioResolvePlugin = {
  name: 'folio-resolve',
  setup(build) {
    build.onResolve({ filter: /^three$/ }, () => ({
      path: THREE_PATH,
    }));

    build.onResolve({ filter: /store\.js$/ }, (args) => {
      if (!args.resolveDir) return null;
      const target = path.resolve(args.resolveDir, args.path).toLowerCase();
      if (target === CORE_STORE_PATH) {
        return { path: PLUGIN_STORE_PATH };
      }
      return null;
    });
  },
};

const EXTERNALS = [
  'obsidian',
  'electron',
  '@codemirror/autocomplete',
  '@codemirror/collab',
  '@codemirror/commands',
  '@codemirror/language',
  '@codemirror/lint',
  '@codemirror/search',
  '@codemirror/state',
  '@codemirror/view',
  '@lezer/common',
  '@lezer/highlight',
  '@lezer/lr',
];

function copyFileIfChanged(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const srcStat = fs.statSync(src);
  if (fs.existsSync(dest)) {
    const destStat = fs.statSync(dest);
    if (destStat.size === srcStat.size && Math.floor(destStat.mtimeMs) === Math.floor(srcStat.mtimeMs)) {
      return false;
    }
  }
  fs.copyFileSync(src, dest);
  fs.utimesSync(dest, srcStat.atime, srcStat.mtime);
  return true;
}

function copyDirIfChanged(srcDir, destDir, filter = null) {
  if (!fs.existsSync(srcDir)) return 0;
  let copied = 0;
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, ent.name);
    const dest = path.join(destDir, ent.name);
    if (ent.isDirectory()) {
      copied += copyDirIfChanged(src, dest, filter);
    } else if (!filter || filter(ent.name, src)) {
      if (copyFileIfChanged(src, dest)) copied++;
    }
  }
  return copied;
}

function syncStaticAssets() {
  fs.mkdirSync(DIST, { recursive: true });
  let count = 0;
  const manifestSrc = path.join(__dirname, 'manifest.json');
  if (fs.existsSync(manifestSrc) && copyFileIfChanged(manifestSrc, path.join(DIST, 'manifest.json'))) count++;
  const cssSrc = path.join(__dirname, 'styles.css');
  if (fs.existsSync(cssSrc) && copyFileIfChanged(cssSrc, path.join(DIST, 'styles.css'))) count++;

  // pdf.js worker & resources
  if (copyFileIfChanged(path.join(ROOT, 'vendor/pdfjs/pdf.worker.min.mjs'), path.join(DIST, 'pdf.worker.min.mjs'))) count++;
  count += copyDirIfChanged(path.join(ROOT, 'vendor/pdfjs/cmaps'), path.join(DIST, 'vendor/pdfjs/cmaps'));
  count += copyDirIfChanged(path.join(ROOT, 'vendor/pdfjs/standard_fonts'), path.join(DIST, 'vendor/pdfjs/standard_fonts'));

  // isolated MathJax & Mermaid bundles
  if (copyFileIfChanged(path.join(ROOT, 'vendor/mathjax/tex-svg-full.js'), path.join(DIST, 'vendor/mathjax/tex-svg-full.js'))) count++;
  if (copyFileIfChanged(path.join(ROOT, 'vendor/mermaid/mermaid.min.js'), path.join(DIST, 'vendor/mermaid/mermaid.min.js'))) count++;

  // physical textures, paper maps, lighting sprites, UI strips, and embedded typesetter fonts
  for (const sub of ['bindings', 'book', 'light', 'paper', 'type']) {
    count += copyDirIfChanged(path.join(ROOT, 'assets', sub), path.join(DIST, 'assets', sub));
  }
  count += copyDirIfChanged(path.join(ROOT, 'fonts'), path.join(DIST, 'fonts'), (name) => name.endsWith('.woff2'));

  return count;
}

const mainOptions = {
  entryPoints: [path.join(__dirname, 'src/main.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  outfile: path.join(DIST, 'main.js'),
  external: EXTERNALS,
  plugins: [folioResolvePlugin],
  sourcemap: prod ? false : 'inline',
  minify: prod,
  treeShaking: true,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': JSON.stringify(prod ? 'production' : 'development'),
  },
};

const workerOptions = {
  entryPoints: [path.join(__dirname, 'src/typeset-worker.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  outfile: path.join(DIST, 'typeset.worker.js'),
  plugins: [folioResolvePlugin],
  sourcemap: prod ? false : 'inline',
  minify: prod,
  treeShaking: true,
  logLevel: 'info',
};

if (prod) {
  await Promise.all([esbuild.build(mainOptions), esbuild.build(workerOptions)]);
  const copied = syncStaticAssets();
  console.log(`Production build complete. Synced ${copied} static file(s) to dist/.`);
} else {
  const [mainCtx, workerCtx] = await Promise.all([
    esbuild.context(mainOptions),
    esbuild.context(workerOptions),
  ]);
  const copied = syncStaticAssets();
  console.log(`Watching... (synced ${copied} static file(s) to dist/)`);
  await Promise.all([mainCtx.watch(), workerCtx.watch()]);
}
