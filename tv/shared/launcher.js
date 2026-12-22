// Start screen of the Samsung and LG apps: finds the Vigfin server, then hands over to its TV page.
// The app itself lives on the server, so updating the server updates every TV. Plain ES5 for old sets.
(function () {
  var DEFAULT = 'http://192.168.86.27:8097';
  var KEY = 'vigfin.server';
  var msg = document.getElementById('msg');
  var form = document.getElementById('form');
  var addr = document.getElementById('addr');
  var go = document.getElementById('go');

  function clean(s) {
    s = (s || '').trim().replace(/\/+$/, '').replace(/\/tv$/, '');
    return s && !/^https?:\/\//i.test(s) ? 'http://' + s : s;
  }
  function saved() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  // Loading the server's icon works across origins, unlike fetch, so it is a simple "is Vigfin there?" check.
  function probe(server, done) {
    var img = new Image();
    var over = false;
    var t = setTimeout(function () { finish(false); }, 8000);
    function finish(ok) {
      if (over) return;
      over = true;
      clearTimeout(t);
      done(ok);
    }
    img.onload = function () { finish(true); };
    img.onerror = function () { finish(false); };
    img.src = server + '/icon-192.png?t=' + Date.now();
  }
  function connect(server) {
    msg.textContent = 'Connecting to ' + server;
    form.style.visibility = 'hidden';
    probe(server, function (ok) {
      if (ok) {
        try { localStorage.setItem(KEY, server); } catch (e) { /* asks again next time */ }
        location.replace(server + '/tv/');
        return;
      }
      msg.textContent = "Can't reach " + server + '. Check the address and that this TV is on the same network.';
      form.style.visibility = 'visible';
      addr.value = server;
      go.focus();
    });
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var s = clean(addr.value);
    if (s) connect(s);
  });
  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    if (k === 461 || k === 10009) {
      try {
        if (window.tizen) tizen.application.getCurrentApplication().exit();
        else (window.webOSSystem || window.PalmSystem).platformBack();
      } catch (x) { window.close(); }
    } else if (k === 37 && document.activeElement === go) addr.focus();
    else if ((k === 39 && document.activeElement === addr && addr.selectionStart === addr.value.length) || (k === 40 && document.activeElement === addr)) go.focus();
  });
  // Samsung only sends these keys to apps that ask for them, and the request has to come from the app itself.
  try {
    ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaRewind', 'MediaFastForward', 'ChannelUp', 'ChannelDown'].forEach(function (n) {
      try { tizen.tvinputdevice.registerKey(n); } catch (e) { /* not on this remote */ }
    });
  } catch (e) { /* not a Samsung set */ }

  connect(clean(saved()) || DEFAULT);
})();
