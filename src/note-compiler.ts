// Compile a single Obsidian Markdown note (TFile) into a typeset PDF book
// with local images, ![[Note]] transclusion expansion, SHA-1 caching, and
// incremental re-typesetting that preserves reading progress, bookmarks, and marks.

import { TFile, type App } from 'obsidian';
import { bookDims } from '@folio/book3d';
import { openPdf, readOutline } from '@folio/pdfdoc';
import { chooseLook } from '@folio/textures';
import {
  TYPESET_V,
  coverOf,
  printOf,
  resetBook,
  saidOf,
  typeset,
  type NoteAsset,
  type ObsidianCompilePayload,
} from '@folio/textbook';
import {
  IMAGE_EXT,
  expandEmbeds,
  extractImageRefs,
  parseFrontmatter,
  parseWikiTarget,
} from '@folio/type/obsidian';
import * as store from './plugin-store';
import type { BookChoice, FolioPluginSettings, NoteBookMeta } from './types';

const PLUGIN_RENDER_V = 2;

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
};

export function mimeForImage(name: string): string {
  const ext = (String(name).split('.').pop() || '').toLowerCase();
  return MIME_BY_EXT[ext] || 'image/png';
}

function normRel(p: string): string {
  return String(p || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+/g, '/');
}

function cleanTargetRef(ref: string): string {
  return normRel(ref).replace(/^\.\//, '');
}

async function sha1Hex(parts: string[]): Promise<string> {
  const data = new TextEncoder().encode(parts.join('\n---\n'));
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-1', data);
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 5381;
  for (const b of data) h = (Math.imul(h, 33) ^ b) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function resolveVaultFile(app: App, ref: string, fromPath: string): TFile | null {
  const cleaned = cleanTargetRef(ref);
  if (!cleaned) return null;
  const viaCache = app.metadataCache.getFirstLinkpathDest(cleaned, fromPath);
  if (viaCache instanceof TFile) return viaCache;
  const viaRaw = app.metadataCache.getFirstLinkpathDest(ref.trim(), fromPath);
  if (viaRaw instanceof TFile) return viaRaw;
  const direct = app.vault.getAbstractFileByPath(cleaned);
  if (direct instanceof TFile) return direct;
  const fromDir = fromPath.includes('/') ? fromPath.slice(0, fromPath.lastIndexOf('/')) : '';
  if (fromDir) {
    const parts = `${fromDir}/${cleaned}`.split('/');
    const stack: string[] = [];
    for (const seg of parts) {
      if (!seg || seg === '.') continue;
      if (seg === '..') stack.pop();
      else stack.push(seg);
    }
    const joined = app.vault.getAbstractFileByPath(stack.join('/'));
    if (joined instanceof TFile) return joined;
  }
  return null;
}

/**
 * Recursively preload non-image ![[Note]] / ![[Note#Heading]] embed targets
 * so `expandEmbeds` (which is synchronous) can inline them directly.
 */
async function preloadEmbeddedNotes(
  app: App,
  rootFile: TFile,
  rootMd: string,
  depth = 0,
  visited = new Set<string>(),
  loaded = new Map<string, { relPath: string; text: string }>(),
): Promise<Map<string, { relPath: string; text: string }>> {
  if (depth >= 4) return loaded;
  visited.add(rootFile.path.toLowerCase());

  const re = /!\[\[([^\]]+)\]\]/g;
  const jobs: Promise<void>[] = [];
  for (const m of rootMd.matchAll(re)) {
    const parsed = parseWikiTarget(m[1]);
    if (parsed.isImage || !parsed.target) continue;
    const dest = resolveVaultFile(app, parsed.target, rootFile.path);
    if (!dest || !/\.(?:md|markdown)$/i.test(dest.name)) continue;
    const key = dest.path.toLowerCase();
    if (visited.has(key) || loaded.has(key)) continue;
    visited.add(key);
    jobs.push(
      (async () => {
        try {
          const text = await app.vault.cachedRead(dest);
          loaded.set(key, { relPath: dest.path, text });
          loaded.set(parsed.target.trim().toLowerCase(), { relPath: dest.path, text });
          await preloadEmbeddedNotes(app, dest, text, depth + 1, visited, loaded);
        } catch {
          /* ignore missing embed */
        }
      })(),
    );
  }
  await Promise.all(jobs);
  return loaded;
}

async function collectAssets(
  app: App,
  file: TFile,
  markdown: string,
  coverPath: string,
): Promise<{
  assets: Record<string, NoteAsset>;
  assetHashParts: string[];
  coverKey: string;
}> {
  const refs = new Set<string>(extractImageRefs(markdown));
  if (coverPath && !/^https?:|^data:/i.test(coverPath)) {
    refs.add(coverPath);
  }
  const assets: Record<string, NoteAsset> = {};
  const assetHashParts: string[] = [];
  const loadedByPath = new Map<string, NoteAsset>();
  let coverKey = '';

  for (const ref of refs) {
    if (/^https?:|^data:/i.test(ref)) continue;
    const target = resolveVaultFile(app, ref, file.path);
    if (!target || !IMAGE_EXT.test(target.name)) continue;
    let entry = loadedByPath.get(target.path);
    if (!entry) {
      try {
        const buf = await app.vault.readBinary(target);
        entry = { bytes: new Uint8Array(buf), type: mimeForImage(target.name) };
        loadedByPath.set(target.path, entry);
        assetHashParts.push(`${target.path}:${target.stat.size}:${target.stat.mtime}`);
      } catch {
        continue;
      }
    }
    const cleanRef = cleanTargetRef(ref);
    assets[ref] = entry;
    assets[cleanRef] = entry;
    assets[target.path] = entry;
    assets[target.name] = entry;
    if (coverPath && ref === coverPath) coverKey = target.path;
  }

  assetHashParts.sort();
  return { assets, assetHashParts, coverKey };
}

function normalizeChoice(raw: BookChoice | null | undefined): BookChoice {
  if (!raw) return {};
  const out: BookChoice = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && v !== null) out[k] = v;
  }
  return out;
}

export async function compileNoteToBook(
  app: App,
  file: TFile,
  opts: {
    choice?: BookChoice | null;
    settings: FolioPluginSettings;
    onProgress?: (fraction: number, label?: string) => void;
    forceRetypeset?: boolean;
  },
): Promise<{ meta: NoteBookMeta; reused: boolean }> {
  const { settings, onProgress, forceRetypeset = false } = opts;
  const bookId = store.noteIdForPath(file.path);
  const existing = store.getNoteMeta(file.path);

  onProgress?.(0.05, file.basename);
  const rawMd = await app.vault.cachedRead(file);
  const fm = parseFrontmatter(rawMd);

  // Preload and expand ![[Note]] / ![[Note#Heading]] transclusions
  const embedMap = await preloadEmbeddedNotes(app, file, rawMd);
  const resolveNote = (target: string) => {
    const dest = resolveVaultFile(app, target, file.path);
    if (dest) {
      const hit = embedMap.get(dest.path.toLowerCase());
      if (hit) return hit;
    }
    return embedMap.get(target.trim().toLowerCase()) || null;
  };
  const expandedMd = expandEmbeds(rawMd, { fromPath: file.path, resolveNote });

  // Collect referenced local images and optional frontmatter cover
  const { assets, assetHashParts, coverKey } = await collectAssets(app, file, expandedMd, fm.data.coverPath || '');

  // Determine typesetting choice: explicit arg > existing per-note choice > frontmatter > plugin default > auto
  let choice: BookChoice = {};
  if (opts.choice != null) {
    choice = normalizeChoice(opts.choice);
  } else if (existing?.text?.choice && Object.keys(existing.text.choice).length > 0) {
    choice = normalizeChoice(existing.text.choice);
  } else if (fm.data.preferStyle) {
    choice = { style: fm.data.preferStyle };
  } else if (settings.defaultStyle && settings.defaultStyle !== 'auto') {
    choice = { style: settings.defaultStyle };
  }

  const choiceKey = JSON.stringify(Object.entries(choice).sort());
  const sourceHash = await sha1Hex([
    `v:${TYPESET_V}`,
    `render:${PLUGIN_RENDER_V}`,
    `file:${file.path}`,
    `choice:${choiceKey}`,
    `cover:${coverKey}`,
    `assets:${assetHashParts.join('|')}`,
    expandedMd,
  ]);

  // Fast path: reuse cached PDF & metadata when unchanged
  if (!forceRetypeset && existing && existing.obsidian?.sourceHash === sourceHash) {
    const cachedBlob = await store.getFile(bookId);
    if (cachedBlob) {
      onProgress?.(1, file.basename);
      return { meta: existing, reused: true };
    }
  }

  const title = fm.data.title || file.basename;
  const author = fm.data.author || '';
  const tags = fm.data.tags || [];
  const obsidianPayload: ObsidianCompilePayload = {
    vaultName: app.vault.getName(),
    sourcePath: file.path,
    coverKey: coverKey || undefined,
    preferStyle: fm.data.preferStyle || undefined,
    title,
    author,
    tags,
  };

  const utf8Bytes = new TextEncoder().encode(expandedMd);
  const srcBlob = new Blob([utf8Bytes], { type: 'text/markdown' });
  const hasAssets = Object.keys(assets).length > 0;

  // Incremental re-typeset when a previous build exists so spread/bookmarks/highlights stay anchored
  if (existing) {
    const oldMade = await store.getMade(bookId);
    if (oldMade && oldMade.blob) {
      onProgress?.(0.15, title);
      await resetBook(existing, choice, {
        force: true,
        step: (x: number) => onProgress?.(0.15 + 0.8 * x, title),
        override: {
          src: srcBlob,
          srcName: file.name,
          assets: hasAssets ? assets : null,
          obsidian: obsidianPayload,
          fingerprint: sourceHash,
          title,
          author,
          tags,
          coverKey: coverKey || undefined,
          obsidianMeta: {
            primaryFile: file.path,
            sourceHash,
            tags,
            aliases: fm.data.aliases || [],
            coverKey: coverKey || undefined,
            compiled: false,
            relPaths: [file.path],
          },
        },
      });
      if (coverKey) {
        existing.look = { ...existing.look, coverMode: 'image' };
      } else if (existing.look?.coverMode === 'image') {
        existing.look = { ...existing.look, coverMode: 'cloth' };
      }
      await store.putBook(existing);
      onProgress?.(1, title);
      return { meta: existing, reused: false };
    }
  }

  // First-time compilation for this note
  onProgress?.(0.15, title);
  const made = await typeset(
    {
      key: sourceHash,
      file: {
        name: file.name,
        bytes: utf8Bytes.buffer.slice(utf8Bytes.byteOffset, utf8Bytes.byteOffset + utf8Bytes.byteLength),
        assets: hasAssets ? assets : null,
        obsidian: obsidianPayload,
      },
      assets: hasAssets ? assets : null,
      obsidian: obsidianPayload,
      choice,
      cover: !!coverKey,
    },
    (x: number) => onProgress?.(0.15 + 0.78 * x, title),
  );

  const pdfBytes = made.pdf instanceof Uint8Array ? new Uint8Array(made.pdf) : new Uint8Array(made.pdf);
  const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });
  const doc = await openPdf(pdfBytes.slice());
  let pageW = 390;
  let pageH = 600;
  let outline: { title: string; page: number | null; depth: number }[] = [];
  try {
    const vp = (await doc.getPage(Math.min(doc.numPages, (made.front || 0) + 1))).getViewport({ scale: 1 });
    pageW = vp.width;
    pageH = vp.height;
    outline = (await readOutline(doc)).slice(0, 400);
  } finally {
    doc.destroy();
  }

  let coverBlob: Blob | null = null;
  if (made.cover) {
    const own = await coverOf(made);
    if (own) {
      coverBlob = await new Promise<Blob | null>((r) => own.toBlob(r, 'image/jpeg', 0.88));
      own.width = own.height = 1;
    }
  }

  const fp = sourceHash || (await printOf(utf8Bytes.buffer));
  const baseLook = chooseLook(bookId, title, { designed: false });
  const look: NoteBookMeta['look'] = {
    cloth: baseLook.cloth || '#2b3a4a',
    ink: baseLook.ink || '#efebe2',
    accent: baseLook.accent || '#d9ab5f',
    ...baseLook,
    material: settings.defaultBinding || 'cloth',
    coverMode: coverBlob ? 'image' : 'cloth',
  };

  const now = Date.now();
  const mergedTags = [...new Set([...tags, ...(made.about?.tags || [])])];
  const meta: NoteBookMeta = {
    id: bookId,
    title: title || made.about?.title || file.basename,
    author: author || made.about?.author || '',
    pages: made.pages,
    aspect: pageW / pageH,
    pageW,
    pageH,
    size: pdfBlob.size,
    fileName: file.name,
    fingerprint: fp,
    addedAt: existing?.addedAt || now,
    openedAt: now,
    spread: existing?.spread || 0,
    ...(made.rtl ? { rtl: true } : {}),
    bookmarks: existing?.bookmarks ? [...existing.bookmarks] : [],
    ...(existing?.flagNames ? { flagNames: { ...existing.flagNames } } : {}),
    look,
    paper: existing?.paper ?? null,
    outline,
    tags: mergedTags,
    aliases: fm.data.aliases || [],
    text: {
      ...saidOf(made, choice),
      at: {},
    },
    obsidian: {
      primaryFile: file.path,
      sourceHash,
      tags: mergedTags,
      aliases: fm.data.aliases || [],
      coverKey: coverKey || undefined,
      compiled: false,
      relPaths: [file.path],
    },
  };

  // Validate dims sanity (keeps book3d happy on 1-page notes)
  bookDims(meta.pages, meta.aspect);

  await store.addBook(meta, pdfBlob, coverBlob, {
    src: srcBlob,
    srcName: file.name,
    map: made.map,
    ...(hasAssets ? { assets } : {}),
    obsidian: obsidianPayload,
  });

  onProgress?.(1, meta.title);
  return { meta, reused: false };
}
