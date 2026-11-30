
/* =========================================================
   REMINDR – SUPABASE CLIENT
   Datei: js/supabase.js
   Version: 1.2.0
========================================================= */

import {
    createClient
} from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";


/* =========================================================
   1. KONFIGURATION
========================================================= */

// Hier deine echten Supabase-Projektwerte einsetzen.
//
// Supabase Dashboard:
// Project Settings → API
//
// Erlaubt:
// - Project URL
// - anon/public key
// - publishable key (sb_publishable_...)
//
// NIEMALS den Service-Role-Key verwenden!

const SUPABASE_URL = "https://wxqpmbmalvpeoyfgntrg.supabase.co";

const SUPABASE_PUBLIC_KEY = "sb_publishable_ppULjXUkMYTxeCep1QwP3g_UHugm1nN";


/* =========================================================
   2. HILFSFUNKTIONEN
========================================================= */

function normalizeEmail(email) {
    return String(email || "")
        .trim()
        .toLowerCase();
}


function isValidPassword(password) {
    return (
        typeof password === "string" &&
        password.length >= 8
    );
}


/* =========================================================
   3. KONFIGURATION PRÜFEN
========================================================= */

export function isSupabaseConfigured() {
    try {
        const url = new URL(SUPABASE_URL);

        const validProtocol =
            url.protocol === "https:" ||
            (
                url.protocol === "http:" &&
                (
                    url.hostname === "localhost" ||
                    url.hostname === "127.0.0.1"
                )
            );

        const validHost =
            url.hostname.endsWith(".supabase.co") ||
            url.hostname === "localhost" ||
            url.hostname === "127.0.0.1";

        const validKey =
            typeof SUPABASE_PUBLIC_KEY === "string" &&
            SUPABASE_PUBLIC_KEY.length > 20 &&
            SUPABASE_PUBLIC_KEY !== "DEIN_SUPABASE_PUBLIC_KEY";

        return (
            validProtocol &&
            validHost &&
            validKey
        );

    } catch {
        return false;
    }
}


/* =========================================================
   4. CLIENT INITIALISIEREN
========================================================= */

export const supabase = isSupabaseConfigured()
    ? createClient(
        SUPABASE_URL,
        SUPABASE_PUBLIC_KEY,
        {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true,
                storageKey: "remindr-auth-token"
            },

            global: {
                headers: {
                    "X-Client-Info": "REMINDR-Web-App"
                }
            }
        }
    )
    : null;


/* =========================================================
   5. CLIENT ANFORDERN
========================================================= */

export function requireSupabase() {
    if (!supabase) {
        throw new Error(
            "Supabase ist nicht konfiguriert. " +
            "Bitte SUPABASE_URL und den öffentlichen Supabase-Key " +
            "in js/supabase.js hinterlegen."
        );
    }

    return supabase;
}


/* =========================================================
   6. SESSION ABRUFEN
========================================================= */

export async function getSession() {
    const client = requireSupabase();

    const {
        data,
        error
    } = await client.auth.getSession();

    if (error) {
        throw error;
    }

    return data.session || null;
}


export async function getCurrentSession() {
    return getSession();
}


/* =========================================================
   7. AKTUELLEN BENUTZER ABRUFEN
========================================================= */

export async function getCurrentUser() {
    if (!supabase) {
        return null;
    }

    const {
        data,
        error
    } = await supabase.auth.getUser();

    if (error) {
        const message = String(
            error.message || ""
        ).toLowerCase();

        if (
            message.includes("session") ||
            message.includes("auth session missing") ||
            error.status === 401
        ) {
            return null;
        }

        throw error;
    }

    return data.user || null;
}


/* =========================================================
   8. AUTHENTIFIZIERUNGSSTATUS BEOBACHTEN
========================================================= */

export function onAuthStateChange(callback) {
    const client = requireSupabase();

    if (typeof callback !== "function") {
        throw new TypeError(
            "onAuthStateChange benötigt eine Callback-Funktion."
        );
    }

    const {
        data
    } = client.auth.onAuthStateChange(
        (event, session) => {

            /*
             * Callback zeitversetzt ausführen.
             *
             * Dadurch werden weitere Supabase-Aufrufe
             * innerhalb des Callbacks nicht direkt
             * während des Auth-Events gestartet.
             */

            setTimeout(() => {
                Promise.resolve(
                    callback(event, session)
                ).catch(error => {
                    console.error(
                        "[REMINDR] Fehler im Auth-Listener:",
                        error
                    );
                });

            }, 0);
        }
    );

    return data.subscription;
}


/* =========================================================
   9. ANMELDUNG
========================================================= */

export async function signIn(email, password) {
    const client = requireSupabase();

    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || !password) {
        throw new Error(
            "Bitte E-Mail-Adresse und Passwort eingeben."
        );
    }

    const {
        data,
        error
    } = await client.auth.signInWithPassword({
        email: normalizedEmail,
        password
    });

    if (error) {
        throw error;
    }

    return data;
}


/* =========================================================
   10. REGISTRIERUNG
========================================================= */

export async function signUp(
    email,
    password,
    displayName = ""
) {
    const client = requireSupabase();

    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail) {
        throw new Error(
            "Bitte eine E-Mail-Adresse eingeben."
        );
    }

    if (!isValidPassword(password)) {
        throw new Error(
            "Das Passwort muss mindestens 8 Zeichen enthalten."
        );
    }

    const {
        data,
        error
    } = await client.auth.signUp({
        email: normalizedEmail,
        password,

        options: {
            data: {
                display_name: String(displayName || "").trim()
            }
        }
    });

    if (error) {
        throw error;
    }

    return data;
}


/* =========================================================
   11. ABMELDUNG
========================================================= */

export async function signOut() {
    const client = requireSupabase();

    const {
        error
    } = await client.auth.signOut();

    if (error) {
        throw error;
    }

    return true;
}


/* =========================================================
   12. PASSWORT ZURÜCKSETZEN
========================================================= */

export async function resetPassword(email) {
    const client = requireSupabase();

    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail) {
        throw new Error(
            "Bitte eine E-Mail-Adresse eingeben."
        );
    }

    const redirectTo = new URL(
        "index.html",
        window.location.href
    ).href;

    const {
        data,
        error
    } = await client.auth.resetPasswordForEmail(
        normalizedEmail,
        {
            redirectTo
        }
    );

    if (error) {
        throw error;
    }

    return data;
}


/* =========================================================
   13. PASSWORT ÄNDERN
========================================================= */

export async function updatePassword(password) {
    const client = requireSupabase();

    if (!isValidPassword(password)) {
        throw new Error(
            "Das Passwort muss mindestens 8 Zeichen enthalten."
        );
    }

    const {
        data,
        error
    } = await client.auth.updateUser({
        password
    });

    if (error) {
        throw error;
    }

    return data;
}


/* =========================================================
   14. STATUS
========================================================= */

export const supabaseConfigured =
    isSupabaseConfigured();


/* =========================================================
   15. DEFAULT EXPORT
========================================================= */

export default {
    supabase,

    isSupabaseConfigured,
    supabaseConfigured,

    requireSupabase,

    getSession,
    getCurrentSession,
    getCurrentUser,

    onAuthStateChange,

    signIn,
    signUp,
    signOut,

    resetPassword,
    updatePassword
};
