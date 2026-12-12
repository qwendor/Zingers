/* ZINGERS! big screen. This tab is the game: it holds all state, runs the clock and tells every
   phone what to show. Phones only ever send answers, votes and button presses. */
(function () {
  "use strict";

  var qs = new URLSearchParams(location.search);
  var FAST = qs.has("fast");
  var T = FAST
    ? { intro: 2.5, write: 20, vote: 8, reveal: 3.5, scores: 3.5, fwrite: 20, fvote: 10 }
    : { intro: 5, write: 70, vote: 18, reveal: 5, scores: 7, fwrite: 60, fvote: 25 };
  var MAXP = 20, MINP = 3, DUEL_ROUNDS = 2;
  var P = window.ZG_PROMPTS, U = window.UI, esc = U.esc;

  var net = null, G = null, stage = null, lastKey = "", lastSec = -1, botsOn = false;
  var $ = function (id) { return document.getElementById(id); };
  function now() { return Date.now(); }
  function secsLeft() { return G.deadline ? Math.max(0, Math.ceil((G.deadline - now()) / 1000)) : 0; }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = (Math.random() * (i + 1)) | 0, t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function joinUrl() {
    var p = location.pathname.replace(/index\.html$/, "").replace(/selftest\.html$/, "").replace(/\/$/, "");
    return location.host + p;
  }

  function fresh(code) {
    return { code: code, phase: "lobby", players: [], audience: [], vip: null, round: 0, duels: [], di: 0, final: null,
      deadline: 0, used: [], fused: [], game: 0, roundStart: {}, intro: null, endInfo: null };
  }
  function save() { try { sessionStorage.setItem("zg_host", JSON.stringify({ at: now(), G: G })); } catch (e) {} }
  function restore() {
    try {
      var s = JSON.parse(sessionStorage.getItem("zg_host") || "null");
      if (s && s.G && now() - s.at < 3 * 3600 * 1000) return s.G;
    } catch (e) {}
    return null;
  }

  /* ---------------- people ---------------- */
  function findP(pid) { for (var i = 0; i < G.players.length; i++) if (G.players[i].pid === pid) return G.players[i]; return null; }
  function findA(pid) { for (var i = 0; i < G.audience.length; i++) if (G.audience[i].pid === pid) return G.audience[i]; return null; }
  function connected(list) { return list.filter(function (p) { return p.connected; }); }
  function vipPid() {
    var v = findP(G.vip);
    if (v && v.connected) return v.pid;
    var c = connected(G.players)[0];
    return c ? c.pid : (G.players[0] ? G.players[0].pid : null);
  }
  function cleanName(n) { return String(n || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 12) || "Player"; }
  function uniqueName(name, self) {
    var all = G.players.concat(G.audience), base = name, n = 2, taken;
    do {
      taken = all.some(function (p) { return p !== self && p.name.toLowerCase() === name.toLowerCase(); });
      if (taken) name = base.slice(0, 10) + n++;
    } while (taken);
    return name;
  }
  function freeColor() {
    for (var c = 0; c < U.COLORS.length; c++) if (!G.players.some(function (p) { return p.face.c === c; })) return c;
    return (Math.random() * U.COLORS.length) | 0;
  }
  function addPlayer(pid, name, bot) {
    var p = { pid: pid, name: uniqueName(cleanName(name)), face: U.randomFace(freeColor()), score: 0, connected: true, bot: !!bot, leftAt: 0 };
    G.players.push(p);
    if (!G.vip || !findP(G.vip)) G.vip = pid;
    return p;
  }

  function onJoin(msg) {
    var pid = String(msg.pid || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 24);
    if (!pid) return null;
    var p = findP(pid) || findA(pid);
    if (p) { p.connected = true; p.leftAt = 0; if (msg.name && cleanName(msg.name) !== p.name) p.name = uniqueName(cleanName(msg.name), p); return pid; }
    if (G.phase === "lobby" && G.players.length < MAXP) { addPlayer(pid, msg.name); U.SFX.join(); }
    else { G.audience.push({ pid: pid, name: uniqueName(cleanName(msg.name)), connected: true }); U.SFX.pop(); }
    return pid;
  }
  function onJoined(pid) { save(); render(); if (G.phase === "lobby" || G.phase === "end") pushAll(); else sendView(pid); }
  function onLeave(pid) {
    var p = findP(pid) || findA(pid);
    if (!p || p.bot) return;
    p.connected = false; p.leftAt = now();
    save(); render(); if (G.phase === "lobby" || G.phase === "end") pushAll(); checkProgress();
  }

  /* ---------------- messages from phones ---------------- */
  function onMsg(pid, m) {
    var p = findP(pid), a = findA(pid);
    if (!p && !a) return;
    if (m.t === "start" && G.phase === "lobby" && pid === vipPid()) startGame();
    else if (m.t === "reroll" && p && G.phase === "lobby") { p.face = U.randomFace(p.face.c); U.SFX.pop(); save(); render(); sendView(pid); }
    else if (m.t === "answer") onAnswer(pid, m);
    else if (m.t === "vote") onVote(pid, m);
    else if (m.t === "again" && G.phase === "end" && pid === vipPid()) startGame();
    else if (m.t === "newcrew" && G.phase === "end" && pid === vipPid()) toLobby();
    else if (m.t === "sync") sendView(pid);
  }

  function cleanAnswer(s, max) { return String(s || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max); }

  function onAnswer(pid, m) {
    var p = findP(pid); if (!p) return;
    if (G.phase === "write") {
      var d = G.duels.filter(function (x) { return x.id === m.id; })[0];
      if (!d || d.pids.indexOf(pid) < 0 || d.ans[pid]) return;
      var t = cleanAnswer(m.text, 60); if (!t) return;
      d.ans[pid] = t;
    } else if (G.phase === "fwrite") {
      if (!G.final || m.id !== G.final.id || G.final.ans[pid]) return;
      var f = cleanAnswer(m.text, 80); if (!f) return;
      G.final.ans[pid] = f;
    } else return;
    U.SFX.pop(); save(); sendView(pid); render(); checkProgress();
  }

  function onVote(pid, m) {
    if (G.phase === "vote") {
      var d = G.duels[G.di];
      if (!d || m.id !== d.id || d.votes[pid] || m.choice === pid || d.opts.indexOf(m.choice) < 0) return;
      d.votes[pid] = m.choice;
    } else if (G.phase === "fvote") {
      var f = G.final;
      if (!f || m.id !== f.id || f.votes[pid] || m.choice === pid || !f.ans[m.choice]) return;
      f.votes[pid] = m.choice;
    } else return;
    U.SFX.vote(); save(); sendView(pid); render(); checkProgress();
  }

  /* ---------------- flow ---------------- */
  function setPhase(phase, secs) {
    G.phase = phase;
    G.deadline = secs ? now() + secs * 1000 : 0;
    lastSec = -1;
    save(); render(true); pushAll(); bots(); checkProgress();
  }

  function startGame() {
    // Drop anyone who left the lobby, then let the audience fill any open seats.
    G.players = G.players.filter(function (p) { return p.connected; });
    while (G.players.length < MAXP && G.audience.some(function (a) { return a.connected; })) {
      var a = G.audience.filter(function (x) { return x.connected; })[0];
      G.audience.splice(G.audience.indexOf(a), 1);
      addPlayer(a.pid, a.name);
    }
    if (G.players.length < MINP) { render(); return; }
    G.players.forEach(function (p) { p.score = 0; });
    G.game++; G.round = 0; G.endInfo = null; G.final = null;
    U.unlock(); U.SFX.whoosh();
    nextRound();
  }

  function toLobby() {
    G.players.forEach(function (p) { p.score = 0; });
    G.players = G.players.filter(function (p) { return p.connected; });
    G.audience.filter(function (a) { return a.connected; }).forEach(function (a) {
      if (G.players.length < MAXP) { G.audience.splice(G.audience.indexOf(a), 1); addPlayer(a.pid, a.name); }
    });
    G.round = 0; G.duels = []; G.final = null; G.endInfo = null;
    setPhase("lobby", 0);
  }

  function nextRound() {
    G.round++;
    G.roundStart = {};
    G.players.forEach(function (p) { G.roundStart[p.pid] = p.score; });
    G.intro = G.round <= DUEL_ROUNDS ? "duel" : "final";
    setPhase("intro", T.intro);
    var line = G.intro === "final"
      ? "The final round. Everybody answers the same prompt, and every vote is worth triple."
      : G.round === 1 ? "Round one. Four of you answer each prompt, and everybody votes for the funniest."
      : "Round two. Same deal, but every vote is worth double.";
    U.say(line);
  }

  function pick(list, used) {
    var free = [];
    for (var i = 0; i < list.length; i++) if (used.indexOf(i) < 0) free.push(i);
    if (!free.length) { used.length = 0; for (var k = 0; k < list.length; k++) free.push(k); }
    var idx = free[(Math.random() * free.length) | 0];
    used.push(idx);
    return list[idx];
  }

  function groupSizes(n) {
    var k = Math.max(1, Math.round(n / 4)), out = [];
    for (var i = 0; i < k; i++) out.push(Math.floor(n / k) + (i < n % k ? 1 : 0));
    return out;
  }
  function partition(ps) {
    var out = [], at = 0;
    groupSizes(ps.length).forEach(function (sz) { out.push(ps.slice(at, at + sz)); at += sz; });
    return out;
  }
  function overlaps(x, y) { return x.pids.some(function (p) { return y.pids.indexOf(p) >= 0; }); }

  function beginWrite() {
    var ps = shuffle(G.players.slice()), n = ps.length, groups = partition(ps);
    if (n <= 8) {
      // Small crew: everyone writes two prompts. Second pass interleaves so groups mix up.
      var mixed = [];
      for (var s2 = 0; s2 < 2; s2++) for (var i2 = s2; i2 < n; i2 += 2) mixed.push(ps[i2]);
      groups = groups.concat(partition(n >= 6 ? mixed : shuffle(ps.slice())));
    }
    G.duels = groups.map(function (g, k) {
      return { id: "d" + G.game + "r" + G.round + "n" + k, prompt: pick(P.duel, G.used), pids: g.map(function (p) { return p.pid; }), ans: {}, votes: {}, opts: [], jinx: [], res: null };
    });
    // Vote order: avoid the same player being up twice in a row where possible.
    shuffle(G.duels);
    for (var i = 1; i < G.duels.length; i++) {
      if (overlaps(G.duels[i], G.duels[i - 1])) {
        for (var j = i + 1; j < G.duels.length; j++) {
          if (!overlaps(G.duels[j], G.duels[i - 1])) { var t = G.duels[i]; G.duels[i] = G.duels[j]; G.duels[j] = t; break; }
        }
      }
    }
    G.di = 0;
    setPhase("write", T.write);
    U.say("Check your phones and write something funny.");
  }

  function remainingFor(pid) {
    if (G.phase === "write") return G.duels.filter(function (d) { return d.pids.indexOf(pid) >= 0 && !d.ans[pid]; });
    if (G.phase === "fwrite") return G.final && !G.final.ans[pid] ? [G.final] : [];
    return [];
  }
  function voterList() {
    if (G.phase === "vote") {
      var d = G.duels[G.di];
      // Everybody votes, but nobody can vote for their own answer.
      return connected(G.players).concat(connected(G.audience)).filter(function (p) {
        return d.opts.some(function (o) { return o !== p.pid; });
      });
    }
    if (G.phase === "fvote") {
      var f = G.final;
      return connected(G.players).concat(connected(G.audience)).filter(function (p) {
        // Someone whose own answer is the only one up has nothing to vote for.
        return f.order.some(function (o) { return o !== p.pid; });
      });
    }
    return [];
  }

  var earlyKey = "";
  function phaseKey() { return G.phase + ":" + G.round + ":" + G.di + ":" + G.game; }
  function endEarly(ms) {
    var k = phaseKey();
    if (earlyKey === k) return;
    earlyKey = k;
    setTimeout(function () { if (phaseKey() === k) { G.deadline = 0; timeUp(); } }, ms);
  }
  function checkProgress() {
    if (G.phase === "write" || G.phase === "fwrite") {
      var waiting = connected(G.players).filter(function (p) { return remainingFor(p.pid).length; });
      if (!waiting.length && G.players.some(function (p) { return p.connected; })) endEarly(900);
    } else if (G.phase === "vote" || G.phase === "fvote") {
      var votes = G.phase === "vote" ? G.duels[G.di].votes : G.final.votes;
      var left = voterList().filter(function (p) { return !votes[p.pid]; });
      if (!left.length) endEarly(700);
    }
  }

  function timeUp() {
    if (G.phase === "intro") { if (G.intro === "final") beginFinalWrite(); else beginWrite(); }
    else if (G.phase === "write") { U.SFX.buzz(); startDuel(); }
    else if (G.phase === "vote") revealDuel();
    else if (G.phase === "reveal") { G.di++; startDuel(); }
    else if (G.phase === "scores") nextRound();
    else if (G.phase === "fwrite") { U.SFX.buzz(); beginFinalVote(); }
    else if (G.phase === "fvote") finalReveal();
    else if (G.phase === "freveal") endGame();
  }

  function norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }

  function startDuel() {
    var d = G.duels[G.di];
    if (!d) { showScores(); return; }
    var answered = d.pids.filter(function (pid) { return d.ans[pid]; });
    // Jinx: two or more people in the group wrote the same thing. Those answers sit out.
    var seen = {};
    answered.forEach(function (pid) { var k = norm(d.ans[pid]); (seen[k] = seen[k] || []).push(pid); });
    d.jinx = answered.filter(function (pid) { return seen[norm(d.ans[pid])].length > 1; });
    d.opts = shuffle(answered.filter(function (pid) { return d.jinx.indexOf(pid) < 0; }));
    if (d.opts.length < 2) { revealDuel(); return; }
    setPhase("vote", T.vote);
    U.say(d.prompt + ". " + d.opts.map(function (pid) { return d.ans[pid]; }).join(". Or. ") + ".");
  }

  function revealOrder(d) {
    // Least votes first, winner last. Jinxed and missing answers lead off.
    var r = d.res;
    var shown = d.pids.filter(function (pid) { return d.ans[pid]; });
    return shown.sort(function (x, y) {
      var jx = d.jinx.indexOf(x) >= 0 ? -1 : r.tally[x] || 0, jy = d.jinx.indexOf(y) >= 0 ? -1 : r.tally[y] || 0;
      return jx - jy;
    });
  }

  function revealDuel() {
    var d = G.duels[G.di], mult = G.round;
    if (!d.res) {
      var r = { kind: "vote", tally: {}, pts: {}, win: [], zinger: false, total: 0 };
      var answered = d.pids.filter(function (pid) { return d.ans[pid]; });
      d.opts.forEach(function (pid) { r.tally[pid] = 0; r.pts[pid] = 0; });
      if (!answered.length) r.kind = "none";
      else if (!d.opts.length) r.kind = "jinx";
      else if (d.opts.length === 1) { r.kind = "forfeit"; r.win = [d.opts[0]]; r.pts[d.opts[0]] = 200 * mult; }
      else {
        for (var v in d.votes) if (r.tally[d.votes[v]] != null) { r.tally[d.votes[v]]++; r.total++; }
        var max = 0;
        d.opts.forEach(function (pid) { r.pts[pid] = r.tally[pid] * 100 * mult; if (r.tally[pid] > max) max = r.tally[pid]; });
        if (max > 0) {
          r.win = d.opts.filter(function (pid) { return r.tally[pid] === max; });
          r.win.forEach(function (pid) { r.pts[pid] += 100 * mult; });
          if (r.win.length === 1 && r.total >= 2 && max === r.total) { r.zinger = true; r.pts[r.win[0]] += 200 * mult; }
        }
      }
      for (var pid in r.pts) { var pl = findP(pid); if (pl) pl.score += r.pts[pid]; }
      d.res = r;
      d.order = revealOrder(d);
    }
    var n = d.order.length;
    setPhase("reveal", n * cardGap() + T.reveal + (d.res.zinger ? 1.5 : 0));
    var r2 = d.res;
    if (r2.kind === "jinx") { U.SFX.buzz(); U.say("Jinx! Everybody wrote the same thing. No points."); }
    else if (r2.kind === "forfeit") { U.SFX.buzz(); U.say("Only one answer came in. Free points."); }
    else if (r2.kind === "none") { U.SFX.buzz(); U.say("Nobody answered that one. Tragic."); }
    else {
      U.SFX.drum();
      setTimeout(function () {
        if (G.phase !== "reveal" || G.duels[G.di] !== d) return;
        if (r2.zinger) { U.SFX.zing(); U.say("Zinger!"); } else U.SFX.ding();
      }, (n * cardGap() + 0.2) * 1000);
    }
  }
  function cardGap() { return FAST ? 0.5 : 1.5; }

  function showScores() {
    setPhase("scores", T.scores);
    var top = standings()[0];
    U.say(top ? top.name + " is in the lead." : "");
  }

  function beginFinalWrite() {
    G.final = { id: "f" + G.game, prompt: pick(P.final, G.fused), ans: {}, votes: {}, order: [], res: null };
    setPhase("fwrite", T.fwrite);
    U.say(G.final.prompt + ".");
  }

  function beginFinalVote() {
    var f = G.final;
    f.order = shuffle(G.players.filter(function (p) { return f.ans[p.pid]; }).map(function (p) { return p.pid; }));
    if (f.order.length < 2) { finalReveal(); return; }
    setPhase("fvote", T.fvote);
    U.say("Vote for your favorite. You can't vote for your own.");
  }

  function finalReveal() {
    var f = G.final;
    if (!f.res) {
      var tally = {};
      f.order.forEach(function (pid) { tally[pid] = 0; });
      for (var v in f.votes) if (tally[f.votes[v]] != null) tally[f.votes[v]]++;
      f.res = f.order.map(function (pid) { return { pid: pid, votes: tally[pid], pts: tally[pid] * 300 }; })
        .sort(function (x, y) { return x.votes - y.votes; });
      f.res.forEach(function (r) { var p = findP(r.pid); if (p) p.score += r.pts; });
    }
    setPhase("freveal", f.res.length * revealGap(f.res.length) + 4);
    U.SFX.drum();
  }

  function revealGap(n) { return Math.min(1.8, 18 / Math.max(1, n)); }
  function standings() { return G.players.slice().sort(function (a, b) { return b.score - a.score; }); }

  function endGame() {
    var st = standings();
    G.endInfo = { winners: st.filter(function (p) { return st[0] && p.score === st[0].score; }).map(function (p) { return p.pid; }) };
    setPhase("end", 0);
    U.SFX.fanfare(); U.confetti(160);
    var names = G.endInfo.winners.map(function (pid) { return findP(pid).name; });
    U.say(names.length > 1 ? "It's a tie between " + names.join(" and ") + "!" : names[0] + " wins! Absolute comedy legend.");
  }

  /* ---------------- what each phone shows ---------------- */
  function wait(title, text, extra) { var v = { v: "wait", title: title, text: text || "" }; for (var k in extra || {}) v[k] = extra[k]; return v; }

  function viewFor(pid) {
    var p = findP(pid), a = !p && findA(pid);
    var me = p || a;
    if (!me) return { v: "gone" };
    var base = { name: me.name, face: p ? p.face : null, aud: !p, score: p ? p.score : 0, code: G.code };
    var v, left = secsLeft();
    switch (G.phase) {
      case "lobby":
        var n = connected(G.players).length;
        v = p ? { v: "lobby", vip: pid === vipPid(), n: n, need: MINP, canStart: n >= MINP, vipName: (findP(vipPid()) || {}).name }
              : wait("You're in the audience", "The crew is full. You'll still get to vote on every answer.");
        break;
      case "intro":
        v = wait(G.intro === "final" ? "Final round" : "Round " + G.round, "Eyes on the big screen.");
        break;
      case "write":
      case "fwrite":
        if (!p) { v = wait("Players are writing", "Get your thumbs ready. You'll be voting in a sec."); break; }
        var items = remainingFor(pid);
        v = items.length
          ? { v: "write", items: items.map(function (d) { return { id: d.id, prompt: d.prompt }; }), left: left, max: G.phase === "fwrite" ? 80 : 60, final: G.phase === "fwrite", seed: G.players.indexOf(p) * 3 + (G.round || 0) * 11 }
          : wait("Locked in", "Nice. Now wait for everyone else to finish.", { mood: "good" });
        break;
      case "vote":
        var d = G.duels[G.di];
        var vo = [];
        d.opts.forEach(function (o, i) { if (o !== pid) vo.push({ id: o, text: d.ans[o], tag: String.fromCharCode(65 + i) }); });
        if (d.votes[pid]) v = wait("Vote locked in", "Let's see if the room agrees.", { mood: "good" });
        else if (!vo.length) v = wait("That's yours up there", "No voting on your own answer. Act natural.", { mood: "nervous" });
        else v = { v: "vote", id: d.id, prompt: d.prompt, opts: vo, left: left, mine: d.opts.indexOf(pid) >= 0 };
        break;
      case "fvote":
        var f = G.final;
        if (f.votes[pid]) v = wait("Vote locked in", "Final results coming up.", { mood: "good" });
        else {
          var opts = []; f.order.forEach(function (o, i) { if (o !== pid) opts.push({ id: o, text: f.ans[o], tag: String(i + 1) }); });
          v = opts.length ? { v: "vote", id: f.id, prompt: f.prompt, opts: opts, left: left, final: true } : wait("Sit tight", "Results coming up.");
        }
        break;
      case "reveal":
        var dd = G.duels[G.di], r = dd.res || { pts: {}, win: [] }, mine = p && dd.pids.indexOf(pid) >= 0 && dd.ans[pid];
        if (mine) {
          var pts = r.pts[pid] || 0, jx = dd.jinx.indexOf(pid) >= 0;
          v = wait(pts ? "+" + pts + " points" : "No points", r.zinger && r.win[0] === pid ? "ZINGER! You swept the room." : jx ? "Jinx. Someone wrote the same thing. Zero points." : r.win.indexOf(pid) >= 0 ? "Funniest answer. The people have spoken." : pts ? "Some people liked it." : "Tough crowd.", { mood: pts ? "good" : "bad" });
        } else v = wait("Results!", "Look at the big screen.");
        break;
      case "scores":
      case "freveal":
        v = wait(p ? p.score + " points" : "Results!", "Look at the big screen.");
        break;
      case "end":
        var st = standings(), place = p ? st.indexOf(p) + 1 : 0;
        v = { v: "end", vip: pid === vipPid(), place: place, total: st.length, won: !!(p && G.endInfo && G.endInfo.winners.indexOf(pid) >= 0) };
        break;
      default:
        v = wait("Hang on", "");
    }
    for (var k in base) if (!(k in v)) v[k] = base[k];
    return v;
  }
  function sendView(pid) { if (net) net.send(pid, { t: "view", view: viewFor(pid) }); }
  function pushAll() { G.players.concat(G.audience).forEach(function (p) { if (!p.bot) sendView(p.pid); }); }

  /* ---------------- bots (for ?bots=N and testing) ---------------- */
  function bots() {
    if (!botsOn) return;
    var fast = FAST ? 0.4 : 1;
    function later(fn) { setTimeout(fn, (600 + Math.random() * 3500) * fast); }
    G.players.filter(function (p) { return p.bot; }).forEach(function (b) {
      if (G.phase === "write" || G.phase === "fwrite") remainingFor(b.pid).forEach(function (d) {
        later(function () { onMsg(b.pid, { t: "answer", id: d.id, text: P.saves[(Math.random() * P.saves.length) | 0] }); });
      });
      if (G.phase === "vote") later(function () {
        var d = G.duels[G.di]; if (!d) return;
        var o = d.opts.filter(function (x) { return x !== b.pid; });
        if (o.length) onMsg(b.pid, { t: "vote", id: d.id, choice: o[(Math.random() * o.length) | 0] });
      });
      if (G.phase === "fvote") later(function () {
        var o = G.final.order.filter(function (x) { return x !== b.pid; });
        if (o.length) onMsg(b.pid, { t: "vote", id: G.final.id, choice: o[(Math.random() * o.length) | 0] });
      });
    });
  }
  var BOT_NAMES = ["Biscuit", "Noodle", "Pickles", "Waffles", "Tater", "Gizmo", "Nugget", "Sprout", "Mochi"];
  function addBots(n) {
    botsOn = true;
    for (var i = 0; i < n && G.players.length < MAXP; i++) addPlayer("bot" + Math.random().toString(36).slice(2, 8), BOT_NAMES[i % BOT_NAMES.length] + "Bot", true);
    save(); render(); pushAll();
  }

  /* ---------------- drawing the big screen ---------------- */
  function chip(p, cls) { return '<div class="chip ' + (cls || "") + '">' + U.faceSVG(p.face) + "<span>" + esc(p.name) + "</span></div>"; }
  function timerHTML() { return G.deadline ? '<div class="timer" id="timer"><b>' + secsLeft() + "</b></div>" : ""; }

  function render(force) {
    if (!stage) return;
    var key = G.phase + ":" + G.round + ":" + G.di + ":" + G.game;
    document.body.setAttribute("data-phase", G.phase);
    if (force || key !== lastKey) { lastKey = key; stage.innerHTML = full(); afterFull(); }
    else patch();
  }

  function full() {
    switch (G.phase) {
      case "lobby": return lobbyHTML();
      case "intro": return introHTML();
      case "write": return writeHTML("Grab your phone and write something funny!", (G.players.length > 8 ? "Everyone gets one prompt." : "You've got two prompts each.") + " Hit the bail-out button if your brain is empty.");
      case "fwrite": return finalWriteHTML();
      case "vote": case "reveal": return duelHTML();
      case "scores": return scoresHTML();
      case "fvote": return finalVoteHTML();
      case "freveal": return finalRevealHTML();
      case "end": return endHTML();
    }
    return "";
  }
  function patch() {
    var el;
    if ((el = $("roster"))) { el.innerHTML = rosterInner(); el.classList.toggle("dense", G.players.length >= 10); }
    if ((el = $("crewn"))) el.textContent = G.players.length + "/" + MAXP;
    if ((el = $("lobbymsg"))) el.innerHTML = lobbyMsg();
    if ((el = $("progress"))) el.innerHTML = progressInner();
    if ((el = $("audcount"))) el.textContent = audText();
  }

  function audText() { var n = connected(G.audience).length; return n ? "+ " + n + " in the audience" : ""; }
  function rosterInner() {
    var vip = vipPid(), out = "", seats = Math.max(10, Math.min(MAXP, Math.ceil((G.players.length + 1) / 5) * 5));
    for (var i = 0; i < seats; i++) {
      var p = G.players[i];
      if (!p) { out += '<div class="seat empty"><div class="q">?</div></div>'; continue; }
      out += '<div class="seat pop' + (p.connected ? "" : " gone") + '">' + (p.pid === vip ? '<div class="crown">VIP</div>' : "") +
        U.faceSVG(p.face) + '<div class="nm">' + esc(p.name) + "</div></div>";
    }
    return out;
  }
  function lobbyMsg() {
    var n = connected(G.players).length, v = findP(vipPid());
    if (n < MINP) return "Need at least " + MINP + " players. " + (MINP - n) + " more to go!";
    return '<b>' + esc(v ? v.name : "The VIP") + "</b> can start the game from their phone, or press <kbd>Space</kbd> here.";
  }
  function lobbyHTML() {
    return '<div class="lobby">' +
      '<div class="joinbox"><div class="howto">On your phone, go to</div><div class="url">' + esc(joinUrl()) + '</div>' +
      '<div class="howto">and enter the room code</div><div class="code">' + esc(G.code).split("").map(function (c) { return "<span>" + c + "</span>"; }).join("") + "</div>" +
      '<div class="qrwrap"><div id="qr"></div><div class="small">or scan to jump right in</div></div></div>' +
      '<div class="crew"><h2>The crew <small id="crewn">' + G.players.length + "/" + MAXP + '</small></h2><div class="roster' + (G.players.length >= 10 ? " dense" : "") + '" id="roster">' + rosterInner() + "</div>" +
      '<div class="lobbymsg" id="lobbymsg">' + lobbyMsg() + '</div><div class="aud" id="audcount">' + audText() + "</div></div></div>";
  }
  function afterFull() {
    var q = $("qr");
    if (q && window.QRCode) {
      try { new QRCode(q, { text: location.protocol + "//" + joinUrl() + "/?code=" + G.code, width: 220, height: 220, colorDark: "#141022", colorLight: "#ffffff" }); } catch (e) {}
    }
    tick(true);
  }

  function introHTML() {
    var final = G.intro === "final";
    var title = final ? "The Last Zing" : G.round === 1 ? "Four Way Brawl" : "Double Trouble";
    var sub = final ? "Everybody answers the same prompt. Votes are worth <b>triple</b>."
      : G.round === 1 ? "Four players answer each prompt. Everybody votes for the funniest. Sweep every vote for a <b>ZINGER</b>."
      : "Same deal as before, but every vote is worth <b>double</b>.";
    return '<div class="intro"><div class="roundtag">' + (final ? "Final round" : "Round " + G.round) + '</div><h1 class="big">' + title + "</h1>" +
      '<p class="sub">' + sub + '</p><div class="mascot">' + mascot() + "</div></div>";
  }
  function progressInner() {
    var list;
    if (G.phase === "write" || G.phase === "fwrite") {
      list = G.players.map(function (p) { return chip(p, (remainingFor(p.pid).length ? "" : "done") + (p.connected ? "" : " gone")); });
    } else if (G.phase === "vote" || G.phase === "fvote") {
      var votes = G.phase === "vote" ? G.duels[G.di].votes : G.final.votes;
      list = voterList().map(function (p) { return p.face ? chip(p, votes[p.pid] ? "done" : "") : '<div class="chip aud ' + (votes[p.pid] ? "done" : "") + '"><span>' + esc(p.name) + "</span></div>"; });
    } else list = [];
    return list.join("");
  }
  function writeHTML(title, sub) {
    return '<div class="writing"><h1>' + title + '</h1><p class="sub">' + sub + "</p>" + timerHTML() +
      '<div class="progress" id="progress">' + progressInner() + '</div><div class="mascot small">' + mascot() + "</div></div>";
  }
  function finalWriteHTML() {
    return '<div class="writing"><div class="roundtag">Everybody answers</div><div class="prompt huge">' + esc(G.final.prompt) + "</div>" + timerHTML() +
      '<div class="progress" id="progress">' + progressInner() + "</div></div>";
  }

  function duelHTML() {
    var d = G.duels[G.di], r = G.phase === "reveal" ? d.res : null;
    var head = '<div class="duelno">Prompt ' + (G.di + 1) + " of " + G.duels.length + (G.round > 1 ? " &middot; double points" : "") + "</div>" +
      '<div class="prompt">' + esc(d.prompt) + "</div>";
    if (!r) {
      return '<div class="final duel4">' + head + '<div class="grid n' + d.opts.length + '">' + d.opts.map(function (pid, i) {
        return '<div class="card" style="animation-delay:' + (i * 0.25 + 0.2).toFixed(2) + 's"><div class="num">' + String.fromCharCode(65 + i) + '</div><div class="ans">' + esc(d.ans[pid]) + "</div></div>";
      }).join("") + "</div>" +
        '<div class="votebar"><div class="hint">Vote for the funniest on your phone!</div>' + timerHTML() + '<div class="progress" id="progress">' + progressInner() + "</div></div></div>";
    }
    var order = d.order || [], gap = cardGap(), n = order.length;
    var cards = order.map(function (pid, i) {
      var p = findP(pid), jx = d.jinx.indexOf(pid) >= 0, votes = r.tally[pid] || 0, pts = r.pts[pid] || 0;
      var win = r.win.indexOf(pid) >= 0 && r.kind === "vote";
      var voters = [];
      for (var v in d.votes) if (d.votes[v] === pid) { var vp = findP(v) || findA(v); if (vp) voters.push(vp); }
      return '<div class="card rv' + (win ? " win" : "") + (jx ? " jx" : "") + '" style="animation-delay:' + (i * gap + 0.3).toFixed(2) + 's">' +
        '<div class="ans">' + esc(d.ans[pid]) + "</div>" +
        '<div class="author">' + (p ? U.faceSVG(p.face) + "<span>" + esc(p.name) + "</span>" : "") + "</div>" +
        (jx ? '<div class="votes">JINX</div>' : r.kind === "vote" ? '<div class="votes"><b>' + votes + "</b> vote" + (votes === 1 ? "" : "s") + (r.total ? " &middot; " + Math.round(votes * 100 / r.total) + "%" : "") + "</div>" : "") +
        '<div class="voters">' + voters.map(function (vp) { return vp.face ? U.faceSVG(vp.face, "mini") : '<span class="mininame">' + esc(vp.name) + "</span>"; }).join("") + "</div>" +
        '<div class="pts">' + (pts ? "+" + pts : "0") + "</div></div>";
    }).join("");
    var banner = "", bd = (n * gap + 0.2).toFixed(2);
    if (r.zinger) banner = '<div class="banner zing" style="animation-delay:' + bd + 's">ZINGER!</div>';
    else if (r.kind === "jinx") banner = '<div class="banner jinx">JINX!</div>';
    else if (r.kind === "forfeit") banner = '<div class="banner jinx">FORFEIT</div>';
    else if (r.kind === "none") banner = '<div class="banner jinx">CRICKETS</div>';
    else if (r.win.length > 1) banner = '<div class="banner tie" style="animation-delay:' + bd + 's">TIE!</div>';
    else if (!r.win.length) banner = '<div class="banner tie" style="animation-delay:' + bd + 's">NO VOTES</div>';
    return '<div class="final duel4 reveal">' + head + '<div class="grid n' + Math.max(1, n) + '">' + cards + "</div>" + banner + "</div>";
  }

  function scoresHTML() {
    var st = standings(), max = Math.max(1, st[0] ? st[0].score : 1);
    return '<div class="scores' + (st.length > 10 ? " twocol" : "") + '"><h1>Standings</h1><div class="sub">after round ' + G.round + "</div><ol>" +
      st.map(function (p, i) {
        var gain = p.score - (G.roundStart[p.pid] || 0);
        return '<li style="animation-delay:' + (i * 0.08) + 's"><span class="rk">' + (i + 1) + "</span>" + U.faceSVG(p.face) + '<span class="nm">' + esc(p.name) + "</span>" +
          '<span class="bar"><i style="width:' + Math.max(3, p.score * 100 / max) + '%"></i></span><span class="sc">' + p.score + "</span>" +
          (gain ? '<span class="gain">+' + gain + "</span>" : "") + "</li>";
      }).join("") + "</ol></div>";
  }

  function finalVoteHTML() {
    var f = G.final;
    return '<div class="final"><div class="roundtag">Final round &middot; triple points</div><div class="prompt">' + esc(f.prompt) + "</div>" +
      '<div class="grid n' + f.order.length + '">' + f.order.map(function (pid, i) {
        return '<div class="card" style="animation-delay:' + (i * 0.12) + 's"><div class="num">' + (i + 1) + '</div><div class="ans">' + esc(f.ans[pid]) + "</div></div>";
      }).join("") + "</div>" +
      '<div class="votebar"><div class="hint">Vote for your favorite on your phone!</div>' + timerHTML() + '<div class="progress" id="progress">' + progressInner() + "</div></div></div>";
  }

  function finalRevealHTML() {
    var f = G.final;
    if (!f.res || !f.res.length) return '<div class="final"><h1>Nobody answered the final prompt.</h1><p class="sub">Bold strategy.</p></div>';
    return '<div class="final reveal"><div class="prompt">' + esc(f.prompt) + '</div><div class="grid n' + f.res.length + '">' +
      f.res.map(function (r, i) {
        var p = findP(r.pid), top = i === f.res.length - 1 && r.votes > 0;
        return '<div class="card rv' + (top ? " win" : "") + '" style="animation-delay:' + (i * revealGap(f.res.length) + 0.4).toFixed(2) + 's"><div class="ans">' + esc(f.ans[r.pid]) + "</div>" +
          '<div class="author">' + (p ? U.faceSVG(p.face) + "<span>" + esc(p.name) + "</span>" : "") + "</div>" +
          '<div class="votes"><b>' + r.votes + "</b> vote" + (r.votes === 1 ? "" : "s") + '</div><div class="pts">+' + r.pts + "</div></div>";
      }).join("") + "</div></div>";
  }

  function endHTML() {
    var st = standings(), w = G.endInfo ? G.endInfo.winners : [];
    var champs = st.filter(function (p) { return w.indexOf(p.pid) >= 0; });
    return '<div class="end"><div class="roundtag">' + (champs.length > 1 ? "It's a tie!" : "Your champion") + '</div><div class="champs">' +
      champs.map(function (p) { return '<div class="champ"><div class="crown big">&#9813;</div>' + U.faceSVG(p.face) + '<div class="nm">' + esc(p.name) + '</div><div class="sc">' + p.score + " pts</div></div>"; }).join("") +
      '</div><ol class="rest">' + st.filter(function (p) { return w.indexOf(p.pid) < 0; }).map(function (p) {
        return "<li>" + U.faceSVG(p.face) + '<span class="nm">' + esc(p.name) + '</span><span class="sc">' + p.score + "</span></li>";
      }).join("") + '</ol><div class="again">The VIP can play again from their phone, or press <kbd>Space</kbd> here. ' +
      '<button class="btn" data-act="again">Play again</button> <button class="btn ghost" data-act="newcrew">New crew</button></div></div>';
  }

  function mascot() {
    return '<svg viewBox="0 0 120 120" class="zappy"><path d="M68 4 L24 66 L56 66 L44 116 L96 46 L62 46 L80 4Z" fill="#ffd60a" stroke="#141022" stroke-width="5" stroke-linejoin="round"/>' +
      '<rect x="40" y="44" width="40" height="11" rx="4" fill="#141022"/><path d="M50 72 Q58 80 68 70" stroke="#141022" stroke-width="5" fill="none" stroke-linecap="round"/></svg>';
  }

  /* ---------------- clock ---------------- */
  function tick() {
    if (!G) return;
    if (G.phase === "lobby") {
      var changed = false;
      G.players = G.players.filter(function (p) { var keep = p.connected || now() - p.leftAt < 45000; if (!keep) changed = true; return keep; });
      if (changed) { save(); render(); pushAll(); }
    }
    if (!G.deadline) return;
    var s = secsLeft(), el = $("timer");
    if (el) {
      var total = { write: T.write, fwrite: T.fwrite, vote: T.vote, fvote: T.fvote }[G.phase] || 1;
      el.firstChild.textContent = s;
      el.style.setProperty("--p", Math.max(0, Math.min(1, (G.deadline - now()) / (total * 1000))));
      el.className = "timer" + (s <= 5 ? " urgent" : "");
    }
    if (s !== lastSec) {
      lastSec = s;
      if (s > 0 && s <= 5 && /write|vote/.test(G.phase)) U.SFX.tick();
    }
    if (now() >= G.deadline) { G.deadline = 0; timeUp(); }
  }

  /* ---------------- controls ---------------- */
  function skip() {
    if (G.phase === "lobby") startGame();
    else if (G.phase === "end") startGame();
    else if (G.deadline) { G.deadline = 0; timeUp(); }
  }
  function controlsBar() {
    var bar = document.createElement("div");
    bar.className = "controls";
    bar.innerHTML = '<button data-t="sfx" title="Sound effects">SFX</button><button data-t="voice" title="Voice reads prompts">Voice</button>' +
      '<button data-t="music" title="Music (M)">Music</button><button data-t="full" title="Fullscreen (F)">Full</button><button data-t="skip" title="Skip / start (Space)">Skip &#9654;</button>';
    document.body.appendChild(bar);
    function paint() {
      bar.querySelector('[data-t="sfx"]').classList.toggle("off", !U.sfxOn());
      bar.querySelector('[data-t="voice"]').classList.toggle("off", !U.voiceOn());
      bar.querySelector('[data-t="music"]').classList.toggle("off", !U.musicOn());
    }
    bar.addEventListener("click", function (e) {
      var t = e.target.getAttribute("data-t"); if (!t) return;
      U.unlock();
      if (t === "sfx") U.setSfx(!U.sfxOn());
      if (t === "voice") U.setVoice(!U.voiceOn());
      if (t === "music") U.setMusic(!U.musicOn());
      if (t === "full") toggleFull();
      if (t === "skip") skip();
      paint(); e.target.blur();
    });
    paint();
    document.addEventListener("keydown", function (e) {
      if (e.target && /input|textarea/i.test(e.target.tagName)) return;
      U.unlock();
      if (e.key === " " || e.key === "Enter" || e.key === "ArrowRight") { e.preventDefault(); skip(); }
      else if (e.key === "m" || e.key === "M") { U.setMusic(!U.musicOn()); paint(); }
      else if (e.key === "f" || e.key === "F") toggleFull();
    });
    document.addEventListener("click", function (e) {
      var act = e.target && e.target.getAttribute && e.target.getAttribute("data-act");
      if (act === "again") startGame();
      if (act === "newcrew") toLobby();
    });
  }
  function toggleFull() {
    try { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); } catch (e) {}
  }

  /* ---------------- boot ---------------- */
  function start(root) {
    document.body.className = "host";
    root.innerHTML = '<div class="topbar"><div class="logo">ZINGERS<span>!</span></div><div class="roomchip" id="roomchip"></div><div class="link" id="link"></div></div><main id="stage"></main>';
    stage = $("stage");
    var prev = qs.has("new") ? null : restore();
    G = prev || fresh(qs.get("room") ? NET.cleanCode(qs.get("room")) : NET.makeCode());
    if (prev) G.players.concat(G.audience).forEach(function (p) { if (!p.bot) p.connected = false; });
    if (G.players.some(function (p) { return p.bot; })) botsOn = true;
    $("roomchip").innerHTML = esc(joinUrl()) + " &middot; <b>" + esc(G.code) + "</b>";
    controlsBar();
    render(true);
    if (+qs.get("bots") > 0 && G.phase === "lobby") addBots(Math.min(+qs.get("bots"), MAXP));
    setInterval(tick, 200);
    net = NET.host(G.code, {
      onReady: function () { $("link").textContent = ""; },
      onLink: function (up) { $("link").textContent = up ? "" : "Reconnecting..."; if (up) pushAll(); },
      onJoin: onJoin, onJoined: onJoined, onLeave: onLeave, onMsg: onMsg,
      onTaken: function () { $("link").textContent = "This room was opened on another screen."; }
    });
    setTimeout(function () { U.setMusic(true); }, 300);
    try { if (navigator.wakeLock) navigator.wakeLock.request("screen").catch(function () {}); } catch (e) {}
    window.addEventListener("beforeunload", function (e) { if (G.phase !== "lobby" && G.phase !== "end") { e.preventDefault(); e.returnValue = ""; } });
  }

  window.ZINGERS = {
    start: start,
    state: function () { return G; },
    skip: skip,
    addBots: function (n) { addBots(n || 3); },
    startGame: function () { startGame(); },
    viewFor: function (pid) { return viewFor(pid); }
  };
})();
