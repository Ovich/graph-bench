// The step whose state is shown: what ran in it, what came next, and what each of its tasks wrote, with the model calls
// the task made. Tasks of one node that wrote the same channels are one line.
import type { CallRow } from "@graph-bench/contracts";
import { CallNumbers, type TaskCalls } from "../calls";
import { countOf } from "../lib/amount-words";
import { type RootStep, stepWords } from "./state-rows";

/** Where State leads: a step, a node on Graph, a model call. */
export interface StateLinks {
	onStep: (step: number) => void;
	/** A node on Graph: at a step of the run, or by the task itself. */
	onOpenNode: (node: string, at?: { step?: number; taskId?: string }) => void;
	onOpenCall: (number: string) => void;
	/** The model calls a node made in one of the run's steps. */
	callsOf: (step: number, node: string | null) => CallRow[];
	/** The model calls one task made, as far as the page knows. */
	callsOfTask: (taskId: string) => TaskCalls | undefined;
	pickedCall?: string;
}

/** A node that ran, leading to its task on Graph; the graph's own start and the run's input are no node there. */
export function NodeLink(props: {
	node: string | null;
	/** What is said when it is not the node's whole id: `think` for `research:think`. */
	label?: string | null;
	links: StateLinks;
	step?: number;
	taskId?: string;
}) {
	const { node } = props;
	const named = props.label ?? node;
	const words = (named ?? "unknown").replace("__start__", "start");
	if (!node || named === "input" || named?.startsWith("__"))
		return <code>{words}</code>;
	return (
		<button
			type="button"
			className="linked"
			title={`open ${node} on Graph`}
			onClick={() =>
				props.links.onOpenNode(node, {
					step: props.step,
					taskId: props.taskId,
				})
			}
		>
			{words}
		</button>
	);
}

export function StepTasks(props: {
	step: RootStep;
	links: StateLinks;
	onEnd: () => void;
	onChannel: (channel: string) => void;
}) {
	const { step, inner } = props.step;
	const { links } = props;
	const lines = [
		...Map.groupBy(step.tasks, (task) =>
			JSON.stringify([task.node, [...task.wrote].sort()]),
		).values(),
	];
	const linesOfNode = (node: string) =>
		lines.filter((tasks) => tasks[0]?.node === node).length;
	return (
		<div
			className="stepbar"
			data-testid="state-step"
			data-component="state-step"
		>
			<div>
				<p>
					State after step {step.step}, <b>{stepWords(step)}</b>
					{step.next.length > 0
						? `; then ${step.next.join(", ")}`
						: "; the run ends here"}
					.{" "}
					<span className="f" title={step.address}>
						checkpoint {step.checkpointId}
						{step.source && step.source !== "loop" && `, from ${step.source}`}
						{inner.length > 0 &&
							`, ${countOf(inner.length, "step")} inside its subgraphs`}
					</span>
				</p>
				{lines.map((tasks) => {
					const [first] = tasks;
					if (!first) return null;
					return (
						<p key={first.taskId} className="wrote" data-testid="step-task">
							<NodeLink node={first.node} links={links} step={step.step} />
							{tasks.length > 1 && (
								<span className="f">{tasks.length} tasks, each</span>
							)}
							<span className="f">
								{first.wrote.length > 0 ? "wrote" : "wrote nothing"}
							</span>
							{first.wrote.map((channel) => (
								<button
									type="button"
									key={channel}
									className="linked"
									onClick={() => props.onChannel(channel)}
								>
									{channel}
								</button>
							))}
							{/* tasks of one node that wrote differently: whose calls are whose is not known here */}
							{linesOfNode(first.node) === 1 && (
								<CallNumbers
									key={step.step}
									calls={links.callsOf(step.step, first.node)}
									picked={links.pickedCall}
									most={6}
									named
									onOpen={links.onOpenCall}
								/>
							)}
						</p>
					);
				})}
			</div>
			<button type="button" onClick={props.onEnd}>
				show the end
			</button>
		</div>
	);
}
