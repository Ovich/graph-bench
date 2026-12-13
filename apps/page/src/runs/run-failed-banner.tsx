// A failed run, said over every tool (calls#D21, prototype v17 `RunFailedBanner`): the call it failed at, else the run's error.
import {
	type CallRow,
	isFailedModelCall,
	type RunDetail,
} from "@graph-bench/contracts";

export function RunFailedBanner(props: {
	run: RunDetail;
	calls: CallRow[];
	onOpenCall: (number: string) => void;
}) {
	if (props.run.status !== "error") return null;
	const failedCall = props.calls.find(isFailedModelCall);
	return (
		<div
			className="banner err"
			data-testid="run-failed-banner"
			data-component="run-failed-banner"
		>
			{failedCall?.number ? (
				<>
					run failed at{" "}
					<button
						type="button"
						data-testid="run-failed-call"
						onClick={() =>
							failedCall.number && props.onOpenCall(failedCall.number)
						}
					>
						call {failedCall.number}
					</button>{" "}
					· {failedCall.node}: {failedCall.error ?? props.run.error ?? "failed"}
				</>
			) : (
				<>run failed: {props.run.error ?? "the server gave no error"}</>
			)}
		</div>
	);
}
