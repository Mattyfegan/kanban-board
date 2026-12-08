import { can, ERROR_CODES, fail } from "@kanban/config";
import { getCurrentRole, getCurrentUserId } from "@/lib/session";

/**
 * The permission gate.
 *
 * The capability matrix in @kanban/config says what a role may do; the role
 * resolver in @kanban/db says which role the current user holds on a board.
 * This module is the wire between the two, and every mutation calls it
 * before it touches the database.
 *
 * It returns an envelope rather than throwing: being refused is an expected
 * outcome, not an exceptional one, so the action can hand the failure
 * straight back to the client.
 */

/** What each capability means, in the words shown to the user. */
const CAPABILITY_PHRASES = {
	"board:read": "see this board",
	"board:update": "change this board",
	"board:delete": "delete this board",
	"column:create": "add a column",
	"column:update": "change a column",
	"column:move": "reorder the columns",
	"column:delete": "delete a column",
	"task:create": "add a task",
	"task:update": "change a task",
	"task:move": "move a task",
	"task:delete": "archive a task",
	"task:restore": "restore a task",
	"task:assign": "assign a task",
	"task:purge": "delete a task for good",
	"label:manage": "change the labels",
	"member:manage": "manage the members",
	"activity:read": "read the history",
};

/**
 * Asserts that the current user may do something on a board.
 *
 * Call this before the write, never after: hiding a control in the UI is
 * convenience, and the check that matters is the one on the server.
 *
 * @param {string} boardId
 * @param {string} capability - One of CAPABILITIES in @kanban/config
 * @returns {Promise<
 *   { ok: true, userId: string, role: "OWNER" | "EDITOR" | "VIEWER" } |
 *   { ok: false, error: { code: string, message: string } }
 * >}
 */
export async function assertCan(boardId, capability) {
	const userId = await getCurrentUserId();

	if (!userId) {
		return fail(ERROR_CODES.FORBIDDEN, "There is no user to act as.");
	}

	const role = await getCurrentRole(boardId);

	if (!can(role, capability)) {
		const phrase = CAPABILITY_PHRASES[capability] ?? "make that change";

		return fail(
			ERROR_CODES.FORBIDDEN,
			role
				? `Your role on this board does not let you ${phrase}.`
				: `You do not have access to this board, so you cannot ${phrase}.`,
		);
	}

	return { ok: true, userId, role };
}
