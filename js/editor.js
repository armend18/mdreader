"use strict";

/* =====================================================================
   Editor - optional editing layer on top of the viewer, switched on
   with the "Edit" toggle. Files are still stored as plain markdown.

   Blocks view : every top-level markdown block is a card. Click it to
                 edit its source, drag its handle to reorder (also across
                 files in combined view), or drag new elements in from
                 the palette.
   Source view : raw markdown with a formatting bar and live preview.
   ===================================================================== */
var Editor = (function () {

  var api = null;            // supplied by App (files, save, render ...)
  var container = null;      // #content
  var enabled = false;
  var view = "blocks";       // "blocks" | "source"

  /* ---------- palette of insertable elements ---------- */
  var PALETTE = [
    { key: "h1",    label: "H1",      title: "Heading 1",     md: "# Heading" },
    { key: "h2",    label: "H2",      title: "Heading 2",     md: "## Section title" },
    { key: "h3",    label: "H3",      title: "Heading 3",     md: "### Subsection" },
    { key: "p",     label: "Text",    title: "Paragraph",     md: "Write something here." },
    { key: "ul",    label: "List",    title: "Bulleted list", md: "- First item\n- Second item" },
    { key: "ol",    label: "1. List", title: "Numbered list", md: "1. First step\n2. Second step" },
    { key: "task",  label: "Tasks",   title: "Task list",     md: "- [ ] Something to do\n- [x] Something done" },
    { key: "quote", label: "Quote",   title: "Blockquote",    md: "> A quote worth remembering." },
    { key: "code",  label: "Code",    title: "Code block",    md: "```js\nconsole.log(\"hello\");\n```" },
    { key: "table", label: "Table",   title: "Table",         md: "| Column A | Column B |\n| --- | --- |\n| Cell | Cell |" },
    { key: "img",   label: "Image",   title: "Image",         md: "![Image description](https://example.com/image.png)", media: "image" },
    { key: "video", label: "Video",   title: "Video",         md: "![Video description](https://www.youtube.com/watch?v=VIDEO_ID)", media: "video" },
    { key: "hr",    label: "Divider", title: "Divider",       md: "***" }
  ];
  function paletteMedia(key) {
    for (var i = 0; i < PALETTE.length; i++) if (PALETTE[i].key === key) return PALETTE[i].media || null;
    return null;
  }

  // Image / Video: ask for the file or link first, then insert at spot
  function insertMediaAt(kind, spot) {
    Media.pick(kind, function (md) {
      if (view === "source") { insertIntoSource(md); return; }
      if (!spot) spot = defaultSpot();
      if (!spot) return;
      insertBlock(spot.fileId, spot.index, md, false);
      var card = cardFor(spot.fileId, spot.index);
      if (card) card.scrollIntoView({ block: "nearest", behavior: "smooth" });
      flashCard(spot.fileId, spot.index);
    });
  }

  function paletteMd(key) {
    for (var i = 0; i < PALETTE.length; i++) if (PALETTE[i].key === key) return PALETTE[i].md;
    return "";
  }

  var TEXT_ALIGNS = [
    { id: "left",    title: "Align left",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M4 10h10M4 14h16M4 18h10"/></svg>' },
    { id: "center",  title: "Center",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M7 10h10M4 14h16M7 18h10"/></svg>' },
    { id: "right",   title: "Align right",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M10 10h10M4 14h16M10 18h10"/></svg>' },
    { id: "justify", title: "Justify",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M4 10h16M4 14h16M4 18h10"/></svg>' }
  ];
  function alignIcon(id) {
    for (var i = 0; i < TEXT_ALIGNS.length; i++) if (TEXT_ALIGNS[i].id === id) return TEXT_ALIGNS[i].icon;
    return TEXT_ALIGNS[0].icon;
  }

  var ICON = {
    grip: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15l-6-6-6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>'
  };

  var esc = function (s) { return Markdown.escapeHtml(s); };

  // touch screens have no hover: tools appear on the tapped (selected) block
  var touchMq = window.matchMedia ? matchMedia("(hover: none)") : { matches: false };
  function isTouch() { return touchMq.matches; }

  /* ---------- content helpers ---------- */
  function blocksOf(f) { return Markdown.splitBlocks(f.content); }

  function setBlocks(f, blocks) {
    blocks = blocks.filter(function (b) { return b.trim(); });
    f.content = blocks.length ? blocks.join("\n\n") + "\n" : "";
  }

  function blockKind(b) {
    if (Markdown.isFrontMatterBlock(b)) return "meta";
    if (/^ {0,3}#{1,6}(\s|$)/.test(b) || /\n {0,3}(=+|-{2,})\s*$/.test(b)) return "heading";
    return "";
  }

  /* ---------- undo / redo (snapshots of whole files) ---------- */
  var undoStack = [], redoStack = [], LIMIT = 200;

  function record(fileArr) {
    undoStack.push(fileArr.map(function (f) { return { id: f.id, content: f.content }; }));
    if (undoStack.length > LIMIT) undoStack.shift();
    redoStack.length = 0;
    updateHistoryButtons();
  }

  function step(from, to, label) {
    var entry = from.pop();
    if (!entry) { api.toast("Nothing to " + label.toLowerCase()); return; }
    var back = [];
    entry.forEach(function (s) {
      var f = api.fileById(s.id);
      if (!f) return;
      back.push({ id: f.id, content: f.content });
      f.content = s.content;
    });
    to.push(back);
    cancelEdit(true);
    api.changed();
    updateHistoryButtons();
    api.toast(label);
  }
  function undo() { step(undoStack, redoStack, "Undo"); }
  function redo() { step(redoStack, undoStack, "Redo"); }

  function updateHistoryButtons() {
    var u = document.getElementById("btnUndo"), r = document.getElementById("btnRedo");
    if (u) u.disabled = !undoStack.length;
    if (r) r.disabled = !redoStack.length;
  }

  /* =====================================================================
     Blocks view
     ===================================================================== */
  var editing = null;        // { fileId, index, card, ta, original }
  var lastSpot = null;       // { fileId, index } - where palette clicks insert

  var TIP_KEY = "md-multi-viewer:tip-seen";
  function tipSeen() { try { return !!localStorage.getItem(TIP_KEY); } catch (e) { return true; } }

  function renderBlocks(docs, o) {
    editing = null;
    var html = "";
    if (!tipSeen()) {
      html += '<div class="edit-tip" role="note"><span>' +
        (isTouch()
          ? "<b>Tap a block</b> to edit it &middot; the bar above the keyboard formats text and <b>Done</b> finishes &middot; the arrows under a block move it &middot; <b>Insert</b> adds elements."
          : "<b>Click any block</b> to edit it &middot; drag the <b>&#8942;&#8942;</b> handle to move it &middot; use <b>+</b> or the Insert bar to add elements. " +
            'Press <span class="kbd-hint">?</span> for shortcuts.') +
        "</span>" +
        '<button type="button" class="tip-close">Got it</button></div>';
    }
    docs.forEach(function (f, n) {
      if (n > 0 && o.rule && o.combined) html += '<hr class="doc-sep">';
      html += '<section class="doc edit-doc' + (o.brk ? " page-break" : "") +
              '" id="sec-' + f.id + '" data-file="' + f.id + '">';
      if (o.titles) {
        html += '<div class="doc-head">' +
          (o.combined ? '<span class="num">' + (n + 1) + "</span>" : "") +
          '<span class="fname">' + esc(o.label ? o.label(f) : f.name) + "</span></div>";
      }
      blocksOf(f).forEach(function (b, i) { html += cardHtml(f, b, i); });
      html += '<div class="blk-end" data-file="' + f.id + '">' +
        '<button class="blk-append" type="button">' + ICON.plus + "Add block</button>" +
        "<span>or drag an element from the toolbar here</span></div>";
      html += "</section>";
    });
    container.innerHTML = html;
  }

  function cardHtml(f, b, i) {
    var kind = blockKind(b);
    return '<div class="blk' + (kind ? " is-" + kind : "") + '" data-file="' + f.id +
      '" data-index="' + i + '">' +
      '<div class="blk-gutter">' +
        '<button class="blk-add" type="button" title="Insert below">' + ICON.plus + "</button>" +
        '<span class="blk-handle" title="Drag to move">' + ICON.grip + "</span>" +
      "</div>" +
      '<div class="blk-body">' + bodyHtml(f, b, i) + "</div>" +
      '<div class="blk-tools">' +
        '<button type="button" data-act="edit" title="Edit (or click the block)">' + ICON.pencil + "</button>" +
        '<button type="button" data-act="align" title="Text alignment" aria-haspopup="menu">' +
          alignIcon(Markdown.blockAlign(b).align) + "</button>" +
        '<button type="button" data-act="up" title="Move up">' + ICON.up + "</button>" +
        '<button type="button" data-act="down" title="Move down">' + ICON.down + "</button>" +
        '<button type="button" data-act="dup" title="Duplicate">' + ICON.copy + "</button>" +
        '<button type="button" data-act="del" class="danger" title="Delete">' + ICON.trash + "</button>" +
      "</div></div>";
  }

  // each block gets its own id prefix so headings stay unique without
  // re-rendering the whole document after a single-block edit
  var renderSeq = 0;
  function bodyHtml(f, b, i) {
    if (Markdown.isFrontMatterBlock(b)) {
      return '<div class="blk-meta"><span>Front matter</span><pre>' +
        esc(b.replace(/^---[ \t]*\n|\n---[ \t]*$/g, "")) + "</pre></div>";
    }
    var html = Markdown.render(b, { idPrefix: "f" + f.id + "-b" + (++renderSeq) + "-" }).html;
    return html || '<p class="blk-placeholder">Empty block</p>';
  }

  function cardFor(fileId, index) {
    return container.querySelector('.blk[data-file="' + fileId + '"][data-index="' + index + '"]');
  }

  /* ---------- inline editing ---------- */
  function startEdit(card, selectAll) {
    if (!card) return;
    if (editing && editing.card === card) return;
    if (editing) commitEdit();
    // commitEdit may have re-rendered: find the card again by position
    var fileId = +card.dataset.file, index = +card.dataset.index;
    card = cardFor(fileId, index);
    var f = api.fileById(fileId);
    if (!card || !f) return;
    var raw = blocksOf(f)[index];
    if (raw === undefined) return;

    card.classList.add("editing");
    card.draggable = false;
    hideResizer(0);
    hideTableRz(0);
    var body = card.querySelector(".blk-body");
    body.innerHTML =
      '<textarea class="blk-input" spellcheck="true" rows="1"></textarea>' +
      '<div class="blk-hint"><span class="kbd-hint">Ctrl</span>+<span class="kbd-hint">Enter</span> done &middot; ' +
      '<span class="kbd-hint">Esc</span> cancel &middot; a blank line starts a new block</div>';
    var ta = body.querySelector("textarea");
    ta.value = raw;
    editing = { fileId: fileId, index: index, card: card, ta: ta, original: raw };
    lastSpot = { fileId: fileId, index: index };
    autosize(ta);
    ta.focus();
    if (selectAll) ta.select();
    else ta.setSelectionRange(ta.value.length, ta.value.length);

    ta.addEventListener("input", function () { autosize(ta); });
    ta.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); cancelEdit(); }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitEdit(); }
      else if (e.key === "Tab") { e.preventDefault(); if (e.shiftKey) outdent(ta); else insertText(ta, "  "); }
      else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) { continueList(e, ta); }
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && /^[bik]$/i.test(e.key)) {
        e.preventDefault(); e.stopPropagation();
        format(ta, e.key.toLowerCase() === "b" ? "bold" : e.key.toLowerCase() === "i" ? "italic" : "link");
      }
    });
    ta.addEventListener("blur", function () {
      // let clicks on the card's own toolbar run first
      setTimeout(function () { if (editing && editing.ta === ta && document.activeElement !== ta) commitEdit(); }, 0);
    });
  }

  function autosize(ta) {
    ta.style.height = "auto";
    ta.style.height = (ta.scrollHeight + 2) + "px";
  }

  function commitEdit() {
    if (!editing) return;
    var ed = editing;
    editing = null;
    var f = api.fileById(ed.fileId);
    if (!f) { api.render(true); return; }
    var value = ed.ta.value.replace(/\s+$/, "");
    if (value === ed.original) { restoreCard(ed, f); return; }

    var blocks = blocksOf(f);
    var pieces = Markdown.splitBlocks(value);
    record([f]);
    blocks.splice.apply(blocks, [ed.index, 1].concat(pieces));
    setBlocks(f, blocks);

    if (pieces.length === 1) {
      // same number of blocks: patch this card in place (keeps drags working)
      ed.original = pieces[0];
      restoreCard(ed, f);
      api.changed({ soft: true });
    } else {
      api.changed();
    }
  }

  function cancelEdit(silent) {
    if (!editing) return;
    var ed = editing;
    editing = null;
    var f = api.fileById(ed.fileId);
    if (f && !silent) restoreCard(ed, f);
  }

  function restoreCard(ed, f) {
    ed.card.classList.remove("editing");
    var kind = blockKind(ed.original);
    ed.card.className = "blk" + (kind ? " is-" + kind : "");
    ed.card.querySelector(".blk-body").innerHTML = bodyHtml(f, ed.original, ed.index);
  }

  /* ---------- block operations ---------- */
  function insertBlock(fileId, index, md, edit) {
    var f = api.fileById(fileId);
    if (!f) return;
    if (editing) commitEdit();
    var blocks = blocksOf(f);
    index = Math.max(0, Math.min(blocks.length, index));
    record([f]);
    blocks.splice(index, 0, md);
    setBlocks(f, blocks);
    lastSpot = { fileId: fileId, index: index };
    api.changed();
    if (edit) {
      var card = cardFor(fileId, index);
      if (card) {
        card.scrollIntoView({ block: "nearest", behavior: "smooth" });
        startEdit(card, true);
      }
    }
  }

  function moveBlock(fromFile, fromIndex, toFile, toIndex) {
    var src = api.fileById(fromFile), dst = api.fileById(toFile);
    if (!src || !dst) return;
    if (editing) commitEdit();

    if (src === dst) {
      var blocks = blocksOf(src);
      if (fromIndex < toIndex) toIndex--;
      toIndex = Math.max(0, Math.min(toIndex, blocks.length - 1));
      if (toIndex === fromIndex || fromIndex >= blocks.length) return;
      record([src]);
      var moved = blocks.splice(fromIndex, 1)[0];
      blocks.splice(toIndex, 0, moved);
      setBlocks(src, blocks);
    } else {
      var a = blocksOf(src), b = blocksOf(dst);
      if (fromIndex >= a.length) return;
      record([src, dst]);
      var item = a.splice(fromIndex, 1)[0];
      b.splice(Math.min(toIndex, b.length), 0, item);
      setBlocks(src, a);
      setBlocks(dst, b);
    }
    lastSpot = { fileId: toFile, index: toIndex };
    api.changed();
    flashCard(toFile, toIndex);
  }

  function removeBlock(fileId, index) {
    var f = api.fileById(fileId);
    if (!f) return;
    var blocks = blocksOf(f);
    record([f]);
    blocks.splice(index, 1);
    setBlocks(f, blocks);
    api.changed();
    api.toast("Block deleted · Ctrl+Z to undo");
  }

  function duplicateBlock(fileId, index) {
    var f = api.fileById(fileId);
    if (!f) return;
    var blocks = blocksOf(f);
    if (blocks[index] === undefined) return;
    insertBlock(fileId, index + 1, blocks[index], false);
    flashCard(fileId, index + 1);
  }

  function flashCard(fileId, index) {
    var card = cardFor(fileId, index);
    if (!card) return;
    card.classList.add("flash");
    setTimeout(function () { card.classList.remove("flash"); }, 700);
  }

  /* ---------- text alignment of a block ---------- */
  var alPop = null, alSpot = null;

  function buildAlignPop() {
    alPop = document.createElement("div");
    alPop.className = "al-pop";
    alPop.hidden = true;
    alPop.setAttribute("role", "menu");
    alPop.innerHTML = TEXT_ALIGNS.map(function (a) {
      return '<button type="button" role="menuitemradio" data-tal="' + a.id + '" title="' + a.title +
        '" aria-label="' + a.title + '">' + a.icon + "</button>";
    }).join("");
    document.body.appendChild(alPop);
    alPop.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-tal]");
      if (!b || !alSpot) return;
      var spot = alSpot;
      closeAlignPop();
      alignBlock(spot.fileId, spot.index, b.dataset.tal);
    });
    alPop.addEventListener("keydown", function (e) {
      var items = Array.prototype.slice.call(alPop.querySelectorAll("button"));
      var i = items.indexOf(document.activeElement);
      if (e.key === "Escape") closeAlignPop();
      else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    });
    document.addEventListener("pointerdown", function (e) {
      if (!alPop.hidden && !alPop.contains(e.target) && !e.target.closest('[data-act="align"]')) closeAlignPop();
    });
    window.addEventListener("resize", closeAlignPop);
    var vp = document.getElementById("viewport");
    if (vp) vp.addEventListener("scroll", closeAlignPop, { passive: true });
  }

  function openAlignPop(anchor, fileId, index) {
    if (!alPop.hidden && alSpot && alSpot.fileId === fileId && alSpot.index === index) { closeAlignPop(); return; }
    var f = api.fileById(fileId);
    if (!f) return;
    // an open edit of this block goes in first so the right text is aligned
    if (editing && editing.fileId === fileId && editing.index === index) commitEdit();
    var cur = Markdown.blockAlign(blocksOf(f)[index] || "").align;
    alSpot = { fileId: fileId, index: index };
    Array.prototype.forEach.call(alPop.querySelectorAll("button"), function (b) {
      b.setAttribute("aria-checked", String(b.dataset.tal === cur));
    });
    alPop.hidden = false;
    var r = anchor.getBoundingClientRect();
    var w = alPop.offsetWidth, h = alPop.offsetHeight;
    var top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = r.top - h - 6;
    alPop.style.top = top + "px";
    alPop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + "px";
    var c = alPop.querySelector('[aria-checked="true"]');
    if (c) c.focus();
  }

  function closeAlignPop() { if (alPop) alPop.hidden = true; alSpot = null; }

  function alignBlock(fileId, index, align) {
    var f = api.fileById(fileId);
    if (!f) return;
    if (editing) commitEdit();
    var blocks = blocksOf(f);
    var text = blocks[index];
    if (text === undefined) return;
    var next = Markdown.setBlockAlign(text, align);
    if (next === text) return;
    record([f]);
    blocks[index] = next;
    setBlocks(f, blocks);
    lastSpot = { fileId: fileId, index: index };
    api.changed();
    flashCard(fileId, index);
  }

  function blockWidth(fileId, index, width) {
    var f = api.fileById(fileId);
    if (!f) return;
    if (editing) commitEdit();
    var blocks = blocksOf(f);
    var text = blocks[index];
    if (text === undefined) return;
    var next = Markdown.setBlockWidth(text, width);
    if (next === text) return;
    record([f]);
    blocks[index] = next;
    setBlocks(f, blocks);
    api.changed();
    flashCard(fileId, index);
  }

  // align the paragraph around the cursor inside a textarea, or the
  // ::: fence the cursor is already in (then it is changed / removed)
  var RE_AL_OPEN = { test: function (l) { return Markdown.isAlignOpen(l); } };
  var RE_AL_CLOSE = /^ {0,3}:{3,}\s*$/;

  function alignInTextarea(ta, align) {
    var v = ta.value, lines = v.split("\n");
    var lineAt = function (pos) { return v.slice(0, pos).split("\n").length - 1; };
    var first = lineAt(ta.selectionStart), last = lineAt(ta.selectionEnd);
    var from = -1, to = -1;

    // innermost fence around the selection
    for (var o = 0; o <= first; o++) {
      if (!RE_AL_OPEN.test(lines[o])) continue;
      var depth = 1, c = o + 1;
      for (; c < lines.length; c++) {
        if (RE_AL_OPEN.test(lines[c])) depth++;
        else if (RE_AL_CLOSE.test(lines[c]) && --depth === 0) break;
      }
      if (c < lines.length && c >= last) { from = o; to = c; }
    }
    // otherwise the paragraph(s) the selection touches
    if (from === -1) {
      from = first; to = last;
      while (from > 0 && lines[from - 1].trim()) from--;
      while (to < lines.length - 1 && lines[to + 1].trim()) to++;
      while (from < to && !lines[from].trim()) from++;
      while (to > from && !lines[to].trim()) to--;
    }
    var seg = lines.slice(from, to + 1).join("\n");
    if (!seg.trim()) return;
    var start = lines.slice(0, from).join("\n").length + (from > 0 ? 1 : 0);
    var next = Markdown.setBlockAlign(seg, align);
    ta.focus();
    ta.setSelectionRange(start, start + seg.length);
    insertText(ta, next);
    ta.setSelectionRange(start, start + next.length);
  }

  // where a palette click should insert: after the last touched block,
  // otherwise at the end of the active file
  function defaultSpot() {
    if (lastSpot && api.fileById(lastSpot.fileId) && cardFor(lastSpot.fileId, lastSpot.index)) {
      return { fileId: lastSpot.fileId, index: lastSpot.index + 1 };
    }
    var f = api.activeFile();
    if (f && container.querySelector('.edit-doc[data-file="' + f.id + '"]')) {
      return { fileId: f.id, index: blocksOf(f).length };
    }
    var first = container.querySelector(".edit-doc");
    if (!first) return null;
    var ff = api.fileById(+first.dataset.file);
    return ff ? { fileId: ff.id, index: blocksOf(ff).length } : null;
  }

  /* ---------- insert menu (the "+" next to each block) ---------- */
  var menu = null, menuSpot = null;

  function openMenu(anchor, spot) {
    menuSpot = spot;
    menu.hidden = false;
    var r = anchor.getBoundingClientRect();
    var mh = menu.offsetHeight, mw = menu.offsetWidth;
    var top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    menu.style.top = top + "px";
    menu.style.left = Math.min(window.innerWidth - mw - 8, Math.max(8, r.left)) + "px";
    var first = menu.querySelector("button");
    if (first) first.focus();
  }

  function closeMenu() { if (menu) menu.hidden = true; menuSpot = null; }

  function buildMenu() {
    menu = document.createElement("div");
    menu.className = "menu";
    menu.hidden = true;
    menu.setAttribute("role", "menu");
    menu.innerHTML = '<div class="menu-title">Insert element</div>' +
      PALETTE.map(function (p) {
        return '<button type="button" role="menuitem" data-key="' + p.key + '">' +
          '<span class="menu-ico">' + esc(p.label) + "</span>" + esc(p.title) + "</button>";
      }).join("");
    document.body.appendChild(menu);

    menu.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-key]");
      if (!b || !menuSpot) return;
      var spot = menuSpot;
      closeMenu();
      if (paletteMedia(b.dataset.key)) { insertMediaAt(paletteMedia(b.dataset.key), view === "source" ? null : spot); return; }
      if (view === "source") insertIntoSource(paletteMd(b.dataset.key));
      else insertBlock(spot.fileId, spot.index, paletteMd(b.dataset.key), true);
    });
    menu.addEventListener("keydown", function (e) {
      var items = Array.prototype.slice.call(menu.querySelectorAll("button"));
      var i = items.indexOf(document.activeElement);
      if (e.key === "Escape") { closeMenu(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    });
    document.addEventListener("pointerdown", function (e) {
      if (!menu.hidden && !menu.contains(e.target) && !e.target.closest(".blk-add, .blk-append, #btnInsert")) closeMenu();
    });
    window.addEventListener("resize", closeMenu);
  }

  /* ---------- drag & drop: blocks + palette ---------- */
  var drag = null;           // { type: "move", fileId, index } | { type: "new", md }

  function clearDrop() {
    Array.prototype.forEach.call(
      container.querySelectorAll(".drop-before, .drop-after, .drop-into, .dragging"),
      function (n) { n.classList.remove("drop-before", "drop-after", "drop-into", "dragging"); });
  }

  function dropTarget(e) {
    var card = e.target.closest(".blk");
    if (card && !card.classList.contains("editing")) {
      var r = card.getBoundingClientRect();
      var after = e.clientY > r.top + r.height / 2;
      return { fileId: +card.dataset.file, index: +card.dataset.index + (after ? 1 : 0),
               el: card, cls: after ? "drop-after" : "drop-before" };
    }
    var end = e.target.closest(".blk-end");
    var sec = end ? null : e.target.closest(".edit-doc");
    if (sec) end = sec.querySelector(".blk-end");
    if (end) {
      var f = api.fileById(+end.dataset.file);
      if (f) return { fileId: f.id, index: blocksOf(f).length, el: end, cls: "drop-into" };
    }
    return null;
  }

  function bindBlockEvents() {
    // only start a drag when it begins on the grip handle
    container.addEventListener("pointerdown", function (e) {
      if (!enabled || view !== "blocks") return;
      var h = e.target.closest(".blk-handle");
      if (!h) return;
      var card = h.closest(".blk");
      // (touchDrag finishes an edit in progress first)
      if (e.pointerType && e.pointerType !== "mouse") touchDrag(e, card);
      else h.closest(".blk").draggable = true;
    });
    document.addEventListener("pointerup", function () {
      Array.prototype.forEach.call(container.querySelectorAll('.blk[draggable="true"]'),
        function (c) { if (!c.classList.contains("dragging")) c.draggable = false; });
    });

    container.addEventListener("dragstart", function (e) {
      if (!enabled || view !== "blocks") return;
      var card = e.target.closest && e.target.closest(".blk");
      if (!card || !card.draggable) return;
      drag = { type: "move", fileId: +card.dataset.file, index: +card.dataset.index };
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", card.querySelector(".blk-body").textContent.slice(0, 80)); } catch (err) {}
      setTimeout(function () { card.classList.add("dragging"); }, 0);
      document.body.classList.add("is-dragging");
    });

    container.addEventListener("dragover", function (e) {
      if (!drag || view !== "blocks") return;
      var t = dropTarget(e);
      clearDropMarks();
      if (!t) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = drag.type === "move" ? "move" : "copy";
      t.el.classList.add(t.cls);
    });

    container.addEventListener("dragleave", function (e) {
      if (!drag) return;
      if (!container.contains(e.relatedTarget)) clearDropMarks();
    });

    container.addEventListener("drop", function (e) {
      if (!drag || view !== "blocks") return;
      var t = dropTarget(e);
      e.preventDefault();
      e.stopPropagation();
      var d = drag;
      endDrag();
      if (!t) return;
      if (d.type === "move") moveBlock(d.fileId, d.index, t.fileId, t.index);
      else if (d.media) insertMediaAt(d.media, { fileId: t.fileId, index: t.index });
      else insertBlock(t.fileId, t.index, d.md, false), flashCard(t.fileId, t.index);
    });

    container.addEventListener("dragend", endDrag);

    container.addEventListener("click", function (e) {
      if (!enabled || view !== "blocks") return;
      var card = e.target.closest(".blk");

      if (e.target.closest(".tip-close")) {
        try { localStorage.setItem(TIP_KEY, "1"); } catch (err) {}
        e.target.closest(".edit-tip").remove();
        return;
      }

      var add = e.target.closest(".blk-add");
      if (add && card) { openMenu(add, { fileId: +card.dataset.file, index: +card.dataset.index + 1 }); return; }

      var append = e.target.closest(".blk-append");
      if (append) {
        var fid = +append.closest(".blk-end").dataset.file;
        var f = api.fileById(fid);
        if (f) openMenu(append, { fileId: fid, index: blocksOf(f).length });
        return;
      }

      var tool = e.target.closest(".blk-tools button");
      if (tool && card) {
        var id = +card.dataset.file, i = +card.dataset.index, act = tool.dataset.act;
        if (act === "edit") startEdit(card);
        else if (act === "align") openAlignPop(tool, id, i);
        else if (act === "del") removeBlock(id, i);
        else if (act === "dup") duplicateBlock(id, i);
        else if (act === "up" && i > 0) moveBlock(id, i, id, i - 1);
        else if (act === "down") moveBlock(id, i, id, i + 2);
        return;
      }

      if (!card || card.classList.contains("editing")) return;
      var tapped = e.target.closest(MEDIA_SEL);
      if (tapped && isTouch() && !card.classList.contains("editing")) { showResizer(tapped); return; }
      // touch: the first tap on a table shows the column handles, the next one edits
      var tbl = e.target.closest(TABLE_SEL);
      if (tbl && isTouch() && !card.classList.contains("editing") && tz.table !== tbl) { showTableRz(tbl); return; }
      if (e.target.closest("a, button, input, video, .blk-gutter")) return;
      if (window.getSelection && String(window.getSelection()).length) return; // selecting text
      startEdit(card);
    });
  }

  function selectCard(card) {
    Array.prototype.forEach.call(container.querySelectorAll(".blk.sel"), function (c) {
      if (c !== card) c.classList.remove("sel");
    });
    card.classList.add("sel");
    lastSpot = { fileId: +card.dataset.file, index: +card.dataset.index };
  }

  /* ---------- touch dragging (HTML5 drag & drop does not fire on touch) ---------- */
  function touchDrag(e, card) {
    e.preventDefault();
    var fileId = +card.dataset.file, index = +card.dataset.index;
    if (editing) {
      commitEdit();
      card = cardFor(fileId, index);
      if (!card) return;
    }
    var handle = card.querySelector(".blk-handle");
    var vp = document.getElementById("viewport");
    var prevBehavior = vp.style.scrollBehavior;
    var x = e.clientX, y = e.clientY, target = null, raf = 0, moved = false, done = false;

    vp.style.scrollBehavior = "auto";
    card.classList.add("dragging", "lifted");
    document.body.classList.add("is-dragging");
    try { handle.setPointerCapture(e.pointerId); } catch (err) {}

    function update() {
      var el = document.elementFromPoint(x, y);
      clearDropMarks();
      target = el && container.contains(el) ? dropTarget({ target: el, clientY: y }) : null;
      if (target) target.el.classList.add(target.cls);
    }
    // scroll the page while the finger is near the top / bottom edge
    function tick() {
      if (done) return;
      var r = vp.getBoundingClientRect(), edge = 72, d = 0;
      if (y < r.top + edge) d = -Math.ceil((r.top + edge - y) / 6);
      else if (y > r.bottom - edge) d = Math.ceil((y - (r.bottom - edge)) / 6);
      if (d && moved) { vp.scrollTop += d; update(); }
      raf = requestAnimationFrame(tick);
    }
    function onMove(ev) { x = ev.clientX; y = ev.clientY; moved = true; update(); }
    function finish(drop) {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onCancel);
      vp.style.scrollBehavior = prevBehavior;
      card.classList.remove("dragging", "lifted");
      document.body.classList.remove("is-dragging");
      clearDropMarks();
      if (drop && moved && target) moveBlock(fileId, index, target.fileId, target.index);
    }
    function onUp() { finish(true); }
    function onCancel() { finish(false); }
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onCancel);
    raf = requestAnimationFrame(tick);
  }

  function clearDropMarks() {
    Array.prototype.forEach.call(
      container.querySelectorAll(".drop-before, .drop-after, .drop-into"),
      function (n) { n.classList.remove("drop-before", "drop-after", "drop-into"); });
  }

  function endDrag() {
    drag = null;
    clearDrop();
    document.body.classList.remove("is-dragging");
    Array.prototype.forEach.call(container.querySelectorAll('.blk[draggable="true"]'),
      function (c) { c.draggable = false; });
  }

  /* =====================================================================
     Source view
     ===================================================================== */
  var FORMATS = [
    { act: "bold",   label: "<b>B</b>",       title: "Bold (Ctrl+B)" },
    { act: "italic", label: "<i>I</i>",       title: "Italic (Ctrl+I)" },
    { act: "strike", label: "<s>S</s>",       title: "Strikethrough" },
    { act: "code",   label: "&lt;/&gt;",      title: "Inline code" },
    { sep: true },
    { act: "h1", label: "H1", title: "Heading 1" },
    { act: "h2", label: "H2", title: "Heading 2" },
    { act: "h3", label: "H3", title: "Heading 3" },
    { sep: true },
    { act: "ul",    label: "&bull; List", title: "Bulleted list" },
    { act: "ol",    label: "1. List",     title: "Numbered list" },
    { act: "task",  label: "&#9745; Task", title: "Task list" },
    { act: "quote", label: "&ldquo; Quote", title: "Blockquote" },
    { sep: true },
    { act: "al-left",    label: alignIcon("left"),    title: "Align left" },
    { act: "al-center",  label: alignIcon("center"),  title: "Center text" },
    { act: "al-right",   label: alignIcon("right"),   title: "Align right" },
    { act: "al-justify", label: alignIcon("justify"), title: "Justify text" },
    { sep: true },
    { act: "link",  label: "Link",  title: "Link (Ctrl+K)" },
    { act: "image", label: "Image", title: "Insert an image (or paste / drop one into the text)" },
    { act: "video", label: "Video", title: "Insert a video (file, YouTube or Vimeo link)" },
    { act: "block", label: "Code block", title: "Code block" },
    { act: "table", label: "Table", title: "Table" },
    { act: "hr",    label: "&mdash;", title: "Divider" }
  ];

  var src = null;            // { file, ta, preview, lastInput, timer }

  function renderSource() {
    var f = api.activeFile();
    if (!f) { container.innerHTML = ""; src = null; return; }

    container.innerHTML =
      '<div class="segmented small src-tabs mobile-only" role="group" aria-label="Pane">' +
        '<button type="button" data-pane="write" aria-pressed="true">Write</button>' +
        '<button type="button" data-pane="preview" aria-pressed="false">Preview</button>' +
      "</div>" +
      '<div class="src-split">' +
        '<div class="src-pane">' +
          '<div class="fmt-bar">' +
            FORMATS.map(function (b) {
              return b.sep ? '<span class="fmt-sep"></span>'
                : '<button type="button" data-fmt="' + b.act + '" title="' + b.title + '">' + b.label + "</button>";
            }).join("") +
            '<span class="fmt-file" title="' + esc(f.name) + '">' + esc(f.name) + "</span>" +
          "</div>" +
          '<textarea class="src-input" spellcheck="false" aria-label="Markdown source"></textarea>' +
        "</div>" +
        '<div class="src-preview-wrap"><section class="doc src-preview" data-file="' + f.id + '"></section></div>' +
      "</div>";

    var ta = container.querySelector(".src-input");
    var preview = container.querySelector(".src-preview");
    ta.value = f.content;
    src = { file: f, ta: ta, preview: preview, lastInput: 0, before: f.content, timer: 0 };
    updatePreview();

    ta.addEventListener("input", onSourceInput);
    ta.addEventListener("keydown", function (e) {
      var mod = e.ctrlKey || e.metaKey;
      if (e.key === "Tab" && !mod) {
        e.preventDefault();
        if (e.shiftKey) outdent(ta); else insertText(ta, "  ");
      } else if (mod && !e.shiftKey && /^[bik]$/i.test(e.key)) {
        e.preventDefault(); e.stopPropagation();
        format(ta, { b: "bold", i: "italic", k: "link" }[e.key.toLowerCase()]);
      } else if (e.key === "Enter" && !mod && !e.shiftKey) {
        continueList(e, ta);
      }
    });
    ta.addEventListener("scroll", function () {
      var wrap = preview.parentNode;
      var max = ta.scrollHeight - ta.clientHeight;
      if (max > 0) wrap.scrollTop = (ta.scrollTop / max) * (wrap.scrollHeight - wrap.clientHeight);
    }, { passive: true });
    preview.parentNode.addEventListener("scroll", function () { api.updateSpy(); }, { passive: true });

    container.querySelector(".src-tabs").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-pane]");
      if (!b) return;
      var preview = b.dataset.pane === "preview";
      if (preview) updatePreview();
      container.querySelector(".src-split").classList.toggle("show-preview", preview);
      Array.prototype.forEach.call(this.querySelectorAll("button"), function (x) {
        x.setAttribute("aria-pressed", String(x === b));
      });
    });

    container.querySelector(".fmt-bar").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-fmt]");
      if (b) format(ta, b.dataset.fmt);
    });
  }

  function onSourceInput() {
    if (!src) return;
    var now = Date.now();
    // one undo step per burst of typing
    if (now - src.lastInput > 1200 && src.before !== src.ta.value) {
      var snap = { id: src.file.id, content: src.before };
      undoStack.push([snap]);
      if (undoStack.length > LIMIT) undoStack.shift();
      redoStack.length = 0;
      updateHistoryButtons();
    }
    src.lastInput = now;
    src.file.content = src.ta.value;
    src.before = src.ta.value;
    clearTimeout(src.timer);
    src.timer = setTimeout(function () {
      updatePreview();
      api.changed({ soft: true });
    }, 140);
  }

  function updatePreview() {
    if (!src) return;
    src.preview.innerHTML =
      Markdown.render(src.file.content, { idPrefix: "f" + src.file.id + "-" }).html ||
      '<p class="blk-placeholder">Nothing to preview yet.</p>';
  }

  function insertIntoSource(md) {
    if (!src) return;
    var ta = src.ta, v = ta.value, s = ta.selectionStart;
    var before = v.slice(0, s), after = v.slice(ta.selectionEnd);
    var pre = !before || /\n\n$/.test(before) ? "" : /\n$/.test(before) ? "\n" : "\n\n";
    var post = !after || /^\n\n/.test(after) ? "" : /^\n/.test(after) ? "\n" : "\n\n";
    ta.focus();
    insertText(ta, pre + md + post);
  }

  /* ---------- textarea formatting helpers ---------- */
  function insertText(ta, text) {
    ta.focus();
    // execCommand keeps the browser's own undo history; fall back if missing
    var ok = false;
    try { ok = document.execCommand("insertText", false, text); } catch (e) {}
    if (!ok) {
      ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  function wrap(ta, left, right, placeholder) {
    var s = ta.selectionStart, e = ta.selectionEnd;
    var sel = ta.value.slice(s, e) || placeholder;
    insertText(ta, left + sel + right);
    ta.setSelectionRange(s + left.length, s + left.length + sel.length);
  }

  function lineRange(ta) {
    var v = ta.value;
    var s = v.lastIndexOf("\n", ta.selectionStart - 1) + 1;
    var e = v.indexOf("\n", ta.selectionEnd);
    if (e === -1) e = v.length;
    return { s: s, e: e };
  }

  function prefixLines(ta, makePrefix, strip) {
    var r = lineRange(ta);
    var lines = ta.value.slice(r.s, r.e).split("\n");
    var allHave = lines.every(function (l) { return !l.trim() || strip.test(l); });
    var n = 0;
    var out = lines.map(function (l) {
      if (!l.trim()) return l;
      var bare = l.replace(strip, "");
      return allHave ? bare : makePrefix(n++) + bare;
    }).join("\n");
    ta.setSelectionRange(r.s, r.e);
    insertText(ta, out);
    ta.setSelectionRange(r.s, r.s + out.length);
  }

  var LIST_STRIP = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/;

  function format(ta, act) {
    switch (act) {
      case "bold":   wrap(ta, "**", "**", "bold text"); break;
      case "italic": wrap(ta, "*", "*", "italic text"); break;
      case "strike": wrap(ta, "~~", "~~", "struck text"); break;
      case "code":   wrap(ta, "`", "`", "code"); break;
      case "h1": case "h2": case "h3":
        var hashes = "######".slice(0, +act.charAt(1)) + " ";
        prefixLines(ta, function () { return hashes; }, new RegExp("^" + hashes.replace(/ $/, "\\s+")));
        break;
      case "ul":    prefixLines(ta, function () { return "- "; }, /^[-*+]\s+(?!\[[ xX]\])/); break;
      case "ol":    prefixLines(ta, function (n) { return (n + 1) + ". "; }, /^\d+[.)]\s+/); break;
      case "task":  prefixLines(ta, function () { return "- [ ] "; }, /^[-*+]\s+\[[ xX]\]\s+/); break;
      case "quote": prefixLines(ta, function () { return "> "; }, /^>\s?/); break;
      case "link": {
        var s = ta.selectionStart, sel = ta.value.slice(s, ta.selectionEnd) || "link text";
        insertText(ta, "[" + sel + "](https://)");
        ta.setSelectionRange(s + sel.length + 3, s + sel.length + 11);
        break;
      }
      case "image": case "video": {
        var s0 = ta.selectionStart, e0 = ta.selectionEnd;
        Media.pick(act, function (md) {
          if (!document.body.contains(ta)) return;
          ta.focus();
          ta.setSelectionRange(s0, e0);
          blockInsert(ta, md);
          if (ta.classList.contains("blk-input")) autosize(ta);
        });
        break;
      }
      case "block": {
        var code = ta.value.slice(ta.selectionStart, ta.selectionEnd) || "code";
        blockInsert(ta, "```\n" + code + "\n```");
        break;
      }
      case "table": blockInsert(ta, paletteMd("table")); break;
      case "al-left": case "al-center": case "al-right": case "al-justify":
        alignInTextarea(ta, act.slice(3));
        break;
      case "hr":    blockInsert(ta, "***"); break;
    }
  }

  function blockInsert(ta, md) {
    var v = ta.value, s = ta.selectionStart;
    var before = v.slice(0, s), after = v.slice(ta.selectionEnd);
    var pre = !before || /\n\n$/.test(before) ? "" : /\n$/.test(before) ? "\n" : "\n\n";
    var post = !after || /^\n\n/.test(after) ? "" : /^\n/.test(after) ? "\n" : "\n\n";
    insertText(ta, pre + md + post);
  }

  function indent(ta) {
    var r = lineRange(ta);
    var out = ta.value.slice(r.s, r.e).replace(/^/gm, "  ");
    ta.setSelectionRange(r.s, r.e);
    insertText(ta, out);
  }

  function outdent(ta) {
    var r = lineRange(ta);
    var text = ta.value.slice(r.s, r.e);
    var out = text.replace(/^ {1,2}/gm, "");
    if (out === text) return;
    ta.setSelectionRange(r.s, r.e);
    insertText(ta, out);
  }

  // Enter inside a list item starts the next item; Enter on an empty item ends the list
  function continueList(e, ta) {
    if (ta.selectionStart !== ta.selectionEnd) return;
    var v = ta.value, pos = ta.selectionStart;
    var ls = v.lastIndexOf("\n", pos - 1) + 1;
    var line = v.slice(ls, pos);
    var m = /^(\s*)([-*+]\s+\[[ xX]\]\s+|[-*+]\s+|(\d+)([.)])\s+|>\s?)/.exec(line);
    if (!m) return;
    e.preventDefault();
    if (!line.slice(m[0].length).trim() && pos === (v.indexOf("\n", pos) === -1 ? v.length : v.indexOf("\n", pos))) {
      ta.setSelectionRange(ls, pos);
      insertText(ta, "");
      return;
    }
    var marker = m[2];
    if (m[3]) marker = (+m[3] + 1) + m[4] + " ";
    else if (/\[[ xX]\]/.test(marker)) marker = marker.replace(/\[[ xX]\]/, "[ ]");
    insertText(ta, "\n" + m[1] + marker);
  }

  /* =====================================================================
     Edit bar + public API
     ===================================================================== */
  function buildBar() {
    var pal = document.getElementById("palette");
    pal.innerHTML = PALETTE.map(function (p) {
      return '<button type="button" class="chip" draggable="true" data-key="' + p.key +
        '" title="' + esc(p.title) + ' - click to insert, or drag into the document">' + esc(p.label) + "</button>";
    }).join("");

    pal.addEventListener("click", function (e) {
      var c = e.target.closest(".chip");
      if (!c) return;
      var md = paletteMd(c.dataset.key);
      if (paletteMedia(c.dataset.key)) { insertMediaAt(paletteMedia(c.dataset.key), null); return; }
      if (view === "source") { insertIntoSource(md); return; }
      var spot = defaultSpot();
      if (spot) insertBlock(spot.fileId, spot.index, md, true);
    });
    pal.addEventListener("dragstart", function (e) {
      var c = e.target.closest(".chip");
      if (!c) return;
      var md = paletteMd(c.dataset.key);
      drag = { type: "new", md: md, media: paletteMedia(c.dataset.key) };
      e.dataTransfer.effectAllowed = "copy";
      // plain text lets the chip be dropped straight into the source textarea too
      var text = view === "source" ? "\n\n" + md + "\n\n" : md;
      try { e.dataTransfer.setData("text/plain", text); } catch (err) {}
      document.body.classList.add("is-dragging");
    });
    pal.addEventListener("dragend", endDrag);

    document.getElementById("btnInsert").onclick = function () {
      if (!menu.hidden) { closeMenu(); return; }
      if (view === "source") { openMenu(this, {}); return; }
      var spot = defaultSpot();
      if (spot) openMenu(this, spot);
    };

    document.getElementById("viewBlocks").onclick = function () { setView("blocks"); };
    document.getElementById("viewSource").onclick = function () { setView("source"); };
    document.getElementById("btnUndo").onclick = undo;
    document.getElementById("btnRedo").onclick = redo;
    updateHistoryButtons();
  }

  function syncChrome() {
    document.body.classList.toggle("edit-on", enabled);
    document.getElementById("editbar").hidden = !enabled;
    var sw = document.getElementById("btnEdit");
    sw.setAttribute("aria-checked", String(enabled));
    document.getElementById("viewBlocks").setAttribute("aria-pressed", String(view === "blocks"));
    document.getElementById("viewSource").setAttribute("aria-pressed", String(view === "source"));
    container.classList.toggle("is-source", enabled && view === "source");
    container.classList.toggle("is-blocks", enabled && view === "blocks");
  }

  function setEnabled(on) {
    if (!on && editing) commitEdit();
    hideResizer(0);
    hideTableRz(0);
    enabled = !!on;
    closeMenu();
    syncChrome();
    api.render();
    api.save();
  }

  function setView(v) {
    if (editing) commitEdit();
    view = v === "source" ? "source" : "blocks";
    closeMenu();
    syncChrome();
    api.render();
    api.save();
  }

  // App calls this from render() while edit mode is on
  function render(docs, o) {
    closeMenu();
    closeAlignPop();
    hideResizer(0);
    hideTableRz(0);
    if (view === "source") renderSource();
    else renderBlocks(docs, o);
  }

  /* =====================================================================
     Touch keyboard bar: formatting buttons + Done, pinned just above the
     on-screen keyboard while a block or the source text is being edited.
     ===================================================================== */
  var KB_ACTS = [
    { act: "bold",   label: "<b>B</b>",      title: "Bold" },
    { act: "italic", label: "<i>I</i>",      title: "Italic" },
    { act: "strike", label: "<s>S</s>",      title: "Strikethrough" },
    { act: "code",   label: "&lt;/&gt;",     title: "Inline code" },
    { act: "link",   label: "Link",          title: "Link" },
    { sep: true },
    { act: "h1", label: "H1", title: "Heading 1" },
    { act: "h2", label: "H2", title: "Heading 2" },
    { act: "h3", label: "H3", title: "Heading 3" },
    { sep: true },
    { act: "ul",      label: "&bull; List", title: "Bulleted list" },
    { act: "ol",      label: "1. List",     title: "Numbered list" },
    { act: "task",    label: "&#9745;",     title: "Task list" },
    { act: "outdent", label: "&#8676;",     title: "Outdent" },
    { act: "indent",  label: "&#8677;",     title: "Indent" },
    { sep: true },
    { act: "al-center",  label: alignIcon("center"),  title: "Center text" },
    { act: "al-justify", label: alignIcon("justify"), title: "Justify text" },
    { act: "al-left",    label: alignIcon("left"),    title: "Align left" },
    { sep: true },
    { act: "quote", label: "&ldquo; Quote", title: "Quote" },
    { act: "block", label: "{ }",           title: "Code block" }
  ];
  var kb = null;             // { bar, ta }

  function isTextInput(n) { return !!n && n.matches && n.matches(".blk-input, .src-input"); }

  function buildKbBar() {
    var bar = document.createElement("div");
    bar.className = "kb-bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Formatting");
    bar.hidden = true;
    bar.innerHTML =
      '<div class="kb-scroll">' +
        KB_ACTS.map(function (b) {
          return b.sep ? '<span class="kb-sep"></span>'
            : '<button type="button" tabindex="-1" data-kb="' + b.act + '" title="' + b.title +
              '" aria-label="' + b.title + '">' + b.label + "</button>";
        }).join("") +
      "</div>" +
      '<button type="button" tabindex="-1" class="kb-done" data-kb="done">Done</button>';
    document.body.appendChild(bar);
    kb = { bar: bar, ta: null };

    // keep the focus (and the keyboard) in the text while tapping buttons
    bar.addEventListener("mousedown", function (e) { e.preventDefault(); });
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-kb]");
      var ta = kb.ta;
      if (!b || !ta || !document.body.contains(ta)) return;
      var act = b.dataset.kb;
      if (act === "done") {
        if (editing && editing.ta === ta) commitEdit(); else ta.blur();
        hideKbBar();
        return;
      }
      if (act === "indent") indent(ta);
      else if (act === "outdent") outdent(ta);
      else format(ta, act);
      if (ta.classList.contains("blk-input")) autosize(ta);
      keepCaretVisible(ta);
    });

    document.addEventListener("focusin", function (e) {
      if (!isTouch() || !isTextInput(e.target)) return;
      kb.ta = e.target;
      bar.hidden = false;
      document.body.classList.add("kb-on");
      placeKbBar();
      setTimeout(function () { keepCaretVisible(kb.ta); }, 300);   // after the keyboard slides up
    });
    document.addEventListener("focusout", function () {
      setTimeout(function () { if (!isTextInput(document.activeElement)) hideKbBar(); }, 0);
    });
    document.addEventListener("input", function (e) {
      if (kb.ta && e.target === kb.ta) keepCaretVisible(kb.ta);
    });
    if (window.visualViewport) {
      visualViewport.addEventListener("resize", placeKbBar);
      visualViewport.addEventListener("scroll", placeKbBar);
    }
  }

  function hideKbBar() {
    if (!kb) return;
    kb.bar.hidden = true;
    kb.ta = null;
    document.body.classList.remove("kb-on");
  }

  // iOS keeps fixed elements behind the keyboard: lift the bar by the part
  // of the layout viewport the keyboard covers (0 where the page resizes)
  function placeKbBar() {
    if (!kb || kb.bar.hidden) return;
    var vv = window.visualViewport;
    var covered = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    kb.bar.style.bottom = covered + "px";
    document.body.style.setProperty("--kb-space", (covered + kb.bar.offsetHeight) + "px");
  }

  // scroll so the line being typed is not hidden under the bar / keyboard
  function keepCaretVisible(ta) {
    if (!kb || kb.bar.hidden || !ta || !ta.classList.contains("blk-input")) return;
    var vv = window.visualViewport;
    var bottom = (vv ? vv.offsetTop + vv.height : window.innerHeight) - kb.bar.offsetHeight - 12;
    var r = ta.getBoundingClientRect();
    // caret line: estimate from how far into the text it sits
    var lines = ta.value.slice(0, ta.selectionEnd).split("\n").length;
    var total = ta.value.split("\n").length || 1;
    var y = r.top + (r.height * lines) / total;
    var scroller = document.getElementById("viewport");
    if (y > bottom && scroller) scroller.scrollTop += y - bottom;
  }

  /* =====================================================================
     Pictures / videos pasted or dropped straight into the document
     ===================================================================== */
  function mediaFiles(list) {
    return Array.prototype.filter.call(list || [], function (f) { return !!Media.kindOf(f); });
  }
  function hasFiles(e) {
    return !!(e.dataTransfer && e.dataTransfer.types &&
      Array.prototype.indexOf.call(e.dataTransfer.types, "Files") !== -1);
  }

  function bindMediaInput() {
    // paste a screenshot / copied image into a block or the source text
    document.addEventListener("paste", function (e) {
      var ta = e.target;
      if (!enabled || !isTextInput(ta)) return;
      var files = mediaFiles(e.clipboardData && e.clipboardData.files);
      if (!files.length) return;
      e.preventDefault();
      var s0 = ta.selectionStart, e0 = ta.selectionEnd;
      Media.filesToMarkdown(files).then(function (mds) {
        if (!mds.length || !document.body.contains(ta)) return;
        ta.focus();
        ta.setSelectionRange(s0, e0);
        blockInsert(ta, mds.join("\n\n"));
        if (ta.classList.contains("blk-input")) autosize(ta);
      }, function () { api.toast("Couldn't store that image in this browser"); });
    });

    // drop image / video files from the computer onto the document
    container.addEventListener("dragover", function (e) {
      if (!enabled || drag || !hasFiles(e)) return;
      e.preventDefault();
      if (view !== "blocks") return;
      var t = dropTarget(e);
      clearDropMarks();
      if (t) t.el.classList.add(t.cls);
    });
    container.addEventListener("dragleave", function (e) {
      if (!drag && !container.contains(e.relatedTarget)) clearDropMarks();
    });
    container.addEventListener("drop", function (e) {
      if (!enabled || drag || !e.dataTransfer) return;
      var files = mediaFiles(e.dataTransfer.files);
      clearDropMarks();
      if (!files.length) return;            // markdown files: let the app add them
      e.preventDefault();                   // the app's own drop handler skips it
      var t = view === "blocks" ? (dropTarget(e) || defaultSpot()) : null;
      var ta = view === "source" ? container.querySelector(".src-input") : null;
      Media.filesToMarkdown(files).then(function (mds) {
        if (!mds.length) return;
        if (ta) { ta.focus(); blockInsert(ta, mds.join("\n\n")); return; }
        if (!t) return;
        var f = api.fileById(t.fileId);
        if (!f) return;
        if (editing) commitEdit();
        var blocks = blocksOf(f);
        var at = Math.min(t.index, blocks.length);
        record([f]);
        blocks.splice.apply(blocks, [at, 0].concat(mds));
        setBlocks(f, blocks);
        lastSpot = { fileId: f.id, index: at + mds.length - 1 };
        api.changed();
        flashCard(f.id, at);
        api.toast(mds.length === 1 ? "Added 1 file" : "Added " + mds.length + " files");
      }, function () { api.toast("Couldn't store that file in this browser"); });
    });
  }

  /* =====================================================================
     Resizing pictures / videos (blocks view): hover one for size presets
     and a corner handle. The size is kept in the markdown as  ![alt|50%](src)
     ===================================================================== */
  var MEDIA_SEL = ".blk-body img, .blk-body video, .blk-body .media-embed";
  var RE_MEDIA_MD = /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
  var rz = null;             // { box, target, hideTimer, dragging }

  function mediaList(card) {
    return Array.prototype.slice.call(card.querySelectorAll(MEDIA_SEL));
  }

  // blank out code so  ![..](..)  written inside code is not counted
  function maskCode(text) {
    var blank = function (m) { return m.replace(/[^\n]/g, " "); };
    return text
      .replace(/(^|\n)( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n {0,3}\3[^\n]*|$)/g, blank)
      .replace(/(`+)[^`\n][\s\S]*?\1/g, blank);
  }

  // change the size ("" = full width) and/or position ("left" | "center" | "right")
  // of the n-th picture / video in a block
  function setMediaOpts(text, n, change) {
    var masked = maskCode(text), m, i = 0;
    RE_MEDIA_MD.lastIndex = 0;
    while ((m = RE_MEDIA_MD.exec(masked))) {
      if (i++ !== n) continue;
      var start = m.index + 2, end = start + m[1].length;
      var o = Markdown.parseMediaAlt(text.slice(start, end));
      var size = "size" in change ? change.size : o.size;
      var align = "align" in change ? change.align : o.align;
      var alt = o.alt + (size ? "|" + size : "") + (align && align !== "left" ? "|" + align : "");
      return text.slice(0, start) + alt + text.slice(end);
    }
    return text;
  }

  function currentSize(el) {
    var w = el.style.width;
    return /%$/.test(w) ? parseInt(w, 10) : w ? null : 100;
  }

  var ALIGNS = TEXT_ALIGNS.slice(0, 3);   // pictures: left / center / right

  function currentAlign(el) { return el.getAttribute("data-align") || "left"; }

  function buildResizer() {
    var box = document.createElement("div");
    box.className = "media-rz";
    box.hidden = true;
    box.innerHTML =
      '<div class="rz-bar" role="toolbar" aria-label="Size">' +
        [25, 50, 75, 100].map(function (p) {
          return '<button type="button" data-w="' + p + '" title="' + (p === 100 ? "Full width" : p + "% of the page width") + '">' +
            (p === 100 ? "Full" : p + "%") + "</button>";
        }).join("") +
        '<span class="rz-sep"></span>' +
        ALIGNS.map(function (a) {
          return '<button type="button" class="rz-al" data-al="' + a.id + '" title="' + a.title + '" aria-label="' + a.title + '">' + a.icon + "</button>";
        }).join("") +
        '<span class="rz-sep"></span>' +
        '<span class="rz-size"></span>' +
      "</div>" +
      '<span class="rz-handle" title="Drag to resize"></span>';
    document.body.appendChild(box);
    rz = { box: box, target: null, hideTimer: 0, dragging: false };

    box.addEventListener("pointerenter", function () { clearTimeout(rz.hideTimer); });
    box.addEventListener("pointerleave", function (e) {
      if (!rz.dragging && e.relatedTarget !== rz.target) hideResizer(120);
    });
    box.querySelector(".rz-bar").addEventListener("click", function (e) {
      if (!rz.target) return;
      var a = e.target.closest("button[data-al]");
      if (a) { commitMedia(rz.target, { align: a.dataset.al }); return; }
      var b = e.target.closest("button[data-w]");
      if (!b) return;
      var p = +b.dataset.w;
      commitMedia(rz.target, { size: p >= 100 ? "" : p + "%" });
    });

    var handle = box.querySelector(".rz-handle");
    handle.addEventListener("pointerdown", function (e) {
      var el = rz.target;
      if (!el) return;
      e.preventDefault();
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
      rz.dragging = true;
      box.classList.add("dragging");
      var startX = e.clientX, startW = el.getBoundingClientRect().width;
      var parentW = (el.parentElement && el.parentElement.clientWidth) || startW;
      var pct = currentSize(el) || Math.round(startW / parentW * 100);

      function move(ev) {
        var w = Math.max(40, Math.min(parentW, startW + ev.clientX - startX));
        pct = Math.round(w / parentW * 100);
        if (pct > 97) pct = 100;
        el.style.width = pct + "%";
        placeResizer();
      }
      function up() {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        rz.dragging = false;
        box.classList.remove("dragging");
        commitMedia(el, { size: pct >= 100 ? "" : pct + "%" });
      }
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });

    // follow the page while it scrolls; hide when the layout changes
    var vp = document.getElementById("viewport");
    if (vp) vp.addEventListener("scroll", placeResizer, { passive: true });
    window.addEventListener("resize", function () { hideResizer(0); });
    // touch: a tap anywhere else closes the size controls
    document.addEventListener("pointerdown", function (e) {
      if (!rz.target || rz.box.contains(e.target) || rz.target.contains(e.target)) return;
      if (e.pointerType === "touch") hideResizer(0);
    });

    container.addEventListener("pointerover", function (e) {
      if (!enabled || view !== "blocks" || rz.dragging || e.pointerType === "touch") return;
      var el = e.target.closest && e.target.closest(MEDIA_SEL);
      if (el && !el.closest(".blk.editing")) showResizer(el);
    });
    container.addEventListener("pointerout", function (e) {
      if (!rz.target || rz.dragging || e.pointerType === "touch") return;
      var to = e.relatedTarget;
      if (to && (to === rz.target || rz.target.contains(to) || box.contains(to))) return;
      hideResizer(120);
    });
  }

  function showResizer(el) {
    clearTimeout(rz.hideTimer);
    rz.target = el;
    rz.box.hidden = false;
    placeResizer();
  }

  function hideResizer(delay) {
    if (!rz) return;
    clearTimeout(rz.hideTimer);
    rz.hideTimer = setTimeout(function () {
      if (rz.dragging) return;
      rz.box.hidden = true;
      rz.target = null;
    }, delay || 0);
  }

  function placeResizer() {
    if (!rz || !rz.target || rz.box.hidden) return;
    if (!document.body.contains(rz.target)) { hideResizer(0); return; }
    var r = rz.target.getBoundingClientRect(), b = rz.box;
    b.style.left = r.left + "px";
    b.style.top = r.top + "px";
    b.style.width = r.width + "px";
    b.style.height = r.height + "px";
    b.classList.toggle("bar-above", r.width < 340 || r.height < 70);
    var p = currentSize(rz.target);
    b.querySelector(".rz-size").textContent = p ? p + "%" : rz.target.style.width;
    Array.prototype.forEach.call(b.querySelectorAll("button[data-w]"), function (x) {
      x.classList.toggle("cur", +x.dataset.w === p);
    });
    var al = currentAlign(rz.target);
    Array.prototype.forEach.call(b.querySelectorAll("button[data-al]"), function (x) {
      x.classList.toggle("cur", x.dataset.al === al);
    });
  }

  function commitMedia(el, change) {
    var card = el.closest(".blk");
    if (!card) return;
    var n = mediaList(card).indexOf(el);
    var fileId = +card.dataset.file, index = +card.dataset.index;
    var f = api.fileById(fileId);
    if (!f || n < 0) return;
    var blocks = blocksOf(f);
    var text = blocks[index];
    if (text === undefined) return;
    var next = setMediaOpts(text, n, change);
    if (next === text) { placeResizer(); return; }
    record([f]);
    blocks[index] = next;
    setBlocks(f, blocks);
    // re-render just this block, then keep the controls on the same picture
    card.querySelector(".blk-body").innerHTML = bodyHtml(f, next, index);
    api.changed({ soft: true });
    var again = mediaList(card)[n];
    if (again) showResizer(again); else hideResizer(0);
    // pictures may still be loading: settle the outline once they are
    setTimeout(placeResizer, 60);
  }

  /* =====================================================================
     Table column widths (blocks view): hover a table for drag handles on
     the column borders. Widths are stored as the dash counts of the
     separator row  | ---- | ------------ |  (Pandoc style).
     ===================================================================== */
  var TABLE_SEL = ".blk-body table";
  var tz = null;             // { box, bar, table, grips, hideTimer, dragging }

  function tableList(card) { return Array.prototype.slice.call(card.querySelectorAll(TABLE_SEL)); }

  // rewrite the separator row of the n-th table in a block; pcts null = automatic
  function setTableWidths(text, n, pcts) {
    var lines = text.split("\n"), masked = maskCode(text).split("\n"), count = 0;
    for (var i = 0; i < masked.length - 1; i++) {
      if (!Markdown.isTableStart(masked, i)) continue;
      if (count++ !== n) {
        i += 2;
        while (i < masked.length && masked[i].trim() && masked[i].indexOf("|") !== -1) i++;
        continue;
      }
      var cols = Markdown.splitRow(lines[i]).length;
      var old = Markdown.splitRow(lines[i + 1]);
      var indent = /^\s*/.exec(lines[i + 1])[0];
      var cells = [];
      for (var j = 0; j < cols; j++) {
        var d = old[j] || "---";
        var l = d.charAt(0) === ":", r = d.length > 1 && d.charAt(d.length - 1) === ":";
        var dashes = pcts ? Math.max(4, Math.round(pcts[j] * 0.6)) : 3;
        cells.push((l ? ":" : "") + new Array(dashes + 1).join("-") + (r ? ":" : ""));
      }
      lines[i + 1] = indent + "| " + cells.join(" | ") + " |";
      return lines.join("\n");
    }
    return text;
  }

  function buildTableResizer() {
    var box = document.createElement("div");
    box.className = "tbl-rz";
    box.hidden = true;
    box.innerHTML =
      '<div class="tbl-rz-bar" role="toolbar" aria-label="Column widths">' +
        TEXT_ALIGNS.map(function (a) {
          var t = a.id === "justify" ? "Stretch to full width" : a.id === "center" ? "Center the table" : a.title;
          return '<button type="button" class="tbl-al" data-tal="' + a.id + '" title="' + t + '" aria-label="' + t + '">' + a.icon + "</button>";
        }).join("") +
        '<span class="rz-sep"></span>' +
        ["50%", "75%", ""].map(function (w) {
          return '<button type="button" data-tsize="' + w + '" title="' + (w ? "Table " + w + " of the page width" : "Full page width") + '">' +
            (w || "Full") + "</button>";
        }).join("") +
        '<span class="rz-sep"></span>' +
        '<button type="button" data-tw="equal" title="Give every column the same width">Equal cols</button>' +
        '<button type="button" data-tw="auto" title="Let the columns fit their content">Auto</button>' +
      "</div>";
    document.body.appendChild(box);
    tz = { box: box, bar: box.querySelector(".tbl-rz-bar"), table: null, grips: [], hideTimer: 0, dragging: false };

    box.addEventListener("pointerenter", function () { clearTimeout(tz.hideTimer); });
    box.addEventListener("pointerleave", function (e) {
      if (!tz.dragging && !(tz.table && tz.table.contains(e.relatedTarget))) hideTableRz(150);
    });
    tz.bar.addEventListener("click", function (e) {
      if (!tz.table) return;
      var card = tz.table.closest(".blk");
      var al = e.target.closest("button[data-tal]"), sz = e.target.closest("button[data-tsize]");
      if (card && (al || sz)) {
        var fid = +card.dataset.file, idx = +card.dataset.index;
        hideTableRz(0);
        if (al) alignBlock(fid, idx, al.dataset.tal);
        else blockWidth(fid, idx, sz.dataset.tsize);
        return;
      }
      var b = e.target.closest("button[data-tw]");
      if (!b) return;
      var cols = colCount(tz.table);
      var pcts = null;
      if (b.dataset.tw === "equal") {
        pcts = [];
        for (var k = 0; k < cols; k++) pcts.push(100 / cols);
      }
      commitTable(tz.table, pcts);
    });

    var vp = document.getElementById("viewport");
    if (vp) vp.addEventListener("scroll", placeTableRz, { passive: true });
    window.addEventListener("resize", function () { hideTableRz(0); });
    document.addEventListener("pointerdown", function (e) {
      if (!tz.table || e.pointerType !== "touch") return;
      if (tz.box.contains(e.target) || tz.table.contains(e.target)) return;
      hideTableRz(0);
    });

    container.addEventListener("pointerover", function (e) {
      if (!enabled || view !== "blocks" || tz.dragging || e.pointerType === "touch") return;
      var t = e.target.closest && e.target.closest(TABLE_SEL);
      if (t && !t.closest(".blk.editing")) showTableRz(t);
    });
    container.addEventListener("pointerout", function (e) {
      if (!tz.table || tz.dragging || e.pointerType === "touch") return;
      var to = e.relatedTarget;
      if (to && (tz.table.contains(to) || tz.box.contains(to))) return;
      hideTableRz(150);
    });
  }

  function colCount(table) {
    var row = table.rows[0];
    return row ? row.cells.length : 0;
  }

  function showTableRz(table) {
    clearTimeout(tz.hideTimer);
    if (tz.table !== table) {
      tz.table = table;
      buildGrips();
    }
    tz.box.hidden = false;
    placeTableRz();
  }

  function hideTableRz(delay) {
    if (!tz) return;
    clearTimeout(tz.hideTimer);
    tz.hideTimer = setTimeout(function () {
      if (tz.dragging) return;
      tz.box.hidden = true;
      tz.table = null;
    }, delay || 0);
  }

  function buildGrips() {
    tz.grips.forEach(function (g) { g.remove(); });
    tz.grips = [];
    var n = colCount(tz.table);
    for (var k = 0; k < n - 1; k++) {
      var g = document.createElement("span");
      g.className = "tbl-grip";
      g.title = "Drag to resize columns";
      g.dataset.k = k;
      g.addEventListener("pointerdown", startColDrag);
      tz.box.appendChild(g);
      tz.grips.push(g);
    }
  }

  function placeTableRz() {
    if (!tz || !tz.table || tz.box.hidden) return;
    if (!document.body.contains(tz.table)) { hideTableRz(0); return; }
    var t = tz.table, r = t.getBoundingClientRect(), b = tz.box;
    b.style.left = r.left + "px";
    b.style.top = r.top + "px";
    b.style.width = r.width + "px";
    b.style.height = r.height + "px";
    var cells = t.rows[0] ? t.rows[0].cells : [];
    tz.grips.forEach(function (g, k) {
      var c = cells[k];
      if (!c) return;
      g.style.left = (c.getBoundingClientRect().right - r.left) + "px";
    });
    b.classList.toggle("sized", t.classList.contains("t-sized"));
    var card = t.closest(".blk"), f = card && api.fileById(+card.dataset.file);
    var info = f ? Markdown.blockAlign(blocksOf(f)[+card.dataset.index] || "") : { align: "left", width: "" };
    Array.prototype.forEach.call(b.querySelectorAll("button[data-tal]"), function (x) {
      x.classList.toggle("cur", x.dataset.tal === info.align);
    });
    Array.prototype.forEach.call(b.querySelectorAll("button[data-tsize]"), function (x) {
      x.classList.toggle("cur", x.dataset.tsize === info.width);
    });
  }

  function startColDrag(e) {
    var t = tz.table;
    if (!t) return;
    e.preventDefault();
    var grip = e.currentTarget, k = +grip.dataset.k;
    try { grip.setPointerCapture(e.pointerId); } catch (err) {}
    tz.dragging = true;
    tz.box.classList.add("dragging");
    var cells = t.rows[0].cells, widths = [];
    for (var j = 0; j < cells.length; j++) widths.push(cells[j].getBoundingClientRect().width);
    var total = widths.reduce(function (a, b) { return a + b; }, 0);
    // switch the table to fixed columns while dragging
    var cg = t.querySelector("colgroup");
    if (!cg) {
      cg = document.createElement("colgroup");
      widths.forEach(function () { cg.appendChild(document.createElement("col")); });
      t.insertBefore(cg, t.firstChild);
    }
    t.classList.add("t-sized");
    var colsEl = cg.children;
    var apply = function (w) {
      for (var j = 0; j < colsEl.length; j++) colsEl[j].style.width = (w[j] / total * 100) + "%";
      placeTableRz();
    };
    apply(widths);
    var startX = e.clientX, a0 = widths[k], b0 = widths[k + 1], MIN = 36, cur = widths.slice();

    function move(ev) {
      var dx = ev.clientX - startX;
      dx = Math.max(MIN - a0, Math.min(b0 - MIN, dx));
      cur[k] = a0 + dx;
      cur[k + 1] = b0 - dx;
      apply(cur);
    }
    function up() {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      tz.dragging = false;
      tz.box.classList.remove("dragging");
      commitTable(t, cur.map(function (w) { return w / total * 100; }));
    }
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  }

  function commitTable(table, pcts) {
    var card = table.closest(".blk");
    if (!card) return;
    var n = tableList(card).indexOf(table);
    var fileId = +card.dataset.file, index = +card.dataset.index;
    var f = api.fileById(fileId);
    if (!f || n < 0) return;
    var blocks = blocksOf(f), text = blocks[index];
    if (text === undefined) return;
    var next = setTableWidths(text, n, pcts);
    if (next !== text) {
      record([f]);
      blocks[index] = next;
      setBlocks(f, blocks);
    }
    // re-render this block so the table shows exactly what is stored
    card.querySelector(".blk-body").innerHTML = bodyHtml(f, next, index);
    if (next !== text) api.changed({ soft: true });
    var again = tableList(card)[n];
    tz.table = null;
    if (again) showTableRz(again); else hideTableRz(0);
  }

  function init(appApi) {
    api = appApi;
    container = api.container;
    buildMenu();
    buildAlignPop();
    buildBar();
    buildKbBar();
    bindBlockEvents();
    bindMediaInput();
    buildResizer();
    buildTableResizer();
    syncChrome();
  }

  return {
    init: init,
    render: render,
    isOn: function () { return enabled; },
    view: function () { return view; },
    toggle: function () { setEnabled(!enabled); },
    setEnabled: setEnabled,
    undo: undo,
    redo: redo,
    isEditingText: function () { return !!editing; },
    commit: commitEdit,
    state: function () { return { on: enabled, view: view }; },
    restore: function (s) {
      if (!s) return;
      enabled = !!s.on;
      view = s.view === "source" ? "source" : "blocks";
      if (container) syncChrome();
    }
  };
})();
