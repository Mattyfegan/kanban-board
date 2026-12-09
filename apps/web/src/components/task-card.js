"use client";

import { Avatar, Badge, cn } from "@kanban/ui";
import { Calendar, CheckSquare } from "lucide-react";

/**
 * A task card.
 *
 * The card is a single button: clicking anywhere on it opens the drawer, and
 * because it is a real button the whole card is reachable with Tab and
 * activates with Enter and Space without any extra wiring. M4 makes the card
 * draggable as well, which is why nothing inside it is interactive on its
 * own - a nested control would fight the drag sensor.
 *
 * The drag wiring is passed in rather than pulled from a hook here: the card
 * is also rendered inside the DragOverlay, where a `useSortable` would be
 * outside its SortableContext. So the sortable wrapper supplies the ref and
 * the listeners, and this component stays a plain description of a card.
 *
 * @param {Object} props
 * @param {Object} props.task - A task view from `toTaskView`
 * @param {string} [props.columnId] - The column the card is rendered in,
 *   which is not always `task.columnId`: while a drag is optimistic, the
 *   card has already moved and the row has not
 * @param {(taskId: string) => void} props.onSelect
 * @param {React.Ref<HTMLButtonElement>} [props.cardRef]
 * @param {Object | null} [props.dragProps] - Ref-less drag attributes and
 *   listeners from `useSortable`, or null when the card cannot be dragged
 * @param {Object} [props.style] - Transform and transition from the sortable
 * @param {boolean} [props.isDragging] - Whether this card is the drag source
 * @param {boolean} [props.overlay] - Rendered inside the DragOverlay
 */

/** The badge tone for a priority. */
const PRIORITY_TONES = {
	URGENT: "danger",
	HIGH: "warning",
	MEDIUM: "info",
	LOW: "neutral",
};

/**
 * The badge tone for a due-date bucket.
 *
 * Overdue and due today are deliberately different tones as well as
 * different words: the two are the states a board is scanned for, and colour
 * alone must not be the only thing that separates them.
 */
const DUE_TONES = {
	OVERDUE: "danger",
	TODAY: "warning",
	THIS_WEEK: "info",
	LATER: "neutral",
	NONE: "neutral",
};

/**
 * The words on the due-date badge.
 *
 * @param {Object} task
 * @returns {string | null}
 */
function dueText(task) {
	if (!task.dueLabel) {
		return null;
	}

	if (task.completedAt) {
		return task.dueLabel;
	}

	if (task.dueBucket === "OVERDUE") {
		return `Overdue · ${task.dueLabel}`;
	}

	if (task.dueBucket === "TODAY") {
		return "Due today";
	}

	return task.dueLabel;
}

export function TaskCard({
	task,
	columnId,
	onSelect,
	cardRef,
	dragProps = null,
	style,
	isDragging = false,
	overlay = false,
}) {
	const due = dueText(task);
	const isComplete = Boolean(task.completedAt);
	const dueTone = isComplete
		? "neutral"
		: (DUE_TONES[task.dueBucket] ?? "neutral");

	return (
		<button
			type="button"
			ref={cardRef}
			onClick={overlay ? undefined : () => onSelect(task.id)}
			aria-haspopup={overlay ? undefined : "dialog"}
			aria-hidden={overlay ? true : undefined}
			data-task-card=""
			data-column-id={columnId ?? task.columnId}
			data-task-id={task.id}
			{...dragProps}
			style={{
				...style,
				opacity: isDragging && !overlay ? 0.35 : undefined,
			}}
			className={cn(
				"flex w-full flex-col gap-2 rounded-(--radius) border border-(--border) bg-(--surface-raised) p-3 text-left shadow-(--shadow-sm) transition-colors duration-150",
				overlay
					? "pointer-events-none cursor-grabbing shadow-(--shadow-md)"
					: "cursor-pointer hover:border-(--accent) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) focus-visible:ring-offset-2 focus-visible:ring-offset-(--surface)",
			)}
		>
			{task.labels.length > 0 ? (
				<span className="flex flex-wrap gap-1">
					{task.labels.map((label) => (
						<span
							key={label.id}
							className="inline-flex items-center gap-1 rounded-full border border-(--border) px-1.5 py-0.5 text-[10px] font-medium text-(--text-muted)"
						>
							<span
								aria-hidden="true"
								className="size-1.5 rounded-full"
								style={{ backgroundColor: label.color }}
							/>
							{label.name}
						</span>
					))}
				</span>
			) : null}

			<span
				className={
					isComplete
						? "text-sm font-medium text-(--text-muted) line-through"
						: "text-sm font-medium text-(--text)"
				}
			>
				{task.title}
				{isComplete ? <span className="sr-only"> (completed)</span> : null}
			</span>

			<span className="flex flex-wrap items-center gap-1.5">
				<Badge tone={PRIORITY_TONES[task.priority] ?? "neutral"}>
					{task.priority}
				</Badge>

				{due ? (
					<Badge tone={dueTone}>
						<Calendar className="size-3" aria-hidden="true" />
						{due}
					</Badge>
				) : null}

				{task.subtaskLabel ? (
					<Badge
						tone={
							task.subtaskDone === task.subtaskTotal ? "success" : "neutral"
						}
					>
						<CheckSquare className="size-3" aria-hidden="true" />
						{task.subtaskLabel}
					</Badge>
				) : null}

				{task.assignee ? (
					<Avatar
						name={task.assignee.name}
						color={task.assignee.avatarColor}
						size="sm"
						className="ml-auto"
					/>
				) : null}
			</span>
		</button>
	);
}
