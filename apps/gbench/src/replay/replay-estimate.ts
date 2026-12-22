// A sample's price before it is sent (node-replay §3 replay `estimate`): what the recorded calls of the node cost, and,
// `--through` a later node, those of the tasks up to it, priced by the table as it is now.
import { Calls } from "../calls";
import { Cases, callsOfTask, parentTaskOf } from "../cases";
import { Cost, unpricedModelsOf } from "../cost";
import type { CaseRecord, Records } from "../records";

export interface Estimate {
	cost: number;
	/** The recorded model calls it was priced from. */
	calls: number;
	/** The models of those calls the price table has no row for: priced as $0 here, refused at the cap. */
	unpricedModels: string[];
}

export function estimateSample(
	records: Records,
	found: CaseRecord,
	through?: string,
): Estimate {
	const run = { graphId: found.graph, name: found.sourceRun };
	const recorded = Calls.read(records, run).map((read) => read.record);
	const tasks = records.state.tasksOf(run);
	const top = found.parent
		? parentTaskOf(tasks, found.namespace)
		: tasks.find((task) => task.taskId === found.taskId);
	const throughTask =
		through && top
			? tasks.find(
					(task) =>
						task.namespace === "" &&
						task.node === through &&
						task.step > top.step,
				)
			: undefined;
	const later =
		throughTask && top
			? tasks.filter(
					(task) =>
						task.namespace === "" &&
						task.step > top.step &&
						task.step <= throughTask.step,
				)
			: [];
	// a whole graph's case replays every call its run made (store-capture §3)
	const priced = Cases.isWholeGraph(found)
		? recorded.filter((call) => call.kind === "model")
		: [
				...callsOfTask(recorded, found),
				...later.flatMap((task) => callsOfTask(recorded, task)),
			];
	const pricer = Cost.pricer({ records });
	return {
		cost: priced.reduce(
			(sum, call) => sum + (pricer.ofCall(call).cost ?? 0),
			0,
		),
		calls: priced.length,
		unpricedModels: unpricedModelsOf(records, priced),
	};
}
