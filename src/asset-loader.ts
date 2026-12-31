// Plugin runtime for 3-file bundled execution:
// - Inlined plain-text workers (typesetter, PDF.js) via Blob URLs
// - Bundled mathjax-full ESM TeX -> SVG renderer (zero runtime <script> injection)
// - Inlined core visual textures, fonts, and essential Latin/CJK typography packs
// - On-demand pure static data downloads (.webp, .bin, .txt) via requestUrl, cached in plugin cache/
// - Mermaid rendering delegated to Obsidian's built-in loadMermaid()

import { loadMermaid, normalizePath, requestUrl, type App, type PluginManifest } from 'obsidian';
import coreAssetsBase64 from 'virtual:folio-core-assets';
import painterWorkerCode from 'virtual:folio-painter-worker';
import pdfWorkerCode from 'virtual:folio-pdf-worker';
import typesetWorkerCode from 'virtual:folio-typeset-worker';
import { setAssetResolver, setAsyncAssetResolver } from '@folio/env';
import { configurePainter } from '@folio/painter';
import { configurePdfJs } from '@folio/pdfdoc';
import { abandon, configureTypesetter } from '@folio/textbook';
import { MATH_CJK_FONT, MathRenderer } from './math-renderer';
import { resetUiPictures } from './ui-pictures';

interface RasterResult {
  w: number;
  h: number;
  grey?: Uint8Array;
  rgb?: Uint8Array;
  mask?: Uint8Array;
  math?: boolean;
  ptW: number;
  exH?: number;
  valign?: number;
}

const REMOTE_ASSET_BASE = 'https://raw.githubusercontent.com/ldiex/ObsidianFolio/main/folio/';
const ALLOWED_REMOTE_ASSET = /^assets\/(?:paper|type)\/[a-zA-Z0-9._-]+\.(?:webp|bin|txt)$/;

const FONT_DEFS = [
  { family: 'Folio Serif', file: 'fonts/folio-serif.woff2', style: 'normal', weight: '400' },
  { family: 'Folio Serif', file: 'fonts/folio-serif-italic.woff2', style: 'italic', weight: '400' },
  { family: 'Folio Display', file: 'fonts/folio-display.woff2', style: 'normal', weight: '400' },
  { family: 'Folio Display', file: 'fonts/folio-display-italic.woff2', style: 'italic', weight: '400' },
  { family: 'Folio Caps', file: 'fonts/folio-caps.woff2', style: 'normal', weight: '400' },
];

const parseEx = (s: string | null | undefined): number => {
  const m = String(s || '').match(/(-?[\d.]+)ex/i);
  return m ? parseFloat(m[1]) : 0;
};

function cleanRel(rel: string): string {
  return String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function mimeForAsset(rel: string): string {
  if (rel.endsWith('.webp')) return 'image/webp';
  if (rel.endsWith('.woff2')) return 'font/woff2';
  if (rel.endsWith('.txt')) return 'text/plain;charset=utf-8';
  return 'application/octet-stream';
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function svgToImage(
  svgText: string,
  widthPx: number,
  heightPx: number,
  { greyOnly = false, transparent = false } = {},
): Promise<{ w: number; h: number; grey?: Uint8Array; rgb?: Uint8Array; mask?: Uint8Array }> {
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const c = createEl('canvas');
    c.width = Math.max(2, Math.round(widthPx));
    c.height = Math.max(2, Math.round(heightPx));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D unavailable');
    if (transparent) {
      ctx.clearRect(0, 0, c.width, c.height);
    } else {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(im, 0, 0, c.width, c.height);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    if (transparent) {
      const len = c.width * c.height;
      const mask = new Uint8Array(len);
      let grey = true;
      for (let i = 0, o = 0; i < px.length; i += 4, o++) {
        const a = px[i + 3];
        mask[o] = a;
        if (grey && a > 8 && Math.abs(px[i] - px[i + 1]) + Math.abs(px[i + 1] - px[i + 2]) > 16) grey = false;
      }
      if (greyOnly || grey) {
        const out = new Uint8Array(len);
        for (let i = 0, o = 0; i < px.length; i += 4, o++) {
          out[o] = px[i + 3] === 0 ? 26 : Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
        }
        return { w: c.width, h: c.height, grey: out, mask };
      }
      const rgb = new Uint8Array(len * 3);
      for (let i = 0, o = 0; i < px.length; i += 4, o += 3) {
        if (px[i + 3] === 0) {
          rgb[o] = 26;
          rgb[o + 1] = 25;
          rgb[o + 2] = 23;
        } else {
          rgb[o] = px[i];
          rgb[o + 1] = px[i + 1];
          rgb[o + 2] = px[i + 2];
        }
      }
      return { w: c.width, h: c.height, rgb, mask };
    }
    if (greyOnly) {
      const out = new Uint8Array(c.width * c.height);
      for (let i = 0, o = 0; i < px.length; i += 4) {
        out[o++] = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
      }
      return { w: c.width, h: c.height, grey: out };
    }
    let grey = true;
    for (let i = 0; i < px.length; i += 4) {
      if (Math.abs(px[i] - px[i + 1]) + Math.abs(px[i + 1] - px[i + 2]) > 12) {
        grey = false;
        break;
      }
    }
    const n = grey ? 1 : 3;
    const out = new Uint8Array(c.width * c.height * n);
    for (let i = 0, o = 0; i < px.length; i += 4) {
      for (let k = 0; k < n; k++) out[o++] = px[i + k];
    }
    return grey ? { w: c.width, h: c.height, grey: out } : { w: c.width, h: c.height, rgb: out };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export class PluginAssetRuntime {
  private app: App;
  private pluginDir: string;
  private cacheDir: string;
  private blobUrls: string[] = [];
  private assetBlobUrls = new Map<string, string>();
  private byteCache = new Map<string, Uint8Array>();
  private inflight = new Map<string, Promise<Uint8Array | null>>();
  private loadedFonts: FontFace[] = [];
  private pdfWorkerUrl: string | null = null;
  private painterWorkerUrl: string | null = null;
  private typesetWorkerUrl: string | null = null;
  private mathRenderer: MathRenderer | null = null;
  private mmdSeq = 0;

  constructor(app: App, manifest: PluginManifest) {
    this.app = app;
    this.pluginDir = normalizePath(`${app.vault.configDir}/plugins/${manifest.id}`);
    this.cacheDir = normalizePath(`${this.pluginDir}/cache`);
  }

  private async ensureParentDirs(fullPath: string): Promise<void> {
    const adapter = this.app.vault.adapter;
    const parts = normalizePath(fullPath).split('/');
    parts.pop();
    let cur = '';
    for (const seg of parts) {
      if (!seg) continue;
      cur = cur ? `${cur}/${seg}` : seg;
      if (!(await adapter.exists(cur))) {
        await adapter.mkdir(cur);
      }
    }
  }

  private async fetchAssetBytes(rel: string): Promise<Uint8Array | null> {
    const clean = cleanRel(rel);
    const mem = this.byteCache.get(clean);
    if (mem) return mem.slice();

    const inlined = coreAssetsBase64[clean];
    if (inlined) {
      const bytes = base64ToBytes(inlined);
      this.byteCache.set(clean, bytes);
      return bytes.slice();
    }

    const pending = this.inflight.get(clean);
    if (pending !== undefined) {
      const res = await pending;
      return res ? res.slice() : null;
    }

    const job = (async (): Promise<Uint8Array | null> => {
      if (!ALLOWED_REMOTE_ASSET.test(clean)) return null;
      const adapter = this.app.vault.adapter;
      const cachedPath = normalizePath(`${this.cacheDir}/${clean}`);

      // Tier 3: local disk cache
      try {
        if (await adapter.exists(cachedPath)) {
          const buf = await adapter.readBinary(cachedPath);
          if (buf.byteLength > 0) {
            const bytes = new Uint8Array(buf);
            this.byteCache.set(clean, bytes);
            return bytes;
          }
        }
      } catch (err) {
        console.warn(`Folio Book Reader: cache read failed for ${clean}`, err);
      }

      // Tier 4: on-demand static data fetch via requestUrl
      try {
        const res = await requestUrl({ url: REMOTE_ASSET_BASE + clean });
        if (res.status >= 200 && res.status < 300 && res.arrayBuffer.byteLength > 0) {
          const bytes = new Uint8Array(res.arrayBuffer);
          this.byteCache.set(clean, bytes);
          try {
            await this.ensureParentDirs(cachedPath);
            await adapter.writeBinary(cachedPath, toArrayBuffer(bytes));
          } catch (err) {
            console.warn(`Folio Book Reader: cache write failed for ${clean}`, err);
          }
          return bytes;
        }
        console.warn(`Folio Book Reader: asset fetch HTTP ${res.status} for ${clean}`);
      } catch (err) {
        console.warn(`Folio Book Reader: asset fetch failed for ${clean}`, err);
      }
      return null;
    })();

    this.inflight.set(clean, job);
    try {
      const res = await job;
      return res ? res.slice() : null;
    } finally {
      this.inflight.delete(clean);
    }
  }

  private async resolveAssetUrlAsync(rel: string): Promise<string> {
    const clean = cleanRel(rel);
    const existing = this.assetBlobUrls.get(clean);
    if (existing) return existing;

    const bytes = await this.fetchAssetBytes(clean);
    if (!bytes) return '';

    const url = URL.createObjectURL(new Blob([toArrayBuffer(bytes)], { type: mimeForAsset(clean) }));
    this.assetBlobUrls.set(clean, url);
    this.blobUrls.push(url);
    return url;
  }

  async readTypeAsset(name: string): Promise<Uint8Array | null> {
    return this.fetchAssetBytes(`assets/type/${cleanRel(name)}`);
  }

  async init(): Promise<void> {
    // Pre-decode inlined core visuals and UI fonts into blob URLs for instant offline access
    for (const [rel, b64] of Object.entries(coreAssetsBase64)) {
      if (rel.endsWith('.webp') || rel.endsWith('.woff2')) {
        const bytes = base64ToBytes(b64);
        this.byteCache.set(rel, bytes);
        const url = URL.createObjectURL(new Blob([toArrayBuffer(bytes)], { type: mimeForAsset(rel) }));
        this.assetBlobUrls.set(rel, url);
        this.blobUrls.push(url);
      }
    }

    setAssetResolver((rel: string) => this.assetBlobUrls.get(cleanRel(rel)) || '');
    setAsyncAssetResolver((rel: string) => this.resolveAssetUrlAsync(rel));

    // Inlined PDF.js worker via Blob URL (our generated PDFs embed subsetted fonts with ToUnicode)
    this.pdfWorkerUrl = URL.createObjectURL(new Blob([pdfWorkerCode], { type: 'text/javascript' }));
    this.blobUrls.push(this.pdfWorkerUrl);
    configurePdfJs({
      workerSrc: this.pdfWorkerUrl,
    });

    // Inlined self-contained classic IIFE background page painter worker via Blob URL
    this.painterWorkerUrl = URL.createObjectURL(new Blob([painterWorkerCode], { type: 'text/javascript' }));
    this.blobUrls.push(this.painterWorkerUrl);
    configurePainter({
      workerUrl: this.painterWorkerUrl,
      pdfWorkerUrl: this.pdfWorkerUrl,
    });

    // Inlined self-contained classic IIFE typesetter worker via Blob URL
    this.typesetWorkerUrl = URL.createObjectURL(new Blob([typesetWorkerCode], { type: 'text/javascript' }));
    this.blobUrls.push(this.typesetWorkerUrl);

    configureTypesetter({
      createWorker: () => {
        if (!this.typesetWorkerUrl) throw new Error('Typesetter worker is unavailable');
        return new Worker(this.typesetWorkerUrl);
      },
      rpcAssets: true,
      readAsset: (name: string) => this.readTypeAsset(name),
      renderMath: (tex: string, display: boolean) => this.renderMath(tex, display),
      renderMermaid: (code: string) => this.renderMermaid(code),
    });

    await this.loadFonts();
  }

  private async loadFonts(): Promise<void> {
    if (typeof FontFace === 'undefined' || !activeDocument.fonts) return;
    await Promise.all(
      FONT_DEFS.map(async (def) => {
        try {
          const url = this.assetBlobUrls.get(def.file);
          if (!url) return;
          const face = new FontFace(def.family, `url("${url}")`, {
            style: def.style,
            weight: def.weight,
          });
          await face.load();
          activeDocument.fonts.add(face);
          this.loadedFonts.push(face);
        } catch (err) {
          console.warn(`Folio Book Reader: font load failed (${def.family})`, err);
        }
      }),
    );
  }

  private async renderMath(tex: string, display: boolean): Promise<RasterResult | null> {
    if (!this.mathRenderer) {
      this.mathRenderer = new MathRenderer();
    }
    const svg = this.mathRenderer.convertToSvgElement(tex, display);
    if (!svg) return null;
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    svg.setAttribute('color', '#1a1917');
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const vbRatio = vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? vb[2] / vb[3] : 2;
    let wEx = parseEx(svg.getAttribute('width'));
    let hEx = parseEx(svg.getAttribute('height'));
    if (!wEx && !hEx) {
      hEx = display ? 4 : 2.2;
      wEx = hEx * vbRatio;
    } else if (!wEx) {
      wEx = hEx * vbRatio;
    } else if (!hEx) {
      hEx = wEx / vbRatio;
    }
    const vEx = parseEx(svg.style.verticalAlign) || 0;
    const ptW = wEx * (display ? 5.0 : 4.6);
    const ptH = hEx * (display ? 5.0 : 4.6);
    const scale = Math.min(6, 2800 / Math.max(1, ptW), 1600 / Math.max(1, ptH));
    const pxW = Math.max(16, Math.round(ptW * scale));
    const pxH = Math.max(16, Math.round(ptH * scale));
    svg.setAttribute('width', `${pxW}px`);
    svg.setAttribute('height', `${pxH}px`);
    for (const t of Array.from(svg.querySelectorAll('text'))) {
      if (!t.getAttribute('font-family')) t.setAttribute('font-family', MATH_CJK_FONT);
    }
    const xml = new XMLSerializer().serializeToString(svg).replace(/currentColor/g, '#1a1917');
    const pic = await svgToImage(xml, pxW, pxH, { transparent: true });
    return { ...pic, math: true, ptW, exH: hEx, valign: vEx };
  }

  private async renderMermaid(code: string): Promise<RasterResult | null> {
    const mmd = (await loadMermaid()) as {
      render: (id: string, definition: string) => Promise<string | { svg?: string }>;
    };
    const trimmed = code.trimStart();
    const src = trimmed.startsWith('%%{init:')
      ? code
      : `%%{init: {'theme': 'neutral', 'htmlLabels': false, 'flowchart': {'htmlLabels': false}}}%%\n${code}`;
    const rendered = await mmd.render('folio-mmd-' + ++this.mmdSeq, src);
    const svg = typeof rendered === 'string' ? rendered : rendered?.svg;
    if (!svg) return null;
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const el = doc.querySelector('svg');
    if (!el) return null;
    let vw = 600;
    let vh = 320;
    const vb = (el.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      vw = vb[2];
      vh = vb[3];
    } else {
      vw = parseFloat(el.getAttribute('width') || '') || vw;
      vh = parseFloat(el.getAttribute('height') || '') || vh;
    }
    if (!el.getAttribute('xmlns')) el.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const maxW = 1400;
    const k = Math.min(2.2, maxW / Math.max(vw, vh));
    const xml = new XMLSerializer().serializeToString(el);
    const pic = await svgToImage(xml, vw * k, vh * k);
    return { ...pic, ptW: Math.min(320, vw * 0.62) };
  }

  async clearAssetCache(): Promise<void> {
    for (const key of [...this.byteCache.keys()]) {
      if (!(key in coreAssetsBase64)) {
        this.byteCache.delete(key);
        const url = this.assetBlobUrls.get(key);
        if (url) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            /* ignore */
          }
          this.assetBlobUrls.delete(key);
        }
      }
    }
    const adapter = this.app.vault.adapter;
    try {
      if (await adapter.exists(this.cacheDir)) {
        await adapter.rmdir(this.cacheDir, true);
      }
    } catch (err) {
      console.warn('Folio Book Reader: failed to clear asset cache', err);
    }
  }

  dispose(): void {
    abandon();
    resetUiPictures();
    configurePainter({ workerUrl: null, pdfWorkerUrl: null });
    configureTypesetter(null);
    setAssetResolver(null);
    setAsyncAssetResolver(null);
    this.mathRenderer?.dispose();
    this.mathRenderer = null;
    for (const url of this.blobUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }
    this.blobUrls = [];
    this.assetBlobUrls.clear();
    this.byteCache.clear();
    this.inflight.clear();
    this.pdfWorkerUrl = null;
    this.painterWorkerUrl = null;
    this.typesetWorkerUrl = null;
    if (typeof activeDocument !== 'undefined' && activeDocument.fonts) {
      for (const face of this.loadedFonts) {
        try {
          activeDocument.fonts.delete(face);
        } catch {
          /* ignore */
        }
      }
    }
    this.loadedFonts = [];
  }
}
