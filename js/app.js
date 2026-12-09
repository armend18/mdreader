"use strict";

/* =====================================================================
   Application
   ===================================================================== */
var App = (function () {

  var STORE_KEY = "md-multi-viewer:v1";
  function $(id) { return document.getElementById(id); }

  var el = {
    list: $("fileList"), content: $("content"), empty: $("empty"),
    outline: $("outline"), outlineWrap: $("outlineWrap"),
    sidebar: $("sidebar"), viewport: $("viewport"),
    input: $("fileInput"), search: $("search"), count: $("fileCount"),
    docName: $("docName"),
    mask: $("dropmask"), toast: $("toast"),
    optTitles: $("optTitles"), optRule: $("optRule"),
    optBreak: $("optBreak"), optOutline: $("optOutline"),
    optThemedPdf: $("optThemedPdf")
  };

  var files = [];          // { id, name, title, content, included, folder }
  var folders = [];        // { id, name, open }  (one level, files keep a folder id)
  var mode = "single";     // "single" | "combined"
  var activeId = null;
  var filter = "";
  var uid = 1;

  /* ---------- reading zoom (document only, not the whole page) ---------- */
  var ZOOM_KEY = "md-multi-viewer:zoom";
  var ZOOM_MIN = 0.5, ZOOM_MAX = 2.5, ZOOM_STEP = 0.1;
  var zoom = 1, zoomSaveTimer = 0;

  function setZoom(z, anchorY) {
    z = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) * 100) / 100;
    if (z === zoom) return;
    var vp = el.viewport;
    if (anchorY == null) anchorY = vp.clientHeight / 2;
    var oldH = vp.scrollHeight, oldTop = vp.scrollTop;

    zoom = z;
    document.documentElement.style.setProperty("--zoom", String(z));
    updateZoomUi();
    Array.prototype.forEach.call(el.content.querySelectorAll(".blk-input"), function (ta) {
      ta.style.height = "auto";
      ta.style.height = (ta.scrollHeight + 2) + "px";
    });

    // keep the line under the cursor (or the middle of the screen) where it was
    var ratio = vp.scrollHeight / (oldH || 1);
    var prev = vp.style.scrollBehavior;
    vp.style.scrollBehavior = "auto";
    vp.scrollTop = (oldTop + anchorY) * ratio - anchorY;
    vp.style.scrollBehavior = prev;


    clearTimeout(zoomSaveTimer);
    zoomSaveTimer = setTimeout(function () {
      try { localStorage.setItem(ZOOM_KEY, String(zoom)); } catch (e) {}
    }, 250);
    if (window.ScrollArea) ScrollArea.updateAll();
    updateSpy();
  }

  function updateZoomUi() {
    var r = $("zoomReset");
    r.textContent = Math.round(zoom * 100) + "%";
    r.classList.toggle("changed", zoom !== 1);
    $("zoomOut").disabled = zoom <= ZOOM_MIN;
    $("zoomIn").disabled = zoom >= ZOOM_MAX;
  }

  function stepZoom(dir) {
    // snap to the 10% grid so steps land on round numbers
    setZoom(dir === 0 ? 1 : Math.round((zoom + dir * ZOOM_STEP) * 10) / 10);
  }

  function initZoom() {
    var z = 1;
    try { z = parseFloat(localStorage.getItem(ZOOM_KEY)) || 1; } catch (e) {}
    setZoom(z);
    updateZoomUi();

    $("zoomIn").onclick = function () { stepZoom(1); };
    $("zoomOut").onclick = function () { stepZoom(-1); };
    $("zoomReset").onclick = function () { stepZoom(0); };

    // Ctrl + wheel and trackpad pinch (sent as ctrl+wheel) zoom the document,
    // never the browser page
    window.addEventListener("wheel", function (e) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      var dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      dy = Math.max(-100, Math.min(100, dy));
      var r = el.viewport.getBoundingClientRect();
      var y = Math.min(r.height, Math.max(0, e.clientY - r.top));
      setZoom(zoom * Math.exp(-dy * 0.0025), y);
    }, { passive: false });
  }

  /* ---------- persistence ---------- */
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        files: files, folders: folders, mode: mode, activeId: activeId,
        docName: el.docName.value,
        editor: Editor.state(),
        theme: document.documentElement.dataset.theme,
        themeMode: document.documentElement.dataset.modePref,
        opts: {
          titles: el.optTitles.checked, rule: el.optRule.checked,
          brk: el.optBreak.checked, outline: el.optOutline.checked,
          themedPdf: el.optThemedPdf.checked
        }
      }));
      setSaveState("Saved locally", false);
    } catch (e) {
      // over quota: the session still works, it just isn't restored
      setSaveState("Not saved: browser storage is full. Export your work.", true);
    }
  }

  function setSaveState(text, bad) {
    var s = $("saveState");
    if (!s) return;
    s.textContent = text;
    s.classList.toggle("bad", !!bad);
  }

  function load() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(STORE_KEY) || "null"); } catch (e) {}
    // style (classic | comic | notepad | cat) and brightness (light | dark | auto)
    var root = document.documentElement;
    var theme = s && s.theme, pref = s && s.themeMode;
    // older saves had one combined setting: "light" / "dark", or a style that was light only
    if (theme === "light" || theme === "dark") { pref = pref || theme; theme = "classic"; }
    else if (theme && !pref) pref = "light";
    if (["classic", "comic", "notepad", "cat"].indexOf(theme) === -1) theme = "classic";
    if (["light", "dark", "auto"].indexOf(pref) === -1) pref = "auto";
    root.dataset.theme = theme;
    root.dataset.modePref = pref;
    root.dataset.mode = pref === "auto"
      ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : pref;
    if (!s) return;
    files = Array.isArray(s.files) ? s.files : [];
    folders = Array.isArray(s.folders) ? s.folders : [];
    folders.forEach(function (d) { uid = Math.max(uid, (d.id || 0) + 1); });
    files.forEach(function (f) { uid = Math.max(uid, (f.id || 0) + 1); });
    folders.forEach(function (d) { d.id = d.id || uid++; d.open = d.open !== false; });
    files.forEach(function (f) { f.id = f.id || uid++; });
    mode = s.mode === "combined" ? "combined" : "single";
    activeId = s.activeId;
    el.docName.value = s.docName || "";
    Editor.restore(s.editor);
    if (s.opts) {
      el.optTitles.checked = s.opts.titles !== false;
      el.optRule.checked = s.opts.rule !== false;
      el.optBreak.checked = !!s.opts.brk;
      el.optOutline.checked = s.opts.outline !== false;
      el.optThemedPdf.checked = s.opts.themedPdf !== false;
    }
  }

  /* ---------- helpers ---------- */
  var toastTimer = 0;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove("on"); }, 2000);
  }

  function baseName(n) { return n.replace(/\.(md|markdown|mdown|mkd|mdx|txt)$/i, ""); }

  function titleFor(name, content) {
    var meta = Markdown.frontMatter(content).meta;
    return (meta.title || Markdown.firstHeading(content) || baseName(name)).slice(0, 120);
  }

  function wordCount(text) {
    var w = (text.trim().match(/\S+/g) || []).length;
    return w + " word" + (w === 1 ? "" : "s");
  }

  function slugFile(s) {
    return (String(s).toLowerCase().replace(/[^\w\s-]/g, "").trim()
      .replace(/\s+/g, "-") || "document").slice(0, 60);
  }

  // strip characters Windows / macOS refuse in a filename, keep the rest as typed
  function cleanFileName(s) {
    return String(s)
      .replace(/[\\/:*?"<>|]/g, "")
      .replace(/[\u0000-\u001f]/g, "")
      .replace(/^[\s.]+|[\s.]+$/g, "")
      .slice(0, 80);
  }

  // the name used when the "Save as" box is left empty
  function autoName() {
    if (mode === "combined") return "combined";
    var active = fileById(activeId);
    return active ? slugFile(active.title) : "document";
  }

  // what the next download / print will actually be called
  function exportName() {
    return cleanFileName(el.docName.value) || autoName();
  }

  function fileById(id) {
    for (var i = 0; i < files.length; i++) if (files[i].id === id) return files[i];
    return null;
  }

  /* ---------- adding files ---------- */
  function addFiles(fileList) {
    var arr = Array.prototype.slice.call(fileList).filter(function (f) {
      return /\.(md|markdown|mdown|mkd|mdx|txt)$/i.test(f.name) ||
             (f.type && f.type.indexOf("text/") === 0);
    });
    if (!arr.length) {
      var media = Array.prototype.some.call(fileList, function (f) { return !!Media.kindOf(f); });
      toast(media ? "To add pictures or videos, turn on Edit and drop them into the document"
                  : "No markdown files in that drop");
      return;
    }

    arr.sort(function (a, b) {
      return a.name.localeCompare(b.name, undefined, { numeric: true });
    });

    Promise.all(arr.map(function (f) {
      return f.text().then(function (text) { return { f: f, text: text }; },
                           function () { return null; });
    })).then(function (results) {
      var added = 0;
      results.forEach(function (r) {
        if (!r) return;
        files.push({
          id: uid++, name: r.f.name, title: titleFor(r.f.name, r.text),
          content: r.text, included: true
        });
        added++;
      });
      if (!activeId && files.length) activeId = files[0].id;
      render();
      save();
      toast(added + " file" + (added === 1 ? "" : "s") + " added");
    });
  }

  /* ---------- new / rename ---------- */
  function uniqueName(name) {
    var taken = new Set(files.map(function (f) { return f.name.toLowerCase(); }));
    if (!taken.has(name.toLowerCase())) return name;
    var base = baseName(name), ext = name.slice(base.length) || ".md", n = 2;
    while (taken.has((base + "-" + n + ext).toLowerCase())) n++;
    return base + "-" + n + ext;
  }

  function newFile() {
    var name = uniqueName("untitled.md");
    var f = { id: uid++, name: name, title: "", content: "# Untitled\n\nStart writing here.\n", included: true };
    f.title = titleFor(f.name, f.content);
    files.push(f);
    activeId = f.id;
    if (mode === "combined") setMode("single");
    if (!Editor.isOn()) Editor.setEnabled(true);
    else { render(); save(); }
    toast("New document created");
  }

  // edit a name in place: the row in the list turns into a text field.
  // Enter or clicking away saves, Esc cancels. done(text) gets null on cancel.
  function editInline(li, value, selectLen, done) {
    if (!li || li.classList.contains("renaming")) return;
    li.classList.add("renaming");
    li.draggable = false;

    var input = document.createElement("input");
    input.type = "text";
    input.className = "ren-input";
    input.value = value;
    input.spellcheck = false;
    input.autocomplete = "off";
    input.setAttribute("aria-label", "Name");
    li.querySelector(".f-meta").appendChild(input);
    input.focus();
    input.setSelectionRange(0, selectLen);

    var finished = false;
    function finish(commit) {
      if (finished) return;
      finished = true;
      done(commit ? input.value : null);
    }
    input.addEventListener("keydown", function (e) {
      e.stopPropagation();   // keep J / K / E etc. from reaching the app shortcuts
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
    });
    input.addEventListener("blur", function () { finish(true); });
  }

  function rename(id) {
    var f = fileById(id);
    if (!f) return;
    var li = el.list.querySelector('li[data-id="' + id + '"]');
    // select the name, not ".md"
    editInline(li, f.name, baseName(f.name).length, function (text) {
      var name = text === null ? "" : cleanFileName(text);
      if (name && !/\.(md|markdown|mdown|mkd|mdx|txt)$/i.test(name)) name += ".md";
      if (name && name !== f.name) {
        f.name = name;
        f.title = titleFor(f.name, f.content);
        render(true); save();
      } else {
        renderList();
      }
    });
  }

  /* ---------- folders ---------- */
  function folderById(id) {
    for (var i = 0; i < folders.length; i++) if (folders[i].id === id) return folders[i];
    return null;
  }
  function folderOf(f) { return f.folder != null && folderById(f.folder) ? f.folder : null; }
  function filesIn(fid) { return files.filter(function (f) { return folderOf(f) === fid; }); }

  // keep the files array in the order the list shows: folders first (in
  // folder order), then loose files. Everything that walks the array
  // (combined view, numbering, J / K, exports) then follows the sidebar.
  function normalize() {
    var pos = {};
    folders.forEach(function (d, i) { pos[d.id] = i; });
    files.forEach(function (f) { if (folderOf(f) === null) f.folder = null; });
    files.sort(function (a, b) {   // stable: order inside a group is kept
      var ka = a.folder === null ? folders.length : pos[a.folder];
      var kb = b.folder === null ? folders.length : pos[b.folder];
      return ka - kb;
    });
  }

  function uniqueFolderName(name) {
    var taken = new Set(folders.map(function (d) { return d.name.toLowerCase(); }));
    if (!taken.has(name.toLowerCase())) return name;
    var n = 2;
    while (taken.has((name + " " + n).toLowerCase())) n++;
    return name + " " + n;
  }

  // returns the new folder; the caller decides what goes into it
  function newFolder() {
    var d = { id: uid++, name: uniqueFolderName("New folder"), open: true };
    folders.push(d);
    el.sidebar.classList.remove("collapsed");
    filter = ""; el.search.value = "";
    render(true); save();
    renameFolder(d.id);
    return d;
  }

  function renameFolder(fid) {
    var d = folderById(fid);
    if (!d) return;
    var li = el.list.querySelector('li[data-folder="' + fid + '"].folder-row');
    if (li) li.scrollIntoView({ block: "nearest" });
    editInline(li, d.name, d.name.length, function (text) {
      var name = text === null ? "" : text.replace(/\s+/g, " ").trim().slice(0, 80);
      if (name && name !== d.name) {
        d.name = name;
        render(true); save();
      } else {
        renderList();
      }
    });
  }

  // removing a folder keeps its files: they move out to the top level
  function removeFolder(fid) {
    var n = filesIn(fid).length;
    files.forEach(function (f) { if (f.folder === fid) f.folder = null; });
    folders = folders.filter(function (d) { return d.id !== fid; });
    render(true); save();
    toast(n ? "Folder removed, its " + n + " file" + (n === 1 ? "" : "s") + " moved out" : "Folder removed");
  }

  function moveToFolder(id, fid) {
    var f = fileById(id);
    if (!f) return;
    var i = files.indexOf(f);
    files.splice(i, 1);
    files.push(f);           // last in its new group once normalized
    f.folder = fid;
    var d = folderById(fid);
    if (d) d.open = true;
    render(true); save();
    toast(d ? "Moved to " + d.name : "Moved out of the folder");
  }

  /* "Move to folder" menu, opened from a file's folder button */
  var moveMenu = null;
  function closeMoveMenu() {
    if (moveMenu) { moveMenu.remove(); moveMenu = null; }
  }
  function openMoveMenu(id, anchor) {
    closeMoveMenu();
    var f = fileById(id);
    if (!f) return;
    var cur = folderOf(f);
    var m = document.createElement("div");
    m.className = "menu move-menu";
    m.setAttribute("role", "menu");
    var html = '<div class="menu-title">Move to folder</div>';
    folders.forEach(function (d) {
      if (d.id === cur) return;
      html += '<button role="menuitem" data-to="' + d.id + '">' + ICON.folder + "<span></span></button>";
    });
    if (cur !== null) html += '<button role="menuitem" data-to="none">' + ICON.out + "<span>No folder</span></button>";
    html += '<button role="menuitem" data-to="new">' + ICON.folderPlus + "<span>New folder...</span></button>";
    m.innerHTML = html;
    // folder names go in as text
    var named = m.querySelectorAll("button[data-to] span");
    folders.filter(function (d) { return d.id !== cur; }).forEach(function (d, i) { named[i].textContent = d.name; });
    document.body.appendChild(m);
    moveMenu = m;

    var r = anchor.getBoundingClientRect();
    var top = r.bottom + 4, left = r.right - m.offsetWidth;
    if (top + m.offsetHeight > innerHeight - 8) top = Math.max(8, r.top - 4 - m.offsetHeight);
    m.style.top = top + "px";
    m.style.left = Math.max(8, left) + "px";
    var first = m.querySelector("button");
    if (first) first.focus();

    m.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-to]");
      if (!b) return;
      var to = b.dataset.to;
      closeMoveMenu();
      if (to === "none") moveToFolder(id, null);
      else if (to === "new") {
        var d = { id: uid++, name: uniqueFolderName("New folder"), open: true };
        folders.push(d);
        moveToFolder(id, d.id);
        renameFolder(d.id);
      }
      else moveToFolder(id, +to);
    });
    m.addEventListener("keydown", function (e) {
      var items = Array.prototype.slice.call(m.querySelectorAll("button"));
      var i = items.indexOf(document.activeElement);
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); closeMoveMenu(); anchor.focus(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === "Tab") closeMoveMenu();
    });
  }
  document.addEventListener("pointerdown", function (e) {
    if (moveMenu && !e.target.closest(".move-menu")) closeMoveMenu();
  });
  window.addEventListener("resize", closeMoveMenu);

  /* ---------- sidebar ---------- */
  var ICON = {
    grip: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15l-6-6-6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    folderPlus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/></svg>',
    folderMove: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 13h6M13 11l2 2-2 2"/></svg>',
    out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
    caret: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>'
  };

  function renderList() {
    normalize();
    el.count.textContent = files.length;
    el.list.innerHTML = "";
    var q = filter.toLowerCase();
    var matches = function (f) { return !q || (f.name + " " + f.title).toLowerCase().indexOf(q) !== -1; };

    folders.forEach(function (d) {
      var inside = filesIn(d.id);
      var nameHit = q && d.name.toLowerCase().indexOf(q) !== -1;
      var shown = nameHit ? inside : inside.filter(matches);
      if (q && !nameHit && !shown.length) return;
      var open = d.open || !!q;    // a search opens folders with hits

      var li = document.createElement("li");
      li.className = "folder-row" + (open ? " open" : "");
      li.dataset.folder = d.id;
      li.draggable = true;
      li.title = d.name;
      li.innerHTML =
        '<button class="fold" aria-expanded="' + open + '" title="' + (open ? "Collapse" : "Expand") + '">' + ICON.caret + "</button>" +
        '<span class="f-ico">' + ICON.folder + "</span>" +
        '<input class="chk fchk" type="checkbox" title="Include this folder in the combined view">' +
        '<span class="f-meta"><span class="f-name"></span><span class="f-sub"></span></span>' +
        '<span class="f-actions">' +
          '<button class="ren" title="Rename folder">' + ICON.pencil + "</button>" +
          '<button class="rm" title="Remove folder (keeps its files)">' + ICON.x + "</button>" +
        "</span>";
      li.querySelector(".f-name").textContent = d.name;
      li.querySelector(".f-sub").textContent = inside.length + " file" + (inside.length === 1 ? "" : "s");
      var chk = li.querySelector(".fchk");
      var on = inside.filter(function (f) { return f.included; }).length;
      chk.checked = inside.length > 0 && on === inside.length;
      chk.indeterminate = on > 0 && on < inside.length;
      chk.disabled = !inside.length;
      el.list.appendChild(li);

      if (!open) return;
      if (!inside.length) {
        var hint = document.createElement("li");
        hint.className = "folder-empty";
        hint.dataset.folder = d.id;
        hint.textContent = "Empty. Drag files here.";
        el.list.appendChild(hint);
      }
      shown.forEach(function (f) { el.list.appendChild(fileRow(f, true)); });
    });

    files.forEach(function (f) {
      if (f.folder === null && matches(f)) el.list.appendChild(fileRow(f, false));
    });

    ScrollArea.updateAll();
  }

  function fileRow(f, inFolder) {
    var li = document.createElement("li");
    li.dataset.id = f.id;
    li.draggable = true;
    li.className = (f.id === activeId ? "active " : "") + (f.included ? "" : "excluded ") + (inFolder ? "in-folder" : "");
    li.title = f.name;
    li.innerHTML =
      '<span class="handle" title="Drag to reorder or into a folder">' + ICON.grip + "</span>" +
      '<span class="ord">' + (files.indexOf(f) + 1) + "</span>" +
      '<input class="chk" type="checkbox" ' + (f.included ? "checked" : "") +
        ' title="Include in the combined view">' +
      '<span class="f-meta"><span class="f-name"></span><span class="f-sub"></span></span>' +
      '<span class="f-actions">' +
        '<button class="ren" title="Rename">' + ICON.pencil + "</button>" +
        '<button class="mv" title="Move to folder" aria-haspopup="menu">' + ICON.folderMove + "</button>" +
        '<button class="up" title="Move up">' + ICON.up + "</button>" +
        '<button class="down" title="Move down">' + ICON.down + "</button>" +
        '<button class="rm" title="Remove">' + ICON.x + "</button>" +
      "</span>";
    li.querySelector(".f-name").textContent = f.title;
    li.querySelector(".f-sub").textContent = f.name + " · " + wordCount(f.content);
    return li;
  }

  function move(id, delta) {
    var i = files.map(function (f) { return f.id; }).indexOf(id);
    var j = i + delta;
    if (i < 0 || j < 0 || j >= files.length) return;
    if (folderOf(files[i]) !== folderOf(files[j])) return;   // stay inside the folder
    var tmp = files[i]; files[i] = files[j]; files[j] = tmp;
    render(); save();
  }

  function remove(id) {
    var f = fileById(id);
    if (f && f.content.trim() && Editor.isOn() &&
        !confirm("Remove \"" + f.name + "\"? Edits you have not exported will be lost.")) return;
    files = files.filter(function (f) { return f.id !== id; });
    if (activeId === id) activeId = files.length ? files[0].id : null;
    render(); save();
  }

  /* ---------- main render ---------- */
  function currentDocs() {
    return mode === "combined"
      ? files.filter(function (f) { return f.included; })
      : files.filter(function (f) { return f.id === activeId; });
  }

  // file header text: "folder / name.md"
  function docLabel(f) {
    return (folderOf(f) !== null ? folderById(f.folder).name + " / " : "") + f.name;
  }

  function viewOpts() {
    return {
      titles: el.optTitles.checked, rule: el.optRule.checked,
      brk: el.optBreak.checked, combined: mode === "combined", label: docLabel
    };
  }

  // read-only HTML for a set of files (viewer + .html export)
  function docHtml(docs) {
    var o = viewOpts(), used = new Set(), groups = [], html = "";
    docs.forEach(function (f, n) {
      var headings = [];
      var r = Markdown.render(f.content, { idPrefix: "f" + f.id + "-", used: used, headings: headings });
      groups.push({ file: f, headings: headings, index: n + 1 });

      if (n > 0 && o.rule && o.combined) html += '<hr class="doc-sep">';
      html += '<section class="doc' + (o.brk ? " page-break" : "") + '" id="sec-' + f.id + '">';
      if (o.titles) {
        html += '<div class="doc-head">' +
          (o.combined ? '<span class="num">' + (n + 1) + "</span>" : "") +
          '<span class="fname">' + Markdown.escapeHtml(docLabel(f)) + "</span></div>";
      }
      html += r.html + "</section>";
    });
    return { html: html, groups: groups };
  }

  // in edit mode the outline is read back from the headings on screen
  function groupsFromDom() {
    var groups = [];
    Array.prototype.forEach.call(el.content.querySelectorAll("section.doc[data-file]"), function (sec, n) {
      var f = fileById(+sec.dataset.file);
      if (!f) return;
      var headings = [];
      Array.prototype.forEach.call(sec.querySelectorAll("h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]"), function (h) {
        var a = h.querySelector(".anchor");
        headings.push({
          level: +h.tagName.charAt(1), id: h.id,
          text: h.textContent.slice(0, h.textContent.length - (a ? a.textContent.length : 0)).trim()
        });
      });
      groups.push({ file: f, headings: headings, index: n + 1 });
    });
    return groups;
  }

  function render(keepScroll) {
    renderList();

    var has = files.length > 0;
    el.empty.style.display = has ? "none" : "flex";
    el.content.style.display = has ? "" : "none";
    el.outlineWrap.classList.toggle("collapsed", !has || !el.optOutline.checked);
    ["btnExport", "btnExportMd", "btnExportHtml", "btnPrint"].forEach(function (id) { $(id).disabled = !has; });

    if (!has) {
      el.content.innerHTML = "";
      el.outline.innerHTML = "";
      el.docName.placeholder = autoName();
      return;
    }

    if (!fileById(activeId)) activeId = files[0].id;
    el.docName.placeholder = autoName();

    var docs = currentDocs();
    var top = el.viewport.scrollTop;

    if (Editor.isOn()) {
      if (!docs.length && Editor.view() === "blocks") {
        el.content.innerHTML = '<p style="color:var(--fg-muted)">No files are included in the combined view. ' +
          "Tick a checkbox in the sidebar to edit them here.</p>";
        el.outline.innerHTML = "";
        return;
      }
      Editor.render(docs, viewOpts());
      renderOutline(groupsFromDom());
    } else {
      if (!docs.length) {
        el.content.innerHTML =
          '<p style="color:var(--fg-muted)">No files are included right now. ' +
          "Tick a checkbox in the sidebar (or hit <b>All</b>) to add them to the combined view.</p>";
        el.outline.innerHTML = "";
        return;
      }
      var out = docHtml(docs);
      el.content.innerHTML = out.html;
      renderOutline(out.groups);
    }

    if (keepScroll) el.viewport.scrollTop = top;
    else if (mode === "single") el.viewport.scrollTop = 0;
    ScrollArea.updateAll();
    updateSpy();
  }

  // called by the editor after it changes file contents
  function changed(opts) {
    files.forEach(function (f) { f.title = titleFor(f.name, f.content); });
    save();
    if (opts && opts.soft) {
      renderList();
      el.docName.placeholder = autoName();
      renderOutline(groupsFromDom());
      ScrollArea.updateAll();
      updateSpy();
    } else {
      render(true);
    }
  }

  function renderOutline(groups) {
    if (!el.optOutline.checked) { el.outline.innerHTML = ""; return; }
    var html = '<div class="o-title">Outline</div>';
    var any = false;
    groups.forEach(function (g) {
      if (mode === "combined") {
        html += '<div class="o-file">' + g.index + ". " + Markdown.escapeHtml(g.file.title) + "</div>";
      }
      g.headings.forEach(function (h) {
        any = true;
        html += '<a class="lv' + h.level + '" href="#' + h.id + '" data-id="' + h.id + '">' +
                Markdown.escapeHtml(h.text) + "</a>";
      });
    });
    if (!any && mode !== "combined") {
      html += '<div class="o-note">No headings in this file.</div>';
    }
    el.outline.innerHTML = html;
  }

  /* ---------- scroll spy ---------- */
  var spyRAF = 0;
  function updateSpy() {
    cancelAnimationFrame(spyRAF);
    spyRAF = requestAnimationFrame(function () {
      var links = el.outline.querySelectorAll("a[data-id]");
      if (!links.length) return;
      var pane = el.content.querySelector(".src-preview-wrap") || el.viewport;
      var top = pane.getBoundingClientRect().top + 80;
      var cur = null;
      Array.prototype.forEach.call(links, function (a) {
        var h = document.getElementById(a.dataset.id);
        if (h && h.getBoundingClientRect().top <= top) cur = a;
      });
      if (!cur) cur = links[0];
      Array.prototype.forEach.call(links, function (a) { a.classList.toggle("cur", a === cur); });
      var rel = cur.offsetTop - el.outline.scrollTop;
      if (rel < 0 || rel > el.outline.clientHeight - 24) {
        el.outline.scrollTop = cur.offsetTop - el.outline.clientHeight / 2;
      }
    });
  }

  /* ---------- exports ---------- */
  function combinedMarkdown() {
    var docs = files.filter(function (f) { return f.included; });
    return docs.map(function (f) {
      return (el.optTitles.checked ? "<!-- " + f.name + " -->\n\n" : "") +
             f.content.replace(/\s+$/, "");
    }).join(el.optRule.checked ? "\n\n---\n\n" : "\n\n") + "\n";
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type + ";charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    toast("Saved " + name);
  }

  function exportHtml() {
    var css = "";
    // inline every same-origin stylesheet (css/styles.css) into the export
    Array.prototype.forEach.call(document.styleSheets, function (sheet) {
      try {
        css += Array.prototype.map.call(sheet.cssRules, function (r) {
          // make relative url()s (e.g. KaTeX fonts) absolute so they still resolve
          return sheet.href ? r.cssText.replace(/url\("?([^")]+)"?\)/g, function (m, u) {
            try { return 'url("' + new URL(u, sheet.href).href + '")'; } catch (e) { return m; }
          }) : r.cssText;
        }).join("\n") + "\n";
      } catch (e) { /* unreadable sheet (e.g. opened via file:// in Chrome) */ }
    });

    // "Keep theme" off: a plain classic light page instead of the current look
    var themed = el.optThemedPdf.checked;
    var theme = themed ? document.documentElement.dataset.theme : "classic";
    var themeMode = themed ? document.documentElement.dataset.mode : "light";
    var body = docHtml(currentDocs()).html.replace(/<button class="copy-btn"[^>]*>Copy<\/button>/g, "");
    var active = fileById(activeId);
    var title = cleanFileName(el.docName.value) ||
      (mode === "combined" ? "Combined document" : (active ? active.title : "Document"));

    var doc = "<!DOCTYPE html>\n" +
      '<html lang="en" data-theme="' + theme + '" data-mode="' + themeMode + '"' +
      (themed ? ' class="print-themed"' : "") + '><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      "<title>" + Markdown.escapeHtml(title) + "</title><style>\n" + css +
      "\nbody{display:block;overflow:auto}" +
      "#content{max-width:860px;margin:0 auto;padding:40px 24px}" +
      // printing the saved page keeps the theme too
      (themed ? "@page{margin:0}" : "") +
      "</style></head><body>" +
      '<div id="content" class="md">' + body + "</div></body></html>";

    var name = exportName() + ".html";
    Media.inlineHtml(doc).then(function (d) { download(name, d, "text/html"); });
  }

  // "Keep theme": html.print-themed (themes.css) keeps the theme's
  // colours, fonts and page decoration instead of plain paper. Hooked to
  // beforeprint so Ctrl+P follows the toggle too.
  var pageStyle = null;
  window.addEventListener("beforeprint", function () {
    if (!el.optThemedPdf.checked) return;
    document.documentElement.classList.add("print-themed");
    // @page can't be scoped to a class, so add it only for this print:
    // no paper margin, the theme background runs to the edge of the sheet
    pageStyle = document.createElement("style");
    pageStyle.textContent = "@page{margin:0}";
    document.head.appendChild(pageStyle);
  });
  window.addEventListener("afterprint", function () {
    document.documentElement.classList.remove("print-themed");
    if (pageStyle) { pageStyle.remove(); pageStyle = null; }
  });

  function printDoc() {
    var previous = document.title;
    var restore = function () {
      document.title = previous;
      window.removeEventListener("afterprint", restore);
    };
    // browsers use document.title as the default "Save as PDF" filename
    document.title = exportName();
    window.addEventListener("afterprint", restore);
    setTimeout(restore, 60000);
    window.print();
  }

  /* ---------- drag & drop: reorder files and folders, move into folders ---------- */
  var dragId = null, dragFolder = null;

  function clearMarkers() {
    Array.prototype.forEach.call(el.list.querySelectorAll("li"), function (n) {
      n.classList.remove("dragging", "drop-before", "drop-after", "drop-into");
    });
    el.list.classList.remove("drop-out");
  }

  // where a drop at this pointer position would go
  function dropTarget(e) {
    var li = e.target.closest("li");
    if (dragFolder !== null) {
      var row = li && (li.classList.contains("folder-row") ? li : null);
      if (!row || +row.dataset.folder === dragFolder) return null;
      var r = row.getBoundingClientRect();
      return { kind: "folder-order", li: row, after: e.clientY >= r.top + r.height / 2 };
    }
    if (!li) return { kind: "out" };
    if (li.classList.contains("folder-row") || li.classList.contains("folder-empty")) {
      return { kind: "into", li: el.list.querySelector('.folder-row[data-folder="' + li.dataset.folder + '"]'), fid: +li.dataset.folder };
    }
    if (+li.dataset.id === dragId) return null;
    var rr = li.getBoundingClientRect();
    return { kind: "file", li: li, after: e.clientY >= rr.top + rr.height / 2 };
  }

  el.list.addEventListener("dragstart", function (e) {
    var li = e.target.closest("li");
    if (!li || li.classList.contains("renaming")) return;
    if (li.classList.contains("folder-row")) dragFolder = +li.dataset.folder;
    else if (li.dataset.id) dragId = +li.dataset.id;
    else return;
    li.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    try { e.dataTransfer.setData("text/plain", li.dataset.id || li.dataset.folder); } catch (err) {}
  });

  el.list.addEventListener("dragend", function () { dragId = dragFolder = null; clearMarkers(); });

  el.list.addEventListener("dragover", function (e) {
    if (dragId === null && dragFolder === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    Array.prototype.forEach.call(el.list.querySelectorAll("li"), function (n) {
      n.classList.remove("drop-before", "drop-after", "drop-into");
    });
    el.list.classList.remove("drop-out");
    var t = dropTarget(e);
    if (!t) return;
    if (t.kind === "into") t.li.classList.add("drop-into");
    else if (t.kind === "out") { if (folderOf(fileById(dragId)) !== null) el.list.classList.add("drop-out"); }
    else t.li.classList.add(t.after ? "drop-after" : "drop-before");
  });

  el.list.addEventListener("drop", function (e) {
    if (dragId === null && dragFolder === null) return;
    e.preventDefault();
    e.stopPropagation();
    var t = dropTarget(e);
    var fileId = dragId, fid = dragFolder;
    dragId = dragFolder = null;
    clearMarkers();
    if (!t) return;

    if (t.kind === "folder-order") {
      var d = folderById(fid);
      folders.splice(folders.indexOf(d), 1);
      var to = folders.indexOf(folderById(+t.li.dataset.folder));
      folders.splice(t.after ? to + 1 : to, 0, d);
      render(); save();
      return;
    }
    if (t.kind === "into") { if (folderOf(fileById(fileId)) !== t.fid) moveToFolder(fileId, t.fid); return; }
    if (t.kind === "out") { if (folderOf(fileById(fileId)) !== null) moveToFolder(fileId, null); return; }

    // dropped next to another file: take that file's place and its folder
    var moved = fileById(fileId), target = fileById(+t.li.dataset.id);
    files.splice(files.indexOf(moved), 1);
    var at = files.indexOf(target);
    files.splice(t.after ? at + 1 : at, 0, moved);
    moved.folder = folderOf(target);
    render(); save();
  });

  function setMode(m) {
    mode = m;
    $("modeSingle").setAttribute("aria-pressed", String(m === "single"));
    $("modeCombined").setAttribute("aria-pressed", String(m === "combined"));
    render();
    save();
  }

  function bind() {
    $("btnAdd").onclick = $("btnAdd2").onclick = function () { el.input.click(); };
    $("btnNew").onclick = $("btnNew2").onclick = newFile;
    $("btnEdit").onclick = function () {
      if (!files.length) { newFile(); return; }
      Editor.toggle();
    };
    el.input.onchange = function (e) { addFiles(e.target.files); el.input.value = ""; };

    $("modeSingle").onclick = function () { setMode("single"); };
    $("modeCombined").onclick = function () { setMode("combined"); };

    $("btnSidebar").onclick = function () { el.sidebar.classList.toggle("collapsed"); };


    $("btnSortAZ").onclick = function () {
      files.sort(function (a, b) {
        return a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" });
      });
      folders.sort(function (a, b) {
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
      });
      render(); save(); toast("Sorted A to Z");
    };

    $("btnAllOn").onclick = function () {
      if (!files.length) return;
      var allOn = files.every(function (f) { return f.included; });
      files.forEach(function (f) { f.included = !allOn; });
      render(); save();
      toast(allOn ? "All files excluded" : "All files included");
    };

    $("btnClear").onclick = function () {
      if (!files.length) return;
      if (!confirm("Remove all " + files.length + " file(s) from the viewer?")) return;
      files = []; folders = []; activeId = null; render(); save();
    };

    el.search.oninput = function (e) { filter = e.target.value; renderList(); };
    $("btnNewFolder").onclick = newFolder;

    [el.optTitles, el.optRule, el.optBreak, el.optOutline].forEach(function (c) {
      c.onchange = function () { render(); save(); };
    });
    el.optThemedPdf.onchange = save;

    el.docName.oninput = function () {
      save();
      el.docName.title = "Downloads will be named " + exportName() + ".md / .html";
    };

    $("btnExportMd").onclick = function () {
      var active = fileById(activeId);
      var name = exportName() + ".md";
      var text = mode === "combined" ? combinedMarkdown() : active ? active.content : null;
      if (text === null) return;
      // pictures / videos stored in this browser go into the file itself
      Media.inlineMarkdown(text).then(function (t) { download(name, t, "text/markdown"); });
    };
    $("btnExportHtml").onclick = exportHtml;

    $("btnPrint").onclick = printDoc;

    el.list.addEventListener("click", function (e) {
      var li = e.target.closest("li");
      if (!li || li.classList.contains("renaming") || li.classList.contains("folder-empty")) return;

      if (li.classList.contains("folder-row")) {
        var fid = +li.dataset.folder, d = folderById(fid);
        if (e.target.closest(".ren")) { renameFolder(fid); return; }
        if (e.target.closest(".rm")) { removeFolder(fid); return; }
        if (e.target.classList.contains("fchk")) {
          filesIn(fid).forEach(function (f) { f.included = e.target.checked; });
          render(); save();
          return;
        }
        if (d) { d.open = !d.open; renderList(); save(); }
        return;
      }

      var id = +li.dataset.id;
      if (e.target.closest(".mv")) { openMoveMenu(id, e.target.closest(".mv")); return; }

      if (e.target.closest(".up")) { move(id, -1); return; }
      if (e.target.closest(".down")) { move(id, 1); return; }
      if (e.target.closest(".rm")) { remove(id); return; }
      if (e.target.closest(".ren")) { rename(id); return; }
      if (e.target.classList.contains("chk")) {
        var f = fileById(id);
        if (f) f.included = e.target.checked;
        render(); save();
        return;
      }
      activeId = id;
      if (mode === "combined") {
        var sec = document.getElementById("sec-" + id);
        if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
        renderList();
        save();
      } else {
        render(); save();
      }
    });

    el.content.addEventListener("click", function (e) {
      var b = e.target.closest(".copy-btn");
      if (!b) return;
      var code = b.closest(".code-block").querySelector("code").textContent;
      if (!navigator.clipboard) { toast("Clipboard unavailable"); return; }
      navigator.clipboard.writeText(code).then(function () {
        b.textContent = "Copied";
        setTimeout(function () { b.textContent = "Copy"; }, 1400);
      }, function () { toast("Clipboard blocked by the browser"); });
    });

    // in-page anchors, scrolled inside our own container
    document.addEventListener("click", function (e) {
      var a = e.target.closest('a[href^="#"]');
      if (!a) return;
      var target = document.getElementById(decodeURIComponent(a.getAttribute("href").slice(1)));
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    el.viewport.addEventListener("scroll", updateSpy, { passive: true });

    // page-level file drop
    var depth = 0;
    window.addEventListener("dragenter", function (e) {
      if (dragId !== null || !e.dataTransfer || !e.dataTransfer.types) return;
      if (Array.prototype.indexOf.call(e.dataTransfer.types, "Files") === -1) return;
      if (document.querySelector("dialog[open]")) return;
      depth++;
      el.mask.textContent = Editor.isOn()
        ? "Drop markdown files to add them, or pictures and videos into the document"
        : "Drop markdown files to add them";
      el.mask.classList.add("on");
    });
    window.addEventListener("dragleave", function () {
      depth--;
      if (depth <= 0) { depth = 0; el.mask.classList.remove("on"); }
    });
    window.addEventListener("dragover", function (e) {
      if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, "Files") !== -1) {
        e.preventDefault();
      }
    });
    window.addEventListener("drop", function (e) {
      depth = 0;
      el.mask.classList.remove("on");
      if (e.defaultPrevented) return;      // already used (picture dropped into the editor)
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault();
      addFiles(e.dataTransfer.files);
    });

    // keyboard shortcuts
    document.addEventListener("keydown", function (e) {
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      var key = e.key.toLowerCase();

      var mod = e.ctrlKey || e.metaKey;

      if (mod && !e.altKey && (key === "=" || key === "+" || e.code === "NumpadAdd")) { e.preventDefault(); stepZoom(1); }
      else if (mod && !e.altKey && (key === "-" || key === "_" || e.code === "NumpadSubtract")) { e.preventDefault(); stepZoom(-1); }
      else if (mod && !e.altKey && (key === "0" || e.code === "Numpad0")) { e.preventDefault(); stepZoom(0); }
      else if (mod && key === "o") { e.preventDefault(); el.input.click(); }
      else if (mod && key === "b") { e.preventDefault(); el.sidebar.classList.toggle("collapsed"); }
      else if (mod && key === "s") {
        e.preventDefault();
        if (Editor.isEditingText()) Editor.commit();
        save();
        toast("Saved in this browser · use Export to download a file");
      }
      else if (mod && !typing && Editor.isOn() && (key === "z" || key === "y")) {
        e.preventDefault();
        if (key === "y" || e.shiftKey) Editor.redo(); else Editor.undo();
      }
      else if (mod || e.altKey) { return; }
      else if (!typing && key === "e") { if (files.length) Editor.toggle(); else newFile(); }
      else if (!typing && key === "n") { newFile(); }
      else if (!typing && key === "c" && files.length) { setMode(mode === "combined" ? "single" : "combined"); }
      else if (!typing && (key === "j" || key === "k") && mode === "single" && files.length) {
        var i = files.map(function (f) { return f.id; }).indexOf(activeId);
        var n = Math.min(files.length - 1, Math.max(0, i + (key === "j" ? 1 : -1)));
        activeId = files[n].id;
        render(); save();
      } else if (!typing && e.key === "/") { e.preventDefault(); el.search.focus(); }
    });
  }

  function init() {
    ScrollArea.init();
    Editor.init({
      container: el.content,
      fileById: fileById,
      activeFile: function () { return fileById(activeId) || files[0] || null; },
      render: render,
      changed: changed,
      save: save,
      toast: toast,
      updateSpy: updateSpy
    });
    load();
    bind();
    initZoom();
    // forget stored pictures / videos that no document uses any more
    Media.gc(files.map(function (f) { return f.content; }).join("\n"));
    setMode(mode);

    // installed app: .md files opened from the OS ("Open with") arrive here
    if ("launchQueue" in window) {
      window.launchQueue.setConsumer(function (params) {
        if (!params.files || !params.files.length) return;
        Promise.all(params.files.map(function (h) { return h.getFile(); }))
          .then(addFiles, function () { toast("Couldn't open that file"); });
      });
    }
  }

  return { init: init, save: save };
})();

App.init();
