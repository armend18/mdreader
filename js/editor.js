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
    { key: "img",   label: "Image",   title: "Image",         md: "![Image description](https://example.com/image.png)" },
    { key: "hr",    label: "Divider", title: "Divider",       md: "***" }
  ];
  function paletteMd(key) {
    for (var i = 0; i < PALETTE.length; i++) if (PALETTE[i].key === key) return PALETTE[i].md;
    return "";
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
        else if (act === "del") removeBlock(id, i);
        else if (act === "dup") duplicateBlock(id, i);
        else if (act === "up" && i > 0) moveBlock(id, i, id, i - 1);
        else if (act === "down") moveBlock(id, i, id, i + 2);
        return;
      }

      if (!card || card.classList.contains("editing")) return;
      if (e.target.closest("a, button, input, .blk-gutter")) return;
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
    { act: "link",  label: "Link",  title: "Link (Ctrl+K)" },
    { act: "image", label: "Image", title: "Image" },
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
      case "image": blockInsert(ta, "![Image description](https://example.com/image.png)"); break;
      case "block": {
        var code = ta.value.slice(ta.selectionStart, ta.selectionEnd) || "code";
        blockInsert(ta, "```\n" + code + "\n```");
        break;
      }
      case "table": blockInsert(ta, paletteMd("table")); break;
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
      if (view === "source") { insertIntoSource(md); return; }
      var spot = defaultSpot();
      if (spot) insertBlock(spot.fileId, spot.index, md, true);
    });
    pal.addEventListener("dragstart", function (e) {
      var c = e.target.closest(".chip");
      if (!c) return;
      var md = paletteMd(c.dataset.key);
      drag = { type: "new", md: md };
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

  function init(appApi) {
    api = appApi;
    container = api.container;
    buildMenu();
    buildBar();
    buildKbBar();
    bindBlockEvents();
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
