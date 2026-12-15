import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	countFacet,
	countWithoutFacet,
	facetCounts,
	filterTasks,
	isFiltering,
	matchesFilters,
	sortModeLabel,
	sortTasks,
} from "./filters.js";

/**
 * The filtering rules decide what a board shows and what every filter
 * option promises to show, so the cases worth pinning down are the ones
 * that combine: two facets pointing at different tasks, a count that has to
 * ignore its own facet, and an order that has to survive being sorted and
 * put back.
 */

const ALICE = { id: "u-alice", name: "Alice" };
const BOB = { id: "u-bob", name: "Bob" };
const BUG = { id: "l-bug", name: "Bug", color: "#ef4444" };
const DESIGN = { id: "l-design", name: "Design", color: "#3b82f6" };

/**
 * A task view with the fields the filters read.
 *
 * @param {Object} [overrides]
 */
function task(overrides = {}) {
	return {
		id: "t",
		title: "A task",
		priority: "MEDIUM",
		dueBucket: "NONE",
		dueDate: null,
		createdAt: "2026-12-01T00:00:00.000Z",
		assignee: null,
		labels: [],
		...overrides,
	};
}

const TASKS = [
	task({
		id: "login",
		title: "Fix the login bug",
		priority: "URGENT",
		dueBucket: "OVERDUE",
		dueDate: "2026-12-01T00:00:00.000Z",
		createdAt: "2026-12-01T00:00:00.000Z",
		assignee: ALICE,
		labels: [BUG],
	}),
	task({
		id: "copy",
		title: "Rewrite the onboarding copy",
		priority: "LOW",
		dueBucket: "TODAY",
		dueDate: "2026-12-15T00:00:00.000Z",
		createdAt: "2026-12-10T00:00:00.000Z",
		assignee: BOB,
		labels: [DESIGN],
	}),
	task({
		id: "charts",
		title: "Add the charts",
		priority: "HIGH",
		dueBucket: "LATER",
		dueDate: "2026-12-30T00:00:00.000Z",
		createdAt: "2026-12-05T00:00:00.000Z",
		assignee: ALICE,
		labels: [BUG, DESIGN],
	}),
	task({
		id: "migrate",
		title: "Migrate the database",
		priority: "MEDIUM",
		dueBucket: "NONE",
		dueDate: null,
		createdAt: "2026-11-20T00:00:00.000Z",
		assignee: null,
		labels: [],
	}),
];

/**
 * @param {Array<{ id: string }>} tasks
 * @returns {string[]}
 */
function ids(tasks) {
	return tasks.map((entry) => entry.id);
}

describe("matchesFilters", () => {
	it("matches everything when nothing is set", () => {
		assert.deepEqual(ids(filterTasks(TASKS)), ids(TASKS));
	});

	it("treats null, undefined and empty strings as 'any'", () => {
		const filters = {
			assigneeId: null,
			priority: "",
			dueBucket: undefined,
			labelId: null,
		};

		assert.equal(filterTasks(TASKS, filters).length, TASKS.length);
	});

	it("ANDS two facets together", () => {
		assert.deepEqual(
			ids(filterTasks(TASKS, { assigneeId: ALICE.id, priority: "URGENT" })),
			["login"],
		);
	});

	it("returns nothing when two facets point at different tasks", () => {
		assert.deepEqual(
			ids(filterTasks(TASKS, { assigneeId: BOB.id, labelId: BUG.id })),
			[],
		);
	});

	it("matches any of a task's labels", () => {
		assert.deepEqual(ids(filterTasks(TASKS, { labelId: DESIGN.id })), [
			"copy",
			"charts",
		]);
	});

	it("matches the search text inside a title, ignoring case and padding", () => {
		assert.deepEqual(ids(filterTasks(TASKS, { search: "LOGIN" })), ["login"]);
		assert.deepEqual(ids(filterTasks(TASKS, { search: "  charts " })), [
			"charts",
		]);
	});

	it("applies the search alongside the facets", () => {
		assert.deepEqual(
			ids(filterTasks(TASKS, { search: "the", assigneeId: ALICE.id })),
			["login", "charts"],
		);
	});

	it("matches nothing for a search that appears nowhere", () => {
		assert.deepEqual(ids(filterTasks(TASKS, { search: "kubernetes" })), []);
	});

	it("exposes the same answer one task at a time", () => {
		const filters = { priority: "HIGH" };

		assert.deepEqual(
			ids(TASKS.filter((entry) => matchesFilters(entry, filters))),
			["charts"],
		);
	});
});

describe("countFacet", () => {
	it("counts a value with the other filters still applied", () => {
		// Design labels are on "copy" and "charts"; only "charts" is urgent.
		assert.equal(
			countFacet(TASKS, { labelId: DESIGN.id }, "priority", "URGENT"),
			0,
		);
		assert.equal(
			countFacet(TASKS, { labelId: DESIGN.id }, "priority", "HIGH"),
			1,
		);
	});

	it("ignores the facet it is counting, so every option stays reachable", () => {
		// The board is currently filtered to URGENT, but the count beside
		// HIGH has to say what picking HIGH would show.
		const filters = { priority: "URGENT" };

		assert.equal(countFacet(TASKS, filters, "priority", "HIGH"), 1);
		assert.equal(countFacet(TASKS, filters, "priority", "URGENT"), 1);
	});

	it("counts an assignee with a search applied", () => {
		assert.equal(countFacet(TASKS, { search: "the" }, "assignee", ALICE.id), 2);
	});

	it("reports zero for a value no task holds", () => {
		assert.equal(countFacet(TASKS, {}, "assignee", "u-nobody"), 0);
	});

	it("reports zero for a facet it does not know", () => {
		assert.equal(countFacet(TASKS, {}, "colour", "red"), 0);
	});
});

describe("countWithoutFacet", () => {
	it("counts everything the board would show with the facet cleared", () => {
		assert.equal(
			countWithoutFacet(TASKS, { assigneeId: ALICE.id }, "assignee"),
			4,
		);
	});

	it("keeps the other filters", () => {
		const filters = { priority: "URGENT", search: "login" };

		assert.equal(countWithoutFacet(TASKS, filters, "priority"), 1);
		// Clearing the assignee still leaves the priority and the search.
		assert.equal(countWithoutFacet(TASKS, filters, "assignee"), 1);
	});
});

describe("facetCounts", () => {
	const values = {
		assignee: [ALICE.id, BOB.id],
		priority: ["LOW", "MEDIUM", "HIGH", "URGENT"],
		due: ["OVERDUE", "TODAY", "THIS_WEEK", "LATER", "NONE"],
		label: [BUG.id, DESIGN.id],
	};

	const counts = facetCounts(TASKS, {}, values);

	it("counts every assignee the board could be filtered by", () => {
		assert.deepEqual(counts.assignee, {
			[ALICE.id]: 2,
			[BOB.id]: 1,
		});
	});

	it("counts every priority", () => {
		assert.deepEqual(counts.priority, {
			LOW: 1,
			MEDIUM: 1,
			HIGH: 1,
			URGENT: 1,
		});
	});

	it("counts every due bucket, including the tasks with no date", () => {
		assert.deepEqual(counts.due, {
			OVERDUE: 1,
			TODAY: 1,
			THIS_WEEK: 0,
			LATER: 1,
			NONE: 1,
		});
	});

	it("counts every label", () => {
		assert.deepEqual(counts.label, {
			[BUG.id]: 2,
			[DESIGN.id]: 2,
		});
	});

	it("says what clearing each facet would show", () => {
		assert.deepEqual(counts.any, {
			assignee: 4,
			priority: 4,
			due: 4,
			label: 4,
		});
	});

	it("narrows the counts when a filter is applied", () => {
		const filtered = facetCounts(TASKS, { priority: "HIGH" }, values);

		// Only "charts" is HIGH: one owner, one label, one due bucket - and
		// clearing the priority would put all four tasks back.
		assert.deepEqual(filtered.assignee, {
			[ALICE.id]: 1,
			[BOB.id]: 0,
		});
		assert.deepEqual(filtered.any.priority, 4);
		assert.deepEqual(filtered.any.assignee, 1);
	});

	it("counts only the values it was given", () => {
		const narrow = facetCounts(TASKS, {}, { priority: ["URGENT"] });

		assert.deepEqual(narrow.priority, { URGENT: 1 });
		assert.deepEqual(narrow.assignee, {});
	});
});

describe("sortTasks", () => {
	it("returns the manual order by identity, so a caller can tell", () => {
		assert.equal(sortTasks(TASKS, "MANUAL"), TASKS);
		assert.equal(sortTasks(TASKS), TASKS);
	});

	it("falls back to the manual order for an unknown mode", () => {
		assert.equal(sortTasks(TASKS, "WHATEVER"), TASKS);
	});

	it("sorts by priority, most urgent first", () => {
		assert.deepEqual(ids(sortTasks(TASKS, "PRIORITY")), [
			"login",
			"charts",
			"migrate",
			"copy",
		]);
	});

	it("sorts by due date, earliest first and undated last", () => {
		assert.deepEqual(ids(sortTasks(TASKS, "DUE_DATE")), [
			"login",
			"copy",
			"charts",
			"migrate",
		]);
	});

	it("sorts by creation, newest first", () => {
		assert.deepEqual(ids(sortTasks(TASKS, "CREATED")), [
			"copy",
			"charts",
			"login",
			"migrate",
		]);
	});

	it("keeps ties in manual order", () => {
		const tied = [
			task({ id: "first", priority: "HIGH" }),
			task({ id: "second", priority: "HIGH" }),
		];

		assert.deepEqual(ids(sortTasks(tied, "PRIORITY")), ["first", "second"]);
	});

	it("never mutates the list it was given", () => {
		const original = ids(TASKS);

		sortTasks(TASKS, "PRIORITY");
		sortTasks(TASKS, "DUE_DATE");

		assert.deepEqual(ids(TASKS), original);
	});

	it("puts every undated task after every dated one", () => {
		const sorted = sortTasks(
			[
				task({ id: "undated" }),
				task({ id: "later", dueDate: "2027-01-01T00:00:00.000Z" }),
			],
			"DUE_DATE",
		);

		assert.deepEqual(ids(sorted), ["later", "undated"]);
	});

	it("accepts Dates as well as ISO strings", () => {
		const sorted = sortTasks(
			[
				task({ id: "b", dueDate: new Date("2026-12-20T00:00:00.000Z") }),
				task({ id: "a", dueDate: new Date("2026-12-10T00:00:00.000Z") }),
			],
			"DUE_DATE",
		);

		assert.deepEqual(ids(sorted), ["a", "b"]);
	});
});

describe("sortModeLabel", () => {
	it("names every mode", () => {
		for (const mode of ["MANUAL", "PRIORITY", "DUE_DATE", "CREATED"]) {
			assert.ok(sortModeLabel(mode).length > 0, mode);
		}
	});

	it("falls back to the manual label", () => {
		assert.equal(sortModeLabel("WHATEVER"), "Manual order");
	});
});

describe("isFiltering", () => {
	it("is false for an empty view", () => {
		assert.equal(isFiltering(), false);
		assert.equal(isFiltering({}), false);
		assert.equal(isFiltering({ q: "", sort: "MANUAL" }), false);
	});

	it("ignores the sort mode, which reorders rather than narrows", () => {
		assert.equal(isFiltering({ sort: "PRIORITY" }), false);
	});

	it("is true for any filter", () => {
		assert.equal(isFiltering({ q: "login" }), true);
		assert.equal(isFiltering({ assignee: "me" }), true);
		assert.equal(isFiltering({ priority: "HIGH" }), true);
		assert.equal(isFiltering({ due: "OVERDUE" }), true);
		assert.equal(isFiltering({ label: "l-bug" }), true);
	});
});
