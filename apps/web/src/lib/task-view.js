import {
	dueBucket,
	dueBucketLabel,
	formatDueDate,
	subtaskProgress,
	toDateInputValue,
} from "@kanban/config";

/**
 * Turns a task row from the query layer into the plain object the client
 * components render.
 *
 * Two things happen here that matter:
 *
 * 1. Dates become ISO strings. A `Date` survives the server-to-client
 *    boundary, but an ISO string is unambiguous, and the date input needs
 *    one anyway.
 * 2. The due-date bucket is resolved on the server, against a single `now`.
 *    A bucket computed in the browser would be a second clock, and a card
 *    rendered on the server could disagree with the same card hydrated a
 *    moment later.
 *
 * @param {Object} task - A task row with the TASK_INCLUDE relations
 * @param {Date} [now] - The moment the buckets are resolved against
 */
export function toTaskView(task, now = new Date()) {
	const bucket = dueBucket(task.dueDate, now);
	const progress = subtaskProgress(task.subtasks ?? []);

	return {
		id: task.id,
		boardId: task.boardId,
		columnId: task.columnId,
		parentId: task.parentId ?? null,
		title: task.title,
		description: task.description ?? null,
		priority: task.priority,
		dueDate: task.dueDate ? new Date(task.dueDate).toISOString() : null,
		dueDateInput: toDateInputValue(task.dueDate),
		dueBucket: bucket,
		dueLabel: formatDueDate(task.dueDate),
		dueBucketLabel: dueBucketLabel(bucket),
		completedAt: task.completedAt
			? new Date(task.completedAt).toISOString()
			: null,
		isArchived: Boolean(task.isArchived),
		position: task.position,
		createdAt: new Date(task.createdAt).toISOString(),
		updatedAt: new Date(task.updatedAt).toISOString(),
		assignee: task.assignee
			? {
					id: task.assignee.id,
					name: task.assignee.name,
					email: task.assignee.email,
					avatarColor: task.assignee.avatarColor,
				}
			: null,
		reporter: task.reporter
			? {
					id: task.reporter.id,
					name: task.reporter.name,
					avatarColor: task.reporter.avatarColor,
				}
			: null,
		labels: (task.labels ?? []).map((entry) => ({
			id: entry.label.id,
			name: entry.label.name,
			color: entry.label.color,
		})),
		subtasks: (task.subtasks ?? []).map((subtask) => ({
			id: subtask.id,
			title: subtask.title,
			completedAt: subtask.completedAt
				? new Date(subtask.completedAt).toISOString()
				: null,
		})),
		subtaskDone: progress.done,
		subtaskTotal: progress.total,
		subtaskLabel: progress.label,
	};
}

/**
 * The labels of a board, as the drawer needs them.
 *
 * @param {Array<{ id: string, name: string, color: string }>} labels
 */
export function toLabelViews(labels = []) {
	return labels.map((label) => ({
		id: label.id,
		name: label.name,
		color: label.color,
	}));
}

/**
 * The people who can be assigned a task on a board.
 *
 * @param {Array<{ user: { id: string, name: string, email: string, avatarColor: string } }>} members
 */
export function toAssigneeViews(members = []) {
	return members.map((entry) => ({
		id: entry.user.id,
		name: entry.user.name,
		email: entry.user.email,
		avatarColor: entry.user.avatarColor,
	}));
}
