/**
 * Pure helpers for presenting a task.
 *
 * Nothing here touches the database or the clock: every function takes the
 * values it needs as arguments, so the same code runs on the server, in the
 * browser and in the tests, and a due date can never be classified
 * differently in two places.
 *
 * Days are compared in UTC. The seed anchors due dates to midnight UTC, and
 * a bucket that depended on the viewer's timezone would disagree with the
 * data it is describing.
 */

import { PRIORITIES } from "./constants.js";

const DAY_IN_MS = 24 * 60 * 60 * 1000;

/** The buckets a due date can fall into. */
export const DUE_BUCKETS = Object.freeze([
	"OVERDUE",
	"TODAY",
	"THIS_WEEK",
	"LATER",
	"NONE",
]);

/**
 * Midnight UTC of the day a date falls on.
 *
 * @param {Date | string | number} value
 * @returns {Date}
 */
export function startOfUtcDay(value) {
	const date = value instanceof Date ? value : new Date(value);

	return new Date(
		Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
	);
}

/**
 * Which bucket a due date falls into.
 *
 * "This week" means the next seven days, today excluded - it is the window in
 * which something is close enough to plan around without being urgent yet.
 *
 * @param {Date | string | null | undefined} dueDate
 * @param {Date} [now] - The moment to compare against
 * @returns {"OVERDUE" | "TODAY" | "THIS_WEEK" | "LATER" | "NONE"}
 */
export function dueBucket(dueDate, now = new Date()) {
	if (!dueDate) {
		return "NONE";
	}

	const due = startOfUtcDay(dueDate);
	const today = startOfUtcDay(now);
	const difference = due.getTime() - today.getTime();

	if (difference < 0) {
		return "OVERDUE";
	}

	if (difference === 0) {
		return "TODAY";
	}

	if (difference <= 7 * DAY_IN_MS) {
		return "THIS_WEEK";
	}

	return "LATER";
}

/**
 * The words shown for a bucket, used in the card badge and in the filter bar.
 *
 * @param {string} bucket
 * @returns {string}
 */
export function dueBucketLabel(bucket) {
	const labels = {
		OVERDUE: "Overdue",
		TODAY: "Due today",
		THIS_WEEK: "Due this week",
		LATER: "Later",
		NONE: "No due date",
	};

	return labels[bucket] ?? labels.NONE;
}

const DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});

/**
 * A short, timezone-stable rendering of a due date, e.g. "8 Dec".
 *
 * The UTC timezone is pinned so the server and the browser cannot disagree
 * about the day and cause a hydration mismatch.
 *
 * @param {Date | string | null | undefined} dueDate
 * @returns {string | null}
 */
export function formatDueDate(dueDate) {
	if (!dueDate) {
		return null;
	}

	const date = dueDate instanceof Date ? dueDate : new Date(dueDate);

	if (Number.isNaN(date.getTime())) {
		return null;
	}

	return DATE_FORMATTER.format(date);
}

/**
 * The value a `<input type="date">` needs for a due date.
 *
 * @param {Date | string | null | undefined} dueDate
 * @returns {string} - "YYYY-MM-DD", or an empty string when there is no date
 */
export function toDateInputValue(dueDate) {
	if (!dueDate) {
		return "";
	}

	const date = dueDate instanceof Date ? dueDate : new Date(dueDate);

	if (Number.isNaN(date.getTime())) {
		return "";
	}

	return date.toISOString().slice(0, 10);
}

/**
 * How far through its subtasks a task is.
 *
 * @param {Array<{ completedAt: Date | string | null }>} [subtasks]
 * @returns {{ done: number, total: number, label: string | null }}
 */
export function subtaskProgress(subtasks = []) {
	const total = subtasks.length;
	const done = subtasks.filter((subtask) =>
		Boolean(subtask?.completedAt),
	).length;

	return {
		done,
		total,
		// The card only shows the fraction when there is something to count.
		label: total === 0 ? null : `${done}/${total}`,
	};
}

/**
 * The word shown for a priority.
 *
 * @param {string} priority
 * @returns {string}
 */
export function priorityLabel(priority) {
	const labels = {
		LOW: "Low",
		MEDIUM: "Medium",
		HIGH: "High",
		URGENT: "Urgent",
	};

	return labels[priority] ?? priority;
}

/**
 * Whether a value is one of the priorities the app knows.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isPriority(value) {
	return PRIORITIES.includes(value);
}
