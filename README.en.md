**English** | [简体中文](README.md)

# Markdown Editor

A clean desktop Markdown editor for macOS and Windows with separate reading and editing modes. Built with [Tauri 2](https://tauri.app/) + TypeScript — small footprint, fast startup.

**[⬇️ Download for macOS (Apple Silicon)](https://github.com/livoko/markdown-editor/releases/latest/download/Markdown-Editor-macos-arm64.zip)** · **[⬇️ Download for Windows (x64)](https://github.com/livoko/markdown-editor/releases/latest/download/Markdown-Editor-windows-x64-setup.exe)**

![Reading mode: recent files on the left, outline in the middle, rendered preview on the right](docs/screenshot-read.png)

<details>
<summary>Editing mode (syntax highlighting)</summary>

![Editing mode: CodeMirror syntax highlighting](docs/screenshot-edit.png)

</details>

## Features

- **Reading / Editing** dual modes, toggle with `⌘E`; files open in reading mode by default
- **Reading font size** — click − or + to change one step, or open Aa to pick a size (13, 14, 15.5, 17.5 or 20px) or reset to 15.5px. The app remembers one local preference across documents and restarts. Editing and exports keep their own formatting.
- **Wide tables** — long descriptions get more room, short IDs stay together, and links wrap. Scroll within wide tables. Plain `<br>` tags in table cells create line breaks in reading mode.
- **GFM rendering** plus `$math$`, footnotes and `> [!NOTE]` alerts; mermaid diagrams switch to code or copy as images; code blocks have a copy button
- **Syntax-highlighted editor** (CodeMirror 6) with undo and find
- **Toolbar** — New document, Open file and More stay available when you hide recent files (`⌘\`). The filename sits in the center. Save and Copy all appear to the left of the font controls. Hover or focus for tips.
- **Document info** — Common YAML fields wrap individually above the outline. Collapse this section in Classic or open it on demand in Compact. Editing, saving and copying Markdown preserve the source.
- **Recent files** — Remove one entry with × or choose Manage to clear the list after confirmation. Both actions support Undo and keep files on disk.
- **Column widths** — Drag the right edge of Recent files or Outline. The app remembers both widths locally across sessions and modes. Double-click a divider to reset it or use More → Reset column widths for both. Focus a divider and press ← / → to resize or Home to reset. Esc cancels a drag.
- **Reading layout** — Use Aa to switch between Classic and Compact. Compact puts the outline above the text. The app remembers your choice. The outline skips a single leading H1 and highlights the current section.
- **Opening files** — The latest open request wins. Edits made while waiting are protected before switching. If double-click fails, use ⌘O (Ctrl+O on Windows). Only the ten most recent paths are listed.
- **Document links** — Click a local `.md` or `.markdown` link in reading mode to open it in the same window. Relative paths start at the current document’s folder. Add a heading fragment such as `#install-guide` to jump to a section.
- **Export to HTML / PDF** (HTML is a self-contained styled file; PDF via system print)
- **More (…) → Color theme** — Choose Neutral gray, Blue and white, Warm paper or Dark, or follow the system by default. The app remembers your choice independently of reading size and layout.
- Automatic naming and saving for new documents, manual saving for existing files, Save As and version history. Restore is enabled only after the selected version loads. A failed backup stops the restore. You can undo a restore in edit mode.
- Paste images into a sibling `assets/` folder, switch files quickly, find and replace, and switch between English and Chinese

Use **More** to copy the file path or view shortcuts. Right-click a heading in the outline to copy a section link. Hover a table to copy it to a spreadsheet. Manage lets you pin files separately from recent items. Reading positions for up to 50 files are stored locally. Switching modes follows the current section. If another program changes a document, saving stops so you can save a copy or explicitly reload from disk.

## Shortcuts

On Windows use Ctrl for ⌘ and Shift for ⇧ unless noted. After following a document link, use the status bar, mouse side buttons or shortcuts to go back and forward with reading positions. Opening a different file manually or creating a file resets this session history.

| Shortcut | Action |
| --- | --- |
| `⌘N` | New |
| `⌘O` | Open |
| `⌘S` | Save |
| `⌘⇧S` | Save As |
| `⌘P` | Quick switch. Type @ to find headings or press ⌘⇧O. |
| `⌘B` / `⌘I` | Toggle bold / italic |
| `⌘[` / `⌘]` | Back / Forward (Windows Alt+← / Alt+→) |
| `⌘F` | Find (find only in reading mode) |
| `⌘E` | Toggle reading / editing |
| `⌘\` | Collapse / expand sidebar |

## Tech stack

- **Framework**: Tauri 2 (Rust shell + system WebView)
- **Frontend**: TypeScript + Vite (no framework)
- **Editor**: CodeMirror 6
- **Rendering**: markdown-it + highlight.js + task-lists, footnote, texmath; KaTeX and mermaid load on demand

## Development

Prerequisites: [Node.js](https://nodejs.org/) and [Rust](https://www.rust-lang.org/tools/install).

```bash
npm ci             # install locked dependencies
npx playwright install chromium webkit
npm run check      # fast checks
npm run check:full # also build and run Rust and browser tests
npm run tauri dev  # local development (compiles Rust + starts frontend)
npm run tauri build -- --bundles app  # build the .app
```

The macOS build output is in `src-tauri/target/release/bundle/macos/`; the Windows installer is built by GitHub Actions (`.github/workflows/windows.yml`).

## License

MIT
