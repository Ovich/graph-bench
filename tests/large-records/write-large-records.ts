// Writes the large records (graph-bench-redesign#S13.1) into a scratch instance's records, for the verifiers and the
// speed tests: one run `large_records/r1` of 200 model calls with its tasks, checkpoints and events. No key; the graph's
// server is a dead local port.
// `--home` is a user home: the records go under `<home>/.graph-bench`, so the instance serving them runs with that as GBENCH_HOME.
// bun tests/large-records/write-large-records.ts --folder <project folder> --home <scratch home> [--server <url, default http://127.0.0.1:4499>]
// `--calls <n>` writes graph runs of n calls instead: the sizes the bench is measured at, requests of 20 to 100 kB.
import { mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { canonicalFolder } from "../../apps/gbench/src/instance/instance-record";
import { Records } from "../../apps/gbench/src/records";
import { writeLargeRun } from "./large-run";
import { writeScaleRuns } from "./scale-runs";

const { values } = parseArgs({
	options: {
		folder: { type: "string" },
		home: { type: "string" },
		server: { type: "string", default: "http://127.0.0.1:4499" },
		calls: { type: "string" },
	},
});
if (!values.folder || !values.home) {
	console.error(
		"usage: --folder <project folder> --home <scratch home> [--server <url>]",
	);
	process.exit(2);
}
mkdirSync(values.folder, { recursive: true });
// the records are kept under the folder's canonical name: the one the instance serving it will use
const folder = canonicalFolder(values.folder);
const records = Records.open(folder, {
	home: values.home,
	clock: () => new Date(),
});
const started = performance.now();
let wrote = "large_records/r1";
if (values.calls) {
	const made = writeScaleRuns(
		records,
		values.server as string,
		Number(values.calls),
	);
	wrote = `${JSON.stringify(made)} in ${Math.round((performance.now() - started) / 1000)} s`;
} else writeLargeRun(records, values.server as string);
records.close();
console.log(
	`wrote ${wrote} into ${folder}'s records under ${values.home} (serve it with GBENCH_HOME=${values.home}/.graph-bench)`,
);
