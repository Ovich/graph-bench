// Every run of a graph taken as a case of the whole graph, named after its run, for the tests of what is read of its cases.
import type { CaseRecord, Records } from "../records";
import { graphReplayLacks, runAsCase } from ".";

export function everyRunAsCase(
	records: Records,
	graph: string,
): { cases: CaseRecord[]; told: string[] } {
	const cases = records.runs
		.list({ graphId: graph, limit: 1_000 })
		.reverse()
		.flatMap((run) => {
			const read = runAsCase(records, records.project.folder, { graph }, run);
			return "made" in read
				? [{ ...read.made, name: run.name, added: run.startedAt }]
				: [];
		});
	return { cases, told: graphReplayLacks(records, cases).told };
}
