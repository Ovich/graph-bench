// A node opened on Graph: each of its tasks, when it ran, what it wrote to the state and the model calls it made. The
// step and the channel lead to State, the call to Calls.
import type {
	CallRow,
	RunDetail,
	RunStateView,
	RunTask,
} from "@graph-bench/contracts";
import { useEffect, useMemo, useRef } from "react";
import { type CallLinks, CallNumbers, taskNodeOf } from "../calls";
import { clockWords } from "../lib/clock";
import type { GraphOpened } from "../lib/kept";
import { useReadJson } from "../lib/use-read-json";
import { statePathOf } from "../state";
import { isPlaceless, stepWordsOf } from "./task-timeline";

/** Where Graph leads. */
export interface GraphLinks {
	onOpenCall: (number: string) => void;
	onOpenStep: (step: number, channel?: string) => void;
}

/** What each task wrote, from the run's state: by the task's id. */
function useWrote(run: RunDetail, liveSeq: number): Map<string, string[]> {
	const reading = useReadJson<RunStateView>(
		statePathOf(run.graphId, run.name),
		liveSeq,
	);
	return useMemo(() => {
		const view = reading && "value" in reading ? reading.value : undefined;
		const own = view?.runs.find((each) => each.run === run.name);
		return new Map(
			(own?.steps ?? []).flatMap((step) =>
				step.tasks.map((task): [string, string[]] => [task.taskId, task.wrote]),
			),
		);
	}, [reading, run.name]);
}

export function NodePane(props: {
	run: RunDetail;
	node: string;
	opened: GraphOpened;
	links: CallLinks;
	to: GraphLinks;
	pickedCall?: string;
	/** The run's tasks were not recorded: the calls that tell of the step. */
	calls?: CallRow[];
	liveSeq: number;
}) {
	const { run, node } = props;
	const tasks = run.tasks.filter((task) => taskNodeOf(task) === node);
	const wrote = useWrote(run, props.liveSeq);
	const list = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another task opened is brought into view.
	useEffect(() => {
		list.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" });
	}, [props.opened.task, node]);
	if (props.calls)
		return (
			<div className="nodenone" data-testid="node-recorded">
				{props.calls.length > 0 && (
					<p>
						Its calls:{" "}
						<CallNumbers
							calls={props.calls}
							picked={props.pickedCall}
							onOpen={props.to.onOpenCall}
						/>
					</p>
				)}
				<p>
					{props.calls.length > 0 ? "When" : "Whether"} it ran, and what it
					wrote to the state, is not recorded:{" "}
					{run.tasks.length > 0 ? "its subgraph's" : "the run's"} steps were not
					kept.
				</p>
			</div>
		);
	if (tasks.length === 0)
		return <p className="nodenone">It did not run in this run.</p>;
	return (
		<div className="nodetasks" ref={list} data-testid="node-tasks">
			<div className="nodetask head">
				<span>step</span>
				<span>from</span>
				<span>took</span>
				<span>wrote</span>
				<span>model calls</span>
			</div>
			{tasks.map((task) => (
				<TaskLine
					key={task.taskId}
					{...props}
					task={task}
					wrote={wrote.get(task.taskId)}
				/>
			))}
		</div>
	);
}

function TaskLine(
	props: Parameters<typeof NodePane>[0] & { task: RunTask; wrote?: string[] },
) {
	const { run, task, links, to } = props;
	const started = Date.parse(task.startedAt);
	const held = links.ofTask.get(task.taskId);
	const root = task.namespace ? links.rootStepOf.get(task.taskId) : task.step;
	const own = held?.own ?? [];
	const shared = held?.shared ?? [];
	return (
		<div
			className={props.opened.task === task.taskId ? "nodetask on" : "nodetask"}
			data-testid="node-task"
		>
			<span>
				{root === undefined ? (
					stepWordsOf(task, links)
				) : (
					<button
						type="button"
						className="linked"
						title={`the state after step ${root}`}
						onClick={() => to.onOpenStep(root)}
					>
						{stepWordsOf(task, links)}
					</button>
				)}
			</span>
			<span>
				{isPlaceless(task, run)
					? "—"
					: clockWords(Math.max(0, started - Date.parse(run.startedAt)))}
			</span>
			<span
				title={
					task.isStepTime
						? "it ran beside others, and only their step was timed"
						: undefined
				}
			>
				{task.endedAt
					? `${task.isStepTime ? "at most " : ""}${clockWords(Date.parse(task.endedAt) - started)}`
					: run.endedAt
						? "no end recorded"
						: "running"}
			</span>
			<span className="wrote">
				{props.wrote === undefined ? (
					<i title="the state's records do not name this task">—</i>
				) : props.wrote.length === 0 ? (
					<i>nothing</i>
				) : (
					props.wrote.map((channel) =>
						task.namespace || root === undefined ? (
							<code key={channel}>{channel}</code>
						) : (
							<button
								type="button"
								className="linked"
								key={channel}
								title={`${channel} on State, after step ${root}`}
								onClick={() => to.onOpenStep(root, channel)}
							>
								{channel}
							</button>
						),
					)
				)}
			</span>
			<span className="calls">
				<CallNumbers
					calls={own}
					picked={props.pickedCall}
					onOpen={to.onOpenCall}
				/>
				<CallNumbers
					calls={shared}
					maybe
					picked={props.pickedCall}
					onOpen={to.onOpenCall}
				/>
				{own.length + shared.length === 0 && <i>none</i>}
			</span>
			{task.error && <p className="taskerr">{task.error}</p>}
		</div>
	);
}
