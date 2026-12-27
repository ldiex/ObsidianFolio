# ObsidianFolio Reader

Read any Markdown note inside Obsidian as a realistic 3D physical book — with crisp print typesetting, textured paper, dynamic lighting, realistic page turns, bookmarks, and handwritten annotations.

Based on [proclus381/folio](https://github.com/proclus381/folio). Desktop only (Obsidian 1.5.0+).

---

## Previews

![Chinese note in Handbook style under Sunny window lighting with Callouts, Python code, LaTeX with Chinese text, table, and task list](docs/screenshots/showcase-zh-sun.png)
*Chinese note — Handbook style, Book Wove paper, Navy cloth binding, Plaster wall, Sunny window lighting (Callouts, Python code, LaTeX with Chinese text, table, checklist, footnote, and bookmark flag).*

![English note in Handbook style under Candlelight with Callouts, JavaScript code, LaTeX integral, Mermaid flowchart, table, and task list](docs/screenshots/showcase-en-candle.png)
*English note — Handbook style, Antique paper, Morocco red leather binding, Black wall, Candlelight (Callouts, JavaScript code, LaTeX integral, Mermaid flowchart, table, checklist, footnote, bookmark flag, and reading/annotation tray).*

---

## Ways to Open a Note as a Book

With any `.md` note open or selected, you can open it as a physical book from:
- the **book icon** in the top-right header of a Markdown pane (opens side-by-side),
- the **book icon** in Obsidian's left ribbon,
- the **Command Palette** (`Ctrl/Cmd+P`):
  - `Open current note as physical book`
  - `Open current note as physical book (split right)`
  - `Toggle between Markdown and physical book view`
- the **right-click menu** on a file in the explorer or inside the editor.

While you keep editing the original Markdown file, the open book updates automatically (with a short delay) without losing your reading position, bookmarks, or text highlights.

---

## What It Supports

- **Obsidian Markdown**: Local images, `![[Note#Heading]]` embeds, Callouts (`[!note]`, `[!tip]`, `[!warning]`, `[!danger]`, `[!abstract]`, `[!quote]`), monospace code blocks, LaTeX math (including Chinese characters inside formulas), Mermaid diagrams, `==highlights==`, `~~strikethrough~~`, task checkboxes, tables, footnotes, and `%%comments%%` (hidden).
- **Wikilinks & Navigation**: Hold `Ctrl/Cmd` and click any `[[wikilink]]` or heading link to jump straight to that note or section inside the book (or open it in the Markdown editor — configurable in settings). Press `Alt+←` (`Ctrl/Cmd+[`) to return where you came from.
- **Book Styles & Fonts**: Switch between 7 presets including **Handbook** (optimized for notes), Novel, Essay, Modern, Classic, Study, and Antique — plus historical and classical styles such as vertical **Song print** — along with 10 bundled Latin and Chinese fonts, text size, line spacing, and page width controls.
- **Paper, Binding & Lighting**: Choose from 7 paper stocks (Book Wove, Bright, Antique, Laid, Bible, Newsprint, Coated) with adjustable weight, tooth, sheen, shade, age, and wear; cloth or leather bindings in classic colors; 6 reading lights (Candle with timer, Oil lamp, Banker's lamp, Fireside, Sunny window, Rainy window); Dark Pages mode; and Plaster, Black, or Book Color walls.
- **Reading Tools**: Contents, Bookmarks, and Highlights sidebar, in-book search, text selection copy/highlight, freehand pen/pencil/highlighter/eraser, magnifying loupe, and a return-to-reading-spot button when jumping around.

---

## Installation

1. Clone this repository and build the plugin:

   ```bash
   npm install
   npm run build
   ```

2. Deploy it into your Obsidian vault:

   ```bash
   npm run deploy -- "C:\Path\To\Your\Vault"
   ```

   *(You can also set the `OBSIDIAN_VAULT` environment variable and run `npm run deploy`.)*

3. In Obsidian, go to **Settings → Community plugins**, reload the plugin list if needed, and enable **ObsidianFolio Reader**.

---

## Frontmatter Options

Customize an individual note directly from its YAML frontmatter:

```yaml
---
title: Chapter Title
author: Your Name
tags: [notes, science]
aliases: [Short Name]
cover: cover.png
folio-style: handbook
---
```

- `title` / `author`: Shown on the cover, spine, and running headers.
- `cover` (or `banner`, `image`, `thumbnail`): Local vault image used as the front cover.
- `folio-style`: Overrides the default book style (`handbook`, `novel`, `essay`, `modern`, `classic`, `study`, `antique`, or historical styles like `song`, `sutra`, `shanghai`).

---

## Plugin Settings

In **Settings → ObsidianFolio Reader**, you can configure:
- **Default book style** (defaults to Auto, choosing *Handbook* for Obsidian notes)
- **Default paper type**
- **Default wall theme** (Plaster, Black, or Book color)
- **Default binding** (Cloth or Leather)
- **Wikilink click behavior** (open inside the physical book view or in the Markdown editor)
- **Auto-reload when note is edited** and its debounce delay (ms)
- **Stronger show-through** (see more of the reverse side's print through each sheet)
- **Clear cached PDFs** (frees generated files while keeping your bookmarks, highlights, and reading positions)

---

## Keyboard Shortcuts

Active when the book view is focused:

| Shortcut | Action |
|---|---|
| `←` / `→`, `PageUp` / `PageDown`, `Space` | Turn page |
| `Home` / `End` | Jump to first / last spread |
| `+` / `-` / `0` | Zoom in / out / reset |
| `B` | Toggle bookmark flag |
| `H` / `P` / `G` / `E` | Highlighter / Pen / Pencil / Eraser |
| `Ctrl/Cmd+Z` / `Ctrl/Cmd+Y` | Undo / Redo mark |
| `M` | Toggle magnifying loupe |
| `L` | Open lighting & room controls |
| `Ctrl/Cmd+F` or `/` | Search in book |
| `R` | Return to previous reading spot |
| `Alt+←` or `Ctrl/Cmd+[` | Go back to previous linked note |
| `Esc` | Close active popover, drawer, search, tool, or zoom |

---

## License & Attribution

ObsidianFolio Reader is derived from [proclus381/folio](https://github.com/proclus381/folio) and is licensed under the **GNU General Public License v3.0 (GPL-3.0)**. See [LICENSE](LICENSE) and [COPYRIGHT](COPYRIGHT) for full terms and bundled third-party notices.
