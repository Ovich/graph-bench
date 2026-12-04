// The run picker (see-graph#D27, calls#D22): in the top bar, a graph's runs, newest first, each with its calls, its end and who started it.
import type { RunSummary } from "@graph-bench/contracts";

const timeOf = (iso: string) =>
	new Date(iso).toLocaleTimeString([], { hour12: false });

export function RunPicker(props: {
	graphId: string;
	runs: RunSummary[];
	picked?: string;
	onPick: (run: string) => void;
}) {
	if (props.runs.length === 0)
		return (
			<span className="run-picker none" data-testid="run-picker">
				no run yet:{" "}
				<span className="mono">
					gbench run {props.graphId} --input '@example'
				</span>
			</span>
		);
	return (
		<label className="run-picker" data-testid="run-picker">
			<span className="f">run</span>
			<select
				value={props.picked ?? ""}
				onChange={(event) => {
					props.onPick(event.target.value);
					// Focus goes back to the page, so g and f work at once (v4-F10).
					event.target.blur();
				}}
			>
				{props.runs.map((run) => (
					<option key={run.name} value={run.name}>
						{run.name} · {timeOf(run.startedAt)} · {run.calls} calls ·{" "}
						{run.threadStatus === "interrupted" ? "interrupted" : run.status}
						{run.byBench ? "" : ` · started by ${run.startedBy}`}
					</option>
				))}
			</select>
		</label>
	);
}
