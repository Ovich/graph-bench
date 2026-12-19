// One recorded run's cases of a node (node-replay#D4, #D6): per task of the node, the state values of the checkpoint it
// ran from, the node that wrote that checkpoint, the run's configurable and start, the calls the node made; a nested
// node also its parent graph's state before the subgraph. What cannot be replayed is refused, one line each.
import { callMatches, labelsOfCall } from "../calls";
import { valueAtPath } from "../lib/value-at-path";
import type {
	CallRecord,
	CaseParent,
	CaseRecord,
	CheckpointStateRecord,
	RunRow,
	TaskIoRecord,
} from "../records";

export type CaseDraft = Omit<CaseRecord, "added" | "name">;

export interface CaseRefusal {
	/** The case's name it would have had, or the run when it has none. */
	source: string;
	why: string;
	next: string;
}

export interface RunOfCases {
	run: RunRow;
	checkpoints: CheckpointStateRecord[];
	tasks: TaskIoRecord[];
	calls: CallRecord[];
}

export interface CasesAsked {
	node: string;
	/** Only node inputs whose node made a call of this label (run name, tag, `metadata.label`, or `*` pattern). */
	call?: string;
	tag: string;
	/** `replay.<graph>.requires`: paths the recorded run must hold, `configurable.<key>`. */
	requires: string[];
}

/** The state is written as `__start__` when nothing recorded wrote it: the graph's own entry. */
const ENTRY = "__start__";

/** A stable name: `<tag>-<run>-s<step>`. */
export const caseNameOf = (tag: string, run: string, step: number) =>
	`${tag}-${run}-s${step}`.replace(/[^\w.-]+/g, "-");

export function casesOfRun(
	recorded: RunOfCases,
	asked: CasesAsked,
): { cases: CaseDraft[]; refused: CaseRefusal[]; unlabelled: number } {
	const cases: CaseDraft[] = [];
	const refused: CaseRefusal[] = [];
	// node-replay#D19: inputs `--call` skipped whose calls carry no label at all, only their node
	let unlabelled = 0;
	const ofNode = recorded.tasks.filter((task) => task.node === asked.node);
	for (const task of ofNode) {
		const source = caseNameOf(asked.tag, recorded.run.name, task.step);
		const calls = callsOfTask(recorded.calls, task);
		if (asked.call && !calls.some((call) => isCallOf(asked.call, call))) {
			if (calls.length && calls.every((call) => !hasLabels(call)))
				unlabelled += 1;
			continue;
		}
		const made = caseOfTask(recorded, asked, task, calls.length);
		if ("why" in made) refused.push({ source, ...made });
		else cases.push(made);
	}
	return { cases, refused, unlabelled };
}

const hasLabels = (call: CallRecord) => labelsOfCall(call.params).length > 0;

const isCallOf = (label: string | undefined, call: CallRecord) =>
	label !== undefined &&
	callMatches(label, call.node, labelsOfCall(call.params));

/** The model calls the task made: by its task id when the call kept it, else by node and step. */
export function callsOfTask(
	calls: CallRecord[],
	task: Pick<TaskIoRecord, "node" | "taskId" | "step">,
): CallRecord[] {
	return calls.filter((call) => {
		if (call.kind !== "model" || call.node !== task.node) return false;
		const taskId = (call.params as { taskId?: unknown } | undefined)?.taskId;
		return typeof taskId === "string"
			? taskId === task.taskId
			: call.step === task.step;
	});
}

function caseOfTask(
	recorded: RunOfCases,
	asked: CasesAsked,
	task: TaskIoRecord,
	calls: number,
): CaseDraft | Omit<CaseRefusal, "source"> {
	const { run } = recorded;
	const graph = run.graphId;
	if (task.namespace.includes("|"))
		return notReplayable(
			graph,
			`${asked.node} runs ${task.namespace.split("|").length} subgraph levels down; one level is replayed`,
		);
	const siblings = recorded.tasks.filter(
		(other) =>
			other.node === task.node &&
			other.namespace === task.namespace &&
			other.step === task.step,
	);
	if (siblings.length > 1)
		return notReplayable(
			graph,
			`${asked.node} ran ${siblings.length} times in one step (a Send fan-out): not replayed`,
		);
	const before = stateBefore(recorded, task.namespace, task.step, task.node);
	if ("why" in before) return notReplayable(graph, before.why);
	const configurable = run.config ?? {};
	const missing = asked.requires.find(
		(path) => valueAtPath({ configurable }, path) === undefined,
	);
	if (missing)
		return {
			why: `recorded run lacks ${missing} (replay.${graph}.requires)`,
			next: `record the run again with ${missing} in its config: gbench run ${graph} --config-file <file>`,
		};
	const parent = task.namespace
		? parentOf(recorded, task.namespace)
		: undefined;
	if (parent && "why" in parent) return notReplayable(graph, parent.why);
	return {
		tag: asked.tag,
		graph,
		node: task.node,
		namespace: task.namespace,
		sourceRun: run.name,
		...(run.threadId ? { thread: run.threadId } : {}),
		taskId: task.taskId,
		step: task.step,
		input: before.values,
		asNode: before.asNode,
		...(parent ? { parent } : {}),
		configurable,
		startedAt: run.startedAt,
		calls,
		set: "tuning",
	};
}

const notReplayable = (graph: string, why: string) => ({
	why: `not replayable: ${why}`,
	next: `gbench show ${graph} --checkpoints`,
});

/**
 * The checkpoint a task ran from (its namespace, the step before, `next` holding the node), and the node that wrote it:
 * a task of that step, else the graph's entry when it is the namespace's first checkpoint.
 */
function stateBefore(
	recorded: RunOfCases,
	namespace: string,
	step: number,
	node: string,
): { values: unknown; asNode: string } | { why: string } {
	const checkpoint = recorded.checkpoints.find(
		(each) =>
			each.namespace === namespace &&
			each.step === step - 1 &&
			each.next.includes(node),
	);
	if (!checkpoint || checkpoint.values === undefined)
		return { why: `no recorded state before ${node} (step ${step - 1})` };
	const writer = recorded.tasks.find(
		(each) => each.namespace === namespace && each.step === checkpoint.step,
	);
	if (writer) return { values: checkpoint.values, asNode: writer.node };
	if (checkpoint.step === 0)
		return { values: checkpoint.values, asNode: ENTRY };
	return { why: `no recorded task wrote the state before ${node}` };
}

/**
 * The parent's task a subgraph namespace ran in: `refine:<task id>` by its id; `refine` alone (the JS server names no id)
 * the parent's one task of that node.
 */
export function parentTaskOf(
	tasks: TaskIoRecord[],
	namespace: string,
): TaskIoRecord | undefined {
	const [node, taskId] = namespace.split(":");
	const ofNode = tasks.filter(
		(each) =>
			each.namespace === "" &&
			(taskId ? each.taskId === taskId : each.node === node),
	);
	return ofNode.length === 1 ? ofNode[0] : undefined;
}

/** A subgraph's namespace: the parent's state before its task, so the subgraph's task is pending again. */
function parentOf(
	recorded: RunOfCases,
	namespace: string,
): CaseParent | { why: string } {
	const node = namespace.split(":")[0] ?? namespace;
	const task = parentTaskOf(recorded.tasks, namespace);
	if (!task)
		return {
			why: `no one recorded task of the subgraph ${node} in the parent graph`,
		};
	const before = stateBefore(recorded, "", task.step, node);
	if ("why" in before) return before;
	return { node, ...before };
}
