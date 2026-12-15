/**
 * Filtering, sorting and facet counting for a board, as pure functions.
 *
 * The board view is decided by the URL: which tasks match, how they are
 * ordered, and what each filter option would find. All of that is answered
 * here, on plain arrays, so the server render and the tests agree and a
 * filter cannot mean one thing on the page and another in a count.
 *
 * Two rules shape the module:
 *
 * 1. **Filters AND together.** A task has to pass every facet that is set.
 * 2. **A facet count ignores its own facet.** The number beside "Urgent" is
 *    how many tasks you would see if you picked it, with the other filters
 *    still applied - otherwise every option would show the same total and
 *    the number would tell you nothing.
 *
 * Sorting never touches the stored order. Manual order lives in `position`
 * on the row, so switching to PRIORITY and back restores it by doing
 * nothing at all.
 */

import { SORT_MODES } from "./constants.js";

/**
 * The value of the assignee filter that means "whoever is looking".
 *
 * The URL carries `me` rather than a user id, so a filtered link works for
 * the person who opens it rather than only for the person who made it.
 */
export const ME = "me";

/**
 * The facets a filter can narrow by, and the field each one reads on the
 * filter object.
 */
export const FILTER_FACETS = Object.freeze({
	assignee: "assigneeId",
	priority: "priority",
	due: "dueBucket",
	label: "labelId",
});

/** Priority order, most urgent first, used by the PRIORITY sort. */
const PRIORITY_ORDER = Object.freeze({
	URGENT: 0,
	HIGH: 1,
	MEDIUM: 2,
	LOW: 3,
});

/**
 * How each facet recognises a task.
 *
 * @type {Record<string, (task: Object, value: string) => boolean>}
 */
const FACET_TESTS = {
	assignee: (task, value) => (task.assignee?.id ?? null) === value,
	priority: (task, value) => task.priority === value,
	due: (task, value) => task.dueBucket === value,
	label: (task, value) =>
		(task.labels ?? []).some((label) => label.id === value),
};

/**
 * Whether a task's title contains the search text, ignoring case.
 *
 * @param {Object} task
 * @param {string | null | undefined} search
 * @returns {boolean}
 */
function matchesSearch(task, search) {
	if (!search) {
		return true;
	}

	return task.title.toLowerCase().includes(search.trim().toLowerCase());
}

/**
 * Whether a task passes every filter that is set.
 *
 * An unset filter is not a filter: `null`, `undefined` and an empty string
 * all mean "any", so a caller can build the object from a URL without
 * stripping the blanks first.
 *
 * @param {Object} task - A task view from `toTaskView`
 * @param {Object} [filters]
 * @param {string | null} [filters.search] - Free text over the title
 * @param {string | null} [filters.assigneeId]
 * @param {string | null} [filters.priority]
 * @param {string | null} [filters.dueBucket]
 * @param {string | null} [filters.labelId]
 * @returns {boolean}
 */
export function matchesFilters(task, filters = {}) {
	if (!matchesSearch(task, filters.search)) {
		return false;
	}

	for (const [facet, field] of Object.entries(FILTER_FACETS)) {
		const value = filters[field];

		if (value && !FACET_TESTS[facet](task, value)) {
			return false;
		}
	}

	return true;
}

/**
 * The tasks that match every filter, in the order they were given.
 *
 * @param {Array<Object>} tasks
 * @param {Object} [filters]
 * @returns {Array<Object>}
 */
export function filterTasks(tasks, filters = {}) {
	return tasks.filter((task) => matchesFilters(task, filters));
}

/**
 * How many tasks would match if one facet were set to one value.
 *
 * Every other filter still applies, which is what makes the number beside
 * an option a prediction of the view picking it would give you.
 *
 * @param {Array<Object>} tasks
 * @param {Object} filters - The filters as they stand
 * @param {"assignee" | "priority" | "due" | "label"} facet
 * @param {string} value
 * @returns {number}
 */
export function countFacet(tasks, filters, facet, value) {
	const field = FILTER_FACETS[facet];
	const test = FACET_TESTS[facet];

	if (!field || !test) {
		return 0;
	}

	const withoutFacet = { ...filters, [field]: null };

	return tasks.filter(
		(task) => matchesFilters(task, withoutFacet) && test(task, value),
	).length;
}

/**
 * How many tasks would match with one facet cleared.
 *
 * This is the number beside "Anyone", "Any priority" and the rest: what the
 * board would show if that one control went back to its default.
 *
 * @param {Array<Object>} tasks
 * @param {Object} filters
 * @param {"assignee" | "priority" | "due" | "label"} facet
 * @returns {number}
 */
export function countWithoutFacet(tasks, filters, facet) {
	const field = FILTER_FACETS[facet];

	if (!field) {
		return 0;
	}

	return filterTasks(tasks, { ...filters, [field]: null }).length;
}

/**
 * The counts every filter control shows, in one pass of shape.
 *
 * @param {Array<Object>} tasks - Every task on the board
 * @param {Object} filters - The filters as they stand
 * @param {Record<string, string[]>} values - The values to count per facet
 * @returns {{
 *   any: Record<string, number>,
 *   assignee: Record<string, number>,
 *   priority: Record<string, number>,
 *   due: Record<string, number>,
 *   label: Record<string, number>
 * }}
 */
export function facetCounts(tasks, filters, values = {}) {
	const counts = { any: {} };

	for (const facet of Object.keys(FILTER_FACETS)) {
		counts.any[facet] = countWithoutFacet(tasks, filters, facet);
		counts[facet] = Object.fromEntries(
			(values[facet] ?? []).map((value) => [
				value,
				countFacet(tasks, filters, facet, value),
			]),
		);
	}

	return counts;
}

/**
 * A timestamp for a date that may arrive as a Date or an ISO string.
 *
 * @param {Date | string | null | undefined} value
 * @returns {number | null}
 */
function timeOf(value) {
	if (!value) {
		return null;
	}

	const time = value instanceof Date ? value.getTime() : Date.parse(value);

	return Number.isNaN(time) ? null : time;
}

/**
 * Sorts a column's tasks for display.
 *
 * MANUAL is the stored order: the array is returned by identity, so the
 * caller can tell a sorted view from the manual one without comparing ids.
 * Every other mode copies before sorting and leans on `Array#sort` being
 * stable, so tasks that tie keep their manual order - which is also why
 * switching back to MANUAL restores it exactly: nothing was ever written.
 *
 * @param {Array<Object>} tasks - Tasks already in manual order
 * @param {string} [mode] - One of SORT_MODES
 * @returns {Array<Object>}
 */
export function sortTasks(tasks, mode = "MANUAL") {
	if (!SORT_MODES.includes(mode) || mode === "MANUAL") {
		return tasks;
	}

	const sorted = [...tasks];

	if (mode === "PRIORITY") {
		sorted.sort(
			(a, b) =>
				(PRIORITY_ORDER[a.priority] ?? 99) - (PRIORITY_ORDER[b.priority] ?? 99),
		);
		return sorted;
	}

	if (mode === "DUE_DATE") {
		sorted.sort((a, b) => {
			const left = timeOf(a.dueDate);
			const right = timeOf(b.dueDate);

			// No due date sorts last: it is not urgent, and it is not a date.
			if (left === null && right === null) {
				return 0;
			}

			if (left === null) {
				return 1;
			}

			if (right === null) {
				return -1;
			}

			return left - right;
		});
		return sorted;
	}

	// CREATED: newest first, because the reason to sort by creation is
	// usually to see what has just arrived.
	sorted.sort(
		(a, b) => (timeOf(b.createdAt) ?? 0) - (timeOf(a.createdAt) ?? 0),
	);

	return sorted;
}

/**
 * The words a sort mode is shown under.
 *
 * @param {string} mode
 * @returns {string}
 */
export function sortModeLabel(mode) {
	const labels = {
		MANUAL: "Manual order",
		PRIORITY: "Priority",
		DUE_DATE: "Due date",
		CREATED: "Newest first",
	};

	return labels[mode] ?? labels.MANUAL;
}

/**
 * Whether anything is narrowing the board.
 *
 * The sort mode is deliberately not part of this: sorting changes the order
 * of what is shown, filtering changes what is shown, and the two are
 * treated differently - a filter has to be cleared before a card can be
 * dragged, a sort only has to be set back to manual.
 *
 * @param {Object} [view] - A board view parsed from the URL
 * @returns {boolean}
 */
export function isFiltering(view = {}) {
	return Boolean(
		view.q || view.assignee || view.priority || view.due || view.label,
	);
}
