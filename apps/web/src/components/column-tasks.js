"use client";

import { Button, Input } from "@kanban/ui";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createTask } from "@/app/actions/tasks";
import { SortableTaskCard } from "./sortable-task-card";
import { TaskDrawer } from "./task-drawer";

/**
 * The tasks of one column, with the inline "add a task" control and the
 * drawer.
 *
 * The drawer is rendered once per column rather than once per card: a board
 * with sixty tasks would otherwise put sixty closed dialogs in the document.
 * Which task is open is held as an id, and the task itself is read from the
 * props on every render, so the drawer always shows what the server last
 * returned rather than a copy that can go stale.
 *
 * @param {Object} props
 * @param {string} props.boardId
 * @param {string} props.columnId
 * @param {Array<Object>} props.tasks - Task views for this column
 * @param {Array<{ id: string, name: string, color: string }>} props.labels
 * @param {Array<{ id: string, name: string, email: string }>} props.assignees
 * @param {boolean} props.canEdit
 * @param {boolean} props.canPurge
 * @param {boolean} [props.canReorder] - Whether the cards may be dragged.
 *   Defaults to `canEdit`; the board passes false while a filter or a sort
 *   is applied.
 * @param {boolean} [props.isFiltered] - Whether a filter is hiding cards
 */
export function ColumnTasks({
	boardId,
	columnId,
	tasks,
	labels,
	assignees,
	canEdit,
	canPurge,
	canReorder = canEdit,
	isFiltered = false,
}) {
	const [selectedId, setSelectedId] = useState(null);
	const [isAdding, setIsAdding] = useState(false);
	const [error, setError] = useState(null);
	const [isPending, startTransition] = useTransition();
	const router = useRouter();

	const selected = tasks.find((task) => task.id === selectedId) ?? null;

	/**
	 * @param {React.FormEvent<HTMLFormElement>} event
	 */
	function handleAdd(event) {
		event.preventDefault();

		const form = new FormData(event.currentTarget);
		const title = String(form.get("title") ?? "");

		setError(null);

		startTransition(async () => {
			const result = await createTask({ boardId, columnId, title });

			if (!result.ok) {
				setError(result.error.message);
				return;
			}

			setIsAdding(false);
			router.refresh();
		});
	}

	return (
		<div className="flex flex-1 flex-col gap-2">
			{tasks.length === 0 ? (
				<p className="text-xs text-(--text-muted) italic">
					{isFiltered ? "No matching tasks" : "No tasks"}
				</p>
			) : (
				tasks.map((task) => (
					<SortableTaskCard
						key={task.id}
						task={task}
						columnId={columnId}
						onSelect={setSelectedId}
						canDrag={canReorder}
					/>
				))
			)}

			{error ? (
				<p className="text-xs text-(--danger)" role="alert">
					{error}
				</p>
			) : null}

			{canEdit ? (
				isAdding ? (
					<form onSubmit={handleAdd} className="flex flex-col gap-2">
						<label className="sr-only" htmlFor={`add-task-${columnId}`}>
							Title of the new task
						</label>
						<Input
							id={`add-task-${columnId}`}
							name="title"
							autoFocus
							required
							disabled={isPending}
							placeholder="What needs doing?"
						/>
						<div className="flex gap-2">
							<Button type="submit" size="sm" disabled={isPending}>
								{isPending ? "Adding..." : "Add task"}
							</Button>
							<Button
								type="button"
								variant="secondary"
								size="sm"
								disabled={isPending}
								onClick={() => {
									setIsAdding(false);
									setError(null);
								}}
							>
								Cancel
							</Button>
						</div>
					</form>
				) : (
					<Button
						variant="ghost"
						size="sm"
						onClick={() => setIsAdding(true)}
						className="mt-auto justify-start text-(--text-muted) hover:text-(--text)"
					>
						<Plus className="size-4" aria-hidden="true" />
						Add a task
					</Button>
				)
			) : (
				<p className="mt-auto text-xs text-(--text-muted) italic">
					Tasks are managed by editors.
				</p>
			)}

			{selected ? (
				<TaskDrawer
					task={selected}
					labels={labels}
					assignees={assignees}
					canEdit={canEdit}
					canPurge={canPurge}
					onClose={() => setSelectedId(null)}
				/>
			) : null}
		</div>
	);
}
