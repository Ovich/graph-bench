// The run summary strip (see-graph#D27): status, duration, started by; calls counted (calls#D15); its cost and cache share (cost-cache#D21).
import {
	type CallRow,
	type NestedIn,
	noCallWordsOf,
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
import { MISSING, percentOf } from "../lib/amount-words";
import { localTimeOf } from "../lib/local-time";
import {
	CodeOf,
	costWordsOf,
	isStarterKnown,
	runOriginOf,
	runTimeWords,
	standingOf,
	startedWordOf,
} from "../runs";

/** `failedCalls`: the run's model calls that failed, named here; the strip's cost says "failed" when all did (V4-4). */
export function SummaryStrip(props: {
	run: RunDetail;
	failedCalls: CallRow[];
	/** How many of its model calls have no price. */
	notPriced?: number;
	onOpenCall: (number: string) => void;
	/** The channels the run changed, from its State reading; absent while it is read. */
	channelsChanged?: string[];
	/** Cache shows the read share in its own figures (prototype `cache-stats`): the strip leaves it out there. */
	withoutCacheShare?: boolean;
	/** L-6: opens the run a nested run is nested in, at its call. */
	onOpenRun?: OpenRun;
}) {
	const { run } = props;
	const stopFlag = stopFlagWordsOf(run);
	const notAllExact = notAllExactWordsOf(run.captureCounts);
	const status = shownStatusOf(run);
	// none kept, which is not none made
	const isUnknown = run.calls === 0 && run.callsFrom !== "stream";
	const cost = costWordsOf({
		calls: run.calls,
		cost: run.cost ?? null,
		notPriced: props.notPriced ?? 0,
	});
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
					{standingOf(status).words}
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
					{run.threadId.slice(0, 8) || MISSING}
				</b>
			</span>
			<span>
				<i>started</i>
				<b data-testid="run-started">{localTimeOf(run.startedAt)}</b>
			</span>
			<span>
				<i>duration</i>
				<b>{runTimeWords({ ...run, status }, Date.now())}</b>
			</span>
			<span>
				<i>started by</i>
				<b data-testid="started-by">
					{run.nestedIn && props.onOpenRun ? (
						<NestedInLink nestedIn={run.nestedIn} onOpenRun={props.onOpenRun} />
					) : isStarterKnown(run) ? (
						runOriginOf(run)
					) : (
						MISSING
					)}
				</b>
			</span>
			{run.code && (
				<span>
					<i>code</i>
					<b>
						<CodeOf code={run.code} />
					</b>
				</span>
			)}
			<span>
				<i>calls</i>
				<b data-testid="run-calls">
					{isUnknown ? noCallWordsOf(run) : run.calls}
				</b>
				{run.readFromState && (
					<small data-testid="calls-read-from-state">
						{run.readFromState.after && `after ${run.readFromState.after} `}read
						from its state: the bench was down while it ran
					</small>
				)}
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
						title="calls whose answer did not end normally"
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
					) : isUnknown ? (
						MISSING
					) : typeof run.cost === "number" && run.calls > 0 ? (
						<span title={cost.title}>{cost.shown}</span>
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
			{(run.error || status === "error") && (
				<span className="err-text">
					<i>error</i>
					{run.error ? <code>{run.error}</code> : "no error text was kept"}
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
