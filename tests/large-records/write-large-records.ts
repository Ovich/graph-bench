// Writes the large records (graph-bench-redesign#S13.1) into a scratch instance's records, for the verifiers and the
// speed tests: one run `large_records/r1` of 200 model calls with its tasks, checkpoints and events, and one experiment
// of 700 tries on 67 labs, replies of 12 KB, 1,400 marks by two graders. No key; the graph's server is a dead local port.
// bun tests/large-records/write-large-records.ts --folder <project folder> --home <scratch home> [--server <url, default http://127.0.0.1:4499>]
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Records } from "../../apps/gbench/src/records";
import { writeLargeExperiment } from "./large-experiment";
import { writeLargeRun } from "./large-run";

const { values } = parseArgs({
	options: {
		folder: { type: "string" },
		home: { type: "string" },
		server: { type: "string", default: "http://127.0.0.1:4499" },
	},
});
if (!values.folder || !values.home) {
	console.error(
		"usage: --folder <project folder> --home <scratch home> [--server <url>]",
	);
	process.exit(2);
}
mkdirSync(values.folder, { recursive: true });
const records = Records.open(values.folder, {
	home: values.home,
	clock: () => new Date(),
});
writeLargeRun(records, values.server as string);
await writeLargeExperiment(records, values.folder);
records.close();
console.log(
	`wrote large_records/r1 and exp:1 into ${values.folder}'s records under ${values.home}`,
);
