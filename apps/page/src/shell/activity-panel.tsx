// Activity (see-graph#D27, prototype v17's console): a line when closed; open, its rows: time, who, the line, its effect.
import type { ActivityRow } from "@graph-bench/contracts";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ACTIVITY_KEY } from "../attention";
import { countOf } from "../lib/amount-words";
import { localTimeOf } from "../lib/local-time";
import { isTextField } from "../lib/text-field";

const timeOf = (iso: string) => localTimeOf(iso);

/** `--asked '…' --answer '…'`: the act records a question with the person's answer, so it is not an open one. */
const ANSWERED = /--asked\s+(['"])(.+?)\1\s+--answer\s+(['"])(.+?)\3/;

/** What a row says, in one line: an answered question with its answer. */
function wordsOf(row: ActivityRow): string {
	const answered = row.command && ANSWERED.exec(row.command);
	return answered
		? `you answered “${answered[4]}” to: ${answered[2]}`
		: row.text;
}

/**
 * What an act left on its graph's mark, said once (see-graph#D28, experience-fixes#D16): the last mark its rows set;
 * a mark set and cleared within the act is none. A `new` the person already saw is no mark, as the sidebar shows it (v4-F14).
 */
function markLeftBy(
	rows: ActivityRow[],
	newSeen: Record<string, true>,
): string {
	let left = "";
	let setHere = false;
	for (const row of rows) {
		if (row.mark === undefined) continue;
		if (row.mark === null) {
			left = setHere ? "" : "mark cleared";
			continue;
		}
		const seenNew =
			row.mark === "new" &&
			row.graphId !== undefined &&
			newSeen[row.graphId] === true;
		left = seenNew ? "" : `marked ${row.mark}`;
		setHere = true;
	}
	return left;
}

/** The line's outcome, once: its command's result, the mark the act left, the Experiments entry it marked (v2-F2). */
function outcomeOf(line: ActivityLine, newSeen: Record<string, true>): string {
	const withYou = line.alike.some((row) => row.experiment?.withYou)
		? "Experiments marked"
		: "";
	return [
		lookByKind[line.row.kind].result(line.row),
		markLeftBy(line.alike, newSeen),
		withYou,
	]
		.filter(Boolean)
		.join(" · ");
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
		result: wordsOf,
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

/** One line per act: a run's rows read as one line, and the bench's same event in the same second (one per graph of a server) too (experience-fixes#D16). */
function linesOf(rows: ActivityRow[]): ActivityLine[] {
	const lines: ActivityLine[] = [];
	for (const row of rows) {
		const previous = lines.at(-1);
		if (previous && isSameAct(previous, row)) {
			previous.alike.push(row);
			// The agent's own line speaks for the act; else the newest event (v2-F2).
			if (row.kind === "verb" || previous.row.kind !== "verb")
				previous.row = row;
		} else lines.push({ row, alike: [row] });
	}
	return lines;
}

/**
 * One act: an attach's per-graph rows and its verb, rows of one run (its start, its end, the agent's command), or the same event in the same second (v2-F2, v2-X4).
 * A line holds one command: a later verb on the same run (`show <run>/0001`) is its own act, never the run's (v2-F10).
 */
function isSameAct(line: ActivityLine, row: ActivityRow): boolean {
	const first = line.alike[0];
	if (!first) return false;
	const hasCommand = line.alike.some((each) => each.kind === "verb");
	if (row.kind === "verb" && hasCommand) return false;
	// An attach's per-graph rows are said by the verb row that follows them: one line, the verb's (v2-F2 (b)).
	if (first.saidByVerb)
		return !hasCommand && (row.kind === "verb" || row.saidByVerb === true);
	if (row.run !== undefined)
		return first.run === row.run && first.graphId === row.graphId;
	return (
		row.kind === "event" &&
		first.kind === "event" &&
		first.run === undefined &&
		first.text === row.text &&
		first.at.slice(0, 19) === row.at.slice(0, 19)
	);
}

export function ActivityPanel(props: {
	rows: ActivityRow[];
	newSeen: Record<string, true>;
	onOpenExperiment: (id: string) => void;
	/** The place shown, or the field that goes to another. */
	address: ReactNode;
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
		<footer
			className={open ? "con open" : "con"}
			data-testid="activity"
			data-component="activity-bar"
		>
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
				{!open && last?.experiment ? (
					<button
						type="button"
						className="lastcmd"
						title={`open ${last.experiment.id}`}
						data-testid="activity-last"
						onClick={() =>
							last.experiment && props.onOpenExperiment(last.experiment.id)
						}
					>
						<b>{last.experiment.id}</b> {wordsOf(last)}
					</button>
				) : (
					<span className="lastcmd" data-testid="activity-last">
						{open ? countOf(lines.length, "line") : last ? wordsOf(last) : ""}
					</span>
				)}
				{props.address}
				<span className="keys" data-testid="key-hints">
					<kbd>g</kbd> graphs <kbd>/</kbd> address <kbd>a</kbd> activity
				</span>
			</div>
			{open && (
				<div className="ls" ref={list} data-testid="activity-rows">
					{lines.map((line) => {
						const { row, alike } = line;
						const look = lookByKind[row.kind];
						// The page's move is the line's accent, never words in its outcome (v2-F2).
						const moves = alike.some((each) => each.act);
						const experiment = row.experiment?.id;
						const Line = experiment ? "button" : "div";
						return (
							<Line
								key={row.seq}
								{...(experiment && {
									type: "button",
									onClick: () => props.onOpenExperiment(experiment),
								})}
								className={`cl ${row.kind}${moves ? " act" : ""}${last && alike.includes(last) ? " last" : ""}`}
								data-act={moves}
							>
								<span className="p">{timeOf(row.at)}</span>
								<span className={look.whoClass}>
									{byThePerson(row) ? "you" : look.who}
								</span>
								<span className="line">{look.line(row)}</span>
								<span className="eff">{outcomeOf(line, props.newSeen)}</span>
							</Line>
						);
					})}
				</div>
			)}
		</footer>
	);
}
