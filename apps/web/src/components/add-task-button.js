"use client";

import { PRIORITIES, priorityLabel } from "@kanban/config";
import { Button, Dialog, Field, Input, Select, Textarea } from "@kanban/ui";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createTask } from "@/app/actions/tasks";

/**
 * The global "new task" control.
 *
 * The inline control at the bottom of a column creates a task in that
 * column. This one is for the case where the column is not the point: it
 * asks for every field up front, so a task can be captured in one go from
 * anywhere on the board.
 *
 * @param {Object} props
 * @param {string} props.boardId
 * @param {Array<{ id: string, name: string }>} props.columns
 * @param {Array<{ id: string, name: string }>} props.assignees
 * @param {boolean} props.canEdit
 */
export function AddTaskButton({ boardId, columns, assignees, canEdit }) {
	const [isOpen, setIsOpen] = useState(false);
	const [error, setError] = useState(null);
	const [isPending, startTransition] = useTransition();
	const router = useRouter();

	if (!canEdit) {
		return null;
	}

	/**
	 * @param {React.FormEvent<HTMLFormElement>} event
	 */
	function handleSubmit(event) {
		event.preventDefault();

		const form = new FormData(event.currentTarget);
		const rawDueDate = String(form.get("dueDate") ?? "").trim();

		setError(null);

		startTransition(async () => {
			const result = await createTask({
				boardId,
				columnId: String(form.get("columnId") ?? ""),
				title: String(form.get("title") ?? ""),
				description: String(form.get("description") ?? ""),
				priority: String(form.get("priority") ?? "MEDIUM"),
				dueDate: rawDueDate === "" ? null : rawDueDate,
				assigneeId: String(form.get("assigneeId") ?? "") || null,
			});

			if (!result.ok) {
				setError(result.error.message);
				return;
			}

			setIsOpen(false);
			router.refresh();
		});
	}

	return (
		<>
			<Button size="sm" onClick={() => setIsOpen(true)} aria-haspopup="dialog">
				<Plus className="size-4" aria-hidden="true" />
				New task
			</Button>

			<Dialog
				open={isOpen}
				onClose={() => setIsOpen(false)}
				title="New task"
				description="Every field except the title is optional, and all of them can be changed later."
				size="lg"
			>
				<form onSubmit={handleSubmit} className="flex flex-col gap-4">
					<Field label="Title" htmlFor="new-task-title">
						<Input
							id="new-task-title"
							name="title"
							required
							autoFocus
							placeholder="Write the launch announcement"
						/>
					</Field>

					<Field label="Column" htmlFor="new-task-column">
						<Select
							id="new-task-column"
							name="columnId"
							defaultValue={columns[0]?.id ?? ""}
						>
							{columns.map((column) => (
								<option key={column.id} value={column.id}>
									{column.name}
								</option>
							))}
						</Select>
					</Field>

					<Field label="Description" htmlFor="new-task-description">
						<Textarea
							id="new-task-description"
							name="description"
							rows={4}
							placeholder="What needs to happen, and what does done look like?"
						/>
					</Field>

					<div className="grid gap-4 sm:grid-cols-3">
						<Field label="Priority" htmlFor="new-task-priority">
							<Select
								id="new-task-priority"
								name="priority"
								defaultValue="MEDIUM"
							>
								{PRIORITIES.map((priority) => (
									<option key={priority} value={priority}>
										{priorityLabel(priority)}
									</option>
								))}
							</Select>
						</Field>

						<Field label="Due date" htmlFor="new-task-due">
							<Input id="new-task-due" name="dueDate" type="date" />
						</Field>

						<Field label="Assignee" htmlFor="new-task-assignee">
							<Select id="new-task-assignee" name="assigneeId" defaultValue="">
								<option value="">Unassigned</option>
								{assignees.map((person) => (
									<option key={person.id} value={person.id}>
										{person.name}
									</option>
								))}
							</Select>
						</Field>
					</div>

					{error ? (
						<p className="text-xs text-(--danger)" role="alert">
							{error}
						</p>
					) : null}

					<div className="flex justify-end gap-2">
						<Button
							type="button"
							variant="secondary"
							onClick={() => setIsOpen(false)}
							disabled={isPending}
						>
							Cancel
						</Button>
						<Button type="submit" disabled={isPending || columns.length === 0}>
							{isPending ? "Creating..." : "Create task"}
						</Button>
					</div>
				</form>
			</Dialog>
		</>
	);
}
