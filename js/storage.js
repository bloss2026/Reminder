
/* =========================================================
   REMINDR – LOCAL STORAGE / INDEXEDDB
   Datei: js/storage.js
   Version: 2.0
========================================================= */

const DB_NAME = "REMINDR_DATABASE";
const DB_VERSION = 1;

const STORES = {
    REMINDERS: "reminders",
    SETTINGS: "settings",
    SYNC_QUEUE: "syncQueue"
};

let databasePromise = null;


/* =========================================================
   1. DATENBANK ÖFFNEN
========================================================= */

export function openDatabase() {
    if (databasePromise) {
        return databasePromise;
    }

    databasePromise = new Promise((resolve, reject) => {
        if (!("indexedDB" in window)) {
            databasePromise = null;

            reject(
                new Error("IndexedDB wird nicht unterstützt.")
            );
            return;
        }

        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = event => {
            const db = event.target.result;

            if (!db.objectStoreNames.contains(STORES.REMINDERS)) {
                const store = db.createObjectStore(
                    STORES.REMINDERS,
                    { keyPath: "id" }
                );

                store.createIndex("date", "date", {
                    unique: false
                });

                store.createIndex("userId", "userId", {
                    unique: false
                });

                store.createIndex("completed", "completed", {
                    unique: false
                });

                store.createIndex("updatedAt", "updatedAt", {
                    unique: false
                });
            }

            if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
                db.createObjectStore(
                    STORES.SETTINGS,
                    { keyPath: "key" }
                );
            }

            if (!db.objectStoreNames.contains(STORES.SYNC_QUEUE)) {
                const store = db.createObjectStore(
                    STORES.SYNC_QUEUE,
                    {
                        keyPath: "id",
                        autoIncrement: true
                    }
                );

                store.createIndex("createdAt", "createdAt", {
                    unique: false
                });

                store.createIndex("entityId", "entityId", {
                    unique: false
                });
            }
        };

        request.onsuccess = () => {
            const db = request.result;

            db.onversionchange = () => {
                db.close();
                databasePromise = null;
            };

            resolve(db);
        };

        request.onerror = () => {
            databasePromise = null;

            reject(
                request.error ||
                new Error("Datenbank konnte nicht geöffnet werden.")
            );
        };

        request.onblocked = () => {
            console.warn(
                "[REMINDR] Datenbank-Upgrade blockiert. " +
                "Bitte andere REMINDR-Tabs schließen."
            );
        };
    });

    return databasePromise;
}


/* =========================================================
   2. TRANSAKTIONS-HILFSFUNKTION
========================================================= */

function runTransaction(storeNames, mode, operation) {
    return openDatabase().then(db => {
        return new Promise((resolve, reject) => {
            let transaction;
            let request;
            let operationError = null;

            try {
                transaction = db.transaction(storeNames, mode);

                request = operation(transaction);

            } catch (error) {
                reject(error);

                try {
                    transaction?.abort();
                } catch {
                    // Transaktion möglicherweise bereits beendet.
                }

                return;
            }

            transaction.oncomplete = () => {
                if (operationError) {
                    reject(operationError);
                    return;
                }

                resolve(
                    request && "result" in request
                        ? request.result
                        : undefined
                );
            };

            transaction.onerror = () => {
                reject(
                    operationError ||
                    transaction.error ||
                    new Error("Datenbanktransaktion fehlgeschlagen.")
                );
            };

            transaction.onabort = () => {
                reject(
                    operationError ||
                    transaction.error ||
                    new Error("Datenbanktransaktion abgebrochen.")
                );
            };

            if (request) {
                request.onerror = () => {
                    operationError = request.error;
                };
            }
        });
    });
}


/* =========================================================
   3. ERINNERUNG SPEICHERN
========================================================= */

export async function saveReminder(reminder) {
    if (!reminder || reminder.id === undefined || reminder.id === null) {
        throw new Error("Eine Erinnerung benötigt eine eindeutige ID.");
    }

    const record = {
        ...reminder,
        updatedAt: new Date().toISOString(),
        syncStatus: reminder.syncStatus || "pending"
    };

    await runTransaction(
        STORES.REMINDERS,
        "readwrite",
        transaction => transaction
            .objectStore(STORES.REMINDERS)
            .put(record)
    );

    return record;
}


/* =========================================================
   4. ERINNERUNG ABRUFEN
========================================================= */

export async function getReminder(id) {
    if (id === undefined || id === null) return null;

    return runTransaction(
        STORES.REMINDERS,
        "readonly",
        transaction => transaction
            .objectStore(STORES.REMINDERS)
            .get(id)
    ).then(result => result || null);
}


/* =========================================================
   5. ALLE ERINNERUNGEN ABRUFEN
========================================================= */

export async function getAllReminders() {
    const result = await runTransaction(
        STORES.REMINDERS,
        "readonly",
        transaction => transaction
            .objectStore(STORES.REMINDERS)
            .getAll()
    );

    return result || [];
}


/* =========================================================
   6. ERINNERUNGEN EINES BENUTZERS
========================================================= */

export async function getRemindersByUser(userId) {
    if (!userId) return [];

    const result = await runTransaction(
        STORES.REMINDERS,
        "readonly",
        transaction => transaction
            .objectStore(STORES.REMINDERS)
            .index("userId")
            .getAll(userId)
    );

    return result || [];
}


/* =========================================================
   7. ERINNERUNG LÖSCHEN
========================================================= */

export async function deleteReminder(id) {
    if (id === undefined || id === null) {
        throw new Error("Erinnerungs-ID fehlt.");
    }

    await runTransaction(
        STORES.REMINDERS,
        "readwrite",
        transaction => transaction
            .objectStore(STORES.REMINDERS)
            .delete(id)
    );

    return true;
}


/* =========================================================
   8. EINSTELLUNG SPEICHERN
========================================================= */

export async function saveSetting(key, value) {
    if (!key) {
        throw new Error("Einstellungsschlüssel fehlt.");
    }

    await runTransaction(
        STORES.SETTINGS,
        "readwrite",
        transaction => transaction
            .objectStore(STORES.SETTINGS)
            .put({
                key,
                value,
                updatedAt: new Date().toISOString()
            })
    );

    return true;
}


/* =========================================================
   9. EINSTELLUNG ABRUFEN
========================================================= */

export async function getSetting(key, fallback = null) {
    if (!key) return fallback;

    const result = await runTransaction(
        STORES.SETTINGS,
        "readonly",
        transaction => transaction
            .objectStore(STORES.SETTINGS)
            .get(key)
    );

    return result ? result.value : fallback;
}


/* =========================================================
   10. SYNC-AUFTRAG HINZUFÜGEN
========================================================= */

export async function addSyncTask(task) {
    if (
        !task ||
        task.entityId === undefined ||
        task.entityId === null ||
        !task.action
    ) {
        throw new Error("Ungültiger Synchronisierungsauftrag.");
    }

    const record = {
        ...task,
        createdAt: new Date().toISOString(),
        attempts: Number(task.attempts) || 0
    };

    const id = await runTransaction(
        STORES.SYNC_QUEUE,
        "readwrite",
        transaction => transaction
            .objectStore(STORES.SYNC_QUEUE)
            .add(record)
    );

    return id;
}


/* =========================================================
   11. SYNC-AUFTRÄGE ABRUFEN
========================================================= */

export async function getSyncTasks() {
    const result = await runTransaction(
        STORES.SYNC_QUEUE,
        "readonly",
        transaction => transaction
            .objectStore(STORES.SYNC_QUEUE)
            .getAll()
    );

    return (result || []).sort((a, b) => {
        return new Date(a.createdAt) - new Date(b.createdAt);
    });
}


/* =========================================================
   12. SYNC-AUFTRAG ENTFERNEN
========================================================= */

export async function removeSyncTask(id) {
    if (id === undefined || id === null) return false;

    await runTransaction(
        STORES.SYNC_QUEUE,
        "readwrite",
        transaction => transaction
            .objectStore(STORES.SYNC_QUEUE)
            .delete(id)
    );

    return true;
}


/* =========================================================
   13. SYNC-AUFTRAG AKTUALISIEREN
========================================================= */

export async function updateSyncTask(id, changes) {
    if (id === undefined || id === null) {
        throw new Error("Sync-Auftrags-ID fehlt.");
    }

    if (!changes || typeof changes !== "object") {
        throw new Error("Ungültige Änderungen.");
    }

    const db = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = db.transaction(
            STORES.SYNC_QUEUE,
            "readwrite"
        );

        const store = transaction.objectStore(
            STORES.SYNC_QUEUE
        );

        const request = store.get(id);

        let updated = null;
        let operationError = null;

        request.onsuccess = () => {
            if (!request.result) return;

            updated = {
                ...request.result,
                ...changes,
                id: request.result.id
            };

            store.put(updated);
        };

        request.onerror = () => {
            operationError = request.error;
        };

        transaction.oncomplete = () => {
            if (operationError) {
                reject(operationError);
            } else {
                resolve(updated);
            }
        };

        transaction.onerror = () => {
            reject(
                operationError ||
                transaction.error ||
                new Error("Sync-Auftrag konnte nicht aktualisiert werden.")
            );
        };

        transaction.onabort = () => {
            reject(
                operationError ||
                transaction.error ||
                new Error("Aktualisierung wurde abgebrochen.")
            );
        };
    });
}


/* =========================================================
   14. SYNCHRONISIERUNGSSTATUS SETZEN
========================================================= */

export async function setReminderSyncStatus(id, status) {
    const reminder = await getReminder(id);

    if (!reminder) return null;

    return saveReminder({
        ...reminder,
        syncStatus: status
    });
}


/* =========================================================
   15. SPEICHER INITIALISIEREN
========================================================= */

export async function initializeStorage() {
    try {
        await openDatabase();

        console.info(
            "[REMINDR] Lokale Datenbank bereit."
        );

        return true;

    } catch (error) {
        console.error(
            "[REMINDR] Speicherinitialisierung fehlgeschlagen:",
            error
        );

        throw error;
    }
}


/* =========================================================
   16. SPEICHERINFORMATIONEN
========================================================= */

export async function getStorageInformation() {
    const [reminders, tasks] = await Promise.all([
        getAllReminders(),
        getSyncTasks()
    ]);

    let quota = null;

    if (navigator.storage?.estimate) {
        try {
            quota = await navigator.storage.estimate();
        } catch (error) {
            console.warn(
                "[REMINDR] Speicherinformationen nicht verfügbar:",
                error
            );
        }
    }

    return {
        reminderCount: reminders.length,
        pendingSyncTasks: tasks.length,
        usage: quota?.usage ?? null,
        quota: quota?.quota ?? null
    };
}
