// The run summary strip (see-graph#D27): status, duration, started by; calls counted (calls#D15); its cost and cache share (cost-cache#D21).
import type { RunDetail } from "@graph-bench/contracts";
import { runCostWordsOf } from "../cost";
import { percentOf } from "../lib/amount-words";
import { DenseDollars } from "../lib/dense-dollars";

/** The run's duration, or how long so far while it runs. */
export function runDurationOf(run: RunDetail): string {
	// A run in progress says how long so far (v2-F12).
	if (!run.endedAt)
		return `${((Date.now() - new Date(run.startedAt).getTime()) / 1000).toFixed(1)} s so far`;
	const seconds =
		(new Date(run.endedAt).getTime() - new Date(run.startedAt).getTime()) /
		1000;
	return `${seconds.toFixed(1)} s`;
}

/** The strip's labels while the shown run is read: "…" in each value, never another run's numbers (experience-fixes#D13). */
export function SummaryStripSkeleton() {
	return (
		<div
			className="sumstrip"
			data-testid="summary-strip-skeleton"
			data-component="run-header"
		>
			{["status", "duration", "started by", "calls", "cost", "cache"].map(
				(label) => (
					<span key={label}>
						<i>{label}</i>
						<b>…</b>
					</span>
				),
			)}
		</div>
	);
}

/** `failedCalls`: the run's model calls that failed, from its rows; the strip's cost says "failed" when all did (V4-4). */
export function SummaryStrip(props: { run: RunDetail; failedCalls?: number }) {
	const { run } = props;
	const status =
		run.threadStatus === "interrupted" ? "interrupted" : run.status;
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
						waiting on a resume
					</span>
				)}
			</span>
			<span>
				<i>duration</i>
				<b>{runDurationOf(run)}</b>
			</span>
			<span>
				<i>started by</i>
				<b data-testid="started-by">
					{run.byBench ? "graph-bench" : run.startedBy}
				</b>
			</span>
			<span>
				<i>calls</i>
				<b data-testid="run-calls">{run.calls}</b>
			</span>
			<span>
				<i>cost</i>
				<b data-testid="run-cost">
					{run.cost === undefined ? (
						"—"
					) : typeof run.cost === "number" && run.calls > 0 ? (
						<DenseDollars dollars={run.cost} />
					) : (
						runCostWordsOf(run.cost, run.calls, props.failedCalls)
					)}
				</b>
			</span>
			<span>
				<i>cache</i>
				<b
					data-testid="run-cache-share"
					title="cache read ÷ all input tokens (input_tokens, read and written included), over the run's model calls"
				>
					{run.readShare === null || run.readShare === undefined
						? "—"
						: `${percentOf(run.readShare)} read`}
				</b>
			</span>
			{run.error && (
				<span className="err-text">
					<i>error</i>
					<code>{run.error}</code>
				</span>
			)}
		</div>
	);
}
