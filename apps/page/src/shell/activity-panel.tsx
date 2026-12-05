// Activity (see-graph#D27, prototype v17's console): a line when closed; open, its rows: time, who, the line, its effect.
import type { ActivityRow } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { countOf } from "../lib/amount-words";
import { localTimeOf } from "../lib/local-time";
import { isTextField } from "../lib/text-field";

const ACTIVITY_KEY = "a";

const timeOf = (iso: string) => localTimeOf(iso);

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

/** One line of Activity: its first row, and the rows it stands for (itself and the alike events folded into it). */
interface ActivityLine {
	row: ActivityRow;
	alike: ActivityRow[];
}

/** The bench's events that say the same in the same second (one per graph of a server) read as one line (experience-fixes#D16, v2-X4). */
function linesOf(rows: ActivityRow[]): ActivityLine[] {
	const lines: ActivityLine[] = [];
	for (const row of rows) {
		const previous = lines.at(-1);
		const sameEvent =
			previous !== undefined &&
			row.kind === "event" &&
			previous.row.kind === "event" &&
			previous.row.text === row.text &&
			previous.row.at.slice(0, 19) === row.at.slice(0, 19);
		if (sameEvent) previous.alike.push(row);
		else lines.push({ row, alike: [row] });
	}
	return lines;
}

export function ActivityPanel(props: {
	rows: ActivityRow[];
	newSeen: Record<string, true>;
}) {
	const [open, setOpen] = useState(false);
	const list = useRef<HTMLDivElement>(null);
	const last = props.rows[props.rows.length - 1];
	const lines = linesOf(props.rows);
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
					data-keeps-following
					onClick={() => setOpen((was) => !was)}
				>
					<b>Activity</b> <span className="f">{open ? "▾" : "▸"}</span>
				</button>
				<span className="lastcmd" data-testid="activity-last">
					{open ? countOf(lines.length, "line") : (last?.text ?? "")}
				</span>
				<span className="keys" data-testid="key-hints">
					<kbd>g</kbd> graphs · <kbd>/</kbd> address · <kbd>f</kbd> follow ·{" "}
					<kbd>a</kbd> activity
				</span>
			</div>
			{open && (
				<div className="ls" ref={list} data-testid="activity-rows">
					{lines.map(({ row, alike }) => {
						const look = lookByKind[row.kind];
						const effects = [
							look.result(row),
							...alike.map((each) => effectOf(each, props.newSeen)),
						];
						return (
							<div
								key={row.seq}
								className={`cl ${row.kind}${row.act ? " act" : ""}${last && alike.includes(last) ? " last" : ""}`}
								data-act={row.act}
							>
								<span className="p">{timeOf(row.at)}</span>
								<span className={look.whoClass}>
									{byThePerson(row) ? "you" : look.who}
								</span>
								<span className="line">{look.line(row)}</span>
								<span className="eff">
									{[...new Set(effects.filter(Boolean))].join(" · ")}
								</span>
							</div>
						);
					})}
				</div>
			)}
		</footer>
	);
}
