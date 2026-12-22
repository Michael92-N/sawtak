/* speech.js — the only part that touches the microphone.
   Wraps the browser's built-in recogniser so the rest of the page never has to. */
(function (root) {
  'use strict';

  var SR = root.SpeechRecognition || root.webkitSpeechRecognition;

  function create(opts) {
    var rec = null;
    var active = false;
    var gotFinal = false;

    function start(langCode) {
      if (!SR) { opts.onError('unsupported'); return; }
      if (active) return;

      rec = new SR();
      rec.lang = langCode;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      gotFinal = false;

      rec.onstart = function () { active = true; opts.onStart(); };

      rec.onresult = function (e) {
        var interim = '', final = '', conf = 0;
        for (var i = e.resultIndex; i < e.results.length; i++) {
          var r = e.results[i];
          if (r.isFinal) {
            final += r[0].transcript;
            conf = r[0].confidence;
          } else {
            interim += r[0].transcript;
          }
        }
        if (final) {
          gotFinal = true;
          opts.onFinal(final.trim(), conf);
        } else if (interim) {
          opts.onInterim(interim.trim());
        }
      };

      rec.onerror = function (e) {
        active = false;
        opts.onError(e.error || 'error');
      };

      rec.onend = function () {
        active = false;
        opts.onEnd(gotFinal);
      };

      try {
        rec.start();
      } catch (err) {
        active = false;
        opts.onError('start-failed');
      }
    }

    function stop() {
      if (rec && active) { try { rec.stop(); } catch (e) {} }
    }

    function abort() {
      if (rec) { try { rec.abort(); } catch (e) {} }
    }

    return { start: start, stop: stop, abort: abort, isActive: function () { return active; } };
  }

  root.VoxSpeech = {
    create: create,
    supported: function () { return !!SR; }
  };
})(typeof self !== 'undefined' ? self : this);
