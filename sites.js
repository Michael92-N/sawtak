/* sites.js — spoken name to address.
   Loaded as a plain script so both the browser and node tests can use it. */
(function (root) {
  'use strict';

  var SITES = {
    // Arabic (colloquial and standard spellings)
    'جوجل': 'https://www.google.com',
    'يوتيوب': 'https://www.youtube.com',
    'يوتوب': 'https://www.youtube.com',
    'فيسبوك': 'https://www.facebook.com',
    'فيس بوك': 'https://www.facebook.com',
    'واتساب': 'https://web.whatsapp.com',
    'واتس اب': 'https://web.whatsapp.com',
    'جيميل': 'https://mail.google.com',
    'الايميل': 'https://mail.google.com',
    'انستجرام': 'https://www.instagram.com',
    'انستقرام': 'https://www.instagram.com',
    'تيك توك': 'https://www.tiktok.com',
    'تويتر': 'https://x.com',
    'لينكدان': 'https://www.linkedin.com',
    'لينكد ان': 'https://www.linkedin.com',
    'امازون': 'https://www.amazon.eg',
    'ويكيبيديا': 'https://ar.wikipedia.org',
    'الخرايط': 'https://maps.google.com',
    'خرايط': 'https://maps.google.com',
    'ترجمه': 'https://translate.google.com',
    'الطقس': 'https://www.google.com/search?q=%D8%B7%D9%82%D8%B3',
    'الاخبار': 'https://news.google.com',
    'بيهانس': 'https://www.behance.net',
    'جومرود': 'https://michaelwave01.gumroad.com',
    'كوديكس': 'https://codeiks.com',

    // English
    'google': 'https://www.google.com',
    'youtube': 'https://www.youtube.com',
    'facebook': 'https://www.facebook.com',
    'whatsapp': 'https://web.whatsapp.com',
    'gmail': 'https://mail.google.com',
    'instagram': 'https://www.instagram.com',
    'tiktok': 'https://www.tiktok.com',
    'twitter': 'https://x.com',
    'linkedin': 'https://www.linkedin.com',
    'amazon': 'https://www.amazon.eg',
    'wikipedia': 'https://ar.wikipedia.org',
    'maps': 'https://maps.google.com',
    'translate': 'https://translate.google.com',
    'news': 'https://news.google.com',
    'behance': 'https://www.behance.net',
    'gumroad': 'https://michaelwave01.gumroad.com',
    'codeiks': 'https://codeiks.com',
    'halfway': 'https://halfway.meethalfway.workers.dev'
  };

  var FOLD = {
    '\u0623': '\u0627', '\u0625': '\u0627', '\u0622': '\u0627',
    '\u0649': '\u064A', '\u0626': '\u064A', '\u0624': '\u0648', '\u0629': '\u0647'
  };

  function fold(s) {
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      var code = ch.charCodeAt(0);
      if (code >= 0x064B && code <= 0x065F) continue;
      if (code === 0x0640 || code === 0x200E || code === 0x200F) continue;
      out += (FOLD[ch] || ch).toLowerCase();
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  var FOLDED = Object.keys(SITES).map(function (k) { return [fold(k), SITES[k]]; });

  function resolveSite(target) {
    var t = fold(String(target || '')).replace(/^ال/, '');
    if (!t) return null;
    var i;
    for (i = 0; i < FOLDED.length; i++) {
      if (t === FOLDED[i][0] || t === FOLDED[i][0].replace(/^ال/, '')) return FOLDED[i][1];
    }
    for (i = 0; i < FOLDED.length; i++) {
      if (t.indexOf(FOLDED[i][0]) === 0 || FOLDED[i][0].indexOf(t) === 0) return FOLDED[i][1];
    }
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(t)) return 'https://' + t;
    return null;
  }

  root.VoxSites = { resolveSite: resolveSite, fold: fold, SITES: SITES };
})(typeof self !== 'undefined' ? self : this);
