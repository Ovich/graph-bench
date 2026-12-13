// The State page: every channel of the run on one line, at which steps it was written, and its value, at the run's end or
// after any step. A step is pressed in the head, a write where it stands, a channel anywhere on its line; the channel
// opens beside or under the list with its change, its value and every write of it. From a write the page leads to the
// node's task on Graph and to the model calls it made.
import type {
	CallRow,
	RunDetail,
	RunStateView,
	StateSnapshot,
} from "@graph-bench/contracts";
import { useMemo } from "react";
import type { FromClient } from "../attention";
import { callsOfStep, linkCalls } from "../graph";
import { countOf } from "../lib/amount-words";
import { useWidth } from "../lib/clock";
import { DevRow, DevTool, matchesFilter } from "../lib/dev-tool";
import { type StateOpened, stateKeyOf, useKept } from "../lib/kept";
import { NameCell, useNameColumn } from "../lib/name-cell";
import { Fact, InspectorHead, Split, useOpenedRow } from "../lib/pane";
import { useReadJson } from "../lib/use-read-json";
import { ChannelPane } from "./channel-pane";
import {
	type ChannelRow,
	changeBrief,
	channelRowsOf,
	type RootStep,
	rootStepsOf,
	stepWords,
	valueThenOf,
	valueThenWords,
} from "./state-rows";
import { statePathOf } from "./state-text";
import { NodeLink, type StateLinks, StepTasks } from "./step-tasks";
import "./state-tool.css";

/** A run of this few channels opens its first one: the page is never one line on an empty sheet. */
const FEW_ROWS = 5;

interface StateToolProps {
	run: RunDetail;
	/** The run's rows: a write leads to the calls behind it. */
	calls: CallRow[];
	liveSeq: number;
	/** Opened from a Client `change` row: the write it names (one-design#D13). */
	fromClient?: FromClient;
	onBackToClient: () => void;
	onOpenCall: (number: string) => void;
	onOpenNode: (node: string, task?: string) => void;
	pickedCall?: string;
}

export function StateTool(props: StateToolProps) {
	const { run } = props;
	const reading = useReadJson<RunStateView>(
		statePathOf(run.graphId, run.name),
		props.liveSeq,
	);
	if (!reading)
		return (
			<div className="empty" data-testid="state-reading">
				reading the state…
			</div>
		);
	if ("problem" in reading)
		return (
			<div className="empty" data-testid="state-read-failed">
				the state could not be read ({reading.problem})
			</div>
		);
	if (!reading.value.hasState)
		return (
			<div className="empty" data-testid="state-none">
				No checkpoint was recorded for this run.
			</div>
		);
	return <StateOfRun {...props} view={reading.value} />;
}

function StateOfRun(props: StateToolProps & { view: RunStateView }) {
	const { view, fromClient, calls } = props;
	const run =
		view.runs.find((each) => each.run === view.run) ?? view.runs.at(-1);
	const steps = useMemo(() => (run ? rootStepsOf(run) : []), [run]);
	const [opened, setOpened] = useKept<StateOpened>(
		stateKeyOf(props.run.graphId, props.run.name),
		() =>
			fromClient ? { step: fromClient.step, channel: fromClient.channel } : {},
	);
	const at = steps.findIndex((each) => each.step.step === opened.step);
	const stepAt = opened.step === undefined || at < 0 ? undefined : at;
	const step = stepAt === undefined ? undefined : steps[stepAt];
	const snapshot = useReadJson<StateSnapshot>(
		run &&
			`${statePathOf(view.graphId, run.run)}/snapshot${step ? `?checkpoint=${encodeURIComponent(step.step.checkpointId)}` : ""}`,
		props.liveSeq,
	);
	const held =
		snapshot && "value" in snapshot ? snapshot.value.rows : undefined;
	const rows = useMemo(
		() => (run ? channelRowsOf(view, run, steps, held ?? []) : []),
		[view, run, steps, held],
	);
	const linked = useMemo(() => linkCalls(props.run, calls), [props.run, calls]);
	if (!run) return null;
	const misfit = rows.filter((row) => row.misfits.length > 0);
	const openedKey =
		opened.channel === undefined
			? rows.length <= FEW_ROWS
				? groupsOf(rows)[0]?.rows[0]?.key
				: undefined
			: (opened.channel ?? undefined);
	const row = rows.find((each) => each.key === openedKey);
	const open = (channel: string | null) => setOpened({ ...opened, channel });
	const links: StateLinks = {
		onStep: (wanted) => setOpened({ channel: openedKey ?? null, step: wanted }),
		onOpenNode: (node, atStep) =>
			props.onOpenNode(
				node,
				props.run.tasks.find(
					(task) =>
						!task.namespace && task.node === node && task.step === atStep,
				)?.taskId,
			),
		onOpenCall: props.onOpenCall,
		callsOf: (atStep, node) => callsOfStep(props.run, linked, atStep, node),
		pickedCall: props.pickedCall,
	};
	const channelCount = Math.max(view.channels.length, run.ranked.length);
	return (
		<DevTool
			name="state"
			className="state-tool fill"
			testId="state-tool"
			followsKeys={row !== undefined}
			context={run.address}
			placeholder="Filter channels"
			facts={
				<>
					<Fact
						lead
						value={run.seeding ? run.seeding.channels : run.ranked.length}
						label={`of ${countOf(channelCount, "channel")} ${run.seeding ? "set: this run started its thread" : "changed"}`}
					/>
					<Fact
						value={steps.length}
						label={steps.length === 1 ? "step" : "steps"}
					/>
					{view.runs.length > 1 && (
						<Fact
							value={`run ${run.turn}`}
							label={`of ${view.runs.length} on its thread`}
							title="the run menu in the header compares them"
						/>
					)}
					{misfit.length > 0 && (
						<span className="fact warn">
							<button
								type="button"
								onClick={() => setOpened({ channel: misfit[0]?.key })}
							>
								{countOf(misfit.length, "channel")} of another type than
								declared
							</button>
						</span>
					)}
				</>
			}
		>
			{(filter) => {
				const shown = rows.filter((each) =>
					matchesFilter(
						filter,
						each.channel,
						each.subgraph ?? "",
						changeBrief(each) ?? "",
						valueThenWords(valueThenOf(each, stepAt)),
						...each.writers,
					),
				);
				const groups = groupsOf(shown);
				const order = groups.flatMap((group) => group.rows);
				const place = row ? order.indexOf(row) : -1;
				const openAt = (index: number) => {
					const next = place < 0 ? undefined : order[index];
					return next ? () => open(next.key) : undefined;
				};
				return (
					<Split
						label="the channel opened"
						onClose={() => open(null)}
						inspectorKey={`${openedKey}:${stepAt}`}
						inspector={
							row && (
								<>
									<InspectorHead
										title={
											<>
												<span>
													{row.subgraph && `${row.subgraph} › `}
													{row.channel}
												</span>
												<small>{wordsOf(row, stepAt)}</small>
											</>
										}
										onPrevious={openAt(place - 1)}
										onNext={openAt(place + 1)}
										onClose={() => open(null)}
									/>
									<ChannelPane
										key={row.key}
										view={view}
										run={run}
										row={row}
										steps={steps}
										stepAt={stepAt}
										links={links}
										liveSeq={props.liveSeq}
									/>
								</>
							)
						}
					>
						{fromClient && (
							<div className="stepbar" data-component="from-client">
								<span>
									From Client, event {fromClient.row}: the write of{" "}
									<b>{fromClient.channel}</b> at step {fromClient.step}.
								</span>
								<button type="button" onClick={props.onBackToClient}>
									back to Client
								</button>
							</div>
						)}
						{step && (
							<StepTasks
								step={step}
								links={links}
								onEnd={() => setOpened({ channel: openedKey ?? null })}
								onChannel={open}
							/>
						)}
						<ChannelTable
							groups={groups}
							steps={steps}
							stepAt={stepAt}
							seeding={run.seeding !== null}
							reading={held === undefined}
							links={links}
							onStep={(index, channel) =>
								setOpened({
									channel: channel ?? openedKey ?? null,
									step:
										index === stepAt && !channel
											? undefined
											: steps[index]?.step.step,
								})
							}
							openedKey={row?.key}
							onOpen={open}
						/>
					</Split>
				);
			}}
		</DevTool>
	);
}

/** A row's words and its pane's, the same: at a step the value then, at the end what the run did. */
function wordsOf(row: ChannelRow, stepAt?: number): string {
	const value = valueThenWords(valueThenOf(row, stepAt));
	return stepAt === undefined ? (changeBrief(row) ?? value) : value;
}

interface RowGroup {
	title?: string;
	rows: ChannelRow[];
}

/** Changed first, as the bench ranks them; what no model call read after; inside the subgraphs; then what ended as it began. */
function groupsOf(rows: ChannelRow[]): RowGroup[] {
	const own = rows.filter((row) => !row.subgraph);
	const still = own.filter((row) => !row.change);
	const groups: RowGroup[] = [
		{ rows: own.filter((row) => row.change && row.change.tier !== "other") },
		{
			title: "Read by no model call, and not an output",
			rows: own.filter((row) => row.change?.tier === "other"),
		},
		{
			title: "Inside subgraphs",
			rows: rows.filter((row) => row.subgraph),
		},
		{
			title: "Written, and at the end what it was before the run",
			rows: still.filter((row) => row.writtenAt.length > 0),
		},
		{
			title: "Not written by this run",
			rows: still.filter((row) => row.writtenAt.length === 0),
		},
	];
	return groups.filter((group) => group.rows.length > 0);
}

function ChannelTable(props: {
	groups: RowGroup[];
	steps: RootStep[];
	stepAt?: number;
	seeding: boolean;
	/** The state shown is still being read: nothing is said of a value yet. */
	reading: boolean;
	links: StateLinks;
	onStep: (index: number, channel?: string) => void;
	openedKey?: string;
	onOpen: (key: string | null) => void;
}) {
	const { groups, steps, stepAt } = props;
	const { ref: scroller, width } = useWidth<HTMLDivElement>();
	useOpenedRow(scroller, props.openedKey);
	const names = useMemo(
		() =>
			groups.flatMap((group) =>
				group.rows.map((row) =>
					row.subgraph ? [row.subgraph, row.channel] : [row.channel],
				),
			),
		[groups],
	);
	const column = useNameColumn(names, [], width, [], true);
	// one label in every few when there are many, the picked one always
	const every = Math.ceil(steps.length / 14);
	// the steps are one stop for Tab: the arrows go along them
	const stop = stepAt ?? steps.length - 1;
	return (
		<div
			className="dt-pane list state-list"
			ref={scroller}
			style={column.style}
			data-testid="state-channels"
			data-component="state-channels"
		>
			<div className="dt-head">
				<span>channel</span>
				<span>
					{stepAt !== undefined
						? `value after step ${steps[stepAt]?.step.step}`
						: props.seeding
							? "value at the end"
							: "what the run changed"}
				</span>
				{/* biome-ignore lint/a11y/useSemanticElements: the steps stand in a column's head, over the marks they name */}
				<span
					className="steps"
					role="group"
					aria-label="the run's steps"
					title="the run's steps: press one for the state after it, ← → go along them"
					onKeyDown={(event) => {
						const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
						if (by === undefined) return;
						event.preventDefault();
						const next = Math.max(0, Math.min(steps.length - 1, stop + by));
						event.currentTarget.querySelectorAll("button")[next]?.focus();
						if (next !== stepAt) props.onStep(next);
					}}
				>
					{steps.map(({ step }, index) => (
						<button
							type="button"
							key={step.checkpointId}
							tabIndex={index === stop ? 0 : -1}
							aria-pressed={index === stepAt}
							aria-label={`state after step ${step.step}, ${stepWords(step)}`}
							title={`step ${step.step}: ${stepWords(step)}`}
							onClick={() => props.onStep(index)}
						>
							<b>{index % every === 0 || index === stepAt ? step.step : ""}</b>
						</button>
					))}
				</span>
				<span className="col-by">written by</span>
			</div>
			<div className="dt-list">
				{groups.map((group) => (
					<div key={group.title ?? "changed"}>
						{group.title && (
							<div className="state-group">
								{group.title} <span>{group.rows.length}</span>
							</div>
						)}
						{group.rows.map((row) => (
							<ChannelLine
								key={row.key}
								row={row}
								steps={steps}
								stepAt={stepAt}
								reading={props.reading}
								parents={column.parents}
								links={props.links}
								open={row.key === props.openedKey}
								onStep={(index) => props.onStep(index, row.key)}
								onToggle={() =>
									props.onOpen(row.key === props.openedKey ? null : row.key)
								}
							/>
						))}
					</div>
				))}
			</div>
			{groups.length === 0 && (
				<div className="dt-none">No channel matches.</div>
			)}
		</div>
	);
}

function ChannelLine(props: {
	row: ChannelRow;
	steps: RootStep[];
	stepAt?: number;
	reading: boolean;
	parents: boolean;
	links: StateLinks;
	open: boolean;
	onStep: (index: number) => void;
	onToggle: () => void;
}) {
	const { row, steps, stepAt } = props;
	const asValue = stepAt !== undefined || !changeBrief(row);
	const words =
		asValue && props.reading && !row.subgraph ? "…" : wordsOf(row, stepAt);
	const quiet =
		asValue && (stepAt === undefined || !row.writtenAt.includes(stepAt));
	/** The last step this node wrote it at. */
	const stepOfWriter = (writer: string) => {
		const last = row.writtenAt.findLast((each) =>
			steps[each]?.step.nodes.includes(writer),
		);
		return last === undefined ? undefined : steps[last]?.step.step;
	};
	return (
		<DevRow
			className={props.open ? "dt-row open" : "dt-row"}
			address={row.snapshot?.address ?? row.key}
			value={row.snapshot?.value}
			expanded={props.open}
			testId="state-row"
			component="state-channel-row"
			attributes={{ "data-channel": row.channel, "data-open-key": row.key }}
			onOpen={props.onToggle}
		>
			<NameCell
				path={row.subgraph ? [row.subgraph, row.channel] : [row.channel]}
				parents={props.parents}
				title={[row.subgraph, row.channel].filter(Boolean).join(" › ")}
			/>
			<span className={quiet ? "what still" : "what"} title={words}>
				{row.misfits.length > 0 && stepAt === undefined && (
					<em className="remark warn">other type</em>
				)}
				{words}
			</span>
			<span className="steps">
				{steps.map(({ step }, index) => {
					const at = index === stepAt ? " at" : "";
					return row.writtenAt.includes(index) ? (
						<button
							type="button"
							key={step.checkpointId}
							className={`wrote${at}`}
							tabIndex={-1}
							title={`written at step ${step.step} by ${stepWords(step)}: open the write`}
							aria-label={`the write of ${row.channel} at step ${step.step}`}
							onClick={() => props.onStep(index)}
						/>
					) : (
						<i key={step.checkpointId} className={at.trim() || undefined} />
					);
				})}
			</span>
			<span className="col-by" title={row.writers.join(", ")}>
				{row.subgraph
					? row.writers.join(", ")
					: row.writers.map((writer, index) => (
							<span key={writer}>
								{index > 0 && ", "}
								<NodeLink
									node={writer}
									links={props.links}
									step={stepOfWriter(writer)}
								/>
							</span>
						))}
			</span>
		</DevRow>
	);
}
