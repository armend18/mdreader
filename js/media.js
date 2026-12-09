"use strict";

/* =====================================================================
   Media: pictures and videos in documents.

   - Files picked from the computer are stored in this browser
     (IndexedDB) and referenced from the markdown as  media:i-xxxx
     (image) or  media:v-xxxx  (video), so the text stays short.
     Exports swap those references for the actual data.
   - Media.pick(kind, done) opens the "Insert image / video" dialog and
     calls done(markdown) with the text to insert.
   - Any element rendered with data-media="..." gets its src filled in
     automatically (MutationObserver), wherever it is rendered.
   ===================================================================== */
var Media = (function () {

  var DB_NAME = "md-multi-viewer-media", STORE = "files";
  var dbPromise = null;
  var urls = {};             // id -> object URL (kept for the session)

  /* ---------- storage ---------- */
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise(function (resolve, reject) {
        if (!window.indexedDB) { reject(new Error("IndexedDB unavailable")); return; }
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    }
    return dbPromise;
  }

  // run fn(store) in a transaction; resolves with the request's result
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var t = d.transaction(STORE, mode);
        var req = fn(t.objectStore(STORE));
        t.oncomplete = function () { resolve(req && "result" in req ? req.result : undefined); };
        t.onerror = t.onabort = function () { reject(t.error || new Error("Storage failed")); };
      });
    });
  }

  function kindOf(file) {
    var t = (file && file.type) || "";
    if (t.indexOf("video/") === 0) return "video";
    if (t.indexOf("image/") === 0) return "image";
    if (/\.(mp4|webm|ogv|mov|m4v)$/i.test(file && file.name || "")) return "video";
    if (/\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(file && file.name || "")) return "image";
    return null;
  }

  function newId(kind) {
    return (kind === "video" ? "v-" : "i-") + Date.now().toString(36) +
      Math.random().toString(36).slice(2, 7);
  }

  // store a File / Blob, resolves with its id
  function put(file) {
    var kind = kindOf(file);
    if (!kind) return Promise.reject(new Error("Not an image or video"));
    var id = newId(kind);
    var rec = { blob: file, type: file.type || "", name: file.name || "", created: Date.now() };
    return tx("readwrite", function (s) { return s.put(rec, id); }).then(function () {
      urls[id] = URL.createObjectURL(file);
      return id;
    });
  }

  function get(id) { return tx("readonly", function (s) { return s.get(id); }); }

  function url(id) {
    if (urls[id]) return Promise.resolve(urls[id]);
    return get(id).then(function (rec) {
      if (!rec || !rec.blob) throw new Error("missing");
      urls[id] = URL.createObjectURL(rec.blob);
      return urls[id];
    });
  }

  function dataUrl(id) {
    return get(id).then(function (rec) {
      if (!rec || !rec.blob) return null;
      return new Promise(function (resolve) {
        var r = new FileReader();
        r.onload = function () { resolve(r.result); };
        r.onerror = function () { resolve(null); };
        r.readAsDataURL(rec.blob);
      });
    }).catch(function () { return null; });
  }

  // replace every match of re (group 1 = id) using make(id, dataUrl)
  function inlineAll(text, re, make) {
    var ids = {};
    text.replace(re, function (m, id) { ids[id] = 1; return m; });
    var list = Object.keys(ids);
    if (!list.length) return Promise.resolve(text);
    return Promise.all(list.map(dataUrl)).then(function (datas) {
      var map = {};
      list.forEach(function (id, n) { map[id] = datas[n]; });
      return text.replace(re, function (m, id) { return map[id] ? make(id, map[id]) : m; });
    });
  }

  // for .md export: (media:i-xxx) -> (data:image/...)
  function inlineMarkdown(text) {
    return inlineAll(text, /\(media:([iv]-[\w-]+)\)/g, function (id, d) { return "(" + d + ")"; });
  }

  // for .html export: data-media="i-xxx" -> src="data:..."
  function inlineHtml(html) {
    return inlineAll(html, /data-media="([iv]-[\w-]+)"/g, function (id, d) { return 'src="' + d + '"'; });
  }

  // drop stored files no document refers to any more (older than an hour,
  // so a file inserted in another open tab is never removed under it)
  function gc(allText) {
    var used = {};
    String(allText).replace(/media:([iv]-[\w-]+)/g, function (m, id) { used[id] = 1; return m; });
    var cutoff = Date.now() - 3600 * 1000;
    return db().then(function (d) {
      var t = d.transaction(STORE, "readwrite");
      var req = t.objectStore(STORE).openCursor();
      req.onsuccess = function () {
        var c = req.result;
        if (!c) return;
        if (!used[c.key] && (!c.value || (c.value.created || 0) < cutoff)) c.delete();
        c.continue();
      };
    }).catch(function () {});
  }

  /* ---------- fill in src for rendered media ---------- */
  function hydrate(root) {
    if (!root || !root.querySelectorAll) return;
    var els = [];
    if (root.matches && root.matches("[data-media]")) els.push(root);
    Array.prototype.push.apply(els, root.querySelectorAll("[data-media]"));
    els.forEach(function (el) {
      if (el.dataset.hydrated) return;
      el.dataset.hydrated = "1";
      url(el.dataset.media).then(function (u) { el.src = u; }, function () {
        el.classList.add("media-missing");
        el.setAttribute("title", "This file is not stored in this browser");
      });
    });
  }

  if (window.MutationObserver) {
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) hydrate(n); });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }
  hydrate(document.body);

  /* ---------- markdown helpers ---------- */
  function cleanAlt(s) { return String(s || "").replace(/[\[\]\n\r]+/g, " ").trim(); }
  function cleanUrl(s) { return String(s || "").trim().replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29"); }

  function markdownFor(alt, src) { return "![" + cleanAlt(alt) + "](" + src + ")"; }

  // store files and resolve with one markdown line per file (skips non-media)
  function filesToMarkdown(fileList) {
    var arr = Array.prototype.filter.call(fileList || [], function (f) { return !!kindOf(f); });
    return Promise.all(arr.map(function (f) {
      return put(f).then(function (id) {
        return markdownFor(f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "), "media:" + id);
      }, function () { return null; });
    })).then(function (list) { return list.filter(Boolean); });
  }

  /* ---------- the insert dialog ---------- */
  var dlg = null, state = null;   // { kind, file, previewUrl, done }

  var ICON_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5-5 5 5"/><path d="M12 5v13"/></svg>';

  function build() {
    dlg = document.createElement("dialog");
    dlg.className = "dlg media-dlg";
    dlg.setAttribute("aria-labelledby", "mediaTitle");
    dlg.innerHTML =
      '<div class="dlg-head"><h2 id="mediaTitle">Insert image</h2>' +
        '<button class="btn icon" type="button" data-close aria-label="Close">&times;</button></div>' +
      '<div class="media-body">' +
        '<div class="segmented small media-kind" role="group" aria-label="Type">' +
          '<button type="button" data-kind="image" aria-pressed="true">Image</button>' +
          '<button type="button" data-kind="video" aria-pressed="false">Video</button>' +
        "</div>" +
        '<label class="media-drop" tabindex="0">' +
          '<input type="file" class="media-file" hidden>' + ICON_UP +
          '<b class="media-drop-title">Drop an image here</b>' +
          '<span class="media-drop-sub">or click to choose one from your computer &middot; you can also paste with Ctrl+V</span>' +
        "</label>" +
        '<div class="media-or"><span>or use a link</span></div>' +
        '<input type="url" class="media-url" placeholder="https://example.com/picture.png" autocomplete="off" spellcheck="false">' +
        '<p class="media-hint"></p>' +
        '<label class="media-field"><span>Description <small>(optional, shown if it cannot load and read aloud by screen readers)</small></span>' +
          '<input type="text" class="media-alt" placeholder="e.g. Team photo at the lake" autocomplete="off"></label>' +
        '<div class="media-field"><span>Size <small>(you can also drag its corner later in the document)</small></span>' +
          '<div class="segmented small media-size" role="group" aria-label="Size">' +
            '<button type="button" data-size="" aria-pressed="true">Full width</button>' +
            '<button type="button" data-size="75%" aria-pressed="false">Large</button>' +
            '<button type="button" data-size="50%" aria-pressed="false">Medium</button>' +
            '<button type="button" data-size="25%" aria-pressed="false">Small</button>' +
          "</div></div>" +
        '<div class="media-field"><span>Position</span>' +
          '<div class="segmented small media-align" role="group" aria-label="Position">' +
            '<button type="button" data-align="left" aria-pressed="true">Left</button>' +
            '<button type="button" data-align="center" aria-pressed="false">Center</button>' +
            '<button type="button" data-align="right" aria-pressed="false">Right</button>' +
          "</div></div>" +
        '<div class="media-preview" hidden></div>' +
      "</div>" +
      '<div class="media-foot">' +
        '<button type="button" class="btn" data-close>Cancel</button>' +
        '<button type="button" class="btn primary media-ok" disabled>Insert</button>' +
      "</div>";
    document.body.appendChild(dlg);

    var q = function (s) { return dlg.querySelector(s); };
    var fileIn = q(".media-file"), urlIn = q(".media-url"), drop = q(".media-drop");

    dlg.addEventListener("click", function (e) {
      if (e.target === dlg || e.target.closest("[data-close]")) close();
      var k = e.target.closest("button[data-kind]");
      if (k) { setKind(k.dataset.kind); }
      var z = e.target.closest("button[data-size]");
      if (z) setSize(z.dataset.size);
      var a = e.target.closest("button[data-align]");
      if (a) setAlign(a.dataset.align);
    });
    dlg.addEventListener("close", cleanup);
    drop.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileIn.click(); }
    });
    fileIn.addEventListener("change", function () {
      if (fileIn.files && fileIn.files[0]) useFile(fileIn.files[0]);
      fileIn.value = "";
    });
    ["dragenter", "dragover"].forEach(function (t) {
      drop.addEventListener(t, function (e) { e.preventDefault(); e.stopPropagation(); drop.classList.add("over"); });
    });
    drop.addEventListener("dragleave", function () { drop.classList.remove("over"); });
    drop.addEventListener("drop", function (e) {
      e.preventDefault();
      drop.classList.remove("over");
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) useFile(f);
    });
    // dropping anywhere on the dialog should not reach the page underneath
    dlg.addEventListener("dragover", function (e) { e.preventDefault(); e.stopPropagation(); });
    dlg.addEventListener("drop", function (e) {
      if (e.defaultPrevented) return;      // handled by the drop zone
      e.preventDefault();
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) useFile(f);
    });
    dlg.addEventListener("paste", function (e) {
      var files = e.clipboardData && e.clipboardData.files;
      if (files && files.length && kindOf(files[0])) { e.preventDefault(); useFile(files[0]); }
    });
    urlIn.addEventListener("input", function () {
      if (urlIn.value.trim()) clearFile();
      preview();
    });
    dlg.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && e.target.tagName === "INPUT" && !q(".media-ok").disabled) {
        e.preventDefault(); insert();
      }
      e.stopPropagation();   // keep app shortcuts (E, N, C ...) out of the dialog
    });
    q(".media-ok").addEventListener("click", insert);
  }

  var TEXT = {
    image: { title: "Insert image", drop: "Drop an image here", accept: "image/*",
             url: "https://example.com/picture.png",
             hint: "Paste the address of a picture on the web." },
    video: { title: "Insert video", drop: "Drop a video here", accept: "video/*",
             url: "https://www.youtube.com/watch?v=...",
             hint: "YouTube and Vimeo links play right in the page, as do links to .mp4 / .webm files." }
  };

  function setKind(kind) {
    state.kind = kind === "video" ? "video" : "image";
    var t = TEXT[state.kind];
    dlg.querySelector("#mediaTitle").textContent = t.title;
    dlg.querySelector(".media-drop-title").textContent = t.drop;
    dlg.querySelector(".media-file").accept = t.accept;
    dlg.querySelector(".media-url").placeholder = t.url;
    dlg.querySelector(".media-hint").textContent = t.hint;
    Array.prototype.forEach.call(dlg.querySelectorAll("button[data-kind]"), function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.kind === state.kind));
    });
  }

  function setSize(size) {
    if (!state) return;
    state.size = size || "";
    Array.prototype.forEach.call(dlg.querySelectorAll("button[data-size]"), function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.size === state.size));
    });
    var el = dlg.querySelector(".media-preview").firstElementChild;
    if (el) el.style.width = state.size || "";
  }

  function setAlign(align) {
    if (!state) return;
    state.align = align === "center" || align === "right" ? align : "left";
    Array.prototype.forEach.call(dlg.querySelectorAll("button[data-align]"), function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.align === state.align));
    });
    dlg.querySelector(".media-preview").dataset.align = state.align;
  }

  function useFile(f) {
    var k = kindOf(f);
    if (!k) { flashHint("That file is not an image or a video."); return; }
    clearFile();
    state.file = f;
    state.previewUrl = URL.createObjectURL(f);
    if (k !== state.kind) setKind(k);
    dlg.querySelector(".media-url").value = "";
    var alt = dlg.querySelector(".media-alt");
    if (!alt.value) alt.value = f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
    var d = dlg.querySelector(".media-drop");
    d.classList.add("has-file");
    d.querySelector(".media-drop-sub").textContent = f.name + " · " + sizeText(f.size) + " · click to pick another";
    preview();
  }

  function clearFile() {
    if (!state) return;
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.file = null; state.previewUrl = null;
    var d = dlg.querySelector(".media-drop");
    d.classList.remove("has-file");
    d.querySelector(".media-drop-sub").innerHTML =
      "or click to choose one from your computer &middot; you can also paste with Ctrl+V";
  }

  function sizeText(n) {
    return n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
  }

  function flashHint(msg) {
    var h = dlg.querySelector(".media-hint");
    h.textContent = msg;
    h.classList.add("warn");
    setTimeout(function () { h.classList.remove("warn"); if (state) setKind(state.kind); }, 2200);
  }

  function preview() {
    var box = dlg.querySelector(".media-preview"), ok = dlg.querySelector(".media-ok");
    var link = dlg.querySelector(".media-url").value.trim();
    box.innerHTML = "";
    if (state.file) {
      var el = document.createElement(kindOf(state.file) === "video" ? "video" : "img");
      el.src = state.previewUrl;
      if (el.tagName === "VIDEO") { el.controls = true; el.preload = "metadata"; }
      box.appendChild(el);
    } else if (link) {
      box.innerHTML = Markdown.render(markdownFor("", cleanUrl(link))).html;
    }
    box.hidden = !box.firstChild;
    if (box.firstElementChild) box.firstElementChild.style.width = state.size || "";
    ok.disabled = !state.file && !link;
  }

  function insert() {
    if (!state) return;
    var alt = cleanAlt(dlg.querySelector(".media-alt").value).replace(/\|/g, "/") + (state.size ? "|" + state.size : "") +
      (state.align !== "left" ? "|" + state.align : "");
    var link = dlg.querySelector(".media-url").value.trim();
    var done = state.done;
    if (state.file) {
      var f = state.file;
      dlg.querySelector(".media-ok").disabled = true;
      put(f).then(function (id) {
        close();
        done(markdownFor(alt, "media:" + id));
      }, function () {
        dlg.querySelector(".media-ok").disabled = false;
        flashHint("Could not store the file in this browser (storage full or blocked).");
      });
    } else if (link) {
      close();
      done(markdownFor(alt, cleanUrl(link)));
    }
  }

  function close() { if (dlg.open && dlg.close) dlg.close(); else { dlg.removeAttribute("open"); cleanup(); } }

  function cleanup() {
    if (!state) return;
    clearFile();
    state = null;
    var box = dlg.querySelector(".media-preview");
    box.innerHTML = ""; box.hidden = true;
  }

  // kind: "image" | "video"; done(markdown) runs only when something is inserted
  function pick(kind, done) {
    if (!dlg) build();
    if (dlg.open) close();
    state = { kind: "image", file: null, previewUrl: null, done: done, size: "", align: "left" };
    dlg.querySelector(".media-url").value = "";
    dlg.querySelector(".media-alt").value = "";
    setKind(kind);
    setSize("");
    setAlign("left");
    preview();
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
    dlg.querySelector(".media-drop").focus();
  }

  return {
    pick: pick, put: put, kindOf: kindOf, filesToMarkdown: filesToMarkdown,
    inlineMarkdown: inlineMarkdown, inlineHtml: inlineHtml, gc: gc, hydrate: hydrate
  };
})();
