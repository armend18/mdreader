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
    optBreak: $("optBreak"), optOutline: $("optOutline")
  };

  var files = [];          // { id, name, title, content, included }
  var mode = "single";     // "single" | "combined"
  var activeId = null;
  var filter = "";
  var uid = 1;

  /* ---------- persistence ---------- */
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        files: files, mode: mode, activeId: activeId,
        docName: el.docName.value,
        editor: Editor.state(),
        theme: document.documentElement.dataset.theme,
        themeMode: document.documentElement.dataset.modePref,
        opts: {
          titles: el.optTitles.checked, rule: el.optRule.checked,
          brk: el.optBreak.checked, outline: el.optOutline.checked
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
    files.forEach(function (f) {
      f.id = f.id || uid++;
      uid = Math.max(uid, f.id + 1);
    });
    mode = s.mode === "combined" ? "combined" : "single";
    activeId = s.activeId;
    el.docName.value = s.docName || "";
    Editor.restore(s.editor);
    if (s.opts) {
      el.optTitles.checked = s.opts.titles !== false;
      el.optRule.checked = s.opts.rule !== false;
      el.optBreak.checked = !!s.opts.brk;
      el.optOutline.checked = s.opts.outline !== false;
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
    if (!arr.length) { toast("No markdown files in that drop"); return; }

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

  function rename(id) {
    var f = fileById(id);
    if (!f) return;
    var name = prompt("File name", f.name);
    if (name === null) return;
    name = cleanFileName(name);
    if (!name) return;
    if (!/\.(md|markdown|mdown|mkd|mdx|txt)$/i.test(name)) name += ".md";
    f.name = name;
    f.title = titleFor(f.name, f.content);
    render(true); save();
  }

  /* ---------- sidebar ---------- */
  var ICON = {
    grip: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15l-6-6-6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>'
  };

  function renderList() {
    el.count.textContent = files.length;
    el.list.innerHTML = "";
    var q = filter.toLowerCase();

    files.forEach(function (f, idx) {
      if (q && (f.name + " " + f.title).toLowerCase().indexOf(q) === -1) return;

      var li = document.createElement("li");
      li.dataset.id = f.id;
      li.draggable = true;
      li.className = (f.id === activeId ? "active " : "") + (f.included ? "" : "excluded");
      li.title = f.name;
      li.innerHTML =
        '<span class="handle" title="Drag to reorder">' + ICON.grip + "</span>" +
        '<span class="ord">' + (idx + 1) + "</span>" +
        '<input class="chk" type="checkbox" ' + (f.included ? "checked" : "") +
          ' title="Include in the combined view">' +
        '<span class="f-meta"><span class="f-name"></span><span class="f-sub"></span></span>' +
        '<span class="f-actions">' +
          '<button class="ren" title="Rename">' + ICON.pencil + "</button>" +
          '<button class="up" title="Move up">' + ICON.up + "</button>" +
          '<button class="down" title="Move down">' + ICON.down + "</button>" +
          '<button class="rm" title="Remove">' + ICON.x + "</button>" +
        "</span>";
      li.querySelector(".f-name").textContent = f.title;
      li.querySelector(".f-sub").textContent = f.name + " · " + wordCount(f.content);
      el.list.appendChild(li);
    });

    ScrollArea.updateAll();
  }

  function move(id, delta) {
    var i = files.map(function (f) { return f.id; }).indexOf(id);
    var j = i + delta;
    if (i < 0 || j < 0 || j >= files.length) return;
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

  function viewOpts() {
    return {
      titles: el.optTitles.checked, rule: el.optRule.checked,
      brk: el.optBreak.checked, combined: mode === "combined"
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
          '<span class="fname">' + Markdown.escapeHtml(f.name) + "</span></div>";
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
          return r.cssText;
        }).join("\n") + "\n";
      } catch (e) { /* unreadable sheet (e.g. opened via file:// in Chrome) */ }
    });

    var theme = document.documentElement.dataset.theme;
    var themeMode = document.documentElement.dataset.mode;
    var body = docHtml(currentDocs()).html.replace(/<button class="copy-btn"[^>]*>Copy<\/button>/g, "");
    var active = fileById(activeId);
    var title = cleanFileName(el.docName.value) ||
      (mode === "combined" ? "Combined document" : (active ? active.title : "Document"));

    var doc = "<!DOCTYPE html>\n" +
      '<html lang="en" data-theme="' + theme + '" data-mode="' + themeMode + '"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      "<title>" + Markdown.escapeHtml(title) + "</title><style>\n" + css +
      "\nbody{display:block;overflow:auto}" +
      "#content{max-width:860px;margin:0 auto;padding:40px 24px}" +
      "</style></head><body>" +
      '<div id="content" class="md">' + body + "</div></body></html>";

    download(exportName() + ".html", doc, "text/html");
  }

  /* ---------- drag & drop reordering ---------- */
  var dragId = null;

  function clearMarkers() {
    Array.prototype.forEach.call(el.list.querySelectorAll("li"), function (n) {
      n.classList.remove("dragging", "drop-before", "drop-after");
    });
  }

  el.list.addEventListener("dragstart", function (e) {
    var li = e.target.closest("li");
    if (!li) return;
    dragId = +li.dataset.id;
    li.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    try { e.dataTransfer.setData("text/plain", String(dragId)); } catch (err) {}
  });

  el.list.addEventListener("dragend", function () { dragId = null; clearMarkers(); });

  el.list.addEventListener("dragover", function (e) {
    if (dragId === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    var li = e.target.closest("li");
    Array.prototype.forEach.call(el.list.querySelectorAll("li"), function (n) {
      n.classList.remove("drop-before", "drop-after");
    });
    if (!li || +li.dataset.id === dragId) return;
    var r = li.getBoundingClientRect();
    li.classList.add(e.clientY < r.top + r.height / 2 ? "drop-before" : "drop-after");
  });

  el.list.addEventListener("drop", function (e) {
    if (dragId === null) return;
    e.preventDefault();
    e.stopPropagation();
    var li = e.target.closest("li");
    var ids = files.map(function (f) { return f.id; });
    var from = ids.indexOf(dragId);
    if (from < 0) { dragId = null; return; }
    var moved = files.splice(from, 1)[0];

    if (!li || +li.dataset.id === dragId) {
      files.push(moved);
    } else {
      var r = li.getBoundingClientRect();
      var after = e.clientY >= r.top + r.height / 2;
      var to = files.map(function (f) { return f.id; }).indexOf(+li.dataset.id);
      files.splice(after ? to + 1 : to, 0, moved);
    }
    dragId = null;
    render();
    save();
  });

  /* ---------- events ---------- */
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
      files = []; activeId = null; render(); save();
    };

    el.search.oninput = function (e) { filter = e.target.value; renderList(); };

    [el.optTitles, el.optRule, el.optBreak, el.optOutline].forEach(function (c) {
      c.onchange = function () { render(); save(); };
    });

    el.docName.oninput = function () {
      save();
      el.docName.title = "Downloads will be named " + exportName() + ".md / .html";
    };

    $("btnExportMd").onclick = function () {
      var active = fileById(activeId);
      var name = exportName() + ".md";
      if (mode === "combined") download(name, combinedMarkdown(), "text/markdown");
      else if (active) download(name, active.content, "text/markdown");
    };
    $("btnExportHtml").onclick = exportHtml;

    // browsers use document.title as the default "Save as PDF" filename
    $("btnPrint").onclick = function () {
      var previous = document.title;
      var restore = function () {
        document.title = previous;
        window.removeEventListener("afterprint", restore);
      };
      document.title = exportName();
      window.addEventListener("afterprint", restore);
      setTimeout(restore, 60000);
      window.print();
    };

    el.list.addEventListener("click", function (e) {
      var li = e.target.closest("li");
      if (!li) return;
      var id = +li.dataset.id;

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
      depth++;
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
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault();
      addFiles(e.dataTransfer.files);
    });

    // keyboard shortcuts
    document.addEventListener("keydown", function (e) {
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      var key = e.key.toLowerCase();

      var mod = e.ctrlKey || e.metaKey;

      if (mod && key === "o") { e.preventDefault(); el.input.click(); }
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
    setMode(mode);
  }

  return { init: init, save: save };
})();

App.init();
