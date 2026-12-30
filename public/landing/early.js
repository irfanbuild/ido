// Loaded in the head, before the page and its deferred landing.js: Chrome and Edge can fire `beforeinstallprompt` as
// soon as the page qualifies, which can be before a deferred script runs. A missed event means no install prompt on
// this visit, so it is caught here and kept for landing.js (window.__idoInstallPrompt).
(function () {
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault(); // no mini-infobar: the page's own Install buttons ask instead
    window.__idoInstallPrompt = e;
  });
})();
