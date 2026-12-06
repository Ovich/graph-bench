// The Client tab's ⚠ when an OUT `change` of the shown run has no state write (one-design#D4, prototype `tool-tabs`).
import { useClientMismatches } from "../client";

export function ClientMismatchMark(props: {
	graphId: string;
	runName: string;
	liveSeq: number;
}) {
	const { count: mismatches, looked } = useClientMismatches(
		props.graphId,
		props.runName,
		props.liveSeq,
	);
	if (mismatches === 0) return null;
	return (
		<span
			className="tab-warn"
			data-testid="client-mismatch-mark"
			title={`${mismatches} change${mismatches === 1 ? "" : "s"} with no state write${looked.length ? `: no write of ${looked.join(", ")} in this run` : ""}`}
		>
			⚠
		</span>
	);
}
