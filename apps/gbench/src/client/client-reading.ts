// The Client reading of a run (one-design#D3, #D4), from the records.
import type { RecordsReader } from "../records";
import { matchChanges, type StateWrite } from "./client-match";
import { outRowsOf } from "./client-out";
import type { ClientIn, ClientReading } from "./client-types";

type RunRef = { graphId: string; name: string };

const isChannels = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** The run's final values on the output schema's channels; all of them when the schema is not known. */
function outputOf(
	records: RecordsReader,
	run: RunRef,
	values: unknown,
): Record<string, unknown> | null {
	if (!isChannels(values)) return null;
	const declared = records.state.schemasOf(run.graphId)?.outputSchema;
	const properties = isChannels(declared) ? declared.properties : undefined;
	if (!isChannels(properties)) return values;
	return Object.fromEntries(
		Object.entries(values).filter(([channel]) => channel in properties),
	);
}

/**
 * When each custom event arrived: the calls records hold every custom part of the stream too, in the same order, with
 * the time it was received live. Unknown (all undefined) when the two lists do not line up.
 */
function arrivalsOf(
	records: RecordsReader,
	run: RunRef,
	count: number,
): (number | undefined)[] {
	const customs = records.calls
		.of(run)
		.filter((call) => call.kind === "custom");
	return customs.length === count
		? customs.map((call) => call.sentMs)
		: new Array<undefined>(count).fill(undefined);
}

/** The one root-graph task that ran at `step`: the parent graph's node a custom event came from. */
function rootNodeAt(
	tasks: { namespace: string; node: string; step: number }[],
	step: number,
): string | undefined {
	const nodes = new Set(
		tasks
			.filter((task) => task.namespace === "" && task.step === step)
			.map((task) => task.node),
	);
	return nodes.size === 1 ? [...nodes][0] : undefined;
}

/** The run's Client reading; undefined when the run is not in the records. */
export function readClient(
	context: { records: RecordsReader },
	run: RunRef,
): ClientReading | undefined {
	const { records } = context;
	const row = records.runs.get(run);
	if (!row) return undefined;
	const events = records.state.customEventsOf(run);
	const tasks = records.state.tasksOf(run);
	const rows = outRowsOf(
		events,
		arrivalsOf(records, run, events.length),
		(step) => rootNodeAt(tasks, step),
	);
	const writes: StateWrite[] = tasks.flatMap((task) =>
		isChannels(task.result)
			? Object.keys(task.result).map((channel) => ({
					channel,
					step: task.step,
					node: task.node,
				}))
			: [],
	);
	matchChanges(rows, writes);
	// an app's run is given its input by the app: the hook's line of it holds what it was
	const input =
		row.input === undefined
			? records.entries.ofRun(row.runId)?.input
			: row.input;
	const given: ClientIn[] =
		input === undefined ? [] : [{ kind: "input", value: input }];
	return { in: given, out: rows, output: outputOf(records, run, row.values) };
}
