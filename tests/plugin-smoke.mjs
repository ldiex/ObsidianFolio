// Automated smoke tests for the standalone ObsidianFolio Reader Obsidian plugin.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const ENGINE_ROOT = path.join(PLUGIN_ROOT, 'folio');
const DIST = path.join(PLUGIN_ROOT, 'dist');
const TYPE_DIR = path.join(ENGINE_ROOT, 'assets', 'type');

// ------------------------------------------------------------------ 1. Build artifacts
console.log('1. Checking dist/ build artifacts...');
const requiredFiles = [
  'main.js',
  'typeset.worker.js',
  'manifest.json',
  'styles.css',
  'pdf.worker.min.mjs',
  'vendor/mathjax/tex-svg-full.js',
  'vendor/mermaid/mermaid.min.js',
  'assets/bindings/cloth.webp',
  'assets/bindings/leather.webp',
  'assets/book/edges.webp',
  'assets/paper/wove.webp',
  'assets/type/han.txt',
  'fonts/folio-serif.woff2',
];
for (const rel of requiredFiles) {
  const full = path.join(DIST, rel);
  assert.ok(fs.existsSync(full), `Missing build artifact: ${rel}`);
  assert.ok(fs.statSync(full).size > 0, `Empty build artifact: ${rel}`);
}
const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
assert.equal(manifest.id, 'obsidian-folio-reader');
assert.equal(manifest.isDesktopOnly, true);
assert.ok(manifest.minAppVersion);

// ------------------------------------------------------------------ 2. Worker syntax & self-containment
console.log('2. Checking dist/typeset.worker.js syntax...');
const workerSrc = fs.readFileSync(path.join(DIST, 'typeset.worker.js'), 'utf8');
assert.ok(workerSrc.length > 10000, 'typeset.worker.js unexpectedly small');
assert.ok(!/^\s*(?:import|export)\s/m.test(workerSrc), 'typeset.worker.js must be classic IIFE without top-level import/export');
new vm.Script(workerSrc, { filename: 'typeset.worker.js' });

// ------------------------------------------------------------------ 3. Load dist/main.js with mocked 'obsidian'
console.log('3. Testing ObsidianFolioPlugin load/onload/onunload lifecycle...');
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
  constructor(leaf) { this.leaf = leaf; this.contentEl = { empty() {}, style: {} }; }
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
    adapter: { getResourcePath: (p) => `app://local/${p}`, readBinary: async () => new ArrayBuffer(0) },
  },
  metadataCache: { getFirstLinkpathDest: () => null },
  workspace: {
    activeLeaf: null,
    on: () => ({}),
    onLayoutReady: (cb) => cb(),
    getActiveFile: () => null,
    getLeavesOfType: () => [],
    getLeaf: () => ({ setViewState: async () => {}, openFile: async () => {}, view: null }),
    revealLeaf: () => {},
  },
};

const instance = new PluginClass(mockApp, manifest);
await instance.onload();
assert.equal(instance.views.length, 1, 'Expected 1 registered view');
assert.equal(instance.views[0].type, 'obsidian-folio-book-view');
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
];

for (const fx of fixtures) {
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

console.log('\nALL STANDALONE PLUGIN SMOKE CHECKS PASSED!');
