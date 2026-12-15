"use client";

import {
	closestCorners,
	DndContext,
	DragOverlay,
	KeyboardSensor,
	PointerSensor,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import {
	horizontalListSortingStrategy,
	SortableContext,
	sortableKeyboardCoordinates,
	useSortable,
	verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@kanban/ui";
import { GripVertical } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { reorderColumns } from "@/app/actions/columns";
import { moveTask } from "@/app/actions/tasks";
import { ColumnHeader } from "@/components/column-header";
import { ColumnTasks } from "@/components/column-tasks";
import { TaskCard } from "@/components/task-card";
import { Toast } from "@/components/toast";
import { moveColumnTo, moveTaskTo, taskPosition } from "@/lib/board-order";

/**
 * The board, as a drag surface.
 *
 * This is where M4 lives: a `DndContext` over the whole board, a
 * `SortableContext` per column so cards sort inside their column, and a
 * `DragOverlay` for the card under the cursor. Columns are sortable too,
 * dragged by the grip in their header rather than by their body, so a
 * pointer that starts on a card can never be claimed by the column behind
 * it.
 *
 * Three rules shape the code:
 *
 * 1. **The move is optimistic.** As soon as the pointer crosses a card the
 *    local order changes, so the board answers at pointer speed. The server
 *    is asked once, on drop.
 * 2. **The server's board wins.** The optimistic order lives in an override
 *    that is dropped the moment the server reports a different order -
 *    which is exactly what a successful move does, and what a rejected one
 *    lets us fall back from.
 * 3. **The client never sends a position.** It sends the index the card
 *    landed at; `moveTask` in @kanban/db turns that into a fractional
 *   position from the neighbours the column actually holds.
 *
 * @param {Object} props
 * @param {string} props.boardId
 * @param {Array<Object>} props.columns - Column views, each holding its
 *   tasks in display order
 * @param {Array<Object>} props.labels
 * @param {Array<Object>} props.assignees
 * @param {boolean} props.canEdit
 * @param {boolean} props.canPurge
 * @param {boolean} props.canReorderTasks - Whether cards may be dragged.
 *   Filtering and sorting both switch it off: a drop index is an index into
 *   the list the user sees, and only the manual, unfiltered list is the
 *   order the database stores.
 * @param {boolean} props.isFiltered - Whether a filter is hiding cards, so
 *   an empty column can say "no matching tasks" rather than "no tasks"
 */

/**
 * The pointer has to travel this far before a drag starts, so that a click
 * still opens a card.
 */
const POINTER_SENSOR_OPTIONS = { activationConstraint: { distance: 8 } };

/**
 * Space starts and ends a drag. Enter is deliberately left out of `start`:
 * Enter opens a card's drawer, and a keyboard user would otherwise be
 * unable to read a task without first dragging it somewhere.
 */
const KEYBOARD_SENSOR_OPTIONS = {
	coordinateGetter: columnKeyboardCoordinates,
	keyboardCodes: {
		start: ["Space"],
		end: ["Space", "Tab"],
		cancel: ["Escape"],
	},
};

/**
 * The column a drop is over, whether the drop landed on the column itself
 * or on one of its cards.
 *
 * @param {Object} over - dnd-kit's `over`
 * @returns {string | null}
 */
function resolveColumnId(over) {
	const data = over.data.current;

	if (data?.type === "column") {
		return over.id;
	}

	return data?.columnId ?? null;
}

/**
 * Collision detection for a drag that is a column, not a card.
 *
 * dnd-kit ranks droppables by geometry alone, so while a column is
 * dragged the cards inside it are nearer than the next column is. The
 * drag then settles on a task, the columns' sorting strategy sees an id
 * that is not one of its items, and nothing moves - not the pointer
 * path, not the keyboard path. Ignoring cards while a column is active
 * keeps the drag inside its own `SortableContext`.
 *
 * @param {Object} args - dnd-kit's collision detection arguments
 * @returns {Array<Object>} collisions
 */
function columnCollisionDetection(args) {
	if (args.active.data.current?.type !== "column") {
		return closestCorners(args);
	}

	return closestCorners({
		...args,
		droppableContainers: args.droppableContainers.filter(
			(container) => container.data.current?.type === "column",
		),
	});
}

/**
 * `sortableKeyboardCoordinates` with the same card-blindness for column
 * drags.
 *
 * The keyboard getter runs its own `closestCorners` over the containers
 * it is given rather than calling back into the context's collision
 * detection, so this is a separate edit from `columnCollisionDetection`
 * - wrapping one does not cover the other.
 *
 * `DroppableContainersMap` is not exported by `@dnd-kit/core`, but every
 * instance carries its class on `constructor`, and that class is a `Map`
 * whose constructor takes entries.
 *
 * @param {KeyboardEvent} event
 * @param {Object} context - the getter's second argument
 * @returns {{ x: number, y: number } | undefined}
 */
function columnKeyboardCoordinates(event, context) {
	// The getter's second argument carries two different `active`s: the
	// sensor's own `active` is the draggable's id string, while the
	// public context's is dnd-kit's `Active` object, which is the one
	// with `data.current`.
	if (context.context.active?.data.current?.type !== "column") {
		return sortableKeyboardCoordinates(event, context);
	}

	const containers = context.context.droppableContainers;
	const entries = [...containers].filter(
		([, container]) => container.data.current?.type === "column",
	);

	return sortableKeyboardCoordinates(event, {
		...context,
		context: {
			...context.context,
			droppableContainers: new containers.constructor(entries),
		},
	});
}

/**
 * The first task on the board with a given id, or null.
 *
 * @param {Array<{ tasks: Array<Object> }>} columns
 * @param {string} taskId
 * @returns {Object | null}
 */
function findTask(columns, taskId) {
	for (const column of columns) {
		const task = column.tasks.find((entry) => entry.id === taskId);

		if (task) {
			return task;
		}
	}

	return null;
}

/**
 * Where in a column the pointer is, counted in cards.
 *
 * A drop can land on the column itself - over its header, its padding, or
 * the gap under the last card - and then there is no card to land in front
 * of. The cards already rendered are the measurement: everything whose
 * midpoint sits above the dragged card goes before it.
 *
 * @param {string} columnId
 * @param {Object} active - dnd-kit's `active`
 * @returns {number}
 */
function indexWithinColumn(columnId, active) {
	// `active.rect` is a ref, so the current measurement lives under
	// `.current`. `translated` is where the card is being carried to;
	// `initial` is where it was picked up from.
	const box = active.rect.current;
	const rect = box?.translated ?? box?.initial;

	if (!rect) {
		return 0;
	}

	const centre = rect.top + rect.height / 2;
	let index = 0;

	for (const element of document.querySelectorAll("[data-task-card]")) {
		if (element.dataset.columnId !== columnId) {
			continue;
		}

		if (element.dataset.taskId === active.id) {
			continue;
		}

		const box = element.getBoundingClientRect();

		if (box.top + box.height / 2 < centre) {
			index += 1;
		}
	}

	return index;
}

/**
 * The column ghost shown while a column is dragged.
 *
 * @param {Object} props
 * @param {Object} props.column
 */
function ColumnGhost({ column }) {
	return (
		<div
			aria-hidden="true"
			className="pointer-events-none flex w-72 shrink-0 flex-col gap-2 rounded-(--radius-lg) border border-(--accent) bg-(--surface-raised) p-3 shadow-(--shadow-md)"
		>
			<div className="flex items-center gap-2">
				<GripVertical
					className="size-4 text-(--text-muted)"
					aria-hidden="true"
				/>
				<h2 className="truncate text-sm font-semibold text-(--text)">
					{column.name}
				</h2>
				<span className="ml-auto text-xs text-(--text-muted)">
					{column.tasks.length}
				</span>
			</div>
		</div>
	);
}

/**
 * One column of the board: its header, which is also its drag handle, and
 * its cards, which sort inside it.
 *
 * @param {Object} props
 * @param {Object} props.column
 * @param {Array<Object>} props.columns - Every column, for the header's
 *   move controls and the delete reassignment list
 * @param {number} props.position
 * @param {string} props.boardId
 * @param {Array<Object>} props.labels
 * @param {Array<Object>} props.assignees
 * @param {boolean} props.canEdit
 * @param {boolean} props.canPurge
 * @param {boolean} props.canReorderTasks
 * @param {boolean} props.isFiltered
 */
function BoardColumn({
	column,
	columns,
	position,
	boardId,
	labels,
	assignees,
	canEdit,
	canPurge,
	canReorderTasks,
	isFiltered,
}) {
	const {
		attributes,
		listeners,
		setNodeRef,
		setActivatorNodeRef,
		isDragging,
		transform,
		transition,
	} = useSortable({
		id: column.id,
		data: { type: "column" },
		disabled: !canEdit,
	});

	const siblings = columns
		.filter((entry) => entry.id !== column.id)
		.map((entry) => ({ id: entry.id, name: entry.name }));

	return (
		<div
			ref={setNodeRef}
			style={{
				transform: CSS.Transform.toString(transform),
				transition,
			}}
			className={cn(
				"flex w-72 shrink-0 flex-col gap-2 rounded-(--radius-lg) border border-(--border) bg-(--surface-raised) p-3",
				isDragging ? "opacity-40" : undefined,
			)}
		>
			<ColumnHeader
				columnId={column.id}
				name={column.name}
				color={column.color}
				wipLimit={column.wipLimit}
				isDone={column.isDone}
				taskCount={column.tasks.length}
				totalCount={column.totalCount ?? column.tasks.length}
				position={position}
				columnCount={columns.length}
				siblings={siblings}
				canEdit={canEdit}
				dragHandleProps={
					canEdit
						? { ...listeners, ...attributes, ref: setActivatorNodeRef }
						: null
				}
			/>

			<SortableContext
				items={column.tasks.map((task) => task.id)}
				strategy={verticalListSortingStrategy}
			>
				<ColumnTasks
					boardId={boardId}
					columnId={column.id}
					tasks={column.tasks}
					labels={labels}
					assignees={assignees}
					canEdit={canEdit}
					canPurge={canPurge}
					canReorder={canReorderTasks}
					isFiltered={isFiltered}
				/>
			</SortableContext>
		</div>
	);
}

export function BoardDnd({
	boardId,
	columns,
	labels,
	assignees,
	canEdit,
	canPurge,
	canReorderTasks,
	isFiltered,
}) {
	const router = useRouter();
	const [overrides, setOverrides] = useState(null);
	const [dragged, setDragged] = useState(null);
	const [notice, setNotice] = useState(null);
	const [, startTransition] = useTransition();

	const sensors = useSensors(
		useSensor(PointerSensor, POINTER_SENSOR_OPTIONS),
		useSensor(KeyboardSensor, KEYBOARD_SENSOR_OPTIONS),
	);

	// The server's board, kept by identity. Every render from the server is
	// a fresh array, so a change here means the server has spoken: an
	// optimistic move is replaced by what actually landed, and a guess that
	// never landed is thrown away. The reference is stable across ordinary
	// client re-renders, because only the server can change it.
	const serverColumns = useRef(columns);

	useEffect(() => {
		if (serverColumns.current !== columns) {
			serverColumns.current = columns;
			setOverrides(null);
		}
	});

	const dismissNotice = useCallback(() => setNotice(null), []);

	const reject = useCallback((error) => {
		setOverrides(null);
		setNotice({ id: Date.now(), message: error.message });
	}, []);

	const localColumns = overrides ?? columns;

	/**
	 * Where a drop lands, as an index.
	 *
	 * A drop can be over a card or over the column itself - its header, its
	 * padding, the gap under its last card - and both have to be answered
	 * with an index, because that is the only thing the server accepts.
	 *
	 * Over a card, the index is that card's: the dragged card takes the
	 * slot the card it crossed occupies, which is what the sorting strategy
	 * has been drawing all along. Over the column, there is no card to take
	 * a slot from, so the cards already rendered are the measurement -
	 * everything whose midpoint sits above the dragged card goes before it.
	 *
	 * @param {Object} over - dnd-kit's `over`
	 * @param {Object} active - dnd-kit's `active`
	 * @param {Array<Object>} board - The board as it stands during the drag
	 * @returns {{ columnId: string, index: number } | null}
	 */
	function dropTargetFor(over, active, board) {
		const data = over.data.current;

		if (data?.type === "task") {
			const landing = taskPosition(board, over.id);

			return landing
				? { columnId: landing.columnId, index: landing.index }
				: null;
		}

		if (data?.type === "column") {
			return { columnId: over.id, index: indexWithinColumn(over.id, active) };
		}

		return null;
	}

	function handleDragStart(event) {
		setDragged({
			type: event.active.data.current?.type ?? "task",
			id: event.active.id,
		});
	}

	/**
	 * The optimistic half of the move: the board reorders under the pointer
	 * and nothing is written yet.
	 *
	 * Only a card crossing into another column changes the list here. Inside
	 * a column the sorting strategy has already drawn the gap from dnd-kit's
	 * own idea of where the card is, and moving the card underneath that
	 * animation would fight it - the list would jump while the cards are
	 * still easing into place. Columns settle the same way, on drop.
	 */
	function handleDragOver(event) {
		const { active, over } = event;

		if (!canReorderTasks || !over || active.data.current?.type === "column") {
			return;
		}

		const target = dropTargetFor(over, active, localColumns);

		if (!target) {
			return;
		}

		const current = taskPosition(localColumns, active.id);

		if (!current || current.columnId === target.columnId) {
			return;
		}

		const next = moveTaskTo(
			localColumns,
			active.id,
			target.columnId,
			target.index,
		);

		if (next !== localColumns) {
			setOverrides(next);
		}
	}

	/**
	 * The server half: one call carrying the index the card landed at, and
	 * a rollback with an explanation if it is refused.
	 */
	function handleDragEnd(event) {
		const { active, over } = event;

		setDragged(null);

		if (!over) {
			setOverrides(null);
			return;
		}

		if (active.data.current?.type === "column") {
			commitColumnOrder(
				moveColumnTo(
					localColumns,
					active.id,
					resolveColumnId(over) ?? active.id,
				),
			);
			return;
		}

		if (!canReorderTasks) {
			setOverrides(null);
			return;
		}

		const target = dropTargetFor(over, active, localColumns);

		commitTaskMove(
			target
				? moveTaskTo(localColumns, active.id, target.columnId, target.index)
				: localColumns,
			active.id,
		);
	}

	function handleDragCancel() {
		setDragged(null);
		setOverrides(null);
	}

	/**
	 * @param {Array<Object>} next
	 */
	function commitColumnOrder(next) {
		const nextOrder = next.map((column) => column.id).join(",");
		const serverOrder = columns.map((column) => column.id).join(",");

		if (nextOrder === serverOrder) {
			setOverrides(null);
			return;
		}

		const orderedColumnIds = next.map((column) => column.id);

		setOverrides(next);

		startTransition(async () => {
			const result = await reorderColumns({ boardId, orderedColumnIds });

			if (!result.ok) {
				reject(result.error);
				return;
			}

			router.refresh();
		});
	}

	/**
	 * @param {Array<Object>} next
	 * @param {string} taskId
	 */
	function commitTaskMove(next, taskId) {
		const landing = taskPosition(next, taskId);
		const landed = taskPosition(columns, taskId);

		if (
			!landing ||
			(landed &&
				landed.columnId === landing.columnId &&
				landed.index === landing.index)
		) {
			setOverrides(null);
			return;
		}

		setOverrides(next);

		startTransition(async () => {
			const result = await moveTask({
				taskId,
				toColumnId: landing.columnId,
				toIndex: landing.index,
			});

			if (!result.ok) {
				reject(result.error);
				return;
			}

			router.refresh();
		});
	}

	/**
	 * What follows the cursor: the card for a card drag, the column's
	 * header for a column drag. Both are inert copies - the real ones stay
	 * in the list, which is where a screen reader finds them.
	 */
	function renderOverlay() {
		if (!dragged) {
			return null;
		}

		if (dragged.type === "column") {
			const column = localColumns.find((entry) => entry.id === dragged.id);

			return column ? <ColumnGhost column={column} /> : null;
		}

		const task = findTask(localColumns, dragged.id);

		return task ? <TaskCard task={task} overlay /> : null;
	}

	return (
		<DndContext
			// dnd-kit derives the id every draggable points at for its
			// screen-reader instructions from a module-level counter, which
			// counts differently on the server than in the browser. Naming the
			// context gives that id one value everywhere, so the reference
			// survives hydration instead of pointing at an element that is
			// not there.
			id="kanban-board"
			sensors={sensors}
			collisionDetection={columnCollisionDetection}
			onDragStart={handleDragStart}
			onDragOver={handleDragOver}
			onDragEnd={handleDragEnd}
			onDragCancel={handleDragCancel}
		>
			<SortableContext
				items={localColumns.map((column) => column.id)}
				strategy={horizontalListSortingStrategy}
			>
				<section
					className="flex gap-4 overflow-x-auto"
					aria-label="Board columns"
				>
					{localColumns.map((column, index) => (
						<BoardColumn
							key={column.id}
							column={column}
							columns={localColumns}
							position={index}
							boardId={boardId}
							labels={labels}
							assignees={assignees}
							canEdit={canEdit}
							canPurge={canPurge}
							canReorderTasks={canReorderTasks}
							isFiltered={isFiltered}
						/>
					))}
				</section>
			</SortableContext>

			<DragOverlay>{renderOverlay()}</DragOverlay>

			<Toast
				key={notice?.id}
				message={notice?.message ?? null}
				onDismiss={dismissNotice}
			/>
		</DndContext>
	);
}
