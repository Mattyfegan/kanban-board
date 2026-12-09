"use client";

import { cn } from "@kanban/ui";
import { X } from "lucide-react";
import { useEffect } from "react";

/**
 * A transient message, for the moments where the server has just refused
 * something the UI already showed as done.
 *
 * It is deliberately small and it dismisses itself: a rejected move needs
 * to be seen, not acknowledged. The message is announced because the
 * element carries `role="alert"`, which is the point - the card has
 * already jumped back by the time the words appear.
 *
 * @param {Object} props
 * @param {string | null} props.message - The message, or null for nothing
 * @param {"danger" | "neutral"} [props.tone]
 * @param {() => void} props.onDismiss
 */
export function Toast({ message, tone = "danger", onDismiss }) {
	useEffect(() => {
		if (!message) {
			return undefined;
		}

		const timer = setTimeout(onDismiss, 6000);

		return () => clearTimeout(timer);
	}, [message, onDismiss]);

	if (!message) {
		return null;
	}

	return (
		<div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
			<div
				role="alert"
				className={cn(
					"pointer-events-auto flex max-w-md items-start gap-3 rounded-(--radius-lg) border px-4 py-3 text-sm shadow-(--shadow-md)",
					tone === "danger"
						? "border-(--danger-border) bg-(--danger-soft) text-(--danger)"
						: "border-(--border) bg-(--surface-raised) text-(--text)",
				)}
			>
				<span>{message}</span>
				<button
					type="button"
					onClick={onDismiss}
					aria-label="Dismiss this message"
					className="ml-auto rounded-(--radius) p-0.5 text-(--text-muted) hover:text-(--text) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
				>
					<X className="size-4" aria-hidden="true" />
				</button>
			</div>
		</div>
	);
}
