// The Snapshot mode (graph-bench-large-state#D11, US4): every channel at one checkpoint.
import type { RunStateView, StateViewRun } from "@graph-bench/contracts";
import type { OpenedDrawer } from "./state-drawers";

export function SnapshotMode(_props: {
	view: RunStateView;
	run: StateViewRun;
	filter: string;
	liveSeq: number;
	onOpenDrawer: (drawer: OpenedDrawer) => void;
}) {
	return <div className="f st-pane">snapshot: coming in this task</div>;
}
