// One task timeline per namespace (see-graph#D26): bars by arrival, `Send` tasks side by side.
import type { RunDetail, RunTask } from "@graph-bench/contracts";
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
					{tasks.length} · {Math.round(span / 100) / 10} s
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
							/>
						))}
				</div>
			))}
		</div>
	);
}

function TaskRow(props: {
	task: RunTask;
	start: number;
	span: number;
	nested: boolean;
}) {
	const { task } = props;
	const left = ((msOf(task.startedAt) - props.start) / props.span) * 100;
	const width = task.endedAt
		? Math.max(
				((msOf(task.endedAt) - msOf(task.startedAt)) / props.span) * 100,
				0.6,
			)
		: 100 - left;
	const state = task.error ? "failed" : task.endedAt ? "ran" : "open";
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
