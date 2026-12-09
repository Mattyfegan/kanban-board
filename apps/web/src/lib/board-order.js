/**
 * The board's ordering arithmetic, as pure functions.
 *
 * Drag and drop has to answer two questions before anything is written:
 * where did the card land, and did the order actually change? Both are
 * answered here, on plain arrays, so the answer can be unit tested without
 * a browser and reused by the optimistic update and by the commit that
 * follows it.
 *
 * Every function returns a new array when something changed and the same
 * array - by identity - when nothing did. A caller can therefore skip a
 * server round trip with `next === current` rather than comparing orders
 * by hand.
 *
 * A column is `{ id, tasks: [...] }`; only the ids are read here, so the
 * rest of the view can be carried along untouched.
 */

/**
 * The index of the column holding a task, or -1.
 *
 * @param {Array<{ id: string, tasks: Array<{ id: string }> }>} columns
 * @param {string} taskId
 * @returns {number}
 */
export function findColumnIndexByTask(columns, taskId) {
	return columns.findIndex((column) =>
		column.tasks.some((task) => task.id === taskId),
	);
}

/**
 * The index of a column, or -1.
 *
 * @param {Array<{ id: string }>} columns
 * @param {string} columnId
 * @returns {number}
 */
export function findColumnIndex(columns, columnId) {
	return columns.findIndex((column) => column.id === columnId);
}

/**
 * Where a task sits on the board.
 *
 * @param {Array<{ id: string, tasks: Array<{ id: string }> }>} columns
 * @param {string} taskId
 * @returns {{ columnId: string, index: number } | null}
 */
export function taskPosition(columns, taskId) {
	const columnIndex = findColumnIndexByTask(columns, taskId);

	if (columnIndex === -1) {
		return null;
	}

	return {
		columnId: columns[columnIndex].id,
		index: columns[columnIndex].tasks.findIndex((task) => task.id === taskId),
	};
}

/**
 * Whether two task lists hold the same cards in the same order.
 *
 * @param {Array<{ id: string }>} a
 * @param {Array<{ id: string }>} b
 * @returns {boolean}
 */
function sameOrder(a, b) {
	return (
		a.length === b.length && a.every((task, index) => task.id === b[index].id)
	);
}

/**
 * Moves a task to a position, returning the new board.
 *
 * `toIndex` is where the card lands, counted in the column it lands in.
 * It is the same number dnd-kit's sorting strategy draws, because the
 * caller takes it from the card the drop was over: the dragged card ends
 * up on that index, and the card it crossed shifts along with the rest.
 *
 * The card is lifted out before it is inserted, so it is never counted
 * against itself - dropping a card where it already stands brings back
 * the same board. An index past the end clamps to the end, so a drop on
 * the space under the last card appends.
 *
 * @param {Array<{ id: string, tasks: Array<{ id: string }> }>} columns
 * @param {string} taskId - The card being dragged
 * @param {string} toColumnId - The column it lands in
 * @param {number} toIndex - The index it lands at
 * @returns {Array<{ id: string, tasks: Array<{ id: string }> }>} The new
 *   board, or the same array when the move would change nothing
 */
export function moveTaskTo(columns, taskId, toColumnId, toIndex) {
	const fromIndex = findColumnIndexByTask(columns, taskId);

	if (fromIndex === -1) {
		return columns;
	}

	const toIndexColumn = findColumnIndex(columns, toColumnId);

	if (toIndexColumn === -1) {
		return columns;
	}

	const from = columns[fromIndex];
	const to = columns[toIndexColumn];
	const task = from.tasks.find((entry) => entry.id === taskId);

	if (!task) {
		return columns;
	}

	const rest = to.tasks.filter((entry) => entry.id !== taskId);
	const insertAt = Math.max(0, Math.min(toIndex, rest.length));

	const nextTasks = [...rest];
	nextTasks.splice(insertAt, 0, task);

	if (fromIndex === toIndexColumn && sameOrder(from.tasks, nextTasks)) {
		return columns;
	}

	return columns.map((column, index) => {
		if (index === fromIndex && index === toIndexColumn) {
			return { ...column, tasks: nextTasks };
		}

		if (index === fromIndex) {
			return {
				...column,
				tasks: column.tasks.filter((entry) => entry.id !== taskId),
			};
		}

		if (index === toIndexColumn) {
			return { ...column, tasks: nextTasks };
		}

		return column;
	});
}

/**
 * Moves a column to another column's position, returning the new board.
 *
 * The dragged column is lifted out and dropped in at the target's index,
 * which is what makes the columns on either side shift rather than swap.
 *
 * @param {Array<{ id: string }>} columns
 * @param {string} activeColumnId - The column being dragged
 * @param {string} overColumnId - The column it is over
 * @returns {Array<{ id: string }>} The new order, or the same array when
 *   the move would change nothing
 */
export function moveColumnTo(columns, activeColumnId, overColumnId) {
	const fromIndex = findColumnIndex(columns, activeColumnId);
	const toIndex = findColumnIndex(columns, overColumnId);

	if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
		return columns;
	}

	const next = [...columns];
	const [moved] = next.splice(fromIndex, 1);
	next.splice(toIndex, 0, moved);

	return next;
}
