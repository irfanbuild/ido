// iDo service worker: makes getido.app installable and lets the app shell open offline.
// Hand written, no libraries. It touches same-origin GET requests only: the relay, Garmin and every
// other origin, and every non-GET request, go straight to the network and are never read or cached.
// Garmin data is not cached here at all (it lives in the app's own IndexedDB store).
//
// - Navigations: network first; the cached index.html is the offline fallback (one single page app shell).
// - Hashed build files (/_expo/static/, /assets/): cache first (their names change when their content does).
//   Never an HTML answer: the host serves the app page for a missing file.
// - Icons and the manifest: network first, the cached copy when offline.
// - A new build is noticed when the entry script named in a fresh index.html changes: the new files are
//   cached and the old build's files are removed.
// Bump CACHE only when this file's own logic changes in a way old entries could break.
// To switch the worker off after a bad release: docs/architecture.md, Install and offline.

const CACHE = "ido-shell-v2"; // v2: an older worker could have stored a non-app page as the shell
const SHELL = "/";
const STATIC = [
  "/manifest.webmanifest",
  "/favicon.svg",
  "/favicon.ico",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/browser-param.js", // loaded by index.html before the bundle, so the shell opens offline without a failed script
];
const BUILD_FILES = /\/(?:_expo\/static|assets)\/[^"'\s<>)]+/g;
const ENTRY = /\/_expo\/static\/js\/web\/entry-[^"'\s<>]+\.js/;

function isHashed(pathname) {
  return pathname.startsWith("/_expo/static/") || pathname.startsWith("/assets/");
}

// Only a good, non-HTML answer is kept. The host answers a missing build file with the app page
// (200 text/html, single page fallback); stored under a .js name it would break that file for good.
function cacheable(res) {
  return res.ok && !(res.headers.get("content-type") || "").includes("text/html");
}

function buildFilesOf(html) {
  return [...new Set(html.match(BUILD_FILES) || [])];
}

async function put(cache, url) {
  const res = await fetch(url, { cache: "reload" });
  if (cacheable(res)) await cache.put(url, res);
}

// Only scripts and styles belong to one build; fonts and images under /assets/ keep their names
// while their content is the same, so they stay cached across builds. A replaced font or image
// stays too: a few small files, and bumping CACHE clears them if it ever matters.
function isBuildCode(pathname) {
  return pathname.startsWith("/_expo/static/js/") || pathname.startsWith("/_expo/static/css/");
}

// Cache the shell and the files it names; drop the scripts and styles an earlier build left behind.
async function refreshShell(html, shellResponse) {
  const cache = await caches.open(CACHE);
  const before = await cache.keys();
  const files = buildFilesOf(html);
  await Promise.all(files.map((u) => put(cache, u)));
  await cache.put(SHELL, shellResponse);
  const keep = new Set([...files, ...STATIC, SHELL]);
  await Promise.all(
    before
      .filter((req) => {
        const path = new URL(req.url).pathname;
        return isBuildCode(path) && !keep.has(path);
      })
      .map((req) => cache.delete(req)),
  );
}

async function install() {
  const res = await fetch(SHELL, { cache: "reload" });
  if (!res.ok) throw new Error("shell " + res.status);
  const html = await res.clone().text();
  await refreshShell(html, res);
  const cache = await caches.open(CACHE);
  await Promise.all(STATIC.map((u) => put(cache, u).catch(() => {})));
}

self.addEventListener("install", (event) => {
  event.waitUntil(install().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

// Pages that are not the app (the static landing page at /landing/) are never stored as the shell: cached as "/",
// the landing would open offline in place of the app, and its own redirect to "/" for the installed app would loop.
function isAppPage(pathname) {
  return !(pathname === "/landing" || pathname.startsWith("/landing/"));
}

async function navigate(event) {
  try {
    const res = await fetch(event.request);
    const type = res.headers.get("content-type") || "";
    if (res.ok && type.includes("text/html") && isAppPage(new URL(event.request.url).pathname)) {
      const copy = res.clone();
      event.waitUntil(
        (async () => {
          const cache = await caches.open(CACHE);
          const old = await cache.match(SHELL);
          const html = await copy.clone().text();
          const next = (html.match(ENTRY) || [""])[0];
          if (next === "") return; // not the app's page (no entry script), or a broken deploy: keep the shell we have
          const prev = old ? ((await old.clone().text()).match(ENTRY) || [""])[0] : null;
          if (next !== prev) await refreshShell(html, copy);
          else await cache.put(SHELL, copy);
        })().catch(() => {}),
      );
    }
    return res;
  } catch (err) {
    // The network failed for a non-app page (a /landing/ bookmark, or the gate's redirect while the browser says online but
    // nothing loads): go to "/?browser", where the app opens from the shell on the sign-in form. "?browser" stops the gate
    // from redirecting back here, so a down network cannot turn into a reload loop.
    if (!isAppPage(new URL(event.request.url).pathname)) return Response.redirect(new URL("/?browser", self.location.origin).href, 302);
    const cached = await caches.match(SHELL);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (cacheable(res)) {
    const cache = await caches.open(CACHE);
    await cache.put(request, res.clone());
    return res;
  }
  // The page in place of a missing build file: answer 404 so it never reaches a script tag as HTML.
  if (res.ok) return new Response("", { status: 404, statusText: "Not Found" });
  return res;
}

async function networkFirst(request) {
  try {
    const res = await fetch(request);
    if (cacheable(res)) {
      const cache = await caches.open(CACHE);
      await cache.put(request, res.clone());
    }
    return res;
  } catch (err) {
    const hit = await caches.match(request);
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (request.headers.has("range")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/sw.js") return;
  if (request.mode === "navigate") {
    event.respondWith(navigate(event));
  } else if (isHashed(url.pathname)) {
    event.respondWith(cacheFirst(request));
  } else if (STATIC.includes(url.pathname)) {
    event.respondWith(networkFirst(request));
  }
});
