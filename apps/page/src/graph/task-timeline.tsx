// The run's tasks, a line a node as the drawing names it, on the run's clock: every task of the node a bar, those that
// overlapped one above the other. A model call that failed is marked on its node's line at its own time, whether or not
// its task went on. A line opens its node, a bar its task; the playback's moment is one line across them all.
import type { CallRow, RunDetail, RunTask } from "@graph-bench/contracts";
import { useState } from "react";
import { type CallLinks, callNodeOf, taskNodeOf } from "../calls";
import { countOf } from "../lib/amount-words";
import { ClockGrid, ClockHead, clockWords } from "../lib/clock";
import type { GraphOpened } from "../lib/kept";
import { localTimeOf } from "../lib/local-time";
import { ToolRow } from "../lib/tool-page";
import { highlightedNodeOf } from "./graph-drawing";

const msOf = (iso: string) => Date.parse(iso);
const BAR = 9;
const LANES_MAX = 6;

interface PlacedTask {
	task: RunTask;
	fromMs: number;
	toMs: number;
	lane: number;
}

/** Inside a subgraph, with no end in a run that ended: its start is only not before, so it stands nowhere on the clock. */
export const isPlaceless = (task: RunTask, run: RunDetail): boolean =>
	!!task.namespace && !task.endedAt && run.endedAt !== undefined;

function placed(
	tasks: RunTask[],
	startMs: number,
	spanMs: number,
	isOver: boolean,
) {
	const ends: number[] = [];
	const items = [...tasks]
		.sort((a, b) => msOf(a.startedAt) - msOf(b.startedAt))
		.map((task): PlacedTask => {
			// a checkpoint may be written just before the run says it began
			const fromMs = Math.max(0, msOf(task.startedAt) - startMs);
			// with no end recorded in a run that ended, where it began is all that is known
			const toMs = task.endedAt
				? Math.max(fromMs, msOf(task.endedAt) - startMs)
				: isOver
					? fromMs
					: spanMs;
			let lane = ends.findIndex((end) => end <= fromMs);
			if (lane < 0) lane = Math.min(ends.length, LANES_MAX - 1);
			ends[lane] = Math.max(ends[lane] ?? 0, toMs);
			return { task, fromMs, toMs, lane };
		});
	return { items, lanes: Math.max(1, ends.length) };
}

/** `step 9`, as State counts; inside a subgraph, the run's step that held it. */
export function stepWordsOf(task: RunTask, links: CallLinks): string {
	const root = links.rootStepOf.get(task.taskId);
	return task.namespace
		? root === undefined
			? "inside a subgraph"
			: `inside step ${root}`
		: `step ${task.step}`;
}

export function TaskTimeline(props: {
	run: RunDetail;
	links: CallLinks;
	failedCalls: CallRow[];
	/** Subgraphs are drawn closed: their own tasks have no line. */
	closed: boolean;
	/** The playback's moment, ms from the run's start; none at its end. */
	momentMs?: number;
	opened: GraphOpened;
	onOpen: (opened: GraphOpened) => void;
	/** A line hovered or focused: the graph node it lights, or none when left. */
	onHighlight?: (nodeId: string | null) => void;
}) {
	const { run, links, momentMs, opened } = props;
	const startMs = msOf(run.startedAt);
	const spanMs = Math.max(
		1,
		(run.endedAt ? msOf(run.endedAt) : Date.now()) - startMs,
		...run.tasks.map((task) => msOf(task.endedAt ?? task.startedAt) - startMs),
	);
	const lane = { fromMs: 0, toMs: spanMs };
	const at = (ms: number) => `${(ms / spanMs) * 100}%`;
	const nodes = [
		...Map.groupBy(
			run.tasks.filter((task) => !props.closed || !task.namespace),
			taskNodeOf,
		),
	];
	return (
		<section
			className="tasks"
			data-testid="task-timeline"
			data-component="graph-timeline"
		>
			<div className="task-line head">
				<span>step</span>
				<ClockHead lane={lane} whole wide />
			</div>
			{nodes.map(([id, tasks]) => {
				const { items, lanes } = placed(
					tasks.filter((task) => !isPlaceless(task, run)),
					startMs,
					spanMs,
					run.endedAt !== undefined,
				);
				const lit = tasks[0]
					? props.closed
						? highlightedNodeOf(tasks[0])
						: id
					: null;
				const path = id.split(":");
				const failed = props.failedCalls.filter((call) => {
					const node = callNodeOf(call);
					return (
						node === id ||
						// a closed subgraph's line stands for what ran inside
						(props.closed && node.startsWith(`${id}:`))
					);
				});
				return (
					// biome-ignore lint/a11y/noStaticElementInteractions: the highlight follows the pointer and the focus of the line
					<div
						key={id}
						onMouseEnter={() => props.onHighlight?.(lit)}
						onMouseLeave={() => props.onHighlight?.(null)}
						onFocus={() => props.onHighlight?.(lit)}
						onBlur={() => props.onHighlight?.(null)}
					>
						<ToolRow
							className={`task-line${opened.node === id ? " open" : ""}`}
							testId={`task-row-${id}`}
							expanded={opened.node === id}
							onOpen={() =>
								props.onOpen(opened.node === id ? {} : { node: id })
							}
						>
							<span className="task-name">
								{path.length > 1 && <i>{path.slice(0, -1).join(" › ")} › </i>}
								{path.at(-1)}
								{tasks.length > 1 && <small>×{tasks.length}</small>}
								{failed.length > 0 && (
									<small className="failed">
										{countOf(failed.length, "failed call")}
									</small>
								)}
							</span>
							<span className="task-box">
								<span className="task-lane" style={{ height: lanes * BAR + 4 }}>
									<ClockGrid lane={lane} wide />
									{items.map(({ task, fromMs, toMs, lane: row }) => (
										<button
											type="button"
											tabIndex={-1}
											key={task.taskId}
											className={[
												task.error
													? "failed"
													: task.endedAt || run.endedAt
														? ""
														: "running",
												opened.task === task.taskId ? "on" : "",
												!task.endedAt && run.endedAt ? "no-end" : "",
												task.isStepTime ? "step-time" : "",
												momentMs !== undefined && fromMs > momentMs
													? "later"
													: "",
											]
												.filter(Boolean)
												.join(" ")}
											style={{
												left: at(fromMs),
												width: at(toMs - fromMs),
												top: row * BAR + 2,
											}}
											title={`${path.join(" › ")}, ${stepWordsOf(task, links)}: from ${clockWords(fromMs)}, ${task.endedAt ? `${task.isStepTime ? "its step took" : "took"} ${clockWords(toMs - fromMs)}` : "no end recorded"}${task.error ? `; ${task.error}` : ""}`}
											onClick={() =>
												props.onOpen({ node: id, task: task.taskId })
											}
										/>
									))}
									{failed.map((call) => {
										const sent = call.sentAt
											? Math.max(0, msOf(call.sentAt) - startMs)
											: 0;
										return (
											<em
												key={call.seq}
												title={`call ${call.number} failed ${clockWords(sent)} into the run: ${call.error ?? ""}`}
												style={{ left: at(sent), width: at(call.tookMs ?? 0) }}
											/>
										);
									})}
								</span>
								{momentMs !== undefined && (
									<i className="moment" style={{ left: at(momentMs) }} />
								)}
							</span>
						</ToolRow>
					</div>
				);
			})}
			<RunCheckpoints run={run} />
		</section>
	);
}

/** The run's checkpoints as the records hold them, disclosed under the tasks (calls#D36). */
function RunCheckpoints(props: { run: RunDetail }) {
	const [open, setOpen] = useState(false);
	const { checkpoints } = props.run;
	if (checkpoints.length === 0) return null;
	return (
		<details
			className="tl-checkpoints"
			data-testid="run-checkpoints"
			open={open}
			onToggle={(event) => setOpen(event.currentTarget.open)}
		>
			<summary>{countOf(checkpoints.length, "checkpoint")}</summary>
			<table>
				<thead>
					<tr>
						<th>at</th>
						<th>in</th>
						<th className="r" title="a subgraph counts its own steps">
							step there
						</th>
						<th>checkpoint</th>
					</tr>
				</thead>
				<tbody>
					{checkpoints.map((checkpoint) => (
						<tr key={`${checkpoint.namespace}|${checkpoint.checkpointId}`}>
							<td>
								{checkpoint.createdAt ? localTimeOf(checkpoint.createdAt) : "—"}
							</td>
							<td>{checkpoint.namespace || "the graph"}</td>
							<td className="r">{checkpoint.step}</td>
							<td className="f">{checkpoint.checkpointId.slice(0, 20)}</td>
						</tr>
					))}
				</tbody>
			</table>
		</details>
	);
}
