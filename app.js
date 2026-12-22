/* app.js — the page. Speaks, parses, acts, and shows the wall.
   Speech lives in speech.js, command parsing in parser.js, site names in sites.js. */
(function () {
  'use strict';

  var LANGS = { ar: 'ar-EG', en: 'en-US' };
  var API = String(window.SAWTAK_API || '').replace(/\/$/, '');
  var MAX_BODY = 400;

  var state = {
    lang: 'ar',
    strings: null,
    active: false,
    rating: 0,
    cursor: null,
    used: 0,
    rated: false,
    micTest: null
  };

  function $(id) { return document.getElementById(id); }

  // First-party visitor id: the page is on GitHub Pages, the API is elsewhere,
  // so a cookie set by the API would be third-party and get dropped.
  function visitorId() {
    try {
      var v = localStorage.getItem('sawtak.vid');
      if (!v || !/^[a-f0-9]{16}$/.test(v)) {
        var b = new Uint8Array(8);
        (window.crypto || window.msCrypto).getRandomValues(b);
        v = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
        localStorage.setItem('sawtak.vid', v);
      }
      return v;
    } catch (e) { return ''; }
  }

  function apiFetch(path, opts) {
    opts = opts || {};
    var headers = Object.assign({ 'X-Visitor': visitorId() }, opts.headers || {});
    opts.headers = headers;
    return fetch(API + path, opts);
  }

  function t(key) {
    var pack = state.strings && state.strings[state.lang];
    var val = pack && pack[key];
    if (val) return val;
    var fallback = state.strings && state.strings.ar && state.strings.ar[key];
    return fallback || key;
  }

  /* ---------------- language ---------------- */

  function applyLang() {
    var html = document.documentElement;
    html.lang = state.lang;
    html.dir = state.lang === 'ar' ? 'rtl' : 'ltr';

    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    }
    var ph = document.querySelectorAll('[data-i18n-ph]');
    for (var j = 0; j < ph.length; j++) {
      ph[j].setAttribute('placeholder', t(ph[j].getAttribute('data-i18n-ph')));
    }
    var htmlNodes = document.querySelectorAll('[data-i18n-html]');
    for (var k = 0; k < htmlNodes.length; k++) {
      htmlNodes[k].innerHTML = t(htmlNodes[k].getAttribute('data-i18n-html'));
    }

    $('langBtn').textContent = state.lang === 'ar' ? 'English' : 'عربي';
    $('langBtn').setAttribute('aria-label', state.lang === 'ar' ? 'Switch to English' : 'التبديل للعربي');
    $('mic').setAttribute('aria-label', t('btnHold'));

    if (state.rating) $('rateCount').textContent = state.rating + ' / 5';
    try { localStorage.setItem('sawtak.lang', state.lang); } catch (e) {}
  }

  function setLang(lang, announce) {
    state.lang = lang === 'en' ? 'en' : 'ar';
    applyLang();
    if (announce) setStatus(t(state.lang === 'ar' ? 'langSwitchedAr' : 'langSwitchedEn'));
  }

  /* ---------------- status ---------------- */

  function setStatus(text, kind) {
    var el = $('status');
    el.textContent = text || '';
    el.className = 'status' + (kind ? ' ' + kind : '');
    $('openLink').hidden = true;
  }

  function showHeard(text) {
    var el = $('heard');
    if (!text) { el.hidden = true; return; }
    el.textContent = '«' + text + '»';
    el.hidden = false;
  }

  /* ---------------- speaking ---------------- */

  var speech = null;

  function beginListening() {
    if (!speech || !VoxSpeech.supported()) { showUnsupported(); return; }
    if (state.active) return;
    state.active = true;
    $('mic').classList.add('on');
    showHeard('');
    setStatus(t('listening'));
    speech.start(LANGS[state.lang]);
  }

  function endListening() {
    if (!speech) return;
    speech.stop();
  }

  function stopUi() {
    state.active = false;
    $('mic').classList.remove('on');
  }

  function onSpeechError(code) {
    stopUi();
    if (code === 'aborted') { setStatus(''); return; }
    if (code === 'unsupported') { showUnsupported(); return; }
    if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
      setStatus(t('micPermission'), 'err');
      return;
    }
    if (code === 'network') { setStatus(t('networkError'), 'err'); return; }
    if (code === 'no-speech') { setStatus(t('noSpeech'), 'warn'); return; }
    if (code === 'start-failed') { setStatus(t('speechStartFailed'), 'err'); return; }
    setStatus(t('noSpeech'), 'warn');
  }

  function showUnsupported() {
    $('unsupported').hidden = false;
    setStatus(t('noSpeechShort'), 'warn');
  }

  /* ---------------- doing things ---------------- */

  function handleText(text) {
    if (!text) return;
    showHeard(text);
    var intent = VoxParser.parse(text, { gridActive: false, cells: 40 });
    execute(intent);
  }

  function execute(intent) {
    if (!intent) return;
    switch (intent.type) {
      case 'lang':
        setLang(intent.lang, true);
        break;
      case 'help':
        $('helpCard').open = true;
        $('helpCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
        setStatus(t('helpTitle'));
        break;
      case 'mictest':
        startMicTest();
        break;
      case 'cancel':
        setStatus(t('cancelled'));
        break;
      case 'open':
        doOpen(intent.target);
        break;
      case 'search':
        doSearch(intent.query);
        break;
      case 'type':
        doType(intent.text);
        break;
      case 'unknown':
        onUnknown(intent);
        return;
      default:
        setStatus(t('notInBrowser'), 'warn');
        return;
    }
    countUse();
  }

  function onUnknown(intent) {
    if (intent.reason === 'empty') { setStatus(t('noSpeech'), 'warn'); return; }
    setStatus(t('notUnderstood') + ' ' + t('notUnderstoodTip'), 'warn');
  }

  function openUrl(url, label) {
    var win = null;
    try { win = window.open(url, '_blank'); } catch (e) { win = null; }
    if (win) { try { win.opener = null; } catch (e) {} }

    if (!win || win.closed) {
      var a = $('openLink');
      a.href = url;
      a.textContent = t('openBlockedCta');
      a.hidden = false;
      setStatus(t('openBlocked'), 'warn');
      $('openLink').hidden = false;
      return;
    }
    setStatus(t('opened') + ' ' + (label || url));
  }

  function doOpen(target) {
    var url = VoxSites.resolveSite(target);
    if (url) { openUrl(url, target); return; }
    setStatus(t('siteUnknown') + ' ' + target);
    doSearch(target);
  }

  function doSearch(query) {
    if (!query) { setStatus(t('notUnderstood'), 'warn'); return; }
    openUrl('https://www.google.com/search?q=' + encodeURIComponent(query), t('searched') + ' ' + query);
  }

  function doType(text) {
    if (!text) { setStatus(t('notUnderstood'), 'warn'); return; }
    var box = $('dict');
    box.value = box.value ? box.value + ' ' + text : text;
    $('dictCard').hidden = false;
    setStatus(t('typed'));
    $('dictCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function countUse() {
    state.used++;
    if (state.used >= 2) maybeToast();
  }

  /* ---------------- microphone check ---------------- */

  function startMicTest() {
    if (state.micTest) return;
    $('micTest').hidden = false;
    $('meterNote').textContent = '';
    $('micTest').scrollIntoView({ behavior: 'smooth', block: 'center' });

    var ctx = window.AudioContext || window.webkitAudioContext;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !ctx) {
      $('meterNote').textContent = t('micDenied');
      return;
    }

    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      var audio = new ctx();
      var src = audio.createMediaStreamSource(stream);
      var analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      src.connect(analyser);
      var buf = new Uint8Array(analyser.fftSize);
      var peak = 0;
      var started = Date.now();

      state.micTest = {
        stream: stream,
        audio: audio,
        raf: 0,
        stop: function () {
          cancelAnimationFrame(state.micTest.raf);
          stream.getTracks().forEach(function (tr) { tr.stop(); });
          try { audio.close(); } catch (e) {}
          state.micTest = null;
          $('micTest').hidden = true;
          $('meterFill').style.width = '0%';
        }
      };

      function tick() {
        if (!state.micTest) return;
        analyser.getByteTimeDomainData(buf);
        var sum = 0;
        for (var i = 0; i < buf.length; i++) {
          var v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        var rms = Math.sqrt(sum / buf.length);
        if (rms > peak) peak = rms;
        $('meterFill').style.width = Math.min(100, Math.round(rms * 340)) + '%';

        if (Date.now() - started > 2500 && !$('meterNote').textContent) {
          $('meterNote').textContent = peak > 0.05 ? t('micTestGood') : t('micTestLow');
        }
        state.micTest.raf = requestAnimationFrame(tick);
      }
      tick();
    }).catch(function () {
      $('meterNote').textContent = t('micDenied');
    });
  }

  function stopMicTest() {
    if (state.micTest) state.micTest.stop();
    $('micTest').hidden = true;
  }

  /* ---------------- ratings and the wall ---------------- */

  function paintStars() {
    var stars = $('starRow').querySelectorAll('.star');
    for (var i = 0; i < stars.length; i++) {
      var v = Number(stars[i].getAttribute('data-v'));
      stars[i].classList.toggle('lit', v <= state.rating);
    }
    $('rateCount').textContent = state.rating ? state.rating + ' / 5' : '';
  }

  function rateMsg(text, isErr) {
    var el = $('rateMsg');
    el.textContent = text;
    el.className = 'msg' + (isErr ? ' err' : '');
    el.hidden = false;
  }

  function submitRating() {
    var body = $('rateBody').value.trim();
    if (!state.rating && !body) { rateMsg(t('rateNeedOne'), true); return; }
    if (body.length > MAX_BODY) { rateMsg(t('rateTooLong'), true); return; }

    var btn = $('rateSend');
    btn.disabled = true;
    rateMsg(t('rateSending'));

    apiFetch('/api/comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stars: state.rating || 0, body: body, lang: state.lang })
    }).then(function (r) { return r.json(); }).then(function (j) {
      btn.disabled = false;
      if (!j.ok) { rateMsg(j.message || t('rateFailed'), true); return; }

      state.rated = true;
      try { localStorage.setItem('sawtak.rated', '1'); } catch (e) {}
      $('rateBody').value = '';
      state.rating = 0;
      paintStars();
      hideToast();

      if (j.held) { rateMsg(t('rateHeld')); return; }
      rateMsg(t('rateThanks'));
      if (j.comment && j.comment.body) {
        $('wallEmpty').hidden = true;
        $('wall').insertBefore(renderComment(j.comment), $('wall').firstChild);
      }
      refreshStats();
    }).catch(function () {
      btn.disabled = false;
      rateMsg(t('rateFailed'), true);
    });
  }

  function refreshStats() {
    apiFetch('/api/hello').then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.stats) paintAvg(j.stats);
    }).catch(function () {});
  }

  function paintAvg(stats) {
    var el = $('avg');
    if (!stats || !stats.count) { el.textContent = t('rateNone'); return; }
    el.textContent = t('rateAvg').replace('{n}', stats.avg).replace('{c}', stats.count);
  }

  function relTime(iso) {
    var then = new Date(iso).getTime();
    if (!then) return '';
    var secs = Math.max(0, Math.round((Date.now() - then) / 1000));
    var ar = state.lang === 'ar';
    if (secs < 60) return ar ? 'دلوقتي' : 'just now';
    if (secs < 3600) {
      var m = Math.floor(secs / 60);
      return ar ? 'من ' + m + ' دقيقة' : m + 'm ago';
    }
    if (secs < 86400) {
      var h = Math.floor(secs / 3600);
      return ar ? 'من ' + h + ' ساعة' : h + 'h ago';
    }
    var d = Math.floor(secs / 86400);
    if (d < 30) return ar ? 'من ' + d + ' يوم' : d + 'd ago';
    var dt = new Date(iso);
    return dt.getDate() + '/' + (dt.getMonth() + 1) + '/' + dt.getFullYear();
  }

  function renderComment(c) {
    var li = document.createElement('li');

    var top = document.createElement('div');
    top.className = 'top';

    var st = document.createElement('span');
    st.className = 'st';
    st.textContent = c.stars ? new Array(c.stars + 1).join('★') : '';
    top.appendChild(st);

    var who = document.createElement('span');
    who.textContent = t('wallAnonymous');
    top.appendChild(who);

    var when = document.createElement('span');
    when.textContent = relTime(c.at);
    top.appendChild(when);

    li.appendChild(top);

    if (c.body) {
      var txt = document.createElement('div');
      txt.className = 'txt';
      txt.textContent = c.body;
      li.appendChild(txt);
    }

    var rep = document.createElement('button');
    rep.type = 'button';
    rep.className = 'rep';
    rep.textContent = t('wallReport');
    rep.addEventListener('click', function () {
      rep.disabled = true;
      rep.textContent = t('wallReported');
      apiFetch('/api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: c.id })
      }).catch(function () {});
    });
    li.appendChild(rep);

    return li;
  }

  function appendWall(list) {
    var wall = $('wall');
    for (var i = 0; i < list.length; i++) wall.appendChild(renderComment(list[i]));
  }

  function loadWall() {
    apiFetch('/api/hello').then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.ok) throw new Error('bad');
      paintAvg(j.stats);
      appendWall(j.comments || []);
      state.cursor = j.next;
      $('wallEmpty').hidden = (j.comments || []).length > 0;
      $('wallMore').hidden = !j.next;
    }).catch(function () {
      $('wallEmpty').hidden = false;
      $('wallEmpty').textContent = t('wallOffline');
    });
  }

  function loadMore() {
    if (!state.cursor) return;
    var btn = $('wallMore');
    btn.disabled = true;
    fetch('/api/wall?before=' + state.cursor).then(function (r) { return r.json(); }).then(function (j) {
      btn.disabled = false;
      if (!j || !j.ok) return;
      appendWall(j.comments || []);
      state.cursor = j.next;
      $('wallMore').hidden = !j.next;
    }).catch(function () { btn.disabled = false; });
  }

  /* ---------------- the nudge to rate ---------------- */

  var toastTimer = 0;

  function maybeToast() {
    if (state.rated) return;
    try { if (localStorage.getItem('sawtak.rated') === '1') return; } catch (e) {}
    var el = $('toast');
    if (!el.hidden) return;
    $('toastText').textContent = t('toastRateTitle');
    $('toastCta').textContent = t('toastRateCta');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 12000);
  }

  function hideToast() {
    $('toast').hidden = true;
    clearTimeout(toastTimer);
  }

  /* ---------------- wiring ---------------- */

  function bind() {
    var mic = $('mic');

    mic.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      beginListening();
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
      mic.addEventListener(ev, function () { endListening(); });
    });
    mic.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    // Keyboard: hold space or enter while the button has focus.
    mic.addEventListener('keydown', function (e) {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        beginListening();
      }
    });
    mic.addEventListener('keyup', function (e) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); endListening(); }
    });

    $('langBtn').addEventListener('click', function () {
      setLang(state.lang === 'ar' ? 'en' : 'ar', true);
    });

    $('textSend').addEventListener('click', function () {
      var v = $('textCmd').value.trim();
      if (!v) return;
      $('textCmd').value = '';
      handleText(v);
    });
    $('textCmd').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); $('textSend').click(); }
    });

    $('copyBtn').addEventListener('click', function () {
      var box = $('dict');
      box.select();
      var done = function () { setStatus(t('copied')); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(box.value).then(done, function () { document.execCommand('copy'); done(); });
      } else {
        document.execCommand('copy');
        done();
      }
    });

    $('clearBtn').addEventListener('click', function () {
      $('dict').value = '';
      $('dictCard').hidden = true;
      setStatus('');
    });

    $('micTestStop').addEventListener('click', stopMicTest);

    var stars = $('starRow').querySelectorAll('.star');
    for (var i = 0; i < stars.length; i++) {
      stars[i].addEventListener('click', function () {
        state.rating = Number(this.getAttribute('data-v'));
        paintStars();
      });
    }

    $('rateSend').addEventListener('click', submitRating);
    $('wallMore').addEventListener('click', loadMore);

    $('toastCta').addEventListener('click', function () {
      hideToast();
      $('rateCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('starRow').querySelector('.star').focus();
    });
  }

  function boot() {
    var saved = 'ar';
    try { saved = localStorage.getItem('sawtak.lang') || 'ar'; } catch (e) {}
    state.lang = saved === 'en' ? 'en' : 'ar';

    fetch('strings.json').then(function (r) { return r.json(); }).then(function (j) {
      state.strings = j;
    }).catch(function () { state.strings = {}; }).then(function () {
      applyLang();

      speech = VoxSpeech.create({
        onStart: function () { setStatus(t('listening')); },
        onInterim: function (text) { showHeard(text); },
        onFinal: function (text) { stopUi(); handleText(text); },
        onError: onSpeechError,
        onEnd: function (hadFinal) {
          stopUi();
          if (!hadFinal && $('status').textContent === t('listening')) setStatus(t('noSpeech'), 'warn');
        }
      });

      if (!VoxSpeech.supported()) showUnsupported();

      bind();
      loadWall();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
