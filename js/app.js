
import {
    supabase,
    onAuthStateChange,
    isSupabaseConfigured
} from "./supabase.js";

import {
    initializeStorage
} from "./storage.js";

import {
    initializeAuth,
    login,
    register,
    logout
} from "./auth.js";

import {
    initializeReminders,
    syncReminders
} from "./reminders.js";

import {
    initializeNotifications
} from "./notifications.js";

import {
    initializeSharedReminders
} from "./shared.js";

import {
    initializeUI,
    refreshUI,
    showToast,
    openModal,
    closeModal,
    switchView
} from "./ui.js";


/* =========================================================
   REMINDR – APP CONFIGURATION
========================================================= */

const APP = {
    name: "REMINDR",
    version: "1.1.0",
    debug: true
};

let currentUser = null;
let authMode = "login";

let applicationInitialized = false;
let applicationStarting = false;

let authListener = null;
let syncInProgress = false;

let connectionMonitoringInitialized = false;
let authenticationEventsInitialized = false;
let applicationEventsInitialized = false;
let automaticSyncInitialized = false;
let installPromptInitialized = false;


/* =========================================================
   DEBUG
========================================================= */

function log(...args) {
    if (APP.debug) {
        console.log(`[${APP.name}]`, ...args);
    }
}

function logError(message, error) {
    console.error(`[${APP.name}] ${message}`, error);
}


/* =========================================================
   CONNECTION STATUS
========================================================= */

function updateConnectionStatus() {
    const status = document.getElementById(
        "connection-status"
    );

    if (!status) return;

    const online = navigator.onLine;

    status.classList.toggle("online", online);
    status.classList.toggle("offline", !online);

    const label = status.querySelector(
        ".connection-label"
    );

    if (label) {
        label.textContent = online
            ? "Online"
            : "Offline";
    }
}


function initializeConnectionMonitoring() {
    if (connectionMonitoringInitialized) return;

    connectionMonitoringInitialized = true;

    window.addEventListener("online", async () => {
        updateConnectionStatus();

        showToast(
            "Internetverbindung wiederhergestellt.",
            "success"
        );

        await synchronizeApplication();
    });

    window.addEventListener("offline", () => {
        updateConnectionStatus();

        showToast(
            "REMINDR ist jetzt offline verfügbar.",
            "warning"
        );
    });

    updateConnectionStatus();
}


/* =========================================================
   LOADING SCREEN
========================================================= */

function showApplicationLoading() {
    document.getElementById("app-loader")
        ?.classList.remove("hidden");
}


function hideApplicationLoading() {
    document.getElementById("app-loader")
        ?.classList.add("hidden");
}


/* =========================================================
   AUTHENTICATION UI
========================================================= */

function updateAuthenticationUI(user) {
    const userName = document.getElementById("sidebar-user-name");
    const userEmail = document.getElementById("sidebar-user-email");
    const accountButton = document.getElementById("settings-account-button");

    if (userName) {
        userName.textContent = user
            ? user.user_metadata?.display_name ||
              user.email?.split("@")[0] ||
              "Mein Konto"
            : "Nicht angemeldet";
    }

    if (userEmail) {
        userEmail.textContent = user?.email || "Gastmodus";
    }

    if (accountButton) {
        accountButton.textContent = user
            ? "Abmelden"
            : "Anmelden / Registrieren";
    }
}


/* =========================================================
   AUTHENTICATION TABS
========================================================= */

function showAuthMode(mode) {
    authMode = mode === "register" ? "register" : "login";

    const registering = authMode === "register";
    const title = document.getElementById("auth-title");
    const nameGroup = document.getElementById("auth-name-group");
    const nameInput = document.getElementById("auth-name");
    const submitButton = document.getElementById("auth-submit");
    const switchText = document.getElementById("auth-switch-text");
    const switchButton = document.getElementById("auth-switch-button");

    if (title) {
        title.textContent = registering
            ? "Konto erstellen"
            : "Willkommen zurück";
    }

    if (nameGroup) {
        nameGroup.hidden = !registering;
    }

    if (nameInput) {
        nameInput.required = false;
        nameInput.autocomplete = registering ? "name" : "off";
    }

    if (submitButton) {
        submitButton.textContent = registering
            ? "Registrieren"
            : "Anmelden";
    }

    if (switchText) {
        switchText.textContent = registering
            ? "Bereits ein Konto?"
            : "Noch kein Konto?";
    }

    if (switchButton) {
        switchButton.textContent = registering
            ? "Anmelden"
            : "Registrieren";
    }
}


/* =========================================================
   AUTHENTICATION EVENTS
========================================================= */

function initializeAuthenticationEvents() {
    if (authenticationEventsInitialized) return;

    authenticationEventsInitialized = true;

    const authForm = document.getElementById(
        "auth-form"
    );

    authForm?.addEventListener("submit", async event => {
        event.preventDefault();

        const email = document.getElementById("auth-email")?.value.trim();
        const password = document.getElementById("auth-password")?.value;
        const displayName = document.getElementById("auth-name")?.value.trim();
        const errorElement = document.getElementById("auth-error");

        if (!email || !password) {
            showToast(
                "Bitte E-Mail-Adresse und Passwort eingeben.",
                "warning"
            );
            return;
        }

        if (errorElement) {
            errorElement.textContent = "";
        }

        try {
            if (authMode === "register") {
                const result = await register(
                    email,
                    password,
                    displayName
                );

                if (result?.requiresEmailConfirmation) {
                    closeModal("auth-modal");
                    showToast(
                        "Konto erstellt. Bitte bestätige deine E-Mail-Adresse.",
                        "success",
                        7000
                    );
                    return;
                }

                closeModal("auth-modal");
                showToast("Dein Konto wurde erstellt.", "success");
            } else {
                await login(email, password);
                closeModal("auth-modal");
                showToast("Willkommen zurück!", "success");
            }

        } catch (error) {
            logError("Authentifizierung fehlgeschlagen", error);

            if (errorElement) {
                errorElement.textContent =
                    error.message || "Anmeldung fehlgeschlagen.";
            }

            showToast(error.message || "Anmeldung fehlgeschlagen.", "error");
        }
    });

    document.getElementById("auth-switch-button")
        ?.addEventListener("click", () => {
            showAuthMode(authMode === "login" ? "register" : "login");
        });

    const handleAccountAction = async () => {
        if (currentUser) {
            try {
                await logout();

                showToast(
                    "Du wurdest abgemeldet.",
                    "success"
                );

            } catch (error) {
                showToast(
                    error.message || "Abmeldung fehlgeschlagen.",
                    "error"
                );
            }

        } else {
            openModal("auth-modal");
            showAuthMode("login");
        }
    };

    document.getElementById("settings-account-button")
        ?.addEventListener("click", handleAccountAction);

    document.getElementById("account-button")
        ?.addEventListener("click", () => switchView("settings"));

    showAuthMode("login");
}


/* =========================================================
   AUTH STATE
========================================================= */

async function handleAuthenticationChange(user) {
    const previousUserId = currentUser?.id || null;
    const nextUserId = user?.id || null;

    currentUser = user || null;

    updateAuthenticationUI(currentUser);

    /*
     * Keine erneute Initialisierung,
     * wenn derselbe Benutzer aktiv bleibt.
     */

    if (previousUserId === nextUserId) {
        return;
    }

    if (currentUser) {
        log(
            "Benutzer angemeldet:",
            currentUser.email
        );

        try {
            await initializeReminders();

            await initializeSharedReminders();

            await synchronizeApplication();

            await refreshUI();

        } catch (error) {
            logError(
                "Benutzerbereich konnte nicht initialisiert werden",
                error
            );

            showToast(
                "Einige Daten konnten nicht geladen werden.",
                "warning"
            );
        }

    } else {
        log("Kein Benutzer angemeldet.");

        await initializeReminders();

        await refreshUI();
    }
}


/* =========================================================
   SYNCHRONISATION
========================================================= */

async function synchronizeApplication() {
    if (!navigator.onLine || !currentUser) {
        return false;
    }

    if (!supabase || syncInProgress) {
        return false;
    }

    syncInProgress = true;

    try {
        log("Synchronisierung gestartet.");

        await syncReminders();

        log("Synchronisierung abgeschlossen.");

        return true;

    } catch (error) {
        logError(
            "Synchronisierung fehlgeschlagen",
            error
        );

        showToast(
            error.message || "Synchronisierung mit Supabase fehlgeschlagen.",
            "error"
        );

        return false;

    } finally {
        syncInProgress = false;
    }
}


/* =========================================================
   AUTOMATISCHE SYNCHRONISATION
========================================================= */

function initializeAutomaticSync() {
    if (automaticSyncInitialized) return;

    automaticSyncInitialized = true;

    /*
     * Die Online-Synchronisierung wird bereits
     * durch initializeConnectionMonitoring()
     * ausgelöst. Deshalb hier kein zweiter
     * Online-Listener.
     */

    document.addEventListener(
        "visibilitychange",
        () => {
            if (
                document.visibilityState === "visible"
            ) {
                synchronizeApplication();
            }
        }
    );
}


/* =========================================================
   APPLICATION EVENTS
========================================================= */

function initializeApplicationEvents() {
    if (applicationEventsInitialized) return;

    applicationEventsInitialized = true;

    document.addEventListener(
        "remindr:viewchange",
        event => {
            log(
                "Ansicht gewechselt:",
                event.detail?.view || "Unbekannt"
            );
        }
    );

    document.addEventListener(
        "visibilitychange",
        () => {
            if (
                document.visibilityState === "visible"
            ) {
                log("REMINDR wieder aktiv.");
            }
        }
    );
}


/* =========================================================
   PWA INSTALLATION
========================================================= */

let deferredInstallPrompt = null;

function initializeInstallPrompt() {
    if (installPromptInitialized) return;

    installPromptInitialized = true;

    window.addEventListener(
        "beforeinstallprompt",
        event => {
            event.preventDefault();

            deferredInstallPrompt = event;

            const installButton = document.getElementById(
                "install-app"
            );

            if (installButton) {
                installButton.hidden = false;
            }
        }
    );

    document.getElementById(
        "install-app"
    )?.addEventListener("click", async () => {
        if (!deferredInstallPrompt) {
            return;
        }

        try {
            deferredInstallPrompt.prompt();

            const result =
                await deferredInstallPrompt.userChoice;

            log(
                "Installationsentscheidung:",
                result.outcome
            );

        } catch (error) {
            logError(
                "PWA-Installation fehlgeschlagen",
                error
            );

        } finally {
            deferredInstallPrompt = null;

            const installButton = document.getElementById(
                "install-app"
            );

            if (installButton) {
                installButton.hidden = true;
            }
        }
    });

    window.addEventListener(
        "appinstalled",
        () => {
            showToast(
                "REMINDR wurde installiert.",
                "success"
            );

            deferredInstallPrompt = null;
        }
    );
}


/* =========================================================
   SUPABASE INITIALIZATION
========================================================= */

async function initializeSupabaseAuthentication() {
    if (!isSupabaseConfigured()) {
        log("Supabase ist noch nicht konfiguriert.");

        showToast(
            "Bitte konfiguriere zuerst deine Supabase-Verbindung.",
            "warning",
            6000
        );

        currentUser = null;
        updateAuthenticationUI(null);

        return;
    }

    try {
        currentUser = await initializeAuth();

        updateAuthenticationUI(currentUser);

        if (currentUser) {
            await initializeReminders();

            await initializeSharedReminders();

            await synchronizeApplication();
        }

        /*
         * WICHTIG:
         * Supabase übergibt (event, session),
         * nicht direkt den Benutzer.
         */

        authListener = onAuthStateChange(
            async (event, session) => {
                log("Auth-Ereignis:", event);

                const user = session?.user || null;

                await handleAuthenticationChange(user);
            }
        );

    } catch (error) {
        logError(
            "Supabase-Authentifizierung konnte nicht initialisiert werden",
            error
        );

        currentUser = null;
        updateAuthenticationUI(null);

        showToast(
            "Die Anmeldung ist momentan nicht verfügbar. Der Offline-Bereich bleibt nutzbar.",
            "warning",
            7000
        );
    }
}


/* =========================================================
   INITIALIZATION
========================================================= */

async function initializeApplication() {
    if (applicationInitialized || applicationStarting) {
        return;
    }

    applicationStarting = true;

    showApplicationLoading();

    log(
        `REMINDR Version ${APP.version} wird gestartet.`
    );

    try {
        /* 1. IndexedDB */

        await initializeStorage();

        log("Lokaler Speicher initialisiert.");


        /* 2. Oberfläche */

        await initializeUI();

        log("Benutzeroberfläche initialisiert.");


        /* 3. Netzwerkstatus */

        initializeConnectionMonitoring();


        /* 4. Auth-Formulare */

        initializeAuthenticationEvents();


        /* 5. Allgemeine Events */

        initializeApplicationEvents();


        /* 6. Automatische Synchronisierung */

        initializeAutomaticSync();


        /* 7. PWA */

        initializeInstallPrompt();


        /* 8. Benachrichtigungen */

        try {
            await initializeNotifications();

            log("Benachrichtigungen initialisiert.");

        } catch (error) {
            logError(
                "Benachrichtigungen konnten nicht initialisiert werden",
                error
            );
        }


        /* 9. Supabase und Benutzer */

        await initializeSupabaseAuthentication();


        /* 10. Oberfläche aktualisieren */

        await refreshUI();


        applicationInitialized = true;

        log("REMINDR erfolgreich gestartet.");

    } catch (error) {
        logError(
            "Initialisierung fehlgeschlagen",
            error
        );

        showToast(
            "REMINDR konnte nicht vollständig gestartet werden.",
            "error",
            6000
        );

    } finally {
        applicationStarting = false;

        hideApplicationLoading();
    }
}


/* =========================================================
   APP START
========================================================= */

if (document.readyState === "loading") {
    document.addEventListener(
        "DOMContentLoaded",
        initializeApplication,
        { once: true }
    );

} else {
    initializeApplication();
}


/* =========================================================
   EXPORTS
========================================================= */

export {
    initializeApplication,
    synchronizeApplication,
    currentUser
};
