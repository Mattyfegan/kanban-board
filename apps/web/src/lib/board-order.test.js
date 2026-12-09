import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { moveColumnTo, moveTaskTo, taskPosition } from "./board-order.js";

/**
 * The ordering helpers decide where a drop lands and whether it changed
 * anything, so the cases worth pinning down are the awkward ones: a card
 * dropped on its own column, an index past the end, a card that is not on
 * the board at all.
 */

/**
 * Builds a board from column ids and the task ids they hold.
 *
 * @param {...[string, string[]]} entries
 */
function board(...entries) {
	return entries.map(([id, taskIds]) => ({
		id,
		tasks: taskIds.map((taskId) => ({ id: taskId })),
	}));
}

/**
 * @param {{ tasks: Array<{ id: string }> }} column
 * @returns {string[]}
 */
function order(column) {
	return column.tasks.map((task) => task.id);
}

describe("moveTaskTo", () => {
	it("moves a card down inside its column", () => {
		const start = board(["c1", ["a", "b", "c"]]);

		const next = moveTaskTo(start, "a", "c1", 2);

		assert.deepEqual(order(next[0]), ["b", "c", "a"]);
	});

	it("moves a card up inside its column", () => {
		const start = board(["c1", ["a", "b", "c"]]);

		const next = moveTaskTo(start, "c", "c1", 0);

		assert.deepEqual(order(next[0]), ["c", "a", "b"]);
	});

	it("takes the index of the card it was dropped on", () => {
		// The index dnd-kit's strategy draws: the dragged card lands on the
		// index of the card it crossed, and that card shifts along.
		const start = board(["c1", ["a", "b"]], ["c2", ["x", "y"]]);

		const next = moveTaskTo(start, "a", "c2", 1);

		assert.deepEqual(order(next[0]), ["b"]);
		assert.deepEqual(order(next[1]), ["x", "a", "y"]);
	});

	it("appends a card to another column when the index is past the end", () => {
		const start = board(["c1", ["a", "b"]], ["c2", ["x"]]);

		const next = moveTaskTo(start, "a", "c2", 99);

		assert.deepEqual(order(next[1]), ["x", "a"]);
	});

	it("lands at the top of an empty column", () => {
		const start = board(["c1", ["a"]], ["c2", []]);

		const next = moveTaskTo(start, "a", "c2", 0);

		assert.deepEqual(order(next[0]), []);
		assert.deepEqual(order(next[1]), ["a"]);
	});

	it("returns the same array when the card lands where it already was", () => {
		const start = board(["c1", ["a", "b"]]);

		assert.equal(moveTaskTo(start, "a", "c1", 0), start);
	});

	it("returns the same array when the card or the column is not on the board", () => {
		const start = board(["c1", ["a"]]);

		assert.equal(moveTaskTo(start, "zzz", "c1", 0), start);
		assert.equal(moveTaskTo(start, "a", "zzz", 0), start);
	});

	it("does not count the dragged card against itself", () => {
		// Dropping "a" back at index 0 of its own column counts only b and c.
		const start = board(["c1", ["a", "b", "c"]]);

		assert.equal(moveTaskTo(start, "a", "c1", 0), start);
	});

	it("leaves the columns it does not touch alone", () => {
		const start = board(["c1", ["a", "b"]], ["c2", ["x"]], ["c3", ["y"]]);

		const next = moveTaskTo(start, "a", "c3", 0);

		// Only the source and the target change. A column the card passed
		// over keeps its identity, so a render does not rebuild it.
		assert.equal(next[1], start[1]);
		assert.notEqual(next[0], start[0]);
		assert.notEqual(next[2], start[2]);
		assert.deepEqual(order(next[0]), ["b"]);
		assert.deepEqual(order(next[2]), ["a", "y"]);
	});
});

describe("moveColumnTo", () => {
	it("drops a column at the target's position", () => {
		const start = board(["c1", []], ["c2", []], ["c3", []]);

		const next = moveColumnTo(start, "c1", "c3");

		assert.deepEqual(
			next.map((column) => column.id),
			["c2", "c3", "c1"],
		);
	});

	it("returns the same array when nothing moves", () => {
		const start = board(["c1", []], ["c2", []]);

		assert.equal(moveColumnTo(start, "c1", "c1"), start);
		assert.equal(moveColumnTo(start, "c1", "missing"), start);
		assert.equal(moveColumnTo(start, "missing", "c1"), start);
	});
});

describe("taskPosition", () => {
	it("reports the column and index a card sits in", () => {
		const start = board(["c1", ["a", "b"]], ["c2", ["x"]]);

		assert.deepEqual(taskPosition(start, "b"), { columnId: "c1", index: 1 });
		assert.deepEqual(taskPosition(start, "x"), { columnId: "c2", index: 0 });
		assert.equal(taskPosition(start, "zzz"), null);
	});
});
