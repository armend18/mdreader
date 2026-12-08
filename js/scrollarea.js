"use strict";

/* =====================================================================
   ScrollArea - shadcn / Radix style overlay scrollbars.
   Native scrolling is untouched (wheel, keys, touch, smooth scrolling
   all still work); only the browser's own scrollbar is hidden and
   replaced with a thin rounded thumb that fades in on hover or while
   scrolling, and can be dragged or clicked like a real one.
   ===================================================================== */
var ScrollArea = (function () {

  var updaters = [];

  function attach(viewport) {
    var wrap = viewport.parentNode;
    if (!wrap || !wrap.classList.contains("sa-wrap")) return;

    var bar = document.createElement("div");
    bar.className = "sa-bar";
    var thumb = document.createElement("div");
    thumb.className = "sa-thumb";
    bar.appendChild(thumb);
    wrap.appendChild(bar);

    var hideTimer = 0, dragging = false, grabOffset = 0, prevBehavior = "";

    function metrics() {
      var track = bar.clientHeight - 2;                 // minus the 1px padding
      var span = viewport.scrollHeight - viewport.clientHeight;
      var h = Math.max(24, Math.round(track * viewport.clientHeight / viewport.scrollHeight));
      return { track: track, span: span, h: h, max: track - h };
    }

    function update() {
      if (viewport.scrollHeight - viewport.clientHeight <= 1) {
        bar.style.display = "none";
        return;
      }
      bar.style.display = "";
      var m = metrics();
      thumb.style.height = m.h + "px";
      thumb.style.transform =
        "translateY(" + (m.max <= 0 ? 0 : (viewport.scrollTop / m.span) * m.max) + "px)";
    }

    function flash() {
      wrap.classList.add("sa-scrolling");
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () {
        if (!dragging) wrap.classList.remove("sa-scrolling");
      }, 700);
    }

    function scrollToThumbTop(px) {
      var m = metrics();
      if (m.max <= 0) return;
      viewport.scrollTop = (Math.min(m.max, Math.max(0, px)) / m.max) * m.span;
    }

    viewport.addEventListener("scroll", function () { update(); flash(); }, { passive: true });

    thumb.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      grabOffset = e.clientY - thumb.getBoundingClientRect().top;
      bar.classList.add("sa-active");
      wrap.classList.add("sa-scrolling");
      prevBehavior = viewport.style.scrollBehavior;
      viewport.style.scrollBehavior = "auto";           // no easing while dragging
      try { thumb.setPointerCapture(e.pointerId); } catch (err) {}
    });

    thumb.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      scrollToThumbTop(e.clientY - bar.getBoundingClientRect().top - grabOffset - 1);
    });

    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      bar.classList.remove("sa-active");
      viewport.style.scrollBehavior = prevBehavior;
      try { thumb.releasePointerCapture(e.pointerId); } catch (err) {}
      flash();
    }
    thumb.addEventListener("pointerup", endDrag);
    thumb.addEventListener("pointercancel", endDrag);

    // clicking the track jumps the thumb there
    bar.addEventListener("pointerdown", function (e) {
      if (e.target === thumb) return;
      e.preventDefault();
      scrollToThumbTop(e.clientY - bar.getBoundingClientRect().top - metrics().h / 2);
    });

    if (window.ResizeObserver) {
      var ro = new ResizeObserver(update);
      ro.observe(viewport);
      if (viewport.firstElementChild) ro.observe(viewport.firstElementChild);
    }

    updaters.push(update);
    update();
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll(".sa-viewport"), attach);
    window.addEventListener("resize", updateAll);
  }

  function updateAll() {
    for (var i = 0; i < updaters.length; i++) updaters[i]();
  }

  return { init: init, updateAll: updateAll };
})();
