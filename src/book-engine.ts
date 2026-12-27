// Single-note 3D physical book engine for Obsidian.
// Hosts ObsidianFolio's Reader, Lighting, LampShow, PaperMaps, Loupe, and Palette
// inside a scoped DOM container with ResizeObserver, canvas-local pointer normalization,
// Obsidian wikilink routing, debounced live reload, and complete WebGL disposal.

import { TFile, type App } from 'obsidian';
import * as THREE from 'three';
import { clamp } from '../folio/js/anim.js';
import { loadBindings, resetBindings, setDefaultBinding } from '../folio/js/binding.js';
import { ageBookMaterials, bookDims, makeBookMaterials, restyleBookMaterials } from '../folio/js/book3d.js';
import { edgesPicture } from '../folio/js/bookmats.js';
import { setLinkHandler, setPaletteHost } from '../folio/js/env.js';
import { LampShow } from '../folio/js/lampshow.js';
import { fromOf } from '../folio/js/leaves.js';
import { Lighting } from '../folio/js/lighting.js';
import { Loupe } from '../folio/js/loupe.js';
import { Palette, WALLS } from '../folio/js/palette.js';
import { fromType, reliefOf, resolvePaper } from '../folio/js/paper.js';
import { PaperMaps } from '../folio/js/papermaps.js';
import { Reader } from '../folio/js/reader.js';
const SHELF_Z = -36;
import { coverArt, spineArt } from '../folio/js/stamping.js';
import { coverPicture, luminance, printedTexture } from '../folio/js/textures.js';
import { matchOutlinePage, parseWikiUrl } from '../folio/js/type/obsidian.js';
import { resetScuffs, seedOf } from '../folio/js/years.js';
import { BookUI } from './book-ui';
import { compileNoteToBook } from './note-compiler';
import * as store from './plugin-store';
import type { BindingKind, FolioPluginSettings, LinkHistoryItem, NoteBookMeta, OpenNoteOptions, PaperSettings, WallTheme } from './types';

const DEG = Math.PI / 180;
const FOV = 18;
const READING_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  ' ',
  'PageUp',
  'PageDown',
  '+',
  '=',
  '-',
  '0',
  'Control',
  'Shift',
  'Alt',
  'AltGraph',
  'Meta',
  'CapsLock',
]);

function disposeEntryAssets(entry: any): void {
  if (!entry) return;
  if (entry.mats) {
    for (const k of ['cover', 'back', 'cloth', 'endpaper', 'spine', 'headband', 'edge']) {
      entry.mats[k]?.dispose?.();
    }
    entry.mats = null;
  }
  if (entry.tex?.spine) {
    entry.tex.spine.dispose?.();
    entry.tex = null;
  }
  if (entry.coverTex) {
    entry.coverTex.dispose?.();
    entry.coverTex = null;
  }
  entry.coverState = 'none';
}

export class BookEngine {
  obsidianApp: App;
  hostEl: HTMLElement;
  canvas: HTMLCanvasElement;
  settings: FolioPluginSettings;
  onTitleChange?: (title: string) => void;
  onOpenMarkdown?: (file: TFile) => void;
  onSettingsChanged?: (patch: Partial<FolioPluginSettings>) => void;

  // Engine properties expected by ObsidianFolio Reader & subsystems
  renderer!: any;
  scene!: any;
  camera!: any;
  cameraBase: any = new THREE.Vector3(0, 0, 54);
  palette!: any;
  stage: any;
  lamps!: any;
  lighting!: any;
  magnifier!: any;
  shared!: { paper: any; edges: any };
  shelf: any;
  reader!: any;
  ui!: BookUI;
  maxAniso = 4;
  w = 800;
  h = 600;
  isTouch = false;
  penSeen = false;
  ctrlDown = false;
  clock = 0;
  stepping = false;
  dirty = 3;
  lightRate = 30;
  strain = 0;
  lastT = 0;
  lastRenderT = 0;
  lightOnly = false;
  lightUiT = 0;
  theme: WallTheme = 'light';
  libraryPaper: PaperSettings = { type: 'wove' };
  livingWear = false;
  strongThrough = false;
  handledCache = new WeakMap<any, { src: string; bits: Uint8Array }>();
  peek: any = null;

  // Note state
  currentFile: TFile | null = null;
  currentMeta: NoteBookMeta | null = null;
  linkHistory: LinkHistoryItem[] = [];
  private activeEntry: any = null;
  private lens: { id: number; dx: number; dy: number } | null = null;
  private rafId = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private modifyTimer: ReturnType<typeof setTimeout> | null = null;
  private turnSaveT: ReturnType<typeof setTimeout> | null = null;
  private turnSave: (() => void) | null = null;
  private openSeq = 0;
  private compiling = false;
  private compilingPath: string | null = null;
  private _underColor = new THREE.Color();
  private boundHandlers: Array<() => void> = [];

  constructor(opts: {
    obsidianApp: App;
    hostEl: HTMLElement;
    settings: FolioPluginSettings;
    onTitleChange?: (title: string) => void;
    onOpenMarkdown?: (file: TFile) => void;
    onSettingsChanged?: (patch: Partial<FolioPluginSettings>) => void;
  }) {
    this.obsidianApp = opts.obsidianApp;
    this.hostEl = opts.hostEl;
    this.settings = opts.settings;
    this.onTitleChange = opts.onTitleChange;
    this.onOpenMarkdown = opts.onOpenMarkdown;
    this.onSettingsChanged = opts.onSettingsChanged;

    this.theme = WALLS.some((w) => w.key === opts.settings.defaultWall) ? opts.settings.defaultWall : 'light';
    this.libraryPaper = opts.settings.defaultPaper?.type ? { ...opts.settings.defaultPaper } : { type: 'wove' };
    this.livingWear = !!opts.settings.livingWear;
    this.strongThrough = !!opts.settings.strongThrough;
    this.isTouch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

    this.hostEl.classList.add('folio-book-root');
    this.hostEl.dataset.theme = this.theme;
    this.hostEl.dataset.mode = 'reading';
    this.hostEl.tabIndex = -1;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'folio-stage';
    this.canvas.setAttribute('aria-label', 'Physical book reader');
    this.hostEl.appendChild(this.canvas);

    this.initRenderer();
    this.initScene();
    this.ui = new BookUI(this);
    this.initShelfStub();
    this.reader = new Reader(this);
    this.lighting = new Lighting(this);
    this.magnifier = new Loupe();
    this.lighting.restore();
    this.ui.syncLight(this.lighting);

    setPaletteHost(this.hostEl);
    this.palette.set(this.theme, null, true);
    this.ui.setTheme(this.theme);

    setLinkHandler({
      describeLink: (url: string, reader: any) => this.describeLink(url, reader),
      openLink: (url: string, reader: any) => this.openLink(url, reader),
    });

    this.resize();
    this.bindInput();
    this.lastT = performance.now() / 1000;
    this.rafId = requestAnimationFrame(this.loop);
  }

  get width(): number {
    return this.w || 800;
  }

  get height(): number {
    return this.h || 600;
  }

  private initRenderer(): void {
    const r: any = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = r;
    this.maxAniso = Math.min(8, r.capabilities.getMaxAnisotropy());

    const onLost = (e: Event) => e.preventDefault();
    const onRestored = () => this.repaint();
    this.canvas.addEventListener('webglcontextlost', onLost);
    this.canvas.addEventListener('webglcontextrestored', onRestored);
    this.boundHandlers.push(() => {
      this.canvas.removeEventListener('webglcontextlost', onLost);
      this.canvas.removeEventListener('webglcontextrestored', onRestored);
    });
  }

  private initScene(): void {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1200);
    this.cameraBase.set(0, 0, 54);
    this.palette = new Palette();

    this.stage = {
      stale: false,
      strength: 0,
      uniforms: { under: { value: new THREE.Vector3(1, 1, 1) } },
      render() {},
    };

    this.lamps = new LampShow(this);
    this.scene.add(this.lamps.group);

    const redraw = () => this.invalidate();
    const paper = new PaperMaps(this.renderer, { aniso: this.maxAniso, changed: redraw, relief: reliefOf });
    loadBindings(this.renderer, redraw);
    this.shared = { paper, edges: edgesPicture(this.maxAniso, redraw) };
  }

  private initShelfStub(): void {
    const engine = this;
    this.shelf = {
      group: { visible: false },
      entries: [] as any[],
      selected: 0,
      hiddenEntry: null as any,
      openGap: 0,
      openGapWidth: 0,
      buildModel(e: any) {
        if (e.model && e.mats) return;
        const pr = engine.paperFor(e.meta);
        e.tex = { spine: spineArt(e.meta, e.look, e.d.arc, e.d.Hc, e.d.T + 0.35, engine.maxAniso) };
        e.mats = makeBookMaterials(e.look, e.tex, engine.shared, e.d, pr);
        e.model = { hurt: { wear: pr.wear, seed: seedOf(e.meta) } };
        ageBookMaterials(e.mats, pr, seedOf(e.meta), e.d);
      },
      ensureCover(e: any) {
        if (e.coverState !== 'none') return;
        this.buildModel(e);
        e.coverState = 'loading';
        const finish = (tex: any) => {
          if (e.coverState !== 'loading' || !e.mats) {
            tex?.dispose?.();
            return;
          }
          e.coverTex = tex;
          if (e.mats.cover?.uniforms?.art) {
            e.mats.cover.uniforms.art.value = tex;
            const img = tex.image;
            if (img?.width && img?.height && e.mats.cover.uniforms.artPx) {
              e.mats.cover.uniforms.artPx.value.set(1 / img.width, 1 / img.height);
            }
          }
          e.mats.cover.color.set(0xffffff);
          e.coverState = 'ready';
          engine.invalidate();
        };
        const typesetCover = () => finish(coverArt(e.meta, e.look, e.d.Wc, e.d.Hc, engine.maxAniso));
        if (e.look?.coverMode === 'image') {
          store
            .getCover(e.meta.id)
            .then((blob) => (blob ? createImageBitmap(blob) : null))
            .then((img) => {
              if (img) {
                finish(printedTexture(coverPicture(img, e.d.Wc / e.d.Hc), engine.maxAniso));
                img.close && img.close();
              } else {
                typesetCover();
              }
            })
            .catch(typesetCover);
        } else {
          typesetCover();
        }
      },
      syncPaper(e: any, r?: any) {
        if (!e?.mats) return;
        const pr = r || engine.paperFor(e.meta);
        if (e.model) e.model.hurt = { wear: pr.wear, seed: seedOf(e.meta) };
        ageBookMaterials(e.mats, pr, seedOf(e.meta), e.d);
      },
      syncMarkers() {},
      lampFrame() {
        if (engine.reader?.isOpen && engine.reader?.d) return engine.reader.lampFrame();
        return {
          M: new THREE.Matrix4(),
          s: 1,
          stand: new THREE.Vector3(0, 0, 1),
          center: new THREE.Vector3(),
          foot: (_l: any, side: number) => new THREE.Vector3(side * 12, 12, 0),
          aim: (_l: any, _s: number, v: any) => v.set(0, 0, -1),
        };
      },
    };
  }

  private createEntry(meta: NoteBookMeta): any {
    const pr = this.paperFor(meta);
    const d = bookDims(meta.pages, meta.aspect, pr.calRel, fromOf(meta));
    const slot = new THREE.Group();
    return {
      meta,
      d,
      look: meta.look,
      tex: null,
      mats: null,
      model: null,
      slot,
      yaw: 0,
      yawV: { v: 0 },
      coverState: 'none',
      coverTex: null,
      paperEdge: pr.edge,
    };
  }

  resize(): void {
    if (this.destroyed) return;
    const w = Math.max(120, Math.round(this.hostEl.clientWidth || 800));
    const h = Math.max(120, Math.round(this.hostEl.clientHeight || 600));
    if (w === this.w && h === this.h && this.renderer.domElement.width > 0) {
      this.ui?.placePop();
      return;
    }
    this.w = w;
    this.h = h;
    this.lightRate = 30;
    this.strain = 0;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;

    const tanH = Math.tan((FOV * DEG) / 2);
    const bookH = 24.3 * 0.8;
    const aspect = w / h;
    const dH = bookH / (0.64 * 2 * tanH);
    const minW = aspect < 0.8 ? 27 : 34;
    const dW = minW / (2 * tanH * aspect);
    const dist = Math.max(dH, dW);
    const centerPx = h * 0.515;
    const yOff = ((centerPx - h / 2) / h) * 2 * tanH * dist;
    this.cameraBase.set(0, yOff, SHELF_Z + dist);
    this.camera.position.copy(this.cameraBase);
    this.camera.updateProjectionMatrix();

    this.magnifier?.setSize(w, h, this.renderer.getPixelRatio(), this.renderer.capabilities.maxTextureSize);
    if (this.reader?.isOpen) this.reader.resize();
    this.ui?.placePop();
    this.invalidate();
  }

  worldPerPx(z: number): number {
    const dist = this.cameraBase.z - z;
    return (2 * Math.tan((FOV * DEG) / 2) * dist) / this.height;
  }

  invalidate(): void {
    this.dirty = Math.max(this.dirty, 2);
  }

  repaint(): void {
    loadBindings(this.renderer, () => this.invalidate());
    this.shared.paper.restore();
    this.lighting.beams.restore();
    this.reader.repaint();
    this.invalidate();
  }

  // ------------------------------------------------------------------ paper, wear, theme
  paperFor(meta: NoteBookMeta): any {
    return resolvePaper(meta.paper || (meta.text && meta.text.sheet) || this.libraryPaper, {
      scanTone: meta.pageTone || null,
      lived: this.livingWear ? this.livedWear(meta) : 0,
      type: fromType(meta),
      strong: this.strongThrough,
    });
  }

  livedWear(meta: NoteBookMeta): number {
    return 1 - Math.exp(-(meta.turns || 0) / 1800);
  }

  handled(meta: NoteBookMeta, k: number): boolean {
    const bits = this.handledBits(meta);
    return k >= 0 && (bits[k >> 3] & (1 << (k & 7))) !== 0;
  }

  private handledBits(meta: NoteBookMeta): Uint8Array {
    let c = this.handledCache.get(meta);
    if (!c || c.src !== meta.handled) {
      const n = Math.ceil(Math.ceil((meta.pages || 1) / 2) / 8);
      const bits = new Uint8Array(n);
      try {
        if (meta.handled) {
          const raw = atob(meta.handled);
          for (let i = 0; i < Math.min(n, raw.length); i++) bits[i] = raw.charCodeAt(i);
        }
      } catch {}
      c = { src: meta.handled || '', bits };
      this.handledCache.set(meta, c);
    }
    return c.bits;
  }

  noteTurn(meta: NoteBookMeta, k: number): void {
    const bits = this.handledBits(meta);
    if (k >> 3 < bits.length) bits[k >> 3] |= 1 << (k & 7);
    meta.handled = btoa(String.fromCharCode(...bits));
    const cache = this.handledCache.get(meta);
    if (cache) cache.src = meta.handled;
    meta.turns = (meta.turns || 0) + 1;
    if (this.turnSaveT) clearTimeout(this.turnSaveT);
    this.turnSave = () => {
      this.turnSave = null;
      store.putBook(meta).catch(() => {});
    };
    this.turnSaveT = setTimeout(() => this.turnSave && this.turnSave(), 2000);
  }

  setWall(theme: WallTheme): void {
    if (!WALLS.some((w) => w.key === theme)) return;
    this.theme = theme;
    this.ui.setTheme(theme);
    this.palette.set(theme, this.currentMeta?.look || null);
    this.onSettingsChanged?.({ defaultWall: theme });
    this.invalidate();
  }

  setPaper(patch: Partial<PaperSettings> | null, isDefault = false): void {
    const meta = this.currentMeta;
    if (!meta) return;
    if (patch === null) {
      meta.paper = null;
    } else {
      const base = meta.paper || (meta.text && meta.text.sheet) || this.libraryPaper;
      meta.paper = { ...base, ...patch, type: patch.type || base.type || this.libraryPaper.type || 'wove' };
    }
    if (isDefault && meta.paper) {
      this.libraryPaper = { ...meta.paper };
      this.onSettingsChanged?.({ defaultPaper: { ...this.libraryPaper } });
    }
    store.putBook(meta).catch(() => {});
    if (this.reader.isOpen) this.reader.applyPaper(false);
    this.invalidate();
  }

  setLibraryPaper(patch: Partial<PaperSettings>): void {
    this.libraryPaper = { ...this.libraryPaper, ...patch };
    this.onSettingsChanged?.({ defaultPaper: { ...this.libraryPaper } });
    if (this.currentMeta && !this.currentMeta.paper) {
      if (this.reader.isOpen) this.reader.applyPaper(false);
    }
    this.invalidate();
  }

  setBindingMaterial(kind: BindingKind): void {
    setDefaultBinding(kind);
    this.onSettingsChanged?.({ defaultBinding: kind });
    const meta = this.currentMeta;
    if (!meta) return;
    meta.look = { ...meta.look, material: kind };
    if (this.activeEntry) {
      this.activeEntry.look = meta.look;
      if (this.activeEntry.mats) restyleBookMaterials(this.activeEntry.mats, meta.look);
    }
    store.putBook(meta).catch(() => {});
    this.invalidate();
  }

  setCoverColor(hex: string): void {
    const meta = this.currentMeta;
    if (!meta) return;
    const dark = luminance(hex) < 0.3;
    meta.look = {
      ...meta.look,
      cloth: hex,
      ink: dark ? '#efebe2' : '#1f1d1a',
      accent: dark ? '#d9ab5f' : '#1d1b19',
      coverMode: 'cloth',
    };
    if (this.activeEntry) {
      this.activeEntry.look = meta.look;
      if (this.activeEntry.mats) restyleBookMaterials(this.activeEntry.mats, meta.look, true);
      if (this.activeEntry.coverTex) {
        this.activeEntry.coverTex.dispose();
        this.activeEntry.coverTex = null;
      }
      this.activeEntry.coverState = 'none';
      this.shelf.ensureCover(this.activeEntry);
    }
    store.putBook(meta).catch(() => {});
    if (this.theme === 'color') this.palette.set('color', meta.look);
    if (this.reader.isOpen) this.reader.applyPaper(false);
    this.invalidate();
  }

  applySettings(settings: FolioPluginSettings): void {
    this.settings = settings;
    this.strongThrough = !!settings.strongThrough;
    this.livingWear = !!settings.livingWear;
    if (settings.defaultPaper?.type) {
      this.libraryPaper = { ...settings.defaultPaper };
    }
    if (settings.defaultWall && settings.defaultWall !== this.theme) {
      this.theme = settings.defaultWall;
      this.ui.setTheme(this.theme);
      this.palette.set(this.theme, this.currentMeta?.look || null);
    }
    if (this.reader.isOpen) this.reader.applyPaper(false);
    this.invalidate();
  }

  clearPeek(): void {
    this.peek = null;
  }

  toggleMagnifier(): void {
    if (!this.reader.isOpen) return;
    this.magnifier.enabled = !this.magnifier.enabled;
    if (this.magnifier.enabled) {
      this.magnifier.point(this.width / 2, this.height / 2, true);
      this.canvas.style.cursor = 'none';
    } else {
      this.canvas.style.cursor = this.reader.tool ? 'crosshair' : 'default';
    }
    this.reader.onZoomSettled();
    this.ui.syncMagnifier(this.magnifier.enabled);
    this.invalidate();
  }

  // ------------------------------------------------------------------ open / retypeset / reload
  async openNote(file: TFile, opts: OpenNoteOptions = {}): Promise<void> {
    if (this.destroyed) return;
    if (
      this.compiling &&
      this.compilingPath === file.path &&
      !opts.forceRetypeset &&
      !opts.atPage &&
      !opts.heading
    ) {
      return;
    }
    const seq = ++this.openSeq;
    const isSameFile = this.currentFile?.path === file.path;

    // Show loading progress overlay
    this.compiling = true;
    this.compilingPath = file.path;
    this.ui.showLoading(file.basename, 0.05);

    try {
      const { meta } = await compileNoteToBook(this.obsidianApp, file, {
        settings: this.settings,
        forceRetypeset: opts.forceRetypeset,
        onProgress: (f, label) => {
          if (seq === this.openSeq) this.ui.showLoading(label || file.basename, f);
        },
      });
      if (this.destroyed || seq !== this.openSeq) return;

      // Resolve optional target page from heading or explicit page
      let atPage: number | null = opts.atPage ?? null;
      if (!atPage && opts.heading) {
        atPage = matchOutlinePage(meta.outline, opts.heading);
      }

      this.currentFile = file;
      this.currentMeta = meta;
      this.onTitleChange?.(meta.title || file.basename);
      this.ui.setBookTitle(meta.title || file.basename);
      this.ui.setBackLinkCount(this.linkHistory.length);

      // Save & close previous open book immediately
      if (this.reader.isOpen) {
        if (this.magnifier.enabled) this.toggleMagnifier();
        this.reader.close(true);
      }
      if (this.activeEntry && (!isSameFile || this.activeEntry.meta?.id !== meta.id)) {
        disposeEntryAssets(this.activeEntry);
        this.activeEntry = null;
      }

      const entry = this.createEntry(meta);
      this.activeEntry = entry;
      this.shelf.entries = [entry];
      this.shelf.selected = 0;

      if (this.theme === 'color') this.palette.set('color', meta.look);
      await this.reader.open(entry, { at: atPage, immediate: true });
      this.ui.syncBackButton(this.linkHistory.length);
      this.ui.syncStyleButton();
      this.invalidate();
    } catch (err: any) {
      console.error('ObsidianFolio: failed to open note', err);
      this.ui.toast(`Failed to open note: ${err?.message || String(err)}`, 5000);
    } finally {
      if (seq === this.openSeq) {
        this.compiling = false;
        this.compilingPath = null;
        this.ui.hideLoading();
      }
    }
  }

  async retypesetChoice(choice: Record<string, any>, onStep?: (f: number) => void): Promise<void> {
    if (!this.currentFile || !this.currentMeta || this.compiling) return;
    const file = this.currentFile;
    const reader = this.reader;
    const wasReading = reader.isOpen && reader.phase === 'reading';
    this.compiling = true;
    try {
      if (wasReading) reader.hold();
      const { meta } = await compileNoteToBook(this.obsidianApp, file, {
        choice,
        settings: this.settings,
        forceRetypeset: true,
        onProgress: (f) => onStep?.(f),
      });
      this.currentMeta = meta;
      const oldEntry = this.activeEntry;
      const nextEntry = this.createEntry(meta);
      this.activeEntry = nextEntry;
      this.shelf.entries = [nextEntry];
      this.shelf.selected = 0;
      if (wasReading) {
        await reader.reopen();
      } else {
        await reader.open(nextEntry, { immediate: true });
      }
      if (oldEntry && oldEntry !== nextEntry) disposeEntryAssets(oldEntry);
      this.ui.setBookTitle(meta.title || file.basename);
      this.invalidate();
    } catch (err: any) {
      console.error('ObsidianFolio: retypeset failed', err);
      this.ui.toast(`Could not re-typeset: ${err?.message || String(err)}`, 4500);
      if (wasReading && reader.held) {
        reader.held.remove();
        reader.held = null;
      }
    } finally {
      this.compiling = false;
    }
  }

  onFileModified(file: TFile): void {
    if (this.destroyed || !this.settings.autoReloadOnModify) return;
    if (!this.currentFile || this.currentFile.path !== file.path) return;
    if (this.modifyTimer) clearTimeout(this.modifyTimer);
    const delay = clamp(this.settings.modifyDebounceMs || 1200, 400, 6000);
    this.modifyTimer = setTimeout(() => {
      this.modifyTimer = null;
      if (this.destroyed || !this.currentFile || this.currentFile.path !== file.path || this.compiling) return;
      void this.reloadCurrentInPlace(file);
    }, delay);
  }

  onFileRenamed(file: TFile, oldPath: string): void {
    if (this.currentFile && this.currentFile.path === oldPath) {
      this.currentFile = file;
    }
    if (this.currentMeta && this.currentMeta.obsidian?.primaryFile === oldPath) {
      this.currentMeta.id = store.noteIdForPath(file.path);
      this.currentMeta.fileName = file.name;
      this.currentMeta.obsidian.primaryFile = file.path;
      this.currentMeta.obsidian.relPaths = [file.path];
      this.onTitleChange?.(this.currentMeta.title || file.basename);
    }
    for (const h of this.linkHistory) {
      if (h.path === oldPath) h.path = file.path;
    }
  }

  private async reloadCurrentInPlace(file: TFile): Promise<void> {
    if (!this.currentMeta) return;
    const reader = this.reader;
    const wasReading = reader.isOpen && reader.phase === 'reading';
    this.compiling = true;
    try {
      const { meta, reused } = await compileNoteToBook(this.obsidianApp, file, {
        settings: this.settings,
      });
      if (reused || this.destroyed || !this.currentFile || this.currentFile.path !== file.path) return;
      if (wasReading) reader.hold();
      this.currentMeta = meta;
      const oldEntry = this.activeEntry;
      const nextEntry = this.createEntry(meta);
      this.activeEntry = nextEntry;
      this.shelf.entries = [nextEntry];
      this.shelf.selected = 0;
      if (wasReading) await reader.reopen();
      if (oldEntry && oldEntry !== nextEntry) disposeEntryAssets(oldEntry);
      this.ui.setBookTitle(meta.title || file.basename);
      this.ui.toast('Updated from Markdown', 1600);
      this.invalidate();
    } catch (err: any) {
      console.warn('ObsidianFolio: live reload failed', err);
      if (reader.held) {
        reader.held.remove();
        reader.held = null;
      }
    } finally {
      this.compiling = false;
    }
  }

  // ------------------------------------------------------------------ Obsidian wikilinks
  private describeLink(url: string, _reader: any): any {
    const wiki = parseWikiUrl(url);
    if (!wiki) return { kind: 'external', url };
    if (!wiki.target) {
      return {
        kind: 'wiki',
        found: true,
        label: `Jump to section: ${wiki.heading || 'Top'}`,
        title: wiki.heading || 'Top',
        url,
      };
    }
    const fromPath = this.currentFile?.path || '';
    const dest = this.obsidianApp.metadataCache.getFirstLinkpathDest(wiki.target, fromPath);
    if (dest instanceof TFile && this.currentFile && dest.path === this.currentFile.path) {
      return {
        kind: 'wiki',
        found: true,
        label: `Jump to section: ${wiki.heading || dest.basename}`,
        title: wiki.heading || dest.basename,
        url,
      };
    }
    if (dest instanceof TFile) {
      const suffix = wiki.heading ? ` › ${wiki.heading}` : '';
      return {
        kind: 'wiki',
        found: true,
        label:
          this.settings.wikiLinkMode === 'markdown'
            ? `Open note (Markdown): ${dest.basename}${suffix}`
            : `Open note: ${dest.basename}${suffix}`,
        title: `${dest.basename}${suffix}`,
        url,
      };
    }
    return {
      kind: 'wiki',
      found: false,
      label: `Note not found: ${wiki.target}`,
      title: wiki.target,
      url,
    };
  }

  private openLink(url: string, reader: any): boolean {
    const s = String(url || '').trim();
    const wiki = parseWikiUrl(s);
    if (wiki) {
      if (!wiki.target) {
        let page = matchOutlinePage(reader.outline || this.currentMeta?.outline, wiki.heading);
        if (!page && wiki.heading && reader.text) page = reader.text.find(wiki.heading)?.[0]?.n || null;
        if (page) reader.goToPage(page);
        else this.ui.toast(`Section not found: ${wiki.heading}`, 2400);
        return true;
      }
      const fromPath = this.currentFile?.path || '';
      const dest = this.obsidianApp.metadataCache.getFirstLinkpathDest(wiki.target, fromPath);
      if (dest instanceof TFile && this.currentFile && dest.path === this.currentFile.path) {
        let page = wiki.heading ? matchOutlinePage(reader.outline || this.currentMeta?.outline, wiki.heading) : 1;
        if (!page && wiki.heading && reader.text) page = reader.text.find(wiki.heading)?.[0]?.n || null;
        if (page) reader.goToPage(page);
        else this.ui.toast(`Section not found: ${wiki.heading}`, 2400);
        return true;
      }
      if (dest instanceof TFile && /\.(?:md|markdown)$/i.test(dest.name)) {
        if (this.settings.wikiLinkMode === 'markdown') {
          const linkText = wiki.heading ? `${dest.path}#${wiki.heading}` : dest.path;
          void this.obsidianApp.workspace.openLinkText(linkText, fromPath, true);
          return true;
        }
        if (this.currentFile && this.currentMeta) {
          this.linkHistory.push({
            path: this.currentFile.path,
            page: reader.pageHere(),
            title: this.currentMeta.title || this.currentFile.basename,
          });
          if (this.linkHistory.length > 30) this.linkHistory.shift();
        }
        void this.openNote(dest, { heading: wiki.heading || null });
        this.ui.toast(`Opened ${dest.basename} (Alt+← to go back)`, 2200);
        return true;
      }
      this.ui.toast(`Note not found: ${wiki.target}`, 2600);
      return false;
    }
    if (/^(?:https?|mailto|obsidian):/i.test(s)) {
      window.open(s, '_blank', 'noopener,noreferrer');
      return true;
    }
    return false;
  }

  goBackLink(): boolean {
    while (this.linkHistory.length) {
      const prev = this.linkHistory.pop()!;
      const file = this.obsidianApp.vault.getAbstractFileByPath(prev.path);
      if (file instanceof TFile) {
        void this.openNote(file, { atPage: prev.page, fromHistory: true });
        this.ui.toast(`Returned to ${prev.title}`, 1800);
        return true;
      }
    }
    this.ui.syncBackButton(0);
    return false;
  }

  openCurrentInMarkdown(): void {
    if (this.currentFile) this.onOpenMarkdown?.(this.currentFile);
  }

  // ------------------------------------------------------------------ input & coordinate localization
  private localizeEvent<T extends Event>(e: T): any {
    const rect = this.canvas.getBoundingClientRect();
    const ox = rect.left;
    const oy = rect.top;
    const wrapSub = (sub: any) => ({
      clientX: sub.clientX - ox,
      clientY: sub.clientY - oy,
      pressure: sub.pressure,
      altitudeAngle: sub.altitudeAngle,
      tiltX: sub.tiltX,
      tiltY: sub.tiltY,
      pointerType: sub.pointerType,
      width: sub.width,
      height: sub.height,
      timeStamp: sub.timeStamp,
    });
    return {
      type: e.type,
      pointerId: (e as any).pointerId,
      pointerType: (e as any).pointerType,
      button: (e as any).button,
      buttons: (e as any).buttons,
      clientX: (e as any).clientX - ox,
      clientY: (e as any).clientY - oy,
      ctrlKey: (e as any).ctrlKey,
      metaKey: (e as any).metaKey,
      shiftKey: (e as any).shiftKey,
      altKey: (e as any).altKey,
      pressure: (e as any).pressure,
      altitudeAngle: (e as any).altitudeAngle,
      tiltX: (e as any).tiltX,
      tiltY: (e as any).tiltY,
      width: (e as any).width,
      height: (e as any).height,
      deltaX: (e as any).deltaX,
      deltaY: (e as any).deltaY,
      deltaMode: (e as any).deltaMode,
      timeStamp: e.timeStamp,
      getCoalescedEvents:
        typeof (e as any).getCoalescedEvents === 'function'
          ? () => (e as any).getCoalescedEvents().map(wrapSub)
          : undefined,
      getPredictedEvents:
        typeof (e as any).getPredictedEvents === 'function'
          ? () => (e as any).getPredictedEvents().map(wrapSub)
          : undefined,
    };
  }

  private bindInput(): void {
    const onPointerDown = (e: PointerEvent) => {
      if (this.destroyed) return;
      this.hostEl.focus({ preventScroll: true });
      this.ui.closePopovers();
      const loc = this.localizeEvent(e);
      if (this.magnifier.enabled && this.reader.isOpen) {
        if (this.magnifier.holds(loc.clientX, loc.clientY)) {
          this.lens = { id: e.pointerId, dx: this.magnifier.at.x - loc.clientX, dy: this.magnifier.at.y - loc.clientY };
          try {
            this.canvas.setPointerCapture(e.pointerId);
          } catch {}
          return;
        }
        this.magnifier.point(loc.clientX, loc.clientY);
        this.invalidate();
        return;
      }
      if (!this.reader.tool && e.button === 0) {
        const flag = this.reader.pickFlag(loc.clientX, loc.clientY);
        if (flag) {
          this.reader.jumpTo(flag.spread, flag.front ? 1 : 0);
          return;
        }
      }
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {}
      this.reader.pointerDown(loc);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (this.destroyed) return;
      const loc = this.localizeEvent(e);
      if (this.reader.isOpen && e.pointerType === 'mouse' && !e.buttons) {
        if (loc.clientY < 72 || loc.clientY > this.height - 96) {
          this.ui.pokeChrome();
        }
      }
      if (this.magnifier.enabled && this.reader.isOpen) {
        if (this.lens && this.lens.id === e.pointerId) {
          this.magnifier.point(loc.clientX + this.lens.dx, loc.clientY + this.lens.dy);
          this.invalidate();
          return;
        }
        if (e.pointerType === 'mouse') {
          this.magnifier.point(loc.clientX, loc.clientY);
          this.invalidate();
        }
      }
      this.reader.pointerMove(loc);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (this.destroyed) return;
      if (this.lens && this.lens.id === e.pointerId) {
        this.lens = null;
      }
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {}
      this.reader.pointerUp(this.localizeEvent(e));
    };

    const onWheel = (e: WheelEvent) => {
      if (this.destroyed) return;
      e.preventDefault();
      e.stopPropagation();
      this.reader.wheel(this.localizeEvent(e));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      this.ctrlDown = !!(e.ctrlKey || e.metaKey);
      this.handleKeyDown(e);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.ctrlDown = !!(e.ctrlKey || e.metaKey);
    };

    this.canvas.addEventListener('pointerdown', onPointerDown);
    this.canvas.addEventListener('pointermove', onPointerMove);
    this.canvas.addEventListener('pointerup', onPointerUp);
    this.canvas.addEventListener('pointercancel', onPointerUp);
    this.canvas.addEventListener('wheel', onWheel, { passive: false });
    this.hostEl.addEventListener('keydown', onKeyDown);
    this.hostEl.addEventListener('keyup', onKeyUp);

    this.boundHandlers.push(() => {
      this.canvas.removeEventListener('pointerdown', onPointerDown);
      this.canvas.removeEventListener('pointermove', onPointerMove);
      this.canvas.removeEventListener('pointerup', onPointerUp);
      this.canvas.removeEventListener('pointercancel', onPointerUp);
      this.canvas.removeEventListener('wheel', onWheel);
      this.hostEl.removeEventListener('keydown', onKeyDown);
      this.hostEl.removeEventListener('keyup', onKeyUp);
    });

    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(this.hostEl);
    }
  }

  handleKeyDown(e: KeyboardEvent): boolean {
    if (this.destroyed) return false;
    const tag = ((e.target as HTMLElement | null)?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (e.key === 'Escape') {
        this.ui.escape();
        this.hostEl.focus({ preventScroll: true });
        e.preventDefault();
        return true;
      }
      return false;
    }

    if (this.reader.isOpen && !READING_KEYS.has(e.key)) this.ui.pokeChrome();

    if (e.key === 'Escape') {
      if (this.ui.escape()) {
        e.preventDefault();
        return true;
      }
      if (this.magnifier.enabled) {
        this.toggleMagnifier();
        e.preventDefault();
        return true;
      }
      if (this.reader.key(e)) {
        e.preventDefault();
        return true;
      }
      return false;
    }

    if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f')) {
      this.ui.toggleSearch(true);
      e.preventDefault();
      e.stopPropagation();
      return true;
    }

    if ((e.altKey && e.key === 'ArrowLeft') || ((e.ctrlKey || e.metaKey) && e.key === '[')) {
      if (this.goBackLink()) {
        e.preventDefault();
        return true;
      }
    }

    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (plain && e.key === 'l') {
      this.ui.toggleLightPop();
      e.preventDefault();
      return true;
    }
    if (plain && e.key === 'm') {
      this.toggleMagnifier();
      e.preventDefault();
      return true;
    }
    if (this.reader.isOpen && this.reader.key(e)) {
      e.preventDefault();
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ render loop
  private loop = (tms: number): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);
    if (document.hidden) return;

    const t = tms / 1000;
    const gap = t - this.lastT;
    const dt = Math.min(0.05, Math.max(0, gap));
    this.lastT = t;
    if (this.lightOnly && gap < 1) this.strain += ((gap > 0.025 ? 1 : 0) - this.strain) * 0.08;
    this.lightOnly = false;
    if (this.strain > 0.5) this.lightRate = 15;
    this.clock += dt;

    let busy = false;
    if (this.reader.update(dt, this.clock)) busy = true;
    if (this.magnifier.enabled && this.magnifier.update(dt)) busy = true;
    const lightFps = this.lighting.update(dt);
    if (this.palette.update(dt, this.lighting.evening)) busy = true;
    if (this.lighting.candleLit && t - this.lightUiT > 0.5) {
      this.lightUiT = t;
      this.ui.syncLight(this.lighting);
    }

    const cam = this.camera;
    const z = this.reader.isOpen ? this.reader.zoom : 1;
    const px = this.reader.isOpen ? this.reader.pan.x : 0;
    const py = this.reader.isOpen ? this.reader.pan.y : 0;
    if (cam.zoom !== z || cam.position.x !== this.cameraBase.x + px || cam.position.y !== this.cameraBase.y + py) {
      cam.zoom = z;
      cam.position.set(this.cameraBase.x + px, this.cameraBase.y + py, this.cameraBase.z);
      cam.updateProjectionMatrix();
      busy = true;
    }

    if (busy) this.dirty = Math.max(this.dirty, 2);
    if (lightFps && !busy && this.dirty === 0 && t - this.lastRenderT >= 1 / (lightFps + 1)) {
      this.dirty = 1;
      this.lightOnly = true;
    }
    if (this.dirty > 0) {
      this.lastRenderT = t;
      this.dirty--;
      this.draw();
    }
  };

  draw(): void {
    const cam = this.camera;
    this.lighting.beforeRender(this.renderer);
    this.lamps.update();
    this.reader.beforeRender(this.renderer, cam);
    this._underColor.copy(this.palette.bg).convertLinearToSRGB();
    this.stage.uniforms.under.value.set(this._underColor.r, this._underColor.g, this._underColor.b);
    this.renderer.setClearColor(this.palette.bg, 1);
    this.renderer.render(this.scene, cam);
    this.renderer.setClearColor(0x000000, 0);
    if (this.magnifier.enabled && this.reader.isOpen && this.reader.model) {
      this.magnifier.render(
        this.renderer,
        this.scene,
        cam,
        this.stage.uniforms.under.value,
        this.reader.model.group.position.z,
      );
    }
  }

  saveNow(): void {
    if (this.turnSaveT) {
      clearTimeout(this.turnSaveT);
      this.turnSaveT = null;
    }
    if (this.turnSave) this.turnSave();
    this.reader?.saveNow();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.modifyTimer) clearTimeout(this.modifyTimer);
    this.saveNow();

    for (const off of this.boundHandlers) off();
    this.boundHandlers = [];
    this.ro?.disconnect();
    this.ro = null;

    setLinkHandler(null);
    setPaletteHost(null);

    this.reader?.dispose();
    if (this.activeEntry) {
      disposeEntryAssets(this.activeEntry);
      this.activeEntry = null;
    }
    this.lighting?.dispose();
    this.lamps?.dispose();
    this.magnifier?.dispose();
    this.shared?.paper?.dispose();
    this.shared?.edges?.dispose();
    resetBindings();
    resetScuffs();

    this.ui?.dispose();
    this.renderer?.dispose();
    this.hostEl.empty();
    this.hostEl.classList.remove('folio-book-root');
  }
}
