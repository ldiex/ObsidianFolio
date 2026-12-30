import { Notice, PluginSettingTab, Setting, type App } from 'obsidian';
import { PAPER_TYPES, PAPER_ORDER } from '@folio/paper';
import { TABLES } from '@folio/table';
import type FolioBookReaderPlugin from './main';
import { clearPdfCache, saveSettingsState } from './plugin-store';
import type { BindingKind, TableStyle, WallTheme, WikiLinkMode } from './types';

const STYLE_OPTIONS: Record<string, string> = {
  auto: 'Auto (Handbook for Markdown notes)',
  handbook: 'Handbook',
  novel: 'Novel',
  essay: 'Essay',
  modern: 'Modern',
  classic: 'Classic',
  study: 'Study',
  antique: 'Antique',
};

export class FolioSettingTab extends PluginSettingTab {
  plugin: FolioBookReaderPlugin;

  constructor(app: App, plugin: FolioBookReaderPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;

    new Setting(containerEl).setName('Appearance').setHeading();

    new Setting(containerEl)
      .setName('Default book style')
      .setDesc('Typesetting preset used when opening a note without its own folio-style frontmatter.')
      .addDropdown((dd) => {
        for (const [k, label] of Object.entries(STYLE_OPTIONS)) dd.addOption(k, label);
        dd.setValue(s.defaultStyle || 'auto').onChange(async (val) => {
          s.defaultStyle = val;
          saveSettingsState({ defaultStyle: val });
          await this.plugin.flushAll();
        });
      });

    new Setting(containerEl)
      .setName('Default paper type')
      .setDesc('Physical paper stock used for rendering pages.')
      .addDropdown((dd) => {
        for (const k of PAPER_ORDER) {
          dd.addOption(k, PAPER_TYPES[k].label);
        }
        dd.setValue(s.defaultPaper?.type || 'wove').onChange(async (val) => {
          s.defaultPaper = { type: val };
          saveSettingsState({ defaultPaper: s.defaultPaper });
          this.plugin.applySettingsToActiveView();
          await this.plugin.flushAll();
        });
      });

    new Setting(containerEl)
      .setName('Default wall theme')
      .setDesc('Background behind the open physical book.')
      .addDropdown((dd) => {
        dd.addOption('light', 'Plaster');
        dd.addOption('dark', 'Black');
        dd.addOption('color', 'Book color');
        dd.setValue(s.defaultWall || 'light').onChange(async (val) => {
          s.defaultWall = val as WallTheme;
          saveSettingsState({ defaultWall: s.defaultWall });
          this.plugin.applySettingsToActiveView();
          await this.plugin.flushAll();
        });
      });

    new Setting(containerEl)
      .setName('Default table surface')
      .setDesc('Surface shown beneath the open physical book.')
      .addDropdown((dd) => {
        for (const t of TABLES) dd.addOption(t.key, t.label);
        dd.setValue(s.defaultTable || 'none').onChange(async (val) => {
          s.defaultTable = val as TableStyle;
          saveSettingsState({ defaultTable: s.defaultTable });
          this.plugin.applySettingsToActiveView();
          await this.plugin.flushAll();
        });
      });

    new Setting(containerEl)
      .setName('Default binding')
      .setDesc('Board covering material for newly opened notes.')
      .addDropdown((dd) => {
        dd.addOption('cloth', 'Cloth');
        dd.addOption('leather', 'Leather');
        dd.setValue(s.defaultBinding || 'cloth').onChange(async (val) => {
          s.defaultBinding = val as BindingKind;
          saveSettingsState({ defaultBinding: s.defaultBinding });
          this.plugin.applySettingsToActiveView();
          await this.plugin.flushAll();
        });
      });

    new Setting(containerEl)
      .setName('Stronger show-through')
      .setDesc('Show more of the reverse side print through each sheet.')
      .addToggle((tg) => {
        tg.setValue(!!s.strongThrough).onChange(async (val) => {
          s.strongThrough = val;
          saveSettingsState({ strongThrough: val });
          this.plugin.applySettingsToActiveView();
          await this.plugin.flushAll();
        });
      });

    new Setting(containerEl).setName('Behavior').setHeading();

    new Setting(containerEl)
      .setName('Wikilink click behavior')
      .setDesc('What happens when you Ctrl/Cmd+click a [[wikilink]] inside the physical book.')
      .addDropdown((dd) => {
        dd.addOption('book', 'Open in physical book view');
        dd.addOption('markdown', 'Open in Markdown editor');
        dd.setValue(s.wikiLinkMode || 'book').onChange(async (val) => {
          s.wikiLinkMode = val as WikiLinkMode;
          saveSettingsState({ wikiLinkMode: s.wikiLinkMode });
          await this.plugin.flushAll();
        });
      });

    new Setting(containerEl)
      .setName('Auto-reload when note is edited')
      .setDesc('Re-typeset the open physical book in place when the source Markdown file changes.')
      .addToggle((tg) => {
        tg.setValue(s.autoReloadOnModify !== false).onChange(async (val) => {
          s.autoReloadOnModify = val;
          saveSettingsState({ autoReloadOnModify: val });
          await this.plugin.flushAll();
        });
      });

    new Setting(containerEl)
      .setName('Auto-reload debounce (ms)')
      .setDesc('Delay after the last edit before re-typesetting begins.')
      .addSlider((sl) => {
        sl.setLimits(400, 4000, 200)
          .setValue(s.modifyDebounceMs || 1200)
          .onChange(async (val) => {
            s.modifyDebounceMs = val;
            saveSettingsState({ modifyDebounceMs: val });
            await this.plugin.flushAll();
          });
      });

    new Setting(containerEl).setName('Cache').setHeading();

    new Setting(containerEl)
      .setName('Clear cached PDFs')
      .setDesc('Remove cached compiled PDFs and covers from IndexedDB. Notes, bookmarks, and highlights are kept.')
      .addButton((btn) => {
        btn.setButtonText('Clear cache').onClick(async () => {
          await clearPdfCache();
          new Notice('PDF cache cleared.');
        });
      });

    new Setting(containerEl)
      .setName('Clear downloaded font and paper cache')
      .setDesc('Remove optional paper textures and font packs downloaded on demand. They will be re-downloaded when needed.')
      .addButton((btn) => {
        btn.setButtonText('Clear asset cache').onClick(async () => {
          await this.plugin.clearAssetCache();
          new Notice('Downloaded font and paper cache cleared.');
        });
      });
  }
}
