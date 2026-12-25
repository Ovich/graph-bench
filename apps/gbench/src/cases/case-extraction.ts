// One recorded run's cases of a node (node-replay#D4, #D6): per task of the node, the state values of the checkpoint it
// ran from, the node that wrote that checkpoint, the run's configurable and start, the calls the node made; a nested
// node also each enclosing graph's state before its subgraph, at any depth. What cannot be replayed is refused, a line
// per run and reason.
import { valueAtPath } from "../lib/value-at-path";
import {
	type CallRecord,
	type CaseParent,
	type CaseRecord,
	type CheckpointStateRecord,
	isHookRun,
	type RunRow,
	type TaskIoRecord,
} from "../records";

export type CaseDraft = Omit<CaseRecord, "added" | "name">;

/** An input of the node that cannot be a case: its run, and why. */
export interface CaseRefusal {
	source: string;
	why: string;
	/** The step calls it stands for: a run's tasks of the node refused for one reason (one when not said). */
	calls?: number;
}

/** A level above the step no task was kept of: a recording from before nested tasks were (T16). */
export const NESTED_TASKS_NOT_KEPT =
	"recorded before nested tasks were kept: record again";

export interface RunOfCases {
	run: RunRow;
	checkpoints: CheckpointStateRecord[];
	tasks: TaskIoRecord[];
	calls: CallRecord[];
}

export interface CasesAsked {
	node: string;
	/** `replay.<graph>.requires`: paths the recorded run must hold, `configurable.<key>`. */
	requires: string[];
}

/** The state is written as `__start__` when nothing recorded wrote it: the graph's own entry. */
const ENTRY = "__start__";

export function casesOfRun(
	recorded: RunOfCases,
	asked: CasesAsked,
): { cases: CaseDraft[]; refused: CaseRefusal[] } {
	const cases: CaseDraft[] = [];
	const refused: CaseRefusal[] = [];
	for (const task of recorded.tasks) {
		if (task.node !== asked.node) continue;
		const calls = callsOfTask(recorded.calls, task);
		const made = caseOfTask(recorded, asked, task, calls.length);
		// the tasks refused for one reason (a fan-out's, an old recording's) are said once for the case, with their count
		const same = "why" in made && refused.find(({ why }) => why === made.why);
		if (!("why" in made)) cases.push(made);
		else if (same) same.calls = (same.calls ?? 1) + 1;
		else refused.push({ source: recorded.run.name, ...made, calls: 1 });
	}
	return { cases, refused };
}

/**
 * The model calls the task made: by its task id when the call kept it, else by node and step at its subgraph level, so a
 * task of the same node and step in another subgraph (one that cannot be replayed) is never priced with it.
 */
export function callsOfTask(
	calls: CallRecord[],
	task: Pick<TaskIoRecord, "node" | "taskId" | "step" | "namespace">,
): CallRecord[] {
	const level = [
		...task.namespace
			.split("|")
			.filter(Boolean)
			.map((part) => part.split(":")[0]),
		task.node,
	].join("|");
	return calls.filter((call) => {
		if (call.kind !== "model" || call.node !== task.node) return false;
		const taskId = (call.params as { taskId?: unknown } | undefined)?.taskId;
		if (typeof taskId === "string") return taskId === task.taskId;
		return (
			call.step === task.step &&
			(!call.path.length || call.path.join("|") === level)
		);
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
	const siblings = recorded.tasks.filter(
		(other) =>
			other.node === task.node &&
			other.namespace === task.namespace &&
			other.step === task.step,
	);
	if (siblings.length > 1)
		return notReplayable(
			`${asked.node} ran ${siblings.length} times in one step (a Send fan-out): not replayed`,
		);
	const before = stateBefore(recorded, task.namespace, task.step, task.node);
	if ("why" in before) return notReplayable(before.why);
	const configurable = run.config ?? {};
	const missing = asked.requires.find(
		(path) => valueAtPath({ configurable }, path) === undefined,
	);
	if (missing)
		return { why: `recorded without ${missing}, which ${graph} needs` };
	const parent = task.namespace
		? parentOf(recorded, task.namespace)
		: undefined;
	if (parent && "why" in parent) return notReplayable(parent.why);
	if (
		isHookRun(run) &&
		JSON.stringify([before.values, parent]).includes('"<redacted>"')
	)
		return notReplayable(
			"the app's capture left a secret-shaped value out of the state: not replayed without it",
		);
	return {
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
	};
}

const notReplayable = (why: string) => ({ why });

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
	// a thread that goes on counts its steps on: the entry's is the one after the input
	const isAfterInput = recorded.checkpoints.some(
		(each) =>
			each.namespace === namespace &&
			each.step === checkpoint.step - 1 &&
			each.source === "input",
	);
	if (checkpoint.step === 0 || isAfterInput)
		return { values: checkpoint.values, asNode: ENTRY };
	return { why: `no recorded task wrote the state before ${node}` };
}

/** The graphs a case's node runs inside, outermost first: its `parent`, then each `inner`. None at the top level. */
export function enclosingOf({
	parent,
}: Pick<CaseRecord, "parent">): CaseParent[] {
	const chain: CaseParent[] = [];
	for (let level = parent; level; level = level.inner) chain.push(level);
	return chain;
}

/**
 * The task a subgraph level ran in, in the graph around it (`outer`, `""` at the top): `refine:<task id>` by its id;
 * `refine` alone (the JS server names no id) that graph's one task of that node.
 */
function levelTaskOf(
	tasks: TaskIoRecord[],
	outer: string,
	level: string,
): TaskIoRecord | undefined {
	const [node, taskId] = level.split(":");
	const ofNode = tasks.filter(
		(each) =>
			each.namespace === outer &&
			(taskId ? each.taskId === taskId : each.node === node),
	);
	return ofNode.length === 1 ? ofNode[0] : undefined;
}

/** The top graph's task a subgraph namespace, at any depth, ran in. */
export const parentTaskOf = (
	tasks: TaskIoRecord[],
	namespace: string,
): TaskIoRecord | undefined =>
	levelTaskOf(tasks, "", namespace.split("|")[0] ?? namespace);

/**
 * A subgraph namespace's enclosing graphs, outermost first: each one's state before its subgraph's task, so that task
 * is pending again when written.
 */
function parentOf(
	recorded: RunOfCases,
	namespace: string,
): CaseParent | { why: string } {
	const levels = namespace.split("|");
	let inner: CaseParent | undefined;
	for (let depth = levels.length - 1; depth >= 0; depth--) {
		const level = levels[depth] ?? "";
		const outer = levels.slice(0, depth).join("|");
		const node = level.split(":")[0] ?? level;
		const task = levelTaskOf(recorded.tasks, outer, level);
		if (!task) return { why: NESTED_TASKS_NOT_KEPT };
		// the subgraph run once per Send: writing the state before it sends them all again
		const runs = recorded.tasks.filter(
			(each) =>
				each.namespace === outer &&
				each.node === task.node &&
				each.step === task.step,
		).length;
		if (runs > 1)
			return {
				why: `it runs inside ${node}, which ran ${runs} times in one step (a Send fan-out): not replayed`,
			};
		const before = stateBefore(recorded, outer, task.step, node);
		if ("why" in before) return before;
		inner = { node, ...before, ...(inner ? { inner } : {}) };
	}
	return inner ?? { why: `no subgraph in ${namespace}` };
}
