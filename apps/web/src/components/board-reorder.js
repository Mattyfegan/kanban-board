"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { reorderBoards } from "@/app/actions/projects";

/**
 * The board reorder controls.
 *
 * The order of the boards in a project is the order they appear in the
 * sidebar and on the project page. It is stored as an integer `sortOrder`
 * on each board, and the action takes the whole ordered list and rewrites
 * the sort orders in one transaction.
 *
 * Moving a board swaps it with its neighbour, which is the same approach
 * the column reorder uses - a move touches two rows however many boards
 * there are.
 *
 * The controls are only shown to editors and owners. Hiding a control is
 * convenience; the server checks the capability on every call.
 *
 * @param {Object} props
 * @param {string} props.projectId
 * @param {string[]} props.orderedBoardIds - Every board in the project, in
 *   the order they are shown
 * @param {string} props.boardId - The board these controls belong to
 * @param {boolean} props.canReorder
 */
export function BoardReorder({
	projectId,
	orderedBoardIds,
	boardId,
	canReorder,
}) {
	const [isPending, startTransition] = useTransition();
	const [error, setError] = useState(null);
	const router = useRouter();

	if (!canReorder) {
		return null;
	}

	const index = orderedBoardIds.indexOf(boardId);

	if (index === -1) {
		return null;
	}

	const isFirst = index === 0;
	const isLast = index === orderedBoardIds.length - 1;

	/**
	 * Swaps the board with its neighbour and sends the new order.
	 *
	 * @param {"up" | "down"} direction
	 */
	function handleMove(direction) {
		const target = direction === "up" ? index - 1 : index + 1;

		if (target < 0 || target >= orderedBoardIds.length) {
			return;
		}

		const next = [...orderedBoardIds];
		[next[index], next[target]] = [next[target], next[index]];

		setError(null);

		startTransition(async () => {
			const result = await reorderBoards({
				projectId,
				orderedBoardIds: next,
			});

			if (!result.ok) {
				setError(result.error.message);
				return;
			}

			router.refresh();
		});
	}

	return (
		<div className="flex items-center gap-0.5">
			<button
				type="button"
				onClick={() => handleMove("up")}
				disabled={isPending || isFirst}
				aria-label="Move this board up"
				className="rounded-(--radius) p-1 text-(--text-muted) cursor-pointer hover:bg-(--surface-hover) hover:text-(--text) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) disabled:opacity-30 disabled:hover:bg-transparent"
			>
				<ChevronUp className="size-4" aria-hidden="true" />
			</button>
			<button
				type="button"
				onClick={() => handleMove("down")}
				disabled={isPending || isLast}
				aria-label="Move this board down"
				className="rounded-(--radius) p-1 text-(--text-muted) cursor-pointer hover:bg-(--surface-hover) hover:text-(--text) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) disabled:opacity-30 disabled:hover:bg-transparent"
			>
				<ChevronDown className="size-4" aria-hidden="true" />
			</button>

			{error ? (
				<span className="text-xs text-(--danger)" role="alert">
					{error}
				</span>
			) : null}
		</div>
	);
}
