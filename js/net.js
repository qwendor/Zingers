/* ZINGERS! networking.
   Every message goes phone -> relay -> big screen and back over plain WebSockets on port 443,
   so it works on campus Wi-Fi, home Wi-Fi and cellular alike (no peer-to-peer, nothing blocked).
   The relay is the Cloudflare Worker from the trivia project (one Durable Object per room).
   Zingers rooms live under the prefix "ZG" so they can never collide with trivia's 4-letter rooms.

     NET.host(code, cb) -> { code, send(pid,msg), broadcast(msg), isConnected(pid), isUp(), destroy() }
        cb: onReady(code), onLink(up), onJoin(msg) -> pid, onJoined(pid,msg), onMsg(pid,msg), onLeave(pid), onTaken()
     NET.join(code, cb) -> { send(msg), isOpen(), destroy() }
        cb: onOpen(), onMsg(msg), onDrop(), onNoRoom(), onGiveUp()

   Both sides ping every few seconds and reconnect on their own when the pongs stop, because a
   phone that locks or switches networks does not always close its socket cleanly. */
(function () {
  "use strict";

  var ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // letters only, no I or O
  var PREFIX = "ZG";
  var PING_MS = 5000;
  var PONG_TIMEOUT = 16000;
  var qs = new URLSearchParams(location.search);
  var RELAY = (qs.get("relay") || "wss://shrmtrivia-relay.coopermeidinger1.workers.dev").replace(/\/$/, "");

  function makeCode() {
    var s = "";
    for (var i = 0; i < 4; i++) s += ALPHA[(Math.random() * ALPHA.length) | 0];
    return s;
  }
  function cleanCode(c) { return String(c || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4); }
  function roomUrl(code, role) { return RELAY + "/room/" + PREFIX + cleanCode(code) + "?role=" + role; }
  function parse(data) { try { var m = JSON.parse(data); return m && typeof m === "object" ? m : null; } catch (e) { return null; } }

  function heartbeat(getWs, onDead) {
    var lastPong = Date.now();
    var iv = setInterval(function () {
      var ws = getWs();
      if (!ws || ws.readyState !== 1) return;
      if (Date.now() - lastPong > PONG_TIMEOUT) { try { ws.close(); } catch (e) {} onDead(); return; }
      try { ws.send('{"t":"ping"}'); } catch (e) {}
    }, PING_MS);
    return { pong: function () { lastPong = Date.now(); }, reset: function () { lastPong = Date.now(); }, stop: function () { clearInterval(iv); } };
  }

  /* ---------------- HOST (the big screen) ---------------- */
  function host(code, cb) {
    var ws = null, roomCode = cleanCode(code) || makeCode(), dead = false, readyOnce = false, retryT = 0, attempts = 0, up = false;
    var cidToPid = {}, pidToCid = {};
    var hb = heartbeat(function () { return ws; }, function () { linkDown(); });

    function linkDown() { if (!up) return; up = false; cb.onLink && cb.onLink(false); }
    function boot() {
      if (dead) return;
      var sock;
      try { sock = new WebSocket(roomUrl(roomCode, "host")); } catch (e) { schedule(); return; }
      ws = sock;
      sock.onmessage = function (ev) {
        if (sock !== ws) return;
        var env = parse(ev.data); if (!env) return;
        if (env.t === "pong") { hb.pong(); return; }
        if (env.t === "_ready") {
          attempts = 0; up = true; hb.reset();
          if (!readyOnce) { readyOnce = true; cb.onReady && cb.onReady(roomCode); }
          cb.onLink && cb.onLink(true);
          return;
        }
        if (env.t === "_close") {
          var gone = cidToPid[env.from];
          if (gone) {
            delete cidToPid[env.from];
            if (pidToCid[gone] === env.from) { delete pidToCid[gone]; cb.onLeave && cb.onLeave(gone); }
          }
          return;
        }
        if (!env.from || !env.msg || typeof env.msg !== "object") return;
        var msg = env.msg;
        if (msg.t === "join") {
          var pid = cb.onJoin ? cb.onJoin(msg) : null;
          if (!pid) return;
          var oldCid = pidToCid[pid];
          if (oldCid && oldCid !== env.from) delete cidToPid[oldCid];
          cidToPid[env.from] = pid; pidToCid[pid] = env.from;
          cb.onJoined && cb.onJoined(pid, msg);
          return;
        }
        var bound = cidToPid[env.from];
        if (!bound || msg.t === "ping") return;
        cb.onMsg && cb.onMsg(bound, msg);
      };
      sock.onclose = function (ev) {
        if (sock !== ws) return;
        linkDown();
        if (ev && ev.code === 4000) { dead = true; hb.stop(); cb.onTaken && cb.onTaken(); return; }
        if (!dead) schedule();
      };
      sock.onerror = function () {};
    }
    function schedule() {
      attempts++;
      clearTimeout(retryT);
      retryT = setTimeout(boot, Math.min(500 + attempts * 500, 4000));
    }
    boot();

    return {
      get code() { return roomCode; },
      isConnected: function (pid) { return !!pidToCid[pid]; },
      isUp: function () { return up; },
      send: function (pid, msg) {
        var cid = pidToCid[pid];
        if (!cid || !ws || ws.readyState !== 1) return false;
        try { ws.send(JSON.stringify({ to: cid, msg: msg })); return true; } catch (e) { return false; }
      },
      broadcast: function (msg) {
        if (!ws || ws.readyState !== 1) return;
        try { ws.send(JSON.stringify({ to: "*", msg: msg })); } catch (e) {}
      },
      destroy: function () { dead = true; hb.stop(); clearTimeout(retryT); try { ws.close(); } catch (e) {} }
    };
  }

  /* ---------------- PLAYER (a phone) ---------------- */
  function join(code, cb) {
    var ws = null, dead = false, attempts = 0, retryT = 0, open = false;
    var target = roomUrl(code, "player");
    var hb = heartbeat(function () { return ws; }, function () { fail(); });

    function fail() {
      if (dead) return;
      var was = open; open = false;
      if (was) cb.onDrop && cb.onDrop();
      schedule();
    }
    function schedule() {
      if (dead) return;
      attempts++;
      if (attempts > 120) { cb.onGiveUp && cb.onGiveUp(); return; }
      clearTimeout(retryT);
      retryT = setTimeout(boot, Math.min(600 + attempts * 400, 4000));
    }
    function boot() {
      if (dead) return;
      try { if (ws) { ws.onclose = null; ws.close(); } } catch (e) {}
      var sock;
      try { sock = new WebSocket(target); } catch (e) { schedule(); return; }
      ws = sock;
      var guard = setTimeout(function () { if (!open && sock === ws) { try { sock.close(); } catch (e) {} } }, 10000);
      sock.onmessage = function (ev) {
        if (sock !== ws) return;
        var m = parse(ev.data); if (!m) return;
        if (m.t === "pong") { hb.pong(); return; }
        if (m.t === "_noroom") { clearTimeout(guard); dead = true; hb.stop(); cb.onNoRoom && cb.onNoRoom(); return; }
        if (m.t === "_hello") { clearTimeout(guard); open = true; attempts = 0; hb.reset(); cb.onOpen && cb.onOpen(); return; }
        cb.onMsg && cb.onMsg(m);
      };
      sock.onclose = function () { if (sock !== ws) return; clearTimeout(guard); if (open) fail(); else schedule(); };
      sock.onerror = function () {};
    }
    boot();

    /* Phones come back from the lock screen with a dead socket; reconnect right away. */
    function wake() { if (!dead && document.visibilityState === "visible" && !(ws && ws.readyState === 1 && open)) { clearTimeout(retryT); attempts = 0; boot(); } }
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);

    return {
      send: function (msg) {
        if (ws && ws.readyState === 1 && open) { try { ws.send(JSON.stringify(msg)); return true; } catch (e) {} }
        return false;
      },
      isOpen: function () { return !!(ws && ws.readyState === 1 && open); },
      destroy: function () { dead = true; hb.stop(); clearTimeout(retryT); try { ws.close(); } catch (e) {} }
    };
  }

  window.NET = { host: host, join: join, makeCode: makeCode, cleanCode: cleanCode, RELAY: RELAY };
})();
