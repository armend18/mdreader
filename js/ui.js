"use strict";

/* =====================================================================
   UI helpers: dropdown menus, theme picker, shortcuts dialog.
   Loaded after app.js; App.save() persists the chosen theme.
   ===================================================================== */
(function () {

  var THEMES = [
    { id: "light",   name: "Light",       hint: "Clean and bright",       bg: "#ffffff", fg: "#1f2328", accent: "#3b6ef0" },
    { id: "dark",    name: "Dark",        hint: "Easy on the eyes",       bg: "#0d1117", fg: "#e6edf3", accent: "#5b8cff" },
    { id: "comic",   name: "Comic book",  hint: "Bold ink and halftones", bg: "#fff3b0", fg: "#111111", accent: "#e4202a" },
    { id: "notepad", name: "Notepad",     hint: "Lined paper, blue ink",  bg: "#fdf8d8", fg: "#2b2b3a", accent: "#2f5fb3" },
    { id: "cat",     name: "Cat",         hint: "Soft, round and pawsome", bg: "#fff6f0", fg: "#4a3b3b", accent: "#f2789f" }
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
      if (e.target.closest("button")) { closeAll(); btn.focus(); }
    });
    menu.addEventListener("keydown", function (e) {
      var items = Array.prototype.slice.call(menu.querySelectorAll("button:not([disabled])"));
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

  /* ---------- themes ---------- */
  var menu = $("themeMenu");
  menu.innerHTML = THEMES.map(function (t) {
    return '<button role="menuitemradio" aria-checked="false" data-theme="' + t.id + '">' +
      '<span class="swatch" style="background:' + t.bg + ";color:" + t.fg + ";border-color:" + t.accent + '">' +
        '<i style="background:' + t.accent + '"></i>Aa</span>' +
      "<span><b>" + t.name + "</b><small>" + t.hint + "</small></span></button>";
  }).join("");

  function applyTheme(id, persist) {
    var t = THEMES.filter(function (x) { return x.id === id; })[0] || THEMES[0];
    root.dataset.theme = t.id;
    $("themeName").textContent = t.name;
    Array.prototype.forEach.call(menu.querySelectorAll("button"), function (b) {
      b.setAttribute("aria-checked", String(b.dataset.theme === t.id));
    });
    if (persist && window.App && App.save) App.save();
  }

  menu.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-theme]");
    if (b) applyTheme(b.dataset.theme, true);
  });

  function nextTheme() {
    var ids = THEMES.map(function (t) { return t.id; });
    applyTheme(ids[(ids.indexOf(root.dataset.theme) + 1) % ids.length], true);
  }

  applyTheme(root.dataset.theme, false);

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
  });
})();
