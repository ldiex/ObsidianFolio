// Automated smoke tests for the standalone Folio Book Reader Obsidian plugin.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const ENGINE_ROOT = path.join(PLUGIN_ROOT, 'folio');
const DIST = path.join(PLUGIN_ROOT, 'dist');
const TYPE_DIR = path.join(ENGINE_ROOT, 'assets', 'type');

// ------------------------------------------------------------------ 1. Pure 3-file build artifacts & metadata
console.log('1. Checking dist/ pure 3-file release artifacts...');
const distEntries = fs.readdirSync(DIST).sort();
assert.deepEqual(distEntries, ['main.js', 'manifest.json', 'styles.css'], `dist/ must contain only the 3 release files, got: ${distEntries.join(', ')}`);

for (const name of distEntries) {
  const full = path.join(DIST, name);
  assert.ok(fs.statSync(full).size > 0, `Empty build artifact: ${name}`);
}

const rootMainPath = path.join(PLUGIN_ROOT, 'main.js');
assert.ok(fs.existsSync(rootMainPath), 'Root ./main.js must be emitted by npm run build for Obsidian Build Verification');
assert.equal(
  Buffer.compare(fs.readFileSync(rootMainPath), fs.readFileSync(path.join(DIST, 'main.js'))),
  0,
  'Root ./main.js must match dist/main.js byte-for-byte',
);

const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
assert.equal(manifest.id, 'folio-book-reader');
assert.equal(manifest.name, 'Folio Book Reader');
assert.equal(manifest.author, 'ldiex');
assert.equal(manifest.authorUrl, 'https://github.com/ldiex');
assert.equal(manifest.isDesktopOnly, true);
assert.ok(manifest.minAppVersion);

const versions = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'versions.json'), 'utf8'));
assert.equal(versions[manifest.version], manifest.minAppVersion, 'versions.json must map manifest.version to manifest.minAppVersion');

// ------------------------------------------------------------------ 2. Inspect main.js & styles.css compliance assertions
console.log('2. Checking dist/main.js bundle size and compliance...');
const mainSrc = fs.readFileSync(path.join(DIST, 'main.js'), 'utf8');
const mainSizeMb = Buffer.byteLength(mainSrc, 'utf8') / (1024 * 1024);
console.log(`   dist/main.js size: ${mainSizeMb.toFixed(2)} MB`);
assert.ok(mainSizeMb > 3 && mainSizeMb < 15, `Unexpected dist/main.js size: ${mainSizeMb.toFixed(2)} MB`);
assert.ok(!mainSrc.includes('folio-swatch-dot" style='), 'Found legacy inline innerHTML swatch markup in main.js');
assert.ok(!mainSrc.includes('folio-loading-card"><div'), 'Found legacy inline innerHTML loading markup in main.js');
assert.ok(!/createElement\(\s*['"]script['"]\s*\)/.test(mainSrc), 'Found forbidden createElement("script") in dist/main.js');
assert.ok(!/\beval\s*\(/.test(mainSrc), 'Found forbidden eval() call in dist/main.js');
assert.ok(mainSrc.includes('https://raw.githubusercontent.com/ldiex/ObsidianFolio/main/folio/'), 'Missing GitHub raw base URL for on-demand assets');

const cssSrc = fs.readFileSync(path.join(DIST, 'styles.css'), 'utf8');
assert.ok(!cssSrc.includes('!important'), 'Found !important in dist/styles.css');
assert.ok(!cssSrc.includes('clip-path'), 'Found clip-path in dist/styles.css');
assert.ok(!/(?:-webkit-)?mask\s*:/.test(cssSrc), 'Found CSS mask property in dist/styles.css');

// ------------------------------------------------------------------ 3. Load dist/main.js with mocked 'obsidian'
console.log('3. Testing FolioBookReaderPlugin load/onload/onunload lifecycle...');
class MockTFile {
  constructor(p) {
    this.path = p;
    this.name = path.basename(p);
    this.basename = this.name.replace(/\.[^.]+$/, '');
    this.stat = { size: 100, mtime: 1000 };
  }
}
class MockPlugin {
  constructor(app, m) {
    this.app = app;
    this.manifest = m;
    this.commands = [];
    this.views = [];
    this.ribbons = [];
    this.settingTabs = [];
    this.events = [];
  }
  async loadData() { return {}; }
  async saveData() {}
  registerView(type, creator) { this.views.push({ type, creator }); }
  addRibbonIcon(icon, title, cb) { this.ribbons.push({ icon, title, cb }); return {}; }
  addCommand(cmd) { this.commands.push(cmd); return cmd; }
  registerEvent(ev) { this.events.push(ev); return ev; }
  addSettingTab(tab) { this.settingTabs.push(tab); }
}
class MockItemView {
  constructor(leaf) { this.leaf = leaf; this.contentEl = { empty() {}, addClass() {} }; }
  addAction() { return { setAttribute() {} }; }
  async setState() {}
}
class MockMarkdownView {}
class MockPluginSettingTab {
  constructor(app, plugin) { this.app = app; this.plugin = plugin; }
}
class MockSetting {
  setName() { return this; }
  setDesc() { return this; }
  setHeading() { return this; }
  addDropdown() { return this; }
  addToggle() { return this; }
  addSlider() { return this; }
  addButton() { return this; }
}
class MockNotice { constructor() {} }

const mockObsidian = {
  Plugin: MockPlugin,
  ItemView: MockItemView,
  MarkdownView: MockMarkdownView,
  PluginSettingTab: MockPluginSettingTab,
  Setting: MockSetting,
  Notice: MockNotice,
  TFile: MockTFile,
  setIcon: () => {},
  loadMermaid: async () => ({ render: async () => ({ svg: '<svg viewBox="0 0 100 50"></svg>' }) }),
  requestUrl: async () => ({ status: 404, arrayBuffer: new ArrayBuffer(0) }),
  normalizePath: (p) => String(p || '').replace(/\\/g, '/').replace(/\/+/g, '/'),
};

const req = createRequire(import.meta.url);
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'obsidian') return mockObsidian;
  return origLoad.call(this, request, parent, isMain);
};
let PluginClass;
try {
  const mod = req(path.join(DIST, 'main.js'));
  PluginClass = mod.default || mod;
} finally {
  Module._load = origLoad;
}
assert.equal(typeof PluginClass, 'function', 'dist/main.js must export Plugin class');

const mockApp = {
  vault: {
    configDir: '.obsidian',
    getName: () => 'TestVault',
    on: () => ({}),
    getAbstractFileByPath: () => null,
    adapter: {
      exists: async () => false,
      mkdir: async () => {},
      rmdir: async () => {},
      writeBinary: async () => {},
      getResourcePath: (p) => `app://local/${p}`,
      readBinary: async () => new ArrayBuffer(0),
    },
  },
  metadataCache: { getFirstLinkpathDest: () => null },
  workspace: {
    on: () => ({}),
    onLayoutReady: (cb) => cb(),
    getActiveFile: () => null,
    getActiveViewOfType: () => null,
    getLeavesOfType: () => [],
    getLeaf: () => ({ setViewState: async () => {}, openFile: async () => {}, view: null }),
    revealLeaf: async () => {},
  },
};

const instance = new PluginClass(mockApp, manifest);
await instance.onload();
assert.equal(instance.views.length, 1, 'Expected 1 registered view');
assert.equal(instance.views[0].type, 'folio-book-reader-view');
assert.ok(instance.commands.length >= 3, 'Expected >= 3 registered commands');
assert.equal(instance.ribbons.length, 1, 'Expected 1 ribbon icon');
assert.equal(instance.settingTabs.length, 1, 'Expected 1 setting tab');
assert.ok(instance.events.length >= 6, 'Expected vault + workspace event registrations');
instance.onunload();

// ------------------------------------------------------------------ 4. Self-contained note compilation pipeline
console.log('4. Testing inline English & Chinese note typesetting & PDF generation...');
const { parseFrontmatter, expandEmbeds, extractImageRefs } = await import('../folio/js/type/obsidian.js');
const { readTxt } = await import('../folio/js/type/txt.js');
const { prepare } = await import('../folio/js/type/load.js');
const { lookFor } = await import('../folio/js/type/styles.js');
const { Book } = await import('../folio/js/type/compose.js');
const { Columns } = await import('../folio/js/type/columns.js');
const { openPdf, readOutline } = await import('../folio/js/pdfdoc.js');
const { readLinks } = await import('../folio/js/text.js');

const bin = async (n) => new Uint8Array(fs.readFileSync(path.join(TYPE_DIR, `${n}.bin`)));
const text = async (n) => fs.readFileSync(path.join(TYPE_DIR, `${n}.txt`), 'utf8');

const snippetMd = `## Key Idea\n\nEmbedded paragraph with ==highlight== and [[Target]].\n`;
const fixtures = [
  {
    name: '01-Syntax.md',
    expectLinks: 2,
    expectImgs: 1,
    md: `---
title: Obsidian Syntax Showcase
tags: [obsidian, syntax]
---

%% Comment omitted %%

Prose with ==highlights==, ~~strike~~, [[Second Note|Second]], [[Target]], and \`inline()\`.

> [!note] Callout
> Supports **bold**, *italic*, and math $E = mc^2$.

\`\`\`javascript
function hello(name) {
  return "Hello " + name;
}
\`\`\`

- [x] Done
- [ ] Todo

![[snippet#Key Idea]]
![[diagram.png|260]]
`,
  },
  {
    name: '读书札记.md',
    expectLinks: 0,
    expectImgs: 0,
    md: `---
title: 读书札记
author: 测试作者
tags: [reading, chinese]
folio-style: handbook
---

这是一篇中文笔记示例，包含 ==重点高亮==、~~删除线~~ 与 \`inlineCode()\`。

> [!abstract] 核心观点
> 将 Markdown 笔记装订成书，获得纸质书般的阅读体验。

\`\`\`python
# 中文注释与缩进
def greet(name):
    return f"你好，{name}"
\`\`\`

- [x] 中英文混排
- [x] Callout 与代码块
`,
  },
  {
    name: '生僻字回归.md',
    expectLinks: 0,
    expectImgs: 0,
    maxMs: 5000,
    md: `---
title: 生僻字与括号回归
folio-style: handbook
---

生僻字测试𠀀（括号）与「引号」，以及另一个扩B汉字𠮷（测试）。
`,
  },
];

for (const fx of fixtures) {
  const t0 = performance.now();
  const fm = parseFrontmatter(fx.md);
  const expanded = expandEmbeds(fx.md, {
    fromPath: fx.name,
    resolveNote: (target) => (target.toLowerCase() === 'snippet' ? { relPath: 'snippet.md', text: snippetMd } : null),
  });
  const imgs = extractImageRefs(expanded);
  const story = readTxt(expanded, fx.name, { title: fm.data.title || path.basename(fx.name, '.md') });
  assert.ok(story.blocks.length > 0, `No blocks parsed from ${fx.name}`);
  const look = lookFor({}, story);
  const { type, hyphens } = await prepare(look, story, { bin, text });
  const composer = look.columnar ? new Columns(story, look, type) : new Book(story, look, type, hyphens);
  const made = composer.make({});
  const pdfBytes = await made.pdf.save();
  const elapsedMs = performance.now() - t0;
  if (fx.maxMs) {
    assert.ok(elapsedMs < fx.maxMs, `${fx.name} took too long (${elapsedMs.toFixed(0)} ms >= ${fx.maxMs} ms)`);
  }
  assert.ok(pdfBytes.byteLength > 2000, `PDF too small for ${fx.name}`);
  const doc = await openPdf(pdfBytes);
  try {
    assert.ok(doc.numPages >= 1, `No PDF pages for ${fx.name}`);
    const outline = await readOutline(doc);
    let wikiLinks = 0;
    for (let p = 1; p <= doc.numPages; p++) {
      const links = await readLinks(doc, p);
      wikiLinks += links.filter((l) => l.url && l.url.startsWith('folio-wiki:')).length;
    }
    assert.ok(wikiLinks >= fx.expectLinks, `Expected >= ${fx.expectLinks} wiki-links in ${fx.name}, got ${wikiLinks}`);
    assert.equal(imgs.length, fx.expectImgs, `Expected ${fx.expectImgs} image ref(s) in ${fx.name}, got ${imgs.length}`);
    console.log(`   ${fx.name}: ${doc.numPages}p, ${pdfBytes.byteLength}B, ${outline.length} outline, ${wikiLinks} wiki-links, ${imgs.length} image refs`);
  } finally {
    doc.destroy();
  }
}

// ------------------------------------------------------------------ 5. MathJax ESM TeX -> SVG smoke test (English, CJK-in-LaTeX, duplicate label reset)
console.log('5. Testing mathjax-full TeX -> SVG conversion (English + CJK + tex.reset)...');
{
  const { mathjax } = req('mathjax-full/js/mathjax.js');
  const { TeX } = req('mathjax-full/js/input/tex.js');
  const { AllPackages } = req('mathjax-full/js/input/tex/AllPackages.js');
  const { SVG } = req('mathjax-full/js/output/svg.js');
  const { liteAdaptor } = req('mathjax-full/js/adaptors/liteAdaptor.js');
  const { RegisterHTMLHandler } = req('mathjax-full/js/handlers/html.js');

  const adaptor = liteAdaptor();
  const handler = RegisterHTMLHandler(adaptor);
  try {
    const tex = new TeX({ packages: AllPackages });
    const svg = new SVG({ fontCache: 'none', unknownFamily: '"Noto Serif CJK SC", "SimSun", serif' });
    const mjDoc = mathjax.document('', { InputJax: tex, OutputJax: svg });

    const enHtml = adaptor.outerHTML(mjDoc.convert('E = mc^2', { display: false, em: 16, ex: 8, containerWidth: 1200 }));
    assert.ok(enHtml.includes('<svg') && !enHtml.includes('data-mjx-error'), 'English math failed to render SVG');

    const cjkTex = String.raw`\text{微观细节在尺度放大时的归宿} = \begin{cases}
\text{无关变量（Irrelevant, } y < 0\text{）} & \text{随 } b \text{ 增大呈幂律衰减归零，宏观上彻底蒸发} \\
\text{相关变量（Relevant, } y > 0\text{）} & \text{被不断放大} \\
\text{边缘变量（Marginal, } y = 0\text{）} & \text{对数修正}
\end{cases}`;
    const cjkHtml = adaptor.outerHTML(mjDoc.convert(cjkTex, { display: true, em: 16, ex: 8, containerWidth: 1200 }));
    assert.ok(cjkHtml.includes('<svg'), 'CJK-in-LaTeX failed to produce <svg>');
    assert.ok(cjkHtml.includes('<text'), 'CJK-in-LaTeX failed to emit <text> nodes for CJK glyphs');
    assert.ok(!cjkHtml.includes('data-mjx-error'), 'CJK-in-LaTeX emitted MathJax error');

    const dup1 = adaptor.outerHTML(mjDoc.convert(String.raw`\begin{align}a\label{x}\end{align}`, { display: true }));
    assert.ok(!dup1.includes('data-mjx-error'), 'First labeled align failed');
    const dup2 = adaptor.outerHTML(mjDoc.convert(String.raw`\begin{align}a\label{x}\end{align}`, { display: true }));
    assert.ok(/multiply defined/i.test(dup2), 'Expected multiply defined error on repeated label');
    tex.reset();
    const dup3 = adaptor.outerHTML(mjDoc.convert(String.raw`\begin{align}a\label{x}\end{align}`, { display: true }));
    assert.ok(!dup3.includes('data-mjx-error'), 'tex.reset() did not recover from multiply defined label');
    console.log('   mathjax-full: English, CJK cases, and tex.reset() OK');
  } finally {
    mathjax.handlers.unregister(handler);
  }
}

console.log('\nALL STANDALONE PLUGIN SMOKE CHECKS PASSED!');
