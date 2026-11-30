/* =========================================================
   REMINDR – CALENDAR MODULE
   Datei: js/calendar.js
   Version: 3.2
   Monats-, Wochen- und Tagesansicht mit periodischer Navigation
========================================================= */

let currentDate = new Date();
let selectedDate = new Date();
let currentView = "month"; // "month" | "week" | "day"
let calendarReminders = [];

const WEEKDAYS = [
    "Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"
];

const WEEKDAYS_FULL = [
    "Montag", "Dienstag", "Mittwoch", "Donnerstag",
    "Freitag", "Samstag", "Sonntag"
];

const MONTHS = [
    "Januar", "Februar", "März", "April",
    "Mai", "Juni", "Juli", "August",
    "September", "Oktober", "November", "Dezember"
];

const calendarHandlers = new WeakMap();


/* =========================================================
   DATUMSHILFEN
========================================================= */

function pad(value) {
    return String(value).padStart(2, "0");
}

function isValidDate(date) {
    return date instanceof Date &&
        !Number.isNaN(date.getTime());
}

export function formatDate(date) {
    if (!isValidDate(date)) {
        throw new Error("Ungültiges Datum.");
    }

    return [
        date.getFullYear(),
        pad(date.getMonth() + 1),
        pad(date.getDate())
    ].join("-");
}

export function parseDate(value) {
    if (!value) return null;

    if (value instanceof Date) {
        if (!isValidDate(value)) return null;

        return new Date(
            value.getFullYear(),
            value.getMonth(),
            value.getDate()
        );
    }

    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(
        String(value).trim()
    );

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

export function formatDateGerman(date) {
    const parsed = parseDate(date);

    if (!parsed) return "";

    return new Intl.DateTimeFormat("de-DE", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    }).format(parsed);
}

function sameDay(a, b) {
    return (
        a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate()
    );
}

function addDays(date, days) {
    const copy = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate()
    );
    copy.setDate(copy.getDate() + days);
    return copy;
}

function getStartOfWeek(date) {
    const parsed = parseDate(date) || new Date();
    const dayIndex = (parsed.getDay() + 6) % 7;
    return addDays(parsed, -dayIndex);
}

function getISOWeekNumber(date) {
    const target = new Date(
        Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
    );
    const dayNum = target.getUTCDay() || 7;
    target.setUTCDate(target.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
    return Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
}

function getReminderDate(reminder) {
    if (!reminder) return null;

    if (reminder.date) {
        return parseDate(reminder.date);
    }

    if (reminder.due_at) {
        const date = new Date(reminder.due_at);

        if (!isValidDate(date)) return null;

        return new Date(
            date.getFullYear(),
            date.getMonth(),
            date.getDate()
        );
    }

    return null;
}

function getReminderTime(reminder) {
    if (!reminder) return "23:59";

    if (reminder.time) {
        return String(reminder.time).slice(0, 5);
    }

    if (reminder.due_at) {
        const date = new Date(reminder.due_at);

        if (isValidDate(date)) {
            return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
        }
    }

    return "23:59";
}


/* =========================================================
   ERINNERUNGEN
========================================================= */

export function setCalendarReminders(reminders = []) {
    calendarReminders = Array.isArray(reminders)
        ? [...reminders]
        : [];

    return calendarReminders;
}

export function getCalendarReminders() {
    return [...calendarReminders];
}

export function getRemindersForDate(date) {
    const parsed = parseDate(date);

    if (!parsed) return [];

    const dateKey = formatDate(parsed);

    return calendarReminders
        .filter(reminder => {
            if (
                reminder.completed === true ||
                reminder.done === true
            ) {
                return false;
            }

            const reminderDate = getReminderDate(reminder);

            return (
                reminderDate &&
                formatDate(reminderDate) === dateKey
            );
        })
        .sort((a, b) => {
            return getReminderTime(a).localeCompare(
                getReminderTime(b)
            );
        });
}


/* =========================================================
   MONATS- & WOCHENDATEN
========================================================= */

export function getMonthData(date = currentDate) {
    const parsed = parseDate(date);

    if (!parsed) {
        throw new Error("Ungültiger Monat.");
    }

    const year = parsed.getFullYear();
    const month = parsed.getMonth();

    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;

    const daysInMonth = new Date(
        year,
        month + 1,
        0
    ).getDate();

    const cells = [];

    for (let i = 0; i < startOffset; i++) {
        const cellDate = new Date(
            year,
            month,
            i - startOffset + 1
        );

        cells.push({
            date: cellDate,
            day: cellDate.getDate(),
            currentMonth: false,
            dateKey: formatDate(cellDate)
        });
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const cellDate = new Date(year, month, day);

        cells.push({
            date: cellDate,
            day,
            currentMonth: true,
            dateKey: formatDate(cellDate)
        });
    }

    let nextDay = 1;

    while (cells.length < 42) {
        const cellDate = new Date(
            year,
            month + 1,
            nextDay++
        );

        cells.push({
            date: cellDate,
            day: cellDate.getDate(),
            currentMonth: false,
            dateKey: formatDate(cellDate)
        });
    }

    return {
        year,
        month,
        monthName: MONTHS[month],
        daysInMonth,
        cells
    };
}

export function getWeekData(date = selectedDate) {
    const start = getStartOfWeek(date);
    const end = addDays(start, 6);
    const weekNumber = getISOWeekNumber(start);

    const days = [];
    for (let i = 0; i < 7; i++) {
        const cellDate = addDays(start, i);
        days.push({
            date: cellDate,
            day: cellDate.getDate(),
            weekdayShort: WEEKDAYS[i],
            weekdayFull: WEEKDAYS_FULL[i],
            currentMonth: cellDate.getMonth() === currentDate.getMonth(),
            dateKey: formatDate(cellDate)
        });
    }

    return {
        start,
        end,
        weekNumber,
        days
    };
}


/* =========================================================
   ANSICHT & NAVIGATION
========================================================= */

export function setCalendarView(view) {
    if (!["month", "week", "day"].includes(view)) {
        return currentView;
    }

    currentView = view;

    if (view === "week" || view === "day") {
        currentDate = new Date(
            selectedDate.getFullYear(),
            selectedDate.getMonth(),
            1
        );
    }

    return currentView;
}

export function getCalendarView() {
    return currentView;
}

export function previousPeriod() {
    if (currentView === "week") {
        selectedDate = addDays(selectedDate, -7);
        currentDate = new Date(
            selectedDate.getFullYear(),
            selectedDate.getMonth(),
            1
        );
    } else if (currentView === "day") {
        selectedDate = addDays(selectedDate, -1);
        currentDate = new Date(
            selectedDate.getFullYear(),
            selectedDate.getMonth(),
            1
        );
    } else {
        currentDate = new Date(
            currentDate.getFullYear(),
            currentDate.getMonth() - 1,
            1
        );
        selectedDate = new Date(
            currentDate.getFullYear(),
            currentDate.getMonth(),
            Math.min(
                selectedDate.getDate(),
                new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate()
            )
        );
    }

    return getCalendarState();
}

export function nextPeriod() {
    if (currentView === "week") {
        selectedDate = addDays(selectedDate, 7);
        currentDate = new Date(
            selectedDate.getFullYear(),
            selectedDate.getMonth(),
            1
        );
    } else if (currentView === "day") {
        selectedDate = addDays(selectedDate, 1);
        currentDate = new Date(
            selectedDate.getFullYear(),
            selectedDate.getMonth(),
            1
        );
    } else {
        currentDate = new Date(
            currentDate.getFullYear(),
            currentDate.getMonth() + 1,
            1
        );
        selectedDate = new Date(
            currentDate.getFullYear(),
            currentDate.getMonth(),
            Math.min(
                selectedDate.getDate(),
                new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate()
            )
        );
    }

    return getCalendarState();
}

export function previousMonth() {
    return previousPeriod();
}

export function nextMonth() {
    return nextPeriod();
}

export function goToToday() {
    currentDate = new Date();
    selectedDate = new Date();

    return getCalendarState();
}

export function selectCalendarDate(value) {
    const parsed = parseDate(value);

    if (!parsed) {
        throw new Error("Ungültiges Kalenderdatum.");
    }

    selectedDate = parsed;

    currentDate = new Date(
        parsed.getFullYear(),
        parsed.getMonth(),
        1
    );

    return getCalendarState();
}

export function getSelectedDate() {
    return formatDate(selectedDate);
}


/* =========================================================
   KALENDERZUSTAND
========================================================= */

function enrichCell(cell, today) {
    const reminders = getRemindersForDate(cell.dateKey);

    return {
        ...cell,
        reminders,
        isToday: sameDay(cell.date, today),
        isSelected: sameDay(cell.date, selectedDate),
        hasReminders: reminders.length > 0,
        reminderCount: reminders.length,
        hasHighPriority: reminders.some(r =>
            ["high", "urgent"].includes(r.priority)
        ),
        hasUrgentPriority: reminders.some(r =>
            r.priority === "urgent"
        )
    };
}

export function getCalendarState() {
    const monthData = getMonthData(currentDate);
    const weekData = getWeekData(selectedDate);
    const today = new Date();

    return {
        ...monthData,
        view: currentView,

        selectedDate: formatDate(selectedDate),
        today: formatDate(today),

        selectedReminders: getRemindersForDate(selectedDate),

        cells: monthData.cells.map(cell => enrichCell(cell, today)),

        week: {
            ...weekData,
            days: weekData.days.map(day => enrichCell(day, today))
        }
    };
}


/* =========================================================
   KALENDER RENDERN
========================================================= */

function resolveCalendarGrid(container) {
    if (!container) return null;

    if (container.classList.contains("calendar-grid")) {
        return container;
    }

    const existingGrid = container.querySelector(".calendar-grid");

    if (existingGrid) {
        return existingGrid;
    }

    container.classList.add("calendar-grid");
    return container;
}

function renderMonthGrid(grid, state) {
    grid.className = "calendar-grid calendar-mode-month";

    const weekdaysWrapper = document.createElement("div");
    weekdaysWrapper.className = "calendar-weekdays";

    WEEKDAYS.forEach(day => {
        const element = document.createElement("div");
        element.className = "calendar-weekday";
        element.textContent = day;
        weekdaysWrapper.appendChild(element);
    });

    grid.appendChild(weekdaysWrapper);

    state.cells.forEach(cell => {
        const button = document.createElement("button");

        button.type = "button";
        button.className = "calendar-day";
        button.dataset.date = cell.dateKey;

        if (!cell.currentMonth) {
            button.classList.add("outside-month", "muted");
        }
        if (cell.isToday) button.classList.add("today");
        if (cell.isSelected) button.classList.add("selected");
        if (cell.hasReminders) button.classList.add("has-reminders");
        if (cell.hasHighPriority) button.classList.add("has-high-priority");
        if (cell.hasUrgentPriority) button.classList.add("has-urgent-priority");

        button.setAttribute(
            "aria-label",
            `${formatDateGerman(cell.date)}, ${cell.reminderCount} Erinnerungen`
        );
        button.setAttribute("aria-pressed", String(cell.isSelected));

        const number = document.createElement("span");
        number.className = "calendar-day-number";
        number.textContent = String(cell.day);
        button.appendChild(number);

        if (cell.hasReminders) {
            const indicators = document.createElement("span");
            indicators.className = "calendar-day-indicators";

            const dotCount = Math.min(cell.reminderCount, 3);
            for (let i = 0; i < dotCount; i++) {
                indicators.appendChild(document.createElement("span"));
            }

            const badge = document.createElement("span");
            badge.className = "calendar-day-indicator";
            badge.textContent =
                cell.reminderCount > 9 ? "9+" : String(cell.reminderCount);

            button.append(indicators, badge);
        }

        grid.appendChild(button);
    });
}

function renderWeekGrid(grid, state, onReminderClick) {
    grid.className = "calendar-week-grid calendar-mode-week";

    state.week.days.forEach(dayCell => {
        const column = document.createElement("div");
        column.className = "calendar-week-column";

        if (dayCell.isToday) column.classList.add("today");
        if (dayCell.isSelected) column.classList.add("selected");

        const headerBtn = document.createElement("button");
        headerBtn.type = "button";
        headerBtn.className = "calendar-week-header calendar-day";
        headerBtn.dataset.date = dayCell.dateKey;

        if (dayCell.isToday) headerBtn.classList.add("today");
        if (dayCell.isSelected) headerBtn.classList.add("selected");

        const weekdayLabel = document.createElement("span");
        weekdayLabel.className = "calendar-week-dayname";
        weekdayLabel.textContent = dayCell.weekdayShort;

        const dateNumber = document.createElement("span");
        dateNumber.className = "calendar-day-number";
        dateNumber.textContent =
            `${pad(dayCell.day)}.${pad(dayCell.date.getMonth() + 1)}.`;

        headerBtn.append(weekdayLabel, dateNumber);
        column.appendChild(headerBtn);

        const list = document.createElement("div");
        list.className = "calendar-week-events";

        if (!dayCell.reminders.length) {
            const empty = document.createElement("span");
            empty.className = "calendar-week-empty";
            empty.textContent = "–";
            list.appendChild(empty);
        } else {
            dayCell.reminders.forEach(reminder => {
                const eventBtn = document.createElement("button");
                eventBtn.type = "button";
                const priorityValue = reminder.priority || "normal";
                eventBtn.className =
                    `calendar-week-event priority-${priorityValue}`;

                const timeEl = document.createElement("span");
                timeEl.className = "calendar-week-event-time";
                timeEl.textContent = reminder.time
                    ? String(reminder.time).slice(0, 5)
                    : (reminder.due_at ? getReminderTime(reminder) : "Ganztägig");

                const titleEl = document.createElement("span");
                titleEl.className = "calendar-week-event-title";
                titleEl.textContent = reminder.title || "Erinnerung";

                eventBtn.append(timeEl, titleEl);

                eventBtn.addEventListener("click", event => {
                    event.stopPropagation();
                    selectCalendarDate(dayCell.dateKey);
                    onReminderClick?.(reminder);
                });

                list.appendChild(eventBtn);
            });
        }

        column.appendChild(list);
        grid.appendChild(column);
    });
}

function renderDayTimeline(grid, state, onReminderClick) {
    grid.className = "calendar-day-timeline calendar-mode-day";

    const reminders = state.selectedReminders;

    const strip = document.createElement("div");
    strip.className = "calendar-day-strip";

    state.week.days.forEach(dayCell => {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "calendar-day-pill calendar-day";
        pill.dataset.date = dayCell.dateKey;

        if (dayCell.isToday) pill.classList.add("today");
        if (dayCell.isSelected) pill.classList.add("selected");
        if (dayCell.hasReminders) pill.classList.add("has-reminders");

        const wd = document.createElement("span");
        wd.className = "calendar-day-pill-name";
        wd.textContent = dayCell.weekdayShort;

        const num = document.createElement("strong");
        num.className = "calendar-day-pill-num";
        num.textContent = String(dayCell.day);

        pill.append(wd, num);
        strip.appendChild(pill);
    });

    grid.appendChild(strip);

    const allDayReminders = reminders.filter(
        r => !r.time && !r.due_at
    );
    const timedReminders = reminders.filter(
        r => Boolean(r.time || r.due_at)
    );

    if (allDayReminders.length) {
        const allDayBox = document.createElement("div");
        allDayBox.className = "calendar-allday-box";

        const label = document.createElement("span");
        label.className = "calendar-allday-label";
        label.textContent = "Ganztägig";
        allDayBox.appendChild(label);

        allDayReminders.forEach(reminder => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className =
                `calendar-timeline-event priority-${reminder.priority || "normal"}`;
            btn.textContent = reminder.title || "Erinnerung";
            btn.addEventListener("click", () => onReminderClick?.(reminder));
            allDayBox.appendChild(btn);
        });

        grid.appendChild(allDayBox);
    }

    const hoursWithEvents = new Set(
        timedReminders.map(r => Number(getReminderTime(r).slice(0, 2)))
    );

    const startHour = Math.min(6, ...hoursWithEvents);
    const endHour = Math.max(22, ...hoursWithEvents);

    const slotsWrapper = document.createElement("div");
    slotsWrapper.className = "calendar-timeline-slots";

    for (let hour = startHour; hour <= endHour; hour++) {
        const row = document.createElement("div");
        row.className = "calendar-timeline-row";

        const hourLabel = document.createElement("div");
        hourLabel.className = "calendar-timeline-hour";
        hourLabel.textContent = `${pad(hour)}:00`;

        const slotContent = document.createElement("div");
        slotContent.className = "calendar-timeline-content";

        const matching = timedReminders.filter(
            r => Number(getReminderTime(r).slice(0, 2)) === hour
        );

        matching.forEach(reminder => {
            const priorityValue = reminder.priority || "normal";
            const card = document.createElement("button");
            card.type = "button";
            card.className =
                `calendar-timeline-event priority-${priorityValue}`;

            const timeSpan = document.createElement("span");
            timeSpan.className = "calendar-timeline-event-time";
            timeSpan.textContent = getReminderTime(reminder);

            const titleSpan = document.createElement("strong");
            titleSpan.className = "calendar-timeline-event-title";
            titleSpan.textContent = reminder.title || "Erinnerung";

            card.append(timeSpan, titleSpan);

            if (reminder.description) {
                const descSpan = document.createElement("small");
                descSpan.className = "calendar-timeline-event-desc";
                descSpan.textContent = reminder.description;
                card.appendChild(descSpan);
            }

            card.addEventListener("click", () => {
                onReminderClick?.(reminder);
            });

            slotContent.appendChild(card);
        });

        row.append(hourLabel, slotContent);
        slotsWrapper.appendChild(row);
    }

    grid.appendChild(slotsWrapper);
}

export function renderCalendar(
    options = {},
    legacyCallback = null
) {
    let rawContainer;
    let onSelectDate;
    let onMonthChange;
    let onReminderClick;

    if (
        typeof HTMLElement !== "undefined" &&
        options instanceof HTMLElement
    ) {
        rawContainer = options;
        onSelectDate = legacyCallback;
    } else {
        rawContainer = options.container ||
            document.getElementById("calendar-grid") ||
            document.getElementById("calendar-container");

        onSelectDate = options.onSelectDate;
        onMonthChange = options.onMonthChange;
        onReminderClick = options.onReminderClick;
    }

    const grid = resolveCalendarGrid(rawContainer);

    if (!grid) {
        return getCalendarState();
    }

    const state = getCalendarState();

    grid.replaceChildren();

    if (currentView === "week") {
        renderWeekGrid(grid, state, onReminderClick);
    } else if (currentView === "day") {
        renderDayTimeline(grid, state, onReminderClick);
    } else {
        renderMonthGrid(grid, state);
    }

    const previousEntry = calendarHandlers.get(grid);

    if (previousEntry?.clickHandler) {
        grid.removeEventListener("click", previousEntry.clickHandler);
    }

    const clickHandler = event => {
        const button = event.target.closest(
            ".calendar-day[data-date]"
        );

        if (!button || !grid.contains(button)) {
            return;
        }

        const oldMonth = currentDate.getMonth();
        const oldYear = currentDate.getFullYear();

        const newState = selectCalendarDate(
            button.dataset.date
        );

        const monthChanged =
            oldMonth !== newState.month ||
            oldYear !== newState.year;

        renderCalendar({
            container: grid,
            onSelectDate,
            onMonthChange,
            onReminderClick
        });

        renderMonthTitle();

        onSelectDate?.(
            newState.selectedDate,
            newState.selectedReminders
        );

        if (monthChanged) {
            onMonthChange?.(newState);
        }
    };

    grid.addEventListener("click", clickHandler);

    calendarHandlers.set(grid, {
        clickHandler,
        onSelectDate,
        onMonthChange,
        onReminderClick
    });

    return state;
}


/* =========================================================
   MONATS- / WOCHEN- / TAGESÜBERSCHRIFT
========================================================= */

export function renderMonthTitle(element) {
    if (typeof element === "string") {
        element = document.getElementById(element);
    }

    element ||= document.getElementById("calendar-month") ||
        document.getElementById("calendar-month-title");

    if (!element) return;

    const state = getCalendarState();

    if (currentView === "week") {
        const { start, end, weekNumber } = state.week;
        const startStr = `${pad(start.getDate())}.${pad(start.getMonth() + 1)}.`;
        const endStr = `${pad(end.getDate())}.${pad(end.getMonth() + 1)}.${end.getFullYear()}`;
        element.textContent = `KW ${weekNumber} · ${startStr} – ${endStr}`;
        return;
    }

    if (currentView === "day") {
        const dayIndex = (selectedDate.getDay() + 6) % 7;
        element.textContent =
            `${WEEKDAYS_FULL[dayIndex]}, ${formatDateGerman(selectedDate)}`;
        return;
    }

    element.textContent =
        `${state.monthName} ${state.year}`;
}


/* =========================================================
   TAGESÜBERSICHT UNTER DEM KALENDER
========================================================= */

export function renderDayReminders(
    options = {},
    legacyDate = null,
    legacyCallback = null
) {
    let container;
    let date;
    let onReminderClick;

    if (
        typeof HTMLElement !== "undefined" &&
        options instanceof HTMLElement
    ) {
        container = options;
        date = legacyDate;
        onReminderClick = legacyCallback;
    } else {
        container = options.container ||
            document.getElementById("calendar-day-details") ||
            document.getElementById("calendar-day-reminders");

        date = options.date;
        onReminderClick = options.onReminderClick;
    }

    if (!container) return [];

    if (currentView === "day") {
        container.replaceChildren();
        return getRemindersForDate(date || selectedDate);
    }

    const targetDate = parseDate(date) || selectedDate;
    const reminders = getRemindersForDate(targetDate);

    container.replaceChildren();

    const heading = document.createElement("h3");
    heading.textContent = `Termine am ${formatDateGerman(targetDate)}`;
    container.appendChild(heading);

    if (!reminders.length) {
        const empty = document.createElement("div");
        empty.className = "calendar-empty-state";
        empty.textContent =
            "Für diesen Tag sind keine Erinnerungen geplant.";
        container.appendChild(empty);
        return reminders;
    }

    reminders.forEach(reminder => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "calendar-reminder-item";

        const time = document.createElement("span");
        time.className = "calendar-reminder-time";
        time.textContent =
            reminder.time
                ? String(reminder.time).slice(0, 5)
                : (reminder.due_at
                    ? getReminderTime(reminder)
                    : "Ganztägig");

        const title = document.createElement("span");
        title.className = "calendar-reminder-title";
        title.textContent = reminder.title || "Erinnerung";

        const priority = document.createElement("span");
        const priorityValue = reminder.priority || "normal";
        priority.className =
            `calendar-reminder-priority priority-${priorityValue}`;

        const priorityLabels = {
            urgent: "Dringend",
            high: "Hoch",
            medium: "Normal",
            normal: "Normal",
            low: "Niedrig"
        };

        priority.textContent =
            priorityLabels[priorityValue] || "Normal";

        item.append(time, title, priority);

        item.addEventListener("click", () => {
            onReminderClick?.(reminder);
        });

        container.appendChild(item);
    });

    return reminders;
}


/* =========================================================
   ERINNERUNGEN AKTUALISIEREN
========================================================= */

export function refreshCalendar(reminders = null) {
    if (Array.isArray(reminders)) {
        setCalendarReminders(reminders);
    }

    const state = getCalendarState();

    const container = document.getElementById("calendar-grid") ||
        document.getElementById("calendar-container");

    const grid = resolveCalendarGrid(container);

    if (grid) {
        const entry = calendarHandlers.get(grid);

        renderCalendar({
            container: grid,
            onSelectDate: entry?.onSelectDate,
            onMonthChange: entry?.onMonthChange,
            onReminderClick: entry?.onReminderClick
        });
    }

    renderMonthTitle();
    renderDayReminders();

    return state;
}


/* =========================================================
   INITIALISIERUNG
========================================================= */

export function initializeCalendar(reminders = []) {
    setCalendarReminders(reminders);

    currentDate = new Date();
    selectedDate = new Date();
    currentView = "month";

    return getCalendarState();
}


/* =========================================================
   DEFAULT EXPORT
========================================================= */

export default {
    formatDate,
    parseDate,
    formatDateGerman,

    setCalendarReminders,
    getCalendarReminders,
    getRemindersForDate,

    getMonthData,
    getWeekData,
    setCalendarView,
    getCalendarView,
    previousPeriod,
    nextPeriod,
    previousMonth,
    nextMonth,
    goToToday,
    selectCalendarDate,
    getSelectedDate,

    getCalendarState,

    renderCalendar,
    renderMonthTitle,
    renderDayReminders,

    refreshCalendar,
    initializeCalendar
};
