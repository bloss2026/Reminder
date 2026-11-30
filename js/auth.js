
/* =========================================================
   REMINDR – AUTHENTIFIZIERUNG
   Datei: js/auth.js
========================================================= */

import {
    supabase,
    requireSupabase,
    getCurrentUser,
    getCurrentSession,
    onAuthStateChange
} from "./supabase.js";


/* =========================================================
   1. VALIDIERUNG
========================================================= */

function validateEmail(email) {
    const value = String(email || "").trim();

    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}


function validatePassword(password) {
    if (
        typeof password !== "string" ||
        password.length < 8
    ) {
        throw new Error(
            "Das Passwort muss mindestens 8 Zeichen enthalten."
        );
    }
}


/* =========================================================
   2. FEHLERBEHANDLUNG
========================================================= */

export function handleAuthError(error) {
    const message = String(
        error?.message || ""
    ).toLowerCase();

    if (
        message.includes("invalid login credentials") ||
        message.includes("invalid_credentials")
    ) {
        return new Error(
            "E-Mail-Adresse oder Passwort ist nicht korrekt."
        );
    }

    if (message.includes("email not confirmed")) {
        return new Error(
            "Bitte bestätige zuerst deine E-Mail-Adresse."
        );
    }

    if (message.includes("user already registered")) {
        return new Error(
            "Für diese E-Mail-Adresse existiert bereits ein Konto."
        );
    }

    if (message.includes("password should be at least")) {
        return new Error(
            "Das Passwort muss mindestens 8 Zeichen enthalten."
        );
    }

    if (
        message.includes("network") ||
        message.includes("fetch") ||
        message.includes("failed to fetch")
    ) {
        return new Error(
            "Keine Verbindung zu Supabase. Bitte Internetverbindung prüfen."
        );
    }

    if (
        message.includes("rate limit") ||
        message.includes("too many requests")
    ) {
        return new Error(
            "Zu viele Versuche. Bitte warte kurz und versuche es erneut."
        );
    }

    return new Error(
        error?.message ||
        "Ein Authentifizierungsfehler ist aufgetreten."
    );
}


/* =========================================================
   3. BENUTZERPROFIL ERSTELLEN / AKTUALISIEREN
========================================================= */

export async function ensureUserProfile(user) {
    if (!user?.id) {
        throw new Error(
            "Benutzerprofil benötigt eine gültige Benutzer-ID."
        );
    }

    const client = requireSupabase();

    const profile = {
        id: user.id,
        email: user.email || ""
    };

    const { data, error } = await client
        .from("profiles")
        .upsert(
            profile,
            { onConflict: "id" }
        )
        .select("id, email")
        .single();

    if (error) {
        console.error(
            "[REMINDR] Profil konnte nicht gespeichert werden:",
            error
        );

        return {
            success: false,
            profile: null,
            error
        };
    }

    return {
        success: true,
        profile: data,
        error: null
    };
}


/* =========================================================
   4. BENUTZERPROFIL ABRUFEN
========================================================= */

export async function getUserProfile(userId) {
    if (!userId) return null;

    const client = requireSupabase();

    const { data, error } = await client
        .from("profiles")
        .select("id, email")
        .eq("id", userId)
        .maybeSingle();

    if (error) {
        console.error(
            "[REMINDR] Profil konnte nicht geladen werden:",
            error
        );

        throw error;
    }

    return data || null;
}


/* =========================================================
   5. REGISTRIEREN
========================================================= */

export async function registerUser({
    email,
    password,
    displayName = ""
} = {}) {
    try {
        const normalizedEmail = String(email || "")
            .trim()
            .toLowerCase();

        if (!validateEmail(normalizedEmail)) {
            throw new Error(
                "Bitte gib eine gültige E-Mail-Adresse ein."
            );
        }

        validatePassword(password);

        const client = requireSupabase();

        const { data, error } = await client.auth.signUp({
            email: normalizedEmail,
            password,

            options: {
                data: {
                    display_name: String(displayName || "").trim()
                }
            }
        });

        if (error) throw error;

        const user = data.user;
        const session = data.session || null;

        if (user && session) {
            await ensureUserProfile(user);
        }

        return {
            success: true,
            user: user || null,
            session,

            requiresEmailConfirmation: Boolean(
                user && !session
            ),

            message: session
                ? "Konto wurde erstellt."
                : "Bitte bestätige deine E-Mail-Adresse."
        };

    } catch (error) {
        throw handleAuthError(error);
    }
}


/* =========================================================
   6. ANMELDEN
========================================================= */

export async function loginUser({
    email,
    password
} = {}) {
    try {
        const normalizedEmail = String(email || "")
            .trim()
            .toLowerCase();

        if (!validateEmail(normalizedEmail)) {
            throw new Error(
                "Bitte gib eine gültige E-Mail-Adresse ein."
            );
        }

        if (!password) {
            throw new Error(
                "Bitte gib dein Passwort ein."
            );
        }

        const client = requireSupabase();

        const { data, error } =
            await client.auth.signInWithPassword({
                email: normalizedEmail,
                password
            });

        if (error) throw error;

        if (data.user) {
            await ensureUserProfile(data.user);
        }

        return {
            success: true,
            user: data.user,
            session: data.session
        };

    } catch (error) {
        throw handleAuthError(error);
    }
}


/* =========================================================
   7. ABMELDEN
========================================================= */

export async function logoutUser() {
    try {
        const client = requireSupabase();

        const { error } = await client.auth.signOut();

        if (error) throw error;

        return {
            success: true
        };

    } catch (error) {
        throw handleAuthError(error);
    }
}


/* =========================================================
   8. AKTUELLEN BENUTZER ABRUFEN
========================================================= */

export async function getAuthenticatedUser() {
    return getCurrentUser();
}


/* =========================================================
   9. AKTUELLE SESSION ABRUFEN
========================================================= */

export async function getAuthenticatedSession() {
    return getCurrentSession();
}


/* =========================================================
   10. PASSWORT ZURÜCKSETZEN
========================================================= */

export async function requestPasswordReset(email) {
    try {
        const normalizedEmail = String(email || "")
            .trim()
            .toLowerCase();

        if (!validateEmail(normalizedEmail)) {
            throw new Error(
                "Bitte gib eine gültige E-Mail-Adresse ein."
            );
        }

        const client = requireSupabase();

        const redirectTo = new URL(
            "index.html",
            window.location.href
        ).href;

        const { error } =
            await client.auth.resetPasswordForEmail(
                normalizedEmail,
                { redirectTo }
            );

        if (error) throw error;

        return {
            success: true,
            message:
                "Falls ein Konto existiert, wurde eine E-Mail versendet."
        };

    } catch (error) {
        throw handleAuthError(error);
    }
}


/* =========================================================
   11. PASSWORT ÄNDERN
========================================================= */

export async function updatePassword(newPassword) {
    try {
        validatePassword(newPassword);

        const client = requireSupabase();

        const { data, error } =
            await client.auth.updateUser({
                password: newPassword
            });

        if (error) throw error;

        return {
            success: true,
            user: data.user
        };

    } catch (error) {
        throw handleAuthError(error);
    }
}


/* =========================================================
   12. AUTH-STATUS BEOBACHTEN
========================================================= */

export function observeAuthState(callback) {
    if (typeof callback !== "function") {
        throw new TypeError(
            "observeAuthState benötigt eine Callback-Funktion."
        );
    }

    return onAuthStateChange((event, session) => {
        callback({
            event,
            session,
            user: session?.user || null
        });
    });
}


/* =========================================================
   13. AUTHENTIFIZIERUNG INITIALISIEREN
========================================================= */

export async function initializeAuth() {
    if (!supabase) {
        console.warn(
            "[REMINDR] Supabase ist nicht konfiguriert."
        );

        return null;
    }

    try {
        const session = await getCurrentSession();

        if (session?.user) {
            await ensureUserProfile(session.user);
        }

        return session?.user || null;

    } catch (error) {
        console.error(
            "[REMINDR] Auth-Initialisierung fehlgeschlagen:",
            error
        );

        throw error;
    }
}


/* =========================================================
   14. KOMPATIBILITÄT MIT APP.JS
========================================================= */

export function login(email, password) {
    return loginUser({
        email,
        password
    });
}


export function register(email, password, displayName = "") {
    return registerUser({
        email,
        password,
        displayName
    });
}


export function logout() {
    return logoutUser();
}


/* =========================================================
   15. STANDARD-EXPORT
========================================================= */

export default {
    registerUser,
    loginUser,
    logoutUser,

    getAuthenticatedUser,
    getAuthenticatedSession,

    requestPasswordReset,
    updatePassword,

    ensureUserProfile,
    getUserProfile,

    observeAuthState,
    initializeAuth,

    login,
    register,
    logout
};
