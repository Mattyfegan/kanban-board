"use client";

import {
	DUE_BUCKETS,
	dueBucketLabel,
	isFiltering,
	PRIORITIES,
	priorityLabel,
	SORT_MODES,
	sortModeLabel,
} from "@kanban/config";
import { Button, Field, Input, Select } from "@kanban/ui";
import { Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { boardHref } from "@/lib/board-view";

/**
 * The filter bar.
 *
 * Every control writes its value into the URL and the server re-renders the
 * board from it - the component holds no filter state of its own beyond the
 * text in the search box, which is debounced so a keystroke is not a
 * request.
 *
 * Each option carries the number of tasks picking it would show, counted
 * with the other filters still applied. That number is the reason the bar
 * is useful rather than decorative: it answers "what happens if I pick
 * this" before the click.
 *
 * The sort control sits beside the filters but is not one: filtering changes
 * which cards are shown, sorting changes their order, and only a filter has
 * to be cleared before a card can be dragged.
 *
 * @param {Object} props
 * @param {Object} props.view - The view parsed from the URL
 * @param {Array<{ id: string, name: string }>} props.assignees
 * @param {Array<{ id: string, name: string, color: string }>} props.labels
 * @param {{
 *   any: Record<string, number>,
 *   assignee: Record<string, number>,
 *   priority: Record<string, number>,
 *   due: Record<string, number>,
 *   label: Record<string, number>
 * }} props.counts
 * @param {number} props.matching - How many tasks the board is showing
 * @param {number} props.total - How many the board holds
 * @param {string | null} props.currentUserId
 * @param {boolean} props.canEdit - Whether the user can drag cards at all
 * @param {boolean} props.reorderingDisabled - Whether filtering or sorting
 *   is currently keeping drag and drop switched off
 */

/** How long the search box waits before it writes to the URL. */
const SEARCH_DEBOUNCE_MS = 300;

export function BoardFilters({
	view,
	assignees,
	labels,
	counts,
	matching,
	total,
	currentUserId,
	canEdit,
	reorderingDisabled,
}) {
	const router = useRouter();
	const pathname = usePathname();
	const [isPending, startTransition] = useTransition();
	const [query, setQuery] = useState(view.q);
	const inputRef = useRef(null);

	const apply = useCallback(
		(next) => {
			startTransition(() => {
				router.replace(boardHref(pathname, next), { scroll: false });
			});
		},
		[pathname, router],
	);

	// The URL is the source of truth, so a view that changes underneath the
	// input - a shared link, the clear button - has to reach it. A box that
	// is being typed in is left alone, or the sync would eat a keystroke.
	useEffect(() => {
		if (document.activeElement === inputRef.current) {
			return;
		}

		setQuery(view.q);
	}, [view.q]);

	useEffect(() => {
		if (query.trim() === view.q) {
			return;
		}

		const timer = setTimeout(() => {
			apply({ ...view, q: query.trim() || undefined });
		}, SEARCH_DEBOUNCE_MS);

		return () => clearTimeout(timer);
	}, [query, view, apply]);

	/**
	 * @param {string} facet - The view field to set
	 * @param {string} value - The chosen value, empty for "any"
	 */
	function choose(facet, value) {
		apply({ ...view, [facet]: value || undefined });
	}

	function clearFilters() {
		setQuery("");
		apply({
			...view,
			q: undefined,
			assignee: undefined,
			priority: undefined,
			due: undefined,
			label: undefined,
		});
	}

	/**
	 * @param {React.FormEvent<HTMLFormElement>} event
	 */
	function handleSearch(event) {
		event.preventDefault();
		apply({ ...view, q: query.trim() || undefined });
	}

	const count = (facet, value) => counts[facet]?.[value] ?? 0;

	// A link that names the current user by id and one that says "me" are
	// the same view, so the select shows the "Me" option for both.
	const assigneeValue =
		view.assignee === currentUserId ? "me" : (view.assignee ?? "");

	return (
		<section
			aria-label="Filter and sort"
			className="flex flex-col gap-3 rounded-(--radius-lg) border border-(--border) bg-(--surface-raised) p-3"
		>
			<div className="flex flex-wrap items-end gap-3">
				<form onSubmit={handleSearch} className="min-w-48 flex-1">
					<Field label="Search" htmlFor="board-search">
						<Input
							id="board-search"
							ref={inputRef}
							type="search"
							size="sm"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							placeholder="Search titles"
							autoComplete="off"
						/>
					</Field>
				</form>

				<Field
					label="Assignee"
					htmlFor="board-filter-assignee"
					className="w-44"
				>
					<Select
						id="board-filter-assignee"
						size="sm"
						value={assigneeValue}
						onChange={(event) => choose("assignee", event.target.value)}
					>
						<option value="">Anyone ({counts.any.assignee})</option>
						{currentUserId ? (
							<option value="me">
								Me ({count("assignee", currentUserId)})
							</option>
						) : null}
						{assignees
							.filter((person) => person.id !== currentUserId)
							.map((person) => (
								<option key={person.id} value={person.id}>
									{person.name} ({count("assignee", person.id)})
								</option>
							))}
					</Select>
				</Field>

				<Field
					label="Priority"
					htmlFor="board-filter-priority"
					className="w-40"
				>
					<Select
						id="board-filter-priority"
						size="sm"
						value={view.priority ?? ""}
						onChange={(event) => choose("priority", event.target.value)}
					>
						<option value="">Any priority ({counts.any.priority})</option>
						{[...PRIORITIES].reverse().map((priority) => (
							<option key={priority} value={priority}>
								{priorityLabel(priority)} ({count("priority", priority)})
							</option>
						))}
					</Select>
				</Field>

				<Field label="Due" htmlFor="board-filter-due" className="w-44">
					<Select
						id="board-filter-due"
						size="sm"
						value={view.due ?? ""}
						onChange={(event) => choose("due", event.target.value)}
					>
						<option value="">Any due date ({counts.any.due})</option>
						{DUE_BUCKETS.map((bucket) => (
							<option key={bucket} value={bucket}>
								{dueBucketLabel(bucket)} ({count("due", bucket)})
							</option>
						))}
					</Select>
				</Field>

				<Field label="Label" htmlFor="board-filter-label" className="w-40">
					<Select
						id="board-filter-label"
						size="sm"
						value={view.label ?? ""}
						onChange={(event) => choose("label", event.target.value)}
					>
						<option value="">Any label ({counts.any.label})</option>
						{labels.map((label) => (
							<option key={label.id} value={label.id}>
								{label.name} ({count("label", label.id)})
							</option>
						))}
					</Select>
				</Field>

				<Field label="Sort" htmlFor="board-filter-sort" className="w-40">
					<Select
						id="board-filter-sort"
						size="sm"
						value={view.sort}
						onChange={(event) => choose("sort", event.target.value)}
					>
						{SORT_MODES.map((mode) => (
							<option key={mode} value={mode}>
								{sortModeLabel(mode)}
							</option>
						))}
					</Select>
				</Field>
			</div>

			<div className="flex flex-wrap items-center justify-between gap-2">
				<p
					aria-live="polite"
					className="flex items-center gap-1.5 text-xs text-(--text-muted)"
				>
					<Search className="size-3.5" aria-hidden="true" />
					{isPending
						? "Updating the board..."
						: `Showing ${matching} of ${total} task${total === 1 ? "" : "s"}`}
				</p>

				<div className="flex flex-wrap items-center gap-2">
					{canEdit && reorderingDisabled ? (
						<p className="text-xs text-(--text-muted)">
							Dragging is off while the board is filtered or sorted.
						</p>
					) : null}

					{isFiltering(view) ? (
						<Button variant="ghost" size="sm" onClick={clearFilters}>
							<X className="size-4" aria-hidden="true" />
							Clear filters
						</Button>
					) : null}
				</div>
			</div>
		</section>
	);
}
