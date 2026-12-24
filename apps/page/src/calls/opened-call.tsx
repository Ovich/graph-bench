// The call opened beside a run's calls (Calls, Cost, Cache): its reading, and, for a call a nested run made, the way to
// that run (L-6).

import { Loading } from "../lib/loading";
import { CallView } from "./call-view";
import type { OpenedCall } from "./use-run-calls";

/** L-6: opens a run by its graph and name, at one of its calls when given (`0012`). */
export type OpenRun = (graphId: string, run: string, call?: string) => void;

/** L-6: the call opened was made in a run nested in this one: the way to that run. */
export function NestedRunLink(props: {
	nestedRun: string;
	onOpenRun: OpenRun;
}) {
	const cut = props.nestedRun.lastIndexOf("/");
	return (
		<button
			type="button"
			className="nested-run-link"
			data-testid="call-nested-run"
			title="the run of the graph this call's step invoked, nested in this run"
			onClick={() =>
				props.onOpenRun(
					props.nestedRun.slice(0, cut),
					props.nestedRun.slice(cut + 1),
				)
			}
		>
			made in the nested run {props.nestedRun} →
		</button>
	);
}

/** The call asked for, or the state of its reading: never another call's content, never a wait without an end (V4-2). */
export function OpenedCallView(props: {
	opened?: OpenedCall;
	/** The page already says what the cache gave this call (Cache). */
	withoutCache?: boolean;
	onOpenLab?: (name: string) => void;
}) {
	const opened = props.opened ?? { reading: "pending" };
	switch (opened.reading) {
		case "done":
			return (
				<CallView
					call={opened.detail}
					onOpenLab={props.onOpenLab}
					withoutCache={props.withoutCache}
				/>
			);
		case "pending":
			return <Loading testId="call-reading" what="reading the call…" />;
		case "failed":
			return (
				<div className="f call-reading" data-testid="call-read-failed">
					the call could not be read ({opened.problem}); trying again
				</div>
			);
		default: {
			const unknownReading: never = opened;
			throw new Error(`an unknown reading: ${String(unknownReading)}`);
		}
	}
}
