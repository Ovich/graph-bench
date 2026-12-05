// Activity (see-graph#D27, prototype v17's console): a line when closed; open, its rows: time, who, the line, its effect.
import type { ActivityRow } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { isTextField } from "../lib/text-field";

const ACTIVITY_KEY = "a";

const timeOf = (iso: string) =>
	new Date(iso).toLocaleTimeString([], { hour12: false });

/** What a row did to the page: an act moves a following page; a mark is set or cleared (see-graph#D28). */
function effectOf(row: ActivityRow, newSeen: Record<string, true>): string {
	const moved = row.act ? "the page goes here" : "";
	// A `new` the person already saw is no mark, as the sidebar shows it (v4-F14).
	const seenNew =
		row.mark === "new" &&
		row.graphId !== undefined &&
		newSeen[row.graphId] === true;
	const withYou = row.experiment?.withYou ? "Experiments marked" : "";
	const marked =
		row.mark === undefined || seenNew
			? ""
			: row.mark === null
				? "mark cleared"
				: `marked ${row.mark}`;
	return [moved, marked, withYou].filter(Boolean).join(" · ");
}

/** How a row of each kind reads, decided once by its kind (c1-F23): who wrote it and how its line is shown. */
const lookByKind: Record<
	ActivityRow["kind"],
	{
		who: string;
		whoClass: string;
		line: (row: ActivityRow) => string;
		result: (row: ActivityRow) => string;
	}
> = {
	// A verb row: the command the agent ran, its result the effect (v4-F16, prototype v17's Activity).
	verb: {
		who: "agent",
		whoClass: "ag",
		line: (row) => `$ ${row.command ?? "gbench"}`,
		result: (row) => row.text,
	},
	event: {
		who: "bench",
		whoClass: "ag bench",
		line: (row) => row.text,
		result: () => "",
	},
};

/** The page's own Pause and Continue are the person's, written as events (experiments#D21, #D23); the CLI's `--continue` is a verb, the agent's. */
const byThePerson = (row: ActivityRow): boolean =>
	row.kind === "event" &&
	(row.experiment?.act === "pause" || row.experiment?.act === "continue");

export function ActivityPanel(props: {
	rows: ActivityRow[];
	newSeen: Record<string, true>;
}) {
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
					{props.rows.map((row) => {
						const look = lookByKind[row.kind];
						return (
							<div
								key={row.seq}
								className={`cl ${row.kind}${row.act ? " act" : ""}${row === last ? " last" : ""}`}
								data-act={row.act}
							>
								<span className="p">{timeOf(row.at)}</span>
								<span className={look.whoClass}>
									{byThePerson(row) ? "you" : look.who}
								</span>
								<span className="line">{look.line(row)}</span>
								<span className="eff">
									{[look.result(row), effectOf(row, props.newSeen)]
										.filter(Boolean)
										.join(" · ")}
								</span>
							</div>
						);
					})}
				</div>
			)}
		</footer>
	);
}
