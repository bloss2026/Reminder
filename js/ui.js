/* =========================================================
   REMINDR – USER INTERFACE
   Datei: js/ui.js
   Version: 2.7.0

   LOCAL-FIRST WITH SUPABASE SYNC

   - Dashboard
   - Erinnerungen
   - Kalender (Monat, Woche, Tag)
   - Erledigte Erinnerungen
   - Suche und Filter
   - Supabase-Push-Abonnements
   - Zuverlässiges Öffnen des Erinnerungsformulars

   Sharing ist weiterhin deaktiviert.
========================================================= */


/* =========================================================
   1. IMPORTS
========================================================= */

import {
    getReminders,
    createReminder,
    updateReminder,
    deleteReminder,
    completeReminder,
    reopenReminder
} from "./reminders.js";

import {
    getNotificationStatus,
    requestNotificationPermission,
    subscribeToPush,
    unsubscribeFromPush,
    getPushSubscriptionStatus
} from "./notifications.js";

import {
    supabase,
    getCurrentSession
} from "./supabase.js";

import {
    renderCalendar,
    renderMonthTitle,
    renderDayReminders,
    initializeCalendar,
    setCalendarReminders,
    setCalendarView,
    previousPeriod,
    nextPeriod,
    goToToday,
    getCalendarState
} from "./calendar.js";


/* =========================================================
   2. DOM HELPERS
========================================================= */

const $ = (selector, parent = document) =>
    parent.querySelector(selector);

const $$ = (selector, parent = document) =>
    [...parent.querySelectorAll(selector)];

function getElement(id) {
    return document.getElementById(id);
}

function setText(id, value) {
    const element = getElement(id);

    if (element) {
        element.textContent = value ?? "";
    }
}

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function isCompleted(reminder) {
    return Boolean(reminder?.completed || reminder?.done);
}


/* =========================================================
   3. DATUM UND ZEIT
========================================================= */

function localDateKey(date = new Date()) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
        return "";
    }

    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("-");
}

function parseLocalDate(value) {
    if (!value) return null;

    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));

    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    const date = new Date(year, month - 1, day);

    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }

    return date;
}

function buildLocalDateTime(dateStr, timeStr = "09:00") {
    const date = parseLocalDate(dateStr);
    if (!date) return null;

    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(timeStr || "09:00").slice(0, 5));
    const hours = match ? Number(match[1]) : 9;
    const minutes = match ? Number(match[2]) : 0;

    return new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate(),
        hours,
        minutes,
        0,
        0
    );
}

function addRepeatInterval(dateStr, repeat) {
    const baseDate = parseLocalDate(dateStr);
    if (!baseDate || !repeat || repeat === "none") return null;

    const next = new Date(
        baseDate.getFullYear(),
        baseDate.getMonth(),
        baseDate.getDate()
    );

    if (repeat === "daily") {
        next.setDate(next.getDate() + 1);
    } else if (repeat === "weekly") {
        next.setDate(next.getDate() + 7);
    } else if (repeat === "monthly") {
        next.setMonth(next.getMonth() + 1);
    } else if (repeat === "yearly") {
        next.setFullYear(next.getFullYear() + 1);
    } else {
        return null;
    }

    return localDateKey(next);
}

function formatDate(value) {
    if (!value) return "Kein Datum";

    let date;

    if (value instanceof Date) {
        date = value;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
        date = parseLocalDate(value);
    } else {
        date = new Date(value);
    }

    if (!date || Number.isNaN(date.getTime())) {
        return "Kein Datum";
    }

    return new Intl.DateTimeFormat("de-DE", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    }).format(date);
}

function getDueDate(reminder) {
    if (!reminder) return null;

    if (reminder.date) {
        let time = reminder.time;

        if (!time && reminder.due_at) {
            const existingDate = new Date(reminder.due_at);

            if (!Number.isNaN(existingDate.getTime())) {
                time =
                    `${String(existingDate.getHours()).padStart(2, "0")}:` +
                    `${String(existingDate.getMinutes()).padStart(2, "0")}`;
            }
        }

        return buildLocalDateTime(reminder.date, time || "09:00");
    }

    if (reminder.due_at) {
        const date = new Date(reminder.due_at);

        return Number.isNaN(date.getTime()) ? null : date;
    }

    return null;
}

function getReminderDateKey(reminder) {
    if (reminder.date) return reminder.date;

    const due = getDueDate(reminder);

    return due ? localDateKey(due) : "";
}

function isOverdue(reminder) {
    const due = getDueDate(reminder);

    return Boolean(
        due &&
        due < new Date() &&
        !isCompleted(reminder)
    );
}

function isToday(reminder) {
    return getReminderDateKey(reminder) === localDateKey();
}

function isUpcoming(reminder) {
    const due = getDueDate(reminder);

    return Boolean(
        due &&
        due > new Date() &&
        !isCompleted(reminder)
    );
}

function sortByDueDate(reminders = []) {
    return [...reminders].sort((a, b) => {
        const dateA = getDueDate(a)?.getTime() ?? Infinity;
        const dateB = getDueDate(b)?.getTime() ?? Infinity;

        return dateA - dateB;
    });
}


/* =========================================================
   4. LABELS
========================================================= */

function getCategoryLabel(category) {
    const labels = {
        personal: "Persönlich",
        work: "Arbeit",
        health: "Gesundheit",
        family: "Familie",
        shopping: "Einkaufen",
        other: "Sonstiges",
        private: "Privat",
        important: "Wichtig"
    };

    return labels[category] || "Persönlich";
}

function getPriorityLabel(priority) {
    const labels = {
        normal: "Normal",
        medium: "Normal",
        high: "Hoch",
        urgent: "Dringend"
    };

    return labels[priority] || "Normal";
}

function getPriorityClass(priority) {
    return ["normal", "medium", "high", "urgent"].includes(priority)
        ? priority
        : "normal";
}


/* =========================================================
   5. TOAST SYSTEM
========================================================= */

export function showToast(message, type = "info", duration = 3500) {
    let container = getElement("toast-container");

    if (!container) {
        container = document.createElement("div");
        container.id = "toast-container";
        container.className = "toast-container";
        document.body.appendChild(container);
    }

    const icons = {
        success: "✓",
        error: "!",
        warning: "⚠",
        info: "i"
    };

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;

    const icon = document.createElement("span");
    icon.className = "toast-icon";
    icon.textContent = icons[type] || icons.info;

    const text = document.createElement("span");
    text.className = "toast-message";
    text.textContent = String(message);

    toast.append(icon, text);
    container.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add("show"));

    window.setTimeout(() => {
        toast.classList.remove("show");
        toast.classList.add("removing");

        window.setTimeout(() => toast.remove(), 300);
    }, duration);
}


/* =========================================================
   6. MODAL SYSTEM
========================================================= */

export function openModal(id) {
    const modal = getElement(id);

    if (!modal) {
        console.error(`REMINDR: Modal "${id}" nicht gefunden.`);

        showToast(
            "Das Erinnerungsfenster wurde nicht gefunden.",
            "error"
        );

        return false;
    }

    modal.classList.add("active");
    modal.setAttribute("aria-hidden", "false");

    document.body.classList.add("modal-open");

    requestAnimationFrame(() => {
        const content = $(".modal", modal);

        if (content) content.scrollTop = 0;

        const firstInput = $(
            "input:not([type='hidden']), textarea, select",
            modal
        );

        firstInput?.focus();
    });

    console.log(`REMINDR: Modal "${id}" geöffnet.`);

    return true;
}

export function closeModal(id) {
    const modal = getElement(id);

    if (!modal) return;

    modal.classList.remove("active");
    modal.setAttribute("aria-hidden", "true");

    if (!$(".modal-overlay.active")) {
        document.body.classList.remove("modal-open");
    }
}

export function closeAllModals() {
    $$(".modal-overlay").forEach(modal => {
        modal.classList.remove("active");
        modal.setAttribute("aria-hidden", "true");
    });

    document.body.classList.remove("modal-open");
}

function initializeModalEvents() {
    $$(".modal-overlay").forEach(modal => {
        modal.addEventListener("click", event => {
            if (event.target === modal) {
                closeModal(modal.id);
            }
        });
    });

    $$("[data-close-modal]").forEach(button => {
        button.addEventListener("click", () => {
            const id = button.dataset.closeModal;

            if (id) closeModal(id);
            else closeAllModals();
        });
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeAllModals();
    });
}


/* =========================================================
   7. NAVIGATION
========================================================= */

const VIEW_TITLES = {
    dashboard: "Dashboard",
    reminders: "Alle Erinnerungen",
    calendar: "Kalender",
    shared: "Gemeinsam",
    completed: "Erledigt",
    settings: "Einstellungen"
};

export function switchView(viewName, options = {}) {
    const targetView = getElement(`view-${viewName}`);

    if (!targetView) {
        console.warn(`REMINDR: Ansicht "${viewName}" wurde nicht gefunden.`);
        return false;
    }

    $$(".view").forEach(view => view.classList.remove("active"));

    targetView.classList.add("active");

    $$("[data-view]").forEach(button => {
        const active = button.dataset.view === viewName;

        button.classList.toggle("active", active);

        if (active) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
    });

    setText("current-page-title", VIEW_TITLES[viewName] || "REMINDR");

    closeMobileSidebar();

    if (!options.skipRefresh) {
        if (viewName === "calendar") refreshCalendar();
        if (viewName === "shared") renderSharedReminders();
        if (viewName === "completed") renderCompletedReminders();
        if (viewName === "reminders") renderAllReminders();
    }

    document.dispatchEvent(
        new CustomEvent("remindr:viewchange", {
            detail: { view: viewName }
        })
    );

    return true;
}

function closeMobileSidebar() {
    getElement("sidebar")?.classList.remove("open");
    document.body.classList.remove("sidebar-open");
}

function updateCategoryBanner() {
    const banner = getElement("active-category-banner");
    const label = getElement("active-category-label");

    if (!banner || !label) return;

    if (activeCategoryFilter) {
        label.textContent = getCategoryLabel(activeCategoryFilter);
        banner.hidden = false;
    } else {
        label.textContent = "";
        banner.hidden = true;
    }

    $$(".category-item[data-category]").forEach(item => {
        item.classList.toggle(
            "active",
            item.dataset.category === activeCategoryFilter
        );
    });
}

function initializeNavigation() {
    $$("[data-view]").forEach(button => {
        button.addEventListener("click", event => {
            event.preventDefault();
            switchView(button.dataset.view);
        });
    });

    getElement("menu-toggle")?.addEventListener("click", () => {
        const sidebar = getElement("sidebar");

        if (!sidebar) return;

        sidebar.classList.toggle("open");

        document.body.classList.toggle(
            "sidebar-open",
            sidebar.classList.contains("open")
        );
    });

    $$(".category-item[data-category]").forEach(button => {
        button.addEventListener("click", () => {
            activeCategoryFilter = button.dataset.category;
            updateCategoryBanner();
            switchView("reminders");
            renderAllReminders();
        });
    });

    getElement("reset-category-filter")?.addEventListener("click", () => {
        activeCategoryFilter = null;
        updateCategoryBanner();
        renderAllReminders();
    });

    switchView("dashboard", { skipRefresh: true });
}


/* =========================================================
   8. FILTER UND SUCHE
========================================================= */

let activeReminderFilter = "all";
let activeCategoryFilter = null;
let activeSearchQuery = "";

function initializeFilters() {
    $$("[data-filter]").forEach(button => {
        button.addEventListener("click", () => {
            activeReminderFilter = button.dataset.filter;

            $$("[data-filter]").forEach(item => {
                item.classList.toggle("active", item === button);
            });

            renderAllReminders();
        });
    });
}

function initializeSearch() {
    const fields = new Set([
        ...$$("[data-reminder-search]"),
        ...$$("#search-input"),
        ...$$("#reminder-search")
    ]);

    fields.forEach(field => {
        field.addEventListener("input", () => {
            activeSearchQuery = field.value.trim();
            renderAllReminders();
        });
    });
}


/* =========================================================
   9. REMINDER CARD
========================================================= */

function createReminderCard(reminder, options = {}) {
    const card = document.createElement("article");

    const dueDate = getDueDate(reminder);
    const completed = isCompleted(reminder);
    const overdue = isOverdue(reminder);
    const priority = getPriorityClass(reminder.priority);

    const title = escapeHTML(reminder.title || "Unbenannte Erinnerung");
    const description = escapeHTML(reminder.description || "");

    const dateLabel = dueDate ? formatDate(dueDate) : "Kein Datum";

    const timeLabel = dueDate
        ? new Intl.DateTimeFormat("de-DE", {
            hour: "2-digit",
            minute: "2-digit"
        }).format(dueDate)
        : "";

    const category = getCategoryLabel(reminder.category || "personal");
    const readOnly = options.readOnly === true;

    card.className = [
        "reminder-card",
        completed ? "completed" : "",
        overdue ? "overdue" : "",
        `priority-${priority}`
    ].filter(Boolean).join(" ");

    card.dataset.reminderId = reminder.id;

    card.innerHTML = `
        <div class="reminder-card-main">

            ${!readOnly ? `
                <button class="reminder-check ${completed ? "checked" : ""}"
                        data-action="toggle"
                        type="button"
                        aria-label="${completed ? "Wieder öffnen" : "Erledigen"}">
                    ${completed ? "✓" : ""}
                </button>
            ` : ""}

            <div class="reminder-content">

                <div class="reminder-title-row">
                    <h3>${title}</h3>

                    <span class="priority-badge priority-${priority}">
                        ${getPriorityLabel(priority)}
                    </span>
                </div>

                ${description
                    ? `<p class="reminder-description">${description}</p>`
                    : ""
                }

                <div class="reminder-meta">
                    <span class="reminder-meta-item">${category}</span>

                    <span class="reminder-meta-item">
                        ◷ ${dateLabel}
                        ${timeLabel ? ` · ${timeLabel}` : ""}
                    </span>

                    ${reminder.repeat && reminder.repeat !== "none"
                        ? `<span class="repeat-indicator">${escapeHTML(reminder.repeat)}</span>`
                        : ""
                    }

                    ${overdue
                        ? `<span class="reminder-overdue-label">Überfällig</span>`
                        : ""
                    }
                </div>

            </div>

            ${!readOnly ? `
                <button class="reminder-more"
                        data-action="more"
                        type="button"
                        aria-expanded="false"
                        aria-label="Weitere Aktionen">
                    ⋯
                </button>
            ` : ""}

        </div>

        ${!readOnly ? `
            <div class="reminder-card-actions">
                <button class="reminder-action"
                        data-action="edit"
                        type="button">
                    Bearbeiten
                </button>

                <button class="reminder-action"
                        data-action="delete"
                        type="button">
                    Löschen
                </button>
            </div>
        ` : ""}
    `;

    card.addEventListener("click", event => {
        const button = event.target.closest("[data-action]");

        if (!button) return;

        handleReminderAction(
            button.dataset.action,
            reminder,
            card,
            options
        );
    });

    return card;
}


/* =========================================================
   10. REMINDER ACTIONS
========================================================= */

async function handleReminderAction(action, reminder, card, options = {}) {
    try {
        switch (action) {
            case "toggle":
                if (isCompleted(reminder)) {
                    await reopenReminder(reminder.id);
                    showToast("Erinnerung wieder geöffnet.", "success");
                } else {
                    await completeReminder(reminder.id);

                    const nextDateKey = addRepeatInterval(
                        getReminderDateKey(reminder),
                        reminder.repeat
                    );

                    if (nextDateKey) {
                        const timeStr = reminder.time || (
                            getDueDate(reminder)
                                ? `${String(getDueDate(reminder).getHours()).padStart(2, "0")}:${String(getDueDate(reminder).getMinutes()).padStart(2, "0")}`
                                : "09:00"
                        );
                        const nextDateTime = buildLocalDateTime(nextDateKey, timeStr);

                        await createReminder({
                            title: reminder.title,
                            description: reminder.description || "",
                            date: nextDateKey,
                            time: reminder.time ? timeStr : null,
                            due_at: nextDateTime ? nextDateTime.toISOString() : null,
                            category: reminder.category || "personal",
                            priority: reminder.priority || "normal",
                            repeat: reminder.repeat || "none",
                            reminder_type: "personal"
                        });

                        showToast(
                            `Erledigt – nächste Wiederholung am ${formatDate(nextDateKey)} angelegt.`,
                            "success"
                        );
                    } else {
                        showToast("Erinnerung erledigt.", "success");
                    }
                }

                await refreshUI();
                break;

            case "edit":
                openReminderEditor(reminder);
                break;

            case "delete": {
                const confirmed = window.confirm(
                    `Möchtest du „${reminder.title}“ wirklich löschen?`
                );

                if (!confirmed) return;

                await deleteReminder(reminder.id);

                showToast("Erinnerung gelöscht.", "success");
                await refreshUI();
                break;
            }

            case "more": {
                const isOpen = card.classList.toggle("actions-open");
                const moreBtn = card.querySelector('[data-action="more"]');
                moreBtn?.setAttribute("aria-expanded", String(isOpen));
                break;
            }

            case "share":
            case "unshare":
                showToast(
                    "Teilen ist im lokalen Testbetrieb deaktiviert.",
                    "info"
                );
                break;
        }
    } catch (error) {
        console.error("REMINDR Aktion fehlgeschlagen:", error);

        showToast(
            error.message || "Die Aktion ist fehlgeschlagen.",
            "error"
        );
    }
}


/* =========================================================
   11. LIST RENDERER
========================================================= */

function renderReminderList(containerId, reminders, options = {}) {
    const container = getElement(containerId);

    if (!container) return;

    container.replaceChildren();

    if (!reminders.length) {
        const empty = document.createElement("div");
        empty.className = "empty-state";

        const heading = document.createElement("h3");
        heading.textContent = options.emptyTitle || "Keine Erinnerungen vorhanden";

        const message = document.createElement("p");
        message.textContent = options.emptyMessage || "Hier ist momentan nichts zu sehen.";

        empty.append(heading, message);
        container.appendChild(empty);

        return;
    }

    reminders.forEach(reminder => {
        container.appendChild(createReminderCard(reminder, options));
    });
}


/* =========================================================
   12. DASHBOARD
========================================================= */

export async function renderDashboard() {
    const reminders = await getReminders();

    const open = reminders.filter(reminder => !isCompleted(reminder));
    const completed = reminders.filter(isCompleted);

    const today = open.filter(isToday);
    const upcoming = sortByDueDate(open.filter(isUpcoming));
    const overdue = open.filter(isOverdue);

    setText("stat-today", today.length);
    setText("stat-upcoming", upcoming.length);
    setText("stat-completed", completed.length);
    setText("stat-overdue", overdue.length);
    setText("reminder-count", open.length);

    const weekday = new Intl.DateTimeFormat("de-DE", {
        weekday: "long"
    }).format(new Date());

    setText(
        "current-weekday",
        weekday.charAt(0).toUpperCase() + weekday.slice(1)
    );

    setText("current-date", formatDate(new Date()));

    renderReminderList(
        "dashboard-reminders",
        sortByDueDate(open).slice(0, 5),
        {
            emptyTitle: "Noch nichts geplant",
            emptyMessage: "Erstelle deine erste Erinnerung."
        }
    );

    renderReminderList("shared-preview-list", [], {
        emptyTitle: "Gemeinsame Erinnerungen deaktiviert",
        emptyMessage: "Das Teilen ist noch nicht aktiviert. Deine eigenen Erinnerungen werden mit Supabase synchronisiert."
    });
}


/* =========================================================
   13. ALLE ERINNERUNGEN
========================================================= */

export async function renderAllReminders() {
    updateCategoryBanner();

    let filtered = await getReminders({
        search: activeSearchQuery
    });

    filtered = filtered.filter(reminder => !isCompleted(reminder));

    if (activeCategoryFilter) {
        filtered = filtered.filter(
            reminder => reminder.category === activeCategoryFilter
        );
    }

    switch (activeReminderFilter) {
        case "today":
            filtered = filtered.filter(isToday);
            break;

        case "upcoming":
            filtered = filtered.filter(isUpcoming);
            break;

        case "overdue":
            filtered = filtered.filter(isOverdue);
            break;
    }

    const hasActiveSearchOrFilter =
        Boolean(activeSearchQuery) ||
        Boolean(activeCategoryFilter) ||
        activeReminderFilter !== "all";

    renderReminderList(
        "all-reminders-list",
        sortByDueDate(filtered),
        {
            emptyTitle: hasActiveSearchOrFilter
                ? "Keine passenden Erinnerungen"
                : "Keine Erinnerungen gefunden",
            emptyMessage: hasActiveSearchOrFilter
                ? "Passe Filter, Kategorie oder Suchbegriff an."
                : "Erstelle eine neue Erinnerung."
        }
    );
}


/* =========================================================
   14. ERLEDIGTE ERINNERUNGEN
========================================================= */

export async function renderCompletedReminders() {
    const reminders = await getReminders();

    renderReminderList(
        "completed-list",
        reminders.filter(isCompleted),
        {
            emptyTitle: "Noch nichts erledigt",
            emptyMessage: "Abgeschlossene Erinnerungen erscheinen hier."
        }
    );
}


/* =========================================================
   15. GEMEINSAME ERINNERUNGEN
========================================================= */

export async function renderSharedReminders() {
    const container = getElement("shared-reminders-list");

    if (!container) return;

    container.replaceChildren();

    const empty = document.createElement("div");
    empty.className = "empty-state";

    const heading = document.createElement("h3");
    heading.textContent = "Gemeinsame Erinnerungen";

    const message = document.createElement("p");
    message.textContent =
        "Das Teilen mit anderen Personen ist noch nicht aktiviert.";

    empty.append(heading, message);
    container.appendChild(empty);
}


/* =========================================================
   16. REMINDER FORM
========================================================= */

function ensureReminderIdField() {
    const form = getElement("reminder-form");

    if (!form) return null;

    let field = getElement("reminder-id");

    if (!field) {
        field = document.createElement("input");
        field.type = "hidden";
        field.id = "reminder-id";
        field.name = "id";
        form.appendChild(field);
    }

    return field;
}

function updateRecipientVisibility() {
    const group = getElement("recipient-group");
    const field = getElement("reminder-recipient");

    if (group) group.hidden = true;
    if (field) field.required = false;
}

export function openReminderEditor(reminder = null) {
    const form = getElement("reminder-form");

    if (!form) {
        showToast("Das Erinnerungsformular wurde nicht gefunden.", "error");
        return false;
    }

    form.reset();

    const idField = ensureReminderIdField();

    if (idField) {
        idField.value = reminder?.id ?? "";
    }

    const due = reminder ? getDueDate(reminder) : null;

    const values = {
        "reminder-title": reminder?.title || "",
        "reminder-description": reminder?.description || "",
        "reminder-date": reminder?.date || (due ? localDateKey(due) : localDateKey()),
        "reminder-time": reminder?.time || (
            due
                ? `${String(due.getHours()).padStart(2, "0")}:${String(due.getMinutes()).padStart(2, "0")}`
                : "09:00"
        ),
        "reminder-category": reminder?.category || "personal",
        "reminder-priority": reminder?.priority || "normal",
        "reminder-repeat": reminder?.repeat || "none"
    };

    Object.entries(values).forEach(([id, value]) => {
        const field = getElement(id);

        if (field) field.value = value;
    });

    const typeField = getElement("reminder-type");

    if (typeField) typeField.value = "personal";

    updateRecipientVisibility();

    const modalTitle = $("#reminder-modal h2");

    if (modalTitle) {
        modalTitle.textContent = reminder
            ? "Erinnerung bearbeiten"
            : "Neue Erinnerung";
    }

    const saveButton = getElement("save-reminder-button");

    if (saveButton) {
        saveButton.textContent = reminder
            ? "Änderungen speichern"
            : "Erinnerung speichern";
    }

    return openModal("reminder-modal");
}


/* =========================================================
   17. REMINDER FORM SUBMIT
========================================================= */

async function handleReminderFormSubmit(event) {
    event.preventDefault();

    const form = event.currentTarget;

    if (!form.reportValidity()) return;

    const id = getElement("reminder-id")?.value || "";

    const title = getElement("reminder-title")?.value.trim();
    const description = getElement("reminder-description")?.value.trim();

    const date = getElement("reminder-date")?.value || "";
    const time = getElement("reminder-time")?.value || "09:00";

    if (!title) {
        showToast("Bitte gib einen Titel ein.", "warning");
        return;
    }

    let dueAt = null;

    if (date) {
        const dateTime = buildLocalDateTime(date, time);

        if (!dateTime || Number.isNaN(dateTime.getTime())) {
            showToast("Bitte überprüfe Datum und Uhrzeit.", "warning");
            return;
        }

        dueAt = dateTime.toISOString();
    }

    const requestedType = getElement("reminder-type")?.value || "personal";

    const payload = {
        title,
        description,
        date: date || null,
        time: date ? time : null,
        due_at: dueAt,
        category: getElement("reminder-category")?.value || "personal",
        priority: getElement("reminder-priority")?.value || "normal",
        repeat: getElement("reminder-repeat")?.value || "none",
        reminder_type: "personal"
    };

    const saveButton = getElement("save-reminder-button");

    if (saveButton) saveButton.disabled = true;

    try {
        if (id) {
            await updateReminder(id, payload);
        } else {
            await createReminder(payload);
        }

        closeModal("reminder-modal");

        showToast(
            requestedType === "shared"
                ? "Erinnerung gespeichert. Teilen ist derzeit deaktiviert."
                : id
                    ? "Erinnerung aktualisiert."
                    : "Erinnerung erstellt.",
            requestedType === "shared" ? "info" : "success"
        );

        await refreshUI();

    } catch (error) {
        console.error("REMINDR: Erinnerung speichern:", error);

        showToast(
            error.message || "Speichern fehlgeschlagen.",
            "error"
        );

    } finally {
        if (saveButton) saveButton.disabled = false;
    }
}


/* =========================================================
   18. SHARING – LOKAL DEAKTIVIERT
========================================================= */

export function openShareDialog() {
    showToast(
        "Teilen ist im lokalen Testbetrieb noch nicht verfügbar.",
        "info"
    );
}

async function handleInviteSubmit(event) {
    event.preventDefault();

    showToast(
        "Einladungen sind im lokalen Testbetrieb deaktiviert.",
        "info"
    );
}


/* =========================================================
   19. KALENDER
========================================================= */

function getCalendarElements() {
    return {
        grid: getElement("calendar-grid"),
        title: getElement("calendar-month"),
        details: getElement("calendar-day-details")
    };
}

function renderCalendarContent() {
    const elements = getCalendarElements();

    if (elements.title) renderMonthTitle(elements.title);
    if (!elements.grid) return;

    renderCalendar({
        container: elements.grid,

        onSelectDate: () => {
            renderSelectedCalendarDay();
        },

        onMonthChange: () => {
            if (elements.title) renderMonthTitle(elements.title);
        },

        onReminderClick: reminder => {
            openReminderEditor(reminder);
        }
    });
}

function renderSelectedCalendarDay() {
    const elements = getCalendarElements();

    if (!elements.details) return;

    const state = getCalendarState();

    if (!state?.selectedDate) {
        elements.details.replaceChildren();
        return;
    }

    renderDayReminders({
        container: elements.details,
        date: state.selectedDate,

        onReminderClick: reminder => {
            openReminderEditor(reminder);
        }
    });
}

export async function refreshCalendar() {
    const reminders = await getReminders();

    setCalendarReminders(reminders);

    renderCalendarContent();
    renderSelectedCalendarDay();
}

function initializeCalendarControls() {
    getElement("calendar-prev")?.addEventListener("click", () => {
        previousPeriod();
        renderCalendarContent();
        renderSelectedCalendarDay();
    });

    getElement("calendar-next")?.addEventListener("click", () => {
        nextPeriod();
        renderCalendarContent();
        renderSelectedCalendarDay();
    });

    getElement("calendar-today")?.addEventListener("click", () => {
        goToToday();
        renderCalendarContent();
        renderSelectedCalendarDay();
    });

    $$("[data-calendar-view]").forEach(button => {
        button.addEventListener("click", () => {
            const view = button.dataset.calendarView;

            setCalendarView(view);

            $$("[data-calendar-view]").forEach(btn => {
                btn.classList.toggle("active", btn === button);
            });

            renderCalendarContent();
            renderSelectedCalendarDay();
        });
    });
}


/* =========================================================
   20. PUSH-BENACHRICHTIGUNGEN
========================================================= */

export async function renderNotificationSettings() {
    const status = await getNotificationStatus();
    const session = supabase
        ? await getCurrentSession()
        : null;
    const user = session?.user || null;

    const statusElement = getElement("push-status");
    const button = getElement("settings-push-button");

    if (statusElement) {
        if (!status.supported || !status.pushSupported) {
            statusElement.textContent =
                "Benachrichtigungen werden nicht unterstützt.";
        } else if (!user) {
            statusElement.textContent =
                "Melde dich an, um Push-Benachrichtigungen einzurichten.";
        } else if (status.pushSubscribed) {
            statusElement.textContent =
                "Push-Benachrichtigungen sind für dieses Gerät aktiviert.";
        } else if (status.granted) {
            statusElement.textContent =
                "Browser-Erlaubnis erteilt. Push-Abo noch nicht eingerichtet.";
        } else if (status.denied) {
            statusElement.textContent =
                "Benachrichtigungen wurden im Browser blockiert.";
        } else {
            statusElement.textContent =
                "Benachrichtigungen sind noch nicht aktiviert.";
        }
    }

    if (button) {
        button.disabled = !status.pushSupported;
        button.textContent = status.pushSubscribed
            ? "Push-Benachrichtigungen deaktivieren"
            : "Push-Benachrichtigungen aktivieren";
    }
}

async function handleNotificationButton() {
    try {
        const session = await getCurrentSession();
        const user = session?.user || null;

        if (!user) {
            showToast(
                "Bitte melde dich zuerst an, um Push-Benachrichtigungen zu aktivieren.",
                "warning"
            );
            return;
        }

        const pushStatus = await getPushSubscriptionStatus();

        if (pushStatus.subscribed) {
            await unsubscribeFromPush();
            showToast(
                "Push-Benachrichtigungen wurden für dieses Gerät deaktiviert.",
                "success"
            );
            await renderNotificationSettings();
            return;
        }

        const result = await requestNotificationPermission();

        if (result.granted) {
            await subscribeToPush();
            showToast(
                "Push-Benachrichtigungen sind eingerichtet.",
                "success"
            );
        } else {
            showToast(
                result.message || "Berechtigung nicht erteilt.",
                "warning"
            );
        }

        await renderNotificationSettings();

    } catch (error) {
        console.error("REMINDR: Benachrichtigungen:", error);

        showToast(
            error.message || "Benachrichtigungen konnten nicht aktiviert werden.",
            "error"
        );
    }
}


/* =========================================================
   22. QUICK ACTIONS
========================================================= */

function initializeQuickActions() {
    const openCreate = event => {
        event?.preventDefault();

        console.log("REMINDR: Erstellen-Button geklickt.");

        openReminderEditor();
    };

    const buttonIds = [
        "top-create-button",
        "quick-create",
        "mobile-create"
    ];

    buttonIds.forEach(id => {
        const button = getElement(id);

        if (!button) {
            console.warn(`REMINDR: Button ${id} nicht gefunden.`);
            return;
        }

        button.addEventListener("click", openCreate);
    });

    $$("[data-open-create]").forEach(button => {
        button.addEventListener("click", openCreate);
    });

    getElement("quick-shared")?.addEventListener("click", () => {
        switchView("shared");
    });

    getElement("quick-notifications")?.addEventListener("click", () => {
        switchView("settings");
    });

    getElement("notification-button")?.addEventListener("click", () => {
        switchView("settings");
    });

    getElement("invite-button")?.addEventListener("click", openShareDialog);
}


/* =========================================================
   23. SUCHE
========================================================= */

export async function searchReminders(query) {
    return getReminders({
        search: String(query || "").trim()
    });
}


/* =========================================================
   24. LOKALER SPEICHERSTATUS
========================================================= */

function updateConnectionStatus() {
    const element = getElement("connection-status");

    if (!element) return;

    element.classList.add("online");
    element.classList.remove("offline");

    const label = $("span:last-child", element);

    if (label) label.textContent = "Lokal gespeichert";
}

function initializeConnectionStatus() {
    updateConnectionStatus();

    window.addEventListener("online", updateConnectionStatus);
    window.addEventListener("offline", updateConnectionStatus);
}


/* =========================================================
   25. REFRESH UI
========================================================= */

async function safeRefresh(name, callback) {
    try {
        await callback();
    } catch (error) {
        console.error(
            `REMINDR: ${name} konnte nicht aktualisiert werden:`,
            error
        );
    }
}

export async function refreshUI() {
    await Promise.all([
        safeRefresh("Dashboard", renderDashboard),
        safeRefresh("Erinnerungen", renderAllReminders),
        safeRefresh("Erledigt", renderCompletedReminders),
        safeRefresh("Kalender", refreshCalendar),
        safeRefresh("Gemeinsam", renderSharedReminders),
        safeRefresh("Benachrichtigungen", renderNotificationSettings)
    ]);

    updateConnectionStatus();
}


/* =========================================================
   26. FORM EVENTS
========================================================= */

function initializeFormEvents() {
    getElement("reminder-form")?.addEventListener(
        "submit",
        handleReminderFormSubmit
    );

    getElement("invite-form")?.addEventListener(
        "submit",
        handleInviteSubmit
    );

    getElement("reminder-type")?.addEventListener(
        "change",
        updateRecipientVisibility
    );
}


/* =========================================================
   27. BUTTON EVENTS
========================================================= */

function initializeButtonEvents() {
    initializeQuickActions();

    getElement("settings-push-button")?.addEventListener(
        "click",
        handleNotificationButton
    );
}


/* =========================================================
   28. INITIALIZATION
========================================================= */

let uiInitialized = false;

export async function initializeUI(options = {}) {
    if (uiInitialized) {
        if (!options.skipInitialRefresh) {
            await refreshUI();
        }
        return true;
    }

    try {
        initializeNavigation();
        initializeModalEvents();
        initializeFormEvents();
        initializeButtonEvents();
        initializeFilters();
        initializeSearch();
        initializeCalendarControls();
        initializeConnectionStatus();

        ensureReminderIdField();
        updateRecipientVisibility();

        initializeCalendar();

        uiInitialized = true;

        if (!options.skipInitialRefresh) {
            await refreshUI();
        }

        console.info(
            "REMINDR: Benutzeroberfläche initialisiert."
        );

        return true;

    } catch (error) {
        uiInitialized = false;

        console.error(
            "REMINDR: Fehler beim Initialisieren der UI:",
            error
        );

        throw error;
    }
}


/* =========================================================
   29. DEFAULT EXPORT
========================================================= */

export default {
    initializeUI,
    refreshUI,

    switchView,

    showToast,

    openModal,
    closeModal,
    closeAllModals,

    renderDashboard,
    renderAllReminders,
    renderCompletedReminders,
    renderSharedReminders,

    refreshCalendar,
    renderNotificationSettings,

    openReminderEditor,
    openShareDialog,

    searchReminders
};
