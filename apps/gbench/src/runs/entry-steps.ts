// The steps of a run by the app: the hook's lines, in the shape of LangGraph's events, taken as a server run's stream is.
// A checkpoint's line holds what changed since the one before; its state is put together again here.
import type { StepLine } from "@graph-bench/contracts";
import { Records } from "../records";
import { StreamReading } from "./followed-runs";
import { checkpointIdOf } from "./state-capture";

type Channels = Record<string, unknown>;

interface StepsTaken {
	take: (event: string, namespace: string[], data: unknown, at: string) => void;
	/** The lines taken of each event: a file is read again. */
	counts: Record<string, number>;
	/** Each namespace's last state; none once the run is over. */
	last: Map<string, Channels>;
}

const takenOf = (records: Records) =>
	Records.memoryOf(records, "app steps", () => new Map<string, StepsTaken>());

/** An entry's steps, from its first line or from what the records hold after a restart. */
function takenUp(records: Records, entry: string): StepsTaken | undefined {
	const run = records.runs.ofRunId(entry);
	if (!run || records.entries.stepsOutOf(entry)) return undefined;
	let now = "";
	const reading = new StreamReading(records, run, () => now);
	const held = records.state.checkpointsOf(run);
	const taken: StepsTaken = {
		take: (event, namespace, data, at) => {
			now = at;
			reading.take({ event, namespace, data });
		},
		counts: {
			checkpoints: held.length,
			custom: records.state.customEventsOf(run).length,
		},
		last: new Map(),
	};
	for (const each of held) {
		taken.last.set(each.namespace, each.values as Channels);
		// kept already: it only says which step its namespace is at
		const config = { configurable: { checkpoint_id: each.checkpointId } };
		const data = { config, metadata: { step: each.step } };
		taken.take("checkpoints", [each.namespace], data, each.createdAt);
	}
	return taken;
}

/** The state whole: the one before with what changed. */
function stateOf(
	before: Channels,
	data: Record<"values" | "appended", Channels> & { gone?: string[] },
): Channels {
	const state = { ...before };
	for (const channel of data.gone ?? []) delete state[channel];
	for (const [channel, value] of Object.entries(data.values))
		state[channel] =
			channel in data.appended
				? [...((before[channel] as unknown[]) ?? []), ...(value as unknown[])]
				: value;
	return state;
}

export function keepEntryStep(records: Records, line: StepLine): void {
	const all = takenOf(records);
	const taken = all.get(line.entry) ?? takenUp(records, line.entry);
	if (!taken) return;
	if ("stepsOut" in line) {
		all.delete(line.entry);
		records.entries.setStepsOut(line.entry, line.stepsOut);
		const run = records.runs.ofRunId(line.entry);
		if (run) records.state.removeSteps(run);
		return;
	}
	all.set(line.entry, taken);
	const { event, n, namespace } = line;
	if (n <= (taken.counts[event] ?? 0)) return;
	taken.counts[event] = n;
	let { data } = line;
	if (event === "checkpoints") {
		const said = data as Parameters<typeof stateOf>[1] & Channels;
		const at = namespace.join("|");
		// the first of a graph has none before it
		const before = checkpointIdOf(said.parent_config) && taken.last.get(at);
		const values = stateOf(before || {}, said);
		taken.last.set(at, values);
		data = { ...said, values };
	}
	taken.take(event, namespace, data, new Date(line.t).toISOString());
}

/** The entry's run is over: its states are let go, what was taken of its file stays known. */
export const entryStepsClosed = (records: Records, entry: string): void =>
	takenOf(records).get(entry)?.last.clear();
