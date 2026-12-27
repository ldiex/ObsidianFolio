// Scoped UI overlay rendered exclusively inside `.folio-book-root`.
// Zero document.body mutations, zero global IDs, full support for reading controls,
// style/typography switching, paper & binding controls, lighting & wall popover,
// contents/bookmarks/highlights drawer, in-book search, word selection, and progress overlay.

import { Notice } from 'obsidian';
import { clamp } from '../folio/js/anim.js';
import { LIGHTS, DIM } from '../folio/js/lighting.js';
import { PAPER_ORDER, PAPER_TYPES, fullSettings, describeWeight } from '../folio/js/paper.js';
import { WALLS } from '../folio/js/palette.js';
import { CLOTHS, CLOTH_NAMES } from '../folio/js/textures.js';
import { CURIOS, START, STEPS, STYLES, TYPES, lookFor } from '../folio/js/type/styles.js';
import { flagsOf } from '../folio/js/markers.js';
import { wordsUnder } from '../folio/js/words.js';
import { saveSettingsState, putBook } from './plugin-store';
import type { BookEngine } from './book-engine';
import type { BindingKind, WallTheme } from './types';

const ICONS = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
  toc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  md: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4V3z"/></svg>',
  type: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h16v3M12 4v16M9 20h6"/></svg>',
  paper: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>',
  lamp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2h6c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>',
  loupe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M11 8v6M8 11h6"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>',
  eraser: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20H7L3 16c-.8-.8-.8-2 0-2.8L13.8 2.4c.8-.8 2-.8 2.8 0l5 5c.8.8.8 2 0 2.8L12 20"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  returnSpot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9"/><path d="M3 3v6h6"/></svg>',
};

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
const SWITCHES: Array<[string, string]> = [
  ['even', 'Even right edge'],
  ['spaced', 'Space between paragraphs'],
  ['endnotes', 'Notes at the end'],
  ['head', 'Title on every page'],
  ['hyphens', 'Divide words'],
  ['lining', 'Equal-height figures'],
];

const esc = (s: string) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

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
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private candleMinutes = 25;
  private outline: Array<{ title: string; page: number | null; depth: number }> = [];
  private draftChoice: Record<string, any> = {};

  constructor(engine: BookEngine) {
    this.engine = engine;
    this.root = engine.hostEl;
    this.buildDOM();
    this.bindDOM();
  }

  private buildDOM(): void {
    const el = (tag: string, cls: string, html = '') => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (html) n.innerHTML = html;
      return n;
    };

    // Top bar
    this.bar = el('header', 'folio-bar');
    const leftCap = el('div', 'folio-cap');
    this.backBtn = el('button', 'folio-ib', ICONS.back) as HTMLButtonElement;
    this.backBtn.title = 'Back to previous note (Alt+←)';
    this.backBtn.hidden = true;
    const tocBtn = el('button', 'folio-ib', ICONS.toc) as HTMLButtonElement;
    tocBtn.title = 'Contents, bookmarks & highlights';
    const searchBtn = el('button', 'folio-ib', ICONS.search) as HTMLButtonElement;
    searchBtn.title = 'Search in book (Ctrl+F / /)';
    leftCap.append(this.backBtn, tocBtn, searchBtn);

    this.titleBtn = el('button', 'folio-title', '') as HTMLButtonElement;
    this.titleBtn.title = 'Contents, bookmarks & highlights';

    const rightCap = el('div', 'folio-cap');
    const mdBtn = el('button', 'folio-ib', ICONS.md) as HTMLButtonElement;
    mdBtn.title = 'Open source Markdown';
    this.bookmarkBtn = el('button', 'folio-ib', ICONS.flag) as HTMLButtonElement;
    this.bookmarkBtn.title = 'Toggle bookmark (B)';
    const typeBtn = el('button', 'folio-ib', ICONS.type) as HTMLButtonElement;
    typeBtn.title = 'Book style & typography';
    const paperBtn = el('button', 'folio-ib', ICONS.paper) as HTMLButtonElement;
    paperBtn.title = 'Paper & binding';
    this.lightBtn = el('button', 'folio-ib folio-light-btn', `${ICONS.lamp}<span class="folio-light-time"></span>`) as HTMLButtonElement;
    this.lightBtn.title = 'Light & room (L)';
    this.lightTime = this.lightBtn.querySelector('.folio-light-time')!;
    rightCap.append(mdBtn, this.bookmarkBtn, typeBtn, paperBtn, this.lightBtn);
    this.bar.append(leftCap, this.titleBtn, rightCap);

    // Search bar
    this.finder = el('div', 'folio-finder');
    this.finder.hidden = true;
    this.finder.innerHTML = `
      <input type="text" class="folio-find-input" placeholder="Search in book…" autocomplete="off" />
      <span class="folio-find-count"></span>
      <button type="button" class="folio-ib" data-act="prev" title="Previous">${ICONS.back}</button>
      <button type="button" class="folio-ib" data-act="next" title="Next">${ICONS.next}</button>
      <button type="button" class="folio-ib" data-act="close" title="Close">${ICONS.close}</button>
    `;
    this.findInput = this.finder.querySelector('.folio-find-input')!;
    this.findCount = this.finder.querySelector('.folio-find-count')!;

    // Bottom tray
    this.tray = el('nav', 'folio-tray');
    const pagesGrp = el('div', 'folio-tray-grp');
    this.fingerBtn = el('button', 'folio-ib folio-finger', ICONS.returnSpot) as HTMLButtonElement;
    this.fingerBtn.hidden = true;
    this.fingerBtn.title = 'Return to previous reading spot (R)';
    this.prevBtn = el('button', 'folio-ib', ICONS.back) as HTMLButtonElement;
    this.prevBtn.title = 'Previous page (←)';
    this.pagesBtn = el('button', 'folio-pages', '1–2') as HTMLButtonElement;
    this.pagesBtn.title = 'Go to page';
    this.nextBtn = el('button', 'folio-ib', ICONS.next) as HTMLButtonElement;
    this.nextBtn.title = 'Next page (→)';
    pagesGrp.append(this.fingerBtn, this.prevBtn, this.pagesBtn, this.nextBtn);

    const toolsGrp = el('div', 'folio-tray-grp folio-tools');
    const toolDefs: Array<[string, string, string]> = [
      ['yellow', 'Yellow highlighter (H)', '<span class="folio-swatch-dot" style="background:#f4e400"></span>'],
      ['pink', 'Pink highlighter', '<span class="folio-swatch-dot" style="background:#ff5fa8"></span>'],
      ['pen', 'Pen (P)', ICONS.pen],
      ['pencil', 'Pencil (G)', ICONS.pencil],
      ['eraser', 'Eraser (E)', ICONS.eraser],
    ];
    for (const [id, title, icon] of toolDefs) {
      const btn = el('button', 'folio-ib folio-tool-btn', icon) as HTMLButtonElement;
      btn.dataset.tool = id;
      btn.title = title;
      btn.setAttribute('aria-pressed', 'false');
      this.toolBtns.set(id, btn);
      toolsGrp.appendChild(btn);
    }

    const moreGrp = el('div', 'folio-tray-grp');
    this.undoBtn = el('button', 'folio-ib', ICONS.undo) as HTMLButtonElement;
    this.undoBtn.title = 'Undo (Ctrl+Z)';
    this.undoBtn.disabled = true;
    this.redoBtn = el('button', 'folio-ib', ICONS.redo) as HTMLButtonElement;
    this.redoBtn.title = 'Redo (Ctrl+Y)';
    this.redoBtn.disabled = true;
    this.magBtn = el('button', 'folio-ib', ICONS.loupe) as HTMLButtonElement;
    this.magBtn.title = 'Reading glass (M)';
    this.magBtn.setAttribute('aria-pressed', 'false');
    moreGrp.append(this.undoBtn, this.redoBtn, this.magBtn);
    this.tray.append(pagesGrp, toolsGrp, moreGrp);

    // Popovers
    this.lightPop = el('div', 'folio-pop folio-light-pop');
    this.lightPop.hidden = true;

    this.gotoPop = el('div', 'folio-pop folio-goto-pop');
    this.gotoPop.hidden = true;
    this.gotoPop.innerHTML = `
      <input type="range" class="folio-goto-range" min="1" max="2" value="1" />
      <div class="folio-goto-row">
        <input type="text" class="folio-goto-num" inputmode="numeric" autocomplete="off" />
        <span class="folio-goto-of"></span>
      </div>
    `;

    this.pickedPop = el('div', 'folio-pop folio-picked');
    this.pickedPop.hidden = true;
    this.pickedPop.innerHTML = `
      <button type="button" class="folio-ib" data-act="copy" title="Copy">${ICONS.copy}</button>
      <button type="button" class="folio-ib" data-mark="yellow" title="Highlight yellow"><span class="folio-swatch-dot" style="background:#f4e400"></span></button>
      <button type="button" class="folio-ib" data-mark="pink" title="Highlight pink"><span class="folio-swatch-dot" style="background:#ff5fa8"></span></button>
      <button type="button" class="folio-ib" data-act="find" title="Find in book">${ICONS.search}</button>
    `;

    // Side drawer (Contents / Style / Paper)
    this.drawer = el('aside', 'folio-drawer');
    this.drawer.hidden = true;
    this.drawer.innerHTML = `
      <div class="folio-drawer-head">
        <h3 class="folio-drawer-title"></h3>
        <button type="button" class="folio-ib folio-drawer-close" title="Close">${ICONS.close}</button>
      </div>
      <div class="folio-drawer-body"></div>
    `;
    this.drawerTitle = this.drawer.querySelector('.folio-drawer-title')!;
    this.drawerBody = this.drawer.querySelector('.folio-drawer-body')!;

    // Link tooltip, toast, loading overlay
    this.linkTip = el('div', 'folio-link-tip');
    this.linkTip.hidden = true;

    this.toastEl = el('div', 'folio-toast');
    this.toastEl.hidden = true;

    this.loadingEl = el('div', 'folio-loading');
    this.loadingEl.hidden = true;
    this.loadingEl.innerHTML = `
      <div class="folio-loading-card">
        <div class="folio-loading-label">Typesetting…</div>
        <div class="folio-loading-title"></div>
        <div class="folio-loading-bar"><div class="folio-loading-fill"></div></div>
      </div>
    `;
    this.loadingTitle = this.loadingEl.querySelector('.folio-loading-title')!;
    this.loadingFill = this.loadingEl.querySelector('.folio-loading-fill')!;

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

    this.root.append(
      this.bar,
      this.finder,
      this.tray,
      this.lightPop,
      this.gotoPop,
      this.pickedPop,
      this.drawer,
      this.linkTip,
      this.toastEl,
      this.loadingEl,
    );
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

    this.drawer.querySelector('.folio-drawer-close')!.addEventListener('click', () => this.closeDrawer());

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
    let searchT: ReturnType<typeof setTimeout> | null = null;
    this.findInput.addEventListener('input', () => {
      if (searchT) clearTimeout(searchT);
      searchT = setTimeout(() => {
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
        if (!r().search || r().search.q !== q) r().lookFor(q);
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
    const range = this.gotoPop.querySelector('.folio-goto-range') as HTMLInputElement;
    const num = this.gotoPop.querySelector('.folio-goto-num') as HTMLInputElement;
    range.addEventListener('input', () => {
      num.value = r().pageName(+range.value);
    });
    range.addEventListener('change', () => {
      this.closePopovers();
      r().goToPage(+range.value);
    });
    num.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const p = r().nums?.page(num.value.trim(), +range.value) || parseInt(num.value, 10);
        if (Number.isFinite(p) && p > 0) {
          this.closePopovers();
          r().goToPage(p);
        }
      } else if (e.key === 'Escape') {
        this.closePopovers();
      }
    });

    // Word selection popover
    this.pickedPop.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      const act = btn.dataset.act;
      const mark = btn.dataset.mark;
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
      }
    });
  }

  // ------------------------------------------------------------------ Reader host UI interface
  setTheme(theme: WallTheme): void {
    this.root.dataset.theme = theme;
  }

  setBookTitle(title: string): void {
    this.titleBtn.textContent = title || 'Untitled';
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
    this.loadingTitle.textContent = title;
    const pct = Math.round(clamp(fraction, 0.03, 1) * 100);
    this.loadingFill.style.width = `${pct}%`;
  }

  hideLoading(): void {
    this.loadingEl.hidden = true;
  }

  setReading(_on: boolean, _reader?: any): void {
    this.root.dataset.mode = 'reading';
    this.pokeChrome();
  }

  onOpened(): void {
    this.pokeChrome();
  }

  onOutline(o: Array<{ title: string; page: number | null; depth: number }>): void {
    this.outline = Array.isArray(o) ? o : [];
    if (this.drawerMode === 'toc' && this.tocTab === 'outline') this.renderTocDrawer();
  }

  onText(): void {
    if (this.drawerMode === 'toc' && this.tocTab === 'highlights') this.renderTocDrawer();
  }

  updateReaderBar(s: any): void {
    const label = s.right ? `${s.left ?? ''}–${s.right}` : `${s.left ?? ''}`;
    this.pagesBtn.textContent = label || String(s.pages || 1);
    this.prevBtn.disabled = !s.canPrev;
    this.nextBtn.disabled = !s.canNext;
    this.bookmarkBtn.setAttribute('aria-pressed', String(!!s.bookmarked));
    this.bookmarkBtn.classList.toggle('is-active', !!s.bookmarked);
    this.undoBtn.disabled = !s.undo;
    this.redoBtn.disabled = !s.redo;
    for (const [tool, btn] of this.toolBtns) {
      const on = s.tool === tool;
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('is-active', on);
    }
  }

  syncMagnifier(on: boolean): void {
    this.magBtn.setAttribute('aria-pressed', String(on));
    this.magBtn.classList.toggle('is-active', on);
  }

  setFinger(label: string | null): void {
    this.fingerBtn.hidden = !label;
    if (label) this.fingerBtn.title = `Return to p. ${label} (R)`;
  }

  pokeChrome(ms = 3400): void {
    this.chromeHidden = false;
    this.bar.classList.remove('is-faded');
    this.tray.classList.remove('is-faded');
    if (this.hideTimer) clearTimeout(this.hideTimer);
    if (!this.chromeHover && !this.drawerMode && !this.popMode && this.finder.hidden) {
      this.hideTimer = setTimeout(() => {
        if (!this.chromeHover && !this.drawerMode && !this.popMode && this.finder.hidden && !this.engine.reader?.tool) {
          this.chromeHidden = true;
          this.bar.classList.add('is-faded');
          this.tray.classList.add('is-faded');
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
      this.bar.classList.add('is-faded');
      this.tray.classList.add('is-faded');
    }
  }

  writing(): void {
    if (!this.drawerMode && !this.popMode) {
      this.chromeHidden = false;
      this.bar.classList.remove('is-faded');
      this.tray.classList.remove('is-faded');
    }
  }

  nudge(side: 'start' | 'end'): void {
    this.root.classList.remove('folio-nudge-start', 'folio-nudge-end');
    void this.root.offsetWidth;
    this.root.classList.add(side === 'start' ? 'folio-nudge-start' : 'folio-nudge-end');
    setTimeout(() => this.root.classList.remove('folio-nudge-start', 'folio-nudge-end'), 260);
  }

  toast(msg: string, ms = 2400): void {
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    this.toastEl.classList.add('is-shown');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.hideToast(), ms);
  }

  hideToast(): void {
    this.toastEl.classList.remove('is-shown');
    this.toastEl.hidden = true;
  }

  showLinkTip(info: any, x: number, y: number): void {
    if (!info) return this.hideLinkTip();
    this.linkTip.textContent = info.kind === 'wiki' ? info.label : info.url;
    this.linkTip.classList.toggle('is-missing', info.kind === 'wiki' && info.found === false);
    this.linkTip.hidden = false;
    const w = this.linkTip.offsetWidth || 180;
    const h = this.linkTip.offsetHeight || 28;
    const px = Math.round(clamp(x + 12, 8, Math.max(8, this.engine.width - w - 8)));
    const py = Math.round(clamp(y + 16, 8, Math.max(8, this.engine.height - h - 8)));
    this.linkTip.style.transform = `translate(${px}px, ${py}px)`;
  }

  hideLinkTip(): void {
    this.linkTip.hidden = true;
  }

  toggleInkPop(_force?: boolean): void {
    // Minimal MVP uses tray tool swatches directly.
  }

  // ------------------------------------------------------------------ picked word popover
  showPicked(): void {
    this.pickedPop.hidden = false;
    this.placePicked();
  }

  hidePicked(): void {
    this.pickedPop.hidden = true;
  }

  placePicked(): void {
    if (this.pickedPop.hidden) return;
    const box = this.engine.reader?.pickedBox?.();
    if (!box) return;
    const w = this.pickedPop.offsetWidth || 160;
    const h = this.pickedPop.offsetHeight || 40;
    const cx = (box.l + box.r) / 2 - w / 2;
    const top = box.t - h - 10;
    const py = top >= 48 ? top : box.b + 10;
    this.pickedPop.style.left = `${Math.round(clamp(cx, 8, Math.max(8, this.engine.width - w - 8)))}px`;
    this.pickedPop.style.top = `${Math.round(clamp(py, 8, Math.max(8, this.engine.height - h - 8)))}px`;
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
      this.findCount.textContent = '';
      return;
    }
    this.findCount.textContent = s.hits.length ? `${Math.max(1, s.at + 1)} / ${s.hits.length}` : '0';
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
    if (this.popMode === 'light' && !this.lightPop.hidden) {
      this.lightPop.style.top = '52px';
      this.lightPop.style.right = '12px';
      this.lightPop.style.bottom = 'auto';
      this.lightPop.style.left = 'auto';
    }
    if (this.popMode === 'goto' && !this.gotoPop.hidden) {
      this.gotoPop.style.bottom = '84px';
      this.gotoPop.style.left = `${Math.round(clamp(this.engine.width / 2 - 120, 10, Math.max(10, this.engine.width - 250)))}px`;
      this.gotoPop.style.top = 'auto';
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
    const range = this.gotoPop.querySelector('.folio-goto-range') as HTMLInputElement;
    const num = this.gotoPop.querySelector('.folio-goto-num') as HTMLInputElement;
    const of = this.gotoPop.querySelector('.folio-goto-of') as HTMLElement;
    const cur = r.pageHere();
    range.min = '1';
    range.max = String(r.d.pages);
    range.value = String(cur);
    num.value = r.pageName(cur);
    of.textContent = `/ ${r.d.pages}`;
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

  syncLight(L: any): void {
    if (!L) return;
    const c = L.candleLit;
    const on = !!(L.room || c);
    this.lightBtn.classList.toggle('is-active', on);
    this.lightTime.textContent = c ? `${Math.ceil(c.remaining / 60)}′` : '';
    const left = this.lightPop.querySelector('.folio-candle-left');
    if (left && c) {
      const t = c.remaining;
      left.textContent = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    }
  }

  private renderLightPop(): void {
    const L = this.engine.lighting;
    const id = L.isOn(L.choice) ? L.choice : null;
    const D = id ? (LIGHTS as any)[id] : null;
    const s = id ? L.settings(id) : null;
    const side = id ? L.sideOf(id) : 1;

    const lightsHtml = Object.keys(LIGHTS)
      .map((k) => {
        const label = (LIGHTS as any)[k].label;
        const active = L.isOn(k);
        return `<button type="button" class="folio-chip ${active ? 'is-active' : ''}" data-light="${k}">${esc(label)}</button>`;
      })
      .join('');

    let controlsHtml = '';
    if (!id) {
      controlsHtml = `
        <label class="folio-sl"><span>Daylight</span><input type="range" data-day="1" min="${DIM[0]}" max="${DIM[1]}" step="0.02" value="${L.daylight}"></label>
      `;
    } else if (D && s) {
      controlsHtml += `<label class="folio-sl"><span>Brightness</span><input type="range" data-lk="brightness" min="${D.brightness[0]}" max="${D.brightness[1]}" step="0.05" value="${s.brightness}"></label>`;
      if (D.warmth) {
        controlsHtml += `<label class="folio-sl"><span>Warmth</span><input type="range" data-lk="warmth" min="${D.warmth[0]}" max="${D.warmth[1]}" step="25" value="${s.warmth}"></label>`;
      }
      if (D.time) {
        controlsHtml += `<label class="folio-sl"><span>Time</span><input type="range" data-lk="time" min="${D.time[0]}" max="${D.time[1]}" step="0.25" value="${s.time}"></label>`;
      }
      if (D.liveliness) {
        controlsHtml += `<label class="folio-sl"><span>Liveliness</span><input type="range" data-lk="liveliness" min="${D.liveliness[0]}" max="${D.liveliness[1]}" step="0.05" value="${s.liveliness}"></label>`;
      }
      if (D.timer) {
        const mins = CANDLE_MINUTES.map(
          (m) => `<button type="button" class="folio-chip ${m === this.candleMinutes ? 'is-active' : ''}" data-min="${m}">${m}m</button>`,
        ).join('');
        controlsHtml += `<div class="folio-row">${mins}<span class="folio-candle-left"></span><button type="button" class="folio-chip" data-more="5">+5</button></div>`;
      }
      controlsHtml += `<div class="folio-row"><button type="button" class="folio-chip ${side < 0 ? 'is-active' : ''}" data-side="-1">Left</button><button type="button" class="folio-chip ${side > 0 ? 'is-active' : ''}" data-side="1">Right</button></div>`;
    }

    const wallHtml = WALLS.map(
      (w) =>
        `<button type="button" class="folio-chip ${this.engine.theme === w.key ? 'is-active' : ''}" data-wall="${w.key}">${esc(w.label === 'The colour of the book' ? 'Book color' : w.label)}</button>`,
    ).join('');

    this.lightPop.innerHTML = `
      <div class="folio-sec-label">Lights</div>
      <div class="folio-grid-chips">${lightsHtml}</div>
      <div class="folio-light-controls">${controlsHtml}</div>
      <div class="folio-row folio-between">
        <span>Dark pages</span>
        <button type="button" class="folio-switch ${L.dark ? 'is-on' : ''}" data-dark="1" aria-pressed="${L.dark}"></button>
      </div>
      <div class="folio-sec-label">Wall</div>
      <div class="folio-row">${wallHtml}</div>
    `;

    this.lightPop.querySelectorAll('[data-light]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = (el as HTMLElement).dataset.light!;
        const turnOff = L.isOn(key) && L.choice === key;
        L.setChoice(key);
        if ((LIGHTS as any)[key].timer) {
          if (turnOff) L.snuffCandle();
          else if (!L.candleLit) L.lightCandle(this.candleMinutes);
        } else {
          L.toggle(key, !turnOff);
        }
        this.syncLight(L);
        this.renderLightPop();
      });
    });

    this.lightPop.querySelector('[data-day]')?.addEventListener('input', (e) => {
      L.daylight = parseFloat((e.target as HTMLInputElement).value);
    });

    this.lightPop.querySelectorAll('[data-lk]').forEach((el) => {
      el.addEventListener('input', (e) => {
        const k = (el as HTMLElement).dataset.lk!;
        L.set(L.choice, k, parseFloat((e.target as HTMLInputElement).value));
      });
    });

    this.lightPop.querySelectorAll('[data-min]').forEach((el) => {
      el.addEventListener('click', () => {
        this.candleMinutes = parseInt((el as HTMLElement).dataset.min!, 10);
        L.lightCandle(this.candleMinutes);
        this.syncLight(L);
        this.renderLightPop();
      });
    });

    this.lightPop.querySelector('[data-more]')?.addEventListener('click', () => {
      L.addCandleTime(5);
      this.syncLight(L);
    });

    this.lightPop.querySelectorAll('[data-side]').forEach((el) => {
      el.addEventListener('click', () => {
        L.set(L.choice, 'side', parseInt((el as HTMLElement).dataset.side!, 10));
        this.renderLightPop();
      });
    });

    this.lightPop.querySelector('[data-dark]')?.addEventListener('click', () => {
      L.dark = !L.dark;
      this.syncLight(L);
      this.renderLightPop();
    });

    this.lightPop.querySelectorAll('[data-wall]').forEach((el) => {
      el.addEventListener('click', () => {
        this.engine.setWall((el as HTMLElement).dataset.wall as WallTheme);
        this.renderLightPop();
      });
    });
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
    this.drawerTitle.textContent = 'Navigation';
    const meta = this.engine.currentMeta;
    const reader = this.engine.reader;
    const outline = this.outline.length ? this.outline : meta?.outline || [];
    const flags = meta ? flagsOf(meta) : [];

    // Extract text highlights from ink strokes
    const highlights: Array<{ page: number; text: string; color: string }> = [];
    if (reader?.ink?.marks) {
      const pages = [...reader.ink.marks.keys()].sort((a: number, b: number) => a - b);
      for (const page of pages) {
        const strokes = reader.ink.marks.get(page) || [];
        const t = reader.text?.words?.(page);
        for (const s of strokes) {
          if (s.tool !== 'yellow' && s.tool !== 'pink') continue;
          const txt = s.t || (t ? wordsUnder(t, s) : '');
          if (txt && txt.trim()) {
            highlights.push({
              page,
              text: txt.trim(),
              color: s.tool === 'pink' ? '#ff5fa8' : '#f4e400',
            });
          }
        }
      }
    }

    const tabsHtml = `
      <div class="folio-tabs">
        <button type="button" class="folio-tab ${this.tocTab === 'outline' ? 'is-active' : ''}" data-tab="outline">Contents (${outline.length})</button>
        <button type="button" class="folio-tab ${this.tocTab === 'bookmarks' ? 'is-active' : ''}" data-tab="bookmarks">Bookmarks (${flags.length})</button>
        <button type="button" class="folio-tab ${this.tocTab === 'highlights' ? 'is-active' : ''}" data-tab="highlights">Highlights (${highlights.length})</button>
      </div>
    `;

    let listHtml = '';
    if (this.tocTab === 'outline') {
      listHtml = outline.length
        ? outline
            .map(
              (o) =>
                `<button type="button" class="folio-list-item" data-page="${o.page || 1}" style="padding-left:${10 + (o.depth || 0) * 14}px">
                  <span class="folio-item-title">${esc(o.title)}</span>
                  <span class="folio-item-meta">${o.page ? reader.pageName(o.page) : ''}</span>
                </button>`,
            )
            .join('')
        : '<div class="folio-empty-note">No headings detected in this note.</div>';
    } else if (this.tocTab === 'bookmarks') {
      listHtml = flags.length
        ? flags
            .map(
              (f: any) =>
                `<div class="folio-list-row">
                  <button type="button" class="folio-list-item" data-spread="${f.spread}">
                    <span class="folio-item-title">Page ${esc(reader.pageName(f.page || 1))}${meta?.flagNames?.[f.spread] ? ` · ${esc(meta.flagNames[f.spread])}` : ''}</span>
                  </button>
                  <button type="button" class="folio-ib folio-del" data-unflag="${f.spread}" title="Remove">${ICONS.close}</button>
                </div>`,
            )
            .join('')
        : '<div class="folio-empty-note">No bookmarks yet. Press B or click the flag icon to bookmark a spread.</div>';
    } else {
      listHtml = highlights.length
        ? highlights
            .map(
              (h, idx) =>
                `<div class="folio-list-row folio-hl-row">
                  <button type="button" class="folio-list-item" data-page="${h.page}">
                    <span class="folio-hl-bar" style="background:${h.color}"></span>
                    <span class="folio-item-title">${esc(h.text)}</span>
                    <span class="folio-item-meta">p. ${reader.pageName(h.page)}</span>
                  </button>
                  <button type="button" class="folio-ib" data-copy-hl="${idx}" title="Copy">${ICONS.copy}</button>
                </div>`,
            )
            .join('')
        : '<div class="folio-empty-note">No highlights yet. Select text or use a highlighter tool from the bottom tray.</div>';
    }

    this.drawerBody.innerHTML = `${tabsHtml}<div class="folio-list">${listHtml}</div>`;

    this.drawerBody.querySelectorAll('[data-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        this.tocTab = (b as HTMLElement).dataset.tab as any;
        this.renderTocDrawer();
      });
    });

    this.drawerBody.querySelectorAll('[data-page]').forEach((b) => {
      b.addEventListener('click', () => {
        const p = Number((b as HTMLElement).dataset.page);
        if (p > 0) reader.goToPage(p);
      });
    });

    this.drawerBody.querySelectorAll('[data-spread]').forEach((b) => {
      b.addEventListener('click', () => {
        const sp = Number((b as HTMLElement).dataset.spread);
        if (Number.isFinite(sp)) reader.jumpTo(sp);
      });
    });

    this.drawerBody.querySelectorAll('[data-unflag]').forEach((b) => {
      b.addEventListener('click', () => {
        const sp = Number((b as HTMLElement).dataset.unflag);
        if (!meta) return;
        meta.bookmarks = (meta.bookmarks || []).filter((x) => x !== sp);
        if (meta.flagNames) delete meta.flagNames[sp];
        void putBook(meta);
        reader.syncFlags();
        reader.updateBar();
        this.renderTocDrawer();
      });
    });

    this.drawerBody.querySelectorAll('[data-copy-hl]').forEach((b) => {
      b.addEventListener('click', () => {
        const h = highlights[Number((b as HTMLElement).dataset.copyHl)];
        if (h) {
          navigator.clipboard?.writeText(h.text).catch(() => {});
          this.toast('Highlight copied', 1400);
        }
      });
    });
  }

  private renderStyleDrawer(): void {
    this.drawerTitle.textContent = 'Book Style & Type';
    const meta = this.engine.currentMeta;
    if (!meta?.text) {
      this.drawerBody.innerHTML = '<div class="folio-empty-note">Open a Markdown note to customize typesetting.</div>';
      return;
    }

    const c = this.draftChoice;
    const suits = (meta.text.suits || []).filter((k) => (CURIOS as any)[k] && !(CURIOS as any)[k].hidden);
    const storyHint = { lang: meta.text.lang, greek: suits.includes('roll') ? 1 : 0, han: suits.includes('song') };
    const look = lookFor(c, storyHint);
    const isCurio = !(STYLES as any)[c.style];

    const styleChips = Object.keys(STYLES)
      .map(
        (id) =>
          `<button type="button" class="folio-chip ${c.style === id ? 'is-active' : ''}" data-style="${id}">${esc(STYLE_LABELS[id] || id)}</button>`,
      )
      .join('');

    const curioHtml = suits.length
      ? `<div class="folio-sec-label">Historical Curiosities</div><div class="folio-grid-chips">${suits
          .map(
            (id) =>
              `<button type="button" class="folio-chip ${c.style === id ? 'is-active' : ''}" data-style="${id}">${esc(STYLE_LABELS[id] || id)}</button>`,
          )
          .join('')}</div>`
      : '';

    const faceHtml = !isCurio
      ? `<div class="folio-sec-label">Typeface</div><div class="folio-grid-chips">${Object.keys(TYPES)
          .map(
            (k) =>
              `<button type="button" class="folio-chip ${look.type === k ? 'is-active' : ''}" data-face="${k}">${esc((TYPES as any)[k].name)}</button>`,
          )
          .join('')}</div>`
      : '';

    const stepSliders = (
      [
        ['size', 'Size'],
        ['lead', 'Line spacing'],
        ['wide', 'Margins'],
      ] as Array<[string, string]>
    )
      .map(([k, label]) => {
        const val = c[k] ?? (START as any)[k];
        const max = (STEPS as any)[k] - 1;
        return `<label class="folio-sl"><span>${label}</span><input type="range" data-step="${k}" min="0" max="${max}" step="1" value="${val}"></label>`;
      })
      .join('');

    const nowFlags: Record<string, boolean> = {
      even: !!look.justify,
      spaced: !!look.apart,
      endnotes: look.notes === 'end',
      head: look.head !== 'folio' && look.head !== 'none',
      hyphens: !!look.hyphens,
      lining: !!look.lining,
    };

    const switchesHtml = !isCurio
      ? SWITCHES.filter(([k]) => !(k === 'endnotes' && !meta.text.notes) && !(look.han && (k === 'hyphens' || k === 'even')))
          .map(
            ([k, label]) =>
              `<div class="folio-row folio-between"><span>${label}</span><button type="button" class="folio-switch ${nowFlags[k] ? 'is-on' : ''}" data-sw="${k}" aria-pressed="${nowFlags[k]}"></button></div>`,
          )
          .join('')
      : '';

    this.drawerBody.innerHTML = `
      <div class="folio-sec-label">Styles</div>
      <div class="folio-grid-chips">${styleChips}</div>
      ${curioHtml}
      ${faceHtml}
      <div class="folio-sec-label">Proportions</div>
      ${stepSliders}
      ${switchesHtml ? `<div class="folio-sec-label">Details</div>${switchesHtml}` : ''}
      <div class="folio-row folio-actions">
        <button type="button" class="folio-btn" data-act="reset">Reset style</button>
        <button type="button" class="folio-btn" data-act="default">Set as default</button>
      </div>
      <div class="folio-status" data-role="type-status"></div>
    `;

    const applyChoice = (patch: Record<string, any>) => {
      const next: Record<string, any> = { ...this.draftChoice, ...patch };
      for (const k of Object.keys(next)) {
        if (next[k] === undefined || next[k] === (START as any)[k]) delete next[k];
      }
      if (!next.style) next.style = this.draftChoice.style || 'handbook';
      this.draftChoice = next;
      this.renderStyleDrawer();
      const status = this.drawerBody.querySelector('[data-role="type-status"]');
      if (status) status.textContent = 'Re-typesetting…';
      void this.engine.retypesetChoice(next, (f) => {
        const st = this.drawerBody.querySelector('[data-role="type-status"]');
        if (st) st.textContent = `Re-typesetting… ${Math.round(f * 100)}%`;
      }).then(() => {
        if (this.drawerMode === 'style') this.renderStyleDrawer();
      });
    };

    this.drawerBody.querySelectorAll('[data-style]').forEach((b) => {
      b.addEventListener('click', () => {
        const style = (b as HTMLElement).dataset.style!;
        if (style === this.draftChoice.style) return;
        applyChoice({
          style,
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
    });

    this.drawerBody.querySelectorAll('[data-face]').forEach((b) => {
      b.addEventListener('click', () => applyChoice({ type: (b as HTMLElement).dataset.face! }));
    });

    this.drawerBody.querySelectorAll('[data-step]').forEach((el) => {
      el.addEventListener('change', () => {
        const k = (el as HTMLElement).dataset.step!;
        applyChoice({ [k]: +(el as HTMLInputElement).value });
      });
    });

    this.drawerBody.querySelectorAll('[data-sw]').forEach((el) => {
      el.addEventListener('click', () => {
        const k = (el as HTMLElement).dataset.sw!;
        applyChoice({ [k]: !nowFlags[k] });
      });
    });

    this.drawerBody.querySelector('[data-act="reset"]')?.addEventListener('click', () => {
      applyChoice({ style: this.draftChoice.style, type: undefined, size: undefined, lead: undefined, wide: undefined, even: undefined, spaced: undefined, endnotes: undefined, head: undefined, hyphens: undefined, lining: undefined });
    });

    this.drawerBody.querySelector('[data-act="default"]')?.addEventListener('click', () => {
      saveSettingsState({ defaultStyle: this.draftChoice.style || 'auto' });
      this.engine.settings.defaultStyle = this.draftChoice.style || 'auto';
      new Notice(`Default style set to ${STYLE_LABELS[this.draftChoice.style] || this.draftChoice.style}.`);
    });
  }

  private renderPaperDrawer(): void {
    this.drawerTitle.textContent = 'Paper & Binding';
    const meta = this.engine.currentMeta;
    if (!meta) {
      this.drawerBody.innerHTML = '<div class="folio-empty-note">Open a Markdown note to customize paper & binding.</div>';
      return;
    }

    const r = this.engine.paperFor(meta);
    const s = fullSettings(meta.paper || (meta.text && meta.text.sheet) || this.engine.libraryPaper);
    const binding = (meta.look?.material || 'cloth') as BindingKind;

    const paperChips = PAPER_ORDER.map(
      (k) => `<button type="button" class="folio-chip ${s.type === k ? 'is-active' : ''}" data-paper="${k}">${esc((PAPER_TYPES as any)[k].label)}</button>`,
    ).join('');

    const clothDots = CLOTHS.map((hex) => {
      const active = (meta.look?.cloth || '').toLowerCase() === hex.toLowerCase();
      return `<button type="button" class="folio-cloth-dot ${active ? 'is-active' : ''}" data-cloth="${hex}" title="${esc((CLOTH_NAMES as any)[hex] || hex)}" style="background:${hex}"></button>`;
    }).join('');

    this.drawerBody.innerHTML = `
      <div class="folio-sec-label">Paper stock</div>
      <div class="folio-grid-chips">${paperChips}</div>
      <div class="folio-status">${esc(describeWeight(r))}</div>
      <label class="folio-sl"><span>Weight</span><input type="range" data-pk="gsm" min="20" max="300" step="2" value="${s.gsm}"></label>
      <label class="folio-sl"><span>Surface</span><input type="range" data-pk="surface" min="0" max="1" step="0.02" value="${s.surface}"></label>
      <label class="folio-sl"><span>Sheen</span><input type="range" data-pk="sheen" min="0" max="1" step="0.02" value="${s.sheen}"></label>
      <label class="folio-sl"><span>Shade</span><input type="range" data-pk="shade" min="0" max="1" step="0.02" value="${s.shade}"></label>
      <label class="folio-sl"><span>Age</span><input type="range" data-pk="age" min="0" max="1" step="0.02" value="${s.age}"></label>
      <label class="folio-sl"><span>Wear</span><input type="range" data-pk="wear" min="0" max="1" step="0.02" value="${s.wear}"></label>
      <div class="folio-sec-label">Binding</div>
      <div class="folio-row">
        <button type="button" class="folio-chip ${binding === 'cloth' ? 'is-active' : ''}" data-binding="cloth">Cloth</button>
        <button type="button" class="folio-chip ${binding === 'leather' ? 'is-active' : ''}" data-binding="leather">Leather</button>
      </div>
      <div class="folio-sec-label">Cover color</div>
      <div class="folio-swatches">${clothDots}</div>
      <div class="folio-row folio-actions">
        <button type="button" class="folio-btn" data-act="paper-reset">Use default paper</button>
        <button type="button" class="folio-btn" data-act="paper-default">Save as default</button>
      </div>
    `;

    this.drawerBody.querySelectorAll('[data-paper]').forEach((b) => {
      b.addEventListener('click', () => {
        const type = (b as HTMLElement).dataset.paper!;
        this.engine.setPaper({ type, gsm: undefined, surface: undefined, sheen: undefined, shade: undefined });
        this.renderPaperDrawer();
      });
    });

    this.drawerBody.querySelectorAll('[data-pk]').forEach((el) => {
      el.addEventListener('input', () => {
        const k = (el as HTMLElement).dataset.pk!;
        const v = parseFloat((el as HTMLInputElement).value);
        this.engine.setPaper({ type: s.type, v: 2, [k]: v });
      });
    });

    this.drawerBody.querySelectorAll('[data-binding]').forEach((b) => {
      b.addEventListener('click', () => {
        this.engine.setBindingMaterial((b as HTMLElement).dataset.binding as BindingKind);
        this.renderPaperDrawer();
      });
    });

    this.drawerBody.querySelectorAll('[data-cloth]').forEach((b) => {
      b.addEventListener('click', () => {
        this.engine.setCoverColor((b as HTMLElement).dataset.cloth!);
        this.renderPaperDrawer();
      });
    });

    this.drawerBody.querySelector('[data-act="paper-reset"]')?.addEventListener('click', () => {
      this.engine.setPaper(null);
      this.renderPaperDrawer();
    });

    this.drawerBody.querySelector('[data-act="paper-default"]')?.addEventListener('click', () => {
      this.engine.setLibraryPaper({ ...s });
      new Notice(`Default paper saved (${(PAPER_TYPES as any)[s.type].label}).`);
    });
  }

  dispose(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }
}
