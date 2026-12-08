"use client";

import { PRIORITIES, priorityLabel } from "@kanban/config";
import {
	Badge,
	Button,
	Dialog,
	Field,
	Input,
	Select,
	Textarea,
} from "@kanban/ui";
import { Archive, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import {
	createSubtask,
	deleteSubtask,
	deleteTask,
	setTaskArchived,
	setTaskCompleted,
	setTaskLabel,
	updateTask,
} from "@/app/actions/tasks";

/**
 * The task drawer.
 *
 * Every field of a task lives here: the title is edited in place, and the
 * priority, the due date, the assignee and the labels are written as soon as
 * they change. The server is the authority on all of them - the local state
 * only exists so a select shows the new value before the refresh lands, and
 * it is replaced by what the server resolved as soon as the new props
 * arrive.
 *
 * @param {Object} props
 * @param {Object} props.task - A task view from `toTaskView`
 * @param {Array<{ id: string, name: string, color: string }>} props.labels -
 *   Every label on the board
 * @param {Array<{ id: string, name: string, email: string }>} props.assignees -
 *   Everyone who can be assigned work on the board
 * @param {boolean} props.canEdit
 * @param {boolean} props.canPurge - Whether the task may be destroyed
 * @param {() => void} props.onClose
 */
export function TaskDrawer({
	task,
	labels,
	assignees,
	canEdit,
	canPurge,
	onClose,
}) {
	const [isPending, startTransition] = useTransition();
	const [error, setError] = useState(null);
	const [isEditingTitle, setIsEditingTitle] = useState(false);
	const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
	const [subtaskTitle, setSubtaskTitle] = useState("");
	const router = useRouter();

	// The drafts of the fields that are edited in place. They are seeded
	// from the task and replaced whenever the server sends a new version of
	// it, so a refused change cannot leave a stale value on screen.
	const [title, setTitle] = useState(task.title);
	const [description, setDescription] = useState(task.description ?? "");
	const [priority, setPriority] = useState(task.priority);
	const [dueDate, setDueDate] = useState(task.dueDateInput);
	const [assigneeId, setAssigneeId] = useState(task.assignee?.id ?? "");

	useEffect(() => {
		setTitle(task.title);
		setDescription(task.description ?? "");
		setPriority(task.priority);
		setDueDate(task.dueDateInput);
		setAssigneeId(task.assignee?.id ?? "");
		setIsEditingTitle(false);
		setIsConfirmingDelete(false);
	}, [task]);

	/**
	 * Runs a mutation and refreshes the board.
	 *
	 * @param {() => Promise<{ ok: boolean, error?: { message: string } }>} mutate
	 * @param {Object} [options]
	 * @param {boolean} [options.revert] - Put the selects back when the server refuses
	 * @param {boolean} [options.close] - Close the drawer once the change lands
	 */
	function run(mutate, { revert = false, close = false } = {}) {
		setError(null);

		startTransition(async () => {
			const result = await mutate();

			if (!result.ok) {
				setError(result.error.message);

				if (revert) {
					setPriority(task.priority);
					setDueDate(task.dueDateInput);
					setAssigneeId(task.assignee?.id ?? "");
				}

				return;
			}

			if (close) {
				onClose();
			}

			router.refresh();
		});
	}

	/**
	 * @param {Object} changes - The fields to write
	 * @param {Object} [options] - Passed through to `run`
	 */
	function save(changes, options) {
		run(() => updateTask({ taskId: task.id, ...changes }), options);
	}

	function handleTitleSubmit(event) {
		event.preventDefault();

		if (title === task.title) {
			setIsEditingTitle(false);
			return;
		}

		save({ title });
		setIsEditingTitle(false);
	}

	function handleDescriptionSubmit(event) {
		event.preventDefault();
		save({ description: description || null });
	}

	function handleSubtaskSubmit(event) {
		event.preventDefault();

		const trimmed = subtaskTitle.trim();

		if (!trimmed) {
			return;
		}

		run(() => createSubtask({ parentId: task.id, title: trimmed }));
		setSubtaskTitle("");
	}

	const attachedLabelIds = new Set(task.labels.map((label) => label.id));
	const descriptionChanged =
		(description || null) !== (task.description ?? null);

	return (
		<Dialog
			open
			onClose={onClose}
			title="Task"
			description={
				task.isArchived
					? "This task is archived. Restore it to put it back on the board."
					: "Everything about this task. Changes are saved as you make them."
			}
			size="lg"
			className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-lg rounded-none"
		>
			<div className="flex flex-col gap-5">
				{error ? (
					<p className="text-xs text-(--danger)" role="alert">
						{error}
					</p>
				) : null}

				{/* Title, edited in place. */}
				{isEditingTitle && canEdit ? (
					<form onSubmit={handleTitleSubmit} className="flex flex-col gap-2">
						<Field label="Title" htmlFor={`task-title-${task.id}`}>
							<Input
								id={`task-title-${task.id}`}
								value={title}
								autoFocus
								disabled={isPending}
								onChange={(event) => setTitle(event.target.value)}
							/>
						</Field>
						<div className="flex gap-2">
							<Button type="submit" size="sm" disabled={isPending}>
								Save title
							</Button>
							<Button
								type="button"
								variant="secondary"
								size="sm"
								onClick={() => {
									setTitle(task.title);
									setIsEditingTitle(false);
								}}
							>
								Cancel
							</Button>
						</div>
					</form>
				) : (
					<div className="flex items-start gap-2">
						<h3 className="flex-1 text-lg font-semibold tracking-tight text-(--text)">
							{task.title}
						</h3>
						{canEdit ? (
							<Button
								variant="secondary"
								size="sm"
								onClick={() => setIsEditingTitle(true)}
							>
								Rename
							</Button>
						) : null}
					</div>
				)}

				<div className="flex flex-wrap items-center gap-2">
					<Badge tone="neutral">{priorityLabel(task.priority)}</Badge>
					<Badge tone={task.dueBucket === "OVERDUE" ? "danger" : "neutral"}>
						{task.dueLabel
							? `${task.dueBucketLabel} · ${task.dueLabel}`
							: task.dueBucketLabel}
					</Badge>
					{task.isArchived ? <Badge tone="warning">Archived</Badge> : null}
				</div>

				<label className="flex items-center gap-2 text-sm text-(--text)">
					<input
						type="checkbox"
						checked={Boolean(task.completedAt)}
						disabled={!canEdit || isPending}
						onChange={(event) =>
							run(() =>
								setTaskCompleted({
									taskId: task.id,
									completed: event.target.checked,
								}),
							)
						}
						className="size-4 accent-(--accent)"
					/>
					Completed
				</label>

				<form
					onSubmit={handleDescriptionSubmit}
					className="flex flex-col gap-2"
				>
					<Field label="Description" htmlFor={`task-description-${task.id}`}>
						<Textarea
							id={`task-description-${task.id}`}
							rows={5}
							value={description}
							disabled={!canEdit || isPending}
							placeholder="What needs to happen, and what does done look like?"
							onChange={(event) => setDescription(event.target.value)}
						/>
					</Field>
					{canEdit ? (
						<div className="flex justify-end">
							<Button
								type="submit"
								size="sm"
								variant="secondary"
								disabled={isPending || !descriptionChanged}
							>
								Save description
							</Button>
						</div>
					) : null}
				</form>

				<div className="grid gap-4 sm:grid-cols-2">
					<Field label="Priority" htmlFor={`task-priority-${task.id}`}>
						<Select
							id={`task-priority-${task.id}`}
							value={priority}
							disabled={!canEdit || isPending}
							onChange={(event) => {
								const next = event.target.value;
								setPriority(next);
								save({ priority: next }, { revert: true });
							}}
						>
							{PRIORITIES.map((entry) => (
								<option key={entry} value={entry}>
									{priorityLabel(entry)}
								</option>
							))}
						</Select>
					</Field>

					<Field label="Due date" htmlFor={`task-due-${task.id}`}>
						<Input
							id={`task-due-${task.id}`}
							type="date"
							value={dueDate}
							disabled={!canEdit || isPending}
							onChange={(event) => {
								const next = event.target.value;
								setDueDate(next);
								save({ dueDate: next || null }, { revert: true });
							}}
						/>
					</Field>

					<Field
						label="Assignee"
						htmlFor={`task-assignee-${task.id}`}
						className="sm:col-span-2"
					>
						<Select
							id={`task-assignee-${task.id}`}
							value={assigneeId}
							disabled={!canEdit || isPending}
							onChange={(event) => {
								const next = event.target.value;
								setAssigneeId(next);
								save({ assigneeId: next || null }, { revert: true });
							}}
						>
							<option value="">Unassigned</option>
							{assignees.map((person) => (
								<option key={person.id} value={person.id}>
									{person.name}
								</option>
							))}
						</Select>
					</Field>
				</div>

				{/* Labels. */}
				<fieldset className="flex flex-col gap-2">
					<legend className="text-xs font-semibold tracking-wide text-(--text-muted) uppercase">
						Labels
					</legend>
					{labels.length === 0 ? (
						<p className="text-xs text-(--text-muted) italic">
							This board has no labels yet.
						</p>
					) : (
						<div className="flex flex-wrap gap-2">
							{labels.map((label) => (
								<label
									key={label.id}
									className="flex cursor-pointer items-center gap-1.5 rounded-full border border-(--border) px-2 py-1 text-xs text-(--text)"
								>
									<input
										type="checkbox"
										checked={attachedLabelIds.has(label.id)}
										disabled={!canEdit || isPending}
										onChange={(event) =>
											run(() =>
												setTaskLabel({
													taskId: task.id,
													labelId: label.id,
													attached: event.target.checked,
												}),
											)
										}
										className="accent-(--accent)"
									/>
									<span
										aria-hidden="true"
										className="size-2 rounded-full"
										style={{ backgroundColor: label.color }}
									/>
									{label.name}
								</label>
							))}
						</div>
					)}
				</fieldset>

				{/* Subtasks. */}
				<section className="flex flex-col gap-2">
					<div className="flex items-center justify-between">
						<h4 className="text-xs font-semibold tracking-wide text-(--text-muted) uppercase">
							Subtasks
						</h4>
						{task.subtaskTotal > 0 ? (
							<span className="text-xs text-(--text-muted)">
								{task.subtaskDone} of {task.subtaskTotal} complete
							</span>
						) : null}
					</div>

					{task.subtasks.length === 0 ? (
						<p className="text-xs text-(--text-muted) italic">
							No subtasks yet.
						</p>
					) : (
						<ul className="flex flex-col divide-y divide-(--border)">
							{task.subtasks.map((subtask) => (
								<li
									key={subtask.id}
									className="flex items-center gap-2 py-2 first:pt-0 last:pb-0"
								>
									<input
										type="checkbox"
										checked={Boolean(subtask.completedAt)}
										disabled={!canEdit || isPending}
										aria-label={`Mark "${subtask.title}" as done`}
										onChange={(event) =>
											run(() =>
												setTaskCompleted({
													taskId: subtask.id,
													completed: event.target.checked,
												}),
											)
										}
										className="size-4 accent-(--accent)"
									/>
									<span
										className={
											subtask.completedAt
												? "flex-1 text-sm text-(--text-muted) line-through"
												: "flex-1 text-sm text-(--text)"
										}
									>
										{subtask.title}
									</span>
									{canEdit ? (
										<button
											type="button"
											disabled={isPending}
											aria-label={`Delete subtask "${subtask.title}"`}
											onClick={() =>
												run(() => deleteSubtask({ taskId: subtask.id }))
											}
											className="rounded-(--radius) p-1 text-(--text-muted) cursor-pointer hover:bg-(--danger-soft) hover:text-(--danger) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) disabled:opacity-40"
										>
											<Trash2 className="size-4" aria-hidden="true" />
										</button>
									) : null}
								</li>
							))}
						</ul>
					)}

					{canEdit ? (
						<form onSubmit={handleSubtaskSubmit} className="flex gap-2">
							<label className="sr-only" htmlFor={`subtask-new-${task.id}`}>
								New subtask
							</label>
							<Input
								id={`subtask-new-${task.id}`}
								value={subtaskTitle}
								disabled={isPending}
								placeholder="Add a subtask"
								onChange={(event) => setSubtaskTitle(event.target.value)}
							/>
							<Button
								type="submit"
								size="md"
								variant="secondary"
								disabled={isPending || subtaskTitle.trim() === ""}
							>
								<Plus className="size-4" aria-hidden="true" />
								Add
							</Button>
						</form>
					) : null}
				</section>

				{/* Archive, restore and destroy. */}
				<div className="flex flex-wrap items-center gap-2 border-t border-(--border) pt-4">
					{canEdit ? (
						task.isArchived ? (
							<Button
								variant="secondary"
								size="sm"
								disabled={isPending}
								onClick={() =>
									run(() =>
										setTaskArchived({ taskId: task.id, isArchived: false }),
									)
								}
							>
								<RotateCcw className="size-4" aria-hidden="true" />
								Restore
							</Button>
						) : (
							<Button
								variant="secondary"
								size="sm"
								disabled={isPending}
								onClick={() =>
									run(
										() =>
											setTaskArchived({ taskId: task.id, isArchived: true }),
										{ close: true },
									)
								}
							>
								<Archive className="size-4" aria-hidden="true" />
								Archive
							</Button>
						)
					) : null}

					{canPurge ? (
						isConfirmingDelete ? (
							<>
								<Button
									variant="danger"
									size="sm"
									disabled={isPending}
									onClick={() =>
										run(() => deleteTask({ taskId: task.id }), { close: true })
									}
								>
									Delete for good
								</Button>
								<Button
									variant="secondary"
									size="sm"
									disabled={isPending}
									onClick={() => setIsConfirmingDelete(false)}
								>
									Keep it
								</Button>
							</>
						) : (
							<Button
								variant="ghost"
								size="sm"
								disabled={isPending}
								onClick={() => setIsConfirmingDelete(true)}
								className="text-(--danger)"
							>
								<Trash2 className="size-4" aria-hidden="true" />
								Delete for good
							</Button>
						)
					) : null}

					<Button
						variant="secondary"
						size="sm"
						className="ml-auto"
						onClick={onClose}
					>
						Close
					</Button>
				</div>
			</div>
		</Dialog>
	);
}
