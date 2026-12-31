// Scoped UI overlay rendered exclusively inside `.folio-book-root`.
// Uses Obsidian DOM helpers and built-in Lucide icons (zero innerHTML, zero raw SVG strings).

import { Notice, setIcon } from 'obsidian';
import { clamp } from '@folio/anim';
import type { LinkDescription } from '@folio/env';
import { MARKER_COLORS, TOOL_KIND, inkSettings } from '@folio/ink';
import { LIGHTS, DIM, type Lighting } from '@folio/lighting';
import { flagsOf } from '@folio/markers';
import { WALLS } from '@folio/palette';
import { PAPER_ORDER, PAPER_TYPES, fullSettings, describeWeight } from '@folio/paper';
import type { ReaderBarState } from '@folio/reader';
import { TABLES } from '@folio/table';
import { CLOTHS, CLOTH_NAMES, hexToRgb, themePalette } from '@folio/textures';
import { CURIOS, START, STEPS, STYLES, TYPES, lookFor } from '@folio/type/styles';
import { wordsUnder } from '@folio/words';
import type { BookEngine } from './book-engine';
import { saveSettingsState, putBook } from './plugin-store';
import {
  FACE_TILES,
  LIGHT_TILES,
  SKIN_TILES,
  TABLE_TILES,
  applyBindingSwatch,
  applySpriteTile,
  drawFaceGlyph,
  drawTool,
  type ToolSpriteKind,
} from './ui-pictures';
import type { BindingKind, BookChoice, BookOutlineItem, WallTheme } from './types';

const STYLE_LABELS: Record<string, string> = {
  handbook: 'Handbook',
  novel: 'Novel',
  essay: 'Essay',
  modern: 'Modern',
  classic: 'Classic',
  study: 'Study',
  antique: 'Antique',
  roll: 'Papyrus roll',
  minuscule: 'Minuscule',
  eadui: 'English scribe',
  gutenberg: 'Gutenberg',
  alcala: 'Alcalá',
  oxford: 'Oxford',
  fraktur: 'Fraktur',
  kurrent: 'Kurrent',
  school: 'School book',
  neue: 'New Typography',
  typescript: 'Typescript',
  song: 'Song print',
  sutra: 'Gold on indigo',
  shanghai: 'Shanghai',
};

const CANDLE_MINUTES = [10, 15, 25, 45];
const DAYLONG = 'linear-gradient(90deg,#f3a77c,#ffe9c4 22%,#fffdf4 46%,#ffe6ae 70%,#ff9c55 88%,#b8567a)';

function glow(T: number): string {
  const t = T / 100;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -0.0755);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332);
  return `rgb(${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v)))).join(',')})`;
}

function formatClock(hours: number): string {
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours % 1) * 60);
  return `${h}:${String(m).padStart(2, '0')}`;
}

const SWITCHES: Array<[string, string]> = [
  ['even', 'Even right edge'],
  ['spaced', 'Space between paragraphs'],
  ['endnotes', 'Notes at the end'],
  ['head', 'Title on every page'],
  ['hyphens', 'Divide words'],
  ['lining', 'Equal-height figures'],
];

export class BookUI {
  engine: BookEngine;
  root: HTMLElement;
  bar!: HTMLElement;
  tray!: HTMLElement;
  drawer!: HTMLElement;
  drawerTitle!: HTMLElement;
  drawerBody!: HTMLElement;
  lightPop!: HTMLElement;
  gotoPop!: HTMLElement;
  gotoRange!: HTMLInputElement;
  gotoNum!: HTMLInputElement;
  gotoOf!: HTMLElement;
  pickedPop!: HTMLElement;
  finder!: HTMLElement;
  findInput!: HTMLInputElement;
  findCount!: HTMLElement;
  toastEl!: HTMLElement;
  linkTip!: HTMLElement;
  loadingEl!: HTMLElement;
  loadingTitle!: HTMLElement;
  loadingFill!: HTMLElement;

  // Buttons updated frequently
  backBtn!: HTMLButtonElement;
  titleBtn!: HTMLButtonElement;
  bookmarkBtn!: HTMLButtonElement;
  lightBtn!: HTMLButtonElement;
  lightTime!: HTMLElement;
  prevBtn!: HTMLButtonElement;
  nextBtn!: HTMLButtonElement;
  fingerBtn!: HTMLButtonElement;
  pagesBtn!: HTMLButtonElement;
  undoBtn!: HTMLButtonElement;
  redoBtn!: HTMLButtonElement;
  magBtn!: HTMLButtonElement;
  toolBtns = new Map<string, HTMLButtonElement>();

  chromeHidden = false;
  chromeHover = false;
  drawerMode: 'toc' | 'style' | 'paper' | null = null;
  tocTab: 'outline' | 'bookmarks' | 'highlights' = 'outline';
  popMode: 'light' | 'goto' | null = null;
  private hideTimer: number | null = null;
  private toastTimer: number | null = null;
  private placePickedRaf = 0;
  private candleMinutes = 25;
  private outline: BookOutlineItem[] = [];
  private draftChoice: BookChoice = {};

  constructor(engine: BookEngine) {
    this.engine = engine;
    this.root = engine.hostEl;
    this.buildDOM();
    this.bindDOM();
    this.paintTools();
  }

  private makeIconBtn(parent: HTMLElement, icon: string, title: string, cls = 'folio-ib'): HTMLButtonElement {
    const btn = parent.createEl('button', { cls, attr: { type: 'button', title } });
    setIcon(btn, icon);
    return btn;
  }

  private buildDOM(): void {
    // Top bar
    this.bar = this.root.createEl('header', { cls: 'folio-bar' });
    const leftCap = this.bar.createDiv({ cls: 'folio-cap' });
    this.backBtn = this.makeIconBtn(leftCap, 'chevron-left', 'Back to previous note (Alt+←)');
    this.backBtn.hidden = true;
    const tocBtn = this.makeIconBtn(leftCap, 'list', 'Contents, bookmarks & highlights');
    const searchBtn = this.makeIconBtn(leftCap, 'search', 'Search in book (Ctrl+F / /)');

    this.titleBtn = this.bar.createEl('button', {
      cls: 'folio-title',
      attr: { type: 'button', title: 'Contents, bookmarks & highlights' },
    });

    const rightCap = this.bar.createDiv({ cls: 'folio-cap' });
    const mdBtn = this.makeIconBtn(rightCap, 'file-text', 'Open source Markdown');
    this.bookmarkBtn = this.makeIconBtn(rightCap, 'bookmark', 'Toggle bookmark (B)');
    const typeBtn = this.makeIconBtn(rightCap, 'type', 'Book style & type');
    const paperBtn = this.makeIconBtn(rightCap, 'layers', 'Paper & binding');
    this.lightBtn = rightCap.createEl('button', {
      cls: 'folio-ib folio-light-btn',
      attr: { type: 'button', title: 'Light & room (L)' },
    });
    const lightIcon = this.lightBtn.createSpan({ cls: 'folio-ib-icon' });
    setIcon(lightIcon, 'lightbulb');
    this.lightTime = this.lightBtn.createSpan({ cls: 'folio-light-time' });

    // Search bar
    this.finder = this.root.createDiv({ cls: 'folio-finder' });
    this.finder.hidden = true;
    this.findInput = this.finder.createEl('input', {
      cls: 'folio-find-input',
      attr: { type: 'text', placeholder: 'Search in book…', autocomplete: 'off' },
    });
    this.findCount = this.finder.createSpan({ cls: 'folio-find-count' });
    const findPrev = this.makeIconBtn(this.finder, 'chevron-left', 'Previous');
    findPrev.dataset.act = 'prev';
    const findNext = this.makeIconBtn(this.finder, 'chevron-right', 'Next');
    findNext.dataset.act = 'next';
    const findClose = this.makeIconBtn(this.finder, 'x', 'Close');
    findClose.dataset.act = 'close';

    // Bottom tray
    this.tray = this.root.createEl('nav', { cls: 'folio-tray' });
    const pagesGrp = this.tray.createDiv({ cls: 'folio-tray-grp' });
    this.fingerBtn = this.makeIconBtn(pagesGrp, 'rotate-ccw', 'Return to previous reading spot (R)', 'folio-ib folio-finger');
    this.fingerBtn.hidden = true;
    this.prevBtn = this.makeIconBtn(pagesGrp, 'chevron-left', 'Previous page (←)');
    this.pagesBtn = pagesGrp.createEl('button', {
      cls: 'folio-pages',
      text: '1–2',
      attr: { type: 'button', title: 'Go to page' },
    });
    this.nextBtn = this.makeIconBtn(pagesGrp, 'chevron-right', 'Next page (→)');

    const toolsGrp = this.tray.createDiv({ cls: 'folio-tray-grp folio-tools' });
    const toolDefs: Array<{ id: string; title: string }> = [
      { id: 'yellow', title: 'Yellow highlighter (H)' },
      { id: 'pink', title: 'Pink highlighter' },
      { id: 'pen', title: 'Pen (P)' },
      { id: 'pencil', title: 'Pencil (G)' },
      { id: 'eraser', title: 'Eraser (E)' },
    ];
    for (const def of toolDefs) {
      const btn = toolsGrp.createEl('button', {
        cls: 'folio-ib folio-tool-btn',
        attr: { type: 'button', title: def.title, 'aria-label': def.title, 'aria-pressed': 'false' },
      });
      btn.dataset.tool = def.id;
      btn.createEl('canvas', { cls: 'folio-tool-canvas' });
      this.toolBtns.set(def.id, btn);
    }

    const moreGrp = this.tray.createDiv({ cls: 'folio-tray-grp' });
    this.undoBtn = this.makeIconBtn(moreGrp, 'undo-2', 'Undo (Ctrl+Z)');
    this.undoBtn.disabled = true;
    this.redoBtn = this.makeIconBtn(moreGrp, 'redo-2', 'Redo (Ctrl+Y)');
    this.redoBtn.disabled = true;
    this.magBtn = this.makeIconBtn(moreGrp, 'zoom-in', 'Reading glass (M)');
    this.magBtn.setAttribute('aria-pressed', 'false');

    // Popovers
    this.lightPop = this.root.createDiv({ cls: 'folio-pop folio-light-pop' });
    this.lightPop.hidden = true;

    this.gotoPop = this.root.createDiv({ cls: 'folio-pop folio-goto-pop' });
    this.gotoPop.hidden = true;
    this.gotoRange = this.gotoPop.createEl('input', {
      cls: 'folio-goto-range',
      attr: { type: 'range', min: '1', max: '2', value: '1' },
    });
    const gotoRow = this.gotoPop.createDiv({ cls: 'folio-goto-row' });
    this.gotoNum = gotoRow.createEl('input', {
      cls: 'folio-goto-num',
      attr: { type: 'text', inputmode: 'numeric', autocomplete: 'off' },
    });
    this.gotoOf = gotoRow.createSpan({ cls: 'folio-goto-of' });

    this.pickedPop = this.root.createDiv({ cls: 'folio-pop folio-picked' });
    this.pickedPop.hidden = true;
    const copyBtn = this.makeIconBtn(this.pickedPop, 'copy', 'Copy');
    copyBtn.dataset.act = 'copy';
    const markY = this.pickedPop.createEl('button', {
      cls: 'folio-ib',
      attr: { type: 'button', title: 'Highlight yellow' },
    });
    markY.dataset.mark = 'yellow';
    markY.createSpan({ cls: 'folio-swatch-dot folio-swatch-yellow' });
    const markP = this.pickedPop.createEl('button', {
      cls: 'folio-ib',
      attr: { type: 'button', title: 'Highlight pink' },
    });
    markP.dataset.mark = 'pink';
    markP.createSpan({ cls: 'folio-swatch-dot folio-swatch-pink' });
    const findSelBtn = this.makeIconBtn(this.pickedPop, 'search', 'Find in book');
    findSelBtn.dataset.act = 'find';
    const dyeNextBtn = this.pickedPop.createEl('button', {
      cls: 'folio-ib',
      attr: { type: 'button', title: 'Change highlight color' },
    });
    dyeNextBtn.dataset.dye = 'next';
    dyeNextBtn.createSpan({ cls: 'folio-swatch-dot' });
    dyeNextBtn.hidden = true;
    const dyeDelBtn = this.makeIconBtn(this.pickedPop, 'trash-2', 'Remove highlight');
    dyeDelBtn.dataset.dye = 'none';
    dyeDelBtn.hidden = true;

    // Side drawer (Contents / Style / Paper)
    this.drawer = this.root.createEl('aside', { cls: 'folio-drawer' });
    this.drawer.hidden = true;
    const drawerHead = this.drawer.createDiv({ cls: 'folio-drawer-head' });
    this.drawerTitle = drawerHead.createEl('h3', { cls: 'folio-drawer-title' });
    this.makeIconBtn(drawerHead, 'x', 'Close', 'folio-ib folio-drawer-close');
    this.drawerBody = this.drawer.createDiv({ cls: 'folio-drawer-body' });

    // Link tooltip, toast, loading overlay
    this.linkTip = this.root.createDiv({ cls: 'folio-link-tip' });
    this.linkTip.hidden = true;

    this.toastEl = this.root.createDiv({ cls: 'folio-toast' });
    this.toastEl.hidden = true;

    this.loadingEl = this.root.createDiv({ cls: 'folio-loading' });
    this.loadingEl.hidden = true;
    const loadingCard = this.loadingEl.createDiv({ cls: 'folio-loading-card' });
    loadingCard.createDiv({ cls: 'folio-loading-label', text: 'Typesetting…' });
    this.loadingTitle = loadingCard.createDiv({ cls: 'folio-loading-title' });
    const loadingBar = loadingCard.createDiv({ cls: 'folio-loading-bar' });
    this.loadingFill = loadingBar.createDiv({ cls: 'folio-loading-fill' });

    // Wire header actions via closure refs
    this.backBtn.addEventListener('click', () => this.engine.goBackLink());
    tocBtn.addEventListener('click', () => this.toggleDrawer('toc'));
    this.titleBtn.addEventListener('click', () => this.toggleDrawer('toc'));
    mdBtn.addEventListener('click', () => this.engine.openCurrentInMarkdown());
    searchBtn.addEventListener('click', () => this.toggleSearch());
    this.bookmarkBtn.addEventListener('click', () => this.engine.reader.toggleBookmark());
    typeBtn.addEventListener('click', () => this.toggleDrawer('style'));
    paperBtn.addEventListener('click', () => this.toggleDrawer('paper'));
    this.lightBtn.addEventListener('click', () => this.toggleLightPop());
  }

  private bindDOM(): void {
    const r = () => this.engine.reader;
    this.prevBtn.addEventListener('click', () => r().prev());
    this.nextBtn.addEventListener('click', () => r().next());
    this.fingerBtn.addEventListener('click', () => r().returnToFinger());
    this.pagesBtn.addEventListener('click', () => this.toggleGoto());
    this.undoBtn.addEventListener('click', () => r().undo(false));
    this.redoBtn.addEventListener('click', () => r().undo(true));
    this.magBtn.addEventListener('click', () => this.engine.toggleMagnifier());

    for (const [tool, btn] of this.toolBtns) {
      btn.addEventListener('click', () => r().setTool(tool));
    }

    this.drawer.querySelector('.folio-drawer-close')?.addEventListener('click', () => this.closeDrawer());

    // Hover keeps bars awake
    for (const el of [this.bar, this.tray, this.finder, this.drawer, this.lightPop, this.gotoPop]) {
      el.addEventListener('pointerenter', () => {
        this.chromeHover = true;
        this.pokeChrome();
      });
      el.addEventListener('pointerleave', () => {
        this.chromeHover = false;
        this.restChrome();
      });
    }

    // Search controls
    let searchT: number | null = null;
    this.findInput.addEventListener('input', () => {
      if (searchT !== null) window.clearTimeout(searchT);
      searchT = window.setTimeout(() => {
        const q = this.findInput.value.trim();
        if (!q) {
          r().endSearch();
          this.syncFinder();
        } else {
          r().lookFor(q);
          this.syncFinder();
        }
      }, 150);
    });
    this.findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const q = this.findInput.value.trim();
        if (!q) return;
        if (!r().search || r().search?.q !== q) r().lookFor(q);
        r().nextFind(e.shiftKey ? -1 : 1);
        this.syncFinder();
      } else if (e.key === 'Escape') {
        this.toggleSearch(false);
        this.root.focus({ preventScroll: true });
      }
    });
    this.finder.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'prev') r().nextFind(-1);
      else if (act === 'next') r().nextFind(1);
      else if (act === 'close') this.toggleSearch(false);
      this.syncFinder();
    });

    // Goto controls
    this.gotoRange.addEventListener('input', () => {
      this.gotoNum.value = r().pageName(+this.gotoRange.value);
    });
    this.gotoRange.addEventListener('change', () => {
      this.closePopovers();
      r().goToPage(+this.gotoRange.value);
    });
    this.gotoNum.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const p = r().nums?.page(this.gotoNum.value.trim(), +this.gotoRange.value) || parseInt(this.gotoNum.value, 10);
        if (Number.isFinite(p) && p > 0) {
          this.closePopovers();
          r().goToPage(p);
        }
      } else if (e.key === 'Escape') {
        this.closePopovers();
      }
    });

    // Word selection & tapped highlight popover
    this.pickedPop.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      const act = btn.dataset.act;
      const mark = btn.dataset.mark;
      const dye = btn.dataset.dye;
      if (dye === 'none') {
        r().dye(null);
        if (this.drawerMode === 'toc' && this.tocTab === 'highlights') this.renderTocDrawer();
        return;
      }
      if (dye === 'next') {
        const lit = r().lit;
        if (!lit) return;
        const idx = MARKER_COLORS.findIndex((c) => c.id === lit.dye.id);
        const next = MARKER_COLORS[(idx >= 0 ? idx + 1 : 0) % MARKER_COLORS.length];
        r().dye(next);
        if (this.drawerMode === 'toc' && this.tocTab === 'highlights') this.renderTocDrawer();
        return;
      }
      if (act === 'copy') this.copyPicked();
      else if (act === 'find') {
        const text = r().pickedText();
        r().dropPicked();
        if (text) {
          this.toggleSearch(true);
          this.findInput.value = text;
          r().lookFor(text);
          this.syncFinder();
        }
      } else if (mark) {
        r().markPicked(mark);
        if (this.drawerMode === 'toc' && this.tocTab === 'highlights') this.renderTocDrawer();
      }
    });
  }

  // ------------------------------------------------------------------ Reader host UI interface
  setTheme(theme: WallTheme): void {
    this.root.dataset.theme = theme;
    if (this.drawerMode === 'style' && !this.drawer.hidden) {
      window.requestAnimationFrame(() => this.repaintFaceGlyphs());
    }
  }

  private repaintFaceGlyphs(): void {
    const fg = getComputedStyle(this.root).getPropertyValue('--fg').trim() || '#1a1917';
    for (const canvas of Array.from(this.drawerBody.querySelectorAll<HTMLCanvasElement>('canvas.folio-face-glyph'))) {
      const idx = parseInt(canvas.dataset.faceIdx || '', 10);
      if (Number.isInteger(idx) && idx >= 0) {
        void drawFaceGlyph(canvas, idx, fg);
      }
    }
  }

  setBookTitle(title: string): void {
    this.titleBtn.setText(title || 'Untitled');
  }

  setBackLinkCount(n: number): void {
    this.syncBackButton(n);
  }

  syncBackButton(n: number): void {
    this.backBtn.hidden = n <= 0;
  }

  syncStyleButton(): void {
    if (this.drawerMode === 'style') this.renderStyleDrawer();
    else if (this.drawerMode === 'paper') this.renderPaperDrawer();
  }

  showLoading(title: string, fraction: number): void {
    this.loadingEl.hidden = false;
    this.loadingTitle.setText(title);
    const pct = Math.round(clamp(fraction, 0.03, 1) * 100);
    this.loadingFill.setCssProps({ '--folio-pct': `${pct}%` });
  }

  hideLoading(): void {
    this.loadingEl.hidden = true;
  }

  setReading(_on: boolean, _reader?: unknown): void {
    this.root.dataset.mode = 'reading';
    this.pokeChrome();
  }

  onOpened(): void {
    this.paintTools();
    this.pokeChrome();
  }

  private paintTools(): void {
    for (const [tool, btn] of this.toolBtns) {
      const canvas = btn.querySelector('canvas');
      if (!canvas) continue;
      const rawKind = TOOL_KIND[tool] || 'eraser';
      const kind: ToolSpriteKind =
        rawKind === 'pen' || rawKind === 'pencil' || rawKind === 'marker' ? rawKind : 'eraser';
      let rgb: [number, number, number] = [0, 0, 0];
      if (tool === 'pen') {
        rgb = inkSettings.penColor().rgb || [30, 28, 52];
      } else if (tool === 'pencil') {
        rgb = inkSettings.pencilColor().rgb || inkSettings.pencilGrade().rgb || [60, 60, 60];
      } else if (tool !== 'eraser') {
        rgb = hexToRgb(inkSettings.markerColor(tool).ui);
      }
      void drawTool(canvas, kind, rgb);
    }
  }

  onOutline(o: BookOutlineItem[]): void {
    this.outline = Array.isArray(o) ? o : [];
    if (this.drawerMode === 'toc' && this.tocTab === 'outline') this.renderTocDrawer();
  }

  onText(): void {
    if (this.drawerMode === 'toc' && this.tocTab === 'highlights') this.renderTocDrawer();
  }

  updateReaderBar(s: ReaderBarState): void {
    const label = s.right ? `${s.left ?? ''}–${s.right}` : `${s.left ?? ''}`;
    this.pagesBtn.setText(label || String(s.pages || 1));
    this.prevBtn.disabled = !s.canPrev;
    this.nextBtn.disabled = !s.canNext;
    this.bookmarkBtn.setAttribute('aria-pressed', String(!!s.bookmarked));
    this.bookmarkBtn.toggleClass('is-active', !!s.bookmarked);
    this.undoBtn.disabled = !s.undo;
    this.redoBtn.disabled = !s.redo;
    for (const [tool, btn] of this.toolBtns) {
      const on = s.tool === tool;
      btn.setAttribute('aria-pressed', String(on));
      btn.toggleClass('is-active', on);
    }
  }

  syncMagnifier(on: boolean): void {
    this.magBtn.setAttribute('aria-pressed', String(on));
    this.magBtn.toggleClass('is-active', on);
  }

  setFinger(label: string | null): void {
    this.fingerBtn.hidden = !label;
    if (label) this.fingerBtn.title = `Return to p. ${label} (R)`;
  }

  pokeChrome(ms = 3400): void {
    this.chromeHidden = false;
    this.bar.removeClass('is-faded');
    this.tray.removeClass('is-faded');
    if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
    if (!this.chromeHover && !this.drawerMode && !this.popMode && this.finder.hidden) {
      this.hideTimer = window.setTimeout(() => {
        if (!this.chromeHover && !this.drawerMode && !this.popMode && this.finder.hidden && !this.engine.reader?.tool) {
          this.chromeHidden = true;
          this.bar.addClass('is-faded');
          this.tray.addClass('is-faded');
        }
      }, ms);
    }
  }

  restChrome(): void {
    this.pokeChrome(2200);
  }

  toggleChrome(): void {
    if (this.chromeHidden) this.pokeChrome();
    else {
      this.chromeHidden = true;
      this.bar.addClass('is-faded');
      this.tray.addClass('is-faded');
    }
  }

  writing(): void {
    if (!this.drawerMode && !this.popMode) {
      this.chromeHidden = false;
      this.bar.removeClass('is-faded');
      this.tray.removeClass('is-faded');
    }
  }

  nudge(side: 'start' | 'end'): void {
    this.root.removeClass('folio-nudge-start', 'folio-nudge-end');
    void this.root.offsetWidth;
    this.root.addClass(side === 'start' ? 'folio-nudge-start' : 'folio-nudge-end');
    window.setTimeout(() => this.root.removeClass('folio-nudge-start', 'folio-nudge-end'), 260);
  }

  toast(msg: string, ms = 2400): void {
    this.toastEl.setText(msg);
    this.toastEl.hidden = false;
    this.toastEl.addClass('is-shown');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.hideToast(), ms);
  }

  hideToast(): void {
    this.toastEl.removeClass('is-shown');
    this.toastEl.hidden = true;
  }

  showLinkTip(info: LinkDescription | null, x: number, y: number): void {
    if (!info) return this.hideLinkTip();
    this.linkTip.setText(info.kind === 'wiki' ? info.label || info.url : info.url);
    this.linkTip.toggleClass('is-missing', info.kind === 'wiki' && info.found === false);
    this.linkTip.hidden = false;
    const w = this.linkTip.offsetWidth || 180;
    const h = this.linkTip.offsetHeight || 28;
    const px = Math.round(clamp(x + 12, 8, Math.max(8, this.engine.width - w - 8)));
    const py = Math.round(clamp(y + 16, 8, Math.max(8, this.engine.height - h - 8)));
    this.linkTip.setCssProps({ '--folio-tip-x': `${px}px`, '--folio-tip-y': `${py}px` });
  }

  hideLinkTip(): void {
    this.linkTip.hidden = true;
  }

  toggleInkPop(_force?: boolean): void {
    // Minimal MVP uses tray tool swatches directly.
  }

  // ------------------------------------------------------------------ picked word / highlight popover
  showPicked(): void {
    const lit = this.engine.reader?.lit || null;
    for (const child of Array.from(this.pickedPop.querySelectorAll('button'))) {
      if (child.dataset.act === 'copy') {
        child.hidden = false;
      } else if (child.dataset.dye) {
        child.hidden = !lit;
      } else {
        child.hidden = !!lit;
      }
    }
    if (lit) {
      const dot = this.pickedPop.querySelector<HTMLElement>('[data-dye="next"] .folio-swatch-dot');
      if (dot) dot.setCssProps({ '--folio-dye': lit.dye.ui });
    }
    this.pickedPop.hidden = false;
    this.placePicked();
  }

  hidePicked(): void {
    if (this.placePickedRaf) {
      window.cancelAnimationFrame(this.placePickedRaf);
      this.placePickedRaf = 0;
    }
    this.pickedPop.hidden = true;
    this.pickedPop.removeClass('is-unplaced');
  }

  placePicked(): void {
    if (this.pickedPop.hidden) return;
    const box = this.engine.reader?.pickedBox?.();
    if (!box) {
      this.pickedPop.addClass('is-unplaced');
      if (this.placePickedRaf) window.cancelAnimationFrame(this.placePickedRaf);
      this.placePickedRaf = window.requestAnimationFrame(() => {
        this.placePickedRaf = 0;
        this.placePicked();
      });
      return;
    }
    this.pickedPop.removeClass('is-unplaced');
    const w = this.pickedPop.offsetWidth || 160;
    const h = this.pickedPop.offsetHeight || 40;
    const cx = (box.l + box.r) / 2 - w / 2;
    const top = box.t - h - 10;
    const py = top >= 48 ? top : box.b + 10;
    this.pickedPop.setCssProps({
      '--folio-pop-x': `${Math.round(clamp(cx, 8, Math.max(8, this.engine.width - w - 8)))}px`,
      '--folio-pop-y': `${Math.round(clamp(py, 8, Math.max(8, this.engine.height - h - 8)))}px`,
    });
  }

  copyPicked(): void {
    const text = this.engine.reader?.pickedText?.() || '';
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    this.toast('Copied', 1400);
    this.engine.reader?.dropPicked();
  }

  // ------------------------------------------------------------------ search
  toggleSearch(force?: boolean): void {
    const show = force ?? this.finder.hidden;
    this.finder.hidden = !show;
    if (show) {
      this.closePopovers();
      this.pokeChrome();
      this.findInput.focus();
      this.findInput.select();
      this.syncFinder();
    } else {
      this.engine.reader?.endSearch();
      this.restChrome();
    }
  }

  syncFinder(): void {
    const s = this.engine.reader?.search;
    if (!s) {
      this.findCount.setText('');
      return;
    }
    this.findCount.setText(s.hits.length ? `${Math.max(1, s.at + 1)} / ${s.hits.length}` : '0');
  }

  // ------------------------------------------------------------------ popovers
  closePopovers(): boolean {
    let closed = false;
    if (!this.lightPop.hidden) {
      this.lightPop.hidden = true;
      closed = true;
    }
    if (!this.gotoPop.hidden) {
      this.gotoPop.hidden = true;
      closed = true;
    }
    this.popMode = null;
    if (closed) this.restChrome();
    return closed;
  }

  closeDrawer(): boolean {
    if (this.drawer.hidden) return false;
    this.drawer.hidden = true;
    this.drawerMode = null;
    this.restChrome();
    return true;
  }

  escape(): boolean {
    if (this.closePopovers()) return true;
    if (this.closeDrawer()) return true;
    if (!this.finder.hidden) {
      this.toggleSearch(false);
      return true;
    }
    return false;
  }

  placePop(): void {
    if (this.popMode === 'goto' && !this.gotoPop.hidden) {
      const left = Math.round(clamp(this.engine.width / 2 - 120, 10, Math.max(10, this.engine.width - 250)));
      this.gotoPop.setCssProps({ '--folio-goto-x': `${left}px` });
    }
    if (!this.pickedPop.hidden) this.placePicked();
  }

  toggleGoto(force?: boolean): void {
    const show = force ?? this.gotoPop.hidden;
    this.closePopovers();
    this.closeDrawer();
    if (!show) return;
    const r = this.engine.reader;
    if (!r?.d) return;
    const cur = r.pageHere();
    this.gotoRange.min = '1';
    this.gotoRange.max = String(r.d.pages);
    this.gotoRange.value = String(cur);
    this.gotoNum.value = r.pageName(cur);
    this.gotoOf.setText(`/ ${r.d.pages}`);
    this.gotoPop.hidden = false;
    this.popMode = 'goto';
    this.placePop();
    this.pokeChrome();
  }

  toggleLightPop(force?: boolean): void {
    const show = force ?? this.lightPop.hidden;
    this.closePopovers();
    this.closeDrawer();
    if (!show) return;
    const L = this.engine.lighting;
    if (!L.isOn(L.choice) && (L.room || L.candleLit)) L.setChoice(L.room || 'candle');
    this.renderLightPop();
    this.lightPop.hidden = false;
    this.popMode = 'light';
    this.placePop();
    this.pokeChrome();
  }

  syncLight(L: Lighting | null): void {
    if (!L) return;
    const c = L.candleLit;
    const on = !!(L.room || c);
    this.lightBtn.toggleClass('is-active', on);
    this.lightTime.setText(c ? `${Math.ceil(c.remaining / 60)}′` : '');
    const left = this.lightPop.querySelector('.folio-candle-left');
    if (left && c) {
      const t = c.remaining;
      left.textContent = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    }
  }

  private renderSlider(
    parent: HTMLElement,
    label: string,
    min: number,
    max: number,
    step: number,
    value: number,
    opts?: { trackGradient?: string; valueText?: string },
  ): { input: HTMLInputElement; readout: HTMLElement | null } {
    const lbl = parent.createEl('label', { cls: 'folio-sl' });
    lbl.createSpan({ text: label });
    const input = lbl.createEl('input', {
      attr: {
        type: 'range',
        min: String(min),
        max: String(max),
        step: String(step),
        value: String(value),
      },
    });
    const updateFill = () => {
      const lo = parseFloat(input.min) || 0;
      const hi = parseFloat(input.max) || 1;
      const cur = parseFloat(input.value) || 0;
      const frac = hi > lo ? clamp((cur - lo) / (hi - lo), 0, 1) : 0;
      input.setCssProps({ '--v': frac.toFixed(4) });
    };
    if (opts?.trackGradient) {
      input.setCssProps({ '--tr': opts.trackGradient });
    } else {
      updateFill();
      input.addEventListener('input', updateFill);
    }
    const readout = opts?.valueText !== undefined ? lbl.createSpan({ cls: 'folio-sl-val', text: opts.valueText }) : null;
    return { input, readout };
  }

  private renderLightPop(): void {
    const L = this.engine.lighting;
    const id = L.isOn(L.choice) ? L.choice : null;
    const D = id ? LIGHTS[id] : null;
    const s = id ? L.settings(id) : null;
    const side = id ? L.sideOf(id) : 1;

    this.lightPop.empty();
    this.lightPop.createDiv({ cls: 'folio-sec-label', text: 'Lights' });
    const lightGrid = this.lightPop.createDiv({ cls: 'folio-lights-grid' });
    for (let i = 0; i < LIGHT_TILES.length; i++) {
      const k = LIGHT_TILES[i];
      const lightDef = LIGHTS[k];
      if (!lightDef) continue;
      const on = L.isOn(k);
      const btn = lightGrid.createEl('button', {
        cls: 'folio-pic',
        attr: {
          type: 'button',
          title: lightDef.label,
          'aria-label': lightDef.label,
          'aria-pressed': String(on),
        },
      });
      applySpriteTile(btn, 'lights', i, LIGHT_TILES.length);
      btn.addEventListener('click', () => {
        const turnOff = L.isOn(k) && L.choice === k;
        L.setChoice(k);
        if (lightDef.timer) {
          if (turnOff) L.snuffCandle();
          else if (!L.candleLit) L.lightCandle(this.candleMinutes);
        } else {
          L.toggle(k, !turnOff);
        }
        this.syncLight(L);
        this.renderLightPop();
      });
    }

    const controls = this.lightPop.createDiv({ cls: 'folio-light-controls' });
    if (!id) {
      const { input: daySl } = this.renderSlider(controls, 'Daylight', DIM[0], DIM[1], 0.02, L.daylight);
      daySl.addEventListener('input', () => {
        L.daylight = parseFloat(daySl.value);
      });
    } else if (D && s) {
      const { input: brightSl } = this.renderSlider(controls, 'Brightness', D.brightness[0], D.brightness[1], 0.05, s.brightness);
      brightSl.addEventListener('input', () => L.set(L.choice, 'brightness', parseFloat(brightSl.value)));

      if (D.warmth) {
        const warmGrad = `linear-gradient(90deg,${glow(D.warmth[0])},color-mix(in srgb,${glow(D.warmth[1])},#fff 45%))`;
        const { input: warmSl } = this.renderSlider(controls, 'Warmth', D.warmth[0], D.warmth[1], 25, s.warmth ?? D.warmth[2], {
          trackGradient: warmGrad,
        });
        warmSl.addEventListener('input', () => L.set(L.choice, 'warmth', parseFloat(warmSl.value)));
      }
      if (D.time) {
        const initTime = s.time ?? D.time[2];
        const { input: timeSl, readout } = this.renderSlider(controls, 'Time', D.time[0], D.time[1], 0.25, initTime, {
          trackGradient: DAYLONG,
          valueText: formatClock(initTime),
        });
        timeSl.addEventListener('input', () => {
          const val = parseFloat(timeSl.value);
          L.set(L.choice, 'time', val);
          if (readout) readout.setText(formatClock(val));
        });
      }
      if (D.liveliness) {
        const { input: liveSl } = this.renderSlider(
          controls,
          'Liveliness',
          D.liveliness[0],
          D.liveliness[1],
          0.05,
          s.liveliness ?? D.liveliness[2],
        );
        liveSl.addEventListener('input', () => L.set(L.choice, 'liveliness', parseFloat(liveSl.value)));
      }
      if (D.timer) {
        const timerRow = controls.createDiv({ cls: 'folio-row' });
        for (const m of CANDLE_MINUTES) {
          const minBtn = timerRow.createEl('button', {
            cls: `folio-chip${m === this.candleMinutes ? ' is-active' : ''}`,
            text: `${m}m`,
            attr: { type: 'button' },
          });
          minBtn.addEventListener('click', () => {
            this.candleMinutes = m;
            L.lightCandle(this.candleMinutes);
            this.syncLight(L);
            this.renderLightPop();
          });
        }
        timerRow.createSpan({ cls: 'folio-candle-left' });
        const moreBtn = timerRow.createEl('button', { cls: 'folio-chip', text: '+5', attr: { type: 'button' } });
        moreBtn.addEventListener('click', () => {
          L.addCandleTime(5);
          this.syncLight(L);
        });
      }
      const sideRow = controls.createDiv({ cls: 'folio-row' });
      const leftSide = sideRow.createEl('button', {
        cls: `folio-chip${side < 0 ? ' is-active' : ''}`,
        text: 'Left',
        attr: { type: 'button' },
      });
      leftSide.addEventListener('click', () => {
        L.set(L.choice, 'side', -1);
        this.renderLightPop();
      });
      const rightSide = sideRow.createEl('button', {
        cls: `folio-chip${side > 0 ? ' is-active' : ''}`,
        text: 'Right',
        attr: { type: 'button' },
      });
      rightSide.addEventListener('click', () => {
        L.set(L.choice, 'side', 1);
        this.renderLightPop();
      });
    }

    const darkRow = this.lightPop.createDiv({ cls: 'folio-row folio-between' });
    darkRow.createSpan({ text: 'Dark pages' });
    const darkSw = darkRow.createEl('button', {
      cls: `folio-switch${L.dark ? ' is-on' : ''}`,
      attr: { type: 'button', 'aria-pressed': String(!!L.dark) },
    });
    darkSw.addEventListener('click', () => {
      L.dark = !L.dark;
      this.engine.reTheme();
      this.syncLight(L);
      this.renderLightPop();
    });

    this.lightPop.createDiv({ cls: 'folio-sec-label', text: 'Wall' });
    const wallRow = this.lightPop.createDiv({ cls: 'folio-wall-row', attr: { role: 'radiogroup', 'aria-label': 'Wall' } });
    const metaLook = this.engine.currentMeta?.look || null;
    for (const w of WALLS) {
      const label = w.label === 'The colour of the book' ? 'Book color' : w.label;
      const wallBtn = wallRow.createEl('button', {
        cls: 'folio-wall-dot',
        attr: {
          type: 'button',
          role: 'radio',
          title: label,
          'aria-label': label,
          'aria-checked': String(this.engine.theme === w.key),
        },
      });
      const bgColor = w.bg || (metaLook ? themePalette(metaLook).bg : '#3a4a3f');
      wallBtn.setCssProps({ '--folio-wall': bgColor });
      wallBtn.addEventListener('click', () => {
        this.engine.setWall(w.key);
        this.renderLightPop();
      });
    }

    this.lightPop.createDiv({ cls: 'folio-sec-label', text: 'Table' });
    const tableRow = this.lightPop.createDiv({ cls: 'folio-table-grid', attr: { role: 'radiogroup', 'aria-label': 'Table' } });
    for (let i = 0; i < TABLE_TILES.length; i++) {
      const key = TABLE_TILES[i];
      const tableDef = TABLES.find((t) => t.key === key);
      const label = tableDef?.label || key;
      const tableBtn = tableRow.createEl('button', {
        cls: 'folio-pic',
        attr: {
          type: 'button',
          role: 'radio',
          title: label,
          'aria-label': label,
          'aria-checked': String(this.engine.tableStyle === key),
        },
      });
      applySpriteTile(tableBtn, 'tables', i, TABLE_TILES.length);
      tableBtn.addEventListener('click', () => {
        this.engine.setTable(key);
        this.renderLightPop();
      });
    }
  }

  // ------------------------------------------------------------------ side drawers
  toggleDrawer(mode: 'toc' | 'style' | 'paper'): void {
    this.closePopovers();
    if (this.drawerMode === mode && !this.drawer.hidden) {
      this.closeDrawer();
      return;
    }
    this.drawerMode = mode;
    this.drawer.hidden = false;
    this.pokeChrome();
    if (mode === 'toc') this.renderTocDrawer();
    else if (mode === 'style') {
      const text = this.engine.currentMeta?.text;
      this.draftChoice = { ...(text?.choice || {}), style: text?.style || 'handbook' };
      this.renderStyleDrawer();
    } else if (mode === 'paper') {
      this.renderPaperDrawer();
    }
  }

  private renderTocDrawer(): void {
    this.drawerTitle.setText('Navigation');
    this.drawerBody.empty();
    const meta = this.engine.currentMeta;
    const reader = this.engine.reader;
    const outline = this.outline.length ? this.outline : meta?.outline || [];
    const flags = meta ? flagsOf(meta) : [];

    // Extract text highlights from ink strokes
    const highlights: Array<{ page: number; text: string; tool: 'yellow' | 'pink' }> = [];
    if (reader?.ink?.marks) {
      const pages = [...reader.ink.marks.keys()].sort((a: number, b: number) => a - b);
      for (const page of pages) {
        const strokes = reader.ink.marks.get(page) || [];
        const t = reader.text?.words?.(page);
        for (const s of strokes) {
          if (s.tool !== 'yellow' && s.tool !== 'pink') continue;
          const txt = s.t || (t ? wordsUnder(t, s) : '');
          if (txt && txt.trim()) {
            highlights.push({ page, text: txt.trim(), tool: s.tool });
          }
        }
      }
    }

    const tabs = this.drawerBody.createDiv({ cls: 'folio-tabs' });
    const tabDefs: Array<{ id: 'outline' | 'bookmarks' | 'highlights'; label: string }> = [
      { id: 'outline', label: `Contents (${outline.length})` },
      { id: 'bookmarks', label: `Bookmarks (${flags.length})` },
      { id: 'highlights', label: `Highlights (${highlights.length})` },
    ];
    for (const td of tabDefs) {
      const tabBtn = tabs.createEl('button', {
        cls: `folio-tab${this.tocTab === td.id ? ' is-active' : ''}`,
        text: td.label,
        attr: { type: 'button' },
      });
      tabBtn.addEventListener('click', () => {
        this.tocTab = td.id;
        this.renderTocDrawer();
      });
    }

    const list = this.drawerBody.createDiv({ cls: 'folio-list' });
    if (this.tocTab === 'outline') {
      if (!outline.length) {
        list.createDiv({ cls: 'folio-empty-note', text: 'No headings detected in this note.' });
        return;
      }
      for (const o of outline) {
        const item = list.createEl('button', {
          cls: 'folio-list-item',
          attr: { type: 'button' },
        });
        item.setCssProps({ '--folio-indent': `${10 + (o.depth || 0) * 14}px` });
        item.createSpan({ cls: 'folio-item-title', text: o.title });
        item.createSpan({ cls: 'folio-item-meta', text: o.page ? reader.pageName(o.page) : '' });
        item.addEventListener('click', () => {
          const p = o.page || 1;
          if (p > 0) reader.goToPage(p);
        });
      }
    } else if (this.tocTab === 'bookmarks') {
      if (!flags.length) {
        list.createDiv({
          cls: 'folio-empty-note',
          text: 'No bookmarks yet. Press B or click the bookmark icon to save a spread.',
        });
        return;
      }
      for (const f of flags) {
        const row = list.createDiv({ cls: 'folio-list-row' });
        const item = row.createEl('button', { cls: 'folio-list-item', attr: { type: 'button' } });
        const flagName = meta?.flagNames?.[f.spread] ? ` · ${meta.flagNames[f.spread]}` : '';
        item.createSpan({
          cls: 'folio-item-title',
          text: `Page ${reader.pageName(f.page || 1)}${flagName}`,
        });
        item.addEventListener('click', () => {
          if (Number.isFinite(f.spread)) reader.jumpTo(f.spread);
        });
        const delBtn = this.makeIconBtn(row, 'x', 'Remove', 'folio-ib folio-del');
        delBtn.addEventListener('click', () => {
          if (!meta) return;
          meta.bookmarks = (meta.bookmarks || []).filter((x) => x !== f.spread);
          if (meta.flagNames) delete meta.flagNames[f.spread];
          void putBook(meta);
          reader.syncFlags();
          reader.updateBar();
          this.renderTocDrawer();
        });
      }
    } else {
      if (!highlights.length) {
        list.createDiv({
          cls: 'folio-empty-note',
          text: 'No highlights yet. Select text or use a highlighter tool from the bottom tray.',
        });
        return;
      }
      for (const h of highlights) {
        const row = list.createDiv({ cls: 'folio-list-row folio-hl-row' });
        const item = row.createEl('button', { cls: 'folio-list-item', attr: { type: 'button' } });
        item.createSpan({
          cls: h.tool === 'pink' ? 'folio-hl-bar folio-hl-pink' : 'folio-hl-bar folio-hl-yellow',
        });
        item.createSpan({ cls: 'folio-item-title', text: h.text });
        item.createSpan({ cls: 'folio-item-meta', text: `p. ${reader.pageName(h.page)}` });
        item.addEventListener('click', () => {
          if (h.page > 0) reader.goToPage(h.page);
        });
        const copyBtn = this.makeIconBtn(row, 'copy', 'Copy');
        copyBtn.addEventListener('click', () => {
          navigator.clipboard?.writeText(h.text).catch(() => {});
          this.toast('Highlight copied', 1400);
        });
      }
    }
  }

  private renderStyleDrawer(): void {
    this.drawerTitle.setText('Book style & type');
    this.drawerBody.empty();
    const meta = this.engine.currentMeta;
    if (!meta?.text) {
      this.drawerBody.createDiv({ cls: 'folio-empty-note', text: 'Open a Markdown note to customize typesetting.' });
      return;
    }

    const c = this.draftChoice;
    const styleKey = typeof c.style === 'string' ? c.style : 'handbook';
    const suits = (meta.text.suits || []).filter((k) => CURIOS[k] && !CURIOS[k].hidden);
    const storyHint = { lang: meta.text.lang, greek: suits.includes('roll') ? 1 : 0, han: suits.includes('song') };
    const look = lookFor(c, storyHint);
    const isCurio = !(styleKey in STYLES);

    const applyChoice = (patch: BookChoice) => {
      const next: BookChoice = { ...this.draftChoice, ...patch };
      for (const k of Object.keys(next)) {
        if (next[k] === undefined || next[k] === START[k]) delete next[k];
      }
      if (!next.style) next.style = styleKey;
      this.draftChoice = next;
      this.renderStyleDrawer();
      const st = this.drawerBody.querySelector('.folio-status');
      if (st) st.textContent = 'Re-typesetting…';
      void this.engine
        .retypesetChoice(next, (f) => {
          const curSt = this.drawerBody.querySelector('.folio-status');
          if (curSt) curSt.textContent = `Re-typesetting… ${Math.round(f * 100)}%`;
        })
        .then(() => {
          if (this.drawerMode === 'style') this.renderStyleDrawer();
        });
    };

    this.drawerBody.createDiv({ cls: 'folio-sec-label', text: 'Styles' });
    const styleGrid = this.drawerBody.createDiv({ cls: 'folio-grid-chips' });
    for (const id of Object.keys(STYLES)) {
      const btn = styleGrid.createEl('button', {
        cls: `folio-chip${styleKey === id ? ' is-active' : ''}`,
        text: STYLE_LABELS[id] || id,
        attr: { type: 'button' },
      });
      btn.addEventListener('click', () => {
        if (id === styleKey) return;
        applyChoice({
          style: id,
          type: undefined,
          easy: undefined,
          even: undefined,
          spaced: undefined,
          endnotes: undefined,
          head: undefined,
          hyphens: undefined,
          lining: undefined,
        });
      });
    }

    if (suits.length) {
      this.drawerBody.createDiv({ cls: 'folio-sec-label', text: 'Historical curiosities' });
      const curioGrid = this.drawerBody.createDiv({ cls: 'folio-grid-chips' });
      for (const id of suits) {
        const btn = curioGrid.createEl('button', {
          cls: `folio-chip${styleKey === id ? ' is-active' : ''}`,
          text: STYLE_LABELS[id] || id,
          attr: { type: 'button' },
        });
        btn.addEventListener('click', () => {
          if (id === styleKey) return;
          applyChoice({
            style: id,
            type: undefined,
            easy: undefined,
            even: undefined,
            spaced: undefined,
            endnotes: undefined,
            head: undefined,
            hyphens: undefined,
            lining: undefined,
          });
        });
      }
    }

    if (!isCurio) {
      this.drawerBody.createDiv({ cls: 'folio-sec-label', text: 'Typeface' });
      const faceGrid = this.drawerBody.createDiv({ cls: 'folio-faces-grid', attr: { role: 'radiogroup', 'aria-label': 'Typeface' } });
      for (const k of Object.keys(TYPES)) {
        const tileIdx = (FACE_TILES as readonly string[]).indexOf(k);
        if (tileIdx >= 0) {
          const btn = faceGrid.createEl('button', {
            cls: 'folio-face-btn',
            attr: { type: 'button', role: 'radio', 'aria-checked': String(look.type === k) },
          });
          const glyph = btn.createEl('canvas', { cls: 'folio-face-glyph' });
          glyph.dataset.faceIdx = String(tileIdx);
          const fg = getComputedStyle(this.root).getPropertyValue('--fg').trim() || '#1a1917';
          void drawFaceGlyph(glyph, tileIdx, fg);
          btn.createEl('small', { text: TYPES[k].name });
          btn.addEventListener('click', () => applyChoice({ type: k }));
        } else {
          const btn = faceGrid.createEl('button', {
            cls: `folio-chip${look.type === k ? ' is-active' : ''}`,
            text: TYPES[k].name,
            attr: { type: 'button' },
          });
          btn.addEventListener('click', () => applyChoice({ type: k }));
        }
      }
    }

    this.drawerBody.createDiv({ cls: 'folio-sec-label', text: 'Proportions' });
    const stepDefs: Array<[string, string]> = [
      ['size', 'Size'],
      ['lead', 'Line spacing'],
      ['wide', 'Margins'],
    ];
    for (const [k, label] of stepDefs) {
      const raw = c[k];
      const val = typeof raw === 'number' ? raw : START[k] ?? 0;
      const max = (STEPS[k] ?? 1) - 1;
      const { input: sl } = this.renderSlider(this.drawerBody, label, 0, max, 1, val);
      sl.addEventListener('change', () => applyChoice({ [k]: +sl.value }));
    }

    const nowFlags: Record<string, boolean> = {
      even: !!look.justify,
      spaced: !!look.apart,
      endnotes: look.notes === 'end',
      head: look.head !== 'folio' && look.head !== 'none',
      hyphens: !!look.hyphens,
      lining: !!look.lining,
    };

    const visibleSwitches = !isCurio
      ? SWITCHES.filter(([k]) => !(k === 'endnotes' && !meta.text.notes) && !(look.han && (k === 'hyphens' || k === 'even')))
      : [];
    if (visibleSwitches.length) {
      this.drawerBody.createDiv({ cls: 'folio-sec-label', text: 'Details' });
      for (const [k, label] of visibleSwitches) {
        const row = this.drawerBody.createDiv({ cls: 'folio-row folio-between' });
        row.createSpan({ text: label });
        const sw = row.createEl('button', {
          cls: `folio-switch${nowFlags[k] ? ' is-on' : ''}`,
          attr: { type: 'button', 'aria-pressed': String(nowFlags[k]) },
        });
        sw.addEventListener('click', () => applyChoice({ [k]: !nowFlags[k] }));
      }
    }

    const actions = this.drawerBody.createDiv({ cls: 'folio-row folio-actions' });
    const resetBtn = actions.createEl('button', { cls: 'folio-btn', text: 'Reset style', attr: { type: 'button' } });
    resetBtn.addEventListener('click', () => {
      applyChoice({
        style: styleKey,
        type: undefined,
        size: undefined,
        lead: undefined,
        wide: undefined,
        even: undefined,
        spaced: undefined,
        endnotes: undefined,
        head: undefined,
        hyphens: undefined,
        lining: undefined,
      });
    });
    const defBtn = actions.createEl('button', { cls: 'folio-btn', text: 'Set as default', attr: { type: 'button' } });
    defBtn.addEventListener('click', () => {
      saveSettingsState({ defaultStyle: styleKey || 'auto' });
      this.engine.settings.defaultStyle = styleKey || 'auto';
      new Notice(`Default style set to ${STYLE_LABELS[styleKey] || styleKey}.`);
    });

    this.drawerBody.createDiv({ cls: 'folio-status' });
  }

  private renderPaperDrawer(): void {
    this.drawerTitle.setText('Paper & binding');
    this.drawerBody.empty();
    const meta = this.engine.currentMeta;
    if (!meta) {
      this.drawerBody.createDiv({ cls: 'folio-empty-note', text: 'Open a Markdown note to customize paper & binding.' });
      return;
    }

    const r = this.engine.paperFor(meta);
    const s = fullSettings(meta.paper || (meta.text && meta.text.sheet) || this.engine.libraryPaper);
    const binding: BindingKind = meta.look?.material || 'cloth';

    this.drawerBody.createDiv({ cls: 'folio-sec-label', text: 'Paper stock' });
    const paperGrid = this.drawerBody.createDiv({ cls: 'folio-papers-grid', attr: { role: 'radiogroup', 'aria-label': 'Paper' } });
    const skinIdx = (SKIN_TILES as readonly string[]).indexOf(s.type);
    const paperKeys = skinIdx >= 0 && !PAPER_ORDER.includes(s.type) ? [s.type, ...PAPER_ORDER] : PAPER_ORDER;
    for (const k of paperKeys) {
      const def = PAPER_TYPES[k];
      if (!def) continue;
      const btn = paperGrid.createEl('button', {
        cls: 'folio-paper-btn',
        attr: { type: 'button', role: 'radio', 'aria-checked': String(s.type === k) },
      });
      const pic = btn.createSpan({ cls: 'folio-pic' });
      const pIdx = PAPER_ORDER.indexOf(k);
      if (pIdx >= 0) {
        applySpriteTile(pic, 'papers', pIdx, PAPER_ORDER.length);
      } else {
        const sIdx = (SKIN_TILES as readonly string[]).indexOf(k);
        if (sIdx >= 0) applySpriteTile(pic, 'skins', sIdx, SKIN_TILES.length, { autoHeight: true });
      }
      btn.createEl('small', { text: def.label });
      btn.addEventListener('click', () => {
        this.engine.setPaper({ type: k, gsm: undefined, surface: undefined, sheen: undefined, shade: undefined });
        this.renderPaperDrawer();
      });
    }

    this.drawerBody.createDiv({ cls: 'folio-status', text: describeWeight(r) });

    const paperSliders: Array<['gsm' | 'surface' | 'sheen' | 'shade' | 'age' | 'wear', string, number, number, number]> = [
      ['gsm', 'Weight', 20, 300, 2],
      ['surface', 'Tooth', 0, 1, 0.02],
      ['sheen', 'Sheen', 0, 1, 0.02],
      ['shade', 'Shade', 0, 1, 0.02],
      ['age', 'Age', 0, 1, 0.02],
      ['wear', 'Wear', 0, 1, 0.02],
    ];
    for (const [key, label, min, max, step] of paperSliders) {
      const { input: sl, readout } = this.renderSlider(
        this.drawerBody,
        label,
        min,
        max,
        step,
        s[key],
        key === 'gsm' ? { valueText: `${Math.round(s[key])} g` } : undefined,
      );
      sl.addEventListener('input', () => {
        const val = parseFloat(sl.value);
        this.engine.setPaper({ type: s.type, v: 2, [key]: val });
        if (readout && key === 'gsm') readout.setText(`${Math.round(val)} g`);
      });
    }

    this.drawerBody.createDiv({ cls: 'folio-sec-label', text: 'Binding' });
    const bindRow = this.drawerBody.createDiv({ cls: 'folio-bindings-row', attr: { role: 'radiogroup', 'aria-label': 'Binding' } });
    const clothHex = meta.look?.cloth || '#6b2238';
    for (const [kind, label] of [
      ['cloth', 'Cloth'],
      ['leather', 'Leather'],
    ] as Array<[BindingKind, string]>) {
      const btn = bindRow.createEl('button', {
        cls: 'folio-binding-btn',
        attr: { type: 'button', role: 'radio', title: label, 'aria-label': label, 'aria-checked': String(binding === kind) },
      });
      const swatch = btn.createSpan({ cls: 'folio-cloth' });
      applyBindingSwatch(swatch, kind, clothHex);
      btn.createEl('small', { text: label });
      btn.addEventListener('click', () => {
        this.engine.setBindingMaterial(kind);
        this.renderPaperDrawer();
      });
    }

    this.drawerBody.createDiv({ cls: 'folio-sec-label', text: 'Cover color' });
    const swatches = this.drawerBody.createDiv({ cls: 'folio-swatches' });
    for (const hex of CLOTHS) {
      const active = (meta.look?.cloth || '').toLowerCase() === hex.toLowerCase();
      const dot = swatches.createEl('button', {
        cls: `folio-cloth-dot${active ? ' is-active' : ''}`,
        attr: { type: 'button', title: CLOTH_NAMES[hex] || hex },
      });
      dot.setCssProps({ '--folio-swatch': hex });
      dot.addEventListener('click', () => {
        this.engine.setCoverColor(hex);
        this.renderPaperDrawer();
      });
    }

    const actions = this.drawerBody.createDiv({ cls: 'folio-row folio-actions' });
    const resetBtn = actions.createEl('button', { cls: 'folio-btn', text: 'Use default paper', attr: { type: 'button' } });
    resetBtn.addEventListener('click', () => {
      this.engine.setPaper(null);
      this.renderPaperDrawer();
    });
    const saveBtn = actions.createEl('button', { cls: 'folio-btn', text: 'Save as default', attr: { type: 'button' } });
    saveBtn.addEventListener('click', () => {
      this.engine.setLibraryPaper({ ...s });
      new Notice(`Default paper saved (${PAPER_TYPES[s.type].label}).`);
    });
  }

  dispose(): void {
    if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    if (this.placePickedRaf) {
      window.cancelAnimationFrame(this.placePickedRaf);
      this.placePickedRaf = 0;
    }
  }
}
