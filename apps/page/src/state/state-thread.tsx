// The Thread mode (graph-bench-large-state#D11, US3, prototype #1108 `apTimeline`, `apAcross`): one row per run (its
// changed channels as badges, calls, time, cost, cache read), Enter opens it in Changes; one channel's log, every
// write of it on the thread. A thread's first run seeds it (#D3).
import type {
	ChannelWrite,
	RankedChange,
	RunStateView,
	StateViewRun,
} from "@graph-bench/contracts";
import { useState } from "react";
import { copyText, JsonViewer } from "../lib/json-viewer";
import { useReadJson } from "../lib/use-read-json";
import { StateRow } from "./state-row";
import {
	clock,
	eachWriteOnce,
	matchesFilter,
	seconds,
	statePathOf,
	usd,
} from "./state-text";

const INPUT_CHARS = 90;
const OTHER_TITLE = "not read by a model call, not an output";

/** The run's input as one line: the last human message's text when there is one, else its JSON. */
function inputLineOf(run: StateViewRun): string {
	const messages = (run.input as { messages?: unknown } | null)?.messages;
	const last = Array.isArray(messages) ? messages.at(-1) : undefined;
	const content = (last as { content?: unknown } | undefined)?.content;
	const text =
		typeof content === "string"
			? content
			: run.input === null
				? "—"
				: JSON.stringify(run.input);
	const line = text.replace(/\s+/g, " ");
	return line.length > INPUT_CHARS ? `${line.slice(0, INPUT_CHARS)}…` : line;
}

/** The channel the log opens on: the one most runs after the first changed, read or input first. */
function channelFirstLogged(view: RunStateView): string | undefined {
	const counts = new Map<string, { runs: number; tier: number }>();
	const tiers = { read: 0, input: 1, other: 2 };
	for (const run of view.runs.filter((each) => !each.seeding))
		for (const change of run.ranked)
			counts.set(change.channel, {
				runs: (counts.get(change.channel)?.runs ?? 0) + 1,
				tier: tiers[change.tier],
			});
	return [...counts]
		.sort(
			([, left], [, right]) => left.tier - right.tier || right.runs - left.runs,
		)
		.at(0)?.[0];
}

export function ThreadMode(props: {
	view: RunStateView;
	shownRun: string;
	filter: string;
	liveSeq: number;
	onOpenRun: (run: string) => void;
	/** the channel whose log opens first, when Changes asked for it */
	logChannel?: string;
}) {
	const { view } = props;
	const [channel, setChannel] = useState(
		() =>
			props.logChannel ??
			channelFirstLogged(view) ??
			view.channels[0]?.channel ??
			"",
	);
	const logged = [
		...new Set(
			view.runs.flatMap((run) => run.ranked.map((change) => change.channel)),
		),
	];
	const runs = view.runs.filter((run) =>
		matchesFilter(
			props.filter,
			run.run,
			inputLineOf(run),
			...run.ranked.map((change) => change.channel),
		),
	);
	return (
		<div className="st-pane" data-testid="state-thread">
			<div className="st-dh">
				runs{" "}
				<span className="f">
					thread {view.threadId} · Enter opens a run in changes
				</span>
			</div>
			<div className="st-dhd tl">
				<span>run</span>
				<span>started</span>
				<span>input</span>
				<span>changed</span>
				<span>calls</span>
				<span>time</span>
				<span>cost</span>
				<span>cache</span>
			</div>
			<div className="st-dlist" data-testid="state-timeline">
				{runs.map((run) => (
					<StateRow
						key={run.run}
						className={`st-drow tl${run.run === props.shownRun ? " cur" : ""}`}
						address={run.address}
						title={`open run ${run.run} in changes`}
						onOpen={() => props.onOpenRun(run.run)}
					>
						<code className="st-k">{run.run}</code>
						<code className="f">{clock(run.startedAt)}</code>
						<span className="st-v">{inputLineOf(run)}</span>
						<ChangedBadges run={run} onChannel={(each) => setChannel(each)} />
						<code>{run.calls}</code>
						<code>{seconds(run.ms)}</code>
						<code>{usd(run.costUsd)}</code>
						<code>
							{run.readShare === null
								? "—"
								: `${Math.round(run.readShare * 100)}%`}
						</code>
					</StateRow>
				))}
			</div>
			<div className="st-dh">
				log{" "}
				<select
					aria-label="channel"
					value={channel}
					onChange={(event) => setChannel(event.currentTarget.value)}
				>
					{logged.map((each) => (
						<option key={each}>{each}</option>
					))}
				</select>
				<span className="f">every write of the channel on this thread</span>
			</div>
			{channel && (
				<ChannelLog
					view={view}
					channel={channel}
					filter={props.filter}
					liveSeq={props.liveSeq}
					onOpenRun={props.onOpenRun}
				/>
			)}
		</div>
	);
}

function ChangedBadges(props: {
	run: StateViewRun;
	onChannel: (channel: string) => void;
}) {
	const { run } = props;
	if (run.seeding)
		return (
			<span className="st-chg">
				<span className="f">started with {run.seeding.channels} channels</span>
			</span>
		);
	const main = run.ranked.filter((change) => change.tier !== "other");
	const other = run.ranked.length - main.length;
	return (
		<span className="st-chg">
			{main.map((change: RankedChange) => (
				<button
					type="button"
					className="st-chip"
					key={change.channel}
					title={`log of ${change.channel}`}
					onClick={() => props.onChannel(change.channel)}
				>
					{change.channel} <b>{change.summary}</b>
				</button>
			))}
			{other > 0 && (
				<span className="f" title={OTHER_TITLE}>
					+{other} other
				</span>
			)}
		</span>
	);
}

function ChannelLog(props: {
	view: RunStateView;
	channel: string;
	filter: string;
	liveSeq: number;
	onOpenRun: (run: string) => void;
}) {
	const { view, channel } = props;
	const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
	const reading = useReadJson<ChannelWrite[]>(
		`${statePathOf(view.graphId, view.run)}/channel/${encodeURIComponent(channel)}`,
		props.liveSeq,
	);
	if (!reading) return <div className="f">reading the log…</div>;
	if ("problem" in reading)
		return (
			<div className="f">the log could not be read ({reading.problem})</div>
		);
	const logged = eachWriteOnce(reading.value);
	const writes = logged.filter((write) =>
		matchesFilter(
			props.filter,
			write.address,
			write.summary,
			write.writer ?? "",
		),
	);
	const laterRuns = new Set(
		logged.filter((write) => write.turn > 1).map((write) => write.run),
	);
	return (
		<>
			<div className="st-dhd lg">
				<span />
				<span>run</span>
				<span>writer</span>
				<span>address</span>
				<span>change</span>
				<span />
			</div>
			<div className="st-dlist" data-testid="state-channel-log">
				{writes.flatMap((write) => {
					const open = opened.has(write.address);
					const toggle = () => {
						const next = new Set(opened);
						if (open) next.delete(write.address);
						else next.add(write.address);
						setOpened(next);
					};
					return [
						<StateRow
							key={write.address}
							className={`st-drow lg${open ? " open" : ""}`}
							address={`${write.address}:${channel}`}
							value={write.value}
							expanded={open}
							onOpen={toggle}
						>
							<span className="st-car">{open ? "▾" : "▸"}</span>
							<code className="st-k">{write.run}</code>
							<span className="st-w">
								{write.writer ?? "?"} @{write.step}
							</span>
							<code className="f st-addr" title={write.address}>
								{write.address}
							</code>
							<span className="st-v">
								{write.seed ? `seeded · ${write.summary}` : write.summary}
							</span>
							<span className="st-acts2">
								<button
									type="button"
									title="copy path (c)"
									onClick={() => copyText(`${write.address}:${channel}`)}
								>
									path
								</button>
								<button
									type="button"
									className="st-go"
									title={`open ${write.run}'s diff of ${channel}`}
									onClick={() => props.onOpenRun(write.run)}
								>
									diff ›
								</button>
							</span>
						</StateRow>,
						open && (
							<div className="st-body" key={`${write.address} body`}>
								<JsonViewer value={write.value} path={channel} openDepth={1} />
							</div>
						),
					];
				})}
			</div>
			<div className="st-foot">
				{laterRuns.size} of {Math.max(0, view.runs.length - 1)} later runs wrote{" "}
				<code>{channel}</code>
			</div>
		</>
	);
}
