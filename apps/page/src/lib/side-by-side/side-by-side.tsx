// A list or a canvas and, beside it, the one thing opened from it: the first keeps its place and its size of type, the
// side scrolls on its own. Beside the list when there is room, under it (as a browser's own tools dock) when there is not.
import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { isTextField } from "../text-field";
import "./side-by-side.css";

export function SideBySide(props: {
	children: ReactNode;
	/** What is opened; none, the first has the whole width. */
	side?: ReactNode;
	/** Changes with what is opened: the side then starts at its top. */
	sideKey?: string;
	label: string;
	/** The side's part of the width, in percent. */
	share?: number;
	onClose: () => void;
}) {
	const side = useRef<HTMLElement>(null);
	const open = props.side !== undefined;
	const latest = useRef(props.onClose);
	latest.current = props.onClose;
	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			if (isTextField(event.target)) return;
			latest.current();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another thing opened starts at its top.
	useEffect(() => {
		side.current?.scrollTo({ top: 0 });
	}, [props.sideKey]);
	return (
		<div className="splitbox">
			<div
				className={open ? "split open" : "split"}
				style={{ "--side": `${props.share ?? 44}%` } as CSSProperties}
			>
				<div className="split-list">{props.children}</div>
				{open && (
					<aside
						className="split-side"
						aria-label={props.label}
						data-component="inspector"
						data-testid="inspector"
						ref={side}
					>
						{props.side}
					</aside>
				)}
			</div>
		</div>
	);
}
