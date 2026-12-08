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
    if (/^data:/.test(flat) && !/^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml)/.test(flat)) return "#";
    return url;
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

  /* ---------- inline ---------- */
  var TOK_A = "\u0001", TOK_B = "\u0002";

  function inline(text) {
    var codes = [];

    // protect code spans first, so nothing inside them gets formatted
    text = text.replace(/(`+)([\s\S]*?)\1/g, function (m, ticks, body) {
      codes.push(body.replace(/^ | $/g, ""));
      return TOK_A + (codes.length - 1) + TOK_B;
    });

    text = escapeHtml(text);

    text = text.replace(/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\s*\)/g,
      function (m, alt, src, title) {
        return '<img src="' + safeUrl(src) + '" alt="' + alt + '"' +
               (title ? ' title="' + title + '"' : "") + ' loading="lazy">';
      });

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
    text = text.replace(/\\([\\`*_{}\[\]()#+\-.!>~|])/g, "$1");

    return text.replace(new RegExp(TOK_A + "(\\d+)" + TOK_B, "g"), function (m, i) {
      return "<code>" + escapeHtml(codes[+i]) + "</code>";
    });
  }

  /* ---------- block helpers ---------- */
  var RE_FENCE = /^ {0,3}(`{3,}|~{3,})\s*(.*)$/;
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

  function isBlockStart(line) {
    return RE_FENCE.test(line) || RE_HEAD.test(line) || RE_HR.test(line) ||
           RE_QUOTE.test(line) || !!itemMatch(line);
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
        var aligns = splitRow(lines[i + 1]).map(function (d) {
          var l = d.charAt(0) === ":", r = d.charAt(d.length - 1) === ":";
          return l && r ? "center" : r ? "right" : l ? "left" : "";
        });
        i += 2;
        var rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].indexOf("|") !== -1) {
          rows.push(splitRow(lines[i])); i++;
        }
        var st = function (n) { return aligns[n] ? ' style="text-align:' + aligns[n] + '"' : ""; };
        out += "<table><thead><tr>" +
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
    frontMatter: frontMatter
  };
})();
