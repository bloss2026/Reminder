
const CACHE_NAME = "remindr-cache-v3";

const APP_SHELL = [
    "./",
    "./index.html",
    "./manifest.json",

    "./css/style.css",
    "./css/components.css",
    "./css/animations.css",

    "./js/app.js",
    "./js/supabase.js",
    "./js/auth.js",
    "./js/reminders.js",
    "./js/notifications.js",
    "./js/calendar.js",
    "./js/shared.js",
    "./js/storage.js",
    "./js/ui.js",

    "./assets/icons/icon-192.svg",
    "./assets/icons/icon-512.svg"
];


/* =========================================================
   INSTALLATION
========================================================= */

self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting())
    );
});


/* =========================================================
   AKTIVIERUNG
========================================================= */

self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys
                    .filter(key => key !== CACHE_NAME)
                    .map(key => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});


/* =========================================================
   FETCH – OFFLINE CACHE
========================================================= */

self.addEventListener("fetch", event => {
    const request = event.request;

    if (request.method !== "GET") {
        return;
    }

    const url = new URL(request.url);

    // Fremde Domains und Supabase-Anfragen nicht cachen.
    if (url.origin !== self.location.origin) {
        return;
    }

    event.respondWith(
        fetch(request)
            .then(response => {
                if (
                    response &&
                    response.status === 200 &&
                    response.type === "basic"
                ) {
                    const responseClone = response.clone();

                    caches.open(CACHE_NAME)
                        .then(cache => {
                            cache.put(request, responseClone);
                        });
                }

                return response;
            })
            .catch(async () => {
                const cached = await caches.match(request);

                if (cached) {
                    return cached;
                }

                if (request.mode === "navigate") {
                    return caches.match("./index.html");
                }

                return new Response(
                    "REMINDR ist momentan offline.",
                    {
                        status: 503,
                        headers: {
                            "Content-Type": "text/plain; charset=utf-8"
                        }
                    }
                );
            })
    );
});


/* =========================================================
   PUSH BENACHRICHTIGUNGEN
========================================================= */

self.addEventListener("push", event => {
    let payload = {};

    try {
        payload = event.data
            ? event.data.json()
            : {};
    } catch {
        payload = {
            title: "REMINDR",
            body: event.data?.text() || "Du hast eine neue Erinnerung."
        };
    }

    const title = payload.title || "REMINDR";

    const options = {
        body: payload.body || "Du hast eine neue Erinnerung.",
        icon: "./assets/icons/icon-192.svg",
        badge: "./assets/icons/icon-192.svg",
        tag: payload.tag || "remindr-push",
        renotify: false,
        data: {
            url: payload.url || "./index.html",
            reminderId: payload.reminderId || null
        }
    };

    event.waitUntil(
        self.registration.showNotification(title, options)
    );
});


/* =========================================================
   BENACHRICHTIGUNG ANGEKLICKT
========================================================= */

self.addEventListener("notificationclick", event => {
    event.notification.close();

    const targetUrl = new URL(
        event.notification.data?.url || "./index.html",
        self.location.origin
    ).href;

    event.waitUntil(
        clients.matchAll({
            type: "window",
            includeUncontrolled: true
        }).then(clientList => {
            for (const client of clientList) {
                if (
                    client.url.startsWith(self.location.origin) &&
                    "focus" in client
                ) {
                    return client.navigate(targetUrl)
                        .then(() => client.focus());
                }
            }

            return clients.openWindow(targetUrl);
        })
    );
});


/* =========================================================
   NACHRICHTEN VON DER APP
========================================================= */

self.addEventListener("message", event => {
    if (event.data?.type === "SKIP_WAITING") {
        self.skipWaiting();
    }
});
