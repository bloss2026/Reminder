
import {
    requireSupabase,
    getCurrentUser
} from "./supabase.js";

const REMINDERS_TABLE = "remindr_reminders";
const PROFILES_TABLE = "profiles";


/* =========================================================
   HILFSFUNKTIONEN
========================================================= */

function normalizeEmail(email) {
    return String(email || "")
        .trim()
        .toLowerCase();
}


function validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}


function createShareError(message) {
    return new Error(message);
}


async function requireUser() {
    const user = await getCurrentUser();

    if (!user) {
        throw createShareError(
            "Du musst angemeldet sein, um Erinnerungen zu teilen."
        );
    }

    return user;
}


function normalizeReminderId(reminderId) {
    if (
        reminderId === null ||
        reminderId === undefined ||
        String(reminderId).trim() === ""
    ) {
        throw createShareError(
            "Die Erinnerungs-ID ist ungültig."
        );
    }

    return reminderId;
}


function getCurrentTimestamp() {
    return new Date().toISOString();
}


function handleSupabaseError(error, fallbackMessage) {
    console.error("REMINDR Sharing:", error);

    if (error?.code === "42501") {
        return createShareError(
            "Du hast keine Berechtigung für diese Aktion."
        );
    }

    if (error?.code === "23505") {
        return createShareError(
            "Diese Freigabe existiert bereits."
        );
    }

    if (error?.code === "PGRST116") {
        return createShareError(
            "Die Erinnerung wurde nicht gefunden oder ist nicht verfügbar."
        );
    }

    return createShareError(
        fallbackMessage
    );
}


/* =========================================================
   BENUTZER ÜBER E-MAIL FINDEN

   HINWEIS:
   Die direkte Profilsuche funktioniert nur mit einer
   entsprechend eingeschränkten SELECT-RLS-Policy.

   Für eine produktive Anwendung ist eine serverseitige
   Edge Function die sicherere Lösung.
========================================================= */

export async function findUserByEmail(email) {
    const client = requireSupabase();

    const normalizedEmail = normalizeEmail(email);

    if (!validateEmail(normalizedEmail)) {
        throw createShareError(
            "Bitte gib eine gültige E-Mail-Adresse ein."
        );
    }

    const currentUser = await requireUser();

    if (
        normalizedEmail === normalizeEmail(currentUser.email)
    ) {
        throw createShareError(
            "Du kannst keine Erinnerung mit dir selbst teilen."
        );
    }

    const { data, error } = await client
        .from(PROFILES_TABLE)
        .select("id,email")
        .eq("email", normalizedEmail)
        .maybeSingle();

    if (error) {
        throw handleSupabaseError(
            error,
            "Die Benutzersuche ist derzeit nicht verfügbar."
        );
    }

    if (!data) {
        throw createShareError(
            "Es wurde kein REMINDR-Konto mit dieser E-Mail-Adresse gefunden."
        );
    }

    if (!data.id) {
        throw createShareError(
            "Das Benutzerprofil ist unvollständig."
        );
    }

    return {
        id: data.id,
        email: data.email
    };
}


/* =========================================================
   ERINNERUNG TEILEN
========================================================= */

export async function shareReminder(
    reminderId,
    recipientEmail
) {
    const client = requireSupabase();
    const user = await requireUser();

    const id = normalizeReminderId(reminderId);
    const email = normalizeEmail(recipientEmail);

    if (!validateEmail(email)) {
        throw createShareError(
            "Bitte gib eine gültige E-Mail-Adresse ein."
        );
    }

    const recipient = await findUserByEmail(email);

    if (recipient.id === user.id) {
        throw createShareError(
            "Du kannst keine Erinnerung mit dir selbst teilen."
        );
    }

    const { data: reminder, error: reminderError } = await client
        .from(REMINDERS_TABLE)
        .select("*")
        .eq("id", id)
        .eq("owner_id", user.id)
        .maybeSingle();

    if (reminderError) {
        throw handleSupabaseError(
            reminderError,
            "Die Erinnerung konnte nicht geladen werden."
        );
    }

    if (!reminder) {
        throw createShareError(
            "Die Erinnerung wurde nicht gefunden oder gehört dir nicht."
        );
    }

    if (reminder.reminder_type === "shared") {
        throw createShareError(
            "Diese Erinnerung ist bereits geteilt."
        );
    }

    const { data, error } = await client
        .from(REMINDERS_TABLE)
        .update({
            recipient_id: recipient.id,
            reminder_type: "shared",
            updated_at: getCurrentTimestamp()
        })
        .eq("id", id)
        .eq("owner_id", user.id)
        .select()
        .single();

    if (error) {
        throw handleSupabaseError(
            error,
            "Die Erinnerung konnte nicht geteilt werden."
        );
    }

    return data;
}


/* =========================================================
   GEMEINSAME ERINNERUNGEN LADEN
========================================================= */

export async function getSharedReminders() {
    const client = requireSupabase();
    const user = await requireUser();

    const { data, error } = await client
        .from(REMINDERS_TABLE)
        .select("*")
        .eq("reminder_type", "shared")
        .or(
            `owner_id.eq.${user.id},recipient_id.eq.${user.id}`
        )
        .order("due_at", {
            ascending: true,
            nullsFirst: false
        });

    if (error) {
        throw handleSupabaseError(
            error,
            "Gemeinsame Erinnerungen konnten nicht geladen werden."
        );
    }

    return (data || []).map(reminder => ({
        ...reminder,
        isOwner: reminder.owner_id === user.id,
        isRecipient: reminder.recipient_id === user.id
    }));
}


/* =========================================================
   EINGEHENDE ERINNERUNGEN
========================================================= */

export async function getReceivedReminders() {
    const client = requireSupabase();
    const user = await requireUser();

    const { data, error } = await client
        .from(REMINDERS_TABLE)
        .select("*")
        .eq("recipient_id", user.id)
        .eq("reminder_type", "shared")
        .order("due_at", {
            ascending: true,
            nullsFirst: false
        });

    if (error) {
        throw handleSupabaseError(
            error,
            "Empfangene Erinnerungen konnten nicht geladen werden."
        );
    }

    return data || [];
}


/* =========================================================
   VOM BENUTZER GETEILTE ERINNERUNGEN
========================================================= */

export async function getSentSharedReminders() {
    const client = requireSupabase();
    const user = await requireUser();

    const { data, error } = await client
        .from(REMINDERS_TABLE)
        .select("*")
        .eq("owner_id", user.id)
        .eq("reminder_type", "shared")
        .order("due_at", {
            ascending: true,
            nullsFirst: false
        });

    if (error) {
        throw handleSupabaseError(
            error,
            "Deine geteilten Erinnerungen konnten nicht geladen werden."
        );
    }

    return data || [];
}


/* =========================================================
   TEILUNG AUFHEBEN

   Nur der Eigentümer darf seine Freigabe aufheben.
========================================================= */

export async function unshareReminder(reminderId) {
    const client = requireSupabase();
    const user = await requireUser();

    const id = normalizeReminderId(reminderId);

    const { data, error } = await client
        .from(REMINDERS_TABLE)
        .update({
            recipient_id: null,
            reminder_type: "personal",
            updated_at: getCurrentTimestamp()
        })
        .eq("id", id)
        .eq("owner_id", user.id)
        .eq("reminder_type", "shared")
        .select()
        .maybeSingle();

    if (error) {
        throw handleSupabaseError(
            error,
            "Die Freigabe konnte nicht aufgehoben werden."
        );
    }

    if (!data) {
        throw createShareError(
            "Die Erinnerung wurde nicht gefunden oder du bist nicht der Eigentümer."
        );
    }

    return data;
}


/* =========================================================
   GEMEINSAME ERINNERUNG ERLEDIGEN

   Nur der Empfänger darf diesen Status über diese Funktion
   verändern.
========================================================= */

export async function completeSharedReminder(reminderId) {
    const client = requireSupabase();
    const user = await requireUser();

    const id = normalizeReminderId(reminderId);
    const timestamp = getCurrentTimestamp();

    const { data, error } = await client
        .from(REMINDERS_TABLE)
        .update({
            completed: true,
            completed_at: timestamp,
            updated_at: timestamp
        })
        .eq("id", id)
        .eq("recipient_id", user.id)
        .eq("reminder_type", "shared")
        .select()
        .maybeSingle();

    if (error) {
        throw handleSupabaseError(
            error,
            "Die gemeinsame Erinnerung konnte nicht erledigt werden."
        );
    }

    if (!data) {
        throw createShareError(
            "Du kannst diese gemeinsame Erinnerung nicht bearbeiten."
        );
    }

    return data;
}


/* =========================================================
   GEMEINSAME ERINNERUNG WIEDER ÖFFNEN
========================================================= */

export async function reopenSharedReminder(reminderId) {
    const client = requireSupabase();
    const user = await requireUser();

    const id = normalizeReminderId(reminderId);

    const { data, error } = await client
        .from(REMINDERS_TABLE)
        .update({
            completed: false,
            completed_at: null,
            updated_at: getCurrentTimestamp()
        })
        .eq("id", id)
        .eq("recipient_id", user.id)
        .eq("reminder_type", "shared")
        .select()
        .maybeSingle();

    if (error) {
        throw handleSupabaseError(
            error,
            "Die gemeinsame Erinnerung konnte nicht wieder geöffnet werden."
        );
    }

    if (!data) {
        throw createShareError(
            "Du kannst diese gemeinsame Erinnerung nicht bearbeiten."
        );
    }

    return data;
}


/* =========================================================
   EMPFANGENE ERINNERUNG ENTFERNEN

   Aktuell bewusst deaktiviert.

   Der Empfänger darf nicht die Original-Erinnerung löschen.
   Für diese Funktion benötigen wir später beispielsweise
   eine eigene Tabelle für ausgeblendete Freigaben.
========================================================= */

export async function removeReceivedReminder(reminderId) {
    normalizeReminderId(reminderId);

    await requireUser();

    throw createShareError(
        "Das Entfernen empfangener Erinnerungen ist noch nicht aktiviert."
    );
}


/* =========================================================
   SHARING ÜBERSICHT
========================================================= */

export async function getSharingOverview() {
    const [
        shared,
        received,
        sent
    ] = await Promise.all([
        getSharedReminders(),
        getReceivedReminders(),
        getSentSharedReminders()
    ]);

    return {
        shared,
        received,
        sent,
        total: shared.length,
        receivedCount: received.length,
        sentCount: sent.length
    };
}


/* =========================================================
   INITIALISIERUNG
========================================================= */

export async function initializeSharedReminders() {
    try {
        const user = await getCurrentUser();

        if (!user) {
            return {
                initialized: false,
                reason: "not-authenticated"
            };
        }

        return {
            initialized: true,
            userId: user.id
        };

    } catch (error) {
        console.error(
            "REMINDR: Sharing konnte nicht initialisiert werden:",
            error
        );

        return {
            initialized: false,
            error
        };
    }
}


/* =========================================================
   DEFAULT EXPORT
========================================================= */

export default {
    findUserByEmail,
    shareReminder,
    getSharedReminders,
    getReceivedReminders,
    getSentSharedReminders,
    unshareReminder,
    completeSharedReminder,
    reopenSharedReminder,
    removeReceivedReminder,
    getSharingOverview,
    initializeSharedReminders
};
