// getido.app landing page: the Install buttons. Chrome and Edge (Android and desktop) fire `beforeinstallprompt`,
// which we hold and show on a press. iPhone and iPad have no prompt: a press scrolls to the Share steps.
// Elsewhere a press scrolls to the install cards and says to use the browser's menu. The app's own install
// store is src/web/install.ts; this page is plain HTML, so it keeps its own copy of the few lines it needs.
(function () {
  // Same display modes as INSTALLED_MODES in src/web/install.ts.
  var modes = ["standalone", "minimal-ui", "window-controls-overlay"]; // not fullscreen: an ordinary tab under F11 matches it
  var standalone = navigator.standalone === true;
  for (var m = 0; m < modes.length && !standalone; m++) standalone = !!(window.matchMedia && window.matchMedia("(display-mode: " + modes[m] + ")").matches);
  // Opened from the home screen: go straight to the app. Only from the landing's own path, so it can never loop.
  if (standalone && location.pathname.indexOf("/landing") === 0) { location.replace("/?app"); return; }
  // Installed from this page, the browser can move this very tab into the app window without a reload (desktop Chrome
  // and Edge, Android's "Open app"): the display mode changes under the page. Then go to the app too.
  for (var k = 0; k < modes.length; k++) {
    try {
      window.matchMedia("(display-mode: " + modes[k] + ")").addEventListener("change", function (e) {
        if (e.matches && location.pathname.indexOf("/landing") === 0) location.replace("/?app");
      });
    } catch (err) { /* an old browser: the check at load is enough */ }
  }
  // early.js (in the head) catches an event that fires before this deferred script; later ones land here too.
  var held = window.__idoInstallPrompt || null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); held = e; window.__idoInstallPrompt = e; });
  // Installed: say so where each Install button was, and stay put (no scroll to the install steps). Sign-in happens
  // inside the installed app.
  var DONE = "iDo is installed. Open it from your home screen or app list.";
  var isDone = false;
  function installed() {
    held = null;
    window.__idoInstallPrompt = null;
    if (isDone) return; // appinstalled and an accepted prompt both land here
    isDone = true;
    var hint = document.querySelector("[data-nohint]");
    if (hint) hint.hidden = true;
    var buttons = document.querySelectorAll("[data-install]");
    for (var j = 0; j < buttons.length; j++) {
      var b = buttons[j];
      b.removeAttribute("data-install");
      if (b.classList && b.classList.contains("sm")) { // the small one in the top bar: a short label
        b.textContent = "Installed";
        b.removeAttribute("href");
        b.setAttribute("aria-disabled", "true");
        continue;
      }
      var p = document.createElement("p");
      p.className = "done";
      p.setAttribute("role", "status");
      p.textContent = DONE;
      if (b.parentNode) b.parentNode.replaceChild(p, b);
    }
  }
  window.addEventListener("appinstalled", installed);
  var ua = navigator.userAgent || "";
  var ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function show(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("flash");
    setTimeout(function () { el.classList.remove("flash"); }, 1600);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-install]");
    if (!b) return;
    e.preventDefault();
    if (ios) { show("ios"); return; } // no prompt on iPhone or iPad, whatever the browser
    if (held) {
      var ev = held;
      held = null;
      window.__idoInstallPrompt = null;
      ev.prompt();
      ev.userChoice.then(function (c) { if (c.outcome === "accepted") installed(); }, function () {});
      return;
    }
    var hint = document.querySelector("[data-nohint]");
    if (hint) {
      // The steps for this device only: Android's menu, or the desktop address bar.
      var android = /Android/.test(ua);
      var a = hint.querySelector("[data-hint-android]"), d = hint.querySelector("[data-hint-desktop]");
      if (a) a.hidden = !android;
      if (d) d.hidden = android;
      hint.hidden = false;
    }
    show("install");
  });
})();
