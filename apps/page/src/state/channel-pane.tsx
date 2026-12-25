// A channel opened: at the run's end, what the run changed; at a step, what that step wrote, by which task and which
// model calls, and the value it left. Then every write of it on the thread, and how the graph declares it.
import type {
	ChannelWrite,
	RunStateView,
	StateViewRun,
} from "@graph-bench/contracts";
import { useMemo, useState } from "react";
import { CallNumbers } from "../calls";
import { countOf } from "../lib/amount-words";
import { copyText, JsonViewer } from "../lib/json-viewer";
import { Loading } from "../lib/loading";
import type { JsonReading } from "../lib/read-json";
import { useReadJson } from "../lib/use-read-json";
import { changedPathsOf } from "./changed-paths";
import { BeforeAfter } from "./changes/before-after";
import { badgeOf, shapeWordsOf } from "./changes/changes-ranking";
import { ShapedDiff } from "./changes/shaped-diff";
import {
	type ChannelRow,
	nodeWordsOf,
	type RootStep,
	rootStepsOf,
	shapeMarkedAtStep,
	valueBrief,
	valueThenOf,
	type WriteSpot,
	writeSpotOf,
	writesAtStep,
} from "./state-rows";
import { statePathOf } from "./state-text";
import { NodeLink, type StateLinks } from "./step-tasks";

export function ChannelPane(props: {
	view: RunStateView;
	run: StateViewRun;
	row: ChannelRow;
	steps: RootStep[];
	/** The step whose state is shown; none, the run's end. */
	stepAt?: number;
	links: StateLinks;
	liveSeq: number;
}) {
	const { row, view, run, stepAt, links } = props;
	const step = stepAt === undefined ? undefined : props.steps[stepAt]?.step;
	const then = useMemo(() => valueThenOf(row, stepAt), [row, stepAt]);
	const shape = row.change?.shape ?? row.subgraphChange?.shape;
	// nothing was there before: the value itself is the change, and stands under it
	const hadBefore = row.subgraph
		? row.innerWrites[0]?.write.old != null
		: row.values?.old != null;
	const [sides, setSides] = useState(false);
	const address = row.snapshot?.address ?? `${run.address}:${row.channel}`;
	const writes = useReadJson<ChannelWrite[]>(
		row.subgraph
			? undefined
			: `${statePathOf(view.graphId, run.run)}/channel/${encodeURIComponent(row.channel)}`,
		props.liveSeq,
	);
	const here = useMemo(
		() =>
			step && writes && "value" in writes
				? writesAtStep(writes.value, run.run, props.steps, step.step)
				: [],
		[writes, step, run.run, props.steps],
	);
	const marks = useMemo(() => {
		if ("none" in then) return undefined;
		const from = step
			? shapeMarkedAtStep(here.map(({ write }) => write))
			: hadBefore
				? shape
				: undefined;
		return from && changedPathsOf(from, then.value, row.channel);
	}, [then, step, here, hadBefore, shape, row.channel]);
	return (
		<div
			className="chanpane"
			data-testid="state-channel"
			data-component="state-channel"
		>
			{/* the bench checks the run's last state against the schema, and no other */}
			{!step && <Misfits row={row} />}
			{row.declared?.description && <p>{row.declared.description}</p>}
			{here.map(({ write, spot }, at) => (
				<section
					// biome-ignore lint/suspicious/noArrayIndexKey: parallel writes share an address; their place is theirs
					key={at}
					data-testid="state-write-here"
				>
					<h4>
						Written at this step <small>{writeWords(write)}</small>
					</h4>
					<p className="madeby">
						by{" "}
						<NodeLink
							node={spot.node}
							label={write.writer}
							onOpen={links.onOpenNode}
							step={spot.step}
							taskId={spot.taskId}
						/>
						<WriteCalls spot={spot} links={links} named />
					</p>
					{write.change !== "set" && (
						<ShapedDiff shape={write.shape} path={row.channel} />
					)}
				</section>
			))}
			{shape && !step && hadBefore && (
				<section data-component="channel-diff">
					<h4>
						Changed by this run
						<small>
							{shapeWordsOf(shape)}, its end against the value before the run
						</small>
						{row.values && (
							<button
								type="button"
								className="dt-chip"
								aria-pressed={sides}
								onClick={() => setSides(!sides)}
							>
								before and after
							</button>
						)}
					</h4>
					{sides && row.values ? (
						<BeforeAfter
							before={row.values.old}
							after={row.values.new}
							path={row.channel}
							turn={run.turn}
						/>
					) : (
						<ShapedDiff shape={shape} path={row.channel} />
					)}
				</section>
			)}
			{row.subgraphChange && !step && (
				<p className="f">
					{row.subgraphChange.parent
						? `The parent graph took it up: ${row.subgraphChange.parent.summary}.`
						: "The parent graph's channel stayed as it was."}
				</p>
			)}
			<section>
				<h4>
					{step ? `Value after step ${step.step}` : "Value at the end"}
					{"none" in then ? (
						<small>{then.none}</small>
					) : (
						!row.subgraph && (
							<button
								type="button"
								className="dt-chip"
								title={`copy ${address} (c)`}
								onClick={() => copyText(address)}
							>
								copy address
							</button>
						)
					)}
				</h4>
				{!("none" in then) && (
					<JsonViewer
						key={`${address}:${stepAt}`}
						value={then.value}
						path={row.channel}
						openDepth={1}
						marks={marks}
					/>
				)}
			</section>
			{row.subgraph ? (
				<InnerWrites row={row} steps={props.steps} links={links} />
			) : (
				<Writes
					reading={writes}
					view={view}
					run={run}
					channel={row.channel}
					steps={props.steps}
					stepShown={step?.step}
					links={links}
				/>
			)}
			{!row.subgraph && <Declared view={view} row={row} />}
		</div>
	);
}

/** `2 items`, where nothing was before; else what the write changed, old to new where it is short. */
const writeWords = (write: ChannelWrite): string =>
	write.seed
		? `started with ${valueBrief(write.value)}`
		: write.change === "set"
			? valueBrief(write.value)
			: badgeOf(write.shape);

/** Every write of the channel on the thread, old to new; this run's lead to the step, the node and its calls. */
function Writes(props: {
	reading: JsonReading<ChannelWrite[]> | undefined;
	view: RunStateView;
	run: StateViewRun;
	channel: string;
	steps: RootStep[];
	stepShown?: number;
	links: StateLinks;
}) {
	const { view, channel, run, reading, links, steps } = props;
	const [opened, setOpened] = useState<number>();
	if (!reading) return <Loading what="reading its writes…" />;
	if ("problem" in reading)
		return (
			<p className="f">its writes could not be read ({reading.problem})</p>
		);
	const writes = reading.value;
	const several = view.runs.length > 1;
	return (
		<section data-testid="state-channel-log" data-component="channel-log">
			<h4>
				{countOf(writes.length, "write")}
				{several && <small>on this thread's {view.runs.length} runs</small>}
			</h4>
			{writes.map((write, at) => {
				const mine = write.run === run.run;
				const spot = writeSpotOf(
					write,
					mine
						? steps
						: rootStepsOf(view.runs.find((each) => each.run === write.run)),
				);
				const shown = mine && spot.step === props.stepShown;
				return (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: two writes may share an address; their place is theirs
						key={at}
						className={shown ? "write here" : "write"}
					>
						<div className="write-line">
							<button
								type="button"
								aria-expanded={opened === at}
								title={write.address}
								onClick={() => setOpened(opened === at ? undefined : at)}
							>
								<span aria-hidden="true">{opened === at ? "▾" : "▸"}</span>
								{several && (
									<code className={mine ? "now" : undefined}>{write.run}</code>
								)}
								<span className="what">{writeWords(write)}</span>
							</button>
							{mine ? (
								<>
									<button
										type="button"
										className="linked"
										title={`the state after step ${spot.step}`}
										onClick={() => links.onStep(spot.step)}
									>
										step {spot.step}
									</button>
									<NodeLink
										node={spot.node}
										label={write.writer}
										onOpen={links.onOpenNode}
										step={spot.step}
										taskId={spot.taskId}
									/>
									<WriteCalls spot={spot} links={links} />
								</>
							) : (
								<>
									<span className="f">step {spot.step}</span>
									<code>{nodeWordsOf(write.writer)}</code>
								</>
							)}
						</div>
						{opened === at && (
							<div className="write-body">
								{write.change !== "set" && (
									<ShapedDiff shape={write.shape} path={channel} />
								)}
								<JsonViewer
									value={write.value}
									path={channel}
									openDepth={1}
									marks={changedPathsOf(write.shape, write.value, channel)}
								/>
							</div>
						)}
					</div>
				);
			})}
		</section>
	);
}

/** The model calls behind a write: its own task's, each known by the hook's task id or `maybe`; else its node's at its step. */
export function WriteCalls(props: {
	spot: WriteSpot;
	links: StateLinks;
	named?: boolean;
}) {
	const { spot, links, named } = props;
	const made = spot.taskId ? links.callsOfTask(spot.taskId) : undefined;
	if (!made)
		return (
			<CallNumbers
				calls={links.callsOf(spot.step, spot.node)}
				picked={links.pickedCall}
				most={2}
				named={named}
				onOpen={links.onOpenCall}
			/>
		);
	return (
		<>
			<CallNumbers
				calls={made.own}
				picked={links.pickedCall}
				most={2}
				named={named}
				onOpen={links.onOpenCall}
			/>
			<CallNumbers
				calls={made.shared}
				maybe
				picked={links.pickedCall}
				most={2}
				named={named}
				onOpen={links.onOpenCall}
			/>
		</>
	);
}

/** A subgraph's own writes of its channel, inside the run's step that held it. */
function InnerWrites(props: {
	row: ChannelRow;
	steps: RootStep[];
	links: StateLinks;
}) {
	const { row, steps } = props;
	const [opened, setOpened] = useState<number>();
	return (
		<section data-testid="state-channel-log" data-component="channel-log">
			<h4>
				{countOf(row.innerWrites.length, "write")}
				<small>inside {row.subgraph}</small>
			</h4>
			{row.innerWrites.map(({ at, write }, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a subgraph's writes have no identity but their place
				<div className="write" key={index}>
					<div className="write-line">
						<button
							type="button"
							aria-expanded={opened === index}
							onClick={() => setOpened(opened === index ? undefined : index)}
						>
							<span aria-hidden="true">{opened === index ? "▾" : "▸"}</span>
							<span className="what">
								{write.old == null
									? valueBrief(write.new)
									: write.summary || write.change}
							</span>
						</button>
						<button
							type="button"
							className="linked"
							onClick={() => props.links.onStep(steps[at]?.step.step ?? 0)}
						>
							step {steps[at]?.step.step}
						</button>
						<code>{nodeWordsOf(write.writer)}</code>
					</div>
					{opened === index && (
						<JsonViewer value={write.new} path={row.channel} openDepth={1} />
					)}
				</div>
			))}
		</section>
	);
}

export const Misfits = ({ row }: { row: ChannelRow }) =>
	row.misfits.map((misfit) => (
		<p className="misfit" key={`${misfit.address}:${misfit.path}`}>
			<b>{misfit.path}</b> ends as {misfit.actual}; the graph declares{" "}
			{misfit.expected}.
		</p>
	));

export function Declared(props: { view?: RunStateView; row: ChannelRow }) {
	const { declared, channel } = props.row;
	const raw = props.view?.declared?.[channel];
	return (
		<section>
			<h4>Declared</h4>
			<p>
				{declared
					? `${declared.type}, ${declared.role === "internal" ? "internal to the graph" : `in the ${declared.role.replace("/", " and ")} schema`}`
					: props.view?.channels.length
						? "Not in the graph's schema."
						: "The graph's schema was not read."}
				{declared && !declared.description && (
					<span className="f"> No description.</span>
				)}
			</p>
			{raw !== undefined && (
				<details className="schema">
					<summary>its schema</summary>
					<pre>{JSON.stringify({ [channel]: raw }, null, 2)}</pre>
				</details>
			)}
		</section>
	);
}
