import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	dueBucket,
	dueBucketLabel,
	formatDueDate,
	priorityLabel,
	startOfUtcDay,
	subtaskProgress,
	toDateInputValue,
} from "./tasks.js";

const NOW = new Date("2026-12-08T13:45:00.000Z");

describe("startOfUtcDay", () => {
	it("drops the time of day", () => {
		assert.equal(startOfUtcDay(NOW).toISOString(), "2026-12-08T00:00:00.000Z");
	});

	it("accepts a string as well as a Date", () => {
		assert.equal(
			startOfUtcDay("2026-01-02T23:59:59.000Z").toISOString(),
			"2026-01-02T00:00:00.000Z",
		);
	});
});

describe("dueBucket", () => {
	it("reports no bucket without a due date", () => {
		assert.equal(dueBucket(null, NOW), "NONE");
		assert.equal(dueBucket(undefined, NOW), "NONE");
	});

	it("reports a date before today as overdue", () => {
		assert.equal(
			dueBucket(new Date("2026-12-07T00:00:00.000Z"), NOW),
			"OVERDUE",
		);
	});

	it("reports today as due today, whatever the time of day", () => {
		assert.equal(dueBucket(new Date("2026-12-08T00:00:00.000Z"), NOW), "TODAY");
		assert.equal(dueBucket(new Date("2026-12-08T23:00:00.000Z"), NOW), "TODAY");
	});

	it("reports the next seven days as due this week", () => {
		assert.equal(
			dueBucket(new Date("2026-12-09T00:00:00.000Z"), NOW),
			"THIS_WEEK",
		);
		assert.equal(
			dueBucket(new Date("2026-12-15T00:00:00.000Z"), NOW),
			"THIS_WEEK",
		);
	});

	it("reports anything further out as later", () => {
		assert.equal(dueBucket(new Date("2026-12-16T00:00:00.000Z"), NOW), "LATER");
	});

	it("keeps overdue and due today apart", () => {
		assert.notEqual(
			dueBucket(new Date("2026-12-07T00:00:00.000Z"), NOW),
			dueBucket(new Date("2026-12-08T00:00:00.000Z"), NOW),
		);
	});
});

describe("dueBucketLabel", () => {
	it("names every bucket", () => {
		for (const bucket of ["OVERDUE", "TODAY", "THIS_WEEK", "LATER", "NONE"]) {
			assert.ok(dueBucketLabel(bucket).length > 0, bucket);
		}
	});

	it("falls back to the no-date label for an unknown bucket", () => {
		assert.equal(dueBucketLabel("SOMEDAY"), "No due date");
	});
});

describe("formatDueDate", () => {
	it("formats a date without a time or a timezone shift", () => {
		assert.equal(formatDueDate(new Date("2026-12-08T00:00:00.000Z")), "8 Dec");
	});

	it("returns null without a date", () => {
		assert.equal(formatDueDate(null), null);
	});

	it("returns null for an unparseable date", () => {
		assert.equal(formatDueDate("not a date"), null);
	});
});

describe("toDateInputValue", () => {
	it("gives the value a date input expects", () => {
		assert.equal(
			toDateInputValue(new Date("2026-12-08T00:00:00.000Z")),
			"2026-12-08",
		);
	});

	it("gives an empty string without a date", () => {
		assert.equal(toDateInputValue(null), "");
		assert.equal(toDateInputValue("not a date"), "");
	});
});

describe("subtaskProgress", () => {
	it("counts completed subtasks", () => {
		const progress = subtaskProgress([
			{ completedAt: new Date() },
			{ completedAt: null },
			{ completedAt: new Date() },
		]);

		assert.deepEqual(progress, { done: 2, total: 3, label: "2/3" });
	});

	it("shows no fraction when there are no subtasks", () => {
		assert.deepEqual(subtaskProgress([]), { done: 0, total: 0, label: null });
		assert.deepEqual(subtaskProgress(), { done: 0, total: 0, label: null });
	});
});

describe("priorityLabel", () => {
	it("names every priority", () => {
		assert.equal(priorityLabel("LOW"), "Low");
		assert.equal(priorityLabel("MEDIUM"), "Medium");
		assert.equal(priorityLabel("HIGH"), "High");
		assert.equal(priorityLabel("URGENT"), "Urgent");
	});

	it("falls back to the raw value", () => {
		assert.equal(priorityLabel("WHATEVER"), "WHATEVER");
	});
});
