"use strict";

/* Offline support: the app shell is cached on install. Every request is
   answered from the cache straight away and refreshed from the network in
   the background, so a new deploy shows up on the next launch.
   Bump VERSION when files are added or removed from SHELL. */
var VERSION = "v8";
var CACHE = "md-viewer-" + VERSION;
var SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/styles.css",
  "css/editor.css",
  "css/themes.css",
  "css/mobile.css",
  "js/markdown.js",
  "js/scrollarea.js",
  "js/editor.js",
  "js/app.js",
  "js/ui.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "icons/apple-touch-icon.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }));
  self.skipWaiting();
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) {
      return k.indexOf("md-viewer-") === 0 && k !== CACHE;
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;

  e.respondWith(caches.open(CACHE).then(function (cache) {
    // pages opened with ?query or #hash, or via a file handler, all map to the shell
    var key = req.mode === "navigate" ? "./" : req;
    return cache.match(key, { ignoreSearch: req.mode === "navigate" }).then(function (hit) {
      var fresh = fetch(req).then(function (res) {
        if (res.ok) cache.put(key, res.clone());
        return res;
      });
      if (hit) { fresh.catch(function () {}); return hit; }
      return fresh;
    });
  }));
});
