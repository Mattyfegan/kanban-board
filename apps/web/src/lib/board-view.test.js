import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	boardHref,
	parseBoardView,
	toSearchParams,
	toTaskFilters,
} from "./board-view.js";

/**
 * The board view is read from and written to the URL, so the cases worth
 * pinning down are the ones a hand-edited link can produce: a parameter
 * that is not a value the app knows, a repeated parameter, and a view that
 * has to survive a round trip with its defaults still absent.
 */

const USER_ID = "u-alice";

describe("parseBoardView", () => {
	it("gives an unfiltered, manual view for an empty query string", () => {
		assert.deepEqual(parseBoardView(), { q: "", sort: "MANUAL" });
		assert.deepEqual(parseBoardView({}), { q: "", sort: "MANUAL" });
	});

	it("reads every parameter", () => {
		assert.deepEqual(
			parseBoardView({
				q: " login ",
				assignee: "me",
				priority: "HIGH",
				due: "TODAY",
				label: "l-bug",
				sort: "PRIORITY",
			}),
			{
				q: "login",
				assignee: "me",
				priority: "HIGH",
				due: "TODAY",
				label: "l-bug",
				sort: "PRIORITY",
			},
		);
	});

	it("drops a value it does not know and keeps the rest", () => {
		assert.deepEqual(
			parseBoardView({
				priority: "WHENEVER",
				due: "NEXT_MONTH",
				sort: "SIDEWAYS",
			}),
			{ q: "", sort: "MANUAL" },
		);

		assert.deepEqual(parseBoardView({ priority: "WHENEVER", assignee: "me" }), {
			q: "",
			sort: "MANUAL",
			assignee: "me",
		});
	});

	it("takes the first of a repeated parameter", () => {
		assert.equal(
			parseBoardView({ priority: ["HIGH", "LOW"] }).priority,
			"HIGH",
		);
	});

	it("ignores an over-long search rather than failing the page", () => {
		assert.equal(parseBoardView({ q: "x".repeat(201) }).q, "");
	});

	it("accepts a user id as an assignee", () => {
		assert.equal(parseBoardView({ assignee: USER_ID }).assignee, USER_ID);
	});
});

describe("toSearchParams", () => {
	it("leaves the defaults out", () => {
		assert.equal(toSearchParams().toString(), "");
		assert.equal(toSearchParams({ q: "", sort: "MANUAL" }).toString(), "");
	});

	it("writes only what is set", () => {
		const params = toSearchParams({ q: "bug", priority: "HIGH" });

		assert.equal(params.get("q"), "bug");
		assert.equal(params.get("priority"), "HIGH");
		assert.equal(params.has("assignee"), false);
		assert.equal(params.has("sort"), false);
	});
});

describe("boardHref", () => {
	it("is the bare path for a default view", () => {
		assert.equal(boardHref("/boards/b1"), "/boards/b1");
		assert.equal(boardHref("/boards/b1", { sort: "MANUAL" }), "/boards/b1");
	});

	it("carries the view in the query string", () => {
		assert.equal(
			boardHref("/boards/b1", { q: "login bug", sort: "DUE_DATE" }),
			"/boards/b1?q=login+bug&sort=DUE_DATE",
		);
	});
});

describe("round trip", () => {
	it("parses back to the view it was written from", () => {
		const view = {
			q: "login",
			assignee: "me",
			priority: "URGENT",
			due: "OVERDUE",
			label: "l-bug",
			sort: "PRIORITY",
		};

		const parsed = parseBoardView(
			Object.fromEntries(toSearchParams(view).entries()),
		);

		assert.deepEqual(parsed, view);
	});
});

describe("toTaskFilters", () => {
	it("resolves 'me' to the current user", () => {
		assert.equal(
			toTaskFilters({ q: "", sort: "MANUAL", assignee: "me" }, USER_ID)
				.assigneeId,
			USER_ID,
		);
	});

	it("uses a user id as it stands", () => {
		assert.equal(
			toTaskFilters({ q: "", sort: "MANUAL", assignee: "u-bob" }, USER_ID)
				.assigneeId,
			"u-bob",
		);
	});

	it("filters nothing when 'me' has no user behind it", () => {
		assert.equal(
			toTaskFilters({ q: "", sort: "MANUAL", assignee: "me" }, null).assigneeId,
			null,
		);
	});

	it("maps the view fields onto the filter fields", () => {
		assert.deepEqual(toTaskFilters({ q: " login ", priority: "HIGH" }), {
			search: " login ",
			assigneeId: null,
			priority: "HIGH",
			dueBucket: null,
			labelId: null,
		});
	});
});
