// One task timeline per namespace (see-graph#D26): bars by arrival, `Send` tasks side by side.
import type { RunDetail, RunTask } from "@graph-bench/contracts";
import { localTimeOf } from "../lib/local-time";
import { drawingIdOf } from "./graph-drawing";

const msOf = (iso: string) => new Date(iso).getTime();

export function TaskTimeline(props: { run: RunDetail }) {
	const { tasks } = props.run;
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
	return (
		<div className="tl" data-testid="task-timeline">
			<div className="tlh">
				Tasks{" "}
				<span className="tlh-n">
					{/* One duration per run: the summary strip's (v4-F9). */}
					{tasks.length} {tasks.length === 1 ? "task" : "tasks"}
				</span>
			</div>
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
							/>
						))}
				</div>
			))}
			<RunCheckpoints run={props.run} />
		</div>
	);
}

function TaskRow(props: {
	task: RunTask;
	start: number;
	span: number;
	nested: boolean;
	runEnded: boolean;
}) {
	const { task } = props;
	const left = ((msOf(task.startedAt) - props.start) / props.span) * 100;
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
	return (
		<div className="tl-row" title={task.error ?? `step ${task.step}`}>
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
