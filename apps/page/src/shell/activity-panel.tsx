// Activity (see-graph#D27, prototype v17's console): a line when closed; open, its rows: time, who, the line, its effect.
import type { ActivityRow } from "@graph-bench/contracts";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
	ACTIVITY_KEY,
	NEWEST_ACT_KEY,
	type PageAddress,
	placeOf,
} from "../attention";
import { countOf } from "../lib/amount-words";
import { localTimeOf } from "../lib/local-time";
import { isPageKey } from "../lib/page-key";
import { Pulse } from "../lib/pulse";
import { useCalm } from "./use-calm";
import { FOLD_RAIL_KEY } from "./use-rail-folded";

const timeOf = (iso: string) => localTimeOf(iso);

/** `--asked '…' --answer '…'`: the act records a question with the human's answer, so it is not an open one. */
const ANSWERED = /--asked\s+(['"])(.+?)\1\s+--answer\s+(['"])(.+?)\3/;

/** The words without the experiment's address they start with, when it already stands before them. */
const withoutLead = (words: string, lead: string | undefined) =>
	lead && words.startsWith(`${lead} `)
		? words.slice(lead.length).trimStart()
		: words;

/** What a row says, in one line: an answered question with its answer. */
function wordsOf(row: ActivityRow): string {
	const answered = row.command && ANSWERED.exec(row.command);
	return answered
		? `you answered “${answered[4]}” to: ${answered[2]}`
		: row.text;
}

/**
 * What an act left on its graph's mark, said once (see-graph#D28, experience-fixes#D16): the last mark its rows set;
 * a mark set and cleared within the act is none. A `new` the human already saw is no mark, as the sidebar shows it (v4-F14).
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
	const needsHuman = line.alike.some((row) => row.experiment?.needsHuman)
		? "Experiments marked"
		: "";
	return [
		lookByKind[line.row.kind].result(line.row),
		markLeftBy(line.alike, newSeen),
		needsHuman,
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

/** The page's own Pause and Continue are the human's, written as events (experiments#D21, #D23); the CLI's `--continue` is a verb, the agent's. */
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
	if (isSameWork(line.row, row)) return true;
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

const verbOf = (row: ActivityRow) => row.command?.split(" ")[1];
const experimentOf = (row: ActivityRow) =>
	row.experiment?.id ?? row.openExperiment;

/** The agent at one thing, act after act: the same command for the same experiment, a lab made or sent each time. */
const isSameWork = (one: ActivityRow, next: ActivityRow): boolean =>
	one.kind === "verb" &&
	next.kind === "verb" &&
	one.act &&
	next.act &&
	one.lab !== undefined &&
	next.lab !== undefined &&
	verbOf(one) === verbOf(next) &&
	experimentOf(one) === experimentOf(next);

/** `×30`, for the acts a line stands for; a line as long as the rows kept says it may be more. */
function timesOf(line: ActivityLine, rows: ActivityRow[]): string {
	const times = line.alike.filter((each) => each.kind === "verb").length;
	if (times < 2) return "";
	return `×${times}${line.alike[0] === rows[0] ? "+" : ""} `;
}

/** The foot's line stands at least this long, however fast the agent acts. */
const LINE_STANDS_MS = 2_000;

export function ActivityPanel(props: {
	rows: ActivityRow[];
	newSeen: Record<string, true>;
	/** The human goes where an act was. */
	onGo: (place: PageAddress) => void;
	/** A ring for each act the page learns of. */
	beat: number;
	stopped: boolean;
	/** The place shown, or the field that goes to another. */
	address: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const list = useRef<HTMLDivElement>(null);
	const last = props.rows[props.rows.length - 1];
	const lines = useMemo(() => linesOf(props.rows), [props.rows]);
	const newest = useCalm(lines.at(-1), LINE_STANDS_MS);
	const place = newest && placeOf(newest.row);
	const go = useRef<() => void>(() => undefined);
	go.current = () => place && props.onGo(place);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.defaultPrevented || !isPageKey(event)) return;
			if (event.key === ACTIVITY_KEY) setOpen((was) => !was);
			if (event.key === NEWEST_ACT_KEY) go.current();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
	// the open list keeps its end in sight, unless the human scrolled up to read
	const atEnd = useRef(true);
	// biome-ignore lint/correctness/useExhaustiveDependencies: at each new row.
	useEffect(() => {
		if (!open) atEnd.current = true;
		else if (atEnd.current)
			list.current?.scrollTo({ top: list.current.scrollHeight });
	}, [open, last?.seq]);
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
				<Pulse beat={props.beat} off={props.stopped} />
				{!open && newest && place ? (
					<button
						type="button"
						className="lastcmd"
						title={`go there (${NEWEST_ACT_KEY})`}
						data-testid="activity-last"
						onClick={() => props.onGo(place)}
					>
						{experimentOf(newest.row) && <b>{experimentOf(newest.row)}</b>}{" "}
						{timesOf(newest, props.rows)}
						{withoutLead(wordsOf(newest.row), experimentOf(newest.row))}
					</button>
				) : (
					<span className="lastcmd" data-testid="activity-last">
						{open
							? countOf(lines.length, "line")
							: newest
								? wordsOf(newest.row)
								: ""}
					</span>
				)}
				{props.address}
				<span className="keys" data-testid="key-hints">
					<span className="in-pane">
						<kbd>↑↓</kbd> in the panel <kbd>j k</kbd> in the list{" "}
					</span>
					<span className="in-list">
						<kbd>↑↓</kbd> rows{" "}
					</span>
					<kbd>g</kbd> graphs <kbd>/</kbd> <span className="finds">find</span>
					<span className="goes">address</span> <kbd>a</kbd> activity{" "}
					<kbd>{NEWEST_ACT_KEY}</kbd> newest act <kbd>{FOLD_RAIL_KEY}</kbd> menu
				</span>
			</div>
			{open && (
				<div
					className="ls"
					ref={list}
					data-testid="activity-rows"
					onScroll={({ currentTarget: at }) => {
						atEnd.current =
							at.scrollHeight - at.scrollTop - at.clientHeight < 24;
					}}
				>
					{lines.map((line) => {
						const { row, alike } = line;
						const look = lookByKind[row.kind];
						// an act is the line's accent, never words in its outcome (v2-F2)
						const isAct = alike.some((each) => each.act);
						const there = placeOf(row);
						const Line = there ? "button" : "div";
						return (
							<Line
								key={alike[0]?.seq}
								{...(there && {
									type: "button",
									onClick: () => props.onGo(there),
								})}
								className={`cl ${row.kind}${isAct ? " act" : ""}${last && alike.includes(last) ? " last" : ""}`}
								data-act={isAct}
							>
								<span className="p">{timeOf(row.at)}</span>
								<span className={look.whoClass}>
									{byThePerson(row) ? "you" : look.who}
								</span>
								<span className="line">
									{timesOf(line, props.rows)}
									{look.line(row)}
								</span>
								<span className="eff">{outcomeOf(line, props.newSeen)}</span>
							</Line>
						);
					})}
				</div>
			)}
		</footer>
	);
}
