// A failed run, said over every tool (calls#D21, prototype v17 `RunFailedBanner`): the call it failed at, else the run's error.
import type { CallRow, RunDetail } from "@graph-bench/contracts";

export function RunFailedBanner(props: { run: RunDetail; calls: CallRow[] }) {
	if (props.run.status !== "error") return null;
	const failedCall = props.calls.find(
		(row) => row.kind === "model" && row.state === "failed",
	);
	return (
		<div className="banner err" data-testid="run-failed-banner">
			{failedCall?.n !== undefined ? (
				<>
					run failed at call <b>{String(failedCall.n).padStart(4, "0")}</b> ·{" "}
					{failedCall.node}: {failedCall.error ?? props.run.error ?? "failed"}
				</>
			) : (
				<>run failed: {props.run.error ?? "the server gave no error"}</>
			)}
		</div>
	);
}
