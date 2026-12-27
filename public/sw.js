/* PlayVault service worker (2026-12-26).
 * Push notifications + click-to-chat only. Deliberately NO fetch
 * caching: the app is live chat/deposits and must never serve stale
 * pages; installability comes from the manifest + this worker.
 */

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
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
