// Tests' fixture (recorded-cases): a lab made from a request body stands in for a recorded call, so a bench's labs may
// be an experiment's cases. Written straight into the bench's own records; never reached by the CLI.
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { benchHomeOf } from "../lib/bench-home";
import { folderHash } from "../lib/folder-hash";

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
