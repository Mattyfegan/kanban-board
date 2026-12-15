import {
	DUE_BUCKETS,
	facetCounts,
	isFiltering,
	matchesFilters,
	PRIORITIES,
	sortTasks,
} from "@kanban/config";
import { board, member, stats, task } from "@kanban/db";
import { Badge, EmptyState } from "@kanban/ui";
import { Wrench } from "lucide-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AddTaskButton } from "@/components/add-task-button";
import { ArchivedTasks } from "@/components/archived-tasks";
import { BoardDnd } from "@/components/board-dnd";
import { BoardFilters } from "@/components/board-filters";
import { AddColumnButton } from "@/components/column-header";
import { MemberManager } from "@/components/member-manager";
import { parseBoardView, toTaskFilters } from "@/lib/board-view";
import { getCurrentRole, getCurrentUser } from "@/lib/session";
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
 * The filter bar writes its state into the query string, so the view is
 * decided here rather than in the browser: the URL is parsed, the board's
 * tasks are filtered and sorted against one clock, and the counts beside
 * every filter option are computed from the same list. A filtered board is
 * therefore a link, and a reload lands on the same cards.
 *
 * @param {Object} props
 * @param {Promise<{ boardId: string }>} props.params
 * @param {Promise<Record<string, string | string[] | undefined>>} props.searchParams
 */
export default async function BoardPage({ params, searchParams }) {
	await connection();

	const { boardId } = await params;
	const view = parseBoardView(await searchParams);
	const current = await getCurrentUser();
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

	const [boardCounts, taskRows, archivedRows, members] = await Promise.all([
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

	// The board's tasks, once, before either the filter or the sort touches
	// them: the counts beside the filter options have to be computed from
	// everything the board holds, not only from what is currently shown.
	const allTasks = taskRows.map((row) => toTaskView(row, now));
	const filters = toTaskFilters(view, current?.id ?? null);
	const filtering = isFiltering(view);
	const visible = allTasks.filter((entry) => matchesFilters(entry, filters));

	const counts = facetCounts(allTasks, filters, {
		assignee: assignees.map((person) => person.id),
		priority: PRIORITIES,
		due: DUE_BUCKETS,
		label: labels.map((label) => label.id),
	});

	const visibleByColumn = new Map(
		record.columns.map((entry) => [entry.id, []]),
	);
	const totalsByColumn = new Map(record.columns.map((entry) => [entry.id, 0]));

	for (const entry of allTasks) {
		totalsByColumn.set(
			entry.columnId,
			(totalsByColumn.get(entry.columnId) ?? 0) + 1,
		);
	}

	for (const entry of visible) {
		visibleByColumn.get(entry.columnId)?.push(entry);
	}

	const archivedTasks = archivedRows.map((row) => toTaskView(row, now));

	// The board itself, in one structure: each column carries its cards in
	// display order. Everything downstream - the render, the optimistic
	// reorder, the commit - reads the same shape.
	//
	// `totalCount` is what the column actually holds, while `tasks` is what
	// the filter let through. The work-in-progress warning has to be about
	// the real workload, or a filter could hide a column that is over its
	// limit.
	const columns = record.columns.map((entry) => ({
		...entry,
		totalCount: totalsByColumn.get(entry.id) ?? 0,
		tasks: sortTasks(visibleByColumn.get(entry.id) ?? [], view.sort),
	}));

	// Dragging a card is a manual-order operation. Under a filter the index a
	// drop lands at is an index into the visible list, not into the column,
	// and under a sort the order the user sees is not the order stored - so
	// both switch dragging off rather than write a position that would mean
	// something else.
	const canReorderTasks = canEdit && !filtering && view.sort === "MANUAL";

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
					<Badge tone="info">{boardCounts.tasks} tasks</Badge>
					{boardCounts.overdue > 0 ? (
						<Badge tone="danger">{boardCounts.overdue} overdue</Badge>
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
				{columns.length === 0 ? (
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
					<>
						<BoardFilters
							view={view}
							assignees={assignees}
							labels={labels}
							counts={counts}
							matching={visible.length}
							total={allTasks.length}
							currentUserId={current?.id ?? null}
							canEdit={canEdit}
							reorderingDisabled={!canReorderTasks}
						/>

						<div className="mt-4">
							<BoardDnd
								boardId={boardId}
								columns={columns}
								labels={labels}
								assignees={assignees}
								canEdit={canEdit}
								canPurge={canPurge}
								canReorderTasks={canReorderTasks}
								isFiltered={filtering}
							/>
						</div>
					</>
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
