// The Thread mode (graph-bench-large-state#D11, US3): the runs' timeline and a channel's log.
import type { RunStateView } from "@graph-bench/contracts";

export function ThreadMode(_props: {
	view: RunStateView;
	shownRun: string;
	filter: string;
	liveSeq: number;
	onOpenRun: (run: string) => void;
}) {
	return <div className="f st-pane">thread: coming in this task</div>;
}
