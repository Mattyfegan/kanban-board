import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { prisma } from "./client.js";
import { column, task } from "./queries.js";

/**
 * Integration tests for the task helpers.
 *
 * These talk to a real PostgreSQL database, so they are skipped when one is
 * not reachable. Run `pnpm docker:up` and `pnpm db:migrate` first.
 */
const databaseAvailable = await (async () => {
	try {
		await prisma.$queryRaw`SELECT 1`;
		return true;
	} catch {
		return false;
	}
})();

const skip = databaseAvailable ? false : "database is not reachable";

/** Scratch boards created by these tests, removed afterwards. */
const scratchBoardIds = [];

/**
 * Creates a throwaway board with two columns, so the mutating tests never
 * touch the demo data.
 */
async function createScratchBoard() {
	const project = await prisma.project.findFirst({
		orderBy: { createdAt: "asc" },
	});

	assert.ok(
		project,
		"a project is required before the scratch board can exist",
	);

	const board = await prisma.board.create({
		data: {
			projectId: project.id,
			name: `scratch-tasks-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
			sortOrder: 999,
		},
	});

	scratchBoardIds.push(board.id);

	const first = await prisma.column.create({
		data: { boardId: board.id, name: "First", sortOrder: 0 },
	});

	const second = await prisma.column.create({
		data: { boardId: board.id, name: "Second", sortOrder: 1 },
	});

	return { board, first, second };
}

after(async () => {
	if (!databaseAvailable) {
		return;
	}

	await prisma.board.deleteMany({ where: { id: { in: scratchBoardIds } } });
	await prisma.$disconnect();
});

describe("task.createWithActivity", { skip }, () => {
	it("writes the task and its history row together", async () => {
		const { board, first } = await createScratchBoard();

		const created = await task.createWithActivity(
			{
				boardId: board.id,
				columnId: first.id,
				title: "Write the copy",
				position: 1024,
			},
			{
				action: "TASK_CREATED",
				actorId: null,
				metadata: { title: "Write the copy" },
			},
		);

		const activities = await prisma.activity.findMany({
			where: { boardId: board.id },
		});

		assert.equal(created.title, "Write the copy");
		assert.equal(activities.length, 1);
		assert.equal(activities[0].action, "TASK_CREATED");
		assert.equal(activities[0].entityId, created.id);
		assert.equal(activities[0].entityType, "task");
	});

	it("writes nothing to the history when no activity is given", async () => {
		const { board, first } = await createScratchBoard();

		await task.createWithActivity({
			boardId: board.id,
			columnId: first.id,
			title: "Quiet task",
			position: 1024,
		});

		const activities = await prisma.activity.count({
			where: { boardId: board.id },
		});

		assert.equal(activities, 0);
	});
});

describe("task.updateWithActivity", { skip }, () => {
	it("records one row per changed facet", async () => {
		const { board, first } = await createScratchBoard();

		const created = await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Before",
				position: 1024,
			},
		});

		await task.updateWithActivity(created.id, { title: "After" }, [
			{ action: "TASK_UPDATED", metadata: { from: "Before", to: "After" } },
			{ action: "TASK_PRIORITY_CHANGED", metadata: { to: "HIGH" } },
		]);

		const actions = await prisma.activity.findMany({
			where: { boardId: board.id },
			orderBy: { createdAt: "asc" },
			select: { action: true },
		});

		assert.deepEqual(
			actions.map((entry) => entry.action),
			["TASK_UPDATED", "TASK_PRIORITY_CHANGED"],
		);
	});

	it("leaves the task untouched when the write fails", async () => {
		const { board, first } = await createScratchBoard();

		const created = await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Before",
				position: 1024,
			},
		});

		await assert.rejects(() =>
			task.updateWithActivity(created.id, { priority: "NOT_A_PRIORITY" }, [
				{ action: "TASK_UPDATED" },
			]),
		);

		const activities = await prisma.activity.count({
			where: { boardId: board.id },
		});
		const unchanged = await prisma.task.findUnique({
			where: { id: created.id },
		});

		assert.equal(
			activities,
			0,
			"the history row must roll back with the write",
		);
		assert.equal(unchanged.title, "Before");
	});
});

describe("task.setArchivedWithActivity", { skip }, () => {
	it("hides an archived task from the board and brings it back", async () => {
		const { board, first } = await createScratchBoard();

		const created = await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Archive me",
				position: 1024,
			},
		});

		await task.setArchivedWithActivity(created.id, true, {
			action: "TASK_DELETED",
		});

		assert.equal((await task.findAllForBoard(board.id)).length, 0);
		assert.equal((await task.findArchivedForBoard(board.id)).length, 1);

		await task.setArchivedWithActivity(created.id, false, {
			action: "TASK_RESTORED",
		});

		assert.equal((await task.findAllForBoard(board.id)).length, 1);
		assert.equal((await task.findArchivedForBoard(board.id)).length, 0);
	});
});

describe("task.deleteWithActivity", { skip }, () => {
	it("keeps the history row for a task that no longer exists", async () => {
		const { board, first } = await createScratchBoard();

		const created = await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Delete me",
				position: 1024,
			},
		});

		await task.deleteWithActivity(created.id, { action: "TASK_DELETED" });

		const remaining = await prisma.task.count({ where: { id: created.id } });
		const activities = await prisma.activity.count({
			where: { boardId: board.id, entityId: created.id },
		});

		assert.equal(remaining, 0);
		assert.equal(activities, 1);
	});

	it("takes the subtasks with it", async () => {
		const { board, first } = await createScratchBoard();

		const parent = await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Parent",
				position: 1024,
			},
		});

		await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				parentId: parent.id,
				title: "Subtask",
				position: 1024,
			},
		});

		await task.deleteWithActivity(parent.id, { action: "TASK_DELETED" });

		assert.equal(await prisma.task.count({ where: { boardId: board.id } }), 0);
	});
});

describe("task labels", { skip }, () => {
	it("attaches and detaches a label without duplicating it", async () => {
		const { board, first } = await createScratchBoard();

		const label = await prisma.label.create({
			data: { boardId: board.id, name: "Copy", color: "#3b82f6" },
		});

		const created = await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Label me",
				position: 1024,
			},
		});

		await task.attachLabel(created.id, label.id, { action: "TASK_UPDATED" });
		const attachedTwice = await task.attachLabel(created.id, label.id, {
			action: "TASK_UPDATED",
		});

		assert.equal(attachedTwice.labels.length, 1);

		const detached = await task.detachLabel(created.id, label.id, {
			action: "TASK_UPDATED",
		});

		assert.equal(detached.labels.length, 0);
	});
});

describe("task positions", { skip }, () => {
	it("reports the last visible position in a column", async () => {
		const { board, first, second } = await createScratchBoard();

		assert.equal(await task.lastPositionInColumn(first.id), null);

		await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "One",
				position: 1024,
			},
		});

		await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Two",
				position: 2048,
			},
		});

		assert.equal(await task.lastPositionInColumn(first.id), 2048);
		assert.equal(await task.lastPositionInColumn(second.id), null);
	});

	it("ignores subtasks and archived tasks when finding the last position", async () => {
		const { board, first } = await createScratchBoard();

		const parent = await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Parent",
				position: 1024,
			},
		});

		await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				parentId: parent.id,
				title: "Subtask",
				position: 9999,
			},
		});

		await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Archived",
				position: 8888,
				isArchived: true,
			},
		});

		assert.equal(await task.lastPositionInColumn(first.id), 1024);
		assert.equal(await task.lastSubtaskPosition(parent.id), 9999);
	});

	it("still moves a task to an index after the archive and subtask rules", async () => {
		const { board, first } = await createScratchBoard();

		const created = [];
		for (const title of ["One", "Two", "Three"]) {
			created.push(
				await prisma.task.create({
					data: {
						boardId: board.id,
						columnId: first.id,
						title,
						position: (created.length + 1) * 1024,
					},
				}),
			);
		}

		await task.moveToIndex(created[2].id, first.id, 0);

		const ordered = await prisma.task.findMany({
			where: { columnId: first.id, parentId: null },
			orderBy: { position: "asc" },
			select: { title: true },
		});

		assert.deepEqual(
			ordered.map((entry) => entry.title),
			["Three", "One", "Two"],
		);
	});
});

describe("column deletion with tasks", { skip }, () => {
	it("keeps every task when a column is deleted", async () => {
		const { board, first, second } = await createScratchBoard();

		await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Doomed task",
				position: 1024,
			},
		});

		await column.delete(first.id, second.id);

		const remaining = await prisma.task.findMany({
			where: { boardId: board.id },
		});

		assert.equal(remaining.length, 1);
		assert.equal(remaining[0].columnId, second.id);
	});
});
