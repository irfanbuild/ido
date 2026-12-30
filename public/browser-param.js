// Runs in the page head, before the app's bundle. Two parameters come in on the address:
//  - "/?browser", the landing page's "Or use it in the browser";
//  - "/?app", the manifest's start_url: the page was opened from the home screen or the installed app's icon. Some
//    installs do not report `display-mode: standalone` (a home-screen shortcut that opens in a browser tab, another
//    display mode), so this is how the gate still knows it is the installed app.
// expo-router reads the address when it starts and writes that path back with history.replaceState once it has
// mounted, so a parameter has to be gone before it starts: a strip done by the app is undone. This takes both out of
// the address bar (other parameters and the hash stay) and leaves flags for src/screens/landing/browser.ts, which
// tells the gate. "?app" is also kept for the browser session (sessionStorage), so a reload of the installed app is
// still the app. Keep the names in step with BROWSER_PARAM, APP_PARAM and APP_KEY there.
(function () {
  try {
    var l = window.location;
    var p = new URLSearchParams(l.search);
    var browser = p.has("browser");
    var app = p.has("app");
    if (!browser && !app) return;
    p.delete("browser");
    p.delete("app");
    var rest = p.toString();
    window.history.replaceState(window.history.state, "", l.pathname + (rest === "" ? "" : "?" + rest) + l.hash);
    if (browser) window.__idoBrowserParam = true;
    if (app) {
      window.__idoAppLaunch = true;
      try { window.sessionStorage.setItem("ido.appLaunch", "1"); } catch (e) { /* the flag above covers this page load */ }
    }
  } catch (e) { /* the app strips them itself when it loads */ }
})();
