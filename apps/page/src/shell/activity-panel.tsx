// Activity (see-graph#D27, prototype v17's console): a line when closed; open, its rows: the commands the agent typed, each
// opened on what it was answered, and what the bench did on its own.
import type { ActivityRow, AgentCommand } from "@graph-bench/contracts";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
	ACTIVITY_KEY,
	NEWEST_ACT_KEY,
	type PageAddress,
	placeOf,
} from "../attention";
import { countOf } from "../lib/amount-words";
import { LineWithLinks } from "../lib/line-with-links";
import { localTimeOf } from "../lib/local-time";
import { isPageKey } from "../lib/page-key";
import { Pulse } from "../lib/pulse";
import { useReadJson } from "../lib/use-read-json";
import { type ActivityLine, linesOf } from "./activity-lines";
import { aboutTokens, CommandRow } from "./command-row";
import { shownRowsOf } from "./command-rows";
import { useCalm } from "./use-calm";
import { FOLD_RAIL_KEY } from "./use-rail-folded";

const timeOf = (iso: string) => localTimeOf(iso);

/** What a row says, in one line. */
const wordsOf = (row: ActivityRow): string => row.text;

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

/** `×30`, for the acts a line stands for; a line as long as the rows kept says it may be more. */
function timesOf(line: ActivityLine, rows: ActivityRow[]): string {
	const times = line.alike.filter((each) => each.kind === "verb").length;
	if (times < 2) return "";
	return `×${times}${line.alike[0] === rows[0] ? "+" : ""} `;
}

/** How much the agent asked, and what it had to read for it. */
export function headOf(all: readonly AgentCommand[]): string {
	// the judging panel's are read in a context of its own
	const commands = all.filter(({ by }) => !by);
	if (commands.length === 0) return "";
	const tokens = commands.reduce((sum, each) => sum + each.tokens, 0);
	return `${countOf(commands.length, "command")}, ${aboutTokens(tokens)} tokens read by the agent`;
}

function BenchRow(props: {
	line: ActivityLine;
	isLast: boolean;
	newSeen: Record<string, true>;
	onGo: (place: PageAddress) => void;
}) {
	const { row, alike } = props.line;
	const there = placeOf(row);
	const Line = there ? "button" : "div";
	return (
		<Line
			{...(there && {
				type: "button",
				onClick: () => props.onGo(there),
			})}
			className={`cl event${props.isLast ? " last" : ""}`}
			data-act={alike.some((each) => each.act)}
		>
			<span className="p">{timeOf(row.at)}</span>
			<span className="ag bench">bench</span>
			<span className="line">
				<LineWithLinks line={row.text} />
			</span>
			<span className="eff">{markLeftBy(alike, props.newSeen)}</span>
		</Line>
	);
}

/** The foot's line stands at least this long, however fast the agent acts. */
const LINE_STANDS_MS = 2_000;

export function ActivityPanel(props: {
	rows: ActivityRow[];
	newSeen: Record<string, true>;
	/** The human goes where an act was. */
	onGo: (place: PageAddress) => void;
	/** `n`: the newest place (G-6), the newest line's when the shell knows none. */
	onGoNewest: (newestLine: PageAddress | undefined) => void;
	/** Moves with the records: the commands are read again. */
	liveSeq: number;
	/** A ring for each act the page learns of. */
	beat: number;
	stopped: boolean;
	/** The place shown, or the field that goes to another. */
	address: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const list = useRef<HTMLDivElement>(null);
	const lines = useMemo(() => linesOf(props.rows), [props.rows]);
	// asked for only while the list is open
	const reading = useReadJson<AgentCommand[]>(
		open ? "/api/commands" : undefined,
		props.liveSeq,
	);
	const commands = reading && "value" in reading ? reading.value : undefined;
	const shown = useMemo(
		() => (open && reading ? shownRowsOf(props.rows, commands ?? []) : []),
		[open, reading, commands, props.rows],
	);
	const newest = useCalm(lines.at(-1), LINE_STANDS_MS);
	const place = newest && placeOf(newest.row);
	const go = useRef<() => void>(() => undefined);
	go.current = () => props.onGoNewest(place);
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
	}, [open, shown.at(-1)?.key]);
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
						// a description of the newest act: one line, read whole in the list
						data-long=""
						title="go there"
						data-testid="activity-last"
						onClick={() => props.onGo(place)}
					>
						{timesOf(newest, props.rows)}
						{wordsOf(newest.row)}
					</button>
				) : (
					<span className="lastcmd" data-long="" data-testid="activity-last">
						{open ? headOf(commands ?? []) : newest ? wordsOf(newest.row) : ""}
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
					<kbd>{NEWEST_ACT_KEY}</kbd> newest <kbd>{FOLD_RAIL_KEY}</kbd> menu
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
					{shown.map((each, at) => {
						const isLast = at === shown.length - 1;
						return "line" in each ? (
							<BenchRow
								key={each.key}
								line={each.line}
								isLast={isLast}
								newSeen={props.newSeen}
								onGo={props.onGo}
							/>
						) : (
							<CommandRow
								key={each.key}
								of={each.command}
								time={timeOf(each.at)}
								isLast={isLast}
								onGo={props.onGo}
							/>
						);
					})}
				</div>
			)}
		</footer>
	);
}
