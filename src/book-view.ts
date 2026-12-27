import { ItemView, TFile, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { BookEngine } from './book-engine';
import type FolioBookReaderPlugin from './main';
import type { OpenNoteOptions } from './types';

export const VIEW_TYPE_FOLIO_BOOK = 'folio-book-reader-view';

export class FolioBookView extends ItemView {
  plugin: FolioBookReaderPlugin;
  file: TFile | null = null;
  engine: BookEngine | null = null;
  private displayTitle = 'Physical book';
  private pendingOpen: { file: TFile; opts?: OpenNoteOptions } | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: FolioBookReaderPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_FOLIO_BOOK;
  }

  getDisplayText(): string {
    return this.displayTitle;
  }

  getIcon(): string {
    return 'book-open';
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass('folio-book-root');

    this.addAction('file-text', 'Open source Markdown (split)', () => {
      const target = this.engine?.currentFile || this.file;
      if (target) void this.plugin.openMarkdownSplit(target);
    });
    this.addAction('refresh-cw', 'Re-typeset note', () => {
      const target = this.engine?.currentFile || this.file;
      if (target) void this.openNote(target, { forceRetypeset: true });
    });

    await this.plugin.ensureRuntimeReady();

    this.engine = new BookEngine({
      obsidianApp: this.app,
      hostEl: this.contentEl,
      settings: this.plugin.settings,
      onTitleChange: (title) => {
        this.displayTitle = title || 'Physical book';
        (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
      },
      onOpenMarkdown: (file) => {
        void this.plugin.openMarkdownSplit(file);
      },
      onSettingsChanged: (patch) => {
        void this.plugin.updateSettings(patch);
      },
    });

    if (this.pendingOpen) {
      const { file, opts } = this.pendingOpen;
      this.pendingOpen = null;
      await this.openNote(file, opts);
    } else if (this.file) {
      await this.openNote(this.file);
    }
  }

  async onClose(): Promise<void> {
    this.pendingOpen = null;
    if (this.engine) {
      this.engine.destroy();
      this.engine = null;
    }
    await this.plugin.flushAll();
  }

  getState(): Record<string, unknown> {
    return {
      filePath: this.engine?.currentFile?.path || this.file?.path || null,
    };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    const filePath = (state as { filePath?: unknown } | null)?.filePath;
    if (typeof filePath === 'string' && filePath) {
      const f = this.app.vault.getAbstractFileByPath(filePath);
      if (f instanceof TFile) {
        this.file = f;
        this.displayTitle = f.basename;
        if (this.engine) {
          await this.openNote(f);
        } else {
          this.pendingOpen = { file: f };
        }
      }
    }
  }

  async openNote(file: TFile, opts?: OpenNoteOptions): Promise<void> {
    this.file = file;
    this.displayTitle = file.basename;
    (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
    if (!this.engine) {
      this.pendingOpen = { file, opts };
      return;
    }
    await this.engine.openNote(file, opts);
  }

  notifyFileModified(file: TFile): void {
    this.engine?.onFileModified(file);
  }

  notifyFileRenamed(file: TFile, oldPath: string): void {
    if (this.file && this.file.path === oldPath) {
      this.file = file;
      this.displayTitle = file.basename;
      (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
    }
    this.engine?.onFileRenamed(file, oldPath);
  }
}
