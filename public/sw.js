/* PlayVault service worker.
 * Push notifications + click-to-chat, plus a static-asset cache
 * (2026-12-27 speed fix: the installed app re-downloaded every JS
 * chunk and image on every open and felt hung on mobile).
 * ONLY immutable build assets (/_next/static/*, content-hashed by
 * Next) and public images/icons are cached. HTML, RSC, API and
 * auth responses are NEVER cached: chat/deposits must stay live.
 */
const STATIC_CACHE = "pv-static-v1";
const IMAGE_CACHE = "pv-images-v1";

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  // Navigation preload (2026-12-29 mobile speed): the browser starts
  // fetching the page in parallel with service-worker boot instead
  // of waiting for it — the installed app's first paint no longer
  // pays SW startup serially. HTML itself is never cached.
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const preload = await event.preloadResponse;
        if (preload) return preload;
        return fetch(req);
      })(),
    );
    return;
  }
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isStatic = url.pathname.startsWith("/_next/static/");
  const isImage =
    url.pathname.startsWith("/icons/") ||
    /^\/login-bg-\d+\.webp$/.test(url.pathname);
  if (!isStatic && !isImage) return; // network, untouched
  event.respondWith(
    caches.open(isStatic ? STATIC_CACHE : IMAGE_CACHE).then(async (cache) => {
      const hit = await cache.match(req);
      if (hit) {
        // Refresh images in the background; hashed static never changes.
        if (isImage) {
          fetch(req)
            .then((res) => {
              if (res.ok) cache.put(req, res.clone());
            })
            .catch(function () {});
        }
        return hit;
      }
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    }),
  );
});

self.addEventListener("install", (event) => {
  // Precache the app-shell images so a cold open never waits on
  // them; hashed JS/CSS chunks runtime-cache on first use.
  event.waitUntil(
    caches
      .open(IMAGE_CACHE)
      .then((cache) =>
        cache.addAll([
          "/icons/icon-192.png",
          "/icons/icon-512.png",
          "/login-bg-640.webp",
        ]),
      )
      .catch(function () {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload
          .enable()
          .catch(function () {});
      }
    })(),
  );
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_CACHE && k !== IMAGE_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "PlayVault";
  const options = {
    body: data.body || "You have a new message from PlayVault support.",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: data.tag || (data.promoId ? "promo-" + data.promoId : "playvault"),
    renotify: false, // burst replaces silently, never buzz per message
    data: {
      url: data.url || "/app/chat",
      promoId: data.promoId || null,
      playerId: data.playerId || null,
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = data.url || "/app/chat";

  // Opened-stat beacon (fire and forget; the chat page also marks
  // opened via ?promo= as a backstop).
  if (data.promoId && data.playerId) {
    fetch("/api/promo/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ promoId: data.promoId, playerId: data.playerId }),
      keepalive: true,
    }).catch(function () {});
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          const clientUrl = new URL(client.url);
          if (clientUrl.pathname.startsWith("/app") || clientUrl.pathname.startsWith("/admin")) {
            if ("navigate" in client) client.navigate(url);
            return client.focus();
          }
        }
        return self.clients.openWindow(url);
      }),
  );
});

/* Push subscription rotated by the browser: re-subscribe with the
 * same application server key and hand the new endpoint to the page
 * (next app open re-saves it server-side either way). */
self.addEventListener("pushsubscriptionchange", (event) => {
  const key =
    event.oldSubscription &&
    event.oldSubscription.options &&
    event.oldSubscription.options.applicationServerKey;
  if (!key) return;
  event.waitUntil(
    self.registration.pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey: key })
      .catch(function () {}),
  );
});
