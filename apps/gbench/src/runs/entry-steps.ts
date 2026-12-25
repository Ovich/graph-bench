// The steps of a run by the app: the hook's lines, shaped as LangGraph's events, taken as a server run's stream is. A
// checkpoint's line holds what changed since the one before; its state is put together again here.
import type { StepLine } from "@graph-bench/contracts";
import { Records } from "../records";
import { StreamReading } from "./followed-runs";
import { checkpointIdOf } from "./state-capture";

type Channels = Record<string, unknown>;

interface CheckpointData extends Record<string, unknown> {
	config: unknown;
	parent_config?: unknown;
	values: Channels;
	appended: Record<string, number>;
	gone?: string[];
}

/** One entry's steps as far as they were taken. */
interface StepsTaken {
	reading: StreamReading;
	/** When the line now taken was written. */
	at: string;
	counts: Record<string, number>;
	/** Each namespace's last checkpoint; none once the run is over. */
	last: Map<string, { id: string; values: Channels }>;
}

const takenOf = (records: Records) =>
	Records.memoryOf(records, "app steps", () => new Map<string, StepsTaken>());

/** An entry's steps taken up: from its first line, or where the records hold them after a restart. */
function takenUp(records: Records, entryId: string): StepsTaken | undefined {
	const entry = records.entries.get(entryId);
	const run = entry && records.runs.ofRunId(entry.runId);
	if (!run || records.entries.stepsOutOf(entryId)) return undefined;
	const held = records.state.checkpointsOf(run);
	const taken: StepsTaken = {
		reading: new StreamReading(records, run, () => taken.at),
		at: "",
		counts: {
			checkpoints: held.length,
			custom: records.state.customEventsOf(run).length,
		},
		last: new Map(
			held.map((each) => [
				each.namespace,
				{ id: each.checkpointId, values: each.values as Channels },
			]),
		),
	};
	// held already, each only says again which step its namespace is at
	for (const { namespace, checkpointId, step, createdAt } of held) {
		taken.at = createdAt;
		taken.reading.take({
			event: "checkpoints",
			namespace: [namespace],
			data: {
				config: { configurable: { checkpoint_id: checkpointId } },
				metadata: { step },
			},
		});
	}
	return taken;
}

/** The state whole: the one before with what changed. */
function stateOf(before: Channels, data: CheckpointData): Channels {
	const state = { ...before };
	for (const channel of data.gone ?? []) delete state[channel];
	for (const [channel, value] of Object.entries(data.values)) {
		const from = data.appended[channel];
		state[channel] =
			from === undefined
				? value
				: [
						...((before[channel] as unknown[]) ?? []).slice(0, from),
						...(value as unknown[]),
					];
	}
	return state;
}

export function keepEntryStep(records: Records, line: StepLine): void {
	const all = takenOf(records);
	const taken = all.get(line.entry) ?? takenUp(records, line.entry);
	if (!taken) return;
	if ("stepsOut" in line) {
		all.delete(line.entry);
		const run = records.runs.ofRunId(line.entry);
		if (run) records.state.removeSteps(run);
		records.entries.setStepsOut(line.entry, line.stepsOut);
		return;
	}
	all.set(line.entry, taken);
	const { event, n, namespace } = line;
	if (n <= (taken.counts[event] ?? 0)) return;
	taken.counts[event] = n;
	taken.at = new Date(line.t).toISOString();
	let data = line.data;
	if (event === "checkpoints") {
		const given = data as CheckpointData;
		const at = namespace.join("|");
		const before = checkpointIdOf(given.parent_config);
		const values = stateOf(
			before ? (taken.last.get(at)?.values ?? {}) : {},
			given,
		);
		taken.last.set(at, { id: String(checkpointIdOf(given.config)), values });
		data = { ...given, values };
	}
	taken.reading.take({ event, namespace, data });
}

/** The entry's run is over: its states are let go, what was taken of its file stays known. */
export const entryStepsClosed = (records: Records, entry: string): void =>
	takenOf(records).get(entry)?.last.clear();
