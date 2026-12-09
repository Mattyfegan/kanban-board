"use server";

import {
	createSubtaskSchema,
	createTaskSchema,
	deleteTaskSchema,
	ERROR_CODES,
	fail,
	moveTaskSchema,
	ok,
	setTaskArchivedSchema,
	setTaskCompletedSchema,
	setTaskLabelSchema,
	updateTaskSchema,
} from "@kanban/config";
import { column, label, member, positionAfter, task } from "@kanban/db";
import { revalidatePath } from "next/cache";
import { runAction } from "@/lib/action";
import { assertCan } from "@/lib/permissions";

/**
 * Task actions.
 *
 * Every action follows the same order: parse the input, find the record it
 * names, assert the capability, then write. The permission check always
 * comes before the write, so an unauthorised change never reaches the
 * database.
 *
 * The write and its Activity row go to the database in one transaction. The
 * history can therefore never drift from the state - a task cannot exist
 * without the record of how it came to exist.
 *
 * The client never sends a position. It sends an index - where a card
 * landed, or that a new task goes at the end of its column - and the server
 * turns that into a fractional position from the neighbours the column
 * actually holds.
 */

/**
 * Whether a user can be assigned work on a board.
 *
 * Anyone who can reach the board can be assigned a task on it. Assigning
 * somebody who cannot see the board would leave them with work they have no
 * way to look at.
 *
 * @param {string} boardId
 * @param {string | null} assigneeId
 * @returns {Promise<boolean>}
 */
async function isAssignable(boardId, assigneeId) {
	if (!assigneeId) {
		return true;
	}

	const members = await member.listEffectiveMembers(boardId);

	return members.some((entry) => entry.user.id === assigneeId);
}

/**
 * Creates a task at the end of a column.
 */
export async function createTask(input) {
	return runAction(async () => {
		const parsed = createTaskSchema.safeParse(input);

		if (!parsed.success) {
			return fail(
				ERROR_CODES.INVALID_INPUT,
				"Give the task a title of at least one character.",
			);
		}

		const target = await column.findById(parsed.data.columnId);

		if (!target || target.boardId !== parsed.data.boardId) {
			return fail(
				ERROR_CODES.NOT_FOUND,
				"That column is not on this board any more.",
			);
		}

		const access = await assertCan(parsed.data.boardId, "task:create");

		if (!access.ok) {
			return access;
		}

		if (!(await isAssignable(parsed.data.boardId, parsed.data.assigneeId))) {
			return fail(
				ERROR_CODES.INVALID_INPUT,
				"Choose somebody who can reach this board.",
			);
		}

		const position = positionAfter(
			await task.lastPositionInColumn(parsed.data.columnId),
		);

		const created = await task.createWithActivity(
			{
				boardId: parsed.data.boardId,
				columnId: parsed.data.columnId,
				title: parsed.data.title,
				description: parsed.data.description,
				priority: parsed.data.priority,
				dueDate: parsed.data.dueDate,
				assigneeId: parsed.data.assigneeId,
				reporterId: access.userId,
				position,
			},
			{
				action: "TASK_CREATED",
				actorId: access.userId,
				metadata: {
					title: parsed.data.title,
					columnId: parsed.data.columnId,
				},
			},
		);

		revalidatePath(`/boards/${parsed.data.boardId}`);

		return ok({ id: created.id, columnId: created.columnId });
	}, "createTask");
}

/**
 * Moves a task to a position within a column.
 *
 * The drop index comes from the client; the position does not. The column
 * is checked to be on the same board, `task:move` is asserted before the
 * write, and the query layer turns the index into a fractional position
 * from the neighbours the target column actually has.
 *
 * The Activity row lands in the same transaction as the move, so the
 * history can never record a move that did not happen.
 */
export async function moveTask(input) {
	return runAction(async () => {
		const parsed = moveTaskSchema.safeParse(input);

		if (!parsed.success) {
			return fail(ERROR_CODES.INVALID_INPUT, "That move was not valid.");
		}

		const existing = await task.findById(parsed.data.taskId);

		if (!existing) {
			return fail(ERROR_CODES.NOT_FOUND, "That task no longer exists.");
		}

		if (existing.isArchived) {
			return fail(
				ERROR_CODES.INVALID_STATE,
				"That task is archived and cannot be moved.",
			);
		}

		const target = await column.findById(parsed.data.toColumnId);

		if (!target || target.boardId !== existing.boardId) {
			return fail(
				ERROR_CODES.NOT_FOUND,
				"That column is not on this board any more.",
			);
		}

		const access = await assertCan(existing.boardId, "task:move");

		if (!access.ok) {
			return access;
		}

		const moved = await task.moveToIndex(
			existing.id,
			target.id,
			parsed.data.toIndex,
			{
				action: "TASK_MOVED",
				actorId: access.userId,
				entityType: "task",
				metadata: {
					title: existing.title,
					fromColumnId: existing.columnId,
					toColumnId: target.id,
					toIndex: parsed.data.toIndex,
				},
			},
		);

		revalidatePath(`/boards/${existing.boardId}`);

		return ok({ id: moved.id, columnId: moved.columnId });
	}, "moveTask");
}

/**
 * Updates the fields of a task.
 *
 * A field that is absent is left alone; a field that is present is written,
 * so the drawer can clear a description, a due date or an assignee by
 * sending null. Each facet that changed gets its own history row, all
 * written in the same transaction as the change itself.
 */
export async function updateTask(input) {
	return runAction(async () => {
		const parsed = updateTaskSchema.safeParse(input);

		if (!parsed.success) {
			return fail(ERROR_CODES.INVALID_INPUT, "That change was not valid.");
		}

		const existing = await task.findById(parsed.data.taskId);

		if (!existing) {
			return fail(ERROR_CODES.NOT_FOUND, "That task no longer exists.");
		}

		const access = await assertCan(existing.boardId, "task:update");

		if (!access.ok) {
			return access;
		}

		const data = {};
		const activities = [];
		const actorId = access.userId;

		if (
			parsed.data.title !== undefined &&
			parsed.data.title !== existing.title
		) {
			data.title = parsed.data.title;
			activities.push({
				action: "TASK_UPDATED",
				actorId,
				metadata: {
					field: "title",
					from: existing.title,
					to: parsed.data.title,
				},
			});
		}

		if (parsed.data.description !== undefined) {
			const nextDescription = parsed.data.description || null;

			if (nextDescription !== (existing.description ?? null)) {
				data.description = nextDescription;
				activities.push({
					action: "TASK_UPDATED",
					actorId,
					metadata: { field: "description", to: nextDescription },
				});
			}
		}

		if (
			parsed.data.priority !== undefined &&
			parsed.data.priority !== existing.priority
		) {
			data.priority = parsed.data.priority;
			activities.push({
				action: "TASK_PRIORITY_CHANGED",
				actorId,
				metadata: { from: existing.priority, to: parsed.data.priority },
			});
		}

		if (parsed.data.dueDate !== undefined) {
			const previous = existing.dueDate ? existing.dueDate.getTime() : null;
			const next = parsed.data.dueDate ? parsed.data.dueDate.getTime() : null;

			if (previous !== next) {
				data.dueDate = parsed.data.dueDate;
				activities.push({
					action: "TASK_DUE_CHANGED",
					actorId,
					metadata: {
						from: existing.dueDate ? existing.dueDate.toISOString() : null,
						to: parsed.data.dueDate ? parsed.data.dueDate.toISOString() : null,
					},
				});
			}
		}

		if (
			parsed.data.assigneeId !== undefined &&
			parsed.data.assigneeId !== existing.assigneeId
		) {
			const assignAccess = await assertCan(existing.boardId, "task:assign");

			if (!assignAccess.ok) {
				return assignAccess;
			}

			if (!(await isAssignable(existing.boardId, parsed.data.assigneeId))) {
				return fail(
					ERROR_CODES.INVALID_INPUT,
					"Choose somebody who can reach this board.",
				);
			}

			data.assigneeId = parsed.data.assigneeId;
			activities.push({
				action: parsed.data.assigneeId ? "TASK_ASSIGNED" : "TASK_UNASSIGNED",
				actorId,
				metadata: {
					fromAssigneeId: existing.assigneeId,
					toAssigneeId: parsed.data.assigneeId,
				},
			});
		}

		if (Object.keys(data).length === 0) {
			return ok({ id: existing.id, changed: false });
		}

		await task.updateWithActivity(existing.id, data, activities);

		revalidatePath(`/boards/${existing.boardId}`);

		return ok({ id: existing.id, changed: true });
	}, "updateTask");
}

/**
 * Marks a task, or a subtask, as done or not done.
 */
export async function setTaskCompleted(input) {
	return runAction(async () => {
		const parsed = setTaskCompletedSchema.safeParse(input);

		if (!parsed.success) {
			return fail(ERROR_CODES.INVALID_INPUT, "That request was not valid.");
		}

		const existing = await task.findById(parsed.data.taskId);

		if (!existing) {
			return fail(ERROR_CODES.NOT_FOUND, "That task no longer exists.");
		}

		const access = await assertCan(existing.boardId, "task:update");

		if (!access.ok) {
			return access;
		}

		const alreadyCompleted = Boolean(existing.completedAt);

		if (alreadyCompleted === parsed.data.completed) {
			return ok({ id: existing.id, changed: false });
		}

		const isSubtask = Boolean(existing.parentId);

		await task.updateWithActivity(
			existing.id,
			{ completedAt: parsed.data.completed ? new Date() : null },
			{
				action: isSubtask
					? "SUBTASK_COMPLETED"
					: parsed.data.completed
						? "TASK_COMPLETED"
						: "TASK_REOPENED",
				actorId: access.userId,
				metadata: isSubtask ? { parentId: existing.parentId } : {},
			},
		);

		revalidatePath(`/boards/${existing.boardId}`);

		return ok({ id: existing.id, changed: true });
	}, "setTaskCompleted");
}

/**
 * Adds a subtask to a task.
 *
 * A subtask is an ordinary task with a parent, so it inherits the board and
 * the column of the task it belongs to. Subtasks cannot have subtasks of
 * their own: the board has one level of nesting, which is what the progress
 * count on a card means.
 */
export async function createSubtask(input) {
	return runAction(async () => {
		const parsed = createSubtaskSchema.safeParse(input);

		if (!parsed.success) {
			return fail(
				ERROR_CODES.INVALID_INPUT,
				"Give the subtask a title of at least one character.",
			);
		}

		const parent = await task.findById(parsed.data.parentId);

		if (!parent) {
			return fail(ERROR_CODES.NOT_FOUND, "That task no longer exists.");
		}

		if (parent.parentId) {
			return fail(
				ERROR_CODES.INVALID_STATE,
				"A subtask cannot have subtasks of its own.",
			);
		}

		const access = await assertCan(parent.boardId, "task:create");

		if (!access.ok) {
			return access;
		}

		const position = positionAfter(await task.lastSubtaskPosition(parent.id));

		const created = await task.createWithActivity(
			{
				boardId: parent.boardId,
				columnId: parent.columnId,
				parentId: parent.id,
				title: parsed.data.title,
				reporterId: access.userId,
				position,
			},
			{
				action: "SUBTASK_ADDED",
				actorId: access.userId,
				metadata: { parentId: parent.id, title: parsed.data.title },
			},
		);

		revalidatePath(`/boards/${parent.boardId}`);

		return ok({ id: created.id, parentId: parent.id });
	}, "createSubtask");
}

/**
 * Deletes a subtask.
 *
 * Only a subtask can be removed this way. A top-level task is archived
 * first, so its history survives, and only an owner can destroy it.
 */
export async function deleteSubtask(input) {
	return runAction(async () => {
		const parsed = deleteTaskSchema.safeParse(input);

		if (!parsed.success) {
			return fail(ERROR_CODES.INVALID_INPUT, "That request was not valid.");
		}

		const existing = await task.findById(parsed.data.taskId);

		if (!existing) {
			return fail(ERROR_CODES.NOT_FOUND, "That subtask no longer exists.");
		}

		if (!existing.parentId) {
			return fail(
				ERROR_CODES.INVALID_STATE,
				"Archive a task instead of deleting it.",
			);
		}

		const access = await assertCan(existing.boardId, "task:delete");

		if (!access.ok) {
			return access;
		}

		await task.deleteWithActivity(existing.id, {
			action: "TASK_DELETED",
			actorId: access.userId,
			metadata: { parentId: existing.parentId, subtask: true },
		});

		revalidatePath(`/boards/${existing.boardId}`);

		return ok({ id: existing.id, parentId: existing.parentId });
	}, "deleteSubtask");
}

/**
 * Attaches a label to a task, or takes it off.
 */
export async function setTaskLabel(input) {
	return runAction(async () => {
		const parsed = setTaskLabelSchema.safeParse(input);

		if (!parsed.success) {
			return fail(ERROR_CODES.INVALID_INPUT, "That request was not valid.");
		}

		const existing = await task.findById(parsed.data.taskId);

		if (!existing) {
			return fail(ERROR_CODES.NOT_FOUND, "That task no longer exists.");
		}

		const access = await assertCan(existing.boardId, "label:manage");

		if (!access.ok) {
			return access;
		}

		const target = await label.findById(parsed.data.labelId);

		if (!target || target.boardId !== existing.boardId) {
			return fail(
				ERROR_CODES.INVALID_INPUT,
				"That label belongs to a different board.",
			);
		}

		const activity = {
			action: "TASK_UPDATED",
			actorId: access.userId,
			metadata: {
				field: "labels",
				labelId: target.id,
				attached: parsed.data.attached,
			},
		};

		if (parsed.data.attached) {
			await task.attachLabel(existing.id, target.id, activity);
		} else {
			await task.detachLabel(existing.id, target.id, activity);
		}

		revalidatePath(`/boards/${existing.boardId}`);

		return ok({ id: existing.id, labelId: target.id });
	}, "setTaskLabel");
}

/**
 * Archives a task, or brings one back.
 *
 * Archiving is the ordinary way to remove a task from a board: the card
 * disappears, the history stays, and an editor can undo it. Destroying a
 * task is a separate action that only an owner may take.
 */
export async function setTaskArchived(input) {
	return runAction(async () => {
		const parsed = setTaskArchivedSchema.safeParse(input);

		if (!parsed.success) {
			return fail(ERROR_CODES.INVALID_INPUT, "That request was not valid.");
		}

		const existing = await task.findById(parsed.data.taskId);

		if (!existing) {
			return fail(ERROR_CODES.NOT_FOUND, "That task no longer exists.");
		}

		const access = await assertCan(
			existing.boardId,
			parsed.data.isArchived ? "task:delete" : "task:restore",
		);

		if (!access.ok) {
			return access;
		}

		if (existing.isArchived === parsed.data.isArchived) {
			return ok({ id: existing.id, changed: false });
		}

		await task.setArchivedWithActivity(existing.id, parsed.data.isArchived, {
			action: parsed.data.isArchived ? "TASK_DELETED" : "TASK_RESTORED",
			actorId: access.userId,
			metadata: { title: existing.title },
		});

		revalidatePath(`/boards/${existing.boardId}`);

		return ok({ id: existing.id, changed: true });
	}, "setTaskArchived");
}

/**
 * Deletes a task for good.
 *
 * The history row is written in the same transaction as the delete, so the
 * board still records that the task existed and who removed it.
 */
export async function deleteTask(input) {
	return runAction(async () => {
		const parsed = deleteTaskSchema.safeParse(input);

		if (!parsed.success) {
			return fail(ERROR_CODES.INVALID_INPUT, "That request was not valid.");
		}

		const existing = await task.findById(parsed.data.taskId);

		if (!existing) {
			return fail(ERROR_CODES.NOT_FOUND, "That task no longer exists.");
		}

		const access = await assertCan(existing.boardId, "task:purge");

		if (!access.ok) {
			return access;
		}

		await task.deleteWithActivity(existing.id, {
			action: "TASK_DELETED",
			actorId: access.userId,
			metadata: { title: existing.title, purged: true },
		});

		revalidatePath(`/boards/${existing.boardId}`);

		return ok({ id: existing.id });
	}, "deleteTask");
}
