// The Runs page with no run to list: what is asked for and has none, and the one press that shows some. Never gone to
// unasked.
import type { RangeAnswer } from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import {
	dayRangeOf,
	isGoingOn,
	rangeReaching,
	rangeWordsOf,
	type TimeRange,
} from "../runs";
import type { RunsAsked } from "./history-place";

/** `today`, `in the last 5 minutes`, `in 24 Dec 14:00 – 15:30`: a time within a sentence. */
function inTimeWords(range: TimeRange, now: Date): string {
	if ("lastMinutes" in range)
		return `in the ${rangeWordsOf(range, now).toLowerCase()}`;
	if (!("when" in range)) return `in ${rangeWordsOf(range, now)}`;
	switch (range.when) {
		case "today":
		case "yesterday":
			return range.when;
		case "last-7-days":
			return "in the last 7 days";
		case "everything":
			return "at any time";
		default: {
			const unknown: never = range.when;
			throw new Error(`an unknown range: ${String(unknown)}`);
		}
	}
}

export function NothingToShow(props: {
	asked: RunsAsked;
	answer: Pick<RangeAnswer<never>, "newest">;
	/** A thread told from the others by its id's beginning. */
	threadWord: (threadId: string) => string;
	/** The bench holds runs, whenever they were. */
	hasRuns: boolean;
	hasGraphs: boolean;
	isAppRunning: boolean;
	onAsked: (asked: RunsAsked) => void;
}) {
	const { asked, answer } = props;
	const now = new Date();
	const when = inTimeWords(asked.range, now);
	if (!props.hasRuns)
		return (
			<div
				className="empty"
				data-testid="no-run-yet"
				data-component="empty-state"
			>
				{props.isAppRunning
					? "No run yet. Your app is running: use it, or ask your agent to."
					: props.hasGraphs
						? "No run yet. Ask your agent to run your graph."
						: "No run yet, and no graph is attached. Ask your agent to attach your graph and run it."}
			</div>
		);
	if (asked.graphs.length > 0 || asked.thread)
		return (
			<div className="empty" data-testid="nothing-kept">
				No run
				{asked.graphs.length > 0 && ` of ${asked.graphs.join(" or ")}`}
				{asked.thread && ` on thread ${props.threadWord(asked.thread)}`} {when}.
				<button
					type="button"
					className="empty-go"
					data-testid="keep-all"
					onClick={() => props.onAsked({ range: asked.range, graphs: [] })}
				>
					Show every run {when}
				</button>
			</div>
		);
	const { newest } = answer;
	const day = newest && dayRangeOf(newest.from, now);
	const ago = newest
		? Math.ceil((now.getTime() - Date.parse(newest.at)) / 60_000)
		: 0;
	const reaching = newest && rangeReaching(newest.at, asked.range, now);
	/** A little further back is enough. */
	const reach = reaching && "lastMinutes" in reaching ? reaching : undefined;
	return (
		<div className="empty" data-testid="nothing-in-range">
			No run {when}.
			{isGoingOn(asked.range) && " Ask your agent to run your graph."}
			{reach && (
				<>
					{" "}
					The last one began {countOf(ago, "minute")} ago.
					<button
						type="button"
						className="empty-go"
						data-testid="show-last-run"
						onClick={() => props.onAsked({ range: reach, graphs: [] })}
					>
						Show the {rangeWordsOf(reach, now).toLowerCase()}
					</button>
				</>
			)}
			{!reach && newest && day && (
				<>
					{" "}
					The newest day with runs is {rangeWordsOf(day, now)}, with{" "}
					{countOf(newest.runs, "run")}.
					<button
						type="button"
						className="empty-go"
						data-testid="show-newest-day"
						onClick={() => props.onAsked({ range: day, graphs: [] })}
					>
						Show {rangeWordsOf(day, now)}
					</button>
				</>
			)}
		</div>
	);
}
