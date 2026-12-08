"use client";

import { Badge, Button, Dialog } from "@kanban/ui";
import { Archive } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteTask, setTaskArchived } from "@/app/actions/tasks";
import { TaskDrawer } from "./task-drawer";

/**
 * The archived tasks of a board.
 *
 * Archiving is the reversible half of deleting: the card leaves the board
 * but the row, and its history, stay. This is where those tasks are found
 * again - an editor can restore one, and only an owner can destroy it.
 *
 * @param {Object} props
 * @param {Array<Object>} props.tasks - Archived task views
 * @param {Array<{ id: string, name: string, color: string }>} props.labels
 * @param {Array<{ id: string, name: string, email: string }>} props.assignees
 * @param {boolean} props.canEdit
 * @param {boolean} props.canPurge
 */
export function ArchivedTasks({ tasks, labels, assignees, canEdit, canPurge }) {
	const [isOpen, setIsOpen] = useState(false);
	const [selectedId, setSelectedId] = useState(null);
	const [error, setError] = useState(null);
	const [isPending, startTransition] = useTransition();
	const router = useRouter();

	const selected = tasks.find((task) => task.id === selectedId) ?? null;

	/**
	 * @param {() => Promise<{ ok: boolean, error?: { message: string } }>} mutate
	 */
	function run(mutate) {
		setError(null);

		startTransition(async () => {
			const result = await mutate();

			if (!result.ok) {
				setError(result.error.message);
				return;
			}

			router.refresh();
		});
	}

	return (
		<>
			<Button
				variant="secondary"
				size="sm"
				onClick={() => setIsOpen(true)}
				aria-haspopup="dialog"
			>
				<Archive className="size-4" aria-hidden="true" />
				Archived
				<span className="text-(--text-muted)">{tasks.length}</span>
			</Button>

			<Dialog
				open={isOpen}
				onClose={() => {
					setIsOpen(false);
					setSelectedId(null);
				}}
				title="Archived tasks"
				description="Archived tasks are off the board but not gone. Restore one to put it back in its column."
				size="lg"
			>
				<div className="flex flex-col gap-4">
					{error ? (
						<p className="text-xs text-(--danger)" role="alert">
							{error}
						</p>
					) : null}

					{tasks.length === 0 ? (
						<p className="text-sm text-(--text-muted) italic">
							Nothing is archived on this board.
						</p>
					) : (
						<ul className="flex flex-col divide-y divide-(--border)">
							{tasks.map((task) => (
								<li
									key={task.id}
									className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
								>
									<div className="min-w-0 flex-1">
										<p className="truncate text-sm font-semibold text-(--text)">
											{task.title}
										</p>
										<p className="truncate text-xs text-(--text-muted)">
											{task.dueLabel ? `Due ${task.dueLabel}` : "No due date"}
											{task.assignee ? ` · ${task.assignee.name}` : ""}
										</p>
									</div>

									<Badge tone="neutral">{task.priority}</Badge>

									{canEdit ? (
										<Button
											variant="secondary"
											size="sm"
											disabled={isPending}
											onClick={() =>
												run(() =>
													setTaskArchived({
														taskId: task.id,
														isArchived: false,
													}),
												)
											}
										>
											Restore
										</Button>
									) : null}

									<Button
										variant="ghost"
										size="sm"
										onClick={() => setSelectedId(task.id)}
									>
										Open
									</Button>

									{canPurge ? (
										<Button
											variant="ghost"
											size="sm"
											disabled={isPending}
											className="text-(--danger)"
											onClick={() => run(() => deleteTask({ taskId: task.id }))}
										>
											Delete for good
										</Button>
									) : null}
								</li>
							))}
						</ul>
					)}
				</div>
			</Dialog>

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
		</>
	);
}
