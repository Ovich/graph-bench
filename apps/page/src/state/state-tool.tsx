// The State tool (graph-bench-state#D11, US10, prototype #1108 story "proposed: threads and state"): a run's state
// across the runs of its thread (each run's input, what it changed, its metrics) and across the steps of one run (the
// nodes that ran, the channels they changed, a subgraph's steps nested). Every value from `/api/state` (`State.view`).
import type {
	RunStateView,
	StateViewChange,
	StateViewRun,
	StateViewStep,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { useReadJson } from "../lib/use-read-json";
import { ChannelDiff } from "./channel-diff";
import { type OpenedDrawer, StateDrawer } from "./state-drawers";
import "./state-tool.css";
import { ValueNode } from "./value-inspector";

export const statePathOf = (graphId: string, runName: string) =>
	`/api/state/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}`;

type Openers = {
	view: RunStateView;
	onOpen: (drawer: OpenedDrawer) => void;
};

export function StateTool(props: {
	graphId: string;
	runName: string;
	liveSeq: number;
}) {
	const reading = useReadJson<RunStateView>(
		statePathOf(props.graphId, props.runName),
		props.liveSeq,
	);
	const [opened, setOpened] = useState<OpenedDrawer | null>(null);
	const [openRun, setOpenRun] = useState<string | null>(null);
	const list = useRef<HTMLDivElement>(null);
	// a run chosen in the run menu scrolls to its block
	useEffect(() => {
		list.current
			?.querySelector(`[data-run="${CSS.escape(props.runName)}"]`)
			?.scrollIntoView({ block: "start" });
	}, [props.runName]);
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
	const view = reading.value;
	if (!view.hasState)
		return (
			<div className="empty" data-testid="state-none">
				no checkpoint state recorded for this run (recorded before gbench kept
				it, or the server sent none)
			</div>
		);
	const openers: Openers = { view, onOpen: setOpened };
	const thread = view.runs.length > 1;
	return (
		<div
			className={opened ? "state-tool split" : "state-tool"}
			data-testid="state-tool"
		>
			{thread && <ThreadSummary view={view} />}
			<InspectorBar list={list} />
			<div className="st-list" ref={list} data-testid="state-list">
				{thread ? (
					view.runs.map((run) => (
						<RunBlock
							key={run.run}
							run={run}
							current={run.run === props.runName}
							open={openRun === run.run}
							onToggle={() => setOpenRun(openRun === run.run ? null : run.run)}
							openers={openers}
						/>
					))
				) : (
					<section className="st-turn cur" data-run={view.runs[0]?.run}>
						<RunSteps steps={view.runs[0]?.steps ?? []} openers={openers} />
					</section>
				)}
			</div>
			{opened && (
				<StateDrawer
					view={view}
					opened={opened}
					onClose={() => setOpened(null)}
				/>
			)}
		</div>
	);
}

/** Dollars as the page says them (D16): under $0.0001 as `< $0.0001`. */
const usd = (amount: number | null) =>
	amount === null
		? "—"
		: amount > 0 && amount < 0.0001
			? "< $0.0001"
			: `$${amount.toFixed(amount < 0.01 ? 4 : 2)}`;
const share = (readShare: number | null) =>
	readShare === null ? "" : ` · ${Math.round(readShare * 100)}% cache read`;

/** The run's input, dropped when it is only the message the run appended first (prototype p-threads 1). */
function inputShownOf(run: StateViewRun): [string, unknown][] {
	if (!run.input || typeof run.input !== "object") return [];
	const entries = Object.entries(run.input as Record<string, unknown>);
	const given = (run.input as { messages?: unknown }).messages;
	const messages = run.changes.find((change) => change.channel === "messages");
	if (entries.length !== 1 || !Array.isArray(given) || given.length !== 1)
		return entries;
	const before = Array.isArray(messages?.old) ? messages.old.length : 0;
	const appended = Array.isArray(messages?.new)
		? (messages.new[before] as { content?: unknown } | undefined)
		: undefined;
	const sent = given[0] as { content?: unknown } | undefined;
	return appended &&
		sent &&
		JSON.stringify(appended.content) === JSON.stringify(sent.content)
		? []
		: entries;
}
const seconds = (ms: number | null) =>
	ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`;
const clock = (at: string) => new Date(at).toLocaleTimeString();

function ThreadSummary(props: { view: RunStateView }) {
	const { view } = props;
	const cost = view.runs.reduce(
		(sum, run) => (run.costUsd === null ? sum : (sum ?? 0) + run.costUsd),
		null as number | null,
	);
	const changed = [
		...new Set(view.runs.flatMap((run) => run.changes.map((c) => c.channel))),
	];
	return (
		<div className="st-sum" data-testid="state-thread-summary">
			<span>
				<i>thread</i>
				<b>{view.threadId.slice(0, 8)}</b>
			</span>
			<span>
				<i>runs</i>
				{view.runs.length}
			</span>
			<span>
				<i>started</i>
				{clock(view.runs[0]?.startedAt ?? "")}
			</span>
			<span>
				<i>cost</i>
				{usd(cost)}
			</span>
			<span>
				<i>channels changed</i>
				{changed.map((channel) => (
					<code key={channel}>{channel} </code>
				))}
			</span>
			<span className="st-addr">
				<i>address</i>
				<code>{view.address}</code>
			</span>
		</div>
	);
}

/** The filter, expand all and collapse all, over the list's values. */
function InspectorBar(props: { list: React.RefObject<HTMLDivElement | null> }) {
	const setAll = (open: boolean) =>
		props.list.current?.querySelectorAll("details").forEach((details) => {
			details.open = open;
		});
	const filter = (typed: string) => {
		const root = props.list.current;
		if (!root) return;
		const wanted = typed.trim().toLowerCase();
		for (const row of root.querySelectorAll<HTMLElement>(".st-row")) {
			row.classList.remove("st-hit", "st-dim");
			if (!wanted) continue;
			const path = row.dataset.path ?? row.parentElement?.dataset.path ?? "";
			const hit =
				row.textContent?.toLowerCase().includes(wanted) ||
				path.toLowerCase().includes(wanted);
			row.classList.add(hit ? "st-hit" : "st-dim");
			if (hit)
				for (
					let up = row.parentElement;
					up && up !== root;
					up = up.parentElement
				)
					if (up instanceof HTMLDetailsElement) up.open = true;
		}
	};
	return (
		<div className="st-bar" data-testid="state-bar">
			<input
				type="search"
				placeholder="filter keys and values"
				aria-label="filter keys and values"
				onInput={(event) => filter(event.currentTarget.value)}
			/>
			<button type="button" onClick={() => setAll(true)}>
				expand all
			</button>
			<button type="button" onClick={() => setAll(false)}>
				collapse all
			</button>
		</div>
	);
}

function Changes(props: { changes: StateViewChange[]; openers: Openers }) {
	const { view, onOpen } = props.openers;
	if (props.changes.length === 0)
		return <div className="f">no channel changed</div>;
	return (
		<>
			{props.changes.map((change) => (
				<ChannelDiff
					key={change.channel}
					change={change}
					declared={view.channels.find((c) => c.channel === change.channel)}
					misfit={
						view.mismatches.find(
							(m) =>
								m.path === change.channel ||
								m.path.startsWith(`${change.channel}.`) ||
								m.path.startsWith(`${change.channel}[`),
						)?.expected
					}
					onOpenChannel={(channel) => onOpen({ kind: "channel", channel })}
				/>
			))}
		</>
	);
}

function RunBlock(props: {
	run: StateViewRun;
	current: boolean;
	open: boolean;
	onToggle: () => void;
	openers: Openers;
}) {
	const { run } = props;
	const input = inputShownOf(run);
	return (
		<section
			className={props.current ? "st-turn cur" : "st-turn"}
			data-run={run.run}
			data-testid="state-run"
		>
			{input.length > 0 && (
				<div className="st-in">
					<i>input</i>
					<div>
						{input.map(([key, value]) => (
							<ValueNode
								key={key}
								name={key}
								value={value}
								path={`input.${key}`}
								depth={1}
							/>
						))}
					</div>
				</div>
			)}
			<div className="st-st">
				<i>state</i>
				<div>
					<Changes changes={run.changes} openers={props.openers} />
				</div>
			</div>
			<button
				type="button"
				className="st-line"
				aria-expanded={props.open}
				onClick={props.onToggle}
			>
				<span className="st-chev">{props.open ? "▾" : "▸"}</span>
				<b>run {run.turn}</b>
				<span className="f">
					{clock(run.startedAt)} · {run.calls} call
					{run.calls === 1 ? "" : "s"} · {seconds(run.ms)} · {usd(run.costUsd)}
					{share(run.readShare)}
				</span>
				<span className="f st-hint">
					{props.open ? "" : `${run.steps.length} steps`}
				</span>
			</button>
			{props.open && (
				<div className="st-x">
					<RunSteps steps={run.steps} openers={props.openers} />
				</div>
			)}
		</section>
	);
}

type NestedStep = { step: StateViewStep; inner: StateViewStep[] };

/** Root steps in order, each with the subgraph steps that ran inside it (they come before the checkpoint it writes). */
function nestedStepsOf(steps: StateViewStep[]): NestedStep[] {
	const nested: NestedStep[] = [];
	let pending: StateViewStep[] = [];
	for (const step of steps)
		if (step.namespace) pending.push(step);
		else {
			nested.push({ step, inner: pending });
			pending = [];
		}
	const last = nested.at(-1);
	if (pending.length && last) last.inner.push(...pending);
	return nested;
}

function RunSteps(props: { steps: StateViewStep[]; openers: Openers }) {
	return (
		<div className="st-steps" data-testid="state-steps">
			{nestedStepsOf(props.steps).map(({ step, inner }) => (
				<StepRow
					key={step.address}
					step={step}
					inner={inner}
					openers={props.openers}
				/>
			))}
		</div>
	);
}

function StepRow(props: {
	step: StateViewStep;
	inner: StateViewStep[];
	openers: Openers;
	nestedIn?: boolean;
}) {
	const { step, inner } = props;
	const namespaces = [...new Set(inner.map((each) => each.namespace))];
	return (
		<div
			className={props.nestedIn ? "st-step in" : "st-step"}
			data-testid="state-step"
		>
			<button
				type="button"
				className="st-sn"
				title="checkpoint: source, next, tasks, id"
				onClick={() => props.openers.onOpen({ kind: "step", step })}
			>
				step {step.step}
				<span className="f">{step.source ?? ""}</span>
			</button>
			<div className="st-sb">
				<div className="st-nodes">
					{step.nodes.map((node) => (
						<code key={node}>{node}</code>
					))}
					<span className="f st-addr">{step.address}</span>
				</div>
				<Changes changes={step.changes} openers={props.openers} />
				{namespaces.map((namespace) => {
					const own = inner.filter((each) => each.namespace === namespace);
					return (
						<details
							className="st-ns"
							open
							key={namespace}
							data-testid="state-subgraph"
						>
							<summary>
								<code>{namespace}</code>
								<span className="f">namespace · {own.length} steps</span>
							</summary>
							{own.map((each) => (
								<StepRow
									key={each.address}
									step={each}
									inner={[]}
									openers={props.openers}
									nestedIn
								/>
							))}
						</details>
					);
				})}
			</div>
		</div>
	);
}
