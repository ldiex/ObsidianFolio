import { MarkdownView, Notice, Plugin, TFile, type WorkspaceLeaf } from 'obsidian';
import { PluginAssetRuntime } from './asset-loader';
import { FolioBookView, VIEW_TYPE_FOLIO_BOOK } from './book-view';
import { flushStore, initPluginStore, renameNote, resetPrefStorage, saveSettingsState } from './plugin-store';
import { FolioSettingTab } from './settings-tab';
import { DEFAULT_SETTINGS, type FolioPluginSettings } from './types';

const HEADER_BTN_ATTR = 'data-folio-open-btn';

export default class FolioBookReaderPlugin extends Plugin {
  settings: FolioPluginSettings = { ...DEFAULT_SETTINGS };
  private runtime: PluginAssetRuntime | null = null;
  private runtimeReady: Promise<void> | null = null;

  async onload(): Promise<void> {
    const persisted = await initPluginStore({
      loadData: () => this.loadData(),
      saveData: (data) => this.saveData(data),
    });
    this.settings = persisted.settings;

    this.runtime = new PluginAssetRuntime(this.app, this.manifest);
    this.registerView(VIEW_TYPE_FOLIO_BOOK, (leaf) => new FolioBookView(leaf, this));

    this.addRibbonIcon('book-open', 'Open current note as physical book', () => {
      const file = this.app.workspace.getActiveFile();
      if (file && this.isMarkdown(file)) {
        void this.openFileInFolio(file, false);
      } else {
        new Notice('Open a Markdown note first.');
      }
    });

    this.addCommand({
      id: 'open-current-note',
      name: 'Open current note as physical book',
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || !this.isMarkdown(file)) return false;
        if (!checking) void this.openFileInFolio(file, false);
        return true;
      },
    });

    this.addCommand({
      id: 'open-current-note-split',
      name: 'Open current note as physical book (split right)',
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || !this.isMarkdown(file)) return false;
        if (!checking) void this.openFileInFolio(file, true);
        return true;
      },
    });

    this.addCommand({
      id: 'toggle-book-view',
      name: 'Toggle between Markdown and physical book view',
      callback: () => {
        const activeFolio = this.app.workspace.getActiveViewOfType(FolioBookView);
        if (activeFolio) {
          const target = activeFolio.engine?.currentFile || activeFolio.file;
          if (target) void this.openMarkdownSplit(target);
          return;
        }
        const file = this.app.workspace.getActiveFile();
        if (file && this.isMarkdown(file)) void this.openFileInFolio(file, false);
        else new Notice('Open a Markdown note first.');
      },
    });

    // Context menus
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (file instanceof TFile && this.isMarkdown(file)) {
          menu.addItem((item) => {
            item
              .setTitle('Open as physical book')
              .setIcon('book-open')
              .onClick(() => void this.openFileInFolio(file, false));
          });
        }
      }),
    );

    this.registerEvent(
      this.app.workspace.on('editor-menu', (menu, _editor, view) => {
        const file = view?.file;
        if (file instanceof TFile && this.isMarkdown(file)) {
          menu.addItem((item) => {
            item
              .setTitle('Open as physical book')
              .setIcon('book-open')
              .onClick(() => void this.openFileInFolio(file, true));
          });
        }
      }),
    );

    // Vault sync: live reload & rename migration
    this.registerEvent(
      this.app.vault.on('modify', (file) => {
        if (file instanceof TFile && this.isMarkdown(file)) {
          for (const view of this.getFolioViews()) view.notifyFileModified(file);
        }
      }),
    );

    this.registerEvent(
      this.app.vault.on('rename', (file, oldPath) => {
        if (file instanceof TFile && this.isMarkdown(file)) {
          void renameNote(oldPath, file.path);
          for (const view of this.getFolioViews()) view.notifyFileRenamed(file, oldPath);
        }
      }),
    );

    // One-click header button on Markdown views
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', () => {
        this.injectMarkdownHeaderButtons();
      }),
    );
    this.registerEvent(
      this.app.workspace.on('layout-change', () => {
        this.injectMarkdownHeaderButtons();
      }),
    );

    this.addSettingTab(new FolioSettingTab(this.app, this));

    // Attach to already-open Markdown views once workspace is ready
    this.app.workspace.onLayoutReady(() => {
      this.injectMarkdownHeaderButtons();
    });
  }

  async ensureRuntimeReady(): Promise<void> {
    if (!this.runtime) return;
    if (this.runtimeReady === null) {
      this.runtimeReady = this.runtime.init();
      this.runtimeReady.catch(() => {
        this.runtimeReady = null;
      });
    }
    await this.runtimeReady;
  }

  async clearAssetCache(): Promise<void> {
    await this.runtime?.clearAssetCache();
  }

  private isMarkdown(file: TFile): boolean {
    return /\.(?:md|markdown)$/i.test(file.name);
  }

  private getFolioViews(): FolioBookView[] {
    const out: FolioBookView[] = [];
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_FOLIO_BOOK)) {
      if (leaf.view instanceof FolioBookView) out.push(leaf.view);
    }
    return out;
  }

  private injectMarkdownHeaderButtons(): void {
    const leaves = this.app.workspace.getLeavesOfType('markdown');
    for (const leaf of leaves) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) continue;
      const container = (view as unknown as { containerEl?: HTMLElement }).containerEl;
      if (!container) continue;
      const actions = container.querySelector('.view-actions');
      if (!actions || actions.querySelector(`[${HEADER_BTN_ATTR}]`)) continue;

      const btn = view.addAction('book-marked', 'Open as physical book', () => {
        const f = view.file;
        if (f && this.isMarkdown(f)) void this.openFileInFolio(f, true);
      });
      if (btn) btn.setAttribute(HEADER_BTN_ATTR, '1');
    }
  }

  async openFileInFolio(file: TFile, splitRight = false): Promise<void> {
    await this.ensureRuntimeReady();

    // Reuse an existing Folio Book View leaf so only one WebGL context & shared uniform set runs at a time.
    let leaf: WorkspaceLeaf | null = this.app.workspace.getLeavesOfType(VIEW_TYPE_FOLIO_BOOK)[0] || null;
    if (!leaf) {
      leaf = splitRight
        ? this.app.workspace.getLeaf('split', 'vertical')
        : this.app.workspace.getLeaf('tab');
    }
    await leaf.setViewState({
      type: VIEW_TYPE_FOLIO_BOOK,
      active: true,
      state: { filePath: file.path },
    });
    await this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof FolioBookView && leaf.view.engine?.currentFile?.path !== file.path) {
      await leaf.view.openNote(file);
    }
  }

  async openMarkdownSplit(file: TFile): Promise<void> {
    const mdLeaves = this.app.workspace.getLeavesOfType('markdown');
    const existing = mdLeaves.find((l) => (l.view as MarkdownView)?.file?.path === file.path);
    if (existing) {
      await this.app.workspace.revealLeaf(existing);
      return;
    }
    const leaf = this.app.workspace.getLeaf('split', 'vertical');
    await leaf.openFile(file);
    await this.app.workspace.revealLeaf(leaf);
  }

  async updateSettings(patch: Partial<FolioPluginSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    saveSettingsState(patch);
    this.applySettingsToActiveView();
    await flushStore();
  }

  applySettingsToActiveView(): void {
    for (const view of this.getFolioViews()) {
      view.engine?.applySettings(this.settings);
    }
  }

  async flushAll(): Promise<void> {
    await flushStore();
  }

  onunload(): void {
    // Clean up injected markdown header buttons
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      const container = (leaf.view as unknown as { containerEl?: HTMLElement })?.containerEl;
      container?.querySelectorAll(`[${HEADER_BTN_ATTR}]`).forEach((el) => el.remove());
    }
    for (const view of this.getFolioViews()) {
      if (view.engine) {
        view.engine.destroy();
        view.engine = null;
      }
    }
    void flushStore();
    resetPrefStorage();
    this.runtime?.dispose();
    this.runtime = null;
    this.runtimeReady = null;
  }
}
