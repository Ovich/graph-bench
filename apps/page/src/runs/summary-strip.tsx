// The run summary strip (see-graph#D27): status, duration, started by; calls, cost and cache are later sprints' ("—").
import type { RunDetail } from "@graph-bench/contracts";

function durationOf(run: RunDetail): string {
	if (!run.endedAt) return "running";
	const seconds =
		(new Date(run.endedAt).getTime() - new Date(run.startedAt).getTime()) /
		1000;
	return `${seconds.toFixed(1)} s`;
}

export function SummaryStrip(props: { run: RunDetail }) {
	const { run } = props;
	const status =
		run.threadStatus === "interrupted" ? "interrupted" : run.status;
	return (
		<div className="sumstrip" data-testid="summary-strip">
			<span>
				<i>status</i>
				<b data-testid="run-status" className={`st-${status}`}>
					{status}
				</b>
			</span>
			<span>
				<i>duration</i>
				<b>{durationOf(run)}</b>
			</span>
			<span>
				<i>started by</i>
				<b data-testid="started-by">
					{run.byBench ? "graph-bench" : run.startedBy}
				</b>
			</span>
			<span>
				<i>calls</i>
				<b>—</b>
			</span>
			<span>
				<i>cost</i>
				<b>—</b>
			</span>
			<span>
				<i>cache</i>
				<b>—</b>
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
