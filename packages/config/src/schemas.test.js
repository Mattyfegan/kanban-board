import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	createTaskSchema,
	dueDateValueSchema,
	setTaskLabelSchema,
	updateTaskSchema,
} from "./schemas.js";

/**
 * The task schemas are the boundary between the drawer and the database, so
 * the awkward cases - an impossible date, an empty description, a field that
 * is absent rather than empty - are the ones worth pinning down.
 */

describe("dueDateValueSchema", () => {
	it("anchors a date to midnight UTC", () => {
		const parsed = dueDateValueSchema.safeParse("2026-12-08");

		assert.equal(parsed.success, true);
		assert.equal(parsed.data.toISOString(), "2026-12-08T00:00:00.000Z");
	});

	it("treats an empty string and null as no date", () => {
		assert.equal(dueDateValueSchema.safeParse("").data, null);
		assert.equal(dueDateValueSchema.safeParse(null).data, null);
	});

	it("accepts a Date", () => {
		const date = new Date("2026-12-08T09:30:00.000Z");
		assert.equal(dueDateValueSchema.safeParse(date).data, date);
	});

	it("rejects a date that does not exist", () => {
		assert.equal(dueDateValueSchema.safeParse("2026-02-31").success, false);
	});

	it("rejects a value that is not a date", () => {
		assert.equal(dueDateValueSchema.safeParse("next tuesday").success, false);
		assert.equal(dueDateValueSchema.safeParse("08/12/2026").success, false);
	});
});

describe("createTaskSchema", () => {
	it("defaults the priority and the optional relations", () => {
		const parsed = createTaskSchema.safeParse({
			boardId: "board-1",
			columnId: "column-1",
			title: "  Write the copy  ",
		});

		assert.equal(parsed.success, true);
		assert.equal(parsed.data.title, "Write the copy");
		assert.equal(parsed.data.priority, "MEDIUM");
		assert.equal(parsed.data.description, null);
		assert.equal(parsed.data.dueDate, null);
		assert.equal(parsed.data.assigneeId, null);
	});

	it("refuses an empty title", () => {
		assert.equal(
			createTaskSchema.safeParse({
				boardId: "board-1",
				columnId: "column-1",
				title: "   ",
			}).success,
			false,
		);
	});

	it("refuses an unknown priority", () => {
		assert.equal(
			createTaskSchema.safeParse({
				boardId: "board-1",
				columnId: "column-1",
				title: "Write the copy",
				priority: "WHENEVER",
			}).success,
			false,
		);
	});
});

describe("updateTaskSchema", () => {
	it("leaves an absent field undefined so the action can skip it", () => {
		const parsed = updateTaskSchema.safeParse({ taskId: "task-1" });

		assert.equal(parsed.success, true);
		assert.equal(parsed.data.title, undefined);
		assert.equal(parsed.data.description, undefined);
		assert.equal(parsed.data.priority, undefined);
		assert.equal(parsed.data.dueDate, undefined);
		assert.equal(parsed.data.assigneeId, undefined);
	});

	it("keeps an explicit null, so a field can be cleared", () => {
		const parsed = updateTaskSchema.safeParse({
			taskId: "task-1",
			description: null,
			dueDate: null,
			assigneeId: null,
		});

		assert.equal(parsed.success, true);
		assert.equal(parsed.data.description, null);
		assert.equal(parsed.data.dueDate, null);
		assert.equal(parsed.data.assigneeId, null);
	});

	it("trims a description and keeps an empty one as an empty string", () => {
		const parsed = updateTaskSchema.safeParse({
			taskId: "task-1",
			description: "   ",
		});

		assert.equal(parsed.success, true);
		assert.equal(parsed.data.description, "");
	});
});

describe("setTaskLabelSchema", () => {
	it("needs both ids and a direction", () => {
		assert.equal(
			setTaskLabelSchema.safeParse({
				taskId: "task-1",
				labelId: "label-1",
				attached: true,
			}).success,
			true,
		);

		assert.equal(
			setTaskLabelSchema.safeParse({ taskId: "task-1", labelId: "label-1" })
				.success,
			false,
		);
	});
});
