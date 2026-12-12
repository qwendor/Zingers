/* ZINGERS! entry point: the same page is the phone controller and, with ?host=1, the big screen. */
(function () {
  "use strict";
  var qs = new URLSearchParams(location.search);
  var root = document.getElementById("app");
  function goHost() {
    var u = new URL(location.href);
    u.search = "?host=1";
    history.replaceState(null, "", u.toString());
    window.UI.unlock();
    window.ZINGERS.start(root);
  }
  window.ZG_APP = { goHost: goHost };
  if (qs.get("host") === "1") window.ZINGERS.start(root);
  else window.ZG_PLAYER.start(root);
})();
