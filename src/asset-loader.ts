// Plugin runtime for asset URL resolution, Blob Workers, font registration,
// and isolated hidden-iframe MathJax & Mermaid SVG rasterization.

import { normalizePath, type App, type PluginManifest } from 'obsidian';
import { setAssetResolver } from '../folio/js/env.js';
import { configurePdfJs } from '../folio/js/pdfdoc.js';
import { abandon, configureTypesetter } from '../folio/js/textbook.js';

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

const MATH_CJK_FONT =
  '"Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "SimSun", "STSong", "PingFang SC", "Microsoft YaHei", serif';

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
    const c = document.createElement('canvas');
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
  private manifest: PluginManifest;
  private pluginDir: string;
  private blobUrls: string[] = [];
  private typeCache = new Map<string, Uint8Array>();
  private loadedFonts: FontFace[] = [];
  private pdfWorkerUrl: string | null = null;
  private typesetWorkerUrl: string | null = null;
  private iframe: HTMLIFrameElement | null = null;
  private iframeReady: Promise<Window> | null = null;
  private mathReady: Promise<any> | null = null;
  private mermaidReady: Promise<any> | null = null;
  private mmdSeq = 0;

  constructor(app: App, manifest: PluginManifest) {
    this.app = app;
    this.manifest = manifest;
    this.pluginDir = normalizePath(`${app.vault.configDir}/plugins/${manifest.id}`);
  }

  resourceUrl(rel: string): string {
    const clean = String(rel || '').replace(/^\/+/, '');
    const full = normalizePath(`${this.pluginDir}/${clean}`);
    return this.app.vault.adapter.getResourcePath(full);
  }

  async readBinary(rel: string): Promise<ArrayBuffer> {
    const clean = String(rel || '').replace(/^\/+/, '');
    const full = normalizePath(`${this.pluginDir}/${clean}`);
    return this.app.vault.adapter.readBinary(full);
  }

  async readTypeAsset(name: string): Promise<Uint8Array | null> {
    const hit = this.typeCache.get(name);
    if (hit) return hit.slice();
    try {
      const buf = await this.readBinary(`assets/type/${name}`);
      const bytes = new Uint8Array(buf);
      this.typeCache.set(name, bytes);
      return bytes.slice();
    } catch {
      return null;
    }
  }

  async init(): Promise<void> {
    setAssetResolver((rel: string) => this.resourceUrl(rel));

    // pdf.js worker via Blob URL so cross-scheme app:// restrictions never block module workers
    try {
      const pdfWorkerBuf = await this.readBinary('pdf.worker.min.mjs');
      this.pdfWorkerUrl = URL.createObjectURL(new Blob([pdfWorkerBuf], { type: 'text/javascript' }));
      this.blobUrls.push(this.pdfWorkerUrl);
    } catch (err) {
      console.warn('ObsidianFolio: failed to load pdf.worker.min.mjs', err);
    }

    const dirUrl = (rel: string) => this.resourceUrl(rel).split('?')[0].replace(/\/?$/, '/');
    configurePdfJs({
      workerSrc: this.pdfWorkerUrl || this.resourceUrl('pdf.worker.min.mjs'),
      cMapUrl: dirUrl('vendor/pdfjs/cmaps/'),
      standardFontDataUrl: dirUrl('vendor/pdfjs/standard_fonts/'),
    });

    // Self-contained classic IIFE typesetter worker via Blob URL
    try {
      const workerBuf = await this.readBinary('typeset.worker.js');
      this.typesetWorkerUrl = URL.createObjectURL(new Blob([workerBuf], { type: 'text/javascript' }));
      this.blobUrls.push(this.typesetWorkerUrl);
    } catch (err) {
      console.warn('ObsidianFolio: failed to load typeset.worker.js', err);
    }

    configureTypesetter({
      createWorker: () => {
        if (!this.typesetWorkerUrl) throw new Error('typeset.worker.js is unavailable');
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
    if (typeof FontFace === 'undefined' || !document.fonts) return;
    await Promise.all(
      FONT_DEFS.map(async (def) => {
        try {
          const url = this.resourceUrl(def.file);
          const face = new FontFace(def.family, `url("${url}")`, {
            style: def.style,
            weight: def.weight,
          });
          await face.load();
          document.fonts.add(face);
          this.loadedFonts.push(face);
        } catch (err) {
          console.warn(`ObsidianFolio: font load failed (${def.family})`, err);
        }
      }),
    );
  }

  private ensureSandboxIframe(): Promise<Window> {
    if (this.iframeReady) return this.iframeReady;
    this.iframeReady = new Promise<Window>((resolve, reject) => {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.tabIndex = -1;
      iframe.style.cssText =
        'position:fixed;left:-10000px;top:-10000px;width:1200px;height:800px;border:0;opacity:0;pointer-events:none;z-index:-1;';
      iframe.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;font-size:16px;font-family:${MATH_CJK_FONT};}</style></head><body></body></html>`;
      iframe.onload = () => {
        if (iframe.contentWindow) resolve(iframe.contentWindow);
        else reject(new Error('Sandbox iframe window unavailable'));
      };
      iframe.onerror = () => reject(new Error('Failed to create MathJax/Mermaid sandbox iframe'));
      this.iframe = iframe;
      document.body.appendChild(iframe);
    });
    this.iframeReady.catch(() => {
      this.iframeReady = null;
    });
    return this.iframeReady;
  }

  private async injectScriptIntoIframe(win: Window, rel: string): Promise<void> {
    const buf = await this.readBinary(rel);
    const url = URL.createObjectURL(new Blob([buf], { type: 'text/javascript' }));
    this.blobUrls.push(url);
    await new Promise<void>((resolve, reject) => {
      const script = win.document.createElement('script');
      script.src = url;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Failed to execute ${rel} in sandbox`));
      win.document.head.appendChild(script);
    });
  }

  private loadMathJax(): Promise<any> {
    if (this.mathReady) return this.mathReady;
    this.mathReady = (async () => {
      const win = await this.ensureSandboxIframe();
      const w = win as any;
      if (!w.MathJax || !w.MathJax.tex2svgPromise) {
        w.MathJax = {
          tex: {
            inlineMath: [['$', '$'], ['\\(', '\\)']],
            displayMath: [['$$', '$$'], ['\\[', '\\]']],
            processEscapes: true,
          },
          svg: { fontCache: 'none', unknownFamily: MATH_CJK_FONT },
          startup: { typeset: false },
        };
        await this.injectScriptIntoIframe(win, 'vendor/mathjax/tex-svg-full.js');
        if (w.MathJax?.startup?.promise) await w.MathJax.startup.promise;
      }
      return w.MathJax;
    })();
    this.mathReady.catch(() => {
      this.mathReady = null;
    });
    return this.mathReady;
  }

  private async renderMath(tex: string, display: boolean): Promise<RasterResult | null> {
    const mj = await this.loadMathJax();
    const renderNode = async () => {
      const opts = { display: !!display, em: 16, ex: 8, containerWidth: 1200 };
      return mj.tex2svgPromise ? await mj.tex2svgPromise(tex, opts) : mj.tex2svg(tex, opts);
    };
    let node = await renderNode();
    let errEl = node?.querySelector('[data-mjx-error]');
    if (errEl && /multiply defined/i.test(errEl.getAttribute('data-mjx-error') || '') && mj.texReset) {
      mj.texReset();
      node = await renderNode();
      errEl = node?.querySelector('[data-mjx-error]');
    }
    if (!node || errEl) return null;
    const orig = node.querySelector('svg');
    if (!orig) return null;
    const svg = orig.cloneNode(true) as SVGElement;
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    svg.style.color = '#1a1917';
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
    const win = await this.ensureSandboxIframe();
    const xml = new (win as any).XMLSerializer().serializeToString(svg).replace(/currentColor/g, '#1a1917');
    const pic = await svgToImage(xml, pxW, pxH, { transparent: true });
    return { ...pic, math: true, ptW, exH: hEx, valign: vEx };
  }

  private loadMermaid(): Promise<any> {
    if (this.mermaidReady) return this.mermaidReady;
    this.mermaidReady = (async () => {
      const win = await this.ensureSandboxIframe();
      const w = win as any;
      if (!w.mermaid) {
        await this.injectScriptIntoIframe(win, 'vendor/mermaid/mermaid.min.js');
      }
      w.mermaid.initialize({
        startOnLoad: false,
        theme: 'neutral',
        securityLevel: 'loose',
        htmlLabels: false,
        flowchart: { htmlLabels: false },
      });
      return w.mermaid;
    })();
    this.mermaidReady.catch(() => {
      this.mermaidReady = null;
    });
    return this.mermaidReady;
  }

  private async renderMermaid(code: string): Promise<RasterResult | null> {
    const mmd = await this.loadMermaid();
    const { svg } = await mmd.render('of-mmd-' + ++this.mmdSeq, code);
    const win = await this.ensureSandboxIframe();
    const doc = new (win as any).DOMParser().parseFromString(svg, 'image/svg+xml');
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
    const xml = new (win as any).XMLSerializer().serializeToString(el);
    const pic = await svgToImage(xml, vw * k, vh * k);
    return { ...pic, ptW: Math.min(320, vw * 0.62) };
  }

  dispose(): void {
    abandon();
    configureTypesetter(null);
    setAssetResolver(null);
    if (this.iframe) {
      this.iframe.remove();
      this.iframe = null;
    }
    this.iframeReady = null;
    this.mathReady = null;
    this.mermaidReady = null;
    for (const url of this.blobUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }
    this.blobUrls = [];
    this.pdfWorkerUrl = null;
    this.typesetWorkerUrl = null;
    this.typeCache.clear();
    if (typeof document !== 'undefined' && document.fonts) {
      for (const face of this.loadedFonts) {
        try {
          document.fonts.delete(face);
        } catch {}
      }
    }
    this.loadedFonts = [];
  }
}
