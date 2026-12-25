// Tests' fixture (recorded-cases): a lab made from a request body stands in for a recorded call, so a bench's labs may
// be an experiment's cases. Written straight into the bench's own records; never reached by the CLI.
import { Database } from "bun:sqlite";
import { join } from "node:path";
import type { RubricCriterion } from "@graph-bench/contracts";
import { benchHomeOf } from "../lib/bench-home";
import { folderHash } from "../lib/folder-hash";
import type { ExperimentSetup } from "./experiments-records";

let counter = 0;

/** Marks the lab as opened from a recorded call of graph `g`, keeping its `--case`. */
export function asRecordedCall(
	home: string,
	folder: string,
	name: string,
): void {
	counter += 1;
	const database = new Database(
		join(benchHomeOf(home), "projects", folderHash(folder), "records.sqlite"),
	);
	try {
		// one write to disk, not two
		database.run("BEGIN");
		database.run(
			`UPDATE labs SET source = json_set(
				json_object('from', 'call', 'address', ?, 'graphId', 'g', 'node', 'n', 'n', ?),
				'$.case', json_extract(source, '$.case'))
			WHERE name = ?`,
			[`g/r${counter}/${String(1).padStart(4, "0")}`, 1, name],
		);
		database.run(
			"UPDATE labs SET source = json_remove(source, '$.case') WHERE name = ? AND json_extract(source, '$.case') IS NULL",
			[name],
		);
		database.run("COMMIT");
	} finally {
		database.close();
	}
}

/** A source as a recorded call gives it, for a test's lab made straight in its records. */
export const RECORDED = {
	from: "call",
	address: "g/r1/0001",
	graphId: "g",
	node: "n",
	n: 1,
} as const;

/** What an experiment of the step `agent/draft` holds, for a test that reads none of its cases. */
export const setupOf = (
	criteria: RubricCriterion[] = [],
	more: Partial<ExperimentSetup> = {},
): ExperimentSetup => ({
	file: {
		path: "experiment.yaml",
		read: {
			see: "warmer?",
			workOn: { graph: "agent", step: "draft" },
			cases: {},
			better: criteria,
			mustNotWorsen: [],
			disputed: [],
			mayPayFor: [],
			safeToReplay: [],
			by: {},
		},
	},
	versions: ["original"],
	original: "abc1234",
	rubric: { criteria, at: "2026-12-18T12:00:00.000Z" },
	...more,
});

/** The file of an experiment that lists these cases. */
export const fileListing = (
	names: readonly string[],
	criteria: RubricCriterion[] = [],
): ExperimentSetup["file"] => {
	const { file } = setupOf(criteria);
	const cases = Object.fromEntries(names.map((name) => [name, {}]));
	return { ...file, read: { ...file.read, cases } };
};
