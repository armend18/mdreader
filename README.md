# MD Multi-Viewer

Read, combine and edit markdown files in the browser. Everything runs client-side;
files never leave your machine (they are kept in `localStorage`).

## Features

- Add or drop many `.md` files, reorder them, read them one at a time or **Combined**.
- **Edit** toggle (or press `E`) with two views:
  - **Blocks**: click any block to edit it, drag the grip to reorder (also between
    files in Combined view), and drag or click elements from the *Insert* bar
    (headings, lists, tasks, quote, code, table, image, divider).
  - **Source**: raw markdown with a formatting bar and live preview.
- Undo / redo (`Ctrl+Z` / `Ctrl+Shift+Z`) and an outline panel.
- Theme styles: Classic, Comic book, Notepad and Cat, each with a light and a dark
  version (Light / Dark / Auto follows the device). `T` cycles styles, `D` flips light / dark.
- Press `?` for all keyboard shortcuts.
- Works on phones: compact header with a **⋯** menu, slide-in file list and
  contents, tap-to-select blocks with touch dragging, Write / Preview tabs in Source.
- Export `.md` or standalone `.html`, or print / save as PDF.

## Project layout

```
index.html        markup
css/styles.css    viewer styles
css/editor.css    editor components
css/themes.css    Comic book, Notepad and Cat styles (light + dark)
css/mobile.css    phone and touch-screen layout
js/markdown.js    markdown parser + block splitter (no dependencies)
js/scrollarea.js  overlay scrollbars
js/editor.js      edit mode (blocks + source views)
js/app.js         app state, sidebar, rendering, exports
js/ui.js          menus, theme picker, dialogs, phone layout
```

## Deploy to GitHub Pages

No build step. In the repository go to **Settings → Pages**, choose
**Deploy from a branch**, select the branch and the `/ (root)` folder, and save.
You can also open `index.html` directly from disk.
