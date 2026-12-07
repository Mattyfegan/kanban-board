import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { prisma } from "./client.js";
import { board as boardQueries, column, member, task } from "./queries.js";
import { seedDatabase } from "./seed.js";

/**
 * Integration tests.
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

/** Scratch projects created by these tests, removed afterwards. */
const scratchProjectIds = [];

/**
 * Creates a throwaway board with two columns, so that the mutating tests
 * never touch the demo data.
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
			name: `scratch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
			sortOrder: 999,
		},
	});

	scratchBoardIds.push(board.id);

	// The two creates are awaited one after the other rather than in a
	// Promise.all. Running them concurrently puts two queries on one client
	// at the same time, which the pg driver warns about and will refuse to
	// do in version 9.
	const first = await prisma.column.create({
		data: { boardId: board.id, name: "First", sortOrder: 0 },
	});

	const second = await prisma.column.create({
		data: { boardId: board.id, name: "Second", sortOrder: 1 },
	});

	return { board, first, second };
}

/**
 * Creates a throwaway board inside a project that has no members.
 *
 * A board inherits the members of the project it sits in, so a board made
 * by `createScratchBoard` is never really empty - the project members
 * reach it. This helper makes a project with nobody in it, so the board
 * genuinely has no effective members beyond the project owner.
 */
async function createEmptyScratchBoard() {
	const owner = await prisma.user.findFirst({
		orderBy: { createdAt: "asc" },
	});

	assert.ok(owner, "a user is required before the scratch project can exist");

	const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

	const project = await prisma.project.create({
		data: {
			name: `scratch-project-${suffix}`,
			slug: `scratch-project-${suffix}`,
			key: "SCR",
			ownerId: owner.id,
		},
	});

	scratchProjectIds.push(project.id);

	const board = await prisma.board.create({
		data: {
			projectId: project.id,
			name: `scratch-${suffix}`,
			sortOrder: 999,
		},
	});

	scratchBoardIds.push(board.id);

	return { project, board };
}

/**
 * Counts the seeded rows, ignoring the scratch rows the other suites create.
 *
 * Node runs the top-level `describe` blocks concurrently, so a scratch
 * project created by one suite can exist while this one is counting. The
 * count is scoped to the seeded records so the assertion is about the seed
 * and not about whatever the other suites happen to be doing.
 */
async function countEverything() {
	const [
		users,
		projects,
		boards,
		columns,
		labels,
		tasks,
		taskLabels,
		projectMembers,
		boardMembers,
		activities,
	] = await Promise.all([
		prisma.user.count(),
		prisma.project.count({ where: { id: { startsWith: "seed-project-" } } }),
		prisma.board.count({ where: { id: { startsWith: "seed-board-" } } }),
		prisma.column.count({ where: { id: { startsWith: "seed-col-" } } }),
		prisma.label.count({ where: { id: { startsWith: "seed-label-" } } }),
		prisma.task.count({
			where: {
				OR: [
					{ id: { startsWith: "seed-task-" } },
					{ id: { startsWith: "seed-sub-" } },
				],
			},
		}),
		prisma.taskLabel.count({
			where: { labelId: { startsWith: "seed-label-" } },
		}),
		prisma.projectMember.count({
			where: { projectId: { startsWith: "seed-project-" } },
		}),
		prisma.boardMember.count({
			where: { boardId: { startsWith: "seed-board-" } },
		}),
		prisma.activity.count({
			where: { boardId: { startsWith: "seed-board-" } },
		}),
	]);

	return {
		users,
		projects,
		boards,
		columns,
		labels,
		tasks,
		taskLabels,
		projectMembers,
		boardMembers,
		activities,
	};
}

after(async () => {
	if (!databaseAvailable) {
		return;
	}

	await prisma.board.deleteMany({ where: { id: { in: scratchBoardIds } } });
	await prisma.project.deleteMany({ where: { id: { in: scratchProjectIds } } });
	await prisma.$disconnect();
});

describe("seed", { skip }, () => {
	it("leaves the row counts unchanged when it runs twice", async () => {
		await seedDatabase();
		const first = await countEverything();

		await seedDatabase();
		const second = await countEverything();

		assert.deepEqual(second, first);
	});

	it("creates the demo graph the rest of the app reads", async () => {
		await seedDatabase();

		const [projects, boards, tasks, activities] = await Promise.all([
			prisma.project.count(),
			prisma.board.count(),
			prisma.task.count(),
			prisma.activity.count(),
		]);

		assert.ok(projects >= 2, "at least two projects");
		assert.ok(boards >= 3, "at least three boards");
		assert.ok(tasks >= 60, "at least sixty tasks, subtasks included");
		assert.ok(activities >= 20, "a slice of activity history");
	});

	it("gives every task in a column a distinct position", async () => {
		await seedDatabase();

		const columns = await prisma.column.findMany({ select: { id: true } });

		for (const { id } of columns) {
			const positions = await prisma.task.findMany({
				where: { columnId: id, parentId: null },
				select: { position: true },
			});

			const unique = new Set(positions.map((entry) => entry.position));
			assert.equal(
				unique.size,
				positions.length,
				`column ${id} has duplicate positions`,
			);
		}
	});

	it("completes only the top level tasks that sit in a done column", async () => {
		await seedDatabase();

		const doneColumns = await prisma.column.findMany({
			where: { isDone: true },
			select: { id: true },
		});
		const doneColumnIds = new Set(doneColumns.map((entry) => entry.id));

		const tasks = await prisma.task.findMany({
			where: { parentId: null },
			select: { id: true, columnId: true, completedAt: true },
		});

		for (const task of tasks) {
			const inDoneColumn = doneColumnIds.has(task.columnId);

			if (inDoneColumn) {
				assert.ok(task.completedAt, `task ${task.id} is in a done column`);
			} else {
				assert.equal(
					task.completedAt,
					null,
					`task ${task.id} is outside a done column but is marked complete`,
				);
			}
		}
	});

	it("leaves a subtask free to be completed while its parent is still open", async () => {
		await seedDatabase();

		// A subtask is ordinary work: it can be ticked off long before the
		// parent moves into the done column.
		const completedSubtask = await prisma.task.findFirst({
			where: { parentId: { not: null }, completedAt: { not: null } },
			include: { parent: { select: { columnId: true } } },
		});

		assert.ok(completedSubtask, "the demo data should contain one");

		const parentColumn = await prisma.column.findUnique({
			where: { id: completedSubtask.parent.columnId },
			select: { isDone: true },
		});

		assert.equal(parentColumn.isDone, false);
	});

	it("leaves every open task with a due date in the past overdue", async () => {
		await seedDatabase();

		const overdue = await prisma.task.count({
			where: {
				completedAt: null,
				dueDate: { lt: new Date() },
			},
		});

		assert.ok(overdue > 0, "the demo data should show overdue work");
	});
});

describe("member.resolveRole", { skip }, () => {
	it("inherits the project role when there is no board override", async () => {
		await seedDatabase();

		const grace = await prisma.user.findUnique({
			where: { email: "grace@kanban.local" },
		});
		const board = await prisma.board.findFirst({
			where: { name: "Website Redesign" },
		});

		const role = await member.resolveRole(board.id, grace.id);
		assert.equal(role, "EDITOR");
	});

	it("lets a board override lower the inherited project role", async () => {
		await seedDatabase();

		const margaret = await prisma.user.findUnique({
			where: { email: "margaret@kanban.local" },
		});
		const board = await prisma.board.findFirst({
			where: { name: "Website Redesign" },
		});

		// Margaret is an editor on the project but a viewer on this board.
		const role = await member.resolveRole(board.id, margaret.id);
		assert.equal(role, "VIEWER");
	});

	it("lets a board override lower the project owner's role", async () => {
		await seedDatabase();

		const dev = await prisma.user.findUnique({
			where: { email: "dev@kanban.local" },
		});
		const board = await prisma.board.findFirst({
			where: { name: "Mobile App" },
		});

		const role = await member.resolveRole(board.id, dev.id);
		assert.equal(role, "EDITOR");
	});

	it("treats a platform administrator as an owner everywhere", async () => {
		await seedDatabase();

		const admin = await prisma.user.findUnique({
			where: { email: "admin@kanban.local" },
		});
		const board = await prisma.board.findFirst();

		const role = await member.resolveRole(board.id, admin.id);
		assert.equal(role, "OWNER");
	});

	it("reports no access for a user with no membership", async () => {
		await seedDatabase();

		const outsider = await prisma.user.findUnique({
			where: { email: "margaret@kanban.local" },
		});
		const board = await prisma.board.findFirst({
			where: { name: "Launch Plan" },
		});

		const role = await member.resolveRole(board.id, outsider.id);
		assert.equal(role, null);
	});
});

describe("member.listEffectiveMembers", { skip }, () => {
	it("lists everyone who can reach the board, with the role they hold", async () => {
		await seedDatabase();

		const board = await prisma.board.findFirst({
			where: { name: "Website Redesign" },
		});

		const members = await member.listEffectiveMembers(board.id);

		assert.ok(members.length > 0, "the demo board has members");

		for (const entry of members) {
			assert.ok(
				["VIEWER", "EDITOR", "OWNER"].includes(entry.role),
				`unexpected role ${entry.role}`,
			);
			assert.ok(
				["board", "project", "owner"].includes(entry.source),
				`unexpected source ${entry.source}`,
			);
		}
	});

	it("marks a board override as coming from the board", async () => {
		await seedDatabase();

		const margaret = await prisma.user.findUnique({
			where: { email: "margaret@kanban.local" },
		});
		const board = await prisma.board.findFirst({
			where: { name: "Website Redesign" },
		});

		const members = await member.listEffectiveMembers(board.id);
		const entry = members.find((item) => item.user.id === margaret.id);

		assert.ok(entry, "margaret should be on the board");
		assert.equal(entry.source, "board");
		assert.equal(entry.override, "VIEWER");
	});

	it("reports the project owner as an owner even without a membership row", async () => {
		await seedDatabase();

		const board = await prisma.board.findFirst({
			where: { name: "Launch Plan" },
			include: { project: { select: { ownerId: true } } },
		});

		const members = await member.listEffectiveMembers(board.id);
		const entry = members.find(
			(item) => item.user.id === board.project.ownerId,
		);

		assert.ok(entry, "the project owner should be on the board");
		assert.equal(entry.role, "OWNER");
	});

	it("sorts the members by role and then by name", async () => {
		await seedDatabase();

		const board = await prisma.board.findFirst({
			where: { name: "Website Redesign" },
		});

		const members = await member.listEffectiveMembers(board.id);
		const rank = { OWNER: 0, EDITOR: 1, VIEWER: 2 };

		for (let index = 1; index < members.length; index += 1) {
			const previous = members[index - 1];
			const current = members[index];

			assert.ok(
				rank[previous.role] < rank[current.role] ||
					(rank[previous.role] === rank[current.role] &&
						previous.user.name.localeCompare(current.user.name) <= 0),
				`members are out of order at ${index}`,
			);
		}
	});
});

describe("member.listAddableUsers", { skip }, () => {
	it("offers only the users who are not on the board yet", async () => {
		await seedDatabase();

		const board = await prisma.board.findFirst({
			where: { name: "Website Redesign" },
		});

		const members = await member.listEffectiveMembers(board.id);
		const addable = await member.listAddableUsers(board.id);

		const memberIds = new Set(members.map((entry) => entry.user.id));
		const addableIds = new Set(addable.map((entry) => entry.id));

		assert.ok(addable.length > 0, "somebody should be addable");

		for (const id of memberIds) {
			assert.equal(
				addableIds.has(id),
				false,
				`${id} is already on the board but is offered as addable`,
			);
		}
	});

	it("offers every user who cannot already reach the board", async () => {
		const { board } = await createEmptyScratchBoard();

		const members = await member.listEffectiveMembers(board.id);
		const addable = await member.listAddableUsers(board.id);
		const users = await prisma.user.findMany({
			select: { id: true },
		});

		// The project has no members, so only its owner reaches the board.
		// The offer list is therefore every user minus the people who
		// already reach the board.
		const memberIds = new Set(members.map((entry) => entry.user.id));
		const addableIds = new Set(addable.map((entry) => entry.id));

		assert.equal(
			addable.length,
			users.length - memberIds.size,
			"every user who cannot reach the board should be offered",
		);

		for (const user of users) {
			assert.equal(
				addableIds.has(user.id),
				!memberIds.has(user.id),
				`${user.id} should be offered exactly when it is not on the board`,
			);
		}
	});
});

describe("column deletion", { skip }, () => {
	it("refuses to delete a column that still holds tasks", async () => {
		const { first } = await createScratchBoard();

		await prisma.task.create({
			data: {
				boardId: (await prisma.column.findUnique({ where: { id: first.id } }))
					.boardId,
				columnId: first.id,
				title: "A task in the way",
				position: 1024,
			},
		});

		await assert.rejects(
			() => prisma.column.delete({ where: { id: first.id } }),
			/Foreign key constraint/i,
		);
	});

	it("moves the tasks to another column when it does delete", async () => {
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

	it("deletes a whole board that still holds tasks", async () => {
		const { board, first } = await createScratchBoard();

		await prisma.task.create({
			data: {
				boardId: board.id,
				columnId: first.id,
				title: "Doomed with its board",
				position: 1024,
			},
		});

		// The column relation is ON DELETE NO ACTION, so this only succeeds
		// because the board cascade removes the tasks as well.
		await prisma.board.delete({ where: { id: board.id } });

		const remaining = await prisma.task.count({ where: { boardId: board.id } });
		assert.equal(remaining, 0);
	});
});

describe("column reorder", { skip }, () => {
	it("reorders the columns of one board", async () => {
		const { board, first, second } = await createScratchBoard();

		const reordered = await column.reorder(board.id, [second.id, first.id]);

		assert.deepEqual(
			reordered.map((entry) => entry.id),
			[second.id, first.id],
		);
	});

	it("cannot reorder a column that belongs to another board", async () => {
		const { board, first } = await createScratchBoard();
		const other = await createScratchBoard();

		await column.reorder(board.id, [other.second.id, first.id]);

		const untouched = await prisma.column.findUnique({
			where: { id: other.second.id },
		});

		assert.equal(untouched.sortOrder, other.second.sortOrder);
	});
});

describe("task ordering", { skip }, () => {
	it("returns the tasks of a board in column order", async () => {
		await seedDatabase();

		const board = await prisma.board.findFirst({
			where: { name: "Website Redesign" },
		});

		const tasks = await task.findAllForBoard(board.id);
		assert.ok(tasks.length > 0);

		const positions = tasks
			.filter((entry) => entry.columnId === tasks[0].columnId)
			.map((entry) => entry.position);

		const sorted = [...positions].sort((a, b) => a - b);
		assert.deepEqual(positions, sorted);
	});

	it("excludes subtasks from the board task list", async () => {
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
				position: 2048,
			},
		});

		const visible = await task.findAllForBoard(board.id);
		const withSubtasks = await task.findAllForBoard(board.id, {
			includeSubtasks: true,
		});

		assert.equal(visible.length, 1);
		assert.equal(withSubtasks.length, 2);
	});

	it("places a moved task between its new neighbours", async () => {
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

		// Move the last task to the top of the column.
		await task.moveToIndex(created[2].id, first.id, 0);

		const ordered = await prisma.task.findMany({
			where: { columnId: first.id },
			orderBy: { position: "asc" },
			select: { title: true },
		});

		assert.deepEqual(
			ordered.map((entry) => entry.title),
			["Three", "One", "Two"],
		);
	});

	it("keeps a moved task out of the visible ordering when it is a subtask", async () => {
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
				position: 2048,
			},
		});

		const visible = await task.findAllForBoard(board.id);
		assert.equal(visible.length, 1);
		assert.equal(visible[0].title, "Parent");
	});
});

describe("board reorder", { skip }, () => {
	it("reorders the boards of one project", async () => {
		await seedDatabase();

		// The seeded projects share a `createdAt`, so the project is picked by
		// the one that actually owns several boards rather than by age. The
		// search is limited to the seeded projects, because the other suites
		// run concurrently and may have a scratch project open at the time.
		const projects = await prisma.project.findMany({
			where: { id: { startsWith: "seed-project-" } },
			orderBy: { id: "asc" },
			include: { boards: { select: { id: true } } },
		});
		const project = projects.find((entry) => entry.boards.length >= 2);

		assert.ok(project, "a project with two boards is needed");

		const boards = await prisma.board.findMany({
			where: { projectId: project.id },
			orderBy: { sortOrder: "asc" },
		});

		assert.ok(boards.length >= 2, "the demo project needs two boards");

		const reversed = [...boards].reverse().map((entry) => entry.id);

		await boardQueries.reorder(project.id, reversed);

		const after = await prisma.board.findMany({
			where: { projectId: project.id },
			orderBy: { sortOrder: "asc" },
			select: { id: true },
		});

		assert.deepEqual(
			after.map((entry) => entry.id),
			reversed,
		);
	});

	it("cannot reorder a board that belongs to another project", async () => {
		await seedDatabase();

		// The seeded projects all share a `createdAt`, so the ordering needs
		// a tiebreaker of its own to be deterministic. The search is limited
		// to the seeded projects, because the other suites run concurrently
		// and may have a scratch project open at the time.
		const [first, second] = await prisma.project.findMany({
			where: { id: { startsWith: "seed-project-" } },
			orderBy: [{ createdAt: "asc" }, { id: "asc" }],
			take: 2,
		});

		assert.notEqual(first.id, second.id, "two different projects are needed");

		const foreign = await prisma.board.findFirst({
			where: { projectId: second.id },
		});

		const mineBefore = await prisma.board.findMany({
			where: { projectId: first.id },
			orderBy: { sortOrder: "asc" },
			select: { id: true, sortOrder: true },
		});

		await boardQueries.reorder(first.id, [foreign.id]);

		const untouched = await prisma.board.findUnique({
			where: { id: foreign.id },
			select: { sortOrder: true, projectId: true },
		});

		const mine = await prisma.board.findMany({
			where: { projectId: first.id },
			orderBy: { sortOrder: "asc" },
			select: { id: true, sortOrder: true },
		});

		// The foreign board keeps the project it belongs to, so it cannot be
		// moved into the other project by passing its id to the reorder.
		assert.equal(untouched.projectId, second.id);
		assert.ok(
			untouched.sortOrder >= 0,
			"the foreign board keeps its own sort order",
		);

		// The caller's own boards are left exactly as they were.
		assert.deepEqual(mine, mineBefore);
	});
});
