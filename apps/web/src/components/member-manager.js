"use client";

import { ROLES } from "@kanban/config";
import { Avatar, Badge, Button, Dialog, Field, Select } from "@kanban/ui";
import { Trash2, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import {
	addBoardMember,
	changeBoardMemberRole,
	removeBoardMember,
} from "@/app/actions/members";

/**
 * The board member manager.
 *
 * A board has two levels of membership. Most people reach a board through
 * the project and inherit the role they hold there. A board override sets
 * a role for one board only, and it may lower a role as well as raise it -
 * so a project owner can hand one colleague a single board without opening
 * the whole project up.
 *
 * This component is the UI for that. It shows the effective role of
 * everyone who can reach the board, says where the role came from, and lets
 * an owner add a person, change their role or drop the override.
 *
 * The controls are only shown to owners. That is convenience, not security:
 * the server checks `member:manage` on every one of the three actions.
 */

/**
 * The human-readable meaning of a role.
 *
 * @param {"VIEWER" | "EDITOR" | "OWNER"} role
 * @returns {string}
 */
function describeRole(role) {
	if (role === "OWNER") {
		return "Can manage the board, its members and its settings.";
	}

	if (role === "EDITOR") {
		return "Can add and change tasks, columns and labels.";
	}

	return "Can see the board but not change it.";
}

/**
 * Where a member's role comes from.
 *
 * @param {"board" | "project" | "owner"} source
 * @returns {string}
 */
function describeSource(source) {
	if (source === "board") {
		return "Set on this board";
	}

	if (source === "owner") {
		return "Project owner";
	}

	return "Inherited from the project";
}

/**
 * The badge tone for a role.
 *
 * @param {"VIEWER" | "EDITOR" | "OWNER"} role
 * @returns {"neutral" | "info" | "success"}
 */
function toneForRole(role) {
	if (role === "OWNER") {
		return "success";
	}

	if (role === "EDITOR") {
		return "info";
	}

	return "neutral";
}

/**
 * The board member manager.
 *
 * @param {Object} props
 * @param {string} props.boardId
 * @param {Array<{
 *   user: { id: string, name: string, email: string, avatarColor: string },
 *   role: "VIEWER" | "EDITOR" | "OWNER",
 *   source: "board" | "project" | "owner",
 *   override: "VIEWER" | "EDITOR" | "OWNER" | null
 * }>} props.members - Everyone who can reach the board, with their
 *   effective role
 * @param {Array<{ id: string, name: string, email: string }>} props.addableUsers -
 *   The users who are not on the board yet
 * @param {boolean} props.canManage - Whether the current user is an owner
 */
export function MemberManager({ boardId, members, addableUsers, canManage }) {
	const [isOpen, setIsOpen] = useState(false);
	const [isAdding, setIsAdding] = useState(false);
	const [isPending, startTransition] = useTransition();
	const [error, setError] = useState(null);
	// The role picked for a new member. It is separate from the role of an
	// existing member, because the two forms are used at different times.
	const [newRole, setNewRole] = useState("VIEWER");
	// The role of each member, kept in local state so the select shows the
	// new value straight away. The server is the authority and a refresh
	// replaces this state with what it returns, but waiting for the refresh
	// would make the select snap back to the old value.
	const [roles, setRoles] = useState(() =>
		Object.fromEntries(members.map((member) => [member.user.id, member.role])),
	);
	const router = useRouter();

	// The server is the authority on every role. When the page is refreshed
	// the props carry what the server resolved, and that has to replace the
	// local values - otherwise removing a board override would leave the
	// select showing the role that was just taken away.
	//
	// The local value only exists so that a change is visible before the
	// refresh lands. It is short-lived: the effect below replaces it with
	// whatever the server resolved as soon as the new props arrive.
	useEffect(() => {
		const next = {};

		for (const member of members) {
			next[member.user.id] = member.role;
		}

		setRoles(next);
	}, [members]);

	// The owner of the board cannot be removed by anybody, including
	// themselves: the board would be left without an owner.
	const isRemovable = (member) => member.source !== "owner";

	/**
	 * The role to show for a member: the local value when there is one,
	 * otherwise the role the server resolved.
	 *
	 * @param {{ user: { id: string }, role: "VIEWER" | "EDITOR" | "OWNER" }} member
	 * @returns {"VIEWER" | "EDITOR" | "OWNER"}
	 */
	function roleOf(member) {
		return roles[member.user.id] ?? member.role;
	}

	/**
	 * @param {React.FormEvent<HTMLFormElement>} event
	 */
	function handleAdd(event) {
		event.preventDefault();

		const form = new FormData(event.currentTarget);
		const userId = String(form.get("userId") ?? "");
		const role = String(form.get("role") ?? "VIEWER");

		setError(null);

		startTransition(async () => {
			const result = await addBoardMember({ boardId, userId, role });

			if (!result.ok) {
				setError(result.error.message);
				return;
			}

			setIsAdding(false);
			setNewRole("VIEWER");
			router.refresh();
		});
	}

	/**
	 * @param {string} userId
	 * @param {"VIEWER" | "EDITOR" | "OWNER"} role
	 */
	function handleRoleChange(userId, role) {
		setError(null);

		// The new value is shown straight away. If the server refuses the
		// change, the local value is dropped and the next render falls back
		// to the role the server resolved.
		setRoles((current) => ({ ...current, [userId]: role }));

		startTransition(async () => {
			const result = await changeBoardMemberRole({ boardId, userId, role });

			if (!result.ok) {
				setError(result.error.message);
				setRoles((current) => ({ ...current, [userId]: undefined }));
				return;
			}

			router.refresh();
		});
	}

	/**
	 * @param {string} userId
	 */
	function handleRemove(userId) {
		setError(null);

		startTransition(async () => {
			const result = await removeBoardMember({ boardId, userId });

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
				<Users className="size-4" aria-hidden="true" />
				Members
				<span className="text-(--text-muted)">{members.length}</span>
			</Button>

			<Dialog
				open={isOpen}
				onClose={() => setIsOpen(false)}
				title="Board members"
				description="Everyone who can reach this board, and the role they hold on it."
				size="lg"
			>
				<div className="flex flex-col gap-4">
					{error ? (
						<p className="text-xs text-(--danger)" role="alert">
							{error}
						</p>
					) : null}

					<ul className="flex flex-col divide-y divide-(--border)">
						{members.map((member) => (
							<li
								key={member.user.id}
								className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
							>
								<Avatar
									name={member.user.name}
									color={member.user.avatarColor}
									size="md"
								/>

								<div className="min-w-0 flex-1">
									<p className="truncate text-sm font-semibold text-(--text)">
										{member.user.name}
									</p>
									<p className="truncate text-xs text-(--text-muted)">
										{member.user.email} · {describeSource(member.source)}
									</p>
								</div>

								{member.source === "board" ? (
									<Badge tone="info">Override</Badge>
								) : null}

								{canManage ? (
									<>
										<label
											className="sr-only"
											htmlFor={`member-role-${member.user.id}`}
										>
											Role for {member.user.name}
										</label>
										<Select
											id={`member-role-${member.user.id}`}
											value={roleOf(member)}
											disabled={isPending}
											className="w-32"
											onChange={(event) =>
												handleRoleChange(member.user.id, event.target.value)
											}
										>
											{ROLES.map((role) => (
												<option key={role} value={role}>
													{role}
												</option>
											))}
										</Select>

										{isRemovable(member) ? (
											<button
												type="button"
												onClick={() => handleRemove(member.user.id)}
												disabled={isPending}
												aria-label={`Remove ${member.user.name} from this board`}
												title={
													member.source === "project"
														? `Removes the board override. ${member.user.name} keeps the role they hold on the project.`
														: `Removes ${member.user.name} from this board.`
												}
												className="rounded-(--radius) p-1.5 text-(--text-muted) cursor-pointer hover:bg-(--danger-soft) hover:text-(--danger) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) disabled:opacity-40"
											>
												<Trash2 className="size-4" aria-hidden="true" />
											</button>
										) : null}
									</>
								) : (
									<Badge tone={toneForRole(roleOf(member))}>
										{roleOf(member)}
									</Badge>
								)}
							</li>
						))}
					</ul>

					{canManage ? (
						<div className="border-t border-(--border) pt-4">
							{isAdding ? (
								<form onSubmit={handleAdd} className="flex flex-col gap-3">
									<Field label="Add someone" htmlFor="member-user">
										<Select
											id="member-user"
											name="userId"
											required
											autoFocus
											defaultValue=""
										>
											<option value="" disabled>
												Choose a person
											</option>
											{addableUsers.map((candidate) => (
												<option key={candidate.id} value={candidate.id}>
													{candidate.name} ({candidate.email})
												</option>
											))}
										</Select>
									</Field>

									<Field
										label="Role on this board"
										htmlFor="member-new-role"
										hint={describeRole(newRole)}
									>
										<Select
											id="member-new-role"
											name="role"
											value={newRole}
											onChange={(event) => setNewRole(event.target.value)}
										>
											{ROLES.map((role) => (
												<option key={role} value={role}>
													{role}
												</option>
											))}
										</Select>
									</Field>

									<div className="flex gap-2">
										<Button type="submit" disabled={isPending}>
											{isPending ? "Adding..." : "Add member"}
										</Button>
										<Button
											type="button"
											variant="secondary"
											onClick={() => {
												setIsAdding(false);
												setNewRole("VIEWER");
											}}
											disabled={isPending}
										>
											Cancel
										</Button>
									</div>
								</form>
							) : (
								<Button
									variant="secondary"
									size="sm"
									onClick={() => setIsAdding(true)}
									disabled={addableUsers.length === 0}
								>
									<UserPlus className="size-4" aria-hidden="true" />
									Add member
								</Button>
							)}
						</div>
					) : null}
				</div>
			</Dialog>
		</>
	);
}
