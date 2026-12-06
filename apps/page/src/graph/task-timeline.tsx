// The run's timeline (see-graph#D26, graph-bench-state#D13): one lane per task, by namespace, on a seconds axis.
import type { RunDetail, RunTask } from "@graph-bench/contracts";
import { useState } from "react";
import { localTimeOf } from "../lib/local-time";
import { drawingIdOf, highlightedNodeOf } from "./graph-drawing";
import { timelineOpeningOf } from "./timeline-opening";

const msOf = (iso: string) => new Date(iso).getTime();

/** Seconds between the axis's ticks: the first of these that leaves at most 8 ticks. */
const TICK_STEPS_S = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const MOST_TICKS = 8;

const secondsText = (ms: number) =>
	`${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;

/** The timeline (graph-bench-state#D13, #D28): collapsed to one line unless the run's view opens it by itself. */
export function TaskTimeline(props: {
	run: RunDetail;
	callMs: number[];
	/** A task hovered or focused: the graph node it lit, or none when left. */
	onHighlight?: (nodeId: string | null) => void;
}) {
	const { tasks } = props.run;
	const runKey = `${props.run.graphId}/${props.run.name}`;
	const opening = timelineOpeningOf(tasks, props.callMs);
	// the person's own toggle holds for the run it was made on
	const [toggled, setToggled] = useState<{ runKey: string; open: boolean }>();
	const open = toggled?.runKey === runKey ? toggled.open : opening !== null;
	const start = Math.min(...tasks.map((task) => msOf(task.startedAt)));
	const lastSeen = Math.max(
		...tasks.map((task) => msOf(task.endedAt ?? task.startedAt)),
		props.run.endedAt ? msOf(props.run.endedAt) : 0,
	);
	const span = Math.max(lastSeen - start, 1);
	const namespaces = [
		...new Set(
			tasks.map((task) =>
				task.namespace
					.split("|")
					.filter(Boolean)
					.map((segment) => segment.split(":")[0])
					.join(":"),
			),
		),
	];
	const nodes = [...new Set(tasks.map((task) => task.node))];
	return (
		<details
			className="tl"
			data-testid="task-timeline"
			data-component="graph-timeline"
			open={open}
			onToggle={(event) => {
				const nowOpen = event.currentTarget.open;
				if (nowOpen !== open) setToggled({ runKey, open: nowOpen });
			}}
		>
			<summary className="tlh">
				tasks{" "}
				<span className="tlh-n">
					{tasks.length} {tasks.length === 1 ? "task" : "tasks"} over{" "}
					{secondsText(span)}: {nodes.join(", ")}
					{opening && ` · opened: ${opening}`}
				</span>
			</summary>
			<SecondsAxis span={span} />
			{namespaces.map((namespace) => (
				<div key={namespace || "root"} className="tl-group">
					{namespace && <div className="tl-ns">{namespace}</div>}
					{tasks
						.filter(
							(task) =>
								drawingIdOf(task).split(":").slice(0, -1).join(":") ===
								namespace,
						)
						.map((task) => (
							<TaskRow
								key={task.taskId}
								task={task}
								start={start}
								span={span}
								nested={namespace !== ""}
								runEnded={props.run.endedAt !== undefined}
								onHighlight={props.onHighlight}
							/>
						))}
				</div>
			))}
			<RunCheckpoints run={props.run} />
		</details>
	);
}

/** Seconds from the run's first task, along the lanes. */
function SecondsAxis(props: { span: number }) {
	const stepS =
		TICK_STEPS_S.find((each) => props.span / 1000 / each <= MOST_TICKS) ?? 600;
	const ticks = Array.from(
		{ length: Math.floor(props.span / 1000 / stepS) + 1 },
		(_, index) => index * stepS * 1000,
	);
	return (
		<div className="tl-row tasks-axis" data-testid="timeline-axis">
			<span className="lab" />
			<span className="lane">
				{ticks.map((ms) => (
					<span
						key={ms}
						className="tick"
						style={{ left: `${(ms / props.span) * 100}%` }}
					>
						{secondsText(ms)}
					</span>
				))}
			</span>
		</div>
	);
}

function TaskRow(props: {
	task: RunTask;
	start: number;
	span: number;
	nested: boolean;
	runEnded: boolean;
	onHighlight?: (nodeId: string | null) => void;
}) {
	const { task } = props;
	const startMs = msOf(task.startedAt) - props.start;
	const left = (startMs / props.span) * 100;
	const width = task.endedAt
		? Math.max(
				((msOf(task.endedAt) - msOf(task.startedAt)) / props.span) * 100,
				0.6,
			)
		: 100 - left;
	// A task with no end in a run that ended is drawn by the run's end, never as still running (v2-F7).
	const state = task.error
		? "failed"
		: task.endedAt || props.runEnded
			? "ran"
			: "open";
	const took = task.endedAt
		? `took ${secondsText(msOf(task.endedAt) - msOf(task.startedAt))}`
		: "no end recorded";
	return (
		// A row takes the focus so the keyboard lights its node as the pointer does; it acts on nothing, so it is no button.
		// biome-ignore lint/a11y/noStaticElementInteractions: hover and focus only light the graph's node.
		<div
			className="tl-row task"
			// biome-ignore lint/a11y/noNoninteractiveTabindex: see above.
			tabIndex={0}
			data-testid={`task-row-${task.taskId}`}
			onMouseEnter={() => props.onHighlight?.(highlightedNodeOf(task))}
			onMouseLeave={() => props.onHighlight?.(null)}
			onFocus={() => props.onHighlight?.(highlightedNodeOf(task))}
			onBlur={() => props.onHighlight?.(null)}
			title={`${task.node} · step ${task.step} · starts at ${secondsText(startMs)} · ${took}${task.error ? ` · ${task.error}` : ""}`}
		>
			<span className="lab" style={{ paddingLeft: props.nested ? 14 : 0 }}>
				{task.node}
			</span>
			<span className="lane">
				<span
					className={`bar ${state}`}
					style={{ left: `${left}%`, width: `${width}%` }}
				/>
			</span>
		</div>
	);
}

const clockOf = (iso: string) => localTimeOf(iso);

/** The run's checkpoints as the records hold them, disclosed under Tasks (calls#D36; sprint 2's `--checkpoints` lens). */
function RunCheckpoints(props: { run: RunDetail }) {
	const { checkpoints } = props.run;
	if (checkpoints.length === 0) return null;
	return (
		<details className="tl-checkpoints" data-testid="run-checkpoints">
			<summary>
				Checkpoints <span className="f">{checkpoints.length}</span>
			</summary>
			<table>
				<thead>
					<tr>
						<th>at</th>
						<th>ns</th>
						<th className="r">step</th>
						<th>checkpoint</th>
					</tr>
				</thead>
				<tbody>
					{checkpoints.map((checkpoint) => (
						<tr key={`${checkpoint.namespace}|${checkpoint.checkpointId}`}>
							<td>{clockOf(checkpoint.createdAt)}</td>
							<td>{checkpoint.namespace || "·"}</td>
							<td className="r">{checkpoint.step}</td>
							<td className="f">{checkpoint.checkpointId.slice(0, 20)}</td>
						</tr>
					))}
				</tbody>
			</table>
		</details>
	);
}
