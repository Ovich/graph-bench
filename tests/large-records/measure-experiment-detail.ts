// Times `Experiment.detail(context, "exp:1")`, the read behind `GET /api/experiments/exp:1`, on the large records.
// bun tests/large-records/measure-experiment-detail.ts --folder <project folder> --home <scratch home>
import { parseArgs } from "node:util";
import { Experiment } from "../../apps/gbench/src/experiment";
import { Records } from "../../apps/gbench/src/records";

const { values } = parseArgs({
	options: { folder: { type: "string" }, home: { type: "string" } },
});
if (!values.folder || !values.home) {
	console.error("usage: --folder <project folder> --home <scratch home>");
	process.exit(2);
}
const records = Records.open(values.folder, {
	home: values.home,
	clock: () => new Date(),
});
const context = {
	folder: values.folder,
	clock: () => new Date(),
	authHeader: undefined,
	records,
};
const took: number[] = [];
for (let each = 0; each < 5; each++) {
	const start = performance.now();
	Experiment.detail(context, "exp:1");
	took.push(performance.now() - start);
}
const sorted = [...took].sort((a, b) => a - b);
console.log(
	`Experiment.detail(exp:1): ${took.map((ms) => ms.toFixed(1)).join(" ")} ms · median ${sorted[2]?.toFixed(1)} ms`,
);
records.close();
