/*
 * Always On Chat. One script tag on any page:  <script src="/widget/chat.js" data-chat defer></script>
 * It answers only from the words on that page. There is no AI and nothing is sent anywhere: if the answer isn't on the
 * page it says so and gives the phone number. A message left here stays in the browser until a real inbox is connected.
 */
(function (root) {
  "use strict";
  var DAY = /\b(mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?\b|\b(daily|every day|weekdays?|weekends?|7 days)\b/i;
  var TIME = /\b\d{1,2}(?::\d\d)?\s*(?:am|pm|a\.m|p\.m)|\bclosed\b|\b24 hours\b|\b\d{1,2}(?::\d\d)?\s*(?:to|-|–|until)\s*\d{1,2}|\bnoon\b/i;
  var STOP = {};
  "a an and any are at be can could do does did for from get got have has how i if in is it its me my of on or our out so some that the their them there they this to us was we what when where which who will with would you your please hi hello hey about much just need want like tell know im offer sell provide carry take still".split(" ").forEach(function (w) { STOP[w] = 1; });
  var stem = function (w) { return w.length > 4 ? w.replace(/(?:ings?|ers?|ies|es|ed|s)$/, "") : w.replace(/s$/, ""); };
  var words = function (s) { return (s.toLowerCase().replace(/['’]/g, "").match(/[a-z0-9]{2,}/g) || []).filter(function (w) { return !STOP[w]; }).map(stem); };
  var tidy = function (s) { return s.replace(/\s+/g, " ").trim(); };

  /** Reads a page into plain lines. Works on any document, including a sample inside a frame. */
  function read(doc) {
    var lines = [], seen = {}, skip = /^(SCRIPT|STYLE|NOSCRIPT|SVG|TEMPLATE|IFRAME|NAV|FORM|DIALOG)$/i, inline = /^(A|B|STRONG|EM|I|SPAN|SMALL|BR|SUP|SUB|TIME|MARK|U|ABBR|BUTTON|LABEL)$/i;
    // Line breaks end a line, and a long paragraph is kept as sentences, so an answer is one thought and not a wall.
    var put = function (s, head) { s.split("\n").forEach(function (x) { x = tidy(x); (x.length > 200 ? x.match(/[^.!?]+(?:[.!?](?!\s|$)[^.!?]*)*[.!?]*\s*/g) || [x] : [x]).forEach(function (y) { one(y, head); }); }); };
    var one = function (s, head) { s = tidy(s); if (s.length < 2 || s.length > 600 || seen[s.toLowerCase()]) return; seen[s.toLowerCase()] = 1; lines.push({ text: s, head: head || "" }); };
    var last = "", view = doc.defaultView;
    // A span styled as its own line counts as one.
    var flows = function (k) { return inline.test(k.tagName) && (!view || k.tagName === "BR" || /^inline/.test(view.getComputedStyle(k).display)); };
    (function walk(el) {
      if (skip.test(el.tagName) || el.getAttribute("aria-hidden") === "true" || el.hasAttribute("data-chat-box")) return;
      var kids = Array.prototype.slice.call(el.childNodes), block = kids.some(function (k) { return k.nodeType === 1 && !flows(k) && !skip.test(k.tagName); });
      var row = /^(TR|DL)$/i.test(el.tagName) || (/^(LI|DIV|P)$/i.test(el.tagName) && tidy(el.textContent).length < 90 && DAY.test(el.textContent) && TIME.test(el.textContent));
      if (!block || (row && el.tagName !== "DL")) {
        var t = kids.map(function (k) { return k.nodeType === 1 && /^(BR)$/i.test(k.tagName) ? "\n" : k.nodeType === 1 && skip.test(k.tagName) ? "" : " " + (k.nodeType === 1 && k.innerHTML.indexOf("<br") >= 0 ? k.innerHTML.replace(/<br[^>]*>/gi, "\n").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ") : (k.textContent || "").replace(/\s+/g, " ")); }).join("");
        if (/^H[1-4]$/i.test(el.tagName)) { last = tidy(t); put(t); } else put(t, last);
      } else kids.forEach(function (k) { if (k.nodeType === 1) walk(k); else if (k.nodeType === 3) put(k.textContent, last); });
    })(doc.body);
    var tel = doc.querySelector('a[href^="tel:"]'), mail = doc.querySelector('a[href^="mailto:"]'), all = lines.map(function (l) { return l.text; }).join("\n");
    var phone = (all.match(/\(?\b\d{3}\)?[ .-]?\d{3}[ .-]\d{4}\b/) || [])[0] || (tel ? tel.getAttribute("href").slice(4) : "");
    var at = -1; lines.some(function (l, i) { if (/\b\d{1,5}\s+(?:[A-Z][\w.']*\s+){1,4}(?:st|street|ave|avenue|rd|road|blvd|boulevard|pike|dr|drive|ln|lane|hwy|highway|route|rt|way|ct|court|pl|place|pkwy)\b/i.test(l.text) && l.text.length < 160) at = i; return at >= 0; });
    // The town is often on the next line.
    var street = at < 0 ? "" : /\b[A-Z]{2} \d{5}\b/.test(lines[at].text) || !lines[at + 1] || !/\b[A-Z]{2}\b(?: \d{5})?/.test(lines[at + 1].text) || lines[at + 1].text.length > 60 ? lines[at].text : lines[at].text + ", " + lines[at + 1].text;
    return {
      lines: lines, phone: phone, email: mail ? decodeURIComponent(mail.getAttribute("href").slice(7).split("?")[0]) : "", address: street,
      hours: lines.filter(function (l) { return ((DAY.test(l.text) && TIME.test(l.text)) || /\bopen 24 hours\b/i.test(l.text)) && l.text.length < 120; }).map(function (l) { return l.text; }).filter(function (x, i, a) { return !a.some(function (y, k) { return y !== x && x.indexOf(y.slice(0, 18)) === 0 && y.length < x.length && (/[.;]/.test(x) || k < i); }); }).slice(0, 8),
      about: lines.filter(function (l) { return l.text.length > 45 && l.text.length <= 230 && /[.!?]$/.test(l.text) && !/cookie|copyright|©|privacy/i.test(l.text); }).map(function (l) { return l.text; }).slice(0, 2),
    };
  }

  function answer(f, q) {
    var t = q.toLowerCase(), call = f.phone ? " You can call " + f.phone + ", or leave your number here." : " Leave your number here and someone will get back to you.";
    var no = { found: false, text: "That isn't on this page, so I won't guess." + call };
    if (!tidy(q)) return { found: false, text: "Ask me anything about this business." };
    if (/\b(hours?|open|opens|close[sd]?|closing|what time|how late)\b/.test(t)) return f.hours.length ? { found: true, text: "Here are the hours on the page:\n" + f.hours.join("\n") } : { found: false, text: "The hours aren't on this page, so I won't guess." + call };
    if (/\b(phone|call you|number|talk to (?:someone|a person)|reach)\b/.test(t) && f.phone) return { found: true, text: "The number is " + f.phone + "." };
    if (/\b(e-?mail)\b/.test(t)) return f.email ? { found: true, text: "The email is " + f.email + "." } : no;
    if (/\b(where|address|located|location|directions|find you)\b/.test(t) && f.address) return { found: true, text: f.address };
    if (/\bwhat (?:do|does|kind|services|can)\b.*\b(?:do|offer|services?|work|make|help)\b|\bservices\b|\btell me about\b|\bwho are you\b/.test(t) && f.about && f.about.length) return { found: true, text: f.about.join(" ") };
    var want = words(q);
    if (!want.length) return no;
    want = want.filter(function (x, i) { return want.indexOf(x) === i; });
    // A word said all over the page tells little; one that isn't on it at all means the answer probably isn't either.
    var bags = f.lines.map(function (l) { return words(l.text); }), total = 0, weigh = {};
    want.forEach(function (x) { var n = bags.filter(function (w) { return w.indexOf(x) >= 0; }).length; total += weigh[x] = n === 0 ? 1.5 : n > 4 ? 0.4 : 1; });
    var best = f.lines.map(function (l, i) {
      var h = words(l.head), hit = 0;
      want.forEach(function (x) { hit += bags[i].indexOf(x) >= 0 ? weigh[x] : h.indexOf(x) >= 0 ? weigh[x] * 0.5 : 0; });
      return { l: l, s: hit / total - l.text.length / 4000 - (l.text === l.head ? 0.05 : 0) };
    }).filter(function (x) { return x.s >= 0.5; }).sort(function (a, b) { return b.s - a.s; }).slice(0, 2);
    if (/\b(price|prices|cost|costs|how much|charge|estimate|quote)\b/.test(t) && !best.some(function (x) { return /\$|free|price|estimate|quote/i.test(x.l.text); })) return { found: false, text: "There's no price on this page, so I won't guess." + call };
    if (!best.length) return no;
    var parts = []; best.forEach(function (x) { var s = x.l.text; if (!parts.some(function (p) { return p.indexOf(s) >= 0 || s.indexOf(p) >= 0; })) parts.push(s); });
    return { found: true, text: "The website says:\n" + parts.join("\n") };
  }

  var CSS = ".abc{position:fixed;right:18px;bottom:calc(18px + env(safe-area-inset-bottom));z-index:2147483000;font:16px/1.45 system-ui,-apple-system,sans-serif;color:#15181f}.abc *{box-sizing:border-box}.abc button,.abc input{font:inherit}.abc-o{height:52px;padding:0 22px;border:0;border-radius:26px;background:var(--abc);color:var(--abct);font-weight:600;cursor:pointer;box-shadow:0 8px 28px #0004}.abc-p{width:min(360px,calc(100vw - 24px));height:min(480px,calc(100vh - 110px));display:flex;flex-direction:column;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 20px 60px #0005}.abc-h{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 8px 12px 16px;background:var(--abc);color:var(--abct);font-weight:600}.abc-h button{width:44px;height:36px;border:0;background:none;color:inherit;cursor:pointer;font-size:15px}.abc-l{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:8px}.abc-l p{margin:0;padding:9px 13px;border-radius:14px;max-width:86%;white-space:pre-line;overflow-wrap:anywhere;background:#eef0f4;align-self:flex-start}.abc-l p.me{background:var(--abc);color:var(--abct);align-self:flex-end}.abc-q{display:flex;gap:6px;flex-wrap:wrap}.abc-q button{min-height:38px;padding:0 13px;border:1px solid #c6cad4;border-radius:19px;background:#fff;color:inherit;cursor:pointer}.abc form{display:flex;gap:8px;padding:10px;border-top:1px solid #e3e6ec}.abc input{flex:1;min-width:0;height:44px;padding:0 13px;border:1px solid #c6cad4;border-radius:22px;color:inherit;background:#fff;font-size:16px}.abc form button{height:44px;padding:0 16px;border:0;border-radius:22px;background:var(--abc);color:var(--abct);font-weight:600;cursor:pointer}.abc :focus-visible{outline:3px solid #2540c4;outline-offset:2px}";

  /** Puts the chat on a page. Returns { open, remove }. */
  function mount(doc, o) {
    o = o || {};
    var old = doc.querySelector("[data-chat-box]"); if (old) old.remove();
    var f = read(doc), box = doc.createElement("div");
    box.setAttribute("data-chat-box", ""); box.style.setProperty("--abc", o.color || "#15181f"); box.style.setProperty("--abct", o.on || "#fff");
    var css = doc.createElement("style"); css.textContent = CSS; doc.body.appendChild(box);
    // Its own little world, so the page's styles can't reach in and the chat's can't leak out.
    var home = box.attachShadow ? box.attachShadow({ mode: "open" }) : box, wrap = doc.createElement("div"); wrap.className = "abc"; home.appendChild(css); home.appendChild(wrap);
    var el = function (tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    var btn = el("button", "abc-o", "Ask a question"), panel = null;
    var open = function () {
      btn.hidden = true; btn.style.display = "none";
      panel = el("div", "abc-p"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Questions");
      var h = el("div", "abc-h", o.name || "Questions"), x = el("button", "", "Close"), log = el("div", "abc-l"), form = el("form"), inp = el("input"), go = el("button", "", "Ask");
      log.setAttribute("aria-live", "polite"); inp.setAttribute("aria-label", "Your question"); inp.placeholder = "Type a question"; inp.maxLength = 200; x.type = "button"; x.style.width = "auto"; x.style.padding = "0 10px";
      h.appendChild(x); form.appendChild(inp); form.appendChild(go); panel.appendChild(h); panel.appendChild(log); panel.appendChild(form); wrap.appendChild(panel);
      var say = function (t, me) { log.appendChild(el("p", me ? "me" : "", t)); log.scrollTop = log.scrollHeight; };
      var ask = function (q) {
        q = tidy(q); if (!q) return; say(q, true);
        var num = q.match(/\(?\b\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b/);
        say(num ? "Got it, thank you. On the real site, your number and question go straight to the owner." : answer(f, q).text);
      };
      say("Hi! I answer from what's on this website. What would you like to know?");
      var qs = el("div", "abc-q"); (o.ask || ["What are your hours?", "Where are you?", "What do you do?"]).forEach(function (q) { var b = el("button", "", q); b.type = "button"; b.onclick = function () { ask(q); }; qs.appendChild(b); }); log.appendChild(qs);
      form.onsubmit = function (e) { e.preventDefault(); ask(inp.value); inp.value = ""; }; x.onclick = close; panel.onkeydown = function (e) { if (e.key === "Escape") close(); };
      if (o.focus !== false) inp.focus({ preventScroll: true });
    };
    var close = function () { if (panel) panel.remove(); panel = null; btn.hidden = false; btn.style.display = ""; btn.focus({ preventScroll: true }); };
    btn.type = "button"; btn.onclick = open; wrap.appendChild(btn);
    return { open: open, remove: function () { box.remove(); } };
  }
  root.AskThisPage = { read: read, answer: answer, mount: mount };
  var me = root.document && document.currentScript;
  if (me && me.hasAttribute("data-chat")) { var start = function () { mount(document, { name: me.getAttribute("data-name"), color: me.getAttribute("data-color"), on: me.getAttribute("data-on") }); }; if (document.body) start(); else addEventListener("DOMContentLoaded", start); }
})(typeof window === "undefined" ? globalThis : window);
