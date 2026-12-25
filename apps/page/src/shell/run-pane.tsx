// A run opened in the pane: how it went, what it waits on, the input it was given and what it gave back, whole.
import type { RunDetail } from "@graph-bench/contracts";
import {
	isFailedModelCall,
	isModelCall,
	shownStatusOf,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { type OpenRun, useRunCalls } from "../calls";
import { useClientReading } from "../client";
import { JsonViewer } from "../lib/json-viewer";
import { Loading } from "../lib/loading";
import { runPathOf } from "../lib/run-address";
import { useReadJson } from "../lib/use-read-json";
import { runCountedFromRows } from "../runs";
import { SummaryStrip } from "./summary-strip";
import { useRunState } from "./use-run-channels";

export function RunPane(props: {
	graphId: string;
	run: string;
	liveSeq: number;
	threadWord: (threadId: string) => string;
	/** Opens a call, or another run: the one this one is nested in. */
	onOpen: OpenRun;
}) {
	const { graphId, liveSeq } = props;
	const read = useReadJson<RunDetail>(runPathOf(graphId, props.run), liveSeq);
	const calls = useRunCalls(graphId, props.run, undefined, liveSeq);
	const state = useRunState(graphId, props.run, liveSeq);
	const run = runCountedFromRows(
		read && "value" in read ? read.value : undefined,
		calls.rows,
		calls.rowsRead,
	);
	if (!run)
		return read && "problem" in read ? (
			<div className="f call-reading" data-testid="run-read-failed">
				the run could not be read ({read.problem}); trying again
			</div>
		) : (
			<Loading testId="run-reading" what="reading the run…" />
		);
	return (
		<div className="chanpane run-pane" data-testid="run-pane">
			<SummaryStrip
				run={run}
				threadWord={props.threadWord}
				failedCalls={calls.rows.filter(isFailedModelCall)}
				notPriced={
					calls.rows.filter((row) => isModelCall(row) && row.cost == null)
						.length
				}
				channelsChanged={
					state?.runs.find((each) => each.run === run.name)?.changed
				}
				onOpenCall={(call) => props.onOpen(run.graphId, run.name, call)}
				onOpenRun={props.onOpen}
			/>
			{run.interrupt && (
				<Held title={`Waits at ${run.interrupt.node}`}>
					{run.interrupt.payload === undefined ? (
						<p className="f">
							It asks nothing: it stops there before going on.
						</p>
					) : (
						<JsonViewer
							value={run.interrupt.payload}
							path="interrupt"
							openDepth={2}
						/>
					)}
				</Held>
			)}
			<GivenAndGivenBack run={run} liveSeq={liveSeq} />
		</div>
	);
}

const noOutputWordsOf = (run: RunDetail): string => {
	const status = shownStatusOf(run);
	if (status === "interrupted") return "none yet: it waits for an answer";
	return status === "running" || status === "pending"
		? "none yet: it runs"
		: "output not recorded";
};

/** What it was given, and what it gave back. */
function GivenAndGivenBack(props: { run: RunDetail; liveSeq: number }) {
	const { run } = props;
	const read = useClientReading(run.graphId, run.name, props.liveSeq);
	if (read.reading === "pending")
		return <Loading testId="run-input-reading" what="reading its input…" />;
	if (read.reading === "failed")
		return (
			<p className="f">
				its input and output could not be read ({read.problem}); trying again
			</p>
		);
	const { in: given, output } = read.value;
	return (
		<>
			{given.length === 0 && (
				<Held title="Input">
					<p className="f">input not recorded</p>
				</Held>
			)}
			{given.map(({ kind, value }) => (
				<Held key={kind} title={kind === "resume" ? "Resumed with" : "Input"}>
					<JsonViewer value={value} path={kind} openDepth={2} />
				</Held>
			))}
			<Held title="Output">
				{output ? (
					<JsonViewer value={output} path="output" openDepth={2} />
				) : (
					<p className="f">{noOutputWordsOf(run)}</p>
				)}
			</Held>
		</>
	);
}

const Held = (props: { title: string; children: ReactNode }) => (
	<section>
		<h4>{props.title}</h4>
		{props.children}
	</section>
);
