// client (one-design#D3, #D4): what a run gave and got back through its custom stream events, read from the records for
// the CLI's `show <run> --client` and the page's Client tool. Reads only the records.
import type { Records } from "../records";
import { matchChanges, type StateWrite } from "./client-match";
import { outRowsOf } from "./client-out";
import type { ClientIn, ClientReading } from "./client-types";

export type {
	ClientIn,
	ClientMatch,
	ClientOut,
	ClientReading,
} from "./client-types";

type RunRef = { graphId: string; name: string };

const isChannels = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** The run's final values on the output schema's channels; all of them when the schema is not known. */
function outputOf(
	records: Records,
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
	records: Records,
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

/** The run's Client reading; undefined when the run is not in the records. */
export function readClient(
	context: { records: Records },
	run: RunRef,
): ClientReading | undefined {
	const { records } = context;
	const row = records.runs.get(run);
	if (!row) return undefined;
	const events = records.state.customEventsOf(run);
	const rows = outRowsOf(events, arrivalsOf(records, run, events.length));
	const writes: StateWrite[] = records.state.tasksOf(run).flatMap((task) =>
		isChannels(task.result)
			? Object.keys(task.result).map((channel) => ({
					channel,
					step: task.step,
				}))
			: [],
	);
	matchChanges(rows, writes);
	const given: ClientIn[] =
		row.input === undefined ? [] : [{ kind: "input", value: row.input }];
	return { in: given, out: rows, output: outputOf(records, run, row.values) };
}
