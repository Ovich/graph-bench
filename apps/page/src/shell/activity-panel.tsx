// Activity (see-graph#D27, prototype v17's console): a line when closed; open, its rows: time, who, the line, its effect.
import type { ActivityRow } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { isTextField } from "../lib/text-field";

const ACTIVITY_KEY = "a";

const timeOf = (iso: string) =>
	new Date(iso).toLocaleTimeString([], { hour12: false });

/** What a row did to the page: an act moves a following page; a mark is set or cleared (see-graph#D28). */
function effectOf(row: ActivityRow): string {
	const moved = row.act ? "the page goes here" : "";
	const marked =
		row.mark === undefined
			? ""
			: row.mark === null
				? "mark cleared"
				: `marked ${row.mark}`;
	return [moved, marked].filter(Boolean).join(" · ");
}

export function ActivityPanel(props: { rows: ActivityRow[] }) {
	const [open, setOpen] = useState(false);
	const list = useRef<HTMLDivElement>(null);
	const last = props.rows[props.rows.length - 1];
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === ACTIVITY_KEY && !isTextField(event.target))
				setOpen((was) => !was);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each new row scrolls the open list to its end.
	useEffect(() => {
		if (open) list.current?.scrollTo({ top: list.current.scrollHeight });
	}, [open, props.rows.length]);
	return (
		<footer className={open ? "con open" : "con"} data-testid="activity">
			<div className="ch">
				<button
					type="button"
					className="con-toggle"
					aria-expanded={open}
					data-testid="activity-toggle"
					onClick={() => setOpen((was) => !was)}
				>
					<b>Activity</b> <span className="f">{open ? "▾" : "▸"}</span>
				</button>
				<span className="lastcmd" data-testid="activity-last">
					{open ? `${props.rows.length} rows` : (last?.text ?? "")}
				</span>
				<span className="keys" data-testid="key-hints">
					<kbd>g</kbd> graphs · <kbd>/</kbd> address · <kbd>f</kbd> follow ·{" "}
					<kbd>a</kbd> activity
				</span>
			</div>
			{open && (
				<div className="ls" ref={list} data-testid="activity-rows">
					{props.rows.map((row) => (
						<div
							key={row.seq}
							className={`cl ${row.kind}${row.act ? " act" : ""}${row === last ? " last" : ""}`}
							data-act={row.act}
						>
							<span className="p">{timeOf(row.at)}</span>
							<span className={row.kind === "verb" ? "ag" : "ag bench"}>
								{row.kind === "verb" ? "agent" : "bench"}
							</span>
							<span className="line">
								{row.kind === "verb" ? `$ gbench · ${row.text}` : row.text}
							</span>
							<span className="eff">{effectOf(row)}</span>
						</div>
					))}
				</div>
			)}
		</footer>
	);
}
