
/* =========================================================
   REMINDR – REMINDER ENGINE
   Datei: js/reminders.js
   Version: 2.1.0

   LOCAL-FIRST WITH SUPABASE SYNC

   - IndexedDB für schnellen Offline-Zugriff
   - Supabase-Synchronisierung für angemeldete Benutzer
   - Offline-Änderungen werden später übertragen
   - Kompatibel mit storage.js
   - Kompatibel mit calendar.js und ui.js
========================================================= */

import {
    saveReminder,
    getReminder,
    getAllReminders,
    deleteReminder as deleteLocalReminder,
    addSyncTask,
    getSyncTasks,
    removeSyncTask
} from "./storage.js";

import {
    supabase,
    getCurrentSession,
    requireSupabase
} from "./supabase.js";

let activeUserId = null;

async function getSessionUser() {
    if (!supabase) {
        return null;
    }

    const session = await getCurrentSession();

    return session?.user || null;
}


/* =========================================================
   1. HILFSFUNKTIONEN
========================================================= */

function getNow() {
    return new Date().toISOString();
}


function createId() {
    if (crypto.randomUUID) {
        return crypto.randomUUID();
    }

    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
        /[xy]/g,
        character => {
            const random = Math.random() * 16 | 0;
            const value = character === "x"
                ? random
                : (random & 0x3 | 0x8);

            return value.toString(16);
        }
    );
}


function isValidDate(value) {
    const date = new Date(value);

    return !Number.isNaN(date.getTime());
}


function getLocalDateKey(date) {
    const d = new Date(date);

    if (!isValidDate(d)) return "";

    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function getVisibleReminders(reminders) {
    if (!activeUserId) {
        return reminders.filter(reminder =>
            !reminder.userId && !reminder.owner_id
        );
    }

    return reminders.filter(reminder => {
        const ownerId = reminder.userId || reminder.owner_id;

        return !ownerId || ownerId === activeUserId;
    });
}

function toSupabaseReminder(reminder, userId) {
    const categoryAliases = {
        private: "family",
        important: "other"
    };

    const priorityAliases = {
        normal: "medium",
        urgent: "high"
    };

    const category = categoryAliases[reminder.category] ||
        reminder.category ||
        "personal";

    const priority = priorityAliases[reminder.priority] ||
        reminder.priority ||
        "medium";

    return {
        id: reminder.id,
        owner_id: userId,
        recipient_id: reminder.recipient_id || null,
        title: reminder.title,
        description: reminder.description || "",
        due_at: reminder.due_at || null,
        category,
        priority,
        repeat_rule: reminder.repeat_rule || reminder.repeat || "none",
        reminder_type: reminder.reminder_type === "shared"
            ? "shared"
            : "personal",
        completed: Boolean(reminder.completed ?? reminder.done),
        completed_at: reminder.completed_at || null,
        created_at: reminder.created_at || getNow(),
        updated_at: reminder.updated_at || reminder.updatedAt || getNow()
    };
}

function fromSupabaseReminder(record) {
    const dueAt = record.due_at
        ? new Date(record.due_at)
        : null;

    return {
        ...record,
        date: dueAt && isValidDate(dueAt)
            ? getLocalDateKey(dueAt)
            : null,
        time: dueAt && isValidDate(dueAt)
            ? `${String(dueAt.getHours()).padStart(2, "0")}:${String(dueAt.getMinutes()).padStart(2, "0")}`
            : null,
        repeat: record.repeat_rule || "none",
        userId: record.owner_id,
        syncStatus: "synced",
        updatedAt: record.updated_at || record.created_at
    };
}

async function saveAndSync(reminder, user) {
    await saveReminder(reminder);

    if (!user || typeof navigator === "undefined" || !navigator.onLine) {
        return reminder;
    }

    try {
        await syncReminders();
    } catch (error) {
        throw new Error(
            `Lokal gespeichert, aber Supabase-Synchronisierung fehlgeschlagen: ${error.message}`
        );
    }

    return reminder;
}


function normalizeDateTime(data) {
    let date = data.date || null;
    let time = data.time || null;
    let dueAt = data.due_at || null;

    // Datum validieren
    if (date) {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(
            String(date)
        );

        if (!match) {
            throw new Error("Ungültiges Erinnerungsdatum.");
        }

        const parsed = new Date(
            Number(match[1]),
            Number(match[2]) - 1,
            Number(match[3])
        );

        if (
            parsed.getFullYear() !== Number(match[1]) ||
            parsed.getMonth() !== Number(match[2]) - 1 ||
            parsed.getDate() !== Number(match[3])
        ) {
            throw new Error("Ungültiges Erinnerungsdatum.");
        }

        date = getLocalDateKey(parsed);
    }

    // Uhrzeit validieren
    if (time) {
        const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(
            String(time)
        );

        if (!match) {
            throw new Error("Ungültige Uhrzeit.");
        }

        time = `${match[1]}:${match[2]}`;
    }

    // Vorhandenes due_at übernehmen
    if (dueAt) {
        const parsed = new Date(dueAt);

        if (!isValidDate(dueAt)) {
            throw new Error("Ungültiger Erinnerungszeitpunkt.");
        }

        // Datum und Uhrzeit aus due_at ableiten,
        // wenn sie nicht separat angegeben wurden.
        if (!date) {
            date = getLocalDateKey(parsed);
        }

        if (!time) {
            time =
                String(parsed.getHours()).padStart(2, "0") +
                ":" +
                String(parsed.getMinutes()).padStart(2, "0");
        }
    }

    // due_at aus lokalem Datum und lokaler Uhrzeit erzeugen
    if (date) {
        const effectiveTime = time || "09:00";

        const [hours, minutes] = effectiveTime
            .split(":")
            .map(Number);

        const [year, month, day] = date
            .split("-")
            .map(Number);

        const localDate = new Date(
            year,
            month - 1,
            day,
            hours,
            minutes,
            0,
            0
        );

        dueAt = localDate.toISOString();

        time = effectiveTime;
    }

    return {
        date,
        time,
        due_at: dueAt
    };
}


/* =========================================================
   2. ERINNERUNG NORMALISIEREN
========================================================= */

export function normalizeReminder(data = {}) {
    const now = getNow();

    const dateTime = normalizeDateTime(data);

    // completed und done kompatibel halten
    const completed = Boolean(
        data.completed ?? data.done ?? false
    );

    const reminder = {
        ...data,

        id: data.id || createId(),

        title: String(data.title || "").trim(),

        description: String(data.description || ""),

        date: dateTime.date,
        time: dateTime.time,
        due_at: dateTime.due_at,

        completed,
        done: completed,

        completed_at: completed
            ? data.completed_at || now
            : null,

        reminder_type: data.reminder_type || "personal",

        priority: data.priority || "normal",

        category: data.category || "personal",

        repeat: data.repeat || "none",

        created_at: data.created_at || now,

        updated_at: now,

        // Kompatibilität mit storage.js
        updatedAt: now,

        // Lokal gespeichert, noch nicht synchronisiert
        syncStatus: data.syncStatus || "pending"
    };

    if (!reminder.title) {
        throw new Error("Bitte gib einen Erinnerungstitel ein.");
    }

    return reminder;
}


/* =========================================================
   3. SORTIERUNG
========================================================= */

export function sortReminders(reminders = []) {
    return [...reminders].sort((a, b) => {

        const completedA = Boolean(
            a.completed ?? a.done
        );

        const completedB = Boolean(
            b.completed ?? b.done
        );

        if (completedA !== completedB) {
            return Number(completedA) - Number(completedB);
        }

        const dateA = a.due_at
            ? new Date(a.due_at).getTime()
            : Infinity;

        const dateB = b.due_at
            ? new Date(b.due_at).getTime()
            : Infinity;

        return dateA - dateB;
    });
}


/* =========================================================
   4. ALLE ERINNERUNGEN ABRUFEN
========================================================= */

export async function getReminders(options = {}) {
    const reminders = getVisibleReminders(
        await getAllReminders()
    );

    let result = Array.isArray(reminders)
        ? reminders
        : [];

    // Statusfilter
    if (options.completed !== undefined) {
        result = result.filter(reminder =>
            Boolean(reminder.completed ?? reminder.done) ===
            Boolean(options.completed)
        );
    }

    // Typfilter
    if (options.type) {
        result = result.filter(reminder =>
            reminder.reminder_type === options.type
        );
    }

    // Benutzerfilter
    if (options.userId) {
        result = result.filter(reminder =>
            reminder.owner_id === options.userId ||
            reminder.recipient_id === options.userId
        );
    }

    // Suchfilter
    if (options.search) {
        const search = String(options.search)
            .trim()
            .toLowerCase();

        result = result.filter(reminder => {
            const content = [
                reminder.title,
                reminder.description,
                reminder.category
            ]
                .filter(Boolean)
                .join(" ")
                .toLowerCase();

            return content.includes(search);
        });
    }

    // Kategorie
    if (options.category) {
        result = result.filter(reminder =>
            reminder.category === options.category
        );
    }

    return sortReminders(result);
}


/* =========================================================
   5. EINZELNE ERINNERUNG
========================================================= */

export async function getReminderById(id) {
    if (!id) return null;

    const reminder = await getReminder(id);

    if (!reminder) {
        return null;
    }

    return getVisibleReminders([reminder])[0] || null;
}


/* =========================================================
   6. ERINNERUNG ERSTELLEN
========================================================= */

export async function createReminder(data = {}) {
    const user = await getSessionUser();

    activeUserId = user?.id || null;

    const reminder = normalizeReminder({
        ...data,
        owner_id: user?.id || null,
        userId: user?.id || null,
        syncStatus: "pending"
    });

    await saveAndSync(reminder, user);

    console.info(
        "[REMINDR] Erinnerung lokal erstellt:",
        reminder.id
    );

    return reminder;
}


/* =========================================================
   7. ERINNERUNG BEARBEITEN
========================================================= */

export async function updateReminder(id, changes = {}) {
    if (!id) {
        throw new Error("Erinnerungs-ID fehlt.");
    }

    const existing = await getReminder(id);

    if (!existing) {
        throw new Error("Erinnerung nicht gefunden.");
    }

    const user = await getSessionUser();
    activeUserId = user?.id || null;

    const existingOwnerId = existing.userId || existing.owner_id;

    if (
        existingOwnerId &&
        existingOwnerId !== user?.id
    ) {
        throw new Error(
            "Du bist nicht angemeldet, um diese Erinnerung zu bearbeiten."
        );
    }

    const updated = normalizeReminder({
        ...existing,
        ...changes,

        id,
        owner_id: user?.id || existing.owner_id || null,
        userId: user?.id || existing.userId || null,

        created_at: existing.created_at,

        completed_at:
            changes.completed === true
                ? changes.completed_at || getNow()
                : changes.completed === false ||
                  changes.done === false
                    ? null
                    : existing.completed_at,

        syncStatus: "pending"
    });

    await saveAndSync(updated, user);

    console.info(
        "[REMINDR] Erinnerung lokal aktualisiert:",
        id
    );

    return updated;
}


/* =========================================================
   8. ERINNERUNG LÖSCHEN
========================================================= */

export async function deleteReminder(id) {
    if (!id) {
        throw new Error("Erinnerungs-ID fehlt.");
    }

    const existing = await getReminder(id);

    if (!existing) {
        return false;
    }

    const user = await getSessionUser();
    activeUserId = user?.id || null;

    const ownerId = existing.userId || existing.owner_id;

    if (ownerId && ownerId !== user?.id) {
        throw new Error(
            "Du bist nicht angemeldet, um diese Erinnerung zu löschen."
        );
    }

    if (ownerId && user) {
        if (typeof navigator !== "undefined" && navigator.onLine) {
            const { error } = await requireSupabase()
                .from("remindr_reminders")
                .delete()
                .eq("id", id)
                .eq("owner_id", user.id);

            if (error) {
                throw new Error(
                    `Erinnerung konnte nicht aus Supabase gelöscht werden: ${error.message}`
                );
            }
        } else {
            await addSyncTask({
                entityId: id,
                action: "delete",
                userId: user.id
            });
        }
    }

    await deleteLocalReminder(id);

    console.info(
        "[REMINDR] Erinnerung lokal gelöscht:",
        id
    );

    return true;
}


/* =========================================================
   9. ERINNERUNG ERLEDIGEN
========================================================= */

export async function completeReminder(id) {
    const existing = await getReminder(id);

    if (!existing) {
        throw new Error("Erinnerung nicht gefunden.");
    }

    return updateReminder(id, {
        completed: true,
        done: true,
        completed_at: getNow()
    });
}


/* =========================================================
   10. ERINNERUNG WIEDER ÖFFNEN
========================================================= */

export async function reopenReminder(id) {
    const existing = await getReminder(id);

    if (!existing) {
        throw new Error("Erinnerung nicht gefunden.");
    }

    return updateReminder(id, {
        completed: false,
        done: false,
        completed_at: null
    });
}


/* =========================================================
   11. ERINNERUNG DUPLIZIEREN
========================================================= */

export async function duplicateReminder(id) {
    const existing = await getReminder(id);

    if (!existing) {
        throw new Error("Erinnerung nicht gefunden.");
    }

    const copy = {
        ...existing,

        id: createId(),

        title: `${existing.title} (Kopie)`,

        completed: false,
        done: false,
        completed_at: null,

        created_at: getNow(),
        updated_at: getNow(),

        syncStatus: "local"
    };

    return createReminder(copy);
}


/* =========================================================
   12. STATISTIKEN
========================================================= */

export async function getReminderStatistics() {
    const reminders = getVisibleReminders(
        await getAllReminders()
    );

    const list = Array.isArray(reminders)
        ? reminders
        : [];

    const total = list.length;

    const completed = list.filter(reminder =>
        Boolean(reminder.completed ?? reminder.done)
    ).length;

    const open = total - completed;

    const today = getLocalDateKey(new Date());

    const todayReminders = list.filter(reminder => {
        if (reminder.completed || reminder.done) {
            return false;
        }

        const reminderDate = reminder.date ||
            (reminder.due_at
                ? getLocalDateKey(reminder.due_at)
                : "");

        return reminderDate === today;
    });

    const overdue = list.filter(reminder => {
        if (reminder.completed || reminder.done) {
            return false;
        }

        if (!reminder.due_at) return false;

        return new Date(reminder.due_at) < new Date();
    });

    return {
        total,
        completed,
        open,
        today: todayReminders.length,
        overdue: overdue.length
    };
}


/* =========================================================
   13. ERINNERUNGEN NACH DATUM
========================================================= */

export async function getRemindersByDate(date) {
    if (!date) return [];

    const reminders = getVisibleReminders(
        await getAllReminders()
    );

    return sortReminders(
        reminders.filter(reminder => {
            if (reminder.completed || reminder.done) {
                return false;
            }

            const reminderDate = reminder.date ||
                (reminder.due_at
                    ? getLocalDateKey(reminder.due_at)
                    : "");

            return reminderDate === date;
        })
    );
}


/* =========================================================
   14. ERINNERUNGEN INITIALISIEREN
========================================================= */

export async function initializeReminders() {
    const user = await getSessionUser();
    activeUserId = user?.id || null;

    await getAllReminders();

    console.info(
        "[REMINDR] Reminder Engine initialisiert.",
        user ? "Supabase-Konto aktiv." : "Gastmodus."
    );

    return true;
}


/* =========================================================
   15. BENUTZER-ID
========================================================= */

export async function getReminderUserId() {
    const user = await getSessionUser();
    activeUserId = user?.id || null;

    return activeUserId;
}


/* =========================================================
   16. SYNCHRONISIERUNG
========================================================= */

export async function syncReminders() {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
        return {
            success: false,
            offline: true,
            message: "Offline – Änderungen bleiben lokal gespeichert."
        };
    }

    const user = await getSessionUser();

    if (!user) {
        activeUserId = null;
        return {
            success: false,
            offline: true,
            message: "Für die Synchronisierung musst du angemeldet sein."
        };
    }

    activeUserId = user.id;

    const client = requireSupabase();
    let deleted = 0;
    let uploaded = 0;
    let downloaded = 0;

    const queuedTasks = await getSyncTasks();

    for (const task of queuedTasks) {
        if (
            task.action !== "delete" ||
            task.userId !== user.id
        ) {
            continue;
        }

        const { error } = await client
            .from("remindr_reminders")
            .delete()
            .eq("id", task.entityId)
            .eq("owner_id", user.id);

        if (error) {
            throw error;
        }

        await removeSyncTask(task.id);
        deleted++;
    }

    const { data: remoteReminders, error: loadError } = await client
        .from("remindr_reminders")
        .select("*")
        .eq("owner_id", user.id)
        .order("updated_at", { ascending: true });

    if (loadError) {
        throw loadError;
    }

    const remoteById = new Map(
        (remoteReminders || []).map(record => [record.id, record])
    );
    const localReminders = await getAllReminders();
    const localIds = new Set();

    for (const storedReminder of localReminders) {
        const storedOwnerId =
            storedReminder.userId || storedReminder.owner_id;

        if (storedOwnerId && storedOwnerId !== user.id) {
            continue;
        }

        const localReminder = {
            ...storedReminder,
            owner_id: user.id,
            userId: user.id
        };
        const remoteReminder = remoteById.get(localReminder.id);
        const localTimestamp = new Date(
            localReminder.updated_at ||
            localReminder.updatedAt ||
            localReminder.created_at ||
            0
        ).getTime();
        const remoteTimestamp = remoteReminder
            ? new Date(remoteReminder.updated_at).getTime()
            : 0;
        const shouldUpload =
            !remoteReminder ||
            localTimestamp > remoteTimestamp ||
            (
                localTimestamp === remoteTimestamp &&
                localReminder.syncStatus !== "synced"
            );

        if (shouldUpload) {
            const { data, error } = await client
                .from("remindr_reminders")
                .upsert(
                    toSupabaseReminder(localReminder, user.id),
                    { onConflict: "id" }
                )
                .select("*")
                .single();

            if (error) {
                throw error;
            }

            await saveReminder(fromSupabaseReminder(data));
            remoteById.set(data.id, data);
            localIds.add(data.id);
            uploaded++;
            continue;
        }

        await saveReminder(fromSupabaseReminder(remoteReminder));
        localIds.add(remoteReminder.id);
    }

    for (const remoteReminder of remoteById.values()) {
        if (localIds.has(remoteReminder.id)) {
            continue;
        }

        await saveReminder(fromSupabaseReminder(remoteReminder));
        downloaded++;
    }

    return {
        success: true,
        uploaded,
        downloaded,
        deleted
    };
}


/* =========================================================
   17. EXPORT
========================================================= */

export default {
    normalizeReminder,
    sortReminders,

    getReminders,
    getReminderById,

    createReminder,
    updateReminder,
    deleteReminder,

    completeReminder,
    reopenReminder,
    duplicateReminder,

    getReminderStatistics,
    getRemindersByDate,

    initializeReminders,
    getReminderUserId,
    syncReminders
};
