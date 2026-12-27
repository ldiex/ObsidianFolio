// The typesetter at its case, out of the way of the page you are reading (textbook.js asks it): reads a text or an EPUB, sets
// it as a book, and hands back the PDF with a map of where everything went.

import { CURIOS, lookFor, suggest } from './styles.js';
import { CODE, I } from './faces.js';
import { prepare } from './load.js';
import { decodeText, noText, readTxt } from './txt.js';
import { readEpub } from './epub.js';
import { Book, plainOf } from './compose.js';
import { Columns } from './columns.js';

const dir = (() => {
  try {
    return new URL('../../assets/type/', import.meta.url);
  } catch {
    return null;
  }
})();
let rpcAssets = !dir;
const textDec = new TextDecoder();
async function get(name) {
  if (rpcAssets) {
    const bytes = await askMain('asset', { name });
    if (!bytes) throw new Error(`${name} is missing`);
    return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  }
  const r = await fetch(new URL(name, dir));
  if (!r.ok) throw new Error(`${name} is missing`);
  return new Uint8Array(await r.arrayBuffer());
}
const bin = async (n) => get(n + '.bin');
const text = async (n) => textDec.decode(await get(n + '.txt'));

// ------------------------------------------------------------------ RPC to main thread (pictures, math, mermaid)
const asked = new Map();
let asks = 0;
function askMain(kind, payload, transfer = []) {
  return new Promise((resolve) => {
    const n = ++asks;
    asked.set(n, resolve);
    postMessage({ [kind]: n, ...payload }, transfer);
  });
}
function picture(bytes, type) {
  // a JPEG goes into the PDF as it is, unless it is far larger than a page needs
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.length < 1.5e6) {
    for (let i = 2; i + 9 < bytes.length; ) {
      if (bytes[i] !== 0xff) break;
      const m = bytes[i + 1];
      if (m >= 0xc0 && m <= 0xc2) {
        const h = (bytes[i + 5] << 8) | bytes[i + 6];
        const w = (bytes[i + 7] << 8) | bytes[i + 8];
        if (Math.max(w, h) > 2400) break;
        return Promise.resolve({ w, h, comps: bytes[i + 9], jpeg: bytes });
      }
      i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
    }
  }
  const copy = bytes.slice();
  return askMain('picture', { bytes: copy, type }, [copy.buffer]);
}
const renderMath = (tex, display) => askMain('math', { tex, display });
const renderMermaid = (code) => askMain('mermaid', { code });

function findAsset(assets, target) {
  if (!assets || !target) return null;
  const clean = (s) => String(s).replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const want = clean(target);
  const wantLow = want.toLowerCase();
  const baseLow = wantLow.split('/').pop();
  if (assets[want]) return assets[want];
  if (assets[target]) return assets[target];
  let baseMatch = null;
  for (const [k, v] of Object.entries(assets)) {
    const kl = clean(k).toLowerCase();
    if (kl === wantLow) return v;
    if (!baseMatch && kl.split('/').pop() === baseLow) baseMatch = v;
  }
  return baseMatch;
}

/** Resolve local Markdown images, cover, LaTeX math, and Mermaid diagrams into story.images. */
async function resolveStoryAssets(story, assets, obsidian) {
  let seq = 0;
  const cache = new Map();
  const loadAssetPic = async (target) => {
    const a = findAsset(assets, target);
    if (!a || !a.bytes) return null;
    const rawBytes = a.bytes instanceof Uint8Array ? a.bytes : new Uint8Array(a.bytes);
    const pic = await picture(rawBytes, a.type || 'image/png').catch(() => null);
    if (!pic) return null;
    const key = 'mdimg_' + ++seq;
    story.images.set(key, { ...pic, key });
    return key;
  };
  const getMathPic = async (tex, display) => {
    const ck = `${display ? 'D' : 'I'}:${tex}`;
    if (cache.has(ck)) return cache.get(ck);
    const pic = await renderMath(tex, display).catch(() => null);
    if (!pic) {
      cache.set(ck, null);
      return null;
    }
    const key = 'math_' + ++seq;
    story.images.set(key, { ...pic, key, math: true });
    cache.set(ck, key);
    return key;
  };

  // cover image (from vault/frontmatter)
  const coverRef = (obsidian && obsidian.coverKey) || story.coverPath;
  if (coverRef && !story.cover) {
    const ca = findAsset(assets, coverRef);
    if (ca && ca.bytes) {
      const bytes = ca.bytes instanceof Uint8Array ? ca.bytes : new Uint8Array(ca.bytes);
      story.cover = { type: ca.type || 'image/jpeg', bytes };
    }
  }

  // resolve block-level images, display math, and mermaid
  const nextBlocks = [];
  for (const b of story.blocks) {
    const co = b.calloutId != null ? { calloutId: b.calloutId, calloutType: b.calloutType } : {};
    if (b.k === 'md-img') {
      const key = await loadAssetPic(b.target);
      if (key) {
        const cap = b.alt ? [{ t: b.alt, s: 0 }] : undefined;
        nextBlocks.push({ k: 'img', key, ...co, ...(b.widthPx ? { widthPx: b.widthPx } : {}), ...(cap ? { cap } : {}) });
      } else {
        nextBlocks.push({ k: 'p', ...co, runs: [{ t: `[Image: ${b.alt || b.target}]`, s: I }] });
      }
      continue;
    }
    if (b.k === 'math') {
      const key = await getMathPic(b.tex, true);
      if (key) nextBlocks.push({ k: 'img', key, math: true, ...co });
      else nextBlocks.push({ k: 'code', lang: 'latex', lines: b.tex.split('\n'), ...co });
      continue;
    }
    if (b.k === 'mermaid') {
      const pic = await renderMermaid(b.code).catch(() => null);
      if (pic) {
        const key = 'mmd_' + ++seq;
        story.images.set(key, { ...pic, key });
        nextBlocks.push({ k: 'img', key, ...co });
      } else {
        nextBlocks.push({ k: 'code', lang: 'mermaid', lines: b.code.split('\n'), ...co });
      }
      continue;
    }
    nextBlocks.push(b);
  }
  story.blocks = nextBlocks;

  // resolve inline math & inline images inside runs (blocks, tables, captions, footnotes)
  const resolveRuns = async (runs) => {
    if (!runs || !runs.some((r) => r.math || r.mdImg)) return runs;
    const out = [];
    for (const r of runs) {
      if (r.math) {
        const key = await getMathPic(r.math, !!r.display);
        if (key) out.push({ im: key, t: r.math, ...(r.url && { url: r.url }) });
        else out.push({ t: r.math, s: CODE, ...(r.url && { url: r.url }) });
      } else if (r.mdImg) {
        const key = await loadAssetPic(r.mdImg.target);
        if (key) out.push({ im: key, t: r.mdImg.alt || '', ...(r.url && { url: r.url }) });
        else out.push({ t: `[${r.mdImg.alt || r.mdImg.target}]`, s: I, ...(r.url && { url: r.url }) });
      } else out.push(r);
    }
    return out;
  };
  for (const b of story.blocks) {
    if (b.runs) b.runs = await resolveRuns(b.runs);
    if (b.cap) b.cap = await resolveRuns(b.cap);
    if (b.rows) for (const row of b.rows) for (const cell of row) if (cell.runs) cell.runs = await resolveRuns(cell.runs);
  }
  for (const [k, list] of story.notes) {
    for (const nb of list) if (nb.runs) nb.runs = await resolveRuns(nb.runs);
    story.notes.set(k, list);
  }
}

// ------------------------------------------------------------------ the books at hand
const stories = new Map(); // key → story, the last few
async function storyOf(key, file, assets, obsidian, step) {
  let s = stories.get(key);
  if (!s) {
    if (!file) return null;
    const bytes = new Uint8Array(file.bytes);
    // (told by what is in it, not by its name)
    const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (!zipped && noText(bytes)) throw new Error('no text');
    if (zipped) {
      s = await readEpub(bytes, { picture, step });
      s.kind = 'epub';
    } else {
      s = readTxt(decodeText(bytes), file.name, obsidian || {});
      s.kind = 'txt';
      await resolveStoryAssets(s, assets || file.assets || null, obsidian || file.obsidian || null);
    }
    if (!s.blocks.length) throw new Error('empty');
  }
  stories.delete(key);
  stories.set(key, s);
  if (stories.size > 2) stories.delete(stories.keys().next().value);
  return s;
}

/** What the shelf and the panel want to know about it. */
const about = (s) => ({
  kind: s.kind,
  title: s.title,
  subtitle: s.subtitle || '',
  author: s.author || '',
  year: s.year || 0,
  lang: s.lang || '',
  suits: Object.keys(CURIOS).filter((k) => !CURIOS[k].hidden && CURIOS[k].suits(s)),
  best: suggest(s),
  notes: s.notes.size,
  ...(s.tags && s.tags.length ? { tags: s.tags } : {}),
  ...(s.aliases && s.aliases.length ? { aliases: s.aliases } : {}),
  ...(s.links && s.links.length ? { links: s.links } : {}),
  ...(s.preferStyle ? { preferStyle: s.preferStyle } : {}),
});

const LETTERS = /[\p{L}\p{N}]/gu;
/**
 * Where each line went, page by page: [block, letter (how many letters and figures of the block come before it), left,
 * right, base line] × lines, in points from the page's left and head.
 */
function mapOf(made, story) {
  const texts = new Map();
  const notes = [...story.notes.values()];
  const before = (i, at) => {
    // (below −999: a note's paragraph, compose.noteNumber)
    const b = i <= -1000 ? (notes[Math.floor(-i / 1000) - 1] || [])[-i % 1000] : story.blocks[i];
    if (!b || !b.runs) return 0;
    if (!texts.has(i)) texts.set(i, plainOf(b.runs));
    return (texts.get(i).slice(0, at).match(LETTERS) || []).length;
  };
  return {
    places: Float32Array.from(made.places.flatMap(([i, at]) => [i, at >= 1e9 ? 1e9 : before(i, at)])),
    lines: made.spots.map((q) => Float32Array.from(q.flatMap(([i, at, a, b, y]) => [i, before(i, at), a, b, y]))),
  };
}

async function set({ key, file, assets = null, obsidian = null, choice, only = 0, cover = false }, step) {
  const story = await storyOf(key, file, assets, obsidian, (x) => step(0.3 * x));
  if (!story) return { need: true };
  const look = lookFor(choice || {}, story);
  const { type, hyphens } = await prepare(look, story, { bin, text });
  const book = look.columnar ? new Columns(story, look, type) : new Book(story, look, type, hyphens);
  const made = book.make({ only, step: (x) => step(0.3 + 0.6 * x) });
  const pdf = await made.pdf.save();
  return {
    pdf,
    pages: made.pages,
    front: made.front,
    rtl: !!made.rtl,
    style: look.id,
    sheet: look.sheet || (look.paper ? { type: look.paper } : null),
    ...(only ? {} : { map: mapOf(made, story), about: about(story) }),
    ...(cover && story.cover && story.cover.bytes ? { cover: { type: story.cover.type, bytes: story.cover.bytes.slice() } } : {}),
  };
}

let line = Promise.resolve();
self.onmessage = ({ data }) => {
  const replyId = data.pictured ?? data.mathed ?? data.mermaided ?? data.asseted;
  if (replyId != null) {
    const fn = asked.get(replyId);
    asked.delete(replyId);
    if (fn) fn(data.got);
    return;
  }
  if (data.rpcAssets) rpcAssets = true;
  const { id } = data;
  let told = 0;
  const step = (x) => {
    if (x - told < 0.04) return;
    told = x;
    postMessage({ id, step: x });
  };
  line = line.then(async () => {
    try {
      const done = await set(data, step);
      postMessage({ id, done }, [done.pdf && done.pdf.buffer, done.cover && done.cover.bytes.buffer].filter(Boolean));
    } catch (err) {
      console.error('typesetter', err);
      postMessage({ id, failed: (err && err.message) || String(err) });
    }
  });
};
