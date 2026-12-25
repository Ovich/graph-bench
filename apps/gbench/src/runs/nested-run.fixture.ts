// A recorded app whose root graph's node invoked another served graph, the one model call the nested graph's, under a
// LangGraph run of its own (T127): what the picker, the CLI's show and the parity test read.
import { writeFileSync } from "node:fs";
import { Calls } from "../calls";
import { callLines, folderWith, NOW } from "../calls/capture-fixture-files";
import { Runs } from ".";

const line = (fields: object) =>
	JSON.stringify({ t: NOW - 1000, pid: 5, ...fields });

const invoke = (entry: string, graph: string, extra: object = {}) =>
	line({
		type: "invoke",
		entry,
		root_run_id: entry,
		graph,
		input: { userId: "u1" },
		configurable: {},
		...extra,
	});

/** A recorded root `intake` whose node invoked `profile_reading`, every model call the nested graph's: one, or those given; and any other lines of the hook. */
export function nestedProject(
	calls: { at?: number; request?: string; body?: Uint8Array }[] = [{}],
	lines: object[] = [],
) {
	const made = folderWith();
	made.records.recordings.start();
	writeFileSync(
		made.file(5),
		`${[
			invoke("e1", "intake"),
			invoke("e2", "profile_reading", { root_run_id: "e1", parentEntry: "e1" }),
			// the nested graph's call, under a LangGraph run of its own
			...calls.flatMap(({ at = NOW - 900, ...sent }, i) =>
				callLines(
					5,
					i + 1,
					at,
					{
						root_run_id: "lg-nested",
						entry: "e2",
						node: "profile_read",
						graph_id: "profile_reading",
					},
					sent,
				),
			),
			...lines.map((each) => JSON.stringify(each)),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(made.records, {
		...made.intake,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(made.records, made.folder, call, false),
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(made.records, closings),
		keptEntry: (invoked: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(made.records, made.folder, invoked),
	});
	return { records: made.records, folder: made.folder };
}
