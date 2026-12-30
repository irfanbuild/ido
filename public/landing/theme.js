// Light, dark or system, the same setting as the app's (src/prefs/theme.ts): localStorage "ido.pref.theme",
// a JSON string, "system" when unset. Loaded before the page paints, so the first frame has the right colours.
(function () {
  var KEY = "ido.pref.theme", root = document.documentElement;
  var dark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function read() {
    try { var v = JSON.parse(localStorage.getItem(KEY)); return v === "light" || v === "dark" ? v : "system"; } catch (e) { return "system"; }
  }
  function apply(choice) {
    var on = choice === "dark" || (choice === "system" && dark && dark.matches);
    root.setAttribute("data-theme", on ? "dark" : "light");
    root.setAttribute("data-choice", choice);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", on ? "#0E1013" : "#FFFFFF");
    var bs = document.querySelectorAll("[data-theme-set]");
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute("aria-pressed", String(bs[i].getAttribute("data-theme-set") === choice));
  }
  apply(read());
  if (dark && dark.addEventListener) dark.addEventListener("change", function () { apply(read()); });
  document.addEventListener("DOMContentLoaded", function () { apply(read()); });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-theme-set]");
    if (!b) return;
    var choice = b.getAttribute("data-theme-set");
    try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch (err) { /* kept for this page only */ }
    apply(choice);
  });
})();
