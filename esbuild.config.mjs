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

    build.onResolve({ filter: /^@folio\// }, (args) => ({
      path: path.resolve(ROOT, 'js', `${args.path.slice('@folio/'.length)}.js`),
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

function collectCoreAssetPaths() {
  const rels = [
    'assets/paper/wove.webp',
    'assets/bindings/cloth.webp',
    'assets/bindings/leather.webp',
    'assets/book/edges.webp',
    'assets/oak.webp',
    'assets/type/han.txt',
    'assets/type/hyph-en.txt',
    'assets/type/libertinus-r.bin',
    'assets/type/libertinus-i.bin',
    'assets/type/libertinus-b.bin',
    'assets/type/inter-h.bin',
    'assets/type/courier-r.bin',
    'assets/type/courier-b.bin',
  ];

  for (let i = 0; i <= 8; i++) {
    rels.push(`assets/type/song-${i}.bin`);
  }

  for (const name of fs.readdirSync(path.join(ROOT, 'assets/light')).sort()) {
    if (name.endsWith('.webp')) rels.push(`assets/light/${name}`);
  }
  for (const name of fs.readdirSync(path.join(ROOT, 'assets/ui')).sort()) {
    if (name.endsWith('.webp')) rels.push(`assets/ui/${name}`);
  }
  for (const name of fs.readdirSync(path.join(ROOT, 'fonts')).sort()) {
    if (name.endsWith('.woff2')) rels.push(`fonts/${name}`);
  }

  return rels;
}

function buildCoreAssetsMap() {
  const out = {};
  for (const rel of collectCoreAssetPaths()) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`Missing core asset required for 3-file bundle: ${rel}`);
    }
    out[rel] = fs.readFileSync(full).toString('base64');
  }
  return out;
}

const workerBuildOptions = {
  entryPoints: [path.join(__dirname, 'src/typeset-worker.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  write: false,
  plugins: [folioResolvePlugin],
  sourcemap: false,
  minify: prod,
  treeShaking: true,
  logLevel: 'info',
};

const painterWorkerBuildOptions = {
  entryPoints: [path.join(__dirname, 'src/painter-worker.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  write: false,
  plugins: [folioResolvePlugin],
  sourcemap: false,
  minify: prod,
  treeShaking: true,
  logLevel: 'info',
};

const pdfWorkerCode = fs.readFileSync(path.join(ROOT, 'vendor/pdfjs/pdf.worker.min.mjs'), 'utf8');
const mathJaxCode = fs.readFileSync(path.join(ROOT, 'vendor/mathjax/tex-svg-full.js'), 'utf8');
const coreAssetsMap = buildCoreAssetsMap();

let latestWorkerCode = '';
let latestPainterWorkerCode = '';

async function compileWorkerCode() {
  const [typesetRes, painterRes] = await Promise.all([
    esbuild.build(workerBuildOptions),
    esbuild.build(painterWorkerBuildOptions),
  ]);
  latestWorkerCode = typesetRes.outputFiles[0].text;
  latestPainterWorkerCode = painterRes.outputFiles[0].text;
}

const VIRTUAL_NS = 'folio-virtual';
const folioVirtualAssetsPlugin = {
  name: 'folio-virtual-assets',
  setup(build) {
    build.onStart(async () => {
      await compileWorkerCode();
    });

    build.onResolve(
      { filter: /^virtual:folio-(?:typeset-worker|painter-worker|pdf-worker|mathjax-svg|core-assets)$/ },
      (args) => ({ path: args.path, namespace: VIRTUAL_NS }),
    );

    build.onLoad({ filter: /.*/, namespace: VIRTUAL_NS }, (args) => {
      if (args.path === 'virtual:folio-typeset-worker') {
        return { contents: latestWorkerCode, loader: 'text' };
      }
      if (args.path === 'virtual:folio-painter-worker') {
        return { contents: latestPainterWorkerCode, loader: 'text' };
      }
      if (args.path === 'virtual:folio-pdf-worker') {
        return { contents: pdfWorkerCode, loader: 'text' };
      }
      if (args.path === 'virtual:folio-mathjax-svg') {
        return { contents: mathJaxCode, loader: 'text' };
      }
      if (args.path === 'virtual:folio-core-assets') {
        return { contents: JSON.stringify(coreAssetsMap), loader: 'json' };
      }
      return null;
    });
  },
};

function syncReleaseFiles() {
  fs.mkdirSync(DIST, { recursive: true });
  for (const name of ['manifest.json', 'styles.css']) {
    const src = path.join(__dirname, name);
    const dest = path.join(DIST, name);
    fs.copyFileSync(src, dest);
  }
}

function cleanDistForThreeFiles() {
  fs.mkdirSync(DIST, { recursive: true });
  const keep = new Set(['main.js', 'manifest.json', 'styles.css']);
  for (const ent of fs.readdirSync(DIST, { withFileTypes: true })) {
    if (!keep.has(ent.name)) {
      fs.rmSync(path.join(DIST, ent.name), { recursive: true, force: true });
    }
  }
}

const mainOptions = {
  entryPoints: [path.join(__dirname, 'src/main.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  outfile: path.join(DIST, 'main.js'),
  external: EXTERNALS,
  plugins: [folioResolvePlugin, folioVirtualAssetsPlugin],
  sourcemap: prod ? false : 'inline',
  minify: prod,
  treeShaking: true,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': JSON.stringify(prod ? 'production' : 'development'),
  },
};

const ROOT_MAIN = path.join(__dirname, 'main.js');

if (prod) {
  cleanDistForThreeFiles();
  await esbuild.build(mainOptions);
  syncReleaseFiles();
  cleanDistForThreeFiles();
  fs.copyFileSync(path.join(DIST, 'main.js'), ROOT_MAIN);
  const files = fs.readdirSync(DIST).sort();
  console.log(`Production build complete. dist/ contains ${files.length} file(s): ${files.join(', ')} (also synced root ./main.js)`);
} else {
  cleanDistForThreeFiles();
  syncReleaseFiles();
  const mainCtx = await esbuild.context(mainOptions);
  console.log('Watching... (3-file mode: main.js, manifest.json, styles.css)');
  await mainCtx.watch();
}
