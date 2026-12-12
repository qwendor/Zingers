/* ZINGERS! phone controller. Shows whatever the big screen says to show, and sends back
   answers, votes and button presses. Identity lives in localStorage, so a phone that locks,
   reloads or drops off the Wi-Fi comes back as the same player with the same score. */
(function () {
  "use strict";

  var U = window.UI, esc = U.esc, qs = new URLSearchParams(location.search);
  var SLOT = (qs.get("slot") || "").replace(/[^a-z0-9]/gi, "");
  var KEY = "zg_" + (SLOT ? SLOT + "_" : "");
  var AUTO = qs.has("autoplay");
  var SAVES = window.ZG_PROMPTS.saves;

  var net = null, root = null, view = null, viewKey = "", code = "", name = "", outbox = [], deadline = 0, timerIv = 0, autoT = 0;
  var $ = function (id) { return document.getElementById(id); };

  function store(k, v) { try { if (v == null) localStorage.removeItem(KEY + k); else localStorage.setItem(KEY + k, typeof v === "string" ? v : JSON.stringify(v)); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(KEY + k); } catch (e) { return null; } }
  function pid() {
    var p = load("pid");
    if (!p) { p = "p" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); store("pid", p); }
    return p;
  }

  /* ---------------- join screen ---------------- */
  function showJoin(err) {
    document.body.className = "phone landing";
    var pre = NET.cleanCode(qs.get("code") || ""), last = load("name") || "";
    root.innerHTML =
      '<div class="land"><div class="logo big">ZINGERS<span>!</span></div>' +
      '<p class="tag">The party game where your phone is the controller and your friends are the judges.</p>' +
      '<form id="joinForm" autocomplete="off">' +
      '<label>Room code<input id="code" maxlength="4" placeholder="ABCD" autocapitalize="characters" spellcheck="false" value="' + esc(pre) + '"></label>' +
      '<label>Your name<input id="name" maxlength="12" placeholder="Name" value="' + esc(last) + '"></label>' +
      '<div class="err" id="err">' + esc(err || "") + '</div><button class="btn big" type="submit">Play</button></form>' +
      '<div class="hostcta">On the TV or laptop? <button class="link" id="hostBtn" type="button">Host a game on this screen</button></div>' +
      '<details class="how"><summary>How to play</summary><ol><li>Open this site on a TV or laptop and hit <b>Host a game</b>.</li>' +
      "<li>Everyone else goes to this site on their phone and types the 4-letter code.</li><li>You get prompts on your phone. Write the funniest answer you can.</li>" +
      "<li>Four answers go up on the big screen per prompt and everyone votes for the funniest. Sweep every vote for a <b>ZINGER</b>.</li><li>3 to 20 players, and anyone after that joins the audience and votes.</li></ol></details></div>";
    var c = $("code");
    c.addEventListener("input", function () { c.value = NET.cleanCode(c.value); });
    $("joinForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var cc = NET.cleanCode($("code").value), nn = $("name").value.trim();
      if (cc.length !== 4) { $("err").textContent = "Room codes are 4 letters."; return; }
      if (!nn) { $("err").textContent = "Pick a name."; $("name").focus(); return; }
      connect(cc, nn);
    });
    $("hostBtn").addEventListener("click", function () { window.ZG_APP.goHost(); });
    if (!pre) c.focus(); else if (!last) $("name").focus();
  }

  /* ---------------- connection ---------------- */
  function connect(cc, nn, silent) {
    code = cc; name = nn.slice(0, 12);
    store("name", name);
    store("session", { code: code, name: name, at: Date.now() });
    document.body.className = "phone";
    root.innerHTML = '<div class="phonetop" id="top"></div><div class="screen" id="screen"></div><div class="netbar" id="netbar"></div>';
    msgScreen("Connecting...", "Finding room " + code + ".");
    if (net) net.destroy();
    net = NET.join(code, {
      onOpen: function () {
        $("netbar").className = "netbar";
        net.send({ t: "join", pid: pid(), name: name });
        var q = outbox; outbox = [];
        q.forEach(send);
      },
      onMsg: function (m) { if (m.t === "view" && m.view) show(m.view); },
      onDrop: function () { $("netbar").className = "netbar on"; $("netbar").textContent = "Reconnecting..."; },
      onNoRoom: function () { store("session", null); net = null; showJoin(silent ? "" : "No game with the code " + code + ". Check the big screen."); },
      onGiveUp: function () { msgScreen("Lost the connection", "Check your signal, then reload this page to jump back in."); }
    });
  }
  function send(m) { if (!net || !net.send(m)) outbox.push(m); }

  /* ---------------- screens ---------------- */
  function top() {
    var t = $("top"); if (!t || !view) return;
    t.innerHTML = (view.face ? U.faceSVG(view.face, "mini") : "") + '<span class="me">' + esc(view.name || name) + "</span>" +
      (view.aud ? '<span class="tagaud">audience</span>' : '<span class="pts">' + (view.score || 0) + " pts</span>") +
      '<span class="rc">' + esc(code) + '</span><button class="leave" id="leave" title="Leave this room">Leave</button>';
    $("leave").onclick = function () { if (confirm("Leave this game?")) { if (net) net.destroy(); net = null; store("session", null); viewKey = ""; view = null; showJoin(); } };
  }
  function msgScreen(title, text, mood) {
    var s = $("screen"); if (!s) return;
    s.innerHTML = '<div class="msg ' + (mood || "") + '">' + (view && view.face ? U.faceSVG(view.face, "bigface") : "") + "<h2>" + esc(title) + "</h2><p>" + esc(text || "") + "</p></div>";
  }

  function keyFor(v) {
    if (v.v === "write") return "w:" + v.items.map(function (i) { return i.id; }).join(",");
    if (v.v === "vote") return "v:" + v.id;
    if (v.v === "lobby") return "l:" + v.vip + v.canStart + v.n + JSON.stringify(v.face) + v.name;
    return v.v + ":" + (v.title || "") + (v.text || "") + (v.vip || "") + (v.place || "") + JSON.stringify(v.face || "");
  }

  function show(v) {
    view = v;
    top();
    if (v.left != null) { deadline = Date.now() + v.left * 1000; startTimer(); } else { deadline = 0; }
    var k = keyFor(v);
    if (k === viewKey) return;
    viewKey = k;
    clearTimeout(autoT);
    var s = $("screen");
    if (v.v === "lobby") {
      var vipBox = v.vip
        ? (v.canStart ? '<button class="btn big go" id="startBtn">Everybody\'s in, start!</button><p class="small">You\'re the VIP. Start when the whole crew has joined.</p>'
                      : '<div class="note">You\'re the VIP. Waiting for at least ' + v.need + " players (" + v.n + "/" + v.need + ").</div>")
        : '<div class="note">Waiting for <b>' + esc(v.vipName || "the VIP") + "</b> to start the game.</div>";
      s.innerHTML = '<div class="msg lobbyp">' + U.faceSVG(v.face, "bigface") + "<h2>You're in, " + esc(v.name) + '!</h2><button class="btn ghost" id="reroll">Shuffle my look</button>' + vipBox + "</div>";
      $("reroll").onclick = function () { send({ t: "reroll" }); };
      if ($("startBtn")) $("startBtn").onclick = function () { send({ t: "start" }); this.disabled = true; this.textContent = "Starting..."; };
      if (AUTO && v.vip && v.canStart && qs.get("autostart")) autoT = setTimeout(function () { send({ t: "start" }); }, 2500);
    } else if (v.v === "write") {
      var it = v.items[0];
      s.innerHTML = '<div class="write"><div class="row"><span class="count">' + (v.final ? "Final prompt" : v.items.length + " prompt" + (v.items.length > 1 ? "s" : "") + " left") + '</span><span class="ptimer" id="ptimer"></span></div>' +
        '<div class="pprompt">' + esc(it.prompt) + "</div>" +
        '<textarea id="ans" maxlength="' + v.max + '" rows="3" placeholder="Type something funny..."></textarea>' +
        '<div class="row"><span class="small" id="cc">0/' + v.max + '</span><button class="btn ghost small" id="bail" type="button">Bail me out</button></div>' +
        '<button class="btn big" id="sendBtn">Send it</button></div>';
      var ta = $("ans");
      ta.addEventListener("input", function () { $("cc").textContent = ta.value.length + "/" + v.max; });
      ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("sendBtn").click(); } });
      var bails = 0;
      $("bail").onclick = function () { ta.value = SAVES[(v.seed != null ? v.seed + (v.items.length - 1) * 29 + 17 * bails++ : (Math.random() * SAVES.length) | 0) % SAVES.length]; ta.dispatchEvent(new Event("input")); ta.focus(); };
      $("sendBtn").onclick = function () {
        var t = ta.value.trim(); if (!t) { ta.focus(); ta.classList.add("shake"); setTimeout(function () { ta.classList.remove("shake"); }, 400); return; }
        send({ t: "answer", id: it.id, text: t });
        this.disabled = true; this.textContent = "Sent!";
      };
      if (!AUTO) setTimeout(function () { try { ta.focus(); } catch (e) {} }, 50);
      else autoT = setTimeout(function () { $("bail").click(); $("sendBtn").click(); }, 800 + Math.random() * 1500);
    } else if (v.v === "vote") {
      s.innerHTML = '<div class="vote"><div class="row"><span class="count">' + (v.final ? "Pick your favorite" : "Which is funniest?") + '</span><span class="ptimer" id="ptimer"></span></div>' +
        '<div class="pprompt small">' + esc(v.prompt) + '</div><div class="opts">' +
        v.opts.map(function (o, i) { return '<button class="opt" data-id="' + esc(o.id) + '"><span class="n">' + (o.tag || (v.final ? i + 1 : String.fromCharCode(65 + i))) + "</span>" + esc(o.text) + "</button>"; }).join("") + "</div></div>";
      Array.prototype.forEach.call(s.querySelectorAll(".opt"), function (b) {
        b.onclick = function () {
          send({ t: "vote", id: v.id, choice: b.getAttribute("data-id") });
          Array.prototype.forEach.call(s.querySelectorAll(".opt"), function (x) { x.disabled = true; x.classList.toggle("picked", x === b); });
        };
      });
      if (AUTO) autoT = setTimeout(function () { var o = s.querySelectorAll(".opt"); if (o.length) o[(Math.random() * o.length) | 0].click(); }, 700 + Math.random() * 1500);
    } else if (v.v === "end") {
      var head = v.won ? "You won!" : v.place ? "You placed #" + v.place + " of " + v.total : "Game over";
      s.innerHTML = '<div class="msg ' + (v.won ? "good" : "") + '">' + (v.face ? U.faceSVG(v.face, "bigface") : "") + "<h2>" + esc(head) + "</h2><p>" + (v.score || 0) + " points</p>" +
        (v.vip ? '<button class="btn big go" id="againBtn">Play again</button><button class="btn ghost" id="newBtn">New crew</button>' : '<p class="small">The VIP can start another game.</p>') + "</div>";
      if (v.won) U.confetti(80);
      if ($("againBtn")) { $("againBtn").onclick = function () { send({ t: "again" }); }; $("newBtn").onclick = function () { send({ t: "newcrew" }); }; }
    } else if (v.v === "gone") {
      store("session", null);
      showJoin("You're not in that room anymore.");
    } else {
      msgScreen(v.title, v.text, v.mood);
    }
    if (navigator.vibrate && (v.v === "write" || v.v === "vote")) try { navigator.vibrate(60); } catch (e) {}
    tickTimer();
  }

  function startTimer() { clearInterval(timerIv); timerIv = setInterval(tickTimer, 250); }
  function tickTimer() {
    var el = $("ptimer"); if (!el) return;
    var s = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    el.textContent = deadline ? s + "s" : "";
    el.className = "ptimer" + (s <= 10 ? " urgent" : "");
  }

  function start(r) {
    root = r;
    var sess = null;
    try { sess = JSON.parse(load("session") || "null"); } catch (e) {}
    var qcode = NET.cleanCode(qs.get("code") || "");
    if (qs.get("name") && qcode.length === 4 && qs.has("auto")) { connect(qcode, qs.get("name")); return; }
    if (sess && sess.code && Date.now() - sess.at < 3 * 3600 * 1000 && (!qcode || qcode === sess.code)) { connect(sess.code, sess.name, true); return; }
    showJoin();
  }

  window.ZG_PLAYER = { start: start, state: function () { return view; }, send: send };
})();
