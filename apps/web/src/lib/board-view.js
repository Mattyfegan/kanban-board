import { boardViewSchema, ME } from "@kanban/config";

/**
 * The board view, read from and written to the URL.
 *
 * The filter bar owns no state of its own: every change is written into the
 * query string, the server re-renders the board from it, and the controls
 * read their values back out of the same place. That is what makes a
 * filtered view a link someone can send, and what makes a reload land on
 * the same board.
 *
 * Parsing is deliberately forgiving, one parameter at a time. A hand-edited
 * URL with `priority=WHENEVER` drops that parameter and keeps the rest,
 * rather than failing the page - the URL is user input, and the worst a bad
 * value should do is filter nothing.
 */

/**
 * The first value of a search parameter.
 *
 * Next hands a repeated parameter over as an array. The board has no use
 * for a list, so the first value wins.
 *
 * @param {string | string[] | undefined} value
 * @returns {string | undefined}
 */
function firstValue(value) {
	if (Array.isArray(value)) {
		return value[0];
	}

	return typeof value === "string" ? value : undefined;
}

/**
 * Reads the view out of the page's search parameters.
 *
 * @param {Record<string, string | string[] | undefined>} [searchParams]
 * @returns {{
 *   q: string,
 *   assignee?: string,
 *   priority?: string,
 *   due?: string,
 *   label?: string,
 *   sort: string
 * }}
 */
export function parseBoardView(searchParams = {}) {
	const view = {};

	for (const [key, schema] of Object.entries(boardViewSchema.shape)) {
		const parsed = schema.safeParse(firstValue(searchParams[key]));

		if (parsed.success && parsed.data !== undefined) {
			view[key] = parsed.data;
		}
	}

	// The schema's defaults already fill these in for a present value, but
	// an absent one parses to `undefined`, and the page needs a string.
	return { q: "", sort: "MANUAL", ...view };
}

/**
 * Writes a view back into search parameters, leaving the defaults out.
 *
 * A default that is left out is a default that can change later: the URL
 * for an unfiltered, manually ordered board is the bare path, with no
 * `?sort=MANUAL` to pin it to today's default.
 *
 * @param {Object} [view]
 * @returns {URLSearchParams}
 */
export function toSearchParams(view = {}) {
	const params = new URLSearchParams();

	if (view.q) {
		params.set("q", view.q);
	}

	if (view.assignee) {
		params.set("assignee", view.assignee);
	}

	if (view.priority) {
		params.set("priority", view.priority);
	}

	if (view.due) {
		params.set("due", view.due);
	}

	if (view.label) {
		params.set("label", view.label);
	}

	if (view.sort && view.sort !== "MANUAL") {
		params.set("sort", view.sort);
	}

	return params;
}

/**
 * The URL for a view.
 *
 * @param {string} pathname
 * @param {Object} [view]
 * @returns {string}
 */
export function boardHref(pathname, view = {}) {
	const query = toSearchParams(view).toString();

	return query ? `${pathname}?${query}` : pathname;
}

/**
 * Turns a view into the filter object `matchesFilters` understands.
 *
 * The one thing that cannot be settled from the URL alone is "me": the URL
 * carries the word, and the page knows who is looking. An assignee that is
 * not "me" is a user id, used as it stands.
 *
 * @param {Object} view
 * @param {string | null} [currentUserId]
 * @returns {{ search: string, assigneeId: string | null, priority: string | null, dueBucket: string | null, labelId: string | null }}
 */
export function toTaskFilters(view, currentUserId = null) {
	let assigneeId = null;

	if (view.assignee === ME) {
		assigneeId = currentUserId;
	} else if (view.assignee) {
		assigneeId = view.assignee;
	}

	return {
		search: view.q ?? "",
		assigneeId,
		priority: view.priority ?? null,
		dueBucket: view.due ?? null,
		labelId: view.label ?? null,
	};
}
