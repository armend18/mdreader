"use strict";

/* =====================================================================
   Markdown -> HTML  (self-contained, no dependencies)
   Supports: ATX + setext headings, fenced & indented code, nested /
   ordered / task lists, blockquotes, tables, hr, images, links,
   autolinks, bold, italic, strike, inline code, YAML front matter,
   hard line breaks.
   Everything is HTML-escaped before formatting, so raw HTML inside a
   document is shown literally instead of being executed.
   ===================================================================== */
var Markdown = (function () {

  var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }

  function safeUrl(url) {
    var flat = url.replace(/[\u0000-\u0020]/g, "").toLowerCase();
    if (/^(javascript|vbscript|file):/.test(flat)) return "#";
    if (/^data:/.test(flat) && !/^data:(image\/(png|jpe?g|gif|webp|bmp|svg\+xml|avif)|video\/(mp4|webm|ogg|quicktime|x-m4v))/.test(flat)) return "#";
    return url;
  }

  /* ---------- pictures and videos: ![description](address) ----------
     address can be a picture, a video file (.mp4 .webm ...), a YouTube or
     Vimeo link, or media:i-... / media:v-... (a file stored in this
     browser, filled in by media.js). alt / src / title arrive escaped. */
  var RE_YT = /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([\w-]{6,20})/i;
  var RE_VIMEO = /^https?:\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/|channels\/[\w-]+\/)?(\d{5,12})/i;
  var RE_VIDEO_FILE = /\.(mp4|webm|ogv|mov|m4v)(?:[?#]|$)/i;

  // optional size at the end of the description:  ![photo|50%](...)  or  ![photo|320](...)
  // and/or a position:  ![photo|50%|center](...)   (left is the default)
  var RE_MEDIA_OPT = /\s*\|\s*(\d{1,4}(?:%|px)?|left|center|centre|right)\s*$/i;

  function parseMediaAlt(alt) {
    var o = { alt: String(alt), size: "", align: "" }, m, guard = 0;
    while (guard++ < 4 && (m = RE_MEDIA_OPT.exec(o.alt))) {
      var v = m[1].toLowerCase();
      if (/^\d/.test(v)) { if (!o.size) o.size = v; }
      else if (!o.align) o.align = v === "centre" ? "center" : v;
      o.alt = o.alt.slice(0, m.index);
    }
    return o;
  }

  function mediaHtml(alt, src, title) {
    var raw = src.replace(/&amp;/g, "&");
    var opt = parseMediaAlt(alt), st = "";
    alt = opt.alt;
    if (opt.size) {
      var n = parseInt(opt.size, 10);
      st = ' style="width:' + (/%$/.test(opt.size) ? Math.min(100, Math.max(5, n)) + "%" : Math.max(16, n) + "px") + '"';
    }
    var al = opt.align === "center" || opt.align === "right" ? "media-al-" + opt.align : "";
    if (al) st += ' data-align="' + opt.align + '"';
    var t = (title ? ' title="' + title + '"' : "") + st;
    var label = alt || title || "";
    var m;
    if ((m = /^media:([iv]-[\w-]+)$/.exec(raw))) {
      return m[1].charAt(0) === "v"
        ? '<video class="md-video ' + al + '" controls preload="metadata" data-media="' + m[1] + '"' + t +
          (label ? ' aria-label="' + label + '"' : "") + "></video>"
        : '<img' + (al ? ' class="' + al + '"' : "") + ' data-media="' + m[1] + '" alt="' + alt + '"' + t + ">";
    }
    var embed = null;
    if ((m = RE_YT.exec(raw))) {
      var start = /[?&#](?:t|start)=(\d+)s?(?:&|$)/.exec(raw);
      embed = "https://www.youtube-nocookie.com/embed/" + m[1] + (start ? "?start=" + start[1] : "");
    } else if ((m = RE_VIMEO.exec(raw))) {
      embed = "https://player.vimeo.com/video/" + m[1];
    }
    if (embed) {
      return '<span class="media-embed ' + al + '"' + st + '><iframe src="' + embed + '" title="' + (label || "Video") + '"' +
        ' loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"' +
        ' allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"></iframe></span>';
    }
    if (RE_VIDEO_FILE.test(raw) || /^data:video\//i.test(raw)) {
      return '<video class="md-video ' + al + '" controls preload="metadata" src="' + safeUrl(src) + '"' + t +
        (label ? ' aria-label="' + label + '"' : "") + "></video>";
    }
    return '<img' + (al ? ' class="' + al + '"' : "") + ' src="' + safeUrl(src) + '" alt="' + alt + '"' + t + ' loading="lazy">';
  }

  function slugify(text, used) {
    var base = text.toLowerCase().trim()
      .replace(/[^\w\s-]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "section";
    var s = base, n = 1;
    while (used.has(s)) { n++; s = base + "-" + n; }
    used.add(s);
    return s;
  }

  /* ---------- math (KaTeX, vendor/katex) ----------
     $...$ inline, $$...$$ display. Falls back to showing the TeX source
     when KaTeX isn't loaded. */
  function mathHtml(tex, display) {
    var html = null;
    if (typeof katex !== "undefined") {
      try {
        html = katex.renderToString(tex, { displayMode: display, throwOnError: false });
      } catch (e) { html = null; }
    }
    if (html === null) {
      html = '<code class="math-src">' + escapeHtml(display ? "$$" + tex + "$$" : "$" + tex + "$") + "</code>";
    }
    return display ? '<div class="math-display">' + html + "</div>" : html;
  }

  /* ---------- inline ---------- */
  var TOK_A = "\u0001", TOK_B = "\u0002", TOK_C = "\u0003";

  function inline(text) {
    var codes = [], maths = [];

    // protect code spans first, so nothing inside them gets formatted
    text = text.replace(/(`+)([\s\S]*?)\1/g, function (m, ticks, body) {
      codes.push(body.replace(/^ | $/g, ""));
      return TOK_A + (codes.length - 1) + TOK_B;
    });

    // then math: $$display$$ and $inline$ (no space just inside the $,
    // and no digit right after the closing $, so "$5 and $10" stays text)
    text = text.replace(/\$\$([\s\S]+?)\$\$|(^|[^\\$])\$(?![\s$])((?:\\.|[^$\\])+?)(?<!\s)\$(?!\d)/g,
      function (m, disp, pre, tex) {
        if (disp !== undefined) {
          maths.push(mathHtml(disp.trim(), true));
          return TOK_C + (maths.length - 1) + TOK_B;
        }
        maths.push(mathHtml(tex, false));
        return pre + TOK_C + (maths.length - 1) + TOK_B;
      });

    text = escapeHtml(text);

    text = text.replace(/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\s*\)/g,
      function (m, alt, src, title) { return mediaHtml(alt, src, title); });

    text = text.replace(/\[([^\]]*)\]\(\s*([^)\s]*)(?:\s+&quot;([^&]*)&quot;)?\s*\)/g,
      function (m, label, href, title) {
        return '<a href="' + safeUrl(href || "#") + '"' +
               (title ? ' title="' + title + '"' : "") +
               ' target="_blank" rel="noopener noreferrer">' + label + "</a>";
      });

    text = text.replace(/&lt;((?:https?|mailto):[^\s]*?)&gt;/g, function (m, u) {
      return '<a href="' + safeUrl(u) + '" target="_blank" rel="noopener noreferrer">' + u + "</a>";
    });

    text = text.replace(/\*\*\*(\S[\s\S]*?\S|\S)\*\*\*/g, "<strong><em>$1</em></strong>");
    text = text.replace(/\*\*(\S[\s\S]*?\S|\S)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/(^|[^\w\\])__(\S[\s\S]*?\S|\S)__(?!\w)/g, "$1<strong>$2</strong>");
    text = text.replace(/(^|[^\w*\\])\*([^\s*][^*]*?)\*(?!\*)/g, "$1<em>$2</em>");
    text = text.replace(/(^|[^\w_\\])_([^\s_][^_]*?)_(?!\w)/g, "$1<em>$2</em>");
    text = text.replace(/~~(\S[\s\S]*?\S|\S)~~/g, "<del>$1</del>");
    text = text.replace(/\\([\\`*_{}\[\]()#+\-.!>~|$])/g, "$1");

    text = text.replace(new RegExp(TOK_C + "(\\d+)" + TOK_B, "g"), function (m, i) {
      return maths[+i];
    });
    return text.replace(new RegExp(TOK_A + "(\\d+)" + TOK_B, "g"), function (m, i) {
      return "<code>" + escapeHtml(codes[+i]) + "</code>";
    });
  }

  /* ---------- block helpers ---------- */
  var RE_FENCE = /^ {0,3}(`{3,}|~{3,})\s*(.*)$/;
  // text alignment:  ::: center  ...  :::   (also ::: {.center}, and left / right / justify)
  // with an optional width for the section:  ::: center 60%   or   ::: 60%
  var RE_ALIGN_OPEN_RAW = /^ {0,3}:{3,}\s*\{?\s*(?:\.?(left|center|centre|right|justify))?\s*(?:width\s*=\s*)?(\d{1,3})?(%)?\s*\}?\s*$/i;
  var RE_ALIGN_CLOSE = /^ {0,3}:{3,}\s*$/;

  function normAlign(a) { a = String(a || "").toLowerCase(); return a === "centre" ? "center" : a; }

  // opener line -> { align, width } (width like "60%" or ""), else null
  function alignOpen(line) {
    var m = RE_ALIGN_OPEN_RAW.exec(line);
    if (!m || (!m[1] && !m[2]) || (m[2] && !m[3])) return null;
    var w = m[2] ? Math.min(100, Math.max(10, +m[2])) : 0;
    return { align: normAlign(m[1]) || "left", width: w && w < 100 ? w + "%" : "" };
  }
  var RE_ALIGN_OPEN = { test: function (l) { return !!alignOpen(l); } };

  // lines[start] is an opener: returns { align, width, inner (lines), next }
  function collectAlign(lines, start) {
    var o = alignOpen(lines[start]);
    var depth = 1, i = start + 1, inner = [];
    for (; i < lines.length; i++) {
      if (alignOpen(lines[i])) depth++;
      else if (RE_ALIGN_CLOSE.test(lines[i]) && --depth === 0) { i++; break; }
      inner.push(lines[i]);
    }
    return { align: o.align, width: o.width, inner: inner, next: i };
  }

  // a whole block wrapped in one alignment fence -> { align, width, inner }
  function blockAlign(text) {
    var lines = String(text).replace(/\s+$/, "").split("\n");
    if (lines.length >= 2 && alignOpen(lines[0])) {
      var r = collectAlign(lines, 0);
      if (r.next === lines.length && RE_ALIGN_CLOSE.test(lines[lines.length - 1])) {
        return { align: r.align, width: r.width, inner: r.inner.join("\n") };
      }
    }
    return { align: "left", width: "", inner: String(text) };
  }

  function wrapBlock(inner, align, width) {
    var head = [align && align !== "left" ? align : "", width || ""].filter(Boolean).join(" ");
    return head ? "::: " + head + "\n" + inner + "\n:::" : inner;
  }

  // change the alignment ("left" = none), keeping any width
  function setBlockAlign(text, align) {
    var b = blockAlign(text);
    return wrapBlock(b.inner, normAlign(align), b.width);
  }

  // change the width ("" = full), keeping the alignment
  function setBlockWidth(text, width) {
    var b = blockAlign(text);
    return wrapBlock(b.inner, b.align, width);
  }
  var RE_HEAD  = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/;
  var RE_HR    = /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/;
  var RE_QUOTE = /^ {0,3}>/;
  var RE_ITEM  = /^(\s*)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/;
  var RE_DELIM = /^ {0,3}\|?[ \t]*:?-{1,}:?[ \t]*(\|[ \t]*:?-{1,}:?[ \t]*)*\|?[ \t]*$/;

  function itemMatch(line) {
    var m = RE_ITEM.exec(line);
    if (!m || m[1].length > 7) return null;
    return {
      indent: m[1].length,
      marker: m[2],
      ordered: /\d/.test(m[2]),
      markerLen: m[2].length + m[3].length,
      content: m[4]
    };
  }

  function isTableStart(lines, i) {
    return lines[i].indexOf("|") !== -1 && i + 1 < lines.length && RE_DELIM.test(lines[i + 1]);
  }

  // a display-math block: "$$ ... $$" alone on a line, or "$$" opening
  // a block that closes on a later line
  var RE_MATH_ONE  = /^ {0,3}\$\$([\s\S]*?\S[\s\S]*?)\$\$\s*$/;
  var RE_MATH_OPEN = /^ {0,3}\$\$(?!.*\$\$)(.*)$/;

  function isMathStart(line) {
    return RE_MATH_ONE.test(line) || RE_MATH_OPEN.test(line);
  }

  function isBlockStart(line) {
    return RE_FENCE.test(line) || RE_HEAD.test(line) || RE_HR.test(line) ||
           RE_ALIGN_OPEN.test(line) || RE_ALIGN_CLOSE.test(line) ||
           RE_QUOTE.test(line) || !!itemMatch(line) || isMathStart(line);
  }

  // column widths from the separator row, as Pandoc does: the number of
  // dashes is each column's share. Plain "---" (3 or fewer in every cell) = automatic.
  function tableWidths(delims, cols) {
    if (cols < 2) return null;
    var n = [];
    for (var k = 0; k < cols; k++) n.push(Math.max(1, (delims[k] || "").replace(/[^-]/g, "").length));
    var same = n.every(function (x) { return x === n[0]; });
    if (same && n[0] <= 3) return null;
    var total = n.reduce(function (a, b) { return a + b; }, 0);
    return n.map(function (x) { return Math.round(x / total * 1000) / 10; });
  }

  function splitRow(row) {
    var s = row.trim();
    if (s.charAt(0) === "|") s = s.slice(1);
    if (s.charAt(s.length - 1) === "|" && s.charAt(s.length - 2) !== "\\") s = s.slice(0, -1);
    var cells = [], cur = "";
    for (var i = 0; i < s.length; i++) {
      if (s.charAt(i) === "\\" && s.charAt(i + 1) === "|") { cur += "|"; i++; }
      else if (s.charAt(i) === "|") { cells.push(cur); cur = ""; }
      else cur += s.charAt(i);
    }
    cells.push(cur);
    return cells.map(function (c) { return c.trim(); });
  }

  function codeHtml(text, lang) {
    return '<div class="code-block"><div class="code-head">' +
           '<span class="code-lang">' + escapeHtml(lang || "text") + "</span>" +
           '<button class="copy-btn" type="button">Copy</button></div>' +
           "<pre><code>" + escapeHtml(text) + "</code></pre></div>";
  }

  function headingHtml(level, raw, ctx) {
    var plain = raw.replace(/[*_`~]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
    var id = ctx.idPrefix + slugify(plain, ctx.used);
    ctx.headings.push({ level: level, text: plain, id: id });
    return "<h" + level + ' id="' + id + '">' + inline(raw) +
           '<a class="anchor" href="#' + id + '" aria-hidden="true">#</a></h' + level + ">";
  }

  /* ---------- block parser ---------- */
  function parseBlocks(lines, ctx) {
    var out = "", i = 0;

    while (i < lines.length) {
      var line = lines[i];

      if (!line.trim()) { i++; continue; }

      // aligned text
      if (RE_ALIGN_OPEN.test(line)) {
        var al = collectAlign(lines, i);
        out += '<div class="text-al-' + al.align + (al.width ? " has-w" : "") + '"' +
          (al.width ? ' style="width:' + al.width + '"' : "") + ">" + parseBlocks(al.inner, ctx) + "</div>";
        i = al.next;
        continue;
      }

      // fenced code
      var fence = RE_FENCE.exec(line);
      if (fence) {
        var ch = fence[1].charAt(0), len = fence[1].length;
        var lang = (fence[2] || "").trim().split(/\s+/)[0];
        var closer = new RegExp("^ {0,3}\\" + ch + "{" + len + ",}\\s*$");
        var cbuf = [];
        i++;
        while (i < lines.length && !closer.test(lines[i])) { cbuf.push(lines[i]); i++; }
        i++;
        out += codeHtml(cbuf.join("\n"), lang);
        continue;
      }

      // display math
      var mOne = RE_MATH_ONE.exec(line);
      if (mOne) { out += mathHtml(mOne[1].trim(), true); i++; continue; }
      var mOpen = RE_MATH_OPEN.exec(line);
      if (mOpen) {
        var mbuf = [mOpen[1]];
        i++;
        while (i < lines.length) {
          var close = lines[i].indexOf("$$");
          if (close !== -1) { mbuf.push(lines[i].slice(0, close)); i++; break; }
          mbuf.push(lines[i]); i++;
        }
        out += mathHtml(mbuf.join("\n").trim(), true);
        continue;
      }

      // ATX heading
      var h = RE_HEAD.exec(line);
      if (h) {
        out += headingHtml(h[1].length, (h[2] || "").trim(), ctx);
        i++; continue;
      }

      // horizontal rule
      if (RE_HR.test(line)) { out += "<hr>"; i++; continue; }

      // blockquote
      if (RE_QUOTE.test(line)) {
        var qbuf = [];
        while (i < lines.length && RE_QUOTE.test(lines[i])) {
          qbuf.push(lines[i].replace(/^ {0,3}>[ \t]?/, ""));
          i++;
        }
        out += "<blockquote>" + parseBlocks(qbuf, ctx) + "</blockquote>";
        continue;
      }

      // table
      if (isTableStart(lines, i)) {
        var head = splitRow(line);
        var delims = splitRow(lines[i + 1]);
        var aligns = delims.map(function (d) {
          var l = d.charAt(0) === ":", r = d.charAt(d.length - 1) === ":";
          return l && r ? "center" : r ? "right" : l ? "left" : "";
        });
        var widths = tableWidths(delims, head.length);
        i += 2;
        var rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].indexOf("|") !== -1) {
          rows.push(splitRow(lines[i])); i++;
        }
        var st = function (n) { return aligns[n] ? ' style="text-align:' + aligns[n] + '"' : ""; };
        out += (widths
            ? '<table class="t-sized"><colgroup>' + widths.map(function (w) {
                return '<col style="width:' + w + '%">';
              }).join("") + "</colgroup>"
            : "<table>") + "<thead><tr>" +
          head.map(function (c, n) { return "<th" + st(n) + ">" + inline(c) + "</th>"; }).join("") +
          "</tr></thead><tbody>" +
          rows.map(function (r) {
            return "<tr>" + head.map(function (_, n) {
              return "<td" + st(n) + ">" + inline(r[n] === undefined ? "" : r[n]) + "</td>";
            }).join("") + "</tr>";
          }).join("") +
          "</tbody></table>";
        continue;
      }

      // list
      if (itemMatch(line)) {
        var res = parseList(lines, i, ctx);
        out += res.html;
        i = res.next;
        continue;
      }

      // indented code block
      if (/^ {4}/.test(line)) {
        var ibuf = [];
        while (i < lines.length && (/^ {4}/.test(lines[i]) || !lines[i].trim())) {
          ibuf.push(lines[i].replace(/^ {4}/, "")); i++;
        }
        while (ibuf.length && !ibuf[ibuf.length - 1].trim()) ibuf.pop();
        out += codeHtml(ibuf.join("\n"), "text");
        continue;
      }

      // setext heading or paragraph
      var buf = [line];
      i++;
      var setext = i < lines.length ? /^ {0,3}(=+|-{2,})\s*$/.exec(lines[i]) : null;
      if (setext) {
        out += headingHtml(setext[1].charAt(0) === "=" ? 1 : 2, buf[0].trim(), ctx);
        i++; continue;
      }
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i]) && !isTableStart(lines, i)) {
        buf.push(lines[i]); i++;
      }
      out += "<p>" + buf.map(function (l, n) {
        var hard = /(\s\s+|\\)$/.test(l) && n < buf.length - 1;
        return inline(l.replace(/(\s+|\\)$/, "")) + (hard ? "<br>" : "");
      }).join("\n") + "</p>";
    }

    return out;
  }

  /* ---------- lists ---------- */
  function parseList(lines, start, ctx) {
    var first = itemMatch(lines[start]);
    var baseIndent = first.indent;
    var ordered = first.ordered;
    var startNum = ordered ? parseInt(first.marker, 10) : 1;
    var items = [];
    var i = start, loose = false;

    while (i < lines.length) {
      var m = itemMatch(lines[i]);
      if (!m || m.indent !== baseIndent || m.ordered !== ordered) break;
      if (RE_HR.test(lines[i])) break;

      var contentIndent = baseIndent + m.markerLen;
      var buf = [m.content];
      var blanks = 0;
      i++;

      while (i < lines.length) {
        var l = lines[i];
        if (!l.trim()) { blanks++; i++; continue; }
        var ind = /^\s*/.exec(l)[0].length;
        var im = itemMatch(l);
        if (ind >= contentIndent || (im && ind > baseIndent)) {
          while (blanks > 0) { buf.push(""); blanks--; loose = true; }
          buf.push(l.slice(Math.min(ind, contentIndent)));
          i++;
        } else if (!blanks && !im && !isBlockStart(l) && !isTableStart(lines, i)) {
          buf.push(l.trim()); i++;           // lazy continuation
        } else break;
      }

      if (blanks) {
        var nxt = i < lines.length ? itemMatch(lines[i]) : null;
        if (nxt && nxt.indent === baseIndent && nxt.ordered === ordered) loose = true;
        else i -= blanks;                    // blanks belong to whatever comes next
      }
      items.push(buf);
    }

    if (!items.length) return { html: "", next: start + 1 };

    var tag = ordered ? "ol" : "ul";
    var html = "<" + tag + (ordered && startNum !== 1 ? ' start="' + startNum + '"' : "") + ">";

    items.forEach(function (buf) {
      var cls = "", box = "";
      var t = /^\[([ xX])\]\s+([\s\S]*)$/.exec(buf[0]);
      if (t) {
        box = '<input type="checkbox" disabled' + (/x/i.test(t[1]) ? " checked" : "") + ">";
        buf[0] = t[2];
        cls = ' class="task"';
      }
      var inner = parseBlocks(buf, ctx);
      if (!loose) {
        var only = /^<p>([\s\S]*?)<\/p>([\s\S]*)$/.exec(inner);
        if (only && only[2].indexOf("<p>") === -1) inner = only[1] + only[2];
      }
      html += "<li" + cls + ">" + box + inner + "</li>";
    });

    return { html: html + "</" + tag + ">", next: i };
  }

  /* ---------- front matter ---------- */
  function frontMatter(src) {
    src = src.replace(/^﻿/, "");
    var m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
    if (!m) return { meta: {}, body: src };
    var meta = {};
    m[1].split(/\r?\n/).forEach(function (l) {
      var kv = /^([\w.$-]+)[ \t]*:[ \t]*(.*)$/.exec(l);
      if (kv) meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, "");
    });
    return { meta: meta, body: src.slice(m[0].length) };
  }

  /* ---------- public ---------- */
  function render(src, opts) {
    opts = opts || {};
    var ctx = {
      idPrefix: opts.idPrefix || "",
      used: opts.used || new Set(),
      headings: opts.headings || []
    };
    var fm = frontMatter(src);
    var lines = fm.body.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
    return { html: parseBlocks(lines, ctx), headings: ctx.headings, meta: fm.meta };
  }

  function firstHeading(src) {
    var body = frontMatter(src).body.replace(/\r\n?/g, "\n");
    var m = /^ {0,3}#{1,6}\s+(.+)$/m.exec(body);
    if (m) return m[1].replace(/\s*#*\s*$/, "").replace(/[*_`~]/g, "").trim();
    var s = /^(.+)\n=+[ \t]*$/m.exec(body);
    return s ? s[1].trim() : "";
  }

  /* ---------- block splitting (used by the block editor) ----------
     Cuts a document into its top-level blocks as raw markdown, so each
     one can be edited / moved on its own. blocks.join("\n\n") gives
     back an equivalent document. */
  var RE_FM = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/;

  function splitBlocks(src) {
    src = String(src || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    var blocks = [];
    var fm = RE_FM.exec(src);
    if (fm) {
      blocks.push(fm[0].replace(/\n+$/, ""));
      src = src.slice(fm[0].length);
    }

    var lines = src.split("\n"), i = 0, cur = [];
    function flush() {
      while (cur.length && !cur[cur.length - 1].trim()) cur.pop();
      if (cur.length) blocks.push(cur.join("\n"));
      cur = [];
    }
    function curIsList() { return cur.length > 0 && !!itemMatch(cur[0]); }
    function curIsQuote() { return cur.length > 0 && RE_QUOTE.test(cur[0]); }
    function curIsIndented() { return cur.length > 0 && /^ {4}/.test(cur[0]); }

    while (i < lines.length) {
      var line = lines[i];

      // indented continuation of a list item
      if (curIsList() && line.trim() && /^\s/.test(line)) { cur.push(line); i++; continue; }

      if (!line.trim()) {
        // a blank line inside a list or indented code block keeps it together
        if (curIsList() || curIsIndented()) {
          var j = i;
          while (j < lines.length && !lines[j].trim()) j++;
          if (j < lines.length &&
              ((curIsList() && (itemMatch(lines[j]) || /^\s{2,}\S/.test(lines[j]))) ||
               (curIsIndented() && /^ {4}/.test(lines[j])))) {
            if (!(curIsList() && itemMatch(lines[j]) && itemMatch(lines[j]).indent === 0 &&
                  itemMatch(lines[j]).ordered !== itemMatch(cur[0]).ordered)) {
              for (; i < j; i++) cur.push("");
              continue;
            }
          }
        }
        flush(); i++; continue;
      }

      // an alignment fence is one block, blank lines inside included
      if (RE_ALIGN_OPEN.test(line)) {
        flush();
        var al = collectAlign(lines, i);
        blocks.push(lines.slice(i, al.next).join("\n").replace(/\s+$/, ""));
        i = al.next;
        continue;
      }

      var fence = RE_FENCE.exec(line);
      if (fence) {
        flush();
        var ch = fence[1].charAt(0), len = fence[1].length;
        var closer = new RegExp("^ {0,3}\\" + ch + "{" + len + ",}\\s*$");
        cur.push(line); i++;
        while (i < lines.length) {
          cur.push(lines[i]);
          if (closer.test(lines[i])) { i++; break; }
          i++;
        }
        flush();
        continue;
      }

      if (!curIsList() && !curIsQuote() && RE_MATH_ONE.test(line)) { flush(); blocks.push(line); i++; continue; }
      if (!curIsList() && !curIsQuote() && RE_MATH_OPEN.test(line)) {
        flush();
        cur.push(line); i++;
        while (i < lines.length) {
          cur.push(lines[i]);
          if (lines[i].indexOf("$$") !== -1) { i++; break; }
          i++;
        }
        flush();
        continue;
      }

      if (RE_HEAD.test(line)) { flush(); blocks.push(line); i++; continue; }

      // setext underline closes the paragraph above it
      if (cur.length && !curIsList() && !curIsQuote() && /^ {0,3}(=+|-{2,})\s*$/.test(line)) {
        cur.push(line); flush(); i++; continue;
      }

      if (RE_HR.test(line)) { flush(); blocks.push(line); i++; continue; }

      if (curIsIndented() && !/^ {4}/.test(line)) flush();
      else if (RE_QUOTE.test(line) && !curIsQuote()) flush();
      else if (itemMatch(line) && !curIsList()) flush();
      else if (isTableStart(lines, i) && cur.length) flush();

      cur.push(line);
      i++;
    }
    flush();
    return blocks;
  }

  function isFrontMatterBlock(block) {
    return RE_FM.test(block + "\n");
  }

  return {
    render: render,
    splitBlocks: splitBlocks,
    isFrontMatterBlock: isFrontMatterBlock,
    firstHeading: firstHeading,
    escapeHtml: escapeHtml,
    frontMatter: frontMatter,
    parseMediaAlt: parseMediaAlt,
    blockAlign: blockAlign,
    splitRow: splitRow,
    isTableStart: isTableStart,
    setBlockAlign: setBlockAlign,
    setBlockWidth: setBlockWidth,
    isAlignOpen: function (l) { return !!alignOpen(l); }
  };
})();
