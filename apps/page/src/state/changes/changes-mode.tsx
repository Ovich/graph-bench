// The Changes mode's mount (graph-bench-large-state#D18): one component the State tool's shell mounts for `changes`.
// Placeholder until T5: the shown run's input, its changes and its steps as the page drew them before.
import type {
	RunStateView,
	StateViewChange,
	StateViewRun,
	StateViewStep,
} from "@graph-bench/contracts";
import { ValueNode } from "../../lib/json-viewer";
import { ChannelDiff } from "../channel-diff";
import type { OpenedDrawer } from "../state-drawers";

type Openers = {
	view: RunStateView;
	onOpen: (drawer: OpenedDrawer) => void;
};

export function ChangesMode(props: {
	view: RunStateView;
	run: StateViewRun;
	/** the header's `/` text */
	filter: string;
	onOpenDrawer: (drawer: OpenedDrawer) => void;
}) {
	const openers: Openers = { view: props.view, onOpen: props.onOpenDrawer };
	const input = inputShownOf(props.run);
	return (
		<div className="st-list" data-testid="state-changes">
			<section className="st-turn cur" data-run={props.run.run}>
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
						<Changes changes={props.run.changes} openers={openers} />
					</div>
				</div>
				<RunSteps steps={props.run.steps} openers={openers} />
			</section>
		</div>
	);
}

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
