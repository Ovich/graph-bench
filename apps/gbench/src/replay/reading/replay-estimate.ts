// A sample's price before it is sent (node-replay §3 replay `estimate`): what the recorded calls of the node cost, and,
// `--through` a later node, those of the tasks up to it, priced by the table as it is now.
import { CallReading } from "../../calls/reading";
import { CasesReading, callsOfTask, parentTaskOf } from "../../cases/reading";
import { CostReading, unpricedModelsOf } from "../../cost/reading";
import type { CaseRecord, RecordsReader } from "../../records/reader";

export interface Estimate {
	cost: number;
	/** The recorded model calls it was priced from. */
	calls: number;
	/** The models of those calls the price table has no row for: priced as $0 here, refused at the cap. */
	unpricedModels: string[];
	/** How long the recorded steps it replays took, first start to last end. */
	ms: number;
}

export function estimateSample(
	records: RecordsReader,
	found: CaseRecord,
	through?: string,
): Estimate {
	const run = { graphId: found.graph, name: found.sourceRun };
	const recorded = CallReading.read(records, run).map((read) => read.record);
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
	const priced = CasesReading.isWholeGraph(found)
		? recorded.filter((call) => call.kind === "model")
		: [
				...callsOfTask(recorded, found),
				...later.flatMap((task) => callsOfTask(recorded, task)),
			];
	const pricer = CostReading.pricer({ records });
	return {
		cost: priced.reduce(
			(sum, call) => sum + (pricer.ofCall(call).cost ?? 0),
			0,
		),
		calls: priced.length,
		unpricedModels: unpricedModelsOf(records, priced),
		ms: spanMs(priced),
	};
}

/** First send to last end of the calls: how long the replayed steps' model calls took, side by side as they ran. */
function spanMs(calls: readonly { sentMs?: number; endedMs?: number }[]) {
	const sent = calls.flatMap(({ sentMs }) => (sentMs ? [sentMs] : []));
	const ended = calls.flatMap(({ endedMs }) => (endedMs ? [endedMs] : []));
	return sent.length && ended.length
		? Math.max(0, Math.max(...ended) - Math.min(...sent))
		: 0;
}
