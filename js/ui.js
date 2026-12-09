"use strict";

/* =====================================================================
   UI helpers: dropdown menus, theme picker, shortcuts dialog.
   Loaded after app.js; App.save() persists the chosen theme.
   ===================================================================== */
(function () {

  // swatch colours: [page, text, accent] for light and dark
  var STYLES = [
    { id: "classic", name: "Classic",    hint: "Clean and simple",
      light: ["#ffffff", "#1f2328", "#3b6ef0"], dark: ["#0d1117", "#e6edf3", "#5b8cff"] },
    { id: "comic",   name: "Comic book", hint: "Bold ink and halftones",
      light: ["#ffe066", "#111111", "#e4202a"], dark: ["#1d1b2c", "#f6efdc", "#ff4d57"] },
    { id: "notepad", name: "Notepad",    hint: "Lined paper and ink",
      light: ["#fdf8d8", "#23305a", "#2f5fb3"], dark: ["#1f2431", "#dfe6f5", "#8fb4ff"] },
    { id: "cat",     name: "Cat",        hint: "Soft, round and pawsome",
      light: ["#fff6f0", "#4a3b3b", "#ea6a93"], dark: ["#251e26", "#f5e6ea", "#ff8fb1"] }
  ];
  var MODES = [
    { id: "light", label: "Light" },
    { id: "dark",  label: "Dark" },
    { id: "auto",  label: "Auto", title: "Follow the device setting" }
  ];

  var root = document.documentElement;
  function $(id) { return document.getElementById(id); }

  /* ---------- dropdowns ---------- */
  function closeAll(except) {
    Array.prototype.forEach.call(document.querySelectorAll(".dd"), function (dd) {
      if (dd === except) return;
      dd.querySelector(".dd-menu").hidden = true;
      dd.querySelector("[aria-haspopup]").setAttribute("aria-expanded", "false");
    });
  }

  function openDd(dd, focusFirst) {
    closeAll(dd);
    var menu = dd.querySelector(".dd-menu");
    menu.hidden = false;
    dd.querySelector("[aria-haspopup]").setAttribute("aria-expanded", "true");
    // keep the menu on screen
    menu.classList.remove("dd-left");
    if (menu.getBoundingClientRect().left < 8) menu.classList.add("dd-left");
    if (focusFirst) {
      var cur = menu.querySelector('[aria-checked="true"]') || menu.querySelector("button:not([disabled])");
      if (cur) cur.focus();
    }
  }

  Array.prototype.forEach.call(document.querySelectorAll(".dd"), function (dd) {
    var btn = dd.querySelector("[aria-haspopup]");
    var menu = dd.querySelector(".dd-menu");

    btn.addEventListener("click", function () {
      if (menu.hidden) openDd(dd, false); else closeAll();
    });
    btn.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { e.preventDefault(); openDd(dd, true); }
    });
    menu.addEventListener("click", function (e) {
      // brightness buttons keep the menu open so a style can be picked next
      var b = e.target.closest("button");
      if (b && !b.hasAttribute("data-mode")) { closeAll(); btn.focus(); }
    });
    menu.addEventListener("keydown", function (e) {
      var items = Array.prototype.slice.call(menu.querySelectorAll("button:not([disabled]), input:not([disabled])"));
      var i = items.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); closeAll(); btn.focus(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === "Tab") { closeAll(); }
    });
  });

  document.addEventListener("pointerdown", function (e) {
    if (!e.target.closest(".dd")) closeAll();
  });

  /* ---------- themes: style + light / dark / auto ---------- */
  var menu = $("themeMenu");
  var darkMq = matchMedia("(prefers-color-scheme: dark)");
  var ICON_SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var ICON_MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  var ICON_AUTO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>';

  menu.innerHTML =
    '<div class="menu-label">Brightness</div>' +
    '<div class="mode-row" role="group" aria-label="Brightness">' +
      MODES.map(function (m) {
        var ico = m.id === "light" ? ICON_SUN : m.id === "dark" ? ICON_MOON : ICON_AUTO;
        return '<button role="menuitemradio" aria-checked="false" data-mode="' + m.id + '"' +
          (m.title ? ' title="' + m.title + '"' : "") + ">" + ico + m.label + "</button>";
      }).join("") +
    "</div>" +
    '<div class="menu-label">Style</div>' +
    STYLES.map(function (t) {
      return '<button role="menuitemradio" aria-checked="false" data-theme="' + t.id + '">' +
        '<span class="swatch"><i></i>Aa</span>' +
        "<span><b>" + t.name + "</b><small>" + t.hint + "</small></span></button>";
    }).join("");

  function styleById(id) { return STYLES.filter(function (x) { return x.id === id; })[0] || STYLES[0]; }
  function resolve(pref) { return pref === "auto" ? (darkMq.matches ? "dark" : "light") : pref; }

  function applyTheme(styleId, pref, persist) {
    var t = styleById(styleId);
    if (["light", "dark", "auto"].indexOf(pref) === -1) pref = "auto";
    var mode = resolve(pref);
    root.dataset.theme = t.id;
    root.dataset.modePref = pref;
    root.dataset.mode = mode;

    $("themeName").textContent = t.name;
    $("btnTheme").title = "Theme: " + t.name + ", " + (pref === "auto" ? "auto (" + mode + ")" : mode) + " (T / D)";

    Array.prototype.forEach.call(menu.querySelectorAll("button[data-theme]"), function (b) {
      var c = styleById(b.dataset.theme)[mode];
      var sw = b.querySelector(".swatch");
      sw.style.background = c[0];
      sw.style.color = c[1];
      sw.style.borderColor = c[2];
      sw.querySelector("i").style.background = c[2];
      b.setAttribute("aria-checked", String(b.dataset.theme === t.id));
    });
    Array.prototype.forEach.call(menu.querySelectorAll("button[data-mode]"), function (b) {
      b.setAttribute("aria-checked", String(b.dataset.mode === pref));
    });
    if (persist && window.App && App.save) App.save();
  }

  menu.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-theme]");
    if (b) { applyTheme(b.dataset.theme, root.dataset.modePref, true); return; }
    var m = e.target.closest("button[data-mode]");
    if (m) applyTheme(root.dataset.theme, m.dataset.mode, true);
  });

  function nextTheme() {
    var ids = STYLES.map(function (t) { return t.id; });
    applyTheme(ids[(ids.indexOf(root.dataset.theme) + 1) % ids.length], root.dataset.modePref, true);
  }
  function toggleMode() {
    applyTheme(root.dataset.theme, root.dataset.mode === "dark" ? "light" : "dark", true);
  }

  // "auto" follows the device when it switches between light and dark
  function onSystemChange() {
    if (root.dataset.modePref === "auto") applyTheme(root.dataset.theme, "auto", false);
  }
  if (darkMq.addEventListener) darkMq.addEventListener("change", onSystemChange);
  else if (darkMq.addListener) darkMq.addListener(onSystemChange);

  applyTheme(root.dataset.theme, root.dataset.modePref || "auto", false);

  /* ---------- dialogs: settings + shortcuts ---------- */
  function closeDlg(dlg) { if (dlg.close) dlg.close(); else dlg.removeAttribute("open"); }
  function openDlg(dlg) {
    Array.prototype.forEach.call(document.querySelectorAll("dialog.dlg[open]"), function (d) {
      if (d !== dlg) closeDlg(d);
    });
    closeAll();
    if (dlg.open) return;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
  }

  Array.prototype.forEach.call(document.querySelectorAll("dialog.dlg"), function (dlg) {
    // close on the x button or a click on the dimmed backdrop
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg || e.target.closest("[data-close]")) closeDlg(dlg);
    });
  });

  var helpDlg = $("helpDlg"), settingsDlg = $("settingsDlg");
  $("btnHelp").onclick = function () { openDlg(helpDlg); };
  $("btnSettings").onclick = function () { openDlg(settingsDlg); };
  function anyOpen() { return !!document.querySelector("dialog.dlg[open]"); }

  document.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (e.key === "?") { e.preventDefault(); openDlg(helpDlg); }
    else if (e.key === ",") { e.preventDefault(); openDlg(settingsDlg); }
    else if (e.key.toLowerCase() === "t" && !anyOpen()) { nextTheme(); }
    else if (e.key.toLowerCase() === "d" && !anyOpen()) { toggleMode(); }
  });

  /* =====================================================================
     Phone layout: secondary header controls move into a "more" sheet,
     the file list and the outline become slide-in drawers.
     The same elements are moved (not copied), so their handlers keep working.
     ===================================================================== */
  var mq = matchMedia("(max-width: 720px)");
  var sheet = $("moreSheet"), btnMore = $("btnMore"), btnOutline = $("btnOutline");
  var sidebar = $("sidebar"), outlineWrap = $("outlineWrap"), scrim = $("scrim");
  var body = document.body;

  var movable = ["btnAdd", "btnNew", "nameField", "ddExport", "zoomCtl", "ddTheme", "btnSettings", "btnHelp"].map($);
  var slots = movable.map(function (node) {
    var slot = document.createElement("span");
    slot.hidden = true;
    node.parentNode.insertBefore(slot, node);
    return slot;
  });

  function setSheet(open) {
    sheet.hidden = !open;
    btnMore.setAttribute("aria-expanded", String(open));
    if (!open) closeAll();
  }

  function setOutline(open) {
    body.classList.toggle("outline-open", open);
    btnOutline.setAttribute("aria-expanded", String(open));
    syncScrim();
  }

  function closeDrawers() {
    sidebar.classList.add("collapsed");
    setOutline(false);
  }

  function syncScrim() {
    var drawer = mq.matches && (!sidebar.classList.contains("collapsed") || body.classList.contains("outline-open"));
    scrim.hidden = !drawer;
    body.classList.toggle("drawer-open", drawer);
    btnOutline.hidden = outlineWrap.classList.contains("collapsed");
  }

  function layout() {
    if (mq.matches) {
      movable.forEach(function (node) { sheet.appendChild(node); });
      sidebar.classList.add("collapsed");       // start with the page, not the file list
    } else {
      movable.forEach(function (node, i) { slots[i].parentNode.insertBefore(node, slots[i].nextSibling); });
      setSheet(false);
      setOutline(false);
    }
    syncScrim();
  }

  btnMore.addEventListener("click", function () {
    setSheet(sheet.hidden);
    if (!sheet.hidden) closeDrawers();
  });
  btnOutline.addEventListener("click", function () {
    var open = !body.classList.contains("outline-open");
    sidebar.classList.add("collapsed");
    setSheet(false);
    setOutline(open);
  });
  $("btnSidebar").addEventListener("click", function () {
    if (mq.matches) { setSheet(false); setOutline(false); }
  });

  // close the sheet after an action; keep it open for menus and theme previews
  sheet.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (b && !b.hasAttribute("aria-haspopup") && !b.hasAttribute("data-theme") && !b.hasAttribute("data-mode") && !b.closest(".zoom-ctl")) setSheet(false);
  });
  document.addEventListener("pointerdown", function (e) {
    if (!sheet.hidden && !sheet.contains(e.target) && !btnMore.contains(e.target)) setSheet(false);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || anyOpen()) return;
    if (!sheet.hidden) setSheet(false);
    else if (mq.matches) closeDrawers();
  });

  scrim.addEventListener("click", closeDrawers);

  // picking a file or a heading on a phone closes its drawer
  $("fileList").addEventListener("click", function (e) {
    if (!mq.matches) return;
    if (!e.target.closest("li") || e.target.closest(".f-actions, .chk, .handle, .renaming, .folder-row, .folder-empty")) return;
    sidebar.classList.add("collapsed");
  });
  $("outline").addEventListener("click", function (e) {
    if (mq.matches && e.target.closest("a")) setOutline(false);
  });

  // the app toggles these classes itself; follow along for the scrim
  if (window.MutationObserver) {
    var mo = new MutationObserver(syncScrim);
    mo.observe(sidebar, { attributes: true, attributeFilter: ["class"] });
    mo.observe(outlineWrap, { attributes: true, attributeFilter: ["class"] });
  }

  if (mq.addEventListener) mq.addEventListener("change", layout);
  else if (mq.addListener) mq.addListener(layout);
  layout();
})();
