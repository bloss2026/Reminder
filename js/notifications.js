
import {
    supabase,
    requireSupabase,
    getCurrentUser
} from "./supabase.js";

/*
|--------------------------------------------------------------------------
| REMINDR – Notifications
|--------------------------------------------------------------------------
| Funktionen:
| - Service Worker registrieren
| - Benachrichtigungsberechtigung verwalten
| - Lokale Benachrichtigungen anzeigen
| - Push-Abonnements erstellen
| - Push-Abonnements in Supabase speichern
| - Push-Abonnements entfernen
| - Push-Status abrufen
|
| WICHTIG:
| Der VAPID Private Key gehört ausschließlich auf den Server.
|--------------------------------------------------------------------------
*/


// Ausschließlich den öffentlichen VAPID-Key eintragen.
export const VAPID_PUBLIC_KEY = "BI80PbIg94c0ueuQheFX61Tt61F36c63bRYTD964KsmURH5VTEWck5O7ZYew6RhVsGufn_etJ19TvbERIDuehGo";

const SERVICE_WORKER_PATH = "./sw.js";
const SERVICE_WORKER_SCOPE = "./";

const SUBSCRIPTION_TABLE = "remindr_push_subscriptions";

let serviceWorkerRegistration = null;


/* =========================================================
   UMGEBUNG PRÜFEN
========================================================= */

function isBrowser() {
    return (
        typeof window !== "undefined" &&
        typeof navigator !== "undefined"
    );
}


function isServiceWorkerSupported() {
    return (
        isBrowser() &&
        "serviceWorker" in navigator
    );
}


function isPushSupported() {
    return (
        isBrowser() &&
        "PushManager" in window
    );
}


function isValidVapidKey(key) {
    return (
        typeof key === "string" &&
        key.length > 20 &&
        key !== "DEIN_VAPID_PUBLIC_KEY"
    );
}


/* =========================================================
   SERVICE WORKER REGISTRIEREN
========================================================= */

export async function registerServiceWorker() {
    if (!isServiceWorkerSupported()) {
        console.warn(
            "REMINDR: Service Worker werden nicht unterstützt."
        );

        return null;
    }

    try {
        serviceWorkerRegistration =
            await navigator.serviceWorker.register(
                SERVICE_WORKER_PATH,
                {
                    scope: SERVICE_WORKER_SCOPE
                }
            );

        console.info(
            "REMINDR: Service Worker registriert.",
            serviceWorkerRegistration.scope
        );

        return serviceWorkerRegistration;

    } catch (error) {
        console.error(
            "REMINDR: Service Worker Registrierung fehlgeschlagen:",
            error
        );

        serviceWorkerRegistration = null;

        return null;
    }
}


/* =========================================================
   SERVICE WORKER ABRUFEN
========================================================= */

export async function getServiceWorkerRegistration() {
    if (!isServiceWorkerSupported()) {
        return null;
    }

    if (serviceWorkerRegistration) {
        return serviceWorkerRegistration;
    }

    try {
        serviceWorkerRegistration =
            await navigator.serviceWorker.getRegistration(
                SERVICE_WORKER_SCOPE
            );

        if (serviceWorkerRegistration) {
            return serviceWorkerRegistration;
        }

        return null;

    } catch (error) {
        console.error(
            "REMINDR: Service Worker konnte nicht abgerufen werden:",
            error
        );

        return null;
    }
}


/* =========================================================
   BENACHRICHTIGUNGSUNTERSTÜTZUNG
========================================================= */

export function isNotificationSupported() {
    return (
        isBrowser() &&
        "Notification" in window
    );
}


export function getNotificationPermission() {
    if (!isNotificationSupported()) {
        return "unsupported";
    }

    return Notification.permission;
}


/* =========================================================
   BERECHTIGUNG ANFORDERN
========================================================= */

export async function requestNotificationPermission() {
    if (!isNotificationSupported()) {
        return {
            granted: false,
            permission: "unsupported",
            message:
                "Dieser Browser unterstützt keine Benachrichtigungen."
        };
    }

    try {
        const permission =
            await Notification.requestPermission();

        return {
            granted: permission === "granted",
            permission,
            message: getPermissionMessage(permission)
        };

    } catch (error) {
        console.error(
            "REMINDR: Berechtigungsanfrage fehlgeschlagen:",
            error
        );

        return {
            granted: false,
            permission: "error",
            message:
                "Die Berechtigung konnte nicht angefragt werden."
        };
    }
}


/* =========================================================
   BERECHTIGUNGSTEXTE
========================================================= */

function getPermissionMessage(permission) {
    switch (permission) {
        case "granted":
            return "Benachrichtigungen sind aktiviert.";

        case "denied":
            return "Benachrichtigungen wurden im Browser blockiert.";

        case "default":
            return "Die Berechtigung wurde noch nicht erteilt.";

        case "unsupported":
            return "Benachrichtigungen werden nicht unterstützt.";

        default:
            return "Benachrichtigungen sind nicht verfügbar.";
    }
}


/* =========================================================
   LOKALE BENACHRICHTIGUNG ANZEIGEN
========================================================= */

export async function showLocalNotification({
    title = "REMINDR",
    body = "Du hast eine neue Erinnerung.",
    tag = "remindr-notification",
    url = "./index.html",
    icon = "./assets/icons/icon-192.svg",
    badge = "./assets/icons/icon-192.svg",
    data = {}
} = {}) {

    if (!isNotificationSupported()) {
        return false;
    }

    if (Notification.permission !== "granted") {
        console.warn(
            "REMINDR: Keine Berechtigung für Benachrichtigungen."
        );

        return false;
    }

    const registration =
        await getServiceWorkerRegistration();

    const options = {
        body,
        tag,
        icon,
        badge,
        data: {
            ...data,
            url
        },
        renotify: false,
        silent: false
    };

    try {
        if (registration) {
            await registration.showNotification(
                title,
                options
            );

        } else {
            // Fallback für Browser ohne verfügbaren Service Worker.
            const notification =
                new Notification(title, options);

            notification.onclick = () => {
                window.focus();

                if (url) {
                    window.location.href = url;
                }

                notification.close();
            };
        }

        return true;

    } catch (error) {
        console.error(
            "REMINDR: Benachrichtigung konnte nicht angezeigt werden:",
            error
        );

        return false;
    }
}


/* =========================================================
   VAPID BASE64 KONVERTIERUNG
========================================================= */

function urlBase64ToUint8Array(base64String) {
    if (!isValidVapidKey(base64String)) {
        throw new Error(
            "Der öffentliche VAPID-Schlüssel ist ungültig oder fehlt."
        );
    }

    const padding = "=".repeat(
        (4 - base64String.length % 4) % 4
    );

    const base64 = (
        base64String + padding
    )
        .replace(/-/g, "+")
        .replace(/_/g, "/");

    let rawData;

    try {
        rawData = window.atob(base64);
    } catch {
        throw new Error(
            "Der öffentliche VAPID-Schlüssel konnte nicht verarbeitet werden."
        );
    }

    const outputArray = new Uint8Array(
        rawData.length
    );

    for (let i = 0; i < rawData.length; i++) {
        outputArray[i] = rawData.charCodeAt(i);
    }

    return outputArray;
}


/* =========================================================
   PUSH-ABONNEMENT ERSTELLEN
========================================================= */

export async function subscribeToPush({
    vapidPublicKey = VAPID_PUBLIC_KEY
} = {}) {

    if (!isBrowser()) {
        throw new Error(
            "Push-Benachrichtigungen sind hier nicht verfügbar."
        );
    }

    const user = await getCurrentUser();

    if (!user) {
        throw new Error(
            "Du musst angemeldet sein, um Push-Benachrichtigungen einzurichten."
        );
    }

    if (!isPushSupported()) {
        throw new Error(
            "Dieser Browser unterstützt keine Push-Benachrichtigungen."
        );
    }

    if (!isNotificationSupported()) {
        throw new Error(
            "Benachrichtigungen werden nicht unterstützt."
        );
    }

    if (Notification.permission !== "granted") {
        throw new Error(
            "Bitte aktiviere zuerst die Benachrichtigungsberechtigung."
        );
    }

    if (!isValidVapidKey(vapidPublicKey)) {
        throw new Error(
            "Der öffentliche VAPID-Schlüssel wurde noch nicht eingerichtet."
        );
    }

    const registration =
        await getServiceWorkerRegistration();

    if (!registration) {
        throw new Error(
            "Der Service Worker wurde nicht gefunden. Bitte initialisiere REMINDR erneut."
        );
    }

    const applicationServerKey =
        urlBase64ToUint8Array(vapidPublicKey);

    let subscription =
        await registration.pushManager.getSubscription();

    if (!subscription) {
        subscription =
            await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey
            });
    }

    try {
        await savePushSubscription(subscription);

        return subscription;

    } catch (error) {
        console.error(
            "REMINDR: Push-Abonnement konnte nicht gespeichert werden:",
            error
        );

        throw error;
    }
}


/* =========================================================
   PUSH-ABONNEMENT IN SUPABASE SPEICHERN
========================================================= */

export async function savePushSubscription(subscription) {
    const client = requireSupabase();

    const user = await getCurrentUser();

    if (!user) {
        throw new Error(
            "Du musst angemeldet sein, um Push-Benachrichtigungen einzurichten."
        );
    }

    if (!subscription) {
        throw new Error(
            "Es wurde kein Push-Abonnement übergeben."
        );
    }

    const subscriptionData = subscription.toJSON();

    const endpoint = subscriptionData?.endpoint;
    const p256dh = subscriptionData?.keys?.p256dh;
    const auth = subscriptionData?.keys?.auth;

    if (!endpoint || !p256dh || !auth) {
        throw new Error(
            "Das Push-Abonnement enthält unvollständige Daten."
        );
    }

    const payload = {
        user_id: user.id,
        endpoint,
        p256dh,
        auth,
        user_agent: navigator.userAgent,
        updated_at: new Date().toISOString()
    };

    const { error } = await client
        .from(SUBSCRIPTION_TABLE)
        .upsert(
            payload,
            {
                onConflict: "endpoint"
            }
        );

    if (error) {
        console.error(
            "REMINDR: Push-Abonnement konnte nicht gespeichert werden:",
            error
        );

        throw error;
    }

    return true;
}


/* =========================================================
   PUSH-ABONNEMENT ENTFERNEN
========================================================= */

export async function unsubscribeFromPush() {
    if (!isPushSupported()) {
        return false;
    }

    const registration =
        await getServiceWorkerRegistration();

    if (!registration) {
        return false;
    }

    const subscription =
        await registration.pushManager.getSubscription();

    if (!subscription) {
        return true;
    }

    const endpoint = subscription.endpoint;

    const client = supabase;

    if (!client) {
        throw new Error(
            "Supabase ist nicht konfiguriert. Das Push-Abonnement kann nicht sicher entfernt werden."
        );
    }

    const user = await getCurrentUser();

    if (!user) {
        throw new Error(
            "Du musst angemeldet sein, um dein Push-Abonnement zu entfernen."
        );
    }

    /*
     * Zuerst wird der Datensatz in Supabase entfernt.
     * Erst danach wird das Browser-Abonnement beendet.
     *
     * So bleibt das Browser-Abonnement bestehen, wenn
     * die Datenbankaktion fehlschlägt.
     */

    const { error } = await client
        .from(SUBSCRIPTION_TABLE)
        .delete()
        .eq("endpoint", endpoint)
        .eq("user_id", user.id);

    if (error) {
        console.error(
            "REMINDR: Push-Datensatz konnte nicht entfernt werden:",
            error
        );

        throw error;
    }

    try {
        return await subscription.unsubscribe();

    } catch (error) {
        console.error(
            "REMINDR: Browser-Abonnement konnte nicht beendet werden:",
            error
        );

        throw error;
    }
}


/* =========================================================
   PUSH-ABONNEMENT STATUS
========================================================= */

export async function getPushSubscriptionStatus() {
    if (!isPushSupported()) {
        return {
            supported: false,
            subscribed: false,
            permission: getNotificationPermission(),
            endpoint: null
        };
    }

    const permission =
        getNotificationPermission();

    const registration =
        await getServiceWorkerRegistration();

    if (!registration) {
        return {
            supported: true,
            subscribed: false,
            permission,
            endpoint: null,
            error: "Service Worker nicht verfügbar"
        };
    }

    try {
        const subscription =
            await registration.pushManager.getSubscription();

        return {
            supported: true,
            subscribed: Boolean(subscription),
            permission,
            endpoint: subscription?.endpoint ?? null
        };

    } catch (error) {
        console.error(
            "REMINDR: Push-Status konnte nicht ermittelt werden:",
            error
        );

        return {
            supported: true,
            subscribed: false,
            permission,
            endpoint: null,
            error: "Push-Status nicht verfügbar"
        };
    }
}


/* =========================================================
   GESAMTSTATUS FÜR EINSTELLUNGEN
========================================================= */

export async function getNotificationStatus() {
    const permission =
        getNotificationPermission();

    const pushStatus =
        await getPushSubscriptionStatus();

    return {
        supported: isNotificationSupported(),
        permission,
        granted: permission === "granted",
        denied: permission === "denied",
        pushSupported: pushStatus.supported,
        pushSubscribed: pushStatus.subscribed
    };
}


/* =========================================================
   INITIALISIERUNG
========================================================= */

export async function initializeNotifications() {
    const registration =
        await registerServiceWorker();

    const status =
        await getNotificationStatus();

    console.info(
        "REMINDR: Notification-System initialisiert.",
        {
            serviceWorker: Boolean(registration),
            ...status
        }
    );

    return {
        registration,
        status
    };
}


/* =========================================================
   DEFAULT EXPORT
========================================================= */

export default {
    VAPID_PUBLIC_KEY,
    registerServiceWorker,
    getServiceWorkerRegistration,
    isNotificationSupported,
    getNotificationPermission,
    requestNotificationPermission,
    showLocalNotification,
    subscribeToPush,
    savePushSubscription,
    unsubscribeFromPush,
    getPushSubscriptionStatus,
    getNotificationStatus,
    initializeNotifications
};
