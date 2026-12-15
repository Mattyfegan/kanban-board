/**
 * Validation schemas shared by the server actions.
 *
 * Every server action, API route and form parses its input with one of these
 * before anything reaches the database. They live in @kanban/config so that
 * the client and the server agree on what a valid value looks like, and so
 * that a rule is defined in exactly one place.
 */

import { z } from "zod";
import { isColumnColor } from "./colors.js";
import { PRIORITIES, SORT_MODES } from "./constants.js";
import { ME } from "./filters.js";
import { DUE_BUCKETS } from "./tasks.js";

/** The name of the cookie holding the id of the signed-in (simulated) user. */
export const USER_COOKIE_NAME = "kb_user_id";

/** A cuid, or anything close enough to one for our purposes. */
export const idSchema = z.string().trim().min(1).max(64);

/**
 * A human-written name: a board name, a column name, a project name.
 */
export const nameSchema = z.string().trim().min(1).max(120);

/**
 * An optional description.
 */
export const descriptionSchema = z
	.string()
	.trim()
	.max(2000)
	.optional()
	.nullable()
	.transform((value) => (value ? value : null));

/**
 * A column colour: a hex value from the palette, or nothing.
 */
export const columnColorSchema = z
	.string()
	.refine(isColumnColor, { message: "Pick a colour from the palette." })
	.optional()
	.nullable()
	.transform((value) => (value ? value : null));

/**
 * A work-in-progress limit: a positive whole number, or nothing.
 */
export const wipLimitSchema = z
	.number()
	.int()
	.min(1)
	.max(999)
	.optional()
	.nullable()
	.transform((value) => value ?? null);

/** A membership role. */
export const roleSchema = z.enum(["VIEWER", "EDITOR", "OWNER"]);

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export const createProjectSchema = z.object({
	name: nameSchema,
	description: descriptionSchema,
});

export const updateProjectSchema = z.object({
	projectId: idSchema,
	name: nameSchema.optional(),
	description: descriptionSchema,
});

// ---------------------------------------------------------------------------
// Boards
// ---------------------------------------------------------------------------

export const createBoardSchema = z.object({
	projectId: idSchema,
	name: nameSchema,
	description: descriptionSchema,
});

export const updateBoardSchema = z.object({
	boardId: idSchema,
	name: nameSchema.optional(),
	description: descriptionSchema,
});

export const setBoardArchivedSchema = z.object({
	boardId: idSchema,
	isArchived: z.boolean(),
});

export const reorderBoardsSchema = z.object({
	projectId: idSchema,
	orderedBoardIds: z.array(idSchema).min(1),
});

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

export const createColumnSchema = z.object({
	boardId: idSchema,
	name: nameSchema,
	color: columnColorSchema,
	wipLimit: wipLimitSchema,
	isDone: z.boolean().optional().default(false),
});

export const updateColumnSchema = z.object({
	columnId: idSchema,
	name: nameSchema.optional(),
	color: columnColorSchema,
	wipLimit: wipLimitSchema,
	isDone: z.boolean().optional(),
});

export const moveColumnSchema = z.object({
	columnId: idSchema,
	direction: z.enum(["left", "right"]),
});

/**
 * Deleting a column.
 *
 * The reassignment target is mandatory. The database refuses to delete a
 * column that still holds tasks, and the app must never drop a task on the
 * floor - so the caller has to say where the tasks go.
 */
export const deleteColumnSchema = z.object({
	columnId: idSchema,
	reassignToColumnId: idSchema,
});

/**
 * Reordering the columns of a board.
 *
 * The whole order is sent rather than a direction, because a drag can land
 * any number of places away. The server checks that the ids name exactly
 * the columns the board holds before anything is written, so a list with a
 * foreign column in it is refused rather than half-applied.
 */
export const reorderColumnsSchema = z.object({
	boardId: idSchema,
	orderedColumnIds: z.array(idSchema).min(1),
});

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

/** A task title. */
export const taskTitleSchema = z.string().trim().min(1).max(200);

/**
 * An id that may be absent or null, normalised to null.
 *
 * Used for the optional relations on a task - the assignee, above all -
 * where "nobody" has to be expressible as a value the database accepts.
 */
export const optionalIdSchema = z
	.union([idSchema, z.null()])
	.optional()
	.transform((value) => value ?? null);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A due date, accepted as "YYYY-MM-DD", a Date, or null.
 *
 * The value is anchored to midnight UTC, which is where the seed puts due
 * dates, so a date chosen in the UI lands on the same day the board shows.
 * A date that does not exist - the 31st of February - is rejected rather
 * than silently rolled forward into March.
 */
export const dueDateValueSchema = z
	.union([z.string().trim(), z.date(), z.null()])
	.transform((value, ctx) => {
		if (value === null || value === "") {
			return null;
		}

		if (value instanceof Date) {
			if (Number.isNaN(value.getTime())) {
				ctx.addIssue({ code: "custom", message: "That date is not valid." });
				return z.NEVER;
			}

			return value;
		}

		if (!ISO_DATE.test(value)) {
			ctx.addIssue({
				code: "custom",
				message: "Use a date in YYYY-MM-DD format.",
			});
			return z.NEVER;
		}

		const parsed = new Date(`${value}T00:00:00.000Z`);

		if (
			Number.isNaN(parsed.getTime()) ||
			parsed.toISOString().slice(0, 10) !== value
		) {
			ctx.addIssue({ code: "custom", message: "That date does not exist." });
			return z.NEVER;
		}

		return parsed;
	});

/** A task priority. */
export const prioritySchema = z.enum(PRIORITIES);

/**
 * A task description. Empty and absent both mean "no description".
 */
export const taskDescriptionSchema = z
	.string()
	.trim()
	.max(5000)
	.optional()
	.nullable()
	.transform((value) => (value ? value : null));

/**
 * Creating a task.
 *
 * The client names the column; the server decides where in the column the
 * task lands and who reported it.
 */
export const createTaskSchema = z.object({
	boardId: idSchema,
	columnId: idSchema,
	title: taskTitleSchema,
	description: taskDescriptionSchema,
	priority: prioritySchema.optional().default("MEDIUM"),
	dueDate: dueDateValueSchema.optional().transform((value) => value ?? null),
	assigneeId: optionalIdSchema,
});

/**
 * Updating a task.
 *
 * A field that is absent is left alone; a field that is present is written,
 * including an explicit null for the description, the due date and the
 * assignee. That distinction is what lets the drawer clear a field.
 */
export const updateTaskSchema = z.object({
	taskId: idSchema,
	title: taskTitleSchema.optional(),
	description: z.string().trim().max(5000).nullish(),
	priority: prioritySchema.optional(),
	dueDate: dueDateValueSchema.optional(),
	assigneeId: z.union([idSchema, z.null()]).optional(),
});

/** Marking a task, or a subtask, as done or not done. */
export const setTaskCompletedSchema = z.object({
	taskId: idSchema,
	completed: z.boolean(),
});

/**
 * Moving a task to a position within a column.
 *
 * The client sends an index, never a position: the server reads the
 * neighbours the target column actually has and works out the fractional
 * position itself, so the ordering can never be tampered with.
 */
export const moveTaskSchema = z.object({
	taskId: idSchema,
	toColumnId: idSchema,
	toIndex: z.number().int().min(0).max(9999),
});

/** Adding a subtask to a task. */
export const createSubtaskSchema = z.object({
	parentId: idSchema,
	title: taskTitleSchema,
});

/** Archiving a task, or bringing one back. */
export const setTaskArchivedSchema = z.object({
	taskId: idSchema,
	isArchived: z.boolean(),
});

/** Attaching or detaching one label. */
export const setTaskLabelSchema = z.object({
	taskId: idSchema,
	labelId: idSchema,
	attached: z.boolean(),
});

/** Deleting a task or a subtask for good. */
export const deleteTaskSchema = z.object({
	taskId: idSchema,
});

// ---------------------------------------------------------------------------
// The board view
// ---------------------------------------------------------------------------

/**
 * The view a board URL describes.
 *
 * The filter bar writes the view into the query string, so a filtered board
 * is a link someone can send. Every field is optional and every field has a
 * meaning on its own: an absent one means "any", and `sort` falls back to
 * the stored manual order.
 *
 * The fields are validated one at a time by the caller, so a single bad
 * parameter is dropped rather than taking the whole view down with it.
 */
export const boardViewSchema = z.object({
	q: z.string().trim().max(200).default(""),
	assignee: z.union([z.literal(ME), idSchema]).optional(),
	priority: prioritySchema.optional(),
	due: z.enum(DUE_BUCKETS).optional(),
	label: idSchema.optional(),
	sort: z.enum(SORT_MODES).optional().default("MANUAL"),
});

// ---------------------------------------------------------------------------
// Membership
// ---------------------------------------------------------------------------

export const addMemberSchema = z.object({
	boardId: idSchema,
	userId: idSchema,
	role: roleSchema,
});

export const changeMemberRoleSchema = z.object({
	boardId: idSchema,
	userId: idSchema,
	role: roleSchema,
});

export const removeMemberSchema = z.object({
	boardId: idSchema,
	userId: idSchema,
});

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------

export const switchUserSchema = z.object({
	userId: idSchema,
});
