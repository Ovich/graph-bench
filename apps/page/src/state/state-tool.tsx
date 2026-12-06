// The State tool (graph-bench-large-state#D11, #D18, prototype #1108 story "proposed: state modes"): one header bar
// (snapshot · changes · thread, the address, the `/` filter, the keys) over the mode's rows; every value from
// `/api/state` (`State.view`, `State.snapshot`, `State.channelLog`).
import type { RunStateView } from "@graph-bench/contracts";
import { useState } from "react";
import type { FromClient } from "../attention";
import { DevTool } from "../lib/dev-tool";
import { useReadJson } from "../lib/use-read-json";
import { ChangesMode } from "./changes";
import { FromClientBar } from "./from-client-bar";
import { type OpenedDrawer, StateDrawer } from "./state-drawers";
import { defaultModeOf, modesOf, type StateMode } from "./state-modes";
import { SnapshotMode } from "./state-snapshot";
import { statePathOf, usd } from "./state-text";
import { ThreadMode } from "./state-thread";
import "./state-tool.css";

/** The mode the person chose on a thread: kept while another run of it is read, so opening a run keeps Changes. */
type ChosenMode = { thread: string; mode: StateMode };

export function StateTool(props: {
	graphId: string;
	runName: string;
	liveSeq: number;
	/** show a run of the graph in the page: the address and the run picker follow (US3, US5) */
	onOpenRun: (run: string) => void;
	/** State opened from a Client `change` row (one-design#D13): its bar, and the way back. */
	fromClient?: FromClient;
	onBackToClient?: () => void;
}) {
	const [chosen, setChosen] = useState<ChosenMode>();
	const reading = useReadJson<RunStateView>(
		statePathOf(props.graphId, props.runName),
		props.liveSeq,
	);
	if (!reading)
		return (
			<div className="empty" data-testid="state-reading">
				reading the run's state…
			</div>
		);
	if ("problem" in reading)
		return (
			<div className="empty" data-testid="state-read-failed">
				the run's state could not be read ({reading.problem})
			</div>
		);
	if (!reading.value.hasState)
		return (
			<div className="empty" data-testid="state-none">
				no checkpoint state recorded for this run (recorded before gbench kept
				it, or the server sent none)
			</div>
		);
	return (
		<StateModes
			key={`${props.graphId}/${props.runName}`}
			view={reading.value}
			liveSeq={props.liveSeq}
			mode={
				chosen?.thread === threadKeyOf(reading.value)
					? chosen.mode
					: props.fromClient
						? "snapshot"
						: defaultModeOf(reading.value.runs.length)
			}
			fromClient={props.fromClient}
			onBackToClient={props.onBackToClient}
			onMode={(mode) => setChosen({ thread: threadKeyOf(reading.value), mode })}
			onOpenRun={props.onOpenRun}
		/>
	);
}

const threadKeyOf = (view: RunStateView) => `${view.graphId}/${view.threadId}`;

function StateModes(props: {
	view: RunStateView;
	liveSeq: number;
	mode: StateMode;
	onMode: (mode: StateMode) => void;
	onOpenRun: (run: string) => void;
	fromClient?: FromClient;
	onBackToClient?: () => void;
}) {
	const { view, mode } = props;
	const [opened, setOpened] = useState<OpenedDrawer | null>(null);
	/** the channel Changes asked Thread's log to open on */
	const [logChannel, setLogChannel] = useState<string>();
	const run =
		view.runs.find((each) => each.run === view.run) ?? view.runs.at(-1);
	if (!run) return null;
	const openRun = (name: string) => {
		props.onMode("changes");
		props.onOpenRun(name);
	};
	const context =
		mode === "thread"
			? `${view.address} · ${view.runs.length} runs`
			: `${run.address} · run ${run.turn}/${view.runs.length} · ${run.calls} calls · ${usd(run.costUsd)}${run.readShare === null ? "" : ` · ${Math.round(run.readShare * 100)}% cache read`}`;
	return (
		<DevTool
			name="state"
			className={opened ? "state-tool split" : "state-tool"}
			testId="state-tool"
			context={context}
			placeholder="filter path or value"
			onEscape={() => {
				if (!opened) return false;
				setOpened(null);
				return true;
			}}
			lead={
				<span className="st-seg" role="tablist">
					{modesOf(view.runs.length).map((each) => (
						<button
							key={each}
							type="button"
							role="tab"
							aria-selected={mode === each}
							className={mode === each ? "on" : ""}
							onClick={() => props.onMode(each)}
						>
							{each}
						</button>
					))}
				</span>
			}
		>
			{(filter) => (
				<>
					{props.fromClient && mode === "snapshot" && (
						<FromClientBar
							from={props.fromClient}
							onBack={() => props.onBackToClient?.()}
						/>
					)}
					{mode === "changes" && (
						<ChangesMode
							view={view}
							run={run}
							filter={filter}
							onOpenDrawer={setOpened}
							onOpenLog={(channel) => {
								setLogChannel(channel);
								props.onMode("thread");
							}}
						/>
					)}
					{mode === "snapshot" && (
						<SnapshotMode
							view={view}
							run={run}
							filter={filter}
							liveSeq={props.liveSeq}
							onOpenDrawer={setOpened}
							fromClient={props.fromClient}
						/>
					)}
					{mode === "thread" && (
						<ThreadMode
							view={view}
							shownRun={run.run}
							filter={filter}
							liveSeq={props.liveSeq}
							onOpenRun={openRun}
							logChannel={logChannel}
						/>
					)}
					{opened && (
						<StateDrawer
							view={view}
							opened={opened}
							onClose={() => setOpened(null)}
						/>
					)}
				</>
			)}
		</DevTool>
	);
}
