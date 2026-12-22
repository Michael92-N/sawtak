/* parser.js
   Turns one spoken sentence into one action intent.
   No DOM, no network: pure text in, plain object out.
   Loaded by the page (window.VoxParser) and by the tests (module.exports).

   Returns { type, ... } where type is one of:
     open     { target }        open an app or a file by name
     search   { query }         search the web
     type     { text }          type dictated words into the focused window
     grid     {}                draw the numbered grid over the screen
     click    { cell }          click cell N of the grid
     scroll   { dir, amount }   dir = 'up' | 'down'
     close    {}                close the window you were in
     switch   {}                move to the next window
     cancel   {}                abort whatever is pending
     lang     { lang }          switch recognition language ('ar' | 'en')
     help     {}                show the command list
     mictest  {}                run the microphone check
     unknown  { reason }        reason = 'empty' | 'noise' | 'nomatch'
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.VoxParser = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- text normalisation ---------- */

  function toAsciiDigits(s) {
    return s.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, function (ch) {
      var c = ch.charCodeAt(0);
      return String(c >= 0x06F0 ? c - 0x06F0 : c - 0x0660);
    });
  }

  // One char in, one char out, so positions stay aligned with the source text.
  var FOLD = {
    '\u0623': '\u0627', // أ -> ا
    '\u0625': '\u0627', // إ -> ا
    '\u0622': '\u0627', // آ -> ا
    '\u0671': '\u0627',
    '\u0649': '\u064A', // ى -> ي
    '\u0626': '\u064A', // ئ -> ي
    '\u0624': '\u0648', // ؤ -> و
    '\u0629': '\u0647'  // ة -> ه
  };

  // Builds the matching form plus a map back to source positions.
  function buildNorm(src) {
    var out = [], map = [], i, ch, code, f, lower, k;
    for (i = 0; i < src.length; i++) {
      ch = src.charAt(i);
      code = ch.charCodeAt(0);
      if (code >= 0x064B && code <= 0x065F) { continue; } // harakat
      if (code === 0x0640) { continue; }                   // tatweel
      if (code === 0x200E || code === 0x200F || code === 0x061C) { continue; }
      f = FOLD[ch] || ch;
      lower = f.toLowerCase();
      for (k = 0; k < lower.length; k++) { out.push(lower.charAt(k)); map.push(i); }
    }
    return { text: out.join(''), map: map };
  }

  function tidy(s) {
    return s.replace(/[\u200E\u200F\u061C]/g, '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s.,!?;:،؛؟\-–—"'«»]+/, '')
      .replace(/[\s.,!?;:،؛؟\-–—"'«»]+$/, '')
      .trim();
  }

  /* ---------- numbers ---------- */

  var UNITS = {
    'واحد': 1, 'واحده': 1, 'واحدة': 1,
    'اتنين': 2, 'اثنين': 2, 'اثنان': 2, 'إتنين': 2, 'تنين': 2, 'اتنان': 2,
    'تلاته': 3, 'ثلاثه': 3, 'تلاتة': 3, 'ثلاثة': 3, 'تلاتا': 3,
    'اربعه': 4, 'أربعة': 4, 'اربع': 4, 'اربعة': 4,
    'خمسه': 5, 'خمسة': 5, 'خمس': 5,
    'سته': 6, 'ستة': 6, 'ست': 6,
    'سبعه': 7, 'سبعة': 7, 'سبع': 7,
    'تمانيه': 8, 'ثمانيه': 8, 'تمانية': 8, 'ثمانية': 8, 'تمن': 8,
    'تسعه': 9, 'تسعة': 9, 'تسع': 9
  };
  var TEENS = {
    'عشره': 10, 'عشرة': 10, 'عشر': 10,
    'حداشر': 11, 'احداشر': 11, 'احد عشر': 11, 'إحدى عشر': 11,
    'اتناشر': 12, 'اثناشر': 12, 'اثنا عشر': 12,
    'تلاتاشر': 13, 'ثلاثة عشر': 13, 'تلتاشر': 13,
    'اربعطاشر': 14, 'اربعتاشر': 14, 'أربعة عشر': 14,
    'خمستاشر': 15, 'خمسطاشر': 15, 'خمسة عشر': 15,
    'ستاشر': 16, 'ستة عشر': 16, 'سطعاشر': 16,
    'سبعتاشر': 17, 'سبعة عشر': 17,
    'تمنتاشر': 18, 'ثمانية عشر': 18, 'تمنتعشر': 18,
    'تسعتاشر': 19, 'تسعة عشر': 19
  };
  var TENS = {
    'عشرين': 20, 'عشرون': 20,
    'تلاتين': 30, 'ثلاثين': 30, 'ثلاثون': 30,
    'اربعين': 40, 'أربعين': 40, 'اربعون': 40,
    'خمسين': 50, 'خمسون': 50,
    'ستين': 60, 'ستون': 60
  };
  var EN_UNITS = {
    'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
    'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
    'eleven': 11, 'twelve': 12, 'thirteen': 13, 'fourteen': 14, 'fifteen': 15,
    'sixteen': 16, 'seventeen': 17, 'eighteen': 18, 'nineteen': 19,
    'twenty': 20, 'thirty': 30, 'forty': 40, 'fifty': 50, 'sixty': 60
  };

  function wordToNumber(txt) {
    var s = txt.trim();
    if (/^\d{1,2}$/.test(s)) { return parseInt(s, 10); }

    // Egyptian style: "خمسه وتلاتين" / MSA "خمسة وثلاثون"
    var parts = s.split(/\s+و\s*|\s*و(?=\S)/);
    if (parts.length === 2) {
      var a = UNITS[parts[0].trim()], b = TENS[parts[1].trim()];
      if (a && b) { return a + b; }
    }
    if (UNITS[s]) { return UNITS[s]; }
    if (TEENS[s]) { return TEENS[s]; }
    if (TENS[s]) { return TENS[s]; }

    var en = s.split(/[\s-]+/);
    if (en.length === 2 && EN_UNITS[en[0]] >= 20 && EN_UNITS[en[0]] % 10 === 0 &&
        EN_UNITS[en[1]] !== undefined && EN_UNITS[en[1]] < 10) {
      return EN_UNITS[en[0]] + EN_UNITS[en[1]];
    }
    if (en.length === 1 && EN_UNITS[en[0]]) { return EN_UNITS[en[0]]; }
    return null;
  }

  /* ---------- command table ---------- */

  // Applied in order; the first match wins.
  // prefix: text that introduces a payload and is stripped from it.
  var RULES = [
    { type: 'lang', lang: 'en', re: /^(english|switch to english|speak english|انجليزي|بالانجليزي|الانجليزيه)$/ },
    { type: 'lang', lang: 'ar', re: /^(arabic|switch to arabic|عربي|بالعربي|العربيه)$/ },
    { type: 'help', re: /^(help|commands|what can i say|مساعده|المساعده|الاوامر|ايه اللي تقدر تعمله|قول الاوامر)$/ },
    { type: 'mictest', re: /^(mic test|test mic|test microphone|اختبار المايك|اختبار الميك|جرب المايك|اختبر المايك)$/ },
    { type: 'cancel', re: /^(cancel|stop|abort|never mind|nevermind|forget it|الغاء|الغي|الغيه|كنسل|بلاش|خلاص|اسف|استنى)$/ },
    { type: 'grid', re: /^(grid|show grid|show the grid|numbers|screen numbers|الشبكه|شبكه|اعرض الشبكه|شغل الشبكه|ظهر الشبكه|ارقام الشاشه|الارقام)$/ },
    { type: 'click', re: /^(?:(?:click|press|tap|choose|select|number|رقم|دوس|اضغط|اختار|علي)\s+)?(?:علي\s+)?(?:رقم\s+)?(.+)$/, needsGrid: true },
    { type: 'search', prefix: /^(?:search the web for|search the web|search for|search|google for|google|look up|ابحث في جوجل عن|ابحث في جوجل|ابحث عن|ابحث|دور علي|دور|بحث عن|بحث في جوجل عن|بحث جوجل عن|بحث)\s+/ },
    { type: 'type', prefix: /^(?:type out|type this|type|write|dictate|اكتب لي|اكتبلي|اكتب|كتب لي|كتب)\s+/ },
    { type: 'open', prefix: /^(?:open|launch|start|run|افتح لي|افتحلي|افتح|شغل لي|شغل|فتح)\s+/ },
    { type: 'scroll', dir: 'down', amount: 3, re: /^(?:scroll down|page down|go down|down|انزل|نزل|تحت|انزل تحت|لف تحت)(?:\s+(شويه|قليل|كتير|a little|a bit|a lot|more))?$/ },
    { type: 'scroll', dir: 'up', amount: 3, re: /^(?:scroll up|page up|go up|up|اطلع|طلع|فوق|اطلع فوق|لف فوق)(?:\s+(شويه|قليل|كتير|a little|a bit|a lot|more))?$/ },
    { type: 'close', re: /^(?:close this window|close the window|close window|close this|close|اقفل الشباك|اقفل الشاشه|اقفل|قفل الشباك|قفل)$/ },
    { type: 'switch', re: /^(?:switch window|switch windows|next window|next|alt tab|switch|غير الشباك|بدل الشباك|الشباك اللي بعده|الشباك التالي|انقل للشباك التاني|بدل)$/ }
  ];

  var GRID_CLOSE = /^(?:اقفل الشبكه|قفل الشبكه|اخفي الشبكه|hide grid|close grid|hide the grid|شيل الشبكه)$/;

  /* ---------- parse ---------- */

  function payloadOf(clean, norm, m) {
    // Map the match end back into the clean text, then keep the rest.
    var startNorm = m[0].length;
    var srcIdx = startNorm < norm.map.length ? norm.map[startNorm] : clean.length;
    return tidy(clean.slice(srcIdx));
  }

  function stripAmount(s) {
    if (!s) { return null; }
    var t = s.trim();
    if (/^(شويه|قليل|a little|a bit)$/.test(t)) { return 2; }
    if (/^(كتير|a lot|more)$/.test(t)) { return 8; }
    return null;
  }

  function parse(rawText, ctx) {
    ctx = ctx || {};
    var gridActive = !!ctx.gridActive;
    var cells = ctx.cells || 40;

    if (rawText === null || rawText === undefined) { return { type: 'unknown', reason: 'empty', raw: '' }; }
    var clean = tidy(toAsciiDigits(String(rawText)));
    if (!clean) { return { type: 'unknown', reason: 'empty', raw: String(rawText) }; }

    var norm = buildNorm(clean);
    var n = norm.text.replace(/\s+/g, ' ').trim();

    if (!n) { return { type: 'unknown', reason: 'noise', raw: clean }; }

    // Closing the grid while it is up.
    if (gridActive && GRID_CLOSE.test(n)) { return { type: 'cancel', raw: clean }; }

    for (var i = 0; i < RULES.length; i++) {
      var r = RULES[i];
      if (r.type === 'lang') {
        if (r.re.test(n)) { return { type: 'lang', lang: r.lang, raw: clean }; }
        continue;
      }
      if (r.type === 'click') {
        // Only meaningful while the grid is up: a bare number would otherwise
        // swallow ordinary speech.
        if (!gridActive) { continue; }
        var mClick = n.match(r.re);
        if (!mClick) { continue; }
        var num = wordToNumber(mClick[1]);
        if (num === null) { continue; }
        if (num < 1 || num > cells) {
          return { type: 'unknown', reason: 'range', cell: num, raw: clean };
        }
        return { type: 'click', cell: num, raw: clean };
      }
      if (r.re) {
        var m = n.match(r.re);
        if (!m) { continue; }
        var out = { type: r.type, raw: clean };
        if (r.dir) {
          out.dir = r.dir;
          out.amount = stripAmount(m[1]) || r.amount;
        }
        return out;
      }
      if (r.prefix) {
        var pm = n.match(r.prefix);
        if (!pm) { continue; }
        var payload = payloadOf(clean, norm, pm);
        if (!payload) { continue; } // "open" with nothing after it: keep looking
        if (r.type === 'open') {
          return { type: 'open', target: payload, raw: clean };
        }
        if (r.type === 'search') {
          return { type: 'search', query: payload, raw: clean };
        }
        if (r.type === 'type') {
          return { type: 'type', text: payload, raw: clean };
        }
      }
    }

    return { type: 'unknown', reason: 'nomatch', raw: clean };
  }

  return {
    parse: parse,
    wordToNumber: wordToNumber,
    _norm: function (s) { return buildNorm(tidy(toAsciiDigits(String(s)))).text; }
  };
});
