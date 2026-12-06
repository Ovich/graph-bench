// The State tool's drawers (graph-bench-state#D11, prototype #1108 `pxChannelPanel`, `pxStepPanel`): a channel's
// declaration and its history over the thread; a step's checkpoint, next, tasks and what each task wrote.
import type {
	ChannelSchemaItem,
	MismatchItem,
	RunStateView,
	StateViewStep,
} from "@graph-bench/contracts";
import { useEffect, useRef } from "react";
import { ValueNode } from "../lib/json-viewer";

export type OpenedDrawer =
	| { kind: "channel"; channel: string }
	| { kind: "step"; step: StateViewStep };

/** Each step of the thread that wrote the channel, in order. */
function historyOf(view: RunStateView, channel: string) {
	return view.runs.flatMap((run) =>
		run.steps.flatMap((step) =>
			step.changes
				.filter((change) => change.channel === channel)
				.map((change) => ({ run, step, change })),
		),
	);
}

export function StateDrawer(props: {
	view: RunStateView;
	opened: OpenedDrawer;
	onClose: () => void;
}) {
	const closeButton = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		closeButton.current?.focus();
	}, []);
	return (
		<aside
			className="st-drawer"
			role="dialog"
			aria-label="details"
			data-testid="state-drawer"
			onKeyDown={(event) => {
				if (event.key === "Escape") props.onClose();
			}}
		>
			<div className="st-dh">
				<button
					type="button"
					className="st-dx"
					ref={closeButton}
					onClick={props.onClose}
				>
					close
				</button>
			</div>
			{props.opened.kind === "channel" ? (
				<ChannelPanel
					view={props.view}
					channel={props.opened.channel}
					declared={props.view.channels.find(
						(each) =>
							each.channel === (props.opened as { channel: string }).channel,
					)}
				/>
			) : (
				<StepPanel step={props.opened.step} />
			)}
		</aside>
	);
}

function ChannelPanel(props: {
	view: RunStateView;
	channel: string;
	declared?: ChannelSchemaItem;
}) {
	const { view, channel, declared } = props;
	const history = historyOf(view, channel);
	const misfits = view.mismatches.filter(
		(mismatch: MismatchItem) =>
			mismatch.path === channel ||
			mismatch.path.startsWith(`${channel}.`) ||
			mismatch.path.startsWith(`${channel}[`),
	);
	const raw = view.declared?.[channel];
	return (
		<div data-testid="state-channel-drawer">
			<div className="st-dt">
				<code className="st-chn">{channel}</code>{" "}
				<span className="f">{view.graphId}</span>
			</div>
			<p className={declared?.description ? "st-desc" : "st-desc f"}>
				{declared?.description ?? "no description in the schema"}
			</p>
			{misfits.map((misfit) => (
				<div className="st-mis" key={misfit.address}>
					value does not fit the declared type: {misfit.path} is {misfit.actual}
					, declared {misfit.expected}
				</div>
			))}
			<table className="st-kv">
				<tbody>
					<tr>
						<td>declared</td>
						<td>
							<code>{declared?.type ?? "not declared"}</code>
						</td>
					</tr>
					<tr>
						<td>in schemas</td>
						<td>{declared?.role ?? "not declared"}</td>
					</tr>
					<tr>
						<td>address</td>
						<td>
							<code>{`${view.address}/state:${channel}`}</code>
						</td>
					</tr>
				</tbody>
			</table>
			<h4>
				History{" "}
				<span className="f">
					{history.length} write{history.length === 1 ? "" : "s"}
				</span>
			</h4>
			<div className="st-hist">
				{history.map(({ run, step, change }) => (
					<div className="st-h" key={`${step.address}`}>
						<div className="st-hm">
							<b>
								{step.namespace ? `${step.namespace} › ` : ""}
								{change.writer ?? "an unknown task"}
							</b>{" "}
							<span className="f">
								run {run.turn} · step {step.step} · {step.source ?? "?"}
							</span>
						</div>
						<ValueNode
							name={null}
							value={change.new}
							path={channel}
							depth={1}
						/>
					</div>
				))}
			</div>
			{raw !== undefined && (
				<details className="st-schema">
					<summary>Declared schema</summary>
					<pre className="jv-json">
						{JSON.stringify({ [channel]: raw }, null, 2)}
					</pre>
				</details>
			)}
		</div>
	);
}

function StepPanel(props: { step: StateViewStep }) {
	const { step } = props;
	return (
		<div data-testid="state-step-drawer">
			<div className="st-dt">
				<b>step {step.step}</b>{" "}
				<span className="f">
					{step.namespace ? `${step.namespace} · ` : ""}
					{step.nodes.join(", ")}
				</span>
			</div>
			<table className="st-kv">
				<tbody>
					<tr>
						<td>source</td>
						<td>
							<code>{step.source ?? "?"}</code>
						</td>
					</tr>
					<tr>
						<td>next</td>
						<td>
							{step.next.length ? (
								step.next.map((node) => <code key={node}>{node} </code>)
							) : (
								<span className="f">[] (the run ends here)</span>
							)}
						</td>
					</tr>
					<tr>
						<td>checkpoint</td>
						<td>
							<code>{step.checkpointId}</code>
						</td>
					</tr>
					<tr>
						<td>address</td>
						<td>
							<code>{step.address}</code>
						</td>
					</tr>
				</tbody>
			</table>
			<h4>
				task results{" "}
				<span className="f">each task that wrote this checkpoint</span>
			</h4>
			{step.tasks.length ? (
				step.tasks.map((task) => (
					<div className="st-tr" key={task.taskId}>
						<code>{task.node}</code> <span className="f">{task.taskId}</span>{" "}
						<span className="f">→</span>{" "}
						{task.wrote.length ? (
							task.wrote.map((channel) => (
								<code className="st-chn" key={channel}>
									{channel}{" "}
								</code>
							))
						) : (
							<span className="f">no channel written</span>
						)}
					</div>
				))
			) : (
				<span className="f">
					{step.source === "input"
						? "none: the input, written by __start__"
						: "none recorded"}
				</span>
			)}
		</div>
	);
}
