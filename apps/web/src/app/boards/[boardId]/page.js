import { board, member, stats, task } from "@kanban/db";
import { Badge, EmptyState } from "@kanban/ui";
import { Wrench } from "lucide-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AddTaskButton } from "@/components/add-task-button";
import { ArchivedTasks } from "@/components/archived-tasks";
import { AddColumnButton, ColumnHeader } from "@/components/column-header";
import { ColumnTasks } from "@/components/column-tasks";
import { MemberManager } from "@/components/member-manager";
import { getCurrentRole } from "@/lib/session";
import { toAssigneeViews, toLabelViews, toTaskView } from "@/lib/task-view";

/**
 * The board page.
 *
 * A project → board → column → task flow, all of it created from the UI. The
 * server loads the board, its columns and its tasks, resolves the due-date
 * buckets against a single `now`, and hands plain objects to the client
 * components - the board never ships a Prisma row or a `Date` to the
 * browser.
 *
 * @param {Object} props
 * @param {Promise<{ boardId: string }>} props.params
 */
export default async function BoardPage({ params }) {
	await connection();

	const { boardId } = await params;
	const role = await getCurrentRole(boardId);
	const canEdit = role === "OWNER" || role === "EDITOR";
	const canManage = role === "OWNER";
	const canPurge = role === "OWNER";

	const record = await board.findById(boardId, {
		include: {
			columns: { orderBy: { sortOrder: "asc" } },
			labels: { orderBy: { name: "asc" } },
		},
	});

	if (!record) {
		notFound();
	}

	const [counts, taskRows, archivedRows, members] = await Promise.all([
		stats.forBoard(boardId),
		task.findAllForBoard(boardId),
		task.findArchivedForBoard(boardId),
		member.listEffectiveMembers(boardId),
	]);

	// The member list shows the effective role of everyone who can reach
	// the board, so it comes from the same resolver the permission checks
	// use. The addable list is only fetched for an owner - a viewer has no
	// way to change the list, so the query would be wasted.
	const addableUsers = canManage ? await member.listAddableUsers(boardId) : [];

	// One clock for the whole page. Two buckets resolved a few milliseconds
	// apart could disagree about a task that is due at midnight.
	const now = new Date();
	const labels = toLabelViews(record.labels);
	const assignees = toAssigneeViews(members);

	const tasksByColumn = new Map(record.columns.map((entry) => [entry.id, []]));

	for (const row of taskRows) {
		tasksByColumn.get(row.columnId)?.push(toTaskView(row, now));
	}

	const archivedTasks = archivedRows.map((row) => toTaskView(row, now));

	// The header offers everything the board supports. A viewer gets the
	// same board, minus the buttons.
	const siblings = record.columns.map((entry) => ({
		id: entry.id,
		name: entry.name,
	}));

	const columnOptions = record.columns.map((entry) => ({
		id: entry.id,
		name: entry.name,
	}));

	return (
		<div className="mx-auto w-full max-w-7xl px-6 py-8">
			<header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
				<div className="flex flex-wrap items-center gap-3">
					<h1 className="text-2xl font-bold tracking-tight">{record.name}</h1>
					{record.isArchived ? <Badge tone="warning">Archived</Badge> : null}
					<Badge tone="info">{counts.tasks} tasks</Badge>
					{counts.overdue > 0 ? (
						<Badge tone="danger">{counts.overdue} overdue</Badge>
					) : null}
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<ArchivedTasks
						tasks={archivedTasks}
						labels={labels}
						assignees={assignees}
						canEdit={canEdit}
						canPurge={canPurge}
					/>
					<MemberManager
						boardId={boardId}
						members={members}
						addableUsers={addableUsers}
						canManage={canManage}
					/>
					<AddColumnButton boardId={boardId} canEdit={canEdit} />
					<AddTaskButton
						boardId={boardId}
						columns={columnOptions}
						assignees={assignees}
						canEdit={canEdit}
					/>
				</div>
			</header>

			<div className="mt-6">
				{record.columns.length === 0 ? (
					<EmptyState
						title="This board has no columns yet"
						description="Columns are the stages of work. Add one and start building the board."
						action={
							canEdit ? (
								<AddColumnButton boardId={boardId} canEdit />
							) : undefined
						}
					/>
				) : (
					<section
						className="flex gap-4 overflow-x-auto"
						aria-label="Board columns"
					>
						{record.columns.map((entry, index) => {
							const columnTasks = tasksByColumn.get(entry.id) ?? [];

							return (
								<div
									key={entry.id}
									className="flex w-72 shrink-0 flex-col gap-2 rounded-(--radius-lg) border border-(--border) bg-(--surface-raised) p-3"
								>
									<ColumnHeader
										boardId={boardId}
										columnId={entry.id}
										name={entry.name}
										color={entry.color}
										wipLimit={entry.wipLimit}
										isDone={entry.isDone}
										taskCount={columnTasks.length}
										position={index}
										columnCount={record.columns.length}
										siblings={siblings.filter(
											(entry2) => entry2.id !== entry.id,
										)}
										canEdit={canEdit}
									/>

									<ColumnTasks
										boardId={boardId}
										columnId={entry.id}
										tasks={columnTasks}
										labels={labels}
										assignees={assignees}
										canEdit={canEdit}
										canPurge={canPurge}
									/>
								</div>
							);
						})}
					</section>
				)}
			</div>

			{record.columns.length === 0 && canEdit ? (
				<div className="mt-4 flex flex-col items-center gap-2 text-(--text-muted)">
					<Wrench className="size-5" aria-hidden="true" />
					<AddColumnButton boardId={boardId} canEdit />
				</div>
			) : null}
		</div>
	);
}
