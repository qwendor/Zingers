/* ZINGERS! shared helpers: escaping, player faces, sound effects, voice and music. */
(function () {
  "use strict";

  var COLORS = ["#ff4d6d", "#ffb703", "#3ddc97", "#4cc9f0", "#b388ff", "#ff7b00", "#f72585", "#80ed99", "#00b4d8", "#ffd6a5", "#e9ff70", "#ff99c8"];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* A face is {c: colour index, b: body, e: eyes, m: mouth, h: hat}. Everything is drawn here, no images. */
  function randomFace(colorIdx) {
    return { c: colorIdx == null ? (Math.random() * COLORS.length) | 0 : colorIdx, b: (Math.random() * 4) | 0, e: (Math.random() * 6) | 0, m: (Math.random() * 6) | 0, h: (Math.random() * 6) | 0 };
  }
  function faceSVG(f, extraClass) {
    f = f || { c: 0, b: 0, e: 0, m: 0, h: 0 };
    var col = COLORS[f.c % COLORS.length];
    var body = [
      '<circle cx="50" cy="56" r="36"/>',
      '<rect x="15" y="22" width="70" height="70" rx="22"/>',
      '<path d="M50 14 C82 14 90 44 88 64 C86 86 70 94 50 94 C30 94 14 86 12 64 C10 44 18 14 50 14Z"/>',
      '<path d="M18 40 Q20 18 50 18 Q80 18 82 40 L86 84 Q50 98 14 84Z"/>'
    ][f.b % 4];
    var eyes = [
      '<circle cx="38" cy="50" r="7" fill="#fff"/><circle cx="62" cy="50" r="7" fill="#fff"/><circle cx="39" cy="51" r="3.5" fill="#111"/><circle cx="63" cy="51" r="3.5" fill="#111"/>',
      '<path d="M30 50 Q38 42 46 50" stroke="#111" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M54 50 Q62 42 70 50" stroke="#111" stroke-width="4" fill="none" stroke-linecap="round"/>',
      '<rect x="26" y="42" width="48" height="14" rx="5" fill="#111"/><rect x="30" y="45" width="12" height="4" rx="2" fill="#fff" opacity=".5"/>',
      '<circle cx="50" cy="48" r="12" fill="#fff"/><circle cx="52" cy="49" r="5" fill="#111"/>',
      '<circle cx="37" cy="50" r="9" fill="#fff"/><circle cx="63" cy="50" r="5" fill="#fff"/><circle cx="38" cy="52" r="4" fill="#111"/><circle cx="63" cy="51" r="2.5" fill="#111"/>',
      '<path d="M31 45 L45 53 M45 45 L31 53 M55 45 L69 53 M69 45 L55 53" stroke="#111" stroke-width="4" stroke-linecap="round"/>'
    ][f.e % 6];
    var mouth = [
      '<path d="M36 68 Q50 82 64 68" stroke="#111" stroke-width="4" fill="none" stroke-linecap="round"/>',
      '<path d="M34 66 Q50 88 66 66Z" fill="#111"/><path d="M42 74 Q50 80 58 74" fill="#ff6b8a"/>',
      '<ellipse cx="50" cy="72" rx="7" ry="9" fill="#111"/>',
      '<path d="M36 72 L64 72" stroke="#111" stroke-width="4" stroke-linecap="round"/>',
      '<path d="M36 70 Q43 64 50 70 Q57 76 64 70" stroke="#111" stroke-width="4" fill="none" stroke-linecap="round"/>',
      '<path d="M38 66 L62 66 L58 76 L42 76Z" fill="#111"/><rect x="44" y="66" width="5" height="5" fill="#fff"/><rect x="51" y="66" width="5" height="5" fill="#fff"/>'
    ][f.m % 6];
    var hat = [
      "",
      '<path d="M30 24 L50 -2 L70 24Z" fill="#ffd60a" stroke="#111" stroke-width="3"/><circle cx="50" cy="-2" r="5" fill="#ff4d6d"/>',
      '<rect x="28" y="2" width="44" height="22" rx="3" fill="#111"/><rect x="20" y="20" width="60" height="7" rx="3" fill="#111"/>',
      '<path d="M50 20 L50 4" stroke="#111" stroke-width="3"/><circle cx="50" cy="3" r="6" fill="#ffd60a" stroke="#111" stroke-width="2"/>',
      '<path d="M26 26 L20 6 L38 20Z M74 26 L80 6 L62 20Z" fill="#fff" stroke="#111" stroke-width="3" stroke-linejoin="round"/>',
      '<path d="M36 22 Q50 2 64 22 Q50 14 36 22Z" fill="#111"/><path d="M58 16 Q76 14 82 24" stroke="#111" stroke-width="5" fill="none" stroke-linecap="round"/>'
    ][f.h % 6];
    return '<svg class="face ' + (extraClass || "") + '" viewBox="0 -8 100 108" aria-hidden="true">' +
      '<g fill="' + col + '" stroke="#111" stroke-width="3">' + body + "</g>" + eyes + mouth + hat + "</svg>";
  }

  /* ---------------- sound ---------------- */
  var ctx = null, master = null, sfxOn = true;
  function ac() {
    if (!ctx) {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C(); master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  function tone(freq, dur, type, vol, when, slideTo) {
    var c = ac(); if (!c || !sfxOn) return;
    var t = c.currentTime + (when || 0);
    var o = c.createOscillator(), g = c.createGain();
    o.type = type || "sine"; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.3, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
  var SFX = {
    pop: function () { tone(520, 0.12, "triangle", 0.35, 0, 900); },
    join: function () { tone(660, 0.1, "square", 0.15); tone(990, 0.16, "square", 0.15, 0.08); },
    tick: function () { tone(1200, 0.05, "square", 0.08); },
    whoosh: function () { tone(200, 0.35, "sawtooth", 0.08, 0, 1400); },
    ding: function () { tone(880, 0.4, "sine", 0.3); tone(1320, 0.5, "sine", 0.2, 0.06); },
    buzz: function () { tone(110, 0.45, "sawtooth", 0.25); tone(116, 0.45, "sawtooth", 0.2); },
    vote: function () { tone(740, 0.08, "triangle", 0.25); },
    fanfare: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.35, "square", 0.14, i * 0.12); }); tone(1047, 0.9, "triangle", 0.2, 0.5); },
    zing: function () { tone(400, 0.25, "sawtooth", 0.18, 0, 2400); tone(2000, 0.5, "triangle", 0.2, 0.2, 3000); },
    drum: function () { for (var i = 0; i < 10; i++) tone(90 + Math.random() * 30, 0.08, "triangle", 0.25, i * 0.07); }
  };

  /* Voice: the browser's own text-to-speech reads prompts out on the big screen. */
  var voiceOn = true, voice = null;
  function pickVoice() {
    if (!window.speechSynthesis) return;
    var vs = speechSynthesis.getVoices() || [];
    var pref = ["Google US English", "Samantha", "Microsoft Aria", "Microsoft Guy", "Daniel", "Alex"];
    for (var i = 0; i < pref.length && !voice; i++) for (var j = 0; j < vs.length; j++) if (vs[j].name.indexOf(pref[i]) === 0) { voice = vs[j]; break; }
    if (!voice) for (var k = 0; k < vs.length; k++) if (/^en/i.test(vs[k].lang)) { voice = vs[k]; break; }
  }
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function say(text, opts) {
    if (!voiceOn || !window.speechSynthesis || !text) return;
    try {
      if (!(opts && opts.queue)) speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(String(text).replace(/_{2,}/g, "blank"));
      if (voice) u.voice = voice;
      u.rate = 1.05; u.pitch = 1.05; u.volume = 1;
      speechSynthesis.speak(u);
    } catch (e) {}
  }

  /* Music: a small synthesized lounge loop. Quiet, and ducks while the voice is talking. */
  var musicOn = false, musicGain = null, musicTimer = 0, step = 0;
  var CHORDS = [[220, 277.2, 329.6], [196, 246.9, 293.7], [174.6, 220, 261.6], [196, 246.9, 311.1]];
  var BASS = [110, 98, 87.3, 98];
  function musicTick() {
    var c = ac(); if (!c || !musicOn) return;
    var t = c.currentTime + 0.05, bar = Math.floor(step / 8) % 4, beat = step % 8;
    var duck = (window.speechSynthesis && speechSynthesis.speaking) ? 0.35 : 1;
    musicGain.gain.setTargetAtTime(0.18 * duck, t, 0.2);
    function note(f, d, type, v) {
      var o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(musicGain); o.start(t); o.stop(t + d + 0.05);
    }
    if (beat === 0 || beat === 3 || beat === 6) note(BASS[bar], 0.32, "triangle", 0.7);
    if (beat === 2 || beat === 6) CHORDS[bar].forEach(function (f) { note(f * 2, 0.22, "sine", 0.18); });
    if (beat % 2 === 1) note(6000 + Math.random() * 1500, 0.03, "square", 0.025);
    step++;
  }
  function setMusic(on) {
    musicOn = !!on;
    var c = ac(); if (!c) return;
    if (!musicGain) { musicGain = c.createGain(); musicGain.gain.value = 0.18; musicGain.connect(master); }
    clearInterval(musicTimer);
    if (musicOn) musicTimer = setInterval(musicTick, 190);
  }

  function confetti(n) {
    var layer = document.createElement("div");
    layer.className = "confetti";
    for (var i = 0; i < (n || 120); i++) {
      var p = document.createElement("i");
      p.style.left = Math.random() * 100 + "%";
      p.style.background = COLORS[(Math.random() * COLORS.length) | 0];
      p.style.animationDelay = Math.random() * 0.8 + "s";
      p.style.animationDuration = 2.2 + Math.random() * 1.8 + "s";
      p.style.transform = "rotate(" + Math.random() * 360 + "deg)";
      layer.appendChild(p);
    }
    document.body.appendChild(layer);
    setTimeout(function () { layer.remove(); }, 5000);
  }

  window.UI = {
    COLORS: COLORS, esc: esc, faceSVG: faceSVG, randomFace: randomFace, SFX: SFX, say: say, confetti: confetti, unlock: ac,
    setSfx: function (on) { sfxOn = !!on; }, sfxOn: function () { return sfxOn; },
    setVoice: function (on) { voiceOn = !!on; if (!on && window.speechSynthesis) speechSynthesis.cancel(); }, voiceOn: function () { return voiceOn; },
    setMusic: setMusic, musicOn: function () { return musicOn; }
  };
})();
