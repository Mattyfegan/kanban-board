"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useCallback } from "react";
import { TaskCard } from "./task-card";

/**
 * A task card that can be dragged.
 *
 * All the dnd-kit wiring lives here so that `TaskCard` stays a plain card -
 * the same component the DragOverlay renders, where a `useSortable` would
 * be outside its SortableContext and would throw.
 *
 * The node ref and the activator ref both point at the button: the card is
 * picked up from itself, so there is no separate handle to measure.
 *
 * @param {Object} props
 * @param {Object} props.task - A task view from `toTaskView`
 * @param {string} props.columnId - The column the card is rendered in
 * @param {(taskId: string) => void} props.onSelect
 * @param {boolean} props.canEdit - Whether this user may move the card
 */
export function SortableTaskCard({ task, columnId, onSelect, canEdit }) {
	const {
		attributes,
		listeners,
		setNodeRef,
		setActivatorNodeRef,
		isDragging,
		transform,
		transition,
	} = useSortable({
		id: task.id,
		data: { type: "task", columnId },
		disabled: !canEdit,
	});

	const setRefs = useCallback(
		(node) => {
			setNodeRef(node);
			setActivatorNodeRef(node);
		},
		[setNodeRef, setActivatorNodeRef],
	);

	return (
		<TaskCard
			task={task}
			columnId={columnId}
			onSelect={onSelect}
			cardRef={setRefs}
			dragProps={canEdit ? { ...attributes, ...listeners } : null}
			isDragging={isDragging}
			style={{
				transform: CSS.Transform.toString(transform),
				transition,
			}}
		/>
	);
}
