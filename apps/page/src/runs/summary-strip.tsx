// The run summary strip (see-graph#D27): status, duration, started by; calls counted (calls#D15); its cost and cache share (cost-cache#D21).
import {
	type CallRow,
	type NestedIn,
	type RunDetail,
	shownStatusOf,
} from "@graph-bench/contracts";
import {
	CallNumbers,
	notAllExactWordsOf,
	type OpenRun,
	stopFlagWordsOf,
} from "../calls";
import { runCostWordsOf } from "../cost";
import { percentOf } from "../lib/amount-words";
import { DenseDollars } from "../lib/dense-dollars";
import { localTimeOf } from "../lib/local-time";
import { runOriginOf, startedWordOf } from "./run-origin";

/** Only a run still going says "so far" (redesign#D18); one that ended with no end time recorded has no time to say. */
const isGoing = (run: RunDetail) =>
	run.status === "running" || run.status === "pending";

/** The run's duration: how long so far while it goes, `—` when it ended and no end time was recorded. */
export function runDurationOf(run: RunDetail): string {
	if (!run.endedAt)
		return isGoing(run)
			? `${((Date.now() - new Date(run.startedAt).getTime()) / 1000).toFixed(1)} s so far`
			: "—";
	const seconds =
		(new Date(run.endedAt).getTime() - new Date(run.startedAt).getTime()) /
		1000;
	return `${seconds.toFixed(1)} s`;
}

/** `failedCalls`: the run's model calls that failed, named here; the strip's cost says "failed" when all did (V4-4). */
export function SummaryStrip(props: {
	run: RunDetail;
	failedCalls: CallRow[];
	onOpenCall: (number: string) => void;
	/** The channels the run changed, from its State reading; absent while it is read. */
	channelsChanged?: string[];
	/** Cache shows the read share in its own figures (prototype `cache-stats`): the strip leaves it out there. */
	withoutCacheShare?: boolean;
	/** Why the run has no Store tab (L-c); absent while it has one or its store is unread. */
	storeAbsence?: string;
	/** L-6: opens the run a nested run is nested in, at its call. */
	onOpenRun?: OpenRun;
}) {
	const { run } = props;
	const stopFlag = stopFlagWordsOf(run);
	const notAllExact = notAllExactWordsOf(run.captureCounts);
	const status = shownStatusOf(run);
	return (
		<div
			className="sumstrip"
			data-testid="summary-strip"
			data-component="run-header"
			data-run={run.name}
		>
			<span>
				<i>status</i>
				<b data-testid="run-status" className={`st-${status}`}>
					{status}
				</b>
				{status === "interrupted" && (
					<span className="pill thr" data-component="interrupt-pill">
						thread interrupted
					</span>
				)}
			</span>
			<span>
				<i>run</i>
				<b data-testid="run-name">{run.name}</b>
				{run.startedAtNode && (
					<span
						className="pill atnode"
						data-component="run-started-at"
						data-testid="run-started-at"
					>
						started at {run.startedAtNode}
					</span>
				)}
			</span>
			<span>
				<i>thread</i>
				<b data-testid="run-thread" title={run.threadId}>
					{run.threadId.slice(0, 8)}
				</b>
			</span>
			<span>
				<i>started</i>
				<b data-testid="run-started">{localTimeOf(run.startedAt)}</b>
			</span>
			<span>
				<i>duration</i>
				<b>{runDurationOf(run)}</b>
			</span>
			<span>
				<i>started by</i>
				<b data-testid="started-by">
					{run.nestedIn && props.onOpenRun ? (
						<NestedInLink nestedIn={run.nestedIn} onOpenRun={props.onOpenRun} />
					) : (
						runOriginOf(run)
					)}
				</b>
			</span>
			<span>
				<i>calls</i>
				<b data-testid="run-calls">{run.calls}</b>
			</span>
			{props.failedCalls.length > 0 && (
				<span>
					<i>
						{props.failedCalls.length === 1 ? "failed call" : "failed calls"}
					</i>
					<CallNumbers calls={props.failedCalls} onOpen={props.onOpenCall} />
				</span>
			)}
			{stopFlag && (
				<span>
					<i>stop</i>
					<b
						className="run-stop-flag"
						data-testid="run-stop-flag"
						title="calls whose reply did not end normally"
					>
						{stopFlag}
					</b>
				</span>
			)}
			{notAllExact && (
				<span>
					<i>calls</i>
					<b
						className="run-calls-exact"
						data-testid="run-calls-exact"
						title="calls recorded exact, of the run's model calls"
					>
						{notAllExact}
					</b>
				</span>
			)}
			<span>
				<i>cost</i>
				<b data-testid="run-cost">
					{run.cost === undefined ? (
						"—"
					) : typeof run.cost === "number" && run.calls > 0 ? (
						<DenseDollars dollars={run.cost} />
					) : (
						runCostWordsOf(run.cost, run.calls, props.failedCalls.length)
					)}
				</b>
			</span>
			{!props.withoutCacheShare && (
				<span>
					<i>cache read</i>
					<b
						data-testid="run-cache-share"
						title="cache read ÷ all input tokens (input_tokens, read and written included), over the run's model calls"
					>
						{run.readShare === null || run.readShare === undefined
							? "—"
							: `${percentOf(run.readShare)} read`}
					</b>
				</span>
			)}
			<span>
				<i>channels changed</i>
				<b data-testid="run-channels" title={props.channelsChanged?.join(", ")}>
					{props.channelsChanged === undefined
						? "…"
						: props.channelsChanged.length === 0
							? "—"
							: props.channelsChanged.slice(0, 4).join(", ")}
					{props.channelsChanged && props.channelsChanged.length > 4 && (
						<span className="f"> +{props.channelsChanged.length - 4}</span>
					)}
				</b>
			</span>
			{props.storeAbsence && (
				<span>
					<i>store</i>
					<b data-testid="run-store">{props.storeAbsence}</b>
				</span>
			)}
			{run.error && (
				<span className="err-text">
					<i>error</i>
					<code>{run.error}</code>
				</span>
			)}
		</div>
	);
}

/** L-6: a nested run's origin, the run it is nested in a way to it, at the call there it made first. */
function NestedInLink(props: { nestedIn: NestedIn; onOpenRun: OpenRun }) {
	const { nestedIn } = props;
	const call = nestedIn.call?.split("/").at(-1);
	return (
		<>
			{startedWordOf(nestedIn)}, nested in{" "}
			<button
				type="button"
				className="nested-in-link"
				data-testid="nested-in-link"
				title={
					nestedIn.call
						? `opens ${nestedIn.call}, its first call made in this run`
						: `opens ${nestedIn.graphId}/${nestedIn.name}`
				}
				onClick={() => props.onOpenRun(nestedIn.graphId, nestedIn.name, call)}
			>
				{nestedIn.graphId}/{nestedIn.name}
				{call && ` · ${call}`}
			</button>
		</>
	);
}
